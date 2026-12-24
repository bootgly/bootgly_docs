# WS Server CLI

`Bootgly\WPI\Nodes\WS_Server_CLI` is a native, dependency-free WebSocket server. It runs on the
same event-driven, multi-worker transport as the HTTP Server CLI (RFC 6455 framing, `stream_select`
loop, backpressure-aware writes) — so a real-time app is a handful of `on()` callbacks, not a new
runtime.

It speaks RFC 6455 (handshake, text/binary messages, fragmentation, ping/pong) and RFC 7692
(`permessage-deflate` compression), with rooms for broadcasting and an optional handshake
authentication step. The deeper features have their own pages: **Channels**, **Compression** and
**Authentication**.

> [!NOTE]
> `broadcast()` fans out **across workers**: each `SO_REUSEPORT` worker keeps its own connection set,
> and a per-worker datagram relay (built before fork) republishes the frame to peer workers, so every
> member receives it no matter which worker holds the connection — no sticky load balancer needed.
> Cross-worker envelopes are capped at 64 KiB per frame: a larger broadcast still reaches every
> member on the local worker, but peer workers are skipped — each one counted in
> `Relay::$Instance->dropped`, and the worker logs a warning the first time.

## Dedicated server or an HTTP route?

Bootgly serves WebSocket in two ways, on the same engine (framing, compression, heartbeat, rooms):

- **The dedicated `WS_Server_CLI`** (this page) — its own port, its own workers, its own server.
  Choose it for a real-time service that stands alone: scaled, reloaded and stopped on its own.
- **An upgrade on an `HTTP_Server_CLI` route** — since v1.4.9, a route answers
  `$Response->upgrade($Endpoint)` with a [`WS_Server_CLI\Upgrade`](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)
  endpoint, and the connection switches to WebSocket on the HTTP server's own port. Choose it when the
  WebSocket belongs to a web app: one port for the pages, the API and `/ws`, and the same middlewares
  and sessions in front of all of them.

| | Dedicated `WS_Server_CLI` | Upgrade on an `HTTP_Server_CLI` route |
| --- | --- | --- |
| Port | Its own | The HTTP server's, shared with the routes |
| Handshake authentication | `Guards` and `Events::HandshakeRequested` (see **Authentication**) | The route's middlewares |
| `Origin` check | Opt-in allowlist via `Configs(origins: [...])` (since v1.5.0), checked before guards; empty allows any origin | Same-origin by default; `origins:` allows more pages |
| Unauthenticated handshake | Accepted unless every guard denies | Refused with `403` unless the endpoint is built with `anonymous: true` |
| Limits and handlers | One set per server (`Configs`, `on()`) | One set per endpoint (`new Upgrade(...)`, `->on()`) |

The rest of this page covers the dedicated server; the [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)
page covers the endpoint. Sessions behave the same on both: `$Session->send()`, `close()`, rooms
(**Channels**) and the close codes below.

## Start an echo server

The server is driven by callbacks. `MessageReceived` receives the decoded `Message`; **return a
string** and it is framed straight back to the sender:

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Nodes\WS_Server_CLI;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS = new WS_Server_CLI(Mode: Modes::Foreground);
$WS->configure(new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1));

$WS
   ->on(Events::Connected, function ($Session) {
      // a client finished the handshake
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      return "echo: {$Message->payload}";   // a reply of the type received, framed for you
   })
   ->on(Events::Disconnected, function ($Session) {
      // the client (or the server) closed the connection
   });

$WS->start();
```

> [!IMPORTANT]
> `configure()` is variadic over **Configs** value objects — one per concern, applied in any order.
> Every Configs is **named-arguments only**: its first parameter is a guard slot you never fill, so a
> positional `new WS_Server_CLI\Configs('0.0.0.0', 8083, 1)` raises a `TypeError`. Handing two instances
> of the same Configs class to one `configure()` call throws an `InvalidArgumentException`, and a
> `configure()` that never carried `host`, `port` and `workers` throws an `ArgumentCountError`.

Connect from a browser to confirm:

```js
const ws = new WebSocket('ws://127.0.0.1:8083');
ws.onopen = () => ws.send('hello');
ws.onmessage = (e) => console.log(e.data);   // "echo: hello"
```

In a real project this lives inside the project `boot` closure and is launched with
`bootgly project <Project> start` (see `projects/Demo/WS_Server_CLI`).

## Receive and reply

The `MessageReceived` handler is given `($Session, $Message)`:

- `$Message->payload` — the full (reassembled, decompressed) message bytes.
- `$Message->binary` — `true` for a binary message, `false` for text.

Returning a non-empty `string` sends it back as one message of the type received — text for text,
binary for binary (an empty one sends nothing). To choose the type, send an empty message or send more
than one frame, call `$Session->send()` yourself and return nothing:

```php
->on(Events::MessageReceived, function ($Session, $Message) {
   $Session->send($Message->payload, binary: true);   // echo as binary
   $Session->send('and a follow-up');
})
```

A handler that throws does not close the session: the message gets no reply and the server goes
on. The failure is reported through `Throwables::notify()` with the peer's address, so it lands
on the server's `exceptions` log channel — see
[Error handling](/guide/error-handling/overview/).

## Send anytime

`$Session` is your handle to one client. Hold a reference to it (e.g. in a presence map keyed by
`$Session->id`) and push to it whenever you like — server-initiated frames go through the same
backpressure-aware writer:

```php
$Session->send('a server push');
$Session->close(1000, 'bye');   // close code + optional reason
```

## Ping / pong heartbeat

The server keeps connections alive with its own supervisor. With `heartbeatInterval` (seconds,
default `30`), an idle peer is pinged; a peer that misses the pong — or whose socket closes — is
reaped and fires `Disconnected`. Inbound client pings are answered with a pong automatically; your
handler never sees control frames.

```php
$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, heartbeatInterval: 20)
);
```

Set `heartbeatInterval: 0` to disable server pings and rely on `idleTimeout` instead.

Bytes in flight count as activity, so a peer that keeps sending is never pinged. What bounds a
message that never finishes is `maxMessageWallTime` (seconds, default `60`, at least `1`): from the
first byte the server holds of an unfinished message — a frame that spans reads, or a fragmented
message still waiting for its final frame — to that final frame. Past it the session is closed with
`1008`. The supervisor checks it on its own tick — `heartbeatInterval`, or with the heartbeat off the
shorter of `idleTimeout` (30 s when unset) and `maxMessageWallTime` — so the close lands up to one tick
late. At the
default, an 8 MiB message must arrive at roughly 140 KiB/s or faster; raise the value for slower
senders.

```php
$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, maxMessageWallTime: 120)
);
```

## Allowed origins (CSWSH protection)

Since v1.5.0, pass `origins:` to `WS_Server_CLI\Configs` to restrict which browser pages may open a WebSocket handshake. Browsers send ambient credentials (cookies) on cross-site WebSocket handshakes; without an allowlist, any page a signed-in user visits can open an authenticated socket (**Cross-Site WebSocket Hijacking**, CSWSH).

```php
$WS->configure(
   new WS_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8083,
      workers: 1,
      Guards: [$CookieGuard],
      origins: ['https://app.example.com', 'https://admin.example.com:8443']
   )
);
```

- **Checked before guards.** When `origins` is non-empty, any browser upgrade whose `Origin` header is not listed is refused at once with `HTTP/1.1 403 Forbidden` (`Connection: close`) — before any authentication guard or `Events::HandshakeRequested` runs.
- **Non-browser clients still pass.** An upgrade request with **no** `Origin` header (CLI tools, backend services) is admitted by the allowlist and proceeds to your guards. When `origins` is non-empty, an empty `Origin:`, the opaque origin `null`, a malformed value, or repeated `Origin` headers are always refused with `403`.
- **Exact serialized origins only.** Each entry must be `scheme://host[:port]` with an ASCII host (punycode `xn--…` for IDNs) and no wildcard (`*`), `null`, path, query, fragment, trailing slash, or userinfo. Entries are lowercased, deduplicated, and stored with default `http`/`https` ports made explicit (`https://app.example.com:443`). Any invalid entry throws an `InvalidArgumentException` at construction.
- **Startup warning.** When `Guards` is configured with an empty `origins` list, the server logs a warning once at boot reminding you to list your page origins.

> [!IMPORTANT]
> **Upgrading to v1.5.0:** `origins` defaults to `[]` so existing cross-origin dedicated servers keep working without breaking. Every **cookie-authenticated** or **network-trusted** (e.g. `localhost` or intranet) dedicated `WS_Server_CLI` endpoint should list its page origins in `origins:`.

## Secure (wss://)

Pass a TLS stream-context array as `secure` to serve `wss://`. TLS is terminated by the transport
before the WebSocket handshake, so nothing else in your handlers changes:

```php
$WS->configure(
   new WS_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8443,
      workers: 1,
      secure: [
         'local_cert' => '/path/to/cert.pem',
         'local_pk'   => '/path/to/key.pem',
      ]
   )
);
```

Clients then connect with `new WebSocket('wss://host:8443')`.

## Reload, stop and protocol faults

Since v1.4.9, a worker that leaves — a reload, a stop or a recycle — first closes every open session
with `1001 Going Away`, so clients know the server is going and reconnect (after a reload or a recycle,
a fresh worker accepts on the same port). This holds for the dedicated server and for the sessions an
HTTP route upgraded. During a reload or a recycle, a handshake still in progress on the dedicated server
when the worker begins to drain is closed the same way once it completes, within a second; an HTTP
route that upgrades while its worker drains is answered `503` instead. Since v1.5.6, a reload also closes
a connection of the dedicated server that never started its handshake; before, such a connection held the
reload for about 15 seconds. On a stop the Close frame is best
effort: what the socket does not take at once is lost. Before v1.4.9, a reload or a stop cut the
sessions without a Close frame.

Since v1.5.9, a reload of the dedicated server also takes the listeners you added, removed or moved. See
[what a reload takes, and what needs a restart](/guide/reload/overview/#what-a-reload-takes-and-what-needs-a-restart).

```js
ws.onclose = (e) => {
   if (e.code === 1001) {
      // the server is reloading or stopping: reconnect
   }
};
```

A client frame that breaks the protocol ends its session with a Close frame carrying the reason
(`1002`, `1007` or `1009` — see *Close codes* below), then the connection closes. Since v1.4.9 this
holds too when the faulty frame arrives in the same read as other frames; before, such a connection
could end without its Close frame.

---

## Reference

### Events

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
```

`Connected`, `MessageReceived`, `Disconnected`, `ServerAdvertised`, `ServerStarted`, `ServerStopped`.
Register each with `on()`. `Connected`/`Disconnected` receive `($Session)` and come in pairs, in order: `Disconnected` fires once for a
session that got `Connected`, never before its `Connected` handler has returned (a session that goes while that handler
runs — its greeting could not be written — gets `Disconnected` once the handler is done), and a client gone before its
`101` could be written gets neither. `MessageReceived` receives
`($Session, $Message)`; `ServerAdvertised`/`ServerStarted`/`ServerStopped` receive `($Server)` —
`ServerAdvertised` fires on the process that owns the terminal (on Daemon mode, the launcher):
compose the launch banner there and call `$Server->advertise()` for the endpoint lines.

### Methods

```php
new WS_Server_CLI (Modes $Mode = Modes::Daemon)
```

Create the server. `Mode` is one of `Foreground`, `Daemon`, `Interactive`, `Monitor`, `Test`
(`Bootgly\API\Endpoints\Server\Modes`).

```php
configure (Configuring ...$Configs): self
```

Apply one **Configs** value object per concern, in any order — for the WebSocket server that is
`WS_Server_CLI\Configs` (`Configuring` is `Bootgly\ABI\Configs`). Chainable. The same Configs class
twice in one call throws an `InvalidArgumentException`; a server that never received `host`, `port`
and `workers` throws an `ArgumentCountError`.

```php
new WS_Server_CLI\Configs (
   Argument $Named = Argument::Undefined, // guard slot — never pass it
   null|string $host = null, null|int $port = null, null|int $workers = null,
   null|array $secure = null,
   null|string $user = null, null|string $group = null,
   int $heartbeatInterval = 30,
   null|int $idleTimeout = null,
   int $maxFrameSize = 1048576,
   int $maxMessageSize = 8388608,
   int $maxMessageWallTime = 60,
   array $subprotocols = [],
   bool $compression = true,
   array $Guards = [],
   array $origins = [],
   null|int $maxConnections = null,
   null|int $maxConnectionsPerIP = null,
   null|int $headroom = null,
   null|int $maxWorkerPendingBytes = null,
   null|Closure $Fallback = null,
   int $maxRequests = 0,
   float $jitter = 0.1,
   int|string $maxMemory = 0,
   bool $collectors = false,
   array $Listeners = []
)
```

Binds host/port and sets the per-connection policy — **named arguments only** (a guard slot precedes
every parameter, so a positional call raises a `TypeError`). `heartbeatInterval` is the server ping
cadence in seconds (`0` disables). `idleTimeout` reaps silent peers when heartbeat is off.
`maxFrameSize` (1 MiB) and `maxMessageSize` (8 MiB) cap a single frame and a reassembled message —
exceeding either closes with `1009`. `maxMessageWallTime` (60 s) bounds how long an unfinished
message may stay held — past it the session closes with `1008` (see *Ping / pong heartbeat*).
`subprotocols` is the server's ordered preference list.
`compression` toggles `permessage-deflate`. `Guards` is a list of handshake auth guards.
`origins` (since v1.5.0, exposed read-only as `Configs::$origins`) is an allowlist of serialized browser origins (`scheme://host[:port]`, lowercased with default `http`/`https` ports made explicit, no wildcards or `null`). Empty (`[]`) keeps origin checking off (emitting a startup warning when `Guards` is non-empty); non-empty refuses unlisted, empty, `null`, malformed or repeated `Origin` headers with `403` before guards run while still admitting clients that send no `Origin`.
`maxConnections` / `maxConnectionsPerIP` cap established connections per worker and per client IP.
`headroom` (default `32`) is the number of event-loop entries each worker keeps free for its own
dependency I/O by shedding clients earlier: clients stop at `$Event->capacity − headroom`
(`1000 − headroom` = `968` by default on PHP 8.5 `Select`, or the process's `RLIMIT_NOFILE`
budget minus `headroom` on PHP 8.6+ [Poll](/manual/WPI/Events/Poll/overview/)) even when
`maxConnections` is higher. The listener takes one of
the reserved entries and, with more than one worker, the broadcast relay another, so size it to at
least the sum of the `pool.max` of the worker's resources plus one for each of them; `0` disables it.
`maxWorkerPendingBytes` is the worker's memory budget for bytes held between reads (`null` keeps the
transport default, 64 MiB). Pending output and inbound holds — partial frames and unfinished
messages — share it, and inbound holds take at most half, so output always keeps room. Everything
held — output and inbound — is charged at what PHP's allocator spends to keep it (a held string
over about 680 KiB is charged a whole 2 MiB chunk), not at its length. When an inbound hold does not fit, the session holding the
most inbound bytes is closed with `1009` while it holds more than the asking session would hold after
this read; otherwise the asking session is. A refused output reservation drops that connection. The budget bounds bytes held between
reads, not message size: a frame or final fragment that completes within one read and the inflated
payload of a compressed message are not charged — `maxFrameSize` and `maxMessageSize` cap those.
At start the budget is lowered to half of `memory_limit`, with a warning, when it is larger: the
other half stays for what the budget does not see — `maxMessageSize`, about five times
`maxFrameSize` (decode copies) and the application's own heap. `memory_limit = -1` keeps the budget
as configured. Directly reachable servers (no proxy in front) should also set `maxConnectionsPerIP`.
`Fallback` answers plain (non-upgrade) HTTP requests — e.g. serving the client page on the same
port. `secure` is a TLS stream-context array for `wss://`. `Listeners` takes additional
`Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs\Listener` instances to serve multiple `ws://` and
`wss://` ports from one master and worker pool (see
[Multiple listeners](/manual/WPI/TCP/TCP_Server_CLI/overview/#multiple-listeners)).
`maxRequests`, `jitter` and `maxMemory` recycle a worker: past `maxRequests` accepted connections
(each worker at its own limit within ±`jitter`, default `0.1`) or past `maxMemory` bytes of real
memory (an `int`, or a size such as `'512M'`) — checked when a connection is accepted, so a
long-lived session that grows the worker's memory triggers nothing until the next connection arrives —
the worker is replaced at once: its replacement accepts on the same listener while the old worker
drains. The old worker closes its open sessions with `1001 Going Away` right away (clients reconnect to
the replacement) and leaves the slot's cross-worker broadcast mailbox to the replacement; a handshake
still in progress is closed the same way once it completes, within a second. A slot keeps one draining
worker at most: a replacement that reaches its own limit while the old worker still drains holds its
recycle — it accepts on, past `maxRequests` and `maxMemory` for up to that drain — until the old one is
gone; the master kills one still draining `drainTimeout` + 5 s after its recycle began. `maxMemory`
must stay below `memory_limit`. `0` (the default) keeps each trigger off. See
[Worker recycling](/manual/WPI/TCP/TCP_Server_CLI/overview/#worker-recycling).

`host`, `port` and `workers` carry a `null` default only because the guard slot precedes them — PHP forbids a required parameter after an optional one. They are mandatory all the same: omitting one throws an `ArgumentCountError`.

```php
on (Event&BackedEnum $Event, Closure $Callback): self
```

Register one handler for a `WS_Server_CLI\Events` case. Chainable. Registering the same event twice
throws.

```php
start (): bool
```

Boot, fork the workers and enter the event loop. Blocking in `Foreground`/`Monitor`; detaches in
`Daemon`.

```php
Session->send (string $payload, bool $binary = false, int $fragment = 0): bool
```

Send one message to this client — text by default, binary when `$binary` is `true`. Compressed
automatically when the session negotiated `permessage-deflate`. Pass `$fragment` > 0 to split the
(post-compression) payload into frames of at most that many bytes — a lead frame followed by
continuation frames — instead of a single frame.

```php
Session->ping (string $payload = ''): bool
```

Send a ping control frame; the client's pong clears the liveness timer.

```php
Session->close (int $code = 1000, string $reason = ''): bool
```

Send a close frame and tear the connection down (fires `Disconnected` — called from the `Connected`
handler, once that handler returns). Returns `true` when the
Close frame was written or queued, `false` when the session had already closed or the peer is gone.

### Session properties

`id` (int, the connection id), `ip`, `port`, `subprotocol` (negotiated, or `''`), `identity` (set by
an auth guard, or `null`), `watched` (bool, read-only: whether the heartbeat supervisor rides the
worker's supervision sweep instead of a `Timer` task). Room helpers (`join`/`leave`/`broadcast`) are documented on the
**Channels** page.

### Message properties

`payload` (string — reassembled and decompressed), `binary` (bool), `opcode` (int).

### Close codes

The codes the server sends in its Close frame, on the dedicated server and on an upgraded route alike:

| Code | Sent when |
| --- | --- |
| `1001` | The worker leaves: a reload, a stop or a recycle (`Going Away`) |
| `1002` | A client frame breaks RFC 6455: unmasked, reserved bits set, an unknown opcode, a malformed control frame or close code, a continuation out of order |
| `1007` | A text message (or a close reason) that is not valid UTF-8, or compressed data that does not inflate |
| `1008` | An unfinished message held past `maxMessageWallTime` |
| `1009` | A frame over `maxFrameSize`, a message over `maxMessageSize`, or an inbound hold over the worker's memory budget (`maxWorkerPendingBytes`) |
| `1011` | The `Connected` handler threw — the failure is reported on the `exceptions` log channel |

A client's own Close frame is echoed back with its code.
