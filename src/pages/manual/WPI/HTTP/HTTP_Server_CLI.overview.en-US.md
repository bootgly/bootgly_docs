# HTTP Server CLI

The HTTP Server CLI is the native HTTP server of the Bootgly PHP Framework. It is an event-driven, multi-worker server built on top of a non-blocking TCP infrastructure with support for PHP Fibers for asynchronous responses — everything is 100% pure PHP, with no third-party packages.

## Features

| Feature | Description |
|---|---|
| **Operation Modes** | Daemon (background), Foreground, Interactive (REPL), Monitor (live log viewer), and Test (automated) |
| **Multi-Worker** | Fork-based workers with `SO_REUSEPORT`; master auto-reforks on unexpected worker death (a slot whose boots keep failing is backed off up to 5 s) |
| **Worker Recycling** | A worker is replaced after `maxRequests` requests (each worker within ±`jitter`) or past `maxMemory` bytes — its replacement serves at once while it drains, logged as a recycle, never as a crash |
| **PHP Fibers** | Deferred async responses via `$Response->defer()`, integrated in the `stream_select` event loop |
| **Event-Driven** | `stream_select`-based event loop; non-blocking I/O, zero idle CPU usage |
| **Routing** | Static and dynamic routes with typed parameter constraints; one-time warmup cache |
| **Middleware** | Per-group pipeline via `intercept()`; onion-model execution order |
| **SSL/TLS** | Full HTTPS via PHP stream context options; bundled self-signed certs for local development |
| **HTTP/2** | Native h2 (TLS-ALPN) and cleartext prior knowledge — HPACK, multiplexing, flow control, rapid-reset protection |
| **Response Compression** | gzip, deflate, and compress via `$Response->compress()` |
| **Chunked Responses** | `Transfer-Encoding: chunked` for streaming responses |
| **Authentication** | HTTP Basic auth challenge via `$Response->authenticate()` |
| **Keep-Alive** | Automatic HTTP/1.1 connection reuse |
| **Request Body Limits** | Configurable limits for multipart fields, file parts, and non-multipart bodies |
| **Privilege Dropping** | POSIX user/group demotion after socket bind for secure privileged-port operation |
| **Project Bootstrapping** | Server lifecycle managed through Bootgly Project files, not framework commands |

## Bootstrapping with Projects

In Bootgly, servers are started by Projects — not by framework commands. Each project defines its own boot logic, including server instantiation, configuration, and handler registration.

A project file (e.g. `HTTP_Server_CLI.Project.php`) returns a `Project` instance:

```php
// A simplified shape of projects/Demo/HTTP_Server_CLI/HTTP_Server_CLI.Project.php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\API\Projects\Project;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;


return new Project(
   name: 'HTTP Server CLI',
   description: 'HTTP server demo with routing and catch-all 404',
   version: '0.1.0',
   author: 'Your Name',
   exportable: true,

   boot: function (array $arguments = [], array $options = []): void
   {
      $Server = new HTTP_Server_CLI(Mode: match (true) {
         isSet($options['i']) => Modes::Interactive,
         isSet($options['m']) => Modes::Monitor,
         default              => Modes::Daemon
      });
      $Server->configure(
         new ServerConfigs(
            host: '0.0.0.0',
            port: 8082,
            workers: 4
         )
      );
      $Server->on(Events::RequestReceived, HTTP_Server_CLI::$Router->load(__DIR__ . '/router'));
      $Server->start();
   }
);
```

To start the server, run:

```bash :toolbar="true";
bootgly project Demo/HTTP_Server_CLI start
```

Interactive mode:

```bash :toolbar="true";
bootgly project Demo/HTTP_Server_CLI start -i
```

Monitor mode:

```bash :toolbar="true";
bootgly project Demo/HTTP_Server_CLI start -m
```

## Operation Modes

The server supports multiple operation modes, selected when constructing the `HTTP_Server_CLI` instance:

| Mode | Description |
|---|---|
| `Modes::Daemon` | Forks to background. The master process becomes a session leader, dispatches signals and reaps workers. Default mode. |
| `Modes::Foreground` | Stays attached to the terminal, with the server logs (and anything a handler `echo`es) printed in front of you. |
| `Modes::Interactive` | REPL loop accepting CLI commands (`stop`, `help`, `monitor`). The prompt does not block supervision: workers are reforked and signals handled while you type (on libedit, an unfinished ESC, ^V or ^R holds timed reforks until the next key). Ctrl-D on an empty line stops the server; a non-terminal stdin (a pipe, `/dev/null`) is read line by line, and once it ends the master keeps supervising until it is stopped. |
| `Modes::Monitor` | Full-screen live log viewer: master and worker records stream into a filterable view. It does **not** watch files — ship code changes with `project reload` (see [Reload](/guide/reload/overview/)). |
| `Modes::Test` | Creates a TCP client, loads the test suite, sends HTTP requests and asserts responses. Used internally for automated testing. Like every mode, it saves PID state qualified by the bound port (e.g. `HTTP_Server_CLI.8080.json`), so it runs beside a live server only on another port. |

## Configuration

`configure()` takes **Configs** — one typed value object per concern, in any order:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs as RequestConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;

$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8082,
      workers: 4,
      maxWorkerPendingBytes: 160 * 1024 * 1024 // 160 MiB — room for two 32 MB bodies at once (memory_limit ≥ 320M)
   ),
   new RequestConfigs(
      maxBodySize: 32 * 1024 * 1024  // 32 MB — accept larger non-multipart bodies
   ),
   new ResponseConfigs(
      deferredTimeout: 2.5           // seconds — bound every parked defer()
   )
);
```

Three concerns, three classes:

| Configs | Owns |
|---|---|
| `HTTP_Server_CLI\Configs` | The server itself: bind address, workers, TLS (manual or Auto-TLS), privilege dropping, HTTP/2, health endpoint, connection caps, worker memory budget. |
| `Request\Configs` | Inbound limits: body, multipart and upload ceilings. |
| `Response\Configs` | Outbound: named response resources and the deferred budget. |

Only `host`, `port` and `workers` are required — every other field of every Configs is optional
and keeps the framework default when omitted. The full field list of each class is in the
[Reference](#reference) at the end of this page.

The call itself enforces five rules:

- **Order is irrelevant.** `configure(new ResponseConfigs(...), new ServerConfigs(...))` is the same call as the reverse — each Configs is matched by type, never by position.
- **One instance per class, per call.** Passing two `Request\Configs` in the same `configure()` throws `InvalidArgumentException` (`... received two ... instances.`) instead of letting the second silently win.
- **The first `configure()` must carry the server Configs.** `host`, `port` and `workers` have no defaults, so a first call that never sets them throws `ArgumentCountError`. Once they are set, a later pre-start call may refine a single concern on its own — `configure(new ResponseConfigs(deferredTimeout: 5))` is a valid follow-up. An empty `configure()` is rejected too.
- **Each node takes its own Configs, by exact class.** An `HTTP_Server_CLI` accepts `HTTP_Server_CLI\Configs`, `Request\Configs` and `Response\Configs` — nothing else, not even the parent `TCP_Server_CLI\Configs` (which carries the socket but no HTTP policy: scheme, ALPN, safe TLS defaults) or a subclass of an accepted Configs (whose extra fields the server could not read). Anything else throws `InvalidArgumentException` instead of being half-applied.
- **The set is checked before any of it is applied.** Those set-level rules are decided over the whole argument list first, so a call rejected on any of them leaves every process-global limit, budget and cap exactly as it was. What a single Configs *carries* is validated by its own constructor wherever it can be — an invalid response factory, or a `secure` context alongside `AutoTLS`, throws at `new`. A few checks can only run against live state while the call is applying (the Auto-TLS runtime preconditions; a resource name a response property already owns): those throw with the Configs before them already applied.

`configure()` is a **pre-start** contract: after the server crosses its start boundary the call is
refused with a logged error, and reconfiguration goes through a [reload](/guide/reload/overview/)
(`bootgly project <name> reload`), which re-executes the project and its `configure()`. Since v1.5.9 a
reload also takes changed listeners;
[what still needs a restart](/guide/reload/overview/#what-a-reload-takes-and-what-needs-a-restart) is
short: the identity (`user`, `group`), the addresses only root can bind and, on a server launched as
root with a `user`, the primary port.

### Named arguments only

Every Configs constructor opens with a guard slot — `Bootgly\ABI\Argument $Named` — that a named
call never fills:

```php
new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4); // ✅
new ServerConfigs('0.0.0.0', 8080, 4);                      // ❌ TypeError
```

A positional call binds `'0.0.0.0'` to `$Named`, which is typed as the `Argument` enum, so PHP
raises a `TypeError` before the object exists — and static analysis flags it in your editor. That
guard is why the API reads the way it does: fields can be added, reordered or retired without any
existing call silently rebinding a value that was passed by position.

### Defaults

Nothing has to be passed to get the framework defaults; this is what they are, written out:

```php
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8082,
      workers: 4,
      secure: null,                    // null — plain HTTP; an array (or AutoTLS:) switches to https://
      user: null,                      // null — no privilege dropping
      group: null,
      protocols: Protocols::Auto,      // Protocols::Auto (default) — h2 over ALPN and h2c prior knowledge
      health: null,                    // null — the built-in health endpoint is opt-in
      maxConnections: 10000,           // 10000 (default) — concurrent-connection ceiling per worker (0 = unlimited)
      maxConnectionsPerIP: 0,          // 0 (default, opt-in) — per-IP concurrent-connection ceiling
      headroom: 32,                    // 32 (default) — selector entries kept for the worker's own dependency I/O (0 = disabled)
      connectionIdleTimeout: 15,       // 15 (default) — idle reaper in seconds; writes, >= 4 KiB body progress, and parked defer() renew it (0 = disabled)
      maxWorkerPendingBytes: 64 * 1024 * 1024, // 64 MiB (default) — worker memory budget: bodies, route cache, pending output
      maxRequests: 0,                  // 0 (default, off) — requests after which a worker is recycled
      jitter: 0.1,                     // 0.1 (default) — each worker's own limit lies within ±10% of maxRequests
      maxMemory: 0,                    // 0 (default, off) — real memory (bytes, or a size like '512M') past which a worker is recycled
      collectors: false,               // false (default) — transport and loop-lag metrics in each worker
      metrics: null,                   // null — the built-in metrics endpoint is opt-in
      Access: null,                    // null — with metrics on: this host's loopback addresses, no token
      Listeners: []                    // [] — additional listeners served by the same master and worker pool
   ),
   new RequestConfigs(
      maxFileSize: 500 * 1024 * 1024,         // 500 MB (default) — max multipart body, and each file in it
      maxBodySize: 10 * 1024 * 1024,          // 10 MB (default) — max total non-multipart body
      maxHeaderFields: 100,                   // 100 (default) — max header field lines of an HTTP/1.x request (more → 431)
      maxMultipartFieldSize: 1 * 1024 * 1024, // 1 MB (default) — max size per text field value
      maxMultipartHeaderSize: 8 * 1024,       // 8 KB (default) — max size of a single part's headers
      maxMultipartFields: 1024,               // 1024 (default) — max number of text fields
      maxMultipartFiles: 1024,                // 1024 (default) — max number of file parts
      downloadsMaxBytesOnDisk: 8 * 1024 * 1024 * 1024, // 8 GB (default) — aggregate spooled-upload ceiling (counter file sealed to 0600 even under default POSIX ACLs)
      maxBodyTime: null                       // null (default) — wall-clock body deadline in seconds across HTTP/1.1 & HTTP/2 (null keeps 60 s Content-Length/multipart, 30 s chunked, 300 s HTTP/2)
   ),
   new ResponseConfigs(
      Resources: null,                 // null (default) — no project response resources registered
      deferredTimeout: 0,              // 0 (default, unbounded) — budget in seconds for a parked defer(); the per-call timeout wins
      deferredEviction: false          // false (default in 1.x) — opt in to async Eviction when a client leaves
   )
);
```

### Multiple listeners

A single `HTTP_Server_CLI` can listen on several ports at once — plain HTTP, HTTPS (HTTP/1.1-only or ALPN HTTP/2 + HTTP/1.1), and cleartext HTTP/2 (`h2c`) — under **one master process and one shared pool of workers**. Keep the primary port in `Configs` and add extra endpoints through `Listeners:` using `HTTP_Server_CLI\Configs\Listener`:

```php
use Bootgly\WPI\Modules\HTTP\Protocols;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs\Listener;

$TLS = [
   'local_cert' => '/certs/server.crt',
   'local_pk' => '/certs/server.key',
];

$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      Listeners: [
         new Listener(port: 8081, secure: $TLS + ['alpn_protocols' => 'http/1.1'], protocols: Protocols::HTTP1),
         new Listener(port: 8443, secure: $TLS, protocols: Protocols::Auto),
         new Listener(port: 8082, protocols: Protocols::HTTP2),
      ]
   )
);
```

- **Optional `host`:** omitting `host:` on a `Listener` inherits the primary `Configs::$host`. Duplicate or wildcard-overlapping `(host, port)` pairs are rejected at `new ServerConfigs(...)`; multiple ephemeral `port: 0` listeners are allowed.
- **Per-listener TLS, ALPN, health and protocol mode:** every accepted connection inherits the encryption, ALPN table, health endpoint override, and `Protocols` mode (`Auto`, `HTTP1`, `HTTP2`) of the listener that accepted it. Safe server defaults (`verify_peer => false`, `verify_peer_name => false`) apply to every TLS listener. Inside handlers, `$Request->scheme` (`'http'` / `'https'`), `$Request->secure`, `$Request->listener`, and `$Request->serverPort` reflect the accepting socket: the HTTP/1.1 L1 parser cache partitions by encryption and stamps each request's listener on reuse, while the route response cache partitions by scheme and listener so traffic across ports never collides. To expose the built-in health probe only on an internal listener, leave `Configs(health: null)` on the primary and pass `new Listener(host: '127.0.0.1', port: 9090, health: '/health')` — or pass `health: false` on any listener that should opt out of a server-wide `health` path.
- **`AutoTLS` across listeners:** `AutoTLS` may be placed on the primary listener or on any extra `Listener`, and the same `AutoTLS` instance can be shared across multiple TLS listeners (at most one distinct `AutoTLS` instance per server). Its HTTP-01 validation port cannot match any configured listener port; hot certificate swaps update only the `AutoTLS`-owned listeners with their respective ALPN offers, and HTTP-01 redirects target the `AutoTLS` listener's port.
- **Fail-closed startup and full lifecycle:** if any listener fails to bind or register on the event loop, already-bound sockets are closed before `start()` aborts. A reload does not abort for that: it leaves out an additional listener that cannot be bound, or stays on the former primary address, and logs a critical record. Each address keeps its own TLS options and protocol, and the server ends only when going on could expose one (see [Reload](/guide/reload/overview/#when-the-primary-address-cannot-be-taken)). Graceful reloads (`SIGUSR2`, chunked over `SCM_RIGHTS` batches when total listener descriptors exceed 200), worker recycling (`maxRequests` / `maxMemory`), pause/resume and crash recovery preserve every configured listener.

### Connection limits

`maxConnections` and `maxConnectionsPerIP` protect each worker against a connection-exhaustion
DoS: a client that opens connections up to the operating-system file-descriptor limit can
otherwise exhaust the FDs and per-connection memory of a single-threaded event-loop worker.

The ceiling is checked once per accepted connection (not on the per-request hot path), so it
has no effect on the throughput of established keep-alive connections. When a worker is already
at `maxConnections`, the next connection is accepted and immediately closed.

Leave `maxConnectionsPerIP` at `0` when the server sits behind a reverse proxy or load
balancer — every request then arrives from the proxy's IP, and a per-IP cap would throttle all
legitimate traffic. Enable it (a value comfortably above your real per-client concurrency) only
when clients connect to the server directly.

`headroom` (default `32`) keeps part of each worker's event-loop capacity free for the worker's own
dependency I/O — deferred responses awaiting their database or KV pools, the embedded HTTP
client — by shedding clients earlier. Each worker stops admitting clients at
`$Event->capacity − headroom` (`1000 − headroom` = `968` by default on PHP 8.5 `Select`, or
the process's `RLIMIT_NOFILE` budget minus `headroom` on PHP 8.6+ [Poll](/manual/WPI/Events/Poll/overview/));
the effective per-worker ceiling is the smaller of that and `maxConnections`. Without the
reserve, a flood of idle connections leaves every dependency wait refused. The worker's own
listener takes one of the reserved entries, so the default leaves 31 for dependency waits: size
it to at least the sum of the `pool.max` of the worker's resources plus one for the listener;
`0` disables it, and it is clamped so a worker always admits clients.

```php
// Direct-to-internet worker: cap total and per-client concurrency.
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8080,
      workers: 8,
      maxConnections: 900,      // per worker (the selector already stops clients at 1000 − headroom)
      maxConnectionsPerIP: 200, // per source IP (only safe without a fronting proxy)
      headroom: 64              // per worker: the listener + up to 63 pooled DB/KV/HTTP-client connections
   )
);
```

#### Protocol rejections

A request the decoder cannot accept (malformed head, oversized headers, more header
field lines than `maxHeaderFields`, a JSON body that could not be decoded within the worker
memory budget, unsupported version, denied `Host`, chunked-framing
violations, …) is answered with a bare status line — `400`, `408`, `413`, `414`, `417`, `431`, `501`, `503` or `505` — and the
connection is closed. The error bytes travel through the same ordered writer as every
other response: if a response body is still being flushed to a slow client, the error
drains **behind** the owed bytes instead of splicing into them, the connection stops
reading further input, and the close happens only after the drain — bounded by the
worker's pending-output budget and the write stall deadline. On HTTP/2 the same
ordering applies to the closing `GOAWAY` frame, so it always lands on a clean frame
boundary.

A response that ends its connection may reach a client that is still sending: a rejection
decided from the request head (a `413` for a `Content-Length` over the limit, a `414`, a
malformed multipart `boundary`) usually arrives while the body is on its way, and a client may
pipeline a request behind a `Connection: close` one. So after a response that ends the
connection (`Connection: close`, a rejection), the server does not drop the socket at once:
once the response is out, it shuts its sending side and keeps reading —
and discarding — what the client still sends, until the client closes, 64 KiB or 2 seconds,
whichever comes first (a lingering close, RFC 9112 §9.6). The client reads the whole response
instead of a connection reset. Over TLS the server first sends its `close_notify`, so the
client reads the response and then a clean end of the TLS stream.

A response that ends its connection (`Connection: close`) and is still being written to a
slow client ends the reading too: a request the client pipelines behind it is read and
dropped, never handled nor answered (RFC 9112 §9.6). And a client that shuts its sending
side after its request (a half-close) still receives the response bytes the server had
already queued for it when the half-close arrived; then the connection closes. TCP cannot
tell a half-close from a client that left, so the server treats it as the client leaving: a
deferral still parked when the connection closes is cancelled (see *When the client leaves*),
and the requests pipelined behind it are not answered.

### Memory budget

A worker keeps some bytes in memory between events: the request bodies it is still receiving,
the responses the [route cache](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/) keeps for replay, and the
output a slow client has not read yet. All of them draw on one budget per worker,
`maxWorkerPendingBytes` (64 MiB by default), split in shares:

| Share | Holds | At most |
|---|---|---|
| Bodies | unfinished request bodies (HTTP/1.1 and HTTP/2), the parsed HTTP/1.1 heads they keep, multipart text fields, and the request each parked `defer()` keeps — about 36 KiB for the generation parked around it, its body, its head (HTTP/1.x; an HTTP/2 stream's head is held with the stream) and what is parsed from it (form fields, cookies, query vars, languages and credentials — whatever the deferred work parses is charged when it parses it) | half the budget |
| Cache | route cache entries (`cache: ['TTL' => ...]`) | a quarter of the budget |
| Output | pending output, partial request heads, the requests an HTTP/1.1 client pipelines behind a parked `defer()` (up to one 64 KiB read per connection, charged as the whole read), HTTP/2 connection state and decoded heads | the rest — never less than a quarter |

A body that arrives whole in the same read as its head — with `Content-Length` or chunked — is never
held between events while it is received, so it draws nothing from the budget then; only a body
that is still arriving is charged, together with the parsed head it keeps (a parked `defer()`
charges the request it keeps, body included — see Bodies above).

Bytes are charged at what PHP's allocator spends to keep them, not at their length: a string over
about 680 KiB is charged a whole 2 MiB chunk (strings that size pack poorly once they grow), and a
10 MB body costs 10 MB plus one page. That is what `memory_limit` counts, so the budget holds what
the worker really spends.

When a share is full, the server refuses instead of growing:

- a request body that does not fit is answered `503 Service Unavailable` and the connection is
  closed (HTTP/1.1); on HTTP/2 only that stream is refused, with `413`,
  or `503` for the text fields of a multipart form;
- a `defer()` whose request does not fit throws `Decoders\Bodies\Refusal` before the work starts,
  and so does a read of form fields, cookies, query vars, languages or credentials inside the
  deferred work that does not fit; left uncaught, the request is answered `503 Service Unavailable`
  and nothing is reported as an error;
- a JSON body whose decoded structure could not fit the bodies share — PHP arrays can spend fifty
  times the bytes they decode — is answered `413 Request Entity Too Large` and the connection
  closed, before any handler runs (HTTP/2: that stream only). The bound is taken from the body
  without decoding it: what is inside a string does not count, a body over a quick estimate is
  priced array by array, and an object keyed by numbers is priced as PHP grows its table. A body
  that is not one JSON document — NDJSON, concatenated or compressed JSON — is not refused:
  `$Request->fields` decodes nothing from it, and the route reads it raw from `$Request->input`.
  Typical JSON payloads of about 1 MB — bulk records, tabular rows, nested API objects — fit the
  defaults; raise `maxWorkerPendingBytes` and `memory_limit` together for larger ones;
- the route cache evicts its oldest entries first; a response that still does not fit is served
  without being cached;
- requests pipelined behind a parked `defer()` that do not fit — or that pass one 64 KiB read —
  close their connection, which cancels the parked work;
- output that does not fit — or that passes the 12 MiB a single connection may hold
  (`TCP_Server_CLI::$maxPendingBytes`, at the same footprint) — drops that connection; on HTTP/2
  only that stream is reset.

At start, the server checks the budget against `memory_limit`. A worker keeps at least half of
`memory_limit` for the memory no budget sees — building responses, string copies, your
application's own objects — so a budget above half of it is lowered, with a warning:

```
Worker memory budget (maxWorkerPendingBytes) lowered from 67108864 to 33554432 bytes to fit memory_limit 64M: ...
```

`memory_limit = -1` (no limit) keeps the budget as configured. The check runs once, in the master,
before the workers fork: an `ini_set('memory_limit', ...)` made later, inside a worker, does not
move it.

What the defaults hold at once, with `memory_limit` at 128M or more:

- 3 unfinished request bodies of 10 MB (the default `maxBodySize`; multipart file parts stream to disk
  and do not count);
- 8 cached responses of about 1 MB — or many more small ones;
- about 850 parked `defer()` requests with small heads — fewer when the deferred work parses more;
- 32 slow clients each holding 1–2 MB of unread output, when nothing else is held.

To accept larger bodies, raise the budget and `memory_limit` together — `memory_limit` at least
twice the budget. Two raw ceilings still apply on top: the unfinished bodies of one worker hold at
most 64 MiB of raw bytes (`Decoders\Bodies::$maxWorkerBodySize`), and over HTTP/2 the bodies of one
connection at most 10 MiB (`Decoder_HTTP2::$maxConnectionBodySize`; its open forms have a
[limit of their own](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/#receive-a-form-with-files)); the start warning names the one
a `maxBodySize` cannot fit. Set `memory_limit` in `php.ini`, which a
[reload](/guide/reload/overview/#caveats) reads again, or with `-d memory_limit=`, which a reload keeps
since v1.5.6 (not on macOS).

```php
// php.ini: memory_limit = 320M
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      maxWorkerPendingBytes: 160 * 1024 * 1024 // bodies may hold 80 MiB: two 32 MB bodies at once
   ),
   new RequestConfigs(
      maxBodySize: 32 * 1024 * 1024
   )
);
```

A `maxBodySize` body that could never fit the bodies share would be refused every time: the server
logs a warning at start when that is the case.

### Idle connections

Every established connection is supervised by the transport idle reaper. Over each
`connectionIdleTimeout` window (default `15` seconds), a connection stays alive as long as at least
one of three things happens: the *server* completes a write, the peer makes meaningful inbound
progress (`>= 4 KiB` of request body or HTTP/2 `DATA` payload), or the connection still carries
pending work. Any of those renews the lease for another `connectionIdleTimeout`; once the connection
stays idle across the window, the worker closes it.

Active uploads (`Content-Length`, `multipart/form-data`, `chunked`, and HTTP/2 `DATA` streams) that
sustain at least `4 KiB` per `connectionIdleTimeout` window therefore renew their idle lease instead
of being cut off at `connectionIdleTimeout`. Slow drips below `4 KiB` per idle interval do not renew
the lease — an anti-RUDY floor aligned across HTTP/1.1 and HTTP/2 — and neither do incomplete
HTTP/1.1 request headers, discard/lingering states, or idle HTTP/2 connections.

Protocol-level deadlines are enforced independently on the worker's once-a-second sweep, even when
`connectionIdleTimeout` is `0` or larger than the deadline:

- **5 s** for incomplete HTTP/1.1 request headers (closed silently without a response).
- **30 s** for HTTP/1.1 `chunked` bodies (and at most **5 s** for trailers once the terminal zero chunk arrives, still within the 30 s ceiling).
- **60 s** for HTTP/1.1 `Content-Length` bodies, and for `multipart/form-data` bodies over HTTP/1.1 and HTTP/2.

HTTP/1.1 body deadlines are anchored when body decoding begins and are never refreshed per packet.
When one expires — even if the peer stops sending bytes — the server answers
`HTTP/1.1 408 Request Timeout` and immediately releases worker body memory (plus spooled-upload disk
quota, open file handles, and temporary files for multipart uploads). Terminate uploads that
legitimately need longer than those ceilings at a reverse proxy.

**Pending work** is a deferred response parked on the reactor — a `defer()` waiting on a database, an
upstream call or any `$Response->wait()`. It writes nothing while it waits, but its generation is
attached to the connection (see *Teardown ownership* below), so the reaper spares it for as long as it
is parked. The lease is not permanent: once the deferral answers, the connection falls back to the
ordinary keep-alive rule and is reaped after the next silent window.

Two consequences worth knowing:

- The reaper never bounds a deferred response. Use `Response\Configs(deferredTimeout:)` — or the per-call
  `defer($work, timeout:)` — for that; see *Deadlines* under *Deferred Response Lifecycle*. A deferral
  that parks with no deadline of its own (`Readiness::read($socket)` defaults to none) and no budget
  holds its connection and its Fiber until the client leaves — bound it, or rely on `maxConnections`.
- The window is coarse by design: the supervisor runs once a second on the worker's event loop, so a
  reap lands between `N` and `N+1` seconds after the last observed activity. On a custom event loop
  without [recurring timers](/guide/timers/overview/), the fallback runs on the whole-second `Timer` alarm and
  polls every `N` seconds instead, so a reap after activity can take up to `2N` to `2N+1` seconds.

Long-lived protocols behave differently. A WebSocket session **replaces** the reaper with its ping/pong
supervisor right after the upgrade, so `connectionIdleTimeout` no longer applies to it; a protocol of your
own does the same with `Connection::watch()` (see
[Connection supervision](/manual/WPI/TCP/TCP_Server_CLI/overview/#connection-supervision)). A Server-Sent
Events stream instead **renews** the lease from its own supervisor, which runs every
`min(10, interval, heartbeat)` seconds and never slower than the connection's own expiration — so a
short `connectionIdleTimeout` only makes that supervisor tick more often. `connectionIdleTimeout: 0`
disables idle expiration while keeping the protocol-level deadlines above active — still use it only
behind a proxy that enforces its own idle timeout.

### Worker recycling

A worker lives as long as the server unless something replaces it, and everything it accumulates
stays with it (see [Process Model](#process-model)). To bound what a long-lived worker gathers — a
leak in a library, a cache without eviction, a fragmented heap — let the server replace workers on
its own:

```php
new ServerConfigs(
   host: '0.0.0.0',
   port: 8082,
   workers: 4,
   maxRequests: 10_000, // recycle a worker after about 10 000 requests...
   jitter: 0.1,         // ...each worker at its own limit, within ±10% (the default)
   maxMemory: '96M'     // ...or as soon as its real memory passes 96 MiB
)
```

`maxMemory` must stay below PHP's `memory_limit` (`128M` by default) — past it a worker dies with a
fatal error before it could recycle: raise `memory_limit` in `php.ini` (or with `-d memory_limit=`) to
use a larger ceiling, such as `'256M'` under a `memory_limit` of `512M`.

- **What counts.** Every request the worker dispatches to your application: each request a
  keep-alive connection carries counts once, and so does each HTTP/2 stream. A request refused
  before dispatch (a JSON body over its decode bound, answered `413`) does not.
- **`jitter`** keeps workers from recycling together. Each worker draws its own limit when it boots,
  inside its own band of `maxRequests ± jitter`: with 4 workers, `10_000` and `0.1`, the first draws
  between 9 000 and 9 500, the second between 9 500 and 10 000, and so on. A replacement draws again
  inside its band. A fraction from `0` to `1`; `0` gives every worker exactly `maxRequests`.
- **`maxMemory`** is compared with `memory_get_usage(true)` — the memory the worker took from the
  system — at every request it dispatches: the request that finds the ceiling passed is still
  answered, then the worker recycles. An `int` of bytes, or a size string (`'512M'`, `'1.5 GB'`)
  read by `Bytes::parse()`. A worker may stay past it for up to one drain of its slot's previous
  worker (see *One draining worker per slot* below).
- **`0` turns a trigger off** — both are off by default. A negative value, a `jitter` outside
  `0`–`1` or a size that does not parse throws `InvalidArgumentException` when the Configs is built.

When a trigger fires, the worker answers that request — over HTTP/1.x, with `Connection: close` —
and tells the master, which **forks its replacement at once** on the slot's own pre-bound listener:
the old worker and the new one overlap, so the slot never goes without a worker accepting. The old
worker then **drains like a [reload](/guide/reload/overview/#what-happens-to-the-open-connections)
drain** — it stops accepting, finishes what is in flight and does not wait for idle clients:

- an **idle HTTP/1 keep-alive connection** (between two requests, nothing pending on it) is closed at
  once, and every other one as soon as its work ends; a request that arrives on one meanwhile is
  answered with `Connection: close` — a deferred response, a stream or an error response included;
- a **connection that lingers** after its last response (the lingering close above: its sending side
  shut, what the client still sends discarded) is left to it — it ends within 2 seconds — so a client
  still sending is not answered with a connection reset;
- an **HTTP/2 connection** gets a GOAWAY at once: its open streams finish, a stream it opens after is
  refused (`REFUSED_STREAM`, which clients retry on a new connection) — never counted toward the
  rapid-reset budget, however many a busy client sent before it read the GOAWAY, and no later GOAWAY
  names a higher stream — and it is closed once no stream is left on it;
- a **connection that never answered a request** is left alone (its client may be sending its first
  one): it is served, or closed with the worker. A reload, which leaves nobody serving until its last
  worker is gone, closes it instead when nothing was received on it.

What still waits is the work in flight: requests being handled, deferred responses, streams and
uploads. The old worker exits once it holds no connection — checked once a second, and after
`TCP_Server_CLI::$drainTimeout` (30 s) at most, when the connections still open are closed:

```text
NOTICE: Worker (PID: 50609) recycling: 9731 requests reached its limit of 9731; draining...
NOTICE: Worker #1 (PID: 50609) recycling, forking its replacement...
NOTICE: Worker #1 recovered (new PID: 51400)
NOTICE: Worker #1 (PID: 50609) recycled.
```

A recycle is not a crash: it is never logged as one, and it ends — never extends — the backoff
streak of a slot whose workers keep dying at boot. A worker that exits with status 75 without having
announced a recycle (at boot, say) is a crash all the same. A recycle triggered by memory says
`its memory passed maxMemory (268435456 bytes) after 4120 requests` instead.

Worth knowing:

- **No window without a worker.** New connections reach the replacement while the old worker drains;
  none waits for the drain, none is dropped. In Foreground and Daemon mode the master forks the
  replacement as soon as the worker announces its recycle; in Monitor mode within its 30 ms turn; in
  Interactive mode — whose prompt cannot wait on the announcement — within 50 ms while recycling is
  on. A worker that exits before the master heard it is logged `recycled, reforking` instead and
  reforked at once.
- **One draining worker per slot, and a deadline.** A slot drains one worker at a time, so nothing
  cuts a drain short: a slow download, a long poll or an upload on the old worker keeps its whole
  `drainTimeout`. Its replacement, if it reaches its own limit meanwhile, **holds its recycle**: it
  answers on — still accepting, past `maxRequests`, and past `maxMemory` for up to that one drain —
  until the master tells it the old worker is gone (it reads that go once a second), then recycles
  and logs `held its recycle while its slot's previous worker drained; recycling now`. A retiree still
  draining `drainTimeout` + 5 s after its recycle began (a handler that blocks) is killed
  (`killed, still draining past its deadline`), which lets the slot's next recycle go too. The server
  never runs more than 2 × `workers` workers, and a client that pins a draining worker only delays
  its slot's next recycle, by one drain at most.
- **`maxMemory` must be reachable.** `start()` refuses to start (`Server not started: …`, exit 1)
  when it is not above the memory a worker starts with (every worker would recycle at its first
  request, and every replacement after it) or not below `memory_limit` (PHP's fatal limit would come
  first). A `reload` never stops a serving instance for it: its fresh master logs
  `Reloaded without a memory ceiling: …` and serves on with the ceiling off until the next start. A
  worker whose own boot takes it past `maxMemory` serves on with its memory ceiling off and logs an
  error saying so.
- **Paused servers stay paused.** A replacement forked while the server is paused boots paused;
  `resume` resumes it with the others — switching between the Monitor and Interactive consoles keeps
  the server paused. A draining worker accepts nothing, so a pause leaves it alone.
- **Retirees are still the server's.** Commands, `logs -f`, `stats` and `connections` reach a worker
  that is draining its recycle, `status` counts it, and `stop` ends it.
- **Auto-TLS startup.** A worker that recycles while the server is still proving its certificate
  to every worker is no lost worker: its slot is reforked once startup completes — inside that
  barrier the replacement waits for it. A draining worker ignores a later certificate swap: it no
  longer accepts, and its open connections keep the certificate they negotiated.
- **Recycling is not a reload.** It replaces one worker, forked from the running master; a code
  change still needs [`reload`](/guide/reload/overview/), which replaces the master and every worker.
- **Test mode never recycles**: its master never reforks a worker.

### SSL/TLS

Pass a `secure` array of PHP stream context options on the server Configs to enable HTTPS. The server automatically switches the scheme to `https://`:

```php
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 443,
      workers: 4,
      secure: [
         'local_cert'  => '/path/to/certificate.pem',
         'local_pk'    => '/path/to/private-key.pem',
         'verify_peer' => false,
      ]
   )
);
```

For local development, Bootgly ships self-signed certificates at `@/certificates/`:

```php
secure: [
   'local_cert' => BOOTGLY_ROOT_DIR . '@/certificates/localhost.cert.pem',
   'local_pk'   => BOOTGLY_ROOT_DIR . '@/certificates/localhost.key.pem',
   'verify_peer' => false,
],
```

> [!NOTE]
> For production, use certificates from a trusted CA such as Let's Encrypt.

For a certificate the server obtains and renews by itself, pass an `AutoTLS` instance in the
`AutoTLS:` parameter instead of the `secure:` array — see the [Auto-TLS](/guide/auto-tls/overview/) guide:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\AutoTLS;

$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 443,
      workers: 4,
      AutoTLS: new AutoTLS(
         domains: ['example.com'],
         email: 'admin@example.com'
      ),
      user: 'www-data',
      group: 'www-data'
   )
);
```

`secure:` and `AutoTLS:` are mutually exclusive — one certificate source, never two. Passing both
throws `InvalidArgumentException` at construction.

### HTTP/2

The server speaks HTTP/2 natively on the same port and routes. With `secure` set, ALPN
advertises `h2,http/1.1` automatically; in cleartext, clients connect with prior
knowledge — no setup at all (restrict to HTTP/1.x with `protocols: Protocols::HTTP1` or
dedicate the port to HTTP/2 with `protocols: Protocols::HTTP2` on the server Configs):

```bash
curl -s --http2-prior-knowledge http://127.0.0.1:8080/ -w '%{http_version}\n'
# 2
```

Handlers don't change — `$Request->protocol` reports `'HTTP/2'`. Negotiation modes,
HPACK, multiplexing, flow control, built-in limits and current caveats are covered in
the **[HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/)** page.

### Privilege Dropping

When binding to privileged ports (< 1024), the process must start as root. Use `user` and `group` to drop to a non-privileged identity immediately after the socket is bound:

```php
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 443,
      workers: 4,
      secure: [ /* ... */ ],
      user: 'www-data',
      group: 'www-data'
   )
);
```

> [!WARNING]
> Both `user` and `group` require the `posix` PHP extension and must be run as root initially.

When a project is mounted, `Demotable` provisions the worker-writable subdirectories under `projects/<Name>/storage/` by default, or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` when `BOOTGLY_STORAGE_DIR` is set in the environment (while keeping `storage/pids/` global at the kit root). For shared group-writable ancestors (such as POSIX group-ACL deployments), set the sticky bit with `chmod +t <dir>` (`1775`) — or remove group write with `chmod g-w <dir>`; world-writable ancestors are refused until cleared with `chmod o-w <dir>`. On initial exclusive creation of the spooled-upload quota counter file, `Downloads::open()` also clamps the inode explicitly to `0600` and re-verifies both descriptor and path so default POSIX ACLs cannot widen its mode beyond owner-only. See [Privilege Dropping](/manual/WPI/TCP/TCP_Server_CLI/overview/#privilege-dropping) for the full provisioning matrix.

### Metrics endpoint

`metrics:` turns on a built-in endpoint that serves every worker's metrics, merged, as Prometheus
text (v0.0.4) — or as the JSON exporter's document when the request's `Accept` names
`application/json`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Access;

$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      metrics: '/metrics',
      // Who may scrape — by default only this host's loopback addresses, without a token
      Access: new Access(allow: ['10.0.0.0/8'], token: getenv('METRICS_TOKEN') ?: null)
   )
);
```

- **Before the middleware pipeline.** Like `health`, a request to the path — with any trailing
  slashes and any query — never reaches a middleware or a route. `GET` and `HEAD` scrape; any other
  method gets a `404`. Every scrape it answers carries `Cache-Control: no-store`.
- **The policy sees the socket peer**, never an address a header carries. The peer must fall inside
  `allow`; with a token set, the request must carry it as `Authorization: Bearer <token>` (compared
  in constant time). Without a token, a request that carries a forwarding header (`Forwarded`,
  `X-Forwarded-For`, `X-Real-IP`, `Via`, …) is refused: it came through a proxy, whose own address is
  the peer.
- **A refused scrape is a `404` with an empty body** — no metrics, and the same answer for a wrong
  token as for a missing one.
- **No policy that opens it to everyone.** Ranges covering every IPv4 or every IPv6 address without a
  token throw `InvalidArgumentException` when the `Access` is built; a token shorter than 32
  characters or outside the RFC 6750 `b64token` alphabet does too. Without a token the server logs a
  warning at start naming the path and the allowed addresses.
- **What is exported.** `metrics` turns `collectors` on, and each worker records the HTTP request
  metrics (`Telemetry`) unless the application booted them already. The registry is
  `Observability::$Instance` — instruments the application pushes there are exported as well.
- **Workers merge through files.** Each worker writes its snapshot to
  `projects/<Name>/storage/observability/<instance>/worker-<pid>.json` when a project is mounted
  (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; or `storage/observability/<instance>/worker-<pid>.json` when unmounted; `0600`, atomic) every 5 seconds and when it
  stops; the master creates that directory (`0700`) before forking, refuses to start when it is a
  link, belongs to another user or is open to others, and removes it at an orderly stop. A scrape
  merges the answering worker's live registry — written to its own file first, so the next scrape
  never shows less — with the other workers' files; the counters and
  histograms of a worker that is gone are folded by the master into the instance's retired totals,
  so the merged counters never go back. A worker that dies without stopping loses at most its last
  5 seconds; a restart or reload starts the totals from zero.
- **A snapshot that cannot be written is loud.** When a worker cannot write its snapshot — the
  directory removed or read-only, a full disk, invalid UTF-8 — it logs one warning naming the
  directory and the cause per failure streak, and one more only when the cause changes, and every
  scrape that worker answers until a write lands again is a `503` with an empty body and
  `Cache-Control: no-store`, never a frozen `200`. A `NaN` or infinite sample is no failure: it is
  written as the token the text exposition prints (`NaN`, `+Inf`, `-Inf`). A snapshot larger than
  4 MiB is still refused without a warning: the scrape keeps exposing the worker's last written
  snapshot.
- **Off by default**, and off it costs one `null` compare per request.

Scrape recipes — Prometheus job, reverse proxy, containers, OTLP push — are in the
[Observability](/guide/observability/overview/) guide.

## Events

The `on()` method registers callbacks for server lifecycle and request handling:

| Event | Callback | Description |
|---|---|---|
| `Events::RequestReceived` | `callable` | Required — handles each incoming HTTP request. |
| `Events::ServerAdvertised` | `?callable` | Optional — launch banner; fires on the process that owns the terminal (on Daemon mode, the launcher). Exceptions are caught and logged without aborting the server. |
| `Events::ServerStarted` | `?callable` | Optional — fires after all workers are up. On initial startup, an uncaught exception fails startup; on a `SIGUSR2` reload, it is caught and logged so the reloaded server stays online. |
| `Events::ServerStopped` | `?callable` | Optional — fires after all workers are stopped. |

### `Events::RequestReceived`

Called by each **worker** process for every incoming HTTP request. Receives the `$Request` and `$Response` objects.

```php
$Server->on(
   Events::RequestReceived,
   function ($Request, $Response) {
      return $Response(body: 'Hello, World!');
   }
);
```

For larger applications, load routes from the project's `router/` folder with `Router::load()`:

```php
$Server->on(Events::RequestReceived, HTTP_Server_CLI::$Router->load(__DIR__ . '/router'));
```

> [!IMPORTANT]
> The `Events::RequestReceived` handler runs inside each **worker** process. State is not shared between workers — use shared memory or external stores (Redis, DB) for inter-worker communication.

### Loading routes

`Router::load()` is the canonical way to wire routes. It points at the project's `router/` folder and returns the request handler passed to `Events::RequestReceived`:

```php :filename="HTTP_Server_CLI.Project.php";
$Server->on(Events::RequestReceived, HTTP_Server_CLI::$Router->load(__DIR__ . '/router'));
```

Inside the folder:

- **`router/router.index.php`** — a manifest listing the active route set names. Each name resolves to `router/routes/<Name>.routes.php`. List more than one to compose several sets into a single handler.
- **`router/routes/<Name>.routes.php`** — a route set: a generator-closure `(Request, Response, Router): Generator` that `yield`s its routes.

```php :group="router-load"; :tab="router.index.php"; :breadcrumb="router > router.index.php";
// Manifest of active route set names
return [
   'Database',           // active
   // 'Authentication',  // uncomment to also load (sets are composed in order)
];
```

```php :group="router-load"; :tab="Database.php"; :breadcrumb="router > routes > Database.php";
// A route set (generator-closure)
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;

return static function (Request $Request, Response $Response, Router $Router): Generator {
   yield $Router->route('/users', fn (Request $Request, Response $Response) =>
      $Response->JSON->send(['ok' => true]), GET);
};
```

A single set is returned directly; multiple sets are composed (`yield from` each) into one handler. The folder is also the router home — reserved for a future `router.Config.php` defaults file.

```php
Router::load (string $path): Closure
```

Reads `$path/router.index.php` (a manifest of route set names), resolves each name to `$path/routes/<Name>.routes.php`, and returns a single handler closure (composing multiple sets with `yield from`). Throws `InvalidArgumentException` when the index or a named set is missing, or when a set does not return a `Closure`.

### serverAdvertised

Fires once at launch on the process that **owns the terminal** — on Daemon mode, the launcher (so the banner survives the detach); on the other modes, the master right before its loop. Compose the project's launch banner here and call `advertise()` for the endpoint lines:

```php
use const Bootgly\CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;

$Server->on(
   Events::ServerAdvertised,
   function ($Server) {
      CLI->Terminal->Output->render('@.;@#green:✓ My project started@;@.;');
      $Server->advertise();
   }
);
```

`advertise()` prints the bound endpoint: `Local:` always and `Network:` when the bind covers external interfaces — the machine's first non-loopback IPv4, also exposed as `$Server->network`. It is muted on the Test runner and on fully muted output.

### serverStarted

Fires in the **master** process after all workers have been forked and the server socket is bound. Use it to register timers or set up master-side state. On Daemon mode the master's terminal is already detached — render the launch banner in `serverAdvertised` instead.

Available `$Server` properties inside the callback:

| Property | Type | Description |
|---|---|---|
| `$Server->host` | `string` | Bound host address. |
| `$Server->port` | `int` | Bound port number. |
| `$Server->socket` | `string` | Scheme prefix — `http://` or `https://`. |
| `$Server->network` | `null\|string` | First non-loopback IPv4 of the machine — `null` when none is resolvable. |

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;

$Server->on(
   Events::ServerStarted,
   function ($Server) {
      // Master-side setup — timers, schedulers, registries...
   }
);
```

### serverStopped

Fires in the **master** process after all workers have been terminated. Use it for cleanup or final output.

```php
use const Bootgly\CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;

$Server->on(
   Events::ServerStopped,
   function ($Server) {
      $Output = CLI->Terminal->Output;
      $Output->render('@.;@#yellow:■ HTTP Server stopped@;@.;');
   }
);
```

### Full Example

```php
use const Bootgly\CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;

$Server
   ->on(Events::RequestReceived, fn ($Request, $Response) => $Response(body: 'Hello, World!'))
   ->on(Events::ServerAdvertised, function ($Server) {
      $Output = CLI->Terminal->Output;

      $Output->render('@.;@#green:✓ HTTP Server started@;@.;');
      $Server->advertise();
      $Output->render('  @#green:● Ready for connections@;@..;');
   })
   ->on(Events::ServerStopped, function ($Server) {
      $Output = CLI->Terminal->Output;
      $Output->render('@.;@#yellow:■ HTTP Server stopped@;@.;');
   });
```

## Server Lifecycle

The server follows a well-defined status lifecycle:

```
Booting → Configuring → Starting → Running → Paused → Stopping
```

- **Booting**: Internal initialization (logger, connections, event loop, process manager).
- **Configuring**: The Configs handed to `configure()` are adopted — host, port, workers, TLS, request limits, response resources.
- **Starting**: SAPI is booted, POSIX signals are installed, workers are forked.
- **Running**: Workers are processing requests in the event loop.
- **Paused**: Server socket is removed from the event loop — no new connections are accepted. Existing connections continue.
- **Stopping**: Workers are terminated, PID/lock files are cleaned up.

## Master/Worker Architecture

The server uses a **multi-process** architecture with `fork()`:

- The **master** process manages the lifecycle: signal handling, worker recovery, and coordination.
- Each **worker** process creates its own server socket using `SO_REUSEPORT`, so they all independently bind to the same port. This avoids contention on a shared socket. The worker hands the server's signals to its event loop, which runs their handlers between callbacks (see [Select](/manual/WPI/Events/Select/overview/)).
- A worker past `maxRequests` or `maxMemory` tells the master, which forks its replacement at once while the old worker drains and exits on purpose — logged as a recycle; a slot keeps one draining worker at most (its next recycle waits for it), and the master kills one still draining `drainTimeout` + 5 s later (see [Worker recycling](#worker-recycling)).
- When a worker dies unexpectedly, the master automatically reforks a replacement at the same index via `SIGCHLD` handling. A slot whose workers die before entering their event loop three times in a row is reforked after 0.5 s, doubling up to 5 s, and about one in N new connections waits for that attempt; a refused fork is retried every second instead of ending the master.
- Socket options per worker: `backlog: 102400`, `SO_KEEPALIVE`, `TCP_NODELAY`.

```
Master Process
├── fork() → Worker 1: socket bind → event loop
├── fork() → Worker 2: socket bind → event loop
├── ...
└── fork() → Worker N: socket bind → event loop
```

## Event Loop

Each worker automatically selects [Poll](/manual/WPI/Events/Poll/overview/) (`Io\Poll`: `epoll`/`kqueue`/`poll`) on PHP 8.6+ and falls back to [Select](/manual/WPI/Events/Select/overview/) (`stream_select()`) on PHP 8.5 to handle:

- **Incoming connections**: Accepted and registered for read monitoring.
- **Request reading**: Raw TCP data is decoded into HTTP requests.
- **Response writing**: Encoded HTTP responses are written to client sockets.
- **PHP Fibers**: The event loop integrates with PHP Fibers to support deferred (asynchronous) responses. See `$Response->defer()` for details.

On PHP 8.5 (`Select`), each worker admits up to 1000 descriptors per table (bounded by `stream_select()`, stopping clients at `1000 − headroom` = 968 by default). On PHP 8.6+ (`Poll`), `FD_SETSIZE` no longer caps the worker: `$Event->capacity` follows the process's soft `RLIMIT_NOFILE` minus open descriptors and reserve, so a worker can scale up to `maxConnections` (or unlimited when `maxConnections: 0`) within the OS file-descriptor limit while still reserving `headroom` entries for the listener and deferred database, KV and HTTP-client I/O. `maxConnections`, `maxConnectionsPerIP` and `headroom` ([Connection limits](#connection-limits)) cap admission per worker. When Fibers are active, the loop operates in non-blocking mode (polling); otherwise, it blocks until I/O is available, ensuring zero idle CPU usage.

## Process Model

Every worker boots your project once — routes, classes, objects — and then serves request after
request from its event loop. Nothing is torn down between requests. If you come from PHP-FPM,
that is the one idea that changes how you write code; if you come from Swoole, Workerman or
RoadRunner, it is the model you already know, with the differences listed in
[Coming from Swoole](#coming-from-swoole).

### What survives between requests

Global variables, static properties, `static` variables inside functions and closures, and every
object created while the routes were registered live as long as the worker — they are **not**
reset when a request ends:

```php
yield $Router->route('/count', function (Request $Request, Response $Response) {
   static $count = 0; // lives as long as the worker
   $count++;

   return $Response(body: 'pid=' . getmypid() . " count={$count}");
}, GET);
```

Two things follow from it:

- **Never keep per-request data in them.** A value you put in a static or a global is still
  there — with the previous request's content — when the next request arrives.
- **Keep in-process caches bounded.** Anything that only grows (an array cache without eviction,
  a list you append to per request) grows for the whole life of the worker — unless
  [worker recycling](#worker-recycling) replaces it after `maxRequests` requests or past
  `maxMemory` bytes. [`reload`](/guide/reload/overview/) restarts every worker gracefully.

Use this to your advantage for things that are expensive to build and safe to share: parsed
configuration, compiled templates, prepared statements, connection pools.

### Workers do not share memory

Each worker is a separate process with its own copy of everything above. With `workers: 2`, the
`/count` route counts per worker:

```text
pid=50609 count=1
pid=50608 count=1
pid=50609 count=2
```

State that must be the same for every worker belongs outside the process — the
[Cache](/guide/cache/overview/) `shared` driver (System V shared memory, same host), `apcu`,
Redis or the database:

```php
use Bootgly\ABI\Resources\Cache;

$Visits = new Cache(['driver' => 'shared', 'prefix' => 'visits:']);

yield $Router->route('/visits', function (Request $Request, Response $Response) use ($Visits) {
   return $Response(body: (string) $Visits->increment('home')); // 1, 2, 3... across workers
}, GET);
```

### Read the request from `$Request`, answer through `$Response`

PHP's request superglobals are not populated: `$_GET`, `$_POST`, `$_COOKIE`, `$_FILES` and
`$_REQUEST` stay empty, and `$_SERVER` describes the CLI process, not the request. The
functions that write to the SAPI do not reach the client either. Use the objects every handler
receives:

| Instead of | Use |
| --- | --- |
| `$_GET['page']` | `$Request->queries['page']` |
| `$_POST['name']` | `$Request->fields['name']` |
| `$_FILES['avatar']` | `$Request->files['avatar']` |
| `$_COOKIE['theme']` | `$Request->Cookies->get('theme')` |
| `$_SERVER['REQUEST_METHOD']`, `$_SERVER['REQUEST_URI']` | `$Request->method`, `$Request->URI` |
| `$_SERVER['REMOTE_ADDR']` | `$Request->address` |
| `$_SERVER['HTTP_X_TOKEN']`, `getallheaders()` | `$Request->Header->get('X-Token')` |
| `session_start()`, `$_SESSION` | `$Request->Session` |
| `header('X-Frame-Options: DENY')` | `$Response->Header->set('X-Frame-Options', 'DENY')` |
| `setcookie('theme', 'dark')` | `$Response->Header->Cookies->append(new Cookie('theme', 'dark'))` |
| `echo`, `print` | `return $Response(body: '...')` |
| `exit`, `die` | `return $Response` |

`Cookie` is `Bootgly\WPI\Modules\HTTP\Server\Response\Raw\Header\Cookie`. Output written with
`echo` goes to the worker's standard output — your terminal in foreground mode, nowhere in
daemon mode — never to the client. See [Request](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/)
and [Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/) for the full API.

Read the request while your handler runs. Once the response is written, the server drops the head
the connection's `$Request` held — its headers, cookies, URI, query and the credentials decoded from
them — so an idle keep-alive connection keeps no request in memory, beyond a short head of standard
fields it may reuse for an identical next request. A later read of that object is not reliable: it
may find them empty, or already describing the next request. Deferred work reads its own snapshot instead
(see [Deferred Responses](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)); an SSE stream mounted
in a synchronous route keeps its `$Request` head — headers, cookies, URI, query and credentials — for
as long as it streams (its body and fields are released like any other request's).

### `exit()` ends the worker

`exit()` and `die()` terminate the worker process itself. The client gets an empty reply, every
other connection that worker held is dropped, and the master forks a replacement — which starts
with fresh state:

```text
WARNING: Worker #1 (PID: 50609) crashed, reforking...
NOTICE: Worker #1 recovered (new PID: 51400)
```

Return a response instead; to stop early, return it from wherever you are.

### One request at a time per worker

A synchronous handler runs from start to finish before its worker reads the next request.
Nothing else runs in that worker in the middle of your handler, so a global you set at the top
of a handler is still yours at the bottom.

The flip side: **a blocking call blocks every connection of that worker.** With one worker, a
route that spends 1.5 s in a CPU loop made a trivial route on another connection wait 1.2 s.
`sleep()`, a blocking HTTP client (`file_get_contents('https://...')`, curl), PDO and any other
synchronous I/O have the same effect — and `sleep()` is also cut short by any signal the worker
handles (a `Timer` alarm, a reload), so it is not even a reliable delay.

Bootgly is pure PHP: it cannot turn PHP's blocking functions into non-blocking ones behind your
back. Use the clients that park on the event loop instead:

- **SQL** — the [ADI Database](/guide/database-dbal/overview/) PostgreSQL and MySQL drivers.
- **Redis** — `$Response->KV`, the [KV](/manual/ADI/Databases/KV/overview/) facade's Redis
  driver awaited through [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#await-key-value-work)
  (the [Cache](/guide/cache/overview/) `redis` driver is blocking, and so is the KV facade's own
  `await()`).
- **HTTP** — the upstream client in [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/).

Spread CPU-heavy work across workers, or move it to a [queue](/guide/queues/overview/).
[Performance](/guide/performance/overview/) covers worker and pool sizing.

### Deferred work interleaves at `wait()`

`$Response->defer()` runs your work in a Fiber. Every `$Response->wait()` hands the worker back
to the event loop, and other requests run until the Fiber resumes. This is the only place where
two requests interleave inside one worker — and there, shared state is shared:

```php
yield $Router->route('/hello', function (Request $Request, Response $Response) {
   $name = (string) ($Request->queries['name'] ?? '');

   return $Response->defer(function (Response $Response) use ($name): void {
      $GLOBALS['name'] = $name; // ❌ one global per worker, shared by every request

      $until = microtime(true) + 1;
      while (microtime(true) < $until) {
         $Response->wait(); // other requests run here
      }

      $Response->send("Hello, {$name}! (the global now says {$GLOBALS['name']})\n");
   });
}, GET);
```

Two overlapping requests on the same worker, `?name=alice` then `?name=bob`, answer:

```text
Hello, bob! (the global now says bob)
Hello, alice! (the global now says bob)
```

Keep everything a deferral needs in local variables or in the closure's `use` list — `$name`
above stays correct. Read the request through the closure's parameters, never through a copy of
the route's `$Request`/`$Response` kept aside: the rules are in
[Deferred Responses](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/).

### Code changes need a reload

A worker loads your code once. Editing a file changes nothing until the workers are replaced:
run [`project reload`](/guide/reload/overview/) — graceful, in-flight requests finish. No mode
watches the disk for you yet. A reload also resets every in-process state described above.

### Coming from Swoole

The rules are mostly the ones you already follow: globals persist per worker, workers do not
share memory, superglobals are empty, `exit()` kills the worker. What differs:

- **No implicit concurrency.** Swoole can hook blocking functions into coroutines, so any I/O
  call may switch to another request mid-handler. Bootgly never switches implicitly: requests
  interleave only at an explicit `wait()` inside `defer()`.
- **No hooks for blocking functions.** The price of the above — PDO, curl and `sleep()` block the
  worker. Use the native async clients listed earlier.
- **`Swoole\Table` → Cache `shared`.** Cross-worker state on one host is the `shared` Cache
  driver; across hosts, Redis or the database.
- **`max_request` → `maxRequests`.** Off by default; set it, with `jitter` and `maxMemory`, on the
  server Configs — see [Worker recycling](#worker-recycling).
- **`sendfile` → streamed.** See [Static Files](#static-files).

## Deferred Response Lifecycle

A deferred response (`$Response->defer()`) outlives the handler that created it: the client can vanish and the worker can shut down while the deferred work is still parked — and on HTTP/2 the connection keeps serving its other streams (on HTTP/1.1 the requests pipelined behind it wait for its answer). Three collaborating pieces make that safe.

Deferred work that calls an upstream through a response resource (`$Response->Upstream->request()`, see [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/)) parks the same way: the dial, the TLS handshake and the response wait all suspend the Fiber on the worker reactor, so the worker keeps serving its other connections — and when the deferral settles, normally or because the client left, the resource releases every upstream connection it opened.

All three are **pay-for-use**. A synchronous request that nothing observes allocates none of them — no exchange, no token, no weak map.

### The exchange: one request's terminal owner

An `Exchange` is opened only when something observes request admission — booting `Telemetry`, for instance, or a listener that is not `passive` on `Request\Events::Received`. It reaches its terminal state exactly once, whether the request ended with a response or was cancelled:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Exchange;

$Exchange->observe(static function (Exchange $Exchange, null|int $code): void {
   // $code is the final status code — or null when the exchange was cancelled.
});
```

- **Terminal exactly once.** A re-entrant or repeated finish is a no-op.
- **A late observer still fires**, immediately, with the retained result — registering after the transition is not a silent no-op.
- **Observers are contained.** One that throws cannot suppress another, nor break teardown.
- **The exchange retains only the status code**, never the terminal `Response`. Holding the response would pin its request, body and resources for as long as any listener kept the token.
- **It carries its own opening and end times.** `$Exchange->started` is the monotonic `hrtime(true)` stamp taken when the exchange was opened, and `$Exchange->ended` the one taken at its terminal transition, before any observer runs (`0` while it is open). A terminal observer times the exchange as `($Exchange->ended - $Exchange->started) / 1e9` seconds without keeping per-request state of its own — even when it is handed the exchange after it finished.

### Cancellation is not a status

When the transport or the scheduler tears down work before a response became observable, the exchange finishes with `$code === null`.

Bootgly does **not** invent a status class for that case — there is no synthetic `499`. A cancelled exchange closes its core accounting (it counts as a request, its duration is observed, it leaves the in-flight gauge) and contributes nothing to the per-class response counters. See the [Observability](/guide/observability/overview/) guide for how that shows up in metrics.

### Scheduler capability

Deferring an **observed** exchange requires the reactor to implement `Bootgly\ACI\Events\Cancelling`, a marker over `Contextualizing` that adds no methods:

```php
use Bootgly\ACI\Events\Cancelling;
use Bootgly\ACI\Events\Contextualizing;

interface Cancelling extends Contextualizing {}
```

The marker exists because an observed exchange must be closed *deterministically* when its work is cancelled — a scheduler that cannot guarantee that would strand in-flight accounting forever. Bootgly's own `Select` reactor implements it, so this only concerns you if you replace the reactor: a custom scheduler implementing `Contextualizing` alone makes an observed `defer()` fail early, before the request is cloned or uploaded files are moved.

The base `Scheduler` contract also carries `interrupt()` — how a deadline reaches a parked Fiber (see *Deadlines* and the Reference). A custom scheduler must implement it.

### Teardown ownership

`Ownership` binds teardown owners to a transport or protocol scope — a connection, an HTTP/2 stream — without adding public methods to those non-final classes:

```php
use Bootgly\WPI\Endpoints\Servers\Ownership;

Ownership::attach($Connection, $Owner);   // $Owner implements Disconnecting
Ownership::detach($Connection, $Owner);   // its work completed normally
Ownership::close($Connection);            // notify every attached owner exactly once
```

- **Exactly once, always.** Attaching to an *already closed* scope notifies the owner immediately, and a second attach of the same owner does nothing — including a re-entrant attach from inside its own `disconnect()`.
- **Closing costs nothing when nobody attached**, which is the common case for every connection and every HTTP/2 stream: the scope keeps a terminal marker and no collections.
- **A closed scope never reopens.** `detach()` on it is ignored, so a late attach can never be notified twice.

### Deadlines

A parked deferral is bounded by a **budget**, in seconds: the server-wide `deferredTimeout` of
`Response\Configs` (default `0` = unbounded) or, taking precedence, the per-call `timeout` of `defer()`.
The budget is armed only when the work actually parks, and disarmed the moment its generation settles
— normally, through a nested handoff, or by teardown — so a completed deferral never leaves a stale
deadline behind for the Fiber that will be reused next.

When it elapses, the reactor delivers a `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Timeout` at
the Fiber's suspension point — **before** the exchange settles. The deferred work sees it exactly like
any other exception thrown from `$Response->wait()` (or from a resource call built on it): its `catch`
and `finally` run, and it may still select its own answer:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Timeout;

yield $Router->route('/report', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      try {
         // 'Upstream' is an HTTP response resource registered in Response\Configs(Resources:)
         $Upstream = $Response->Upstream->request('GET', '/report');
         $Response->JSON->send(['code' => $Upstream->code]);
      }
      catch (Timeout $Timeout) {
         $Response(code: 504, body: "The upstream took longer than {$Timeout->timeout}s.");
      }
   }, timeout: 2.5);
}, GET);
```

Left unhandled by the work, the `Timeout` is offered to the route's `Recovering` middlewares, then to
the global pipeline's (see *Error Boundaries and Deferred Work* on the
[Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) page); unhandled by them too, it is answered
with a clean `503 Service Unavailable` — the environment's error page, without a throwable trace. A
warning is logged with the request line and the budget either way. The same budget bounds a `Recovering`
middleware that parks inside `recover()` — one budget re-armed for the boundary walk, then the clean `503`.
The exchange finishes with that `503`, so telemetry counts a `5xx` response, not a cancellation. One
budget per generation: a deferral that catches the `Timeout` and parks again is not re-armed.

**Live streaming deferrals (`$Response->SSE->stream()`, `$Response->Stream->open()`, `$Response->open()`):**
the pre-head `deferredTimeout` stops the instant a live non-`HEAD` response head hits the wire,
so long-lived relays are never cut by `deferredTimeout` (while deferrals that never commit a head
still expire on time). Once the head is out, output stalls are bounded by `maxWriteWallTime` and
producer silence by the stream's optional `idleTimeout`; after the stream closes (or on `HEAD`),
any lingering Fiber work is bounded again. Committing a live stream also releases the fixed
deferred-generation overhead from the worker's inbound bodies share (keeping remaining headers
and buffered POST bodies charged) so thousands of idle streams leave ordinary deferrals and
uploads working, while `Response\Configs(maxStreams:)` (default `2_048`) and a real-time
`memory_limit` headroom guard (`min(32 MiB, memory_limit / 4)`) reject excess streams with `503`
before emitting any bytes.

### When the client leaves

By default in Bootgly 1.x (`deferredEviction: false`), if the connection — or the HTTP/2 stream —
closes while a deferral is parked, its generation is cancelled and the Fiber is **never resumed**:
no `catch` block runs, because nothing is thrown into it, and no `Recovering` middleware is
consulted. The reactor releases the Fiber at its next safe point instead, outside any queue walk,
and PHP unwinds it — every pending `finally` runs right away, before the worker waits for I/O again.

To let `finally` cleanups await `Database`, `KV`, `HTTP`, `S3` or `sleep()` **asynchronously**
without holding the worker, opt in to **eviction** — server-wide via
`Response\Configs(deferredEviction: true)` or per call via `$Response->defer($work, evict: true)`
(pass `evict: false` to opt one route back out):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction;

yield $Router->route('/export', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      try {
         $rows = $Response->Database->fetch('SELECT build_export()')->rows;
         $Response->JSON->send($rows);
      }
      catch (Eviction $Eviction) {
         // Always rethrow Eviction before any broad catch (Throwable)
         throw $Eviction;
      }
      catch (Throwable $Throwable) {
         $Response(code: 500, body: 'Export failed');
      }
      finally {
         // Runs asynchronously inside the grace window — other clients are served meanwhile
         $Response->Database->fetch('DELETE FROM export_locks WHERE token = $1', ['...']);
      }
   }, evict: true);
}, POST);
```

Keep these rules in mind in both modes:

- **Default mode (`deferredEviction: false`).** Do not rely on `wait()`, `sleep()`, `HTTP` or `S3`
  inside `finally`: `HTTP` and `S3` throw `LogicException` ("must be used inside a live deferred
  context"), while direct `wait()` and positive `sleep()` calls return immediately without parking
  and throw `Response\Eviction` after 256 calls (`sleep(0)` always returns at once) so a retry loop
  whose `finally` throws cannot spin the worker forever. `Database` and `KV` run in synchronous mode
  (the worker answers no other request until each operation ends, so keep them short; see
  [After the client left](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#after-the-client-left)).
  An active `transact()` is always abandoned and rolled back even if the work catches an error from
  its own cleanup.
- **Opt-in eviction (`deferredEviction: true` / `evict: true`).** On the next reactor pass, the
  parked wait throws one `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction` (`extends Error`,
  implements `Bootgly\ACI\Events\Abandonment`). Any broad `catch (Throwable)` in the work **must**
  rethrow `Eviction` first — otherwise it treats a client disconnect like an application failure
  and can run follow-up writes after the client left. `Recovering` middlewares are never consulted.
  The evicted work gets a grace window (`Evictions::$grace`, `10` seconds by default — **not**
  shortened by a shorter `defer(timeout:)` budget) to finish its `finally` awaits asynchronously,
  accounted inside the worker's inbound memory share (half of `maxWorkerPendingBytes`, shared with
  live deferred request bodies). Graceful reloads (`SIGUSR2`), worker recycles and graceful stops
  (`SIGTERM`) wait for running evicted cleanups within `$drainTimeout` / `$stopTimeout`. If the
  inbound memory budget cannot accommodate the evicted Fiber at disconnect, no `Eviction` is thrown
  and the Fiber is destroyed immediately at its wait (unwinding `finally` blocks synchronously).
  Once an admitted Fiber outlives `$grace`, it is destroyed: the `finally` block in progress is
  abandoned at its wait, and any outer `finally` blocks still unwind.
- **Request and Response handles.** Use the `$Response` handed to your closure, not the ambient
  `WPI->Response` in default mode. Read the `Request` snapshot your closure received (its second
  argument, or `$Response->Request`) — never the route's `$Request`, which the server has already
  scrubbed and reused. Read uploaded files before the wait: their temporary files are deleted when
  the client leaves, while posted `$Request->fields` remain readable.

A `Fiber::getCurrent()` kept in a variable across a `wait()` pins the Fiber to its own stack and
defeats prompt release — read it, use it, `unset()` it.

## Static Files

Bootgly serves files itself — no Nginx or Apache in front. There are two paths, one per job:

- **`Statics`** (Web platform) for the assets your pages load: stylesheets, scripts, images,
  fonts. Served inline, with the right media type and a browser cache policy.
- **`$Response->upload()`** for downloads and large files: streamed from disk in slices, never
  loaded whole into memory, with byte ranges, over HTTP/1.1 and HTTP/2.

Neither uses the `sendfile(2)` system call. [Why, and what that means](#why-there-is-no-sendfile)
is explained below.

### Serve your site's assets

Put the files in the project's `statics/` folder and register one catch-all route for them:

```text
projects/Blog/
├── router/routes/Blog.routes.php
└── statics/
    ├── app.css
    └── logo.png
```

```php
use Web\App\Statics;

yield $Router->route('/statics/:file*', new Statics, [GET, HEAD]);
```

Pages reference them by URL:

```html
<link rel="stylesheet" href="/statics/app.css">
<img src="/statics/logo.png" alt="Logo">
```

The response carries the media type mapped from the extension and a cache policy for the
browser:

```text
HTTP/1.1 200 OK
Content-Type: text/css; charset=UTF-8
Cache-Control: public, max-age=3600
Content-Length: 4400
```

`Statics` maps 26 common extensions — CSS, JavaScript, JSON and source maps, HTML, SVG, the web
manifest and the usual image, font, video, PDF and WebAssembly formats. An unknown extension is
sent as `application/octet-stream`. A path that leaves the `statics/` folder (`../`, encoded or
not) or names a missing file answers `404`, and so do dotfiles (`.env`, `.git/config`) and PHP
sources, even when they exist in the folder — only `.well-known/` (RFC 8615) is served, for files
such as `security.txt`.

The constructor takes the folder, the route parameter, the `Cache-Control` value, `precompressed`
(pre-compressed sidecars, below), and the bounded per-worker LRU memory cache controls (`maxMemory`,
`maxFileSize`, `revalidate` — see [In-memory asset cache](/manual/Web/App/overview/#in-memory-asset-cache)). For
fingerprinted file names (`app.3f9a1c.css`) that never change, let browsers keep them for a year:

```php
yield $Router->route('/statics/:file*', new Statics(cache: 'public, max-age=31536000, immutable'), [GET, HEAD]);
```

### Revalidate and compress

Add the [`ETag` and `Compression`](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)
middlewares to the route. `ETag` goes first — outermost — so the tag describes the compressed
bytes that actually go on the wire:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Compression;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;
use Web\App\Statics;

yield $Router->route('/statics/:file*', new Statics, [GET, HEAD], middlewares: [new ETag, new Compression]);
```

The first request gets the gzipped body and a tag; a browser that sends the tag back gets an
empty `304`:

```text
HTTP/1.1 200 OK
Content-Encoding: gzip
ETag: W/"f060e02266f84f8e"
Content-Length: 73

HTTP/1.1 304 Not Modified
ETag: W/"f060e02266f84f8e"
```

`Compression` gzips an eligible body on every request. To spend that CPU once, at build time, write
`<name>.br` / `<name>.gz` beside the assets and serve them with `new Statics(precompressed: true)`
— see [Pre-compressed assets](/manual/Web/App/overview/#pre-compressed-assets). `Compression`
leaves those already-encoded answers alone.

### Keep `Statics` for web assets

`Statics` caches eligible web assets (up to `maxFileSize`, 512 KiB by default) inside a bounded
per-worker LRU memory cache (`maxMemory`, 16 MiB by default), validating against disk on every hit
(`revalidate: 0.0` by default) and reading larger files on demand. That is the right trade for
stylesheets, scripts, icons and fonts — small files, served often, that the browser then
caches. It is the wrong one for video, large PDFs or downloads of many megabytes: stream those
with `upload()`, as shown next, or serve them from a CDN.

### Send downloads and large files

`$Response->upload()` streams a file from the project directory:

```php
yield $Router->route('/reports/latest', function (Request $Request, Response $Response) {
   return $Response->upload('storage/files/report.pdf');
}, GET);
```

- The file is read in **slices** — up to 1 MiB at a time on HTTP/1.1, sized by the stream's
  flow-control window on HTTP/2 — and written as the connection accepts them. When the client is
  slow, the rest waits for the next writable event: the worker keeps serving its other
  connections meanwhile.
- `Range` requests are answered with `206 Partial Content`, including multi-range
  `multipart/byteranges`, on HTTP/1.1 and HTTP/2.
- The path is confined to the project directory; anything outside answers `403`.

`upload()` writes **download** headers: `Content-Type: application/octet-stream`,
`Content-Disposition: attachment` and `Cache-Control: no-cache, must-revalidate`, so the browser
saves the file instead of showing it.

### Stream a large file the browser displays

For a video, a large PDF or anything else the page should show, call `upload()` and then replace
the headers it wrote — they are serialized only after the handler returns. The file is still
streamed, with ranges:

```php
yield $Router->route('/media/intro.mp4', function (Request $Request, Response $Response) {
   $Response->upload('storage/media/intro.mp4');

   // ? Only a single-body answer (the whole file or one range) carries these headers
   if ($Response->Header->get('Content-Disposition') !== '') {
      $Response->Header->set('Content-Type', 'video/mp4');
      $Response->Header->set('Content-Disposition', 'inline');
      $Response->Header->set('Cache-Control', 'public, max-age=3600');
   }

   return $Response;
}, GET);
```

Keep the `Content-Disposition` check: a request for several ranges at once is answered as
`multipart/byteranges`, whose `Content-Type` must not be replaced, and error answers (`403`,
`416`) set neither header. The
[Response manual](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/#send-file-contents-inline) covers
this recipe, offsets, ranges and the file identity checks.

### Why there is no `sendfile`

Nginx (with `sendfile on`) and Swoole's `$response->sendfile()` ask the kernel to copy a file
straight to the socket with `sendfile(2)`, without the bytes passing through the application.
PHP exposes no `sendfile()` function, and Bootgly needs no extension, so every byte it serves
goes through PHP: read a slice, write it to the non-blocking socket. The same path carries TLS
(which encrypts in PHP's OpenSSL layer anyway) and HTTP/2 framing.

In practice:

- **Application assets and downloads** — serve them from Bootgly as shown above.
- **Heavy static traffic** — large media, many megabytes per page, high request volume — put a
  CDN or a reverse proxy (Nginx, Caddy) in front and let it serve or cache those files. Your
  Bootgly workers then spend their time on application requests.

### The route response cache is not for assets

The [route response cache](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/)
(`cache: ['TTL' => 60]`) replays prebuilt responses from memory, but it steps aside in exactly the
situations assets live in: a request that carries a `Cookie` (a browser sends its session cookie
with every asset request of your site), a request that came through a proxy
(`X-Forwarded-*`), a route that has middlewares (so not together with `ETag`), and any server
with a global middleware. For assets, rely on `Cache-Control` and a CDN instead.

### Without the Web platform

`Statics` ships with the Web platform. A project that uses only the HTTP Server serves its
assets with the recipe above — `upload()` plus the inline headers, with the `Content-Type` of
each file — or with `upload()` alone for downloads.

The full `upload()` signature is in the [Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)
manual; the `Statics` constructor is in the [Web App](/manual/Web/App/overview/) manual.

## Reference

### `HTTP_Server_CLI->configure()`

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Adopts one Configs per concern — `HTTP_Server_CLI\Configs`, `Request\Configs`, `Response\Configs` — in any order, and returns the server for chaining. Throws `InvalidArgumentException` on a repeated Configs class in the same call or on a Configs this node does not accept, and `ArgumentCountError` while `host`, `port` and `workers` have never been set. After the server crossed its pre-start boundary the call is refused with a logged error and changes nothing.

Which Configs a node accepts is not guesswork: every node declares it in two class constants,
`TRANSPORT` (the Configs carrying the socket) and `CONFIGS` (every Configs class it applies).

```php
protected const string TRANSPORT = HTTP_Server_CLI\Configs::class;
protected const array CONFIGS = [
   HTTP_Server_CLI\Configs::class,
   Request\Configs::class,
   Response\Configs::class
];
```

Subclassing a node means re-declaring both — a subclass that adds its own Configs but inherits
the parent's constants would accept the parent's Configs and configure only what the parent knows.

### `HTTP_Server_CLI\Configs`

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs(/* named arguments only */)
```

The server itself. Named arguments only — the constructor's first slot is the `Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — (required) | Bind address. Use `'0.0.0.0'` to listen on all interfaces. When set to `'0.0.0.0'`, domain defaults to `localhost`. |
| `port` | `int` | — (required) | Listen port. |
| `workers` | `int` | — (required) | Number of forked child processes. Each worker binds its own socket via `SO_REUSEPORT`. |
| `secure` | `null\|array` | `null` | Secure SSL/TLS stream context options. When provided, the scheme switches to `https://`. Mutually exclusive with `AutoTLS`. |
| `user` | `null\|string` | `null` | POSIX user name to demote the process to after binding. |
| `group` | `null\|string` | `null` | POSIX group name to demote the process to after binding. |
| `AutoTLS` | `null\|AutoTLS` | `null` | Managed certificate lifecycle (ACME): bootstrap, background issuance, hot swap and renewal. Mutually exclusive with `secure` — passing both throws `InvalidArgumentException`. See the [Auto-TLS](/guide/auto-tls/overview/) guide. |
| `protocols` | `null\|Protocols` | `null` (= `Protocols::Auto`) | Served HTTP protocol mode (`Bootgly\WPI\Modules\HTTP\Protocols`): `Auto` (HTTP/1.x + HTTP/2), `HTTP1` (HTTP/1.x only), or `HTTP2` (HTTP/2 only — `h2` ALPN and immediate `Decoder_HTTP2` dispatch). See the [HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/) page. |
| `enableHTTP2` | `null\|bool` | `null` | Deprecated (`1.5.0`, removed in `2.0.0`): use `protocols`. `false` maps to `Protocols::HTTP1`. Passing both `protocols` and `enableHTTP2` throws `InvalidArgumentException`. |
| `health` | `null\|string` | `null` | Built-in health-check endpoint path (e.g. `'/health'`). GET/HEAD requests to that exact path are answered before the middleware pipeline, so no user middleware can break a probe. `null` keeps it off. |
| `maxConnections` | `null\|int` | `null` (= `10000`) | Maximum simultaneously-established connections **per worker**. Connections accepted past this ceiling are immediately shed (accepted, then closed) to bound file-descriptor and memory use under a connection-flood DoS. `0` disables the limit. Evaluated once per accept — never on the per-request hot path. |
| `maxConnectionsPerIP` | `null\|int` | `null` (= `0`) | Maximum simultaneously-established connections **from a single peer IP**. Opt-in: `0` means unlimited, because a reverse proxy collapses every client onto one source IP — enable it only when the peer IP is the real client. |
| `headroom` | `null\|int` | `null` (= `32`) | Event-loop entries each worker keeps free for its own dependency I/O (deferred DB/KV waits, the embedded HTTP client) by shedding clients earlier: once a worker holds `$Event->capacity − headroom` connections (`1000 − headroom` on PHP 8.5 `Select`, or `RLIMIT_NOFILE` budget minus `headroom` on PHP 8.6+ `Poll`), the next one is accepted and immediately closed, so the effective ceiling is the smaller of that and `maxConnections`. The listener takes one of these entries, so size it to at least the sum of the `pool.max` of the worker's resources plus one. `0` disables it; it is clamped so a worker always admits clients. Sets `TCP_Server_CLI::$headroom`. |
| `connectionIdleTimeout` | `null\|int` | `null` (= `15`) | Seconds an established connection may stay idle — no completed server write, no `>= 4 KiB` inbound body/`DATA` progress (slow drips below `4 KiB` per interval do not renew the lease), and no pending work retained on it — before the worker closes it. A parked deferred response counts as pending work, so it is never reaped as idle. `0` disables idle expiration; HTTP/1.1 `5 s` header, `30 s` chunked / `5 s` trailer, and `60 s` `Content-Length` / `multipart/form-data` body deadlines remain enforced independently. Whole seconds: the supervisor runs once a second on the worker's event loop, so a reap lands between `N` and `N+1` seconds after the last observed activity. |
| `maxWorkerPendingBytes` | `null\|int` | `null` (= `64 MiB`) | Worker memory budget: the bytes one worker may hold between events — unfinished request bodies (at most half), route cache entries (at most a quarter) and pending output — charged at their allocator footprint. Lowered to half of `memory_limit` at start, with a warning, when larger. Sets `TCP_Server_CLI::$maxWorkerPendingBytes`. See [Memory budget](#memory-budget). |
| `maxRequests` | `int` | `0` (= off) | Requests after which a worker is recycled — replaced at once, while it drains like a reload. Each request a keep-alive connection carries counts once, and each HTTP/2 stream. A worker whose slot's previous worker still drains holds its recycle until that one is gone. Negative throws `InvalidArgumentException`. Sets `TCP_Server_CLI::$maxRequests`. See [Worker recycling](#worker-recycling). |
| `jitter` | `float` | `0.1` | Spread of each worker's own limit around `maxRequests`, as a fraction from `0` to `1` (`0.1` = ±10%): every worker draws inside its own band, so workers never recycle together. Outside `0`–`1` throws `InvalidArgumentException`. Sets `TCP_Server_CLI::$jitter`. |
| `maxMemory` | `int\|string` | `0` (= off) | Real memory (`memory_get_usage(true)`) past which a worker is recycled, checked at every request it dispatches. Bytes, or a size string (`'512M'`, `'1.5 GB'`) read by `Bootgly\ABI\Code\__String\Bytes::parse()`. A negative or malformed value throws `InvalidArgumentException`; `start()` refuses one not above the memory a worker starts with or not below `memory_limit`, and a `reload` turns such a ceiling off instead. A worker whose slot's previous worker still drains may stay past it until that one is gone. Sets `TCP_Server_CLI::$maxMemory`. |
| `collectors` | `bool` | `false` | Registers each worker's transport and event-loop-lag metrics on `Observability::$Instance`. See the [Observability](/guide/observability/overview/) guide. Implied by `metrics`. |
| `metrics` | `null\|string` | `null` | Built-in metrics endpoint path (e.g. `'/metrics'`): every worker's metrics, merged, as Prometheus text — or JSON on `Accept: application/json` — answered before the middleware pipeline to the scrapers `Access` allows. One exact absolute path without query, fragment, whitespace, empty segment or trailing slash, other than `health`; anything else throws `InvalidArgumentException`. Turns `collectors` on. `null` keeps it off. See [Metrics endpoint](#metrics-endpoint). |
| `Access` | `null\|Access` | `null` (= loopback, no token) | Who may scrape `metrics`: the socket peers (`allow`) and an optional Bearer token. Given without `metrics`, throws `InvalidArgumentException`. |
| `Listeners` | `list<Listener>` | `[]` | Additional HTTP listeners (`Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs\Listener`) served under the same master and worker pool. Duplicate or wildcard-overlapping `(host, port)` pairs and multiple distinct `AutoTLS` instances throw `InvalidArgumentException`. |

### `HTTP_Server_CLI\Configs\Listener` :updated="v1.6.0";

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs\Listener (
   Argument $Named = Argument::Undefined, // guard slot — never pass it
   null|string $host = null,
   null|int $port = null,
   null|array $secure = null,
   null|AutoTLS $AutoTLS = null,
   Protocols $protocols = Protocols::Auto,
   null|false|string $health = null
)
```

One additional HTTP endpoint passed in `HTTP_Server_CLI\Configs(Listeners: [...])`. Named arguments only (`port` is required, `0`–`65535`). Throws `InvalidArgumentException` when `port` is out of range, `host` is blank, both `secure` and `AutoTLS` are given, `protocols: Protocols::HTTP2` is paired with a non-`'h2'` `alpn_protocols`, or `health` is an empty/non-absolute path (or equals `Configs::$metrics`).

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `null\|string` | `null` (= primary `host`) | Bind address for this listener; `null` inherits `Configs::$host`. |
| `port` | `int` | — (required) | Listen port (`0`–`65535`; `0` requests an ephemeral port). |
| `secure` | `null\|array` | `null` | Manual SSL/TLS stream context options (its `passphrase` is redacted in dumps and stack traces). Mutually exclusive with `AutoTLS`. |
| `AutoTLS` | `null\|AutoTLS` | `null` | Managed ACME certificate lifecycle for this listener (at most one distinct `AutoTLS` instance per server, shareable across listeners). Mutually exclusive with `secure`. |
| `protocols` | `Protocols` | `Protocols::Auto` | Served HTTP protocol mode for connections accepted on this listener (`Auto`, `HTTP1`, or `HTTP2`). |
| `health` | `null\|false\|string` | `null` (= inherit) | Built-in health endpoint override for this listener: `null` inherits `Configs::$health`, `false` disables it on this listener, and an absolute path string (e.g. `'/health'`) exposes it on this listener only. |

### `Request\Configs` :updated="v1.6.0";

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs(/* named arguments only */)
```

Inbound limits. Every parameter is optional; `null` keeps the framework default.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `maxFileSize` | `null\|int` | `null` (= `500 MB`) | Maximum size in bytes of a multipart body, and of each file part in it. |
| `maxBodySize` | `null\|int` | `null` (= `10 MB`) | Maximum total body size in bytes for non-multipart requests. |
| `maxHeaderFields` | `null\|int` | `null` (= `100`) | Maximum header field lines of an HTTP/1.x request; more is answered `431 Request Header Fields Too Large` and the connection closed. Each parsed field costs far more memory than its bytes. |
| `maxMultipartFieldSize` | `null\|int` | `null` (= `1 MB`) | Maximum size in bytes of a single multipart text field value. |
| `maxMultipartHeaderSize` | `null\|int` | `null` (= `8 KB`) | Maximum size in bytes of the header block of a single multipart part. |
| `maxMultipartFields` | `null\|int` | `null` (= `1024`) | Maximum number of text fields accepted in a multipart request. |
| `maxMultipartFiles` | `null\|int` | `null` (= `1024`) | Maximum number of file parts accepted in a multipart request. |
| `downloadsMaxBytesOnDisk` | `null\|int` | `null` (= `8 GB`) | Aggregate ceiling, across every worker, for the bytes spooled uploads may keep on disk at once. |
| `maxStreamBodySize` | `null\|int` | `null` (= `100 MB`) | Maximum decoded body size in bytes for opt-in streamed HTTP/2 request routes (`0` = unlimited). |
| `maxStreamIdleTime` | `null\|int` | `null` (= `30 s`) | Seconds an opt-in streamed HTTP/2 request may go without `>= 16 KiB` DATA progress while its receive window is open (`>= 1`). |
| `maxStreamWallTime` | `null\|int` | `null` (= `300 s`) | Maximum total wall-clock seconds an opt-in streamed HTTP/2 request body may stay open (`>= 1`). |
| `maxBodyTime` | `null\|int` | `null` (= decoder defaults) | Maximum total wall-clock seconds allowed to receive a complete request body across HTTP/1.1 (`Content-Length`, `multipart/form-data`, `chunked`) and HTTP/2 buffered/multipart paths (`>= 1`; `null` keeps `60 s` Content-Length/multipart, `30 s` chunked, and `300 s` HTTP/2). Chunked trailers stay bounded at `5 s`, and stalled uploads remain bounded by both `maxBodyTime` and `connectionIdleTimeout`. |

### `Response\Configs`

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs(/* named arguments only */)
```

Outbound configuration. Every parameter is optional; `null` keeps the framework default.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `Resources` | `null\|array<string,Closure>` | `null` | Project response resource factories, by name — each a `Closure(object): Response\Resource` built lazily on first read (`$Response->Database`, `$Response->Upstream`, …). See [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/). |
| `deferredTimeout` | `null\|int\|float` | `null` (= `0`, unbounded) | Seconds a deferred response (`$Response->defer()`) may stay parked on the reactor before a `Response\Timeout` is delivered at its wait point. A per-call `defer($work, timeout:)` takes precedence. Stops at head commitment for live streaming deferrals (`$Response->SSE->stream()`, `$Response->Stream->open()`, `$Response->open()`), handing over to `maxWriteWallTime` and optional stream `idleTimeout`. A timeout that escapes the work always logs a warning; left unhandled by every `Recovering` middleware too, it answers `503 Service Unavailable`. |
| `deferredEviction` | `null\|bool` | `null` (= `false`) | Whether a deferred response whose client left wakes with a `Response\Eviction` so its `finally` blocks can await asynchronously inside `Evictions::$grace` (10 s) without blocking the worker. Opt-in (`false` by default) in 1.x; a per-call `defer($work, evict:)` takes precedence. |
| `maxStreams` | `null\|int` | `null` (= `2048`) | Maximum simultaneously open live streaming deferrals (`$Response->Stream`, `$Response->SSE->stream()`, `$Response->open()`) **per worker**. Streams past this ceiling — or once real PHP memory (`memory_get_usage(true)`) reaches within `min(32 MiB, memory_limit / 4)` of a finite `memory_limit` — throw `Decoders\Bodies\Refusal` (`503 Service Unavailable`) before emitting any head bytes. `0` disables the count ceiling while keeping the `memory_limit` headroom guard active; negative throws `InvalidArgumentException`. Sets `Response::$maxStreams`. |

### Deferred response

```php
public private(set) int $started
```

Monotonic nanoseconds (`hrtime(true)`) at which the `Exchange` was opened. Read-only from outside; a terminal observer measures the exchange's duration from it.

```php
public private(set) int $ended
```

Monotonic nanoseconds (`hrtime(true)`) at which the `Exchange` finished — stamped once, before any terminal observer runs; `0` while the exchange is open. Read-only from outside; `ended - started` is the exchange's duration.

```php
public function observe (Closure $Observer): bool
```

Registers a terminal observer on an `Exchange`. The closure receives `(Exchange $Exchange, null|int $code)`. Returns `true` when the observer was queued, `false` when the exchange had already finished and the observer ran immediately.

```php
public function check (): bool
```

Whether this exchange has already reached its terminal transition.

```php
public function finish (null|int|Response $Response): bool
```

Finishes the exchange exactly once with the final response's status code — or with the final `Response` itself (the 1.3 form, positional or named `Response:`), whose `code` is read; the Response is never kept. Pass `null` for transport or scheduler cancellation. Returns `false` if it was already terminal.

```php
public static function fetch (object $Owner): null|self
```

The exchange carried by an active `Request` alias or by a retained weak snapshot.

```php
public static function attach (object $Scope, Disconnecting $Owner): void
```

Attaches a teardown owner to a scope. If the scope is already closed, the owner's `disconnect()` is invoked immediately instead — once per owner, ever.

```php
public static function detach (object $Scope, Disconnecting $Owner): void
```

Removes an owner whose work completed normally. Ignored on a closed scope, whose notified identities are retained as terminal markers.

```php
public static function close (object $Scope): void
```

Closes a scope and invokes `disconnect()` on every attached owner exactly once. Re-closing is a no-op.

```php
public static function check (object $Scope): bool
```

Whether a live scope still carries at least one attached owner — the idle reaper's question. `false` for a closed scope, an unknown one, or a storage emptied by `detach()`.

```php
public function defer (Closure $work, int|float $timeout = 0, null|bool $evict = null): Response
```

Runs `$work` on a pooled Fiber that may park on the worker reactor. `$timeout` is the budget, in seconds, before a `Response\Timeout` is delivered at its wait point; `0` uses `Response::$deferredTimeout`, where `0` means unbounded. `$evict` selects asynchronous `Response\Eviction` on client disconnect (`null` inherits `Response::$deferredEviction`, default `false` in 1.x).

```php
public function interrupt (Fiber $Fiber, Throwable $Throwable): bool
```

(`Bootgly\ACI\Events\Scheduler`) Delivers `$Throwable` at the suspension point of a Fiber this scheduler parked: the Fiber leaves every wait seat, is resumed with `Fiber::throw()` inside its execution-segment binding, and whatever it suspends with next is queued again — its generation stays untouched. Returns `false` when the Fiber is not parked under this scheduler (running, terminated, detached, or bound to a terminal generation, which is evicted instead).

```php
final class Timeout extends RuntimeException
```

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Timeout` — delivered at a deferred response's suspension point when its budget elapsed. `$timeout` (readonly, seconds) is the budget that elapsed.

```php
final class Eviction extends Error implements Abandonment
```

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction` — delivered at a deferred response's suspension point when its client left and eviction is opted in (`Response\Configs(deferredEviction: true)` or `defer(..., evict: true)`). Implements `Bootgly\ACI\Events\Abandonment` so `API\RPC\JSON` stops batches without catching it; accepts an optional `null|Throwable $Previous` when a rollback was interrupted mid-failure.

```php
public static int|float $grace = 10
```

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Evictions::$grace` — seconds an evicted deferral has to finish its `finally` blocks asynchronously before its Fiber is destroyed. Never shortened by a smaller `defer(timeout:)` budget; honored by reload, recycle and graceful stop within `$drainTimeout` / `$stopTimeout`.

```php
public static function count (): int
```

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Evictions::count()` — number of evicted deferred Fibers still running their `finally` or `catch` blocks on this worker. Used by reload, recycle and graceful stop drains to wait until in-flight cleanups finish (within `$drainTimeout` / `$stopTimeout`).
