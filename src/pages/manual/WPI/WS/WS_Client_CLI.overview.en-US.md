# WS Client CLI

`Bootgly\WPI\Nodes\WS_Client_CLI` is a native, dependency-free WebSocket client. It runs on the same
event-driven transport as the HTTP Client CLI (`stream_select` loop, TLS via stream context) and is
wire-compatible with the **WS Server CLI** — so talking to a WebSocket endpoint is a handful of
`on()` callbacks, not a new runtime.

It speaks RFC 6455 (handshake, masked text/binary frames, fragmentation, ping/pong) and RFC 7692
(`permessage-deflate`), over `ws://` and `wss://`.

> [!NOTE]
> Per RFC 6455 §5.1 every client frame is **masked** with a fresh random key — `send()` handles that
> for you. Frames from the server are expected **unmasked**; a masked server frame is a protocol
> error and closes the connection.

## Connect to an echo server

The client is driven by callbacks. `connect()` builds the upgrade request, dials the server, and runs
the event loop until the connection closes — so it **blocks**, like running a client app:

```php
use Bootgly\WPI\Nodes\WS_Client_CLI;
use Bootgly\WPI\Nodes\WS_Client_CLI\Configs;
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;

$WS = new WS_Client_CLI();
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083)
);

$WS
   ->on(Events::Connected, function ($Session) {
      $Session->send('hello');           // the 101 was verified
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      echo $Message->payload;            // the server's reply
      $Session->close();                 // done — ends the loop
   })
   ->on(Events::Disconnected, function ($Session) {
      // the server (or this client) closed the connection
   });

$WS->connect('/');
```

`configure()` is variadic over **Configs** value objects — one per concern, applied in any order. Every
Configs is **named-arguments only**: its first parameter is a guard slot you never fill, so a positional
`new Configs('127.0.0.1', 8083)` raises a `TypeError` instead of silently binding the wrong values.
Handing two instances of the same Configs class to one call throws an `InvalidArgumentException`, and a
`configure()` that never carried `host` and `port` throws an `ArgumentCountError`.

In a real project this lives inside the project `boot` closure (see `projects/Demo/WS_Client_CLI`).

## Receive and send

`MessageReceived` is given `($Session, $Message)`:

- `$Message->payload` — the full (reassembled, decompressed) message bytes.
- `$Message->binary` — `true` for a binary message, `false` for text.

`$Session` is your handle to the connection. Send text or binary at any time, from any callback:

```php
->on(Events::Connected, function ($Session) {
   $Session->send('a text message');
   $Session->send($bytes, binary: true);            // binary
   $Session->send($big, fragment: 16384);           // split into <=16 KiB frames
})
```

## Subprotocols and headers

Offer subprotocols and add upgrade headers (e.g. `Origin`, `Authorization`) on `connect()`:

```php
$WS->connect(
   '/chat',
   headers: [
      'Origin'        => 'https://app.example',
      'Authorization' => 'Bearer ' . $token,        // handshake auth
   ],
   subprotocols: ['json', 'chat'],
);

// the server's choice, once Connected:
$Session->subprotocol;   // e.g. 'json', or '' if none
```

## Compression (permessage-deflate)

Compression is **on by default**: the client offers `permessage-deflate`, and when the server accepts
it, outbound messages are deflated and inbound ones inflated automatically — your handlers always see
plain bytes. The client honors the `no_context_takeover` flags the server answers: under
`client_no_context_takeover` (always answered by the Bootgly server) each outbound message is
compressed on its own. Inbound inflation is budgeted incrementally against `maxMessageSize`; an expansion that
crosses it is stopped with close code `1009` before the complete output is retained. Check what was
negotiated with `$Session->Deflator !== null`. Malformed compressed input is contained as a protocol
error and closes with `1007`; the zlib warning never escapes. A runtime that selectively disables
`pcntl_signal_dispatch` while leaving async PCNTL enabled is rejected before inflation. Disable the offer with
`compression: false`:

```php
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083, compression: false)
);
```

## Heartbeat

Set `heartbeatInterval` (seconds) to have the client ping an idle server and reap a peer that misses
the pong. It is `0` (off) by default — the client always answers server pings with a pong regardless:

```php
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083, heartbeatInterval: 20)
);
```

While earlier output is still waiting for the server to read it, the client does not queue one pong per
ping: it keeps only the latest ping's payload and answers it once — ahead of the next frame it queues (a
`send()` or its close frame), or when the queue drains (RFC 6455 §5.5.3). A server that keeps pinging
without reading therefore cannot grow the client's memory.

## Reconnect

Enable `reconnect` to auto re-dial after an **abrupt** drop (a peer reset or transport error with no
WebSocket close frame). Each attempt uses capped exponential backoff — `reconnectDelay` doubling up to
`reconnectMaxDelay` — for up to `reconnectAttempts` tries (`0` = unlimited). A **graceful** close (your
`$Session->close()`, a server close frame, or a protocol fault) does **not** reconnect; the loop ends.
Neither does a refused handshake — a non-`101` status, a bad accept key, an unoffered extension or
subprotocol, or a `101` head longer than 64 KiB: `Disconnected` fires with `$Session->closing === true`
and the reason is logged as a warning.

`reconnectTimeout` is a total **wall-clock budget** (in seconds) for the whole campaign — the loop always
gives up once that many seconds have elapsed since the first drop, even with `reconnectAttempts: 0`
(unlimited). This guarantees a permanently dead port (connection refused forever) cannot re-dial
endlessly; set `0` to opt out and reconnect without a time bound.

```php
$WS->configure(
   new Configs(
      host: '127.0.0.1', port: 8083,
      reconnect: true,
      reconnectAttempts: 0,    // unlimited attempts...
      reconnectDelay: 1,       // 1s, 2s, 4s, ... capped at reconnectMaxDelay
      reconnectMaxDelay: 30,
      reconnectTimeout: 60,    // ...but bounded to 60s of wall-clock total (0 = unbounded)
   )
);
```

`Connected` fires again on each successful re-handshake and `Disconnected` on each drop; the backoff
resets after a successful connection.

A reconnect sends the same URI and headers again, credentials included, so it only goes to the origin
`connect()` was called for. When `configure()` sets another host, port or TLS options meanwhile, the open
session goes on with the previous origin, but its drop does **not** reconnect, and a campaign already
waiting ends: a warning is logged and `connect()` returns. Call it again, with the headers of the new
origin:

```php
$WS->connect('/feed', ['Authorization' => "Bearer {$token}"]);

// The session dropped after `configure()` pointed the client at another origin
$WS->connect('/feed', ['Authorization' => "Bearer {$other}"]);
```

To give up a campaign, call `close()` on the session that dropped, the one `Disconnected` received
(`$WS->Session`), from a signal handler or a timer of the loop, for example. During the backoff, the
reconnection is not made and `connect()` returns. While the client is dialing, `connect()` returns when
that dial ends (`connectTimeout` at most), and the connection it opened, if any, is closed. A session of an
earlier `connect()` call gives up nothing.

## Concurrent clients

`connect()` drives **one** connection and blocks. To run **several** clients at once in a single
process — a small pool, or fan-out to multiple endpoints — give each its own `WS_Client_CLI`, `open()`
each (non-blocking), then run the shared loop once with the static `WS_Client_CLI::run()`:

```php
use Bootgly\WPI\Nodes\WS_Client_CLI;
use Bootgly\WPI\Nodes\WS_Client_CLI\Configs;
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;

$Clients = [];
foreach (['/rooms/a', '/rooms/b', '/rooms/c'] as $path) {
   $WS = new WS_Client_CLI();
   $WS->configure(
      new Configs(host: '127.0.0.1', port: 8083)
   );
   $WS
      ->on(Events::Connected, fn ($Session) => $Session->send('hi'))
      ->on(Events::MessageReceived, function ($Session, $Message) {
         echo $Message->payload;
      });

   $WS->open($path);          // non-blocking: dials, does NOT run the loop
   $Clients[] = $WS;
}

WS_Client_CLI::run();         // one shared loop; returns when the LAST connection closes
```

Each client keeps its own handlers and its own `Session`, so events never cross between connections.
Construct every client and `open()` it **before** calling `run()`.

> [!NOTE]
> `reconnect` applies to the single blocking `connect()` only. In concurrent mode an abrupt drop simply
> removes that client from the shared loop; `run()` returns once the last connection is gone.

## Secure (wss://)

Pass a TLS stream-context array as `secure` to connect over `wss://`. TLS is established before the
WebSocket handshake, so nothing else in your handlers changes:

```php
$WS->configure(
   new Configs(
      host: 'example.com',
      port: 443,
      secure: [
         'verify_peer' => true,
         // 'peer_name' is set to host automatically
      ],
   )
);
```

---

## Reference

### Events

```php
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;
```

`Connected`, `MessageReceived`, `Disconnected`. Register each with `on()`. `Connected`/`Disconnected`
receive `($Session)`; `MessageReceived` receives `($Session, $Message)`. `Connected` fires only after
the `101` response is verified (status line + `Sec-WebSocket-Accept`).

### `WS_Client_CLI\Configs`

```php
new Bootgly\WPI\Nodes\WS_Client_CLI\Configs(/* named arguments only */)
```

The target and the per-connection policy. Named arguments only — the constructor's first slot is the
`Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — (required) | Host or IP of the WebSocket endpoint. A name (and, when `$Client->resolveLiterals = true`, an IP literal) is resolved through [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) or a custom `$Resolution` closure and its addresses are dialed in turn, while `Host:` and TLS keep the host — see [Dialing a name](/manual/WPI/TCP/TCP_Client_CLI/overview/#dialing-a-name). |
| `port` | `int` | — (required) | Remote port. |
| `workers` | `int` | `0` | Inherited from the transport and kept for compatibility: `connect()` opens a single blocking connection and never forks, so it has no effect. |
| `secure` | `null\|array` | `null` | TLS stream-context array for `wss://`. `peer_name` defaults to `host` (with brackets stripped for IPv6 literals). |
| `heartbeatInterval` | `int` | `0` | Client ping cadence in seconds; `0` disables it. The client answers server pings with a pong regardless. |
| `maxFrameSize` | `int` | `1048576` (1 MiB) | Maximum accepted inbound frame payload — exceeding it closes with `1009`. |
| `maxMessageSize` | `int` | `8388608` (8 MiB) | Maximum accepted reassembled message payload — exceeding it (inflation included) closes with `1009`. |
| `compression` | `bool` | `true` | `permessage-deflate` offer toggle. |
| `reconnect` | `bool` | `false` | Auto re-dial after an abrupt drop. Graceful closes never reconnect. |
| `reconnectAttempts` | `int` | `0` | Maximum re-dial attempts; `0` = unlimited. |
| `reconnectDelay` | `int` | `1` | Base backoff in seconds, doubling each attempt. |
| `reconnectMaxDelay` | `int` | `30` | Backoff cap in seconds. |
| `reconnectTimeout` | `int` | `60` | Total wall-clock budget in seconds for the whole reconnect campaign; `0` = unbounded. |
| `handshakeTimeout` | `int` | `10` | Seconds to receive and verify the `101` after each dial; `0` = unbounded. The `101` head is capped at 64 KiB whatever this allows. |
| `closeTimeout` | `float` | `5.0` | Seconds a queued close frame may wait for a congested socket to drain before the transport is force-closed. `0` force-closes immediately when the frame cannot be written synchronously. |

### Methods

```php
new WS_Client_CLI ()
```

Create the client.

```php
configure (Bootgly\ABI\Configs ...$Configs): self
```

Adopts one Configs per concern — for this client, `WS_Client_CLI\Configs` — in any order, and returns
the client for chaining. Throws `InvalidArgumentException` on a repeated Configs class in the same call
or on a Configs this node does not accept, and `ArgumentCountError` while `host` and `port` have never
been set. Another host, port or TLS options do not touch the open session, but end its reconnect: see
[Reconnect](#reconnect).

```php
on (Event&BackedEnum $Event, Closure $Callback): self
```

Register one handler for a `WS_Client_CLI\Events` case. Chainable. Registering the same event twice
throws.

```php
connect (string $URI = '/', array $headers = [], array $subprotocols = [])
```

Generate the `Sec-WebSocket-Key`, send the upgrade `GET` (with `$headers` and any offered
`$subprotocols`), then run the event loop until the connection closes. Blocking.

```php
open (string $URI = '/', array $headers = [], array $subprotocols = [])
```

Like `connect()`, but **non-blocking**: dials and returns without running the event loop, so several
clients can be opened and then driven together by `run()`. Reconnect does not apply in this mode.
Returns the socket, or `false` on dial failure.

```php
WS_Client_CLI::run (): void
```

Run the shared event loop until every `open()`ed connection has closed. Static — call it once, after
opening all clients.

```php
Session->send (string $payload, bool $binary = false, int $fragment = 0): bool
```

Send one message — text by default, binary when `$binary` is `true`. Masked automatically; compressed
when the session negotiated `permessage-deflate`. Pass `$fragment` > 0 to split the (post-compression)
payload into frames of at most that many bytes.

```php
Session->ping (string $payload = ''): bool
```

Send a ping control frame; the server's pong clears the liveness timer.

```php
Session->close (int $code = 1000, string $reason = ''): bool
```

Send a close frame and tear the connection down (fires `Disconnected`, ends the loop). On a session that
dropped it returns `false`, and gives up its [reconnection](#reconnect), if any.

### Session properties

`subprotocol` (negotiated, or `''`), `Deflator` (non-`null` when `permessage-deflate` is active),
`established` (bool), `key` (the sent `Sec-WebSocket-Key`).

### Message properties

`payload` (string — reassembled and decompressed), `binary` (bool), `opcode` (int).
