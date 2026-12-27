# Upgrade

`Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade` is a WebSocket endpoint that an **HTTP Server CLI route**
upgrades to. Your router, its middlewares and the WebSocket share **one port**: the route calls
`$Response->upgrade($Endpoint)` and, from then on, the connection speaks WebSocket. Available since
v1.4.9.

The sessions it opens are the same `Session` objects as on the dedicated **WS Server CLI** —
`send()`, `close()`, rooms with `join()` / `broadcast()`, ping/pong and compression all work the same
way. Use the dedicated server when the WebSocket needs a port (or a process) of its own; use an
`Upgrade` when it lives next to your HTTP routes.

## Echo on an HTTP route

Build the endpoint **once, at the top level of the route file**, register its handlers with `on()`,
and capture it in the route that upgrades:

```php :filename="router/routes/Chat.routes.php";
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
use Bootgly\WPI\Nodes\WS_Server_CLI\Message;
use Bootgly\WPI\Nodes\WS_Server_CLI\Session;
use Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade;

// ! Built once, when the route file loads — before the workers fork
$Echo = new Upgrade(anonymous: true);
$Echo->on(Events::MessageReceived, function (Session $Session, Message $Message) {
   return "echo: {$Message->payload}";   // a returned string goes back as one message, of the type received
});

return static function (Request $Request, Response $Response, Router $Router) use ($Echo): Generator {
   yield $Router->route('/', fn (Request $Request, Response $Response) => $Response(body: 'Hello'), GET);
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Echo), GET);
};
```

The route file is loaded by `Router::load()` (see **HTTP Server CLI**), so the top-level code runs
once, on the master, before the workers fork. Start the project as usual and connect from a page the
same server serves:

```js
const ws = new WebSocket(`ws://${location.host}/ws`);
ws.onopen = () => ws.send('hello');
ws.onmessage = (e) => console.log(e.data);   // "echo: hello"
```

`anonymous: true` lets anyone connect — fine for an echo, not for real data: see
[Security](#security) below. A plain `GET /ws` (no WebSocket handshake) is answered `400`.

> [!IMPORTANT]
> Build the endpoint at the top level of the route file, never inside the route closure. The closure
> runs in each worker, for each request: an endpoint built there is a new one per request. And when no
> endpoint is built at the top level, the server builds no cross-worker bus: with more than one worker,
> broadcasts never leave the worker (the log says so once per worker).

How the route's response turns into the `101` — the middlewares that run first, the `Set-Cookie`
lines that travel with it, what cancels the switch — is on the
[Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/) page.

## Handlers

`on()` registers one handler per event and returns the endpoint, so calls chain:

```php
$Chat = new Upgrade(anonymous: true);
$Chat
   ->on(Events::Connected, function (Session $Session) {
      // the handshake finished — runs synchronously, must not suspend
   })
   ->on(Events::MessageReceived, function (Session $Session, Message $Message) {
      $Session->send($Message->payload, binary: true);   // reply as binary, return nothing
   })
   ->on(Events::Disconnected, function (Session $Session) {
      // the client (or the server) closed the session
   });
```

- `Connected` runs right after the `101`, and the session's frames flow only once it returns: never
  await I/O in it (a deferred database or HTTP call). A `Connected` handler that throws is reported,
  and its session is closed with `1011`.
- `MessageReceived` receives the reassembled, decompressed `Message`; a returned non-empty `string`
  is sent back as one message of the type received — text for text, binary for binary (an empty one
  sends nothing). To choose the type, or to send an empty message, call `$Session->send()` and return
  nothing. A handler that throws is reported and the session goes
  on.
- Only these three events exist on an endpoint. `HandshakeRequested` (or a second handler for the
  same event) throws an `InvalidArgumentException`: the handshake belongs to the route, and its
  middlewares authenticate it.
- An endpoint with no `MessageReceived` handler drops every message, and logs a warning at its first
  upgrade — once per worker, however many such endpoints it builds.

## Rooms and broadcasts across workers

Rooms work as on the dedicated server (see **Channels**). With more than one worker, the HTTP server
builds a cross-worker bus for its endpoints **before the fork**, so a broadcast reaches the room's
members on every worker:

```php
$Chat = new Upgrade(anonymous: true);
$Chat
   ->on(Events::Connected, function (Session $Session) {
      $Session->join('lobby');
   })
   ->on(Events::MessageReceived, function (Session $Session, Message $Message) {
      $Session->broadcast('lobby', $Message->payload, self: true);
   });
```

The bus exists only for endpoints that were built before the fork — one more reason to build them
at the top level of the route file. It is best-effort: a broadcast envelope larger than 64 KiB
reaches the members on the local worker only (the worker logs a warning the first time), and a
peer worker whose mailbox is full (one that falls behind) loses the envelope instead of stalling
the sender; each loss is counted in `Relay::$Instance->dropped`.

> [!WARNING]
> Rooms are shared by **every endpoint of the worker**: a room named `lobby` on one endpoint is the
> same room on another. Never let clients pick room names freely — a client of a public endpoint
> that joins the room your private endpoint broadcasts to receives its messages. Derive room names on
> the server (from the identity, a validated id) instead.

## Security

### Same origin by default

A browser attaches the user's cookies to a WebSocket handshake even when another site's page opens
it (unless their `SameSite` attribute stops them). Without an `Origin` check, any site a signed-in user visits could open a WebSocket to your server as that user — this is
**Cross-Site WebSocket Hijacking** (CSWSH).

So an endpoint accepts, by default, only handshakes whose `Origin` is the server's own origin: the
`Origin` host and port equal the request's `Host` (case-insensitive; a missing port is the `Origin`
scheme's default, `80` or `443`). A handshake with **no** `Origin` (a non-browser client) passes; the
opaque origin `null` (a sandboxed frame, a `file:` page) and a repeated or malformed `Origin` are
always refused with `403`.

On a plaintext server the `Origin` scheme is not compared, so a TLS-terminating proxy in front
works. On a TLS server, a same-origin `Origin` must be `https://`: an `http://` page is refused.

### Allow other origins

Pages served from other origins are allowed with `origins:`:

```php
$Chat = new Upgrade(
   origins: ['https://app.example.com', 'https://admin.example.com:8443']
);
```

Each entry is a full serialized origin — `scheme://host[:port]`, with no path, no trailing slash and
no userinfo — written as a browser sends it: the host in ASCII (an internationalized domain in
punycode, `xn--…`), each label starting and ending with a letter, a digit or an underscore, and no
wildcard (list each origin). That form binds the entries only: the `Origin` a page sends is compared
as it comes, so a host the entries refuse (a label that starts or ends with a hyphen) still passes the
same-origin rule and `['*']`. Entries are lowercased and stored with their
default port made explicit (`https://app.example.com:443`), and they add to the same-origin rule.
`['*']` allows every origin except `null`, and must be the only entry. An invalid entry —
`https://app.example.com/`, `https://*.example.com`, `https://bücher.example`, `*` next to others,
`null` — throws an `InvalidArgumentException` when the endpoint is built.

> [!WARNING]
> `['*']` turns the `Origin` check off: any site the user visits can open a session. Use it only on an
> endpoint whose route never authenticates by cookie — no identity at all, or a credential the page
> sends itself (a token). `anonymous: true` does not keep a cookie middleware's identity out of the
> session: on a route that reads the session cookie, any site can then open a session as the
> signed-in user (CSWSH).

### Behind a reverse proxy

When the proxy rewrites `Host` (to `127.0.0.1:8082`, say), the browser's `Origin` no longer matches
it and every handshake is refused. List your public origin in `origins:`.

Restrict the `Host` header too. With DNS rebinding, an attacker's domain is re-resolved to your
server's address: the browser then sends `Origin: http://attacker.example` with
`Host: attacker.example`, which match — so same-origin alone cannot tell. `Request::$allowedHosts`
refuses every request whose `Host` is not yours with `400`, before any route runs:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

Request::$allowedHosts = ['example.com', 'www.example.com'];
```

See [Request](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/) for its format.

### An identity, unless anonymous

By default an endpoint refuses with `403` a handshake that reaches it with `$Request->identity`
still `null`, and logs a warning the first time (once per worker). Authenticate the route as any
other route, with its middlewares — a browser cannot set an `Authorization` header on a WebSocket,
so a session cookie is the usual credential:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;

$Signed = new Authentication(new Authenticating(new SessionGuard(key: 'identity')));

$Chat = new Upgrade();
$Chat->on(Events::MessageReceived, function (Session $Session, Message $Message) {
   return "{$Session->identity}: {$Message->payload}";
});

return static function (Request $Request, Response $Response, Router $Router) use ($Chat, $Signed): Generator {
   yield $Router->route('/chat', fn (Request $Request, Response $Response) => $Response->upgrade($Chat), GET, middlewares: [$Signed]);
};
```

Or set the identity in the route closure, from your own check:

```php
yield $Router->route('/chat', function (Request $Request, Response $Response) use ($Chat) {
   $Request->identity = $Request->Session?->get('user');   // null → 403

   return $Response->upgrade($Chat);
}, GET);
```

The session receives `identity`, `claims` and `tokenHeaders` from the request. An endpoint has no
`Guards` and no `HandshakeRequested`: those belong to the dedicated server (see **Authentication**).
For a public endpoint, build it with `anonymous: true`.

> [!NOTE]
> Both `$anonymous` and `$origins` carry `#[Relaxation]` (`Bootgly\ABI\Syntax\Relaxation`). When
> `Rules::Relaxations` is enabled in `bootgly.Lint.php`, passing a non-default or dynamic value
> (`anonymous: true`, `origins: ['*']`, `origins: $list`, …) fails `bootgly lint check` until the
> file records a `Rules::Relaxations` `Exemption` with its reason (`symbol: 'anonymous'` or
> `symbol: 'origins'`). Passing the secure default explicitly (`anonymous: false`, `origins: []`)
> passes without an exemption. See the [Linter guide](/guide/linter/overview/#relaxations).

## Limits

Each endpoint carries its own limits and handlers: two endpoints never share them, and neither shares
the dedicated server's. The defaults are the `WS_Server_CLI\Configs` constants:

| Option | Default | Effect |
|---|---|---|
| `heartbeatInterval` | `30` (`HEARTBEAT_INTERVAL`) | Seconds between pings sent to an idle peer; `0` disables them. |
| `idleTimeout` | `null` | Seconds of inbound silence before the session is closed, when `heartbeatInterval` is `0`; `null` keeps it off. With the heartbeat on, a peer that answers pings is never closed as idle (one that misses a pong is). |
| `maxFrameSize` | `1048576` (`MAX_FRAME_SIZE`, 1 MiB) | Largest inbound frame — close `1009` past it. |
| `maxMessageSize` | `8388608` (`MAX_MESSAGE_SIZE`, 8 MiB) | Largest reassembled inbound message — close `1009` past it. |
| `maxMessageWallTime` | `60` (`MAX_MESSAGE_WALL_TIME`) | Seconds an unfinished inbound message may stay held — close `1008` past it. |
| `subprotocols` | `[]` | Supported subprotocols, in preference order. |
| `compression` | `true` | Negotiate permessage-deflate (RFC 7692). |

```php
$Feed = new Upgrade(
   anonymous: true,
   heartbeatInterval: 20,
   maxFrameSize: 65536,
   maxMessageSize: 262144,
   subprotocols: ['feed.v1'],
   compression: false
);
```

Once upgraded, the HTTP server's idle timeout no longer applies: the session's heartbeat supervisor
replaces it.

### Capacity

Each worker admits at most `$Event->capacity` minus `headroom` connections — `1000 - 32` = **968**
at the defaults on PHP 8.5 (`Select`), or the process's `RLIMIT_NOFILE` budget minus `headroom`
(capped by `maxConnections`) on PHP 8.6+ ([Poll](/manual/WPI/Events/Poll/overview/)) — and its HTTP
connections and WebSocket sessions share them. The worker's listener and
its cross-worker mailbox take their event-loop entries from that headroom, and each worker also keeps
one socket per peer worker for the bus. For more sessions, add workers (or raise `RLIMIT_NOFILE` and
`maxConnections` on PHP 8.6+).

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Server->configure(
   new HTTP_Server_CLI\Configs(host: '0.0.0.0', port: 8082, workers: 8, headroom: 64)
);
```

### Inbound memory

Unfinished inbound data — a WebSocket message still arriving, and the HTTP request bodies still
being received — shares one budget per worker: half of `maxWorkerPendingBytes` (64 MiB by default, so
32 MiB). When it is full:

- a WebSocket session that needs more is closed with `1009` — after the session holding the most is
  closed first, when it holds more than the asking one would;
- an HTTP/1.1 request body is refused with `503`, and an HTTP/2 stream body with `413` — a body never
  closes a session.

At boot, the server warns when one message of an endpoint (`maxMessageSize + maxFrameSize`) cannot
fit that budget: raise `maxWorkerPendingBytes` (and `memory_limit`), or lower the endpoint's limits.

## Reloads, stops and recycles

When a worker drains — a reload, a stop, or a recycle (`maxRequests`, `maxMemory`) — every WebSocket
session it holds is closed at once with `1001 Going Away`, so clients reconnect to a serving worker;
the dedicated **WS Server CLI** does the same. An upgrade that arrives while the worker drains is
answered `503`.

```js
ws.onclose = (e) => {
   if (e.code === 1001) setTimeout(connect, 500);   // the server is going away: reconnect
};
```

## Refusals

A refused handshake is a normal HTTP response: the route's middlewares see it, and the route may
still change it. The checks run in this order:

| Status | When |
|---|---|
| `503` | The worker is draining or recycling — or, when the response is sent, the connection is closing or the worker began draining (then with `Connection: close`). |
| `400` | The request is on an HTTP/2 stream (WebSocket over HTTP/2 is not supported). |
| `400` | The request carries a body (`Content-Length` above `0`, or `Transfer-Encoding`). |
| `400` | Not a WebSocket handshake: not `GET`, not `HTTP/1.1` (HTTP/1.0 too), no `Host`, no `Upgrade: websocket`, no `Connection: Upgrade`, or an invalid `Sec-WebSocket-Key` — a plain `GET` lands here. |
| `426` | `Sec-WebSocket-Version` is not `13`; the response carries `Sec-WebSocket-Version: 13`. |
| `400` | `Connection` lists `close`. |
| `417` | The request carries `Expect`. |
| `403` | The `Origin` is refused (see [Security](#security)). |
| `403` | No identity, and the endpoint is not `anonymous` (a warning is logged once per worker). |

---

## Reference

### Constructor

```php
public function __construct (#[Relaxation('accepts unauthenticated WebSocket handshakes')] bool $anonymous = false, #[Relaxation('allows cross-origin browser WebSocket handshakes')] array $origins = [], int $heartbeatInterval = Configs::HEARTBEAT_INTERVAL, null|int $idleTimeout = null, int $maxFrameSize = Configs::MAX_FRAME_SIZE, int $maxMessageSize = Configs::MAX_MESSAGE_SIZE, int $maxMessageWallTime = Configs::MAX_MESSAGE_WALL_TIME, array $subprotocols = [], bool $compression = true)
```

Builds an endpoint and registers it with the HTTP server. `$anonymous` accepts a handshake the route
left unauthenticated; `$origins` lists the cross-origin pages allowed besides the server's own origin
(`scheme://host[:port]`, or `['*']` alone); the other arguments are the session limits and the
negotiation options in the [Limits](#limits) table (`Configs` is `WS_Server_CLI\Configs`). Throws
`InvalidArgumentException` when an `origins` entry is not a serialized origin (an ASCII host, no
wildcard), is `null`, or is `*` next to other entries. Build it at the top level of the route file, before the workers fork.

### Methods

```php
public function on (Events $Event, Closure $Handler): self
```

Registers a session handler: `Events::Connected` (`fn (Session $Session): void`, must not suspend),
`Events::MessageReceived` (`fn (Session $Session, Message $Message): null|string`, whose non-empty
string return is sent back as one message of the type received) or `Events::Disconnected` (`fn (Session $Session): void`, run once
when a session that got `Connected` ends, never before its `Connected` handler has returned — a client gone before its
`101` could be written gets neither). It applies to
the sessions the endpoint opens from then on. Throws `InvalidArgumentException` on any other event
and on an event already registered.

```php
public function negotiate (Request $Request, array &$fields): int
```

Called by `Response::upgrade()`, never by your code. Decides, with no effect on the connection,
whether `$Request` may upgrade: returns `101` with the accept key, subprotocol and extensions in
`$fields`, or the refusal status (`400`, `426` with its `Sec-WebSocket-Version` field, `417`, `403`).

```php
public function upgrade (Connection $Connection, Request $Request, #[SensitiveParameter] array $fields, #[SensitiveParameter] string $extra): void
```

Called by the server when the `101` response is sent, never by your code. Writes the `101` (with the
response's `Set-Cookie` lines in `$extra`), opens the `Session` with the request's identity and hands the
connection over to the WebSocket framing.

### Properties

```php
public private(set) bool $anonymous
```

Whether a handshake the route left unauthenticated is accepted.

```php
public private(set) array $origins
```

The allowed cross-origin pages, lowercased and with their default port made explicit
(`https://app.example.com:443`), or `['*']`.

```php
public private(set) int $heartbeatInterval
```

Seconds between heartbeat pings sent to an idle peer (`0` disables them).

```php
public private(set) null|int $idleTimeout
```

Seconds of inbound silence before a session is closed, when the heartbeat is off
(`heartbeatInterval` `0`); `null` keeps it off.

```php
public private(set) int $maxFrameSize
```

Maximum size, in bytes, of a single inbound frame — close `1009` past it.

```php
public private(set) int $maxMessageSize
```

Maximum size, in bytes, of a reassembled inbound message — close `1009` past it.

```php
public private(set) int $maxMessageWallTime
```

Seconds an unfinished inbound message may stay held — close `1008` past it.

```php
public private(set) array $subprotocols
```

The supported subprotocols, in preference order: the first one the client also offers is chosen.

```php
public private(set) bool $compression
```

Whether permessage-deflate (RFC 7692) is negotiated.

```php
public private(set) Policy $Policy
```

The limits and handlers every session this endpoint opens carries (`WS_Server_CLI\Session\Policy`),
rebuilt by each `on()` call. A session exposes it as `$Session->Policy`.
