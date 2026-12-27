# Server-Sent Events (SSE)

Bootgly streams live server push to browsers over plain HTTP with the `SSE` response
resource — the `text/event-stream` protocol consumed natively by `EventSource`. No
WebSocket handshake, no client library: one long-lived response, events whenever the
server has something to say, automatic client reconnection with resume.

It works on HTTP/1.1 (chunked stream on a dedicated connection) and HTTP/2 (a sustained
stream — the connection keeps serving other requests) with the same API.

## Open a stream

Grab the `SSE` resource from the Response inside any route handler, configure it and call
`open()`. The head goes out immediately; the connection stays open for push:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\SSE;

$Router->route('/events', function (Request $Request, Response $Response): Response {
   $SSE = $Response->SSE;
   $SSE->heartbeat = 15;   // keep-alive comment after 15s of silence
   $SSE->retry = 3000;     // client reconnection delay (ms)

   $SSE->open(
      Tick: static function (SSE $SSE): void {
         $SSE->send(data: ['time' => date('H:i:s')], event: 'tick');
      },
      interval: 1           // run the Tick every second
   );

   return $Response;
}, GET);
```

The `Tick` closure is driven by the server's event loop — one call every `interval` seconds
until the stream ends. The interval may be a fraction of a second, for a live counter or a
progress bar that moves several times per second:

```php
$SSE->open(
   Tick: static function (SSE $SSE): void {
      $SSE->send(data: ['at' => microtime(true)], event: 'tick');
   },
   interval: 0.1            // run the Tick every 100 ms
);
```

The `Tick` runs on a fixed grid, whatever the `heartbeat` is: every `interval`, starting one
interval after `open()`. The first run may be up to 1/16 of the interval late, never early — the
streams of a worker that share an interval are lined up on 16 shared instants per interval, so a
thousand of them wake the event loop at most 16 times per interval instead of a thousand. If the worker was busy for longer than the
interval, the `Tick` runs once when the loop comes back — it is never replayed to catch up. Keep the closure short: it runs on the worker's event loop,
between two I/O dispatches.

You can also send events directly after `open()` (or from anywhere
you keep the `$SSE` handle) — `send()` writes straight to the client:

```php
$SSE->open();
$SSE->send('deploy started', event: 'status', id: '1');
$SSE->send(['progress' => 42], event: 'status', id: '2');
$SSE->close();
```

Non-string data is JSON-encoded automatically. Multi-line strings become one `data:` line
per line, exactly as the spec expects.

## Consume with EventSource

The browser side is three lines — reconnection, `Last-Event-ID` and retry backoff are
built into `EventSource`:

```js
const source = new EventSource('/events');

source.addEventListener('tick', (event) => {
   console.log(JSON.parse(event.data));
});
```

Or watch the raw stream with curl:

```bash :toolbar="true";
curl -N http://localhost:8082/events
```

```text
retry: 3000

event: tick
data: {"time":"14:07:31"}

: ← keep-alive comment after 15s of silence
```

To consume an SSE stream from PHP (another service, a worker deferral, or an MCP client), pair [`HTTP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#consuming-server-sent-events) `on(Request\Events::Receive, ...)` streaming with the incremental WHATWG decoder `Bootgly\WPI\Modules\HTTP\Client\SSE`.

## Resume with Last-Event-ID

When the connection drops, `EventSource` reconnects automatically and resends the last
event id it saw in a `Last-Event-ID` header. The resource exposes it as `$SSE->last` —
use it to resume the stream instead of starting over:

```php
$Router->route('/events', function (Request $Request, Response $Response): Response {
   $SSE = $Response->SSE;

   $count = (int) $SSE->last;   // '' on a first connection

   $SSE->open(
      Tick: static function (SSE $SSE) use (&$count): void {
         $count++;
         $SSE->send(data: "message #{$count}", id: (string) $count);
      },
      interval: 2
   );

   return $Response;
}, GET);
```

Set `id:` on every event you may want to resume from — the framework only transports the
header; what "resuming" means (an offset, a database cursor, a queue position) is your
application's call.

## React to disconnects

Pass a `Close` hook to `open()` — it runs exactly once when the stream ends, on any path:
a graceful `close()`, the client going away, or the connection dropping:

```php
$SSE->open(
   Tick: static function (SSE $SSE): void {
      $SSE->send(['tick' => time()]);
   },
   interval: 1,
   Close: static function (SSE $SSE): void {
      // unregister from your userland registry, release resources...
   }
);
```

A failed write tears the stream down immediately; a silent peer is detected by the
supervisor within one cadence (a few seconds). The keep-alive heartbeat (`heartbeat`,
default 15s) keeps intermediaries — nginx, load balancers — from reaping an idle stream;
set `0` to disable it.

Both `Tick` and `Close` run with `WPI->Request` bound to **this stream's own** captured
request (and restored in `finally`), even while other connections overwrite the worker's
ambient request. `WPI->Response` is isolated from the worker's reusable response singleton,
so concurrent streams never observe another request's headers or body.

## Push from elsewhere in the worker

`send()` is not confined to the `Tick` — keep the handle and push when something happens
(another request's handler, a timer, a queue consumer in the same worker):

```php
// a userland registry of open streams (per worker)
$Streams = [];

$Router->route('/events', function (Request $Request, Response $Response) use (&$Streams): Response {
   $SSE = $Response->SSE;
   $Streams[] = $SSE->open(Close: static function (SSE $SSE) use (&$Streams): void {
      $Streams = array_filter($Streams, static fn (SSE $Open): bool => $Open !== $SSE);
   });

   return $Response;
}, GET);

$Router->route('/notify', function (Request $Request, Response $Response) use (&$Streams): Response {
   foreach ($Streams as $SSE) {
      $SSE->send($Request->input, event: 'notice');
   }

   return $Response->send('delivered to ' . count($Streams) . ' stream(s)');
}, POST);
```

Cross-worker fan-out (broadcasting to streams held by other worker processes) is not
built in yet — scale reads with one worker per stream-heavy port, or relay through your
own pub/sub for now.

## Stream inside `defer()` :version="v1.6.0";

When your events come from an asynchronous source — an upstream LLM/API stream, a database
cursor, or `$Response->sleep()` — use `$Response->SSE->stream()` inside `$Response->defer()`.
Unlike `open()` (which settles the request handler and uses a non-parking accept-or-refuse
buffer), `stream()` writes the `text/event-stream` head **without** settling the deferred
Fiber, so `$Work($SSE)` stays inside the same live Fiber and can await any async resource
while `$SSE->send()` applies automatic backpressure:

```php
use Bootgly\WPI\Modules\HTTP\Client\SSE as ClientSSE;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\SSE;

$Router->route('/ai/chat', function (Request $Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Response->SSE->heartbeat = 15; // keep-alive comment while upstream is quiet

      $Response->SSE->stream(static function (SSE $SSE) use ($Response): void {
         $Parser = new ClientSSE;

         // 'Upstream' is an HTTP response resource registered in Response\Configs(Resources:)
         $Response->Upstream
            ->on(
               RequestEvents::Receive,
               static function (string $chunk) use ($Parser, $SSE): null|false {
                  foreach ($Parser->feed($chunk) as $Event) {
                     // Parks this Fiber above $watermark so the upstream TCP/H2 read pauses too
                     if ($SSE->send($Event->data, event: $Event->event, id: $Event->id) === false) {
                        return false;
                     }
                  }

                  return null;
               }
            )
            ->request(method: 'GET', URI: '/v1/stream');
      }, idleTimeout: 30, watermark: 65_536);
   });
}, GET);
```

- **End-to-end backpressure.** When a slow client stops reading and pending output reaches
  `watermark` (default `65_536` bytes), `$SSE->send()` parks the Fiber. Because the
  upstream `Request\Events::Receive` callback runs in the same Fiber, the embedded HTTP client pauses reading from the
  upstream socket until the client drains — keeping per-stream memory bounded.
- **Dedicated limits.** The pre-head `deferredTimeout` stops the instant `stream()` commits
  the response head; long-lived relays are governed instead by `maxWriteWallTime` (stall
  cap) and the optional producer `idleTimeout`. Heartbeat comments skip automatically while
  backpressured and never reset `idleTimeout`.
- **Single-head and clean teardown.** Returning from `$Work` closes the stream cleanly
  (`0\r\n\r\n` on HTTP/1.1, `END_STREAM` on HTTP/2). If an exception escapes after the head
  is on the wire, no second status line or `500` page is emitted: HTTP/2 sends `RST_STREAM`
  and HTTP/1.1 closes without the terminal chunk so downstream clients detect truncation.

## What v1 does not do

- **Cross-worker broadcast** — same-worker push only (see above).
- **Event replay storage** — `Last-Event-ID` is exposed; persistence is userland.
- **Compression on streams** — event frames go out uncompressed.
- **Middleware post-processing** — the head is on the wire when `open()` returns; set
  CORS or custom headers on the Response *before* calling `open()`.

## Reference

```php
public function open (null|Closure $Tick = null, int|float $interval = 1, null|Closure $Close = null): self
```

Opens the event stream: writes the `text/event-stream` head (preserving headers already
set on the Response), marks the Response deferred and installs the supervisor. `$Tick`
runs every `$interval` seconds; `$Close` runs exactly once on teardown. Idempotent: a
second call returns the same resource untouched. On HTTP/1.0 requests it refuses with
`505` (interim/unbounded streams are HTTP/1.1+).

`$interval` accepts a fraction of a second (`0.1` is 100 ms) down to one millisecond — the
resolution of the event loop's [recurring timers](/guide/timers/overview/). A zero, negative or
non-finite interval means one second; one longer than the loop can schedule
(`Select::HORIZON`, about 31 years) never comes due, so the stream opens and stays open
without its `Tick`. On a custom event loop without recurring timers the
`Tick` shares the supervisor's whole-second `Timer`: a fractional interval is rounded **up**
to the next second (`0.1` → 1 s, `1.5` → 2 s) and the `Tick` runs on the first supervisor
run after its interval elapsed since the previous one. A class that overrides `open()` must
widen its `$interval` parameter to `int|float`.

```php
public function stream (Closure $Work, null|int|float $idleTimeout = null, int $watermark = 65_536): self
```

Commits the `text/event-stream` head inside a live `Response::defer()` Fiber (preserving
existing headers and merging `Cache-Control` with `no-cache`) without settling the
generation, then runs `$Work($this)` inside that Fiber. `$SSE->send()` and `$SSE->ping()`
park the Fiber when pending output reaches `$watermark` bytes. `$idleTimeout` (seconds,
`null` or `0` = disabled) aborts the stream with `Response\Timeout` when `$Work` stays
write-silent while not backpressured; keep-alive `heartbeat` comments do not reset it.
Auto-closes on normal return and aborts on uncaught throwables. Refuses with `505` on
HTTP/1.0, throws `LogicException` outside a live deferral or after head commitment, and
throws `Decoders\Bodies\Refusal` (`503`) before mutating headers when the worker's
`Response\Configs(maxStreams:)` ceiling or `memory_limit` headroom is reached.

```php
public function send (mixed $data, null|string $event = null, null|string $id = null): bool
```

Sends one event. Non-string `$data` is JSON-encoded; multi-line data becomes one `data:`
line per line. `$event` names the event type (`addEventListener` on the client); `$id`
sets the client's `Last-Event-ID`. Returns `false` once the stream is closed or the
transport is gone.

```php
public function ping (string $comment = ''): bool
```

Sends one comment line (`: <comment>`) — invisible to `EventSource`, it only keeps the
connection warm. The supervisor calls it automatically per the `heartbeat` config.

```php
public function close (): void
```

Ends the stream gracefully: the HTTP/1.1 connection sends its terminal chunk and closes;
the HTTP/2 stream ends with `END_STREAM` while the connection keeps serving other
streams. Fires the `Close` hook.

```php
public function disconnect (): void
```

Teardown only — no wire writes. Invoked automatically on any connection-close path;
idempotent. Prefer `close()` for a graceful end.

### Configuration properties

```php
public int $heartbeat = 15;
```

Seconds of write silence before a keep-alive comment goes out. `0` disables the
heartbeat.

```php
public int $retry = 0;
```

Client reconnection delay in milliseconds, sent once right after `open()` as a `retry:`
field. `0` omits it (browsers then use their own default, usually ~3s).

```php
public private(set) string $last;
```

The `Last-Event-ID` request header — the client's resume point; empty string on a first
connection.

```php
public private(set) bool $opened;
public private(set) bool $closed;
```

Stream state, readable at any time.
