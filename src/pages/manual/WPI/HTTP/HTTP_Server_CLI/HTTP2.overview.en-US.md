# HTTP/2

Bootgly's HTTP Server CLI speaks **HTTP/2** (RFC 9113) natively — binary framing, HPACK
header compression (RFC 7541), stream multiplexing and flow control, all implemented as
dependency-free Bootgly components. No extension, no proxy, no third-party package.

Your routes don't change: the same handler serves HTTP/1.1 and HTTP/2 connections. The
protocol is negotiated per connection and multiplexing is handled inside the server — a
handler still sees one `$Request` and returns one `$Response`.

There are two ways a connection becomes HTTP/2:

- **h2 over TLS (ALPN)** — browsers and HTTP clients negotiate `h2` during the TLS
  handshake. Enabled by default as soon as the server is configured with `secure`.
- **h2c prior knowledge** — cleartext HTTP/2: the client opens the connection with the
  HTTP/2 preface (`PRI * HTTP/2.0`). Enabled by default, zero setup. This is what
  `curl --http2-prior-knowledge`, gRPC-style tooling and load testers use.

> The HTTP/1.1 Upgrade path (`Upgrade: h2c` + 101) is **not** implemented — RFC 9113
> deprecated it, and no modern client uses it.

## Serve HTTP/2 in cleartext (h2c)

Nothing to enable. Boot the server as usual:

```php
use Generator;

use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

$HTTP_Server_CLI = new HTTP_Server_CLI;
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 8
   )
);
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      return $Response->send("Served over {$Request->protocol}");
   }
);
$HTTP_Server_CLI->start();
```

Verify with curl — the same route answers both protocols:

```bash
# HTTP/2 with prior knowledge (cleartext)
curl -s --http2-prior-knowledge http://127.0.0.1:8080/ -w '\n%{http_version}\n'
# Served over HTTP/2
# 2

# Plain HTTP/1.1 still works on the same port
curl -s http://127.0.0.1:8080/ -w '\n%{http_version}\n'
# Served over HTTP/1.1
# 1.1
```

The switch costs the HTTP/1.1 hot path nothing: the 24-byte preface probe is a single
character comparison on the first read of a connection.

## Serve HTTP/2 over TLS (ALPN)

Pass a `secure` TLS context on the server Configs — ALPN with `h2,http/1.1` is advertised
automatically:

```php
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8443,
      workers: 8,
      secure: [
         'local_cert' => '/path/to/cert.pem',
         'local_pk' => '/path/to/key.pem',
      ]
   )
);
```

Browsers and curl negotiate `h2` in the TLS handshake; clients that only offer
`http/1.1` fall back transparently:

```bash
curl -sk --http2 https://127.0.0.1:8443/ -w '\n%{http_version}\n'
# Served over HTTP/2
# 2

curl -sk --http1.1 https://127.0.0.1:8443/ -w '\n%{http_version}\n'
# Served over HTTP/1.1
# 1.1
```

## Choosing accepted protocols

`Bootgly\WPI\Modules\HTTP\Protocols` selects in `Configs(protocols:)` what the port serves:

- `Protocols::Auto` (default) — HTTP/1.x and HTTP/2 on the same port (`h2,http/1.1` ALPN over
  TLS; `h2c` prior knowledge in cleartext).
- `Protocols::HTTP1` — HTTP/1.x only, with no `h2` in ALPN and no cleartext preface probe.
- `Protocols::HTTP2` — HTTP/2 only (`h2` ALPN by default and direct entry into
  `Decoder_HTTP2`). Cleartext inputs that do not begin with a valid HTTP/2 preface receive
  `GOAWAY(PROTOCOL_ERROR)` immediately instead of falling through to the HTTP/1.1 parser.

> **TLS ALPN note**: under `Protocols::Auto`, a TLS connection where the client negotiated
> `http/1.1` (or no protocol) via ALPN does **not** switch to HTTP/2 if a prior-knowledge
> preface arrives on the first read (RFC 9113 §3.2).

```php
use Bootgly\WPI\Modules\HTTP\Protocols;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;

// HTTP/2 only (e.g. dedicated h2c port or HTTP/2-only TLS listener)
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8082,
      workers: 8,
      protocols: Protocols::HTTP2
   )
);

// HTTP/1.x only (no h2 in ALPN and no cleartext prior knowledge)
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 8,
      protocols: Protocols::HTTP1
   )
);
```

## Detect the protocol in a handler

The Request surface is identical across protocols. Two members are HTTP/2-aware:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      if ($Request->protocol === 'HTTP/2') {
         // $Request->stream carries the HTTP/2 stream id (0 on HTTP/1.x)
         $Response->Header->set('X-Stream', (string) $Request->stream);
      }

      return $Response->send('ok');
   }
);
```

Everything else — `$Request->method`, `$Request->URI`, `$Request->queries`, headers,
cookies, sessions, middlewares, the Router — behaves exactly as on HTTP/1.1. The
`:authority` pseudo-header is exposed as the `host` header, and duplicated `cookie`
fields are joined per RFC 9113 §8.2.3.

## Receive a form with files

A `multipart/form-data` form is parsed as over HTTP/1.1: the text parts reach `$Request->fields`
and the files `$Request->files`, written to disk while the body arrives. Nothing to enable, and the
same handler serves both protocols:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      $name = $Request->fields['name'] ?? '';
      $file = $Request->files['file'] ?? null;

      return $Response->send($file === null
         ? 'no file'
         : "{$name} sent {$file['name']}, {$file['size']} bytes"
      );
   }
);
```

```bash
curl -sk --http2 -F name=ana -F file=@photo.jpg https://127.0.0.1:8443/
# ana sent photo.jpg, 48213 bytes
```

The limits are those of HTTP/1.1, and a refusal is the answer of that one request:

- the whole form is bounded by `Request\Configs(maxFileSize:)`, not by `maxBodySize` (`413` past it),
  and so are the fields and files by the other multipart limits;
- a missing or malformed `boundary`, or a body that stops before its last delimiter, is a `400`;
- the text fields, and the record of each file, stay in memory: what does not fit the worker's
  [memory budget](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#memory-budget) is answered `503`, and what
  all the open forms of a connection hold, with its other bodies, is limited to three
  times `Decoder_HTTP2::$maxConnectionBodySize`, counted at what the allocator spends (`413` past it);
- the body has 60 seconds to arrive (`408` past them); a peer that goes silent loses its connection
  before that, to `connectionIdleTimeout`;
- a form larger than 64 KiB, or sent without a `content-length`, gets a receive window of 576 KiB
  instead of 64 KiB, so a distant client can fill its bandwidth; the bytes go on to disk, not to memory;
- the files of an upload that is refused, reset or lost with its connection are removed at once, and
  those the handler did not move, after its response.

> Before v1.5.7 a multipart form over HTTP/2 reached the handler with empty `fields` and `files`,
> its raw bytes in `$Request->input`.

## Stream request bodies and full-duplex responses :version="v1.6.0";

By default, Bootgly buffers each request body up to `Request\Configs(maxBodySize:)` before
invoking your handler. Routes that accept large uploads, incremental ingestion, or full-duplex
exchanges over HTTP/2 can opt in to **streamed request bodies** at `HEADERS` time directly on
`Router::route(..., stream: true)`, and any deferred handler can stream its response incrementally
over both HTTP/2 and HTTP/1.1 with `$Response->open()` or `$Response->Stream`.

### Opt in and read request chunks

Mark any route (or `:*` route group) with `stream: true` on `Router::route()`, then read chunks
inside `Response::defer()` with `$Request->Body->read()`. Workers warm declarative route sets
(`Router::load()`, `Generator` handlers, and routes registered directly on `$Server::$Router`
before `start()`) automatically in `HTTP_Server_CLI::wire()` before the first connection arrives:

```php
use Generator;

use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs as RequestConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;

$HTTP_Server_CLI = new HTTP_Server_CLI;
$HTTP_Server_CLI->configure(
   new Configs(host: '0.0.0.0', port: 8080, workers: 8),
   new RequestConfigs(
      maxStreamBodySize: 100 * 1024 * 1024, // 100 MiB total per streamed request
      maxStreamIdleTime: 30,                // 30 s idle limit (requires >= 16 KiB real progress)
      maxStreamWallTime: 300                // 300 s absolute lifetime
   )
);

$HTTP_Server_CLI->on(
   Events::RequestReceived,
   static function (Request $Request, Response $Response, Router $Router): Generator {
      yield $Router->route('/ingest', static function (Request $Request, Response $Response): Response {
         return $Response->defer(static function (Response $Response, Request $Request): void {
            $hash = hash_init('sha256');
            $bytes = 0;

            while (($chunk = $Request->Body->read()) !== null) {
               hash_update($hash, $chunk);
               $bytes += strlen($chunk);
            }

            // Validated HTTP/2 request trailers are available once read() returns null
            $clientDigest = $Request->Body->trailers['x-checksum'] ?? null;

            $Response->JSON->send([
               'bytes' => $bytes,
               'sha256' => hash_final($hash),
               'trailer' => $clientDigest,
            ]);
         });
      }, methods: 'POST', stream: true);

      // Group inheritance: every child route inherits `methods` and `stream: true`
      yield $Router->route('/blobs/:*', static function () use ($Router): Generator {
         yield $Router->route(':id<int>', $blobHandler);               // streamed
         yield $Router->route('status', $statusHandler, stream: false); // explicit opt-out
         yield $Router->serve('ping', 'pong');                          // serve() never streams
      }, methods: ['POST', 'PUT'], stream: true);
   }
);
```

- **Zero overhead when unused:** when no active route sets `stream: true`, `Router::$Streamed` and
  `Decoder_HTTP2::$Streamed` stay `null` — buffered routes execute a single null check and emit the
  exact same frames at full throughput.
- **Portability across HTTP/1.1:** calling `$Request->Body->read()` inside `Response::defer()` on
  an HTTP/1.1 request yields the buffered body as a single chunk followed by `null`, so the same
  handler works on both protocols.
- **Flow control & sibling isolation:** on a streamed HTTP/2 request, only the **stream** receive
  window waits for `$Request->Body->read()` to consume queued chunks; the **connection** receive
  window still returns credit on receipt. One slow or unread upload never stalls sibling requests
  sharing the same HTTP/2 connection.
- **Integrity:** `read()` returns `null` (EOF) **only** after `END_STREAM` with a matching
  declared `Content-Length`. A truncated body, `Content-Length` mismatch, size limit breach,
  idle/wall timeout, peer `RST_STREAM`, or TCP disconnect throws a typed
  `Request\Raw\Body\Failure` (carrying a `Request\Raw\Body\Causes` case) — never a silent EOF. If
  left uncaught inside `defer()`, Bootgly maps `TooLarge` to `413`, `IdleTimeout`/`WallTimeout` to
  `408`, `Budget` to `503`, and `LengthMismatch` to `RST_STREAM(PROTOCOL_ERROR)`.
- **Early answers:** if an auth middleware or handler sends a complete response (such as `401` or
  `413`) before the request body reaches `END_STREAM`, Bootgly emits `RST_STREAM(NO_ERROR)` right
  after the response (RFC 9113 §8.1) and discards in-flight `DATA` frames cleanly without counting
  them toward the rapid-reset churn budget.

### Stream full-duplex responses and trailers

Inside `Response::defer()`, call `$Response->open()` to commit the response head immediately —
even before the request body finishes — then write chunks with backpressure and finish with
optional validated trailing header fields:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   static function (Request $Request, Response $Response, Router $Router): Generator {
      yield $Router->route('/duplex', static function (Request $Request, Response $Response): Response {
         return $Response->defer(static function (Response $Response, Request $Request): void {
            $Writer = $Response->open(
               code: 200,
               headers: ['Content-Type' => 'text/plain; charset=UTF-8'],
               watermark: 65_536
            );

            $total = 0;
            while (($chunk = $Request->Body->read()) !== null) {
               $total += strlen($chunk);
               if ($Writer->write("received {$chunk}\n") === false) {
                  return; // Peer reset or disconnected
               }
            }

            $Writer->close([
               'x-total-bytes' => (string) $total,
            ]);
         });
      }, methods: 'POST', stream: true);
   }
);
```

- **Works on HTTP/2 and HTTP/1.1:** over HTTP/2, `open()` emits `HEADERS` without `END_STREAM`,
  `write()` emits incremental `DATA` frames, and `close($trailers)` emits a trailing `HEADERS`
  frame with `END_STREAM` (or an empty `DATA(END_STREAM)` when no trailers are given). Over
  HTTP/1.1, `open()` sends `Transfer-Encoding: chunked` and `close($trailers)` emits the terminal
  `0\r\n` chunk with the validated trailer lines.
- **Backpressure:** whenever pending outbound bytes reach `$watermark` (whether from HTTP/2
  stream/connection flow-control windows or the TCP socket backlog), `$Writer->write()` parks the
  deferred Fiber and resumes it automatically on `WINDOW_UPDATE` or socket drain — never dropping
  chunks silently or growing memory without bound.
- **Post-head errors & peer resets:** throwing after `$Response->open()` never emits a second
  response head: Bootgly aborts the HTTP/2 stream with `RST_STREAM(CANCEL)` (or closes the
  HTTP/1.1 connection without `0\r\n\r\n`). A peer `RST_STREAM` or TCP disconnect cancels the
  deferred Fiber through Bootgly's `Cancellation` / `Eviction` lifecycle, releasing every Fiber,
  timer, and buffer reservation.

### Safety traps and middlewares on streamed requests

Because a streamed HTTP/2 request has not buffered its body when middlewares and handlers begin:

- Reading buffered accessors (`$Request->input`, `$Request->fields`, `$Request->files`,
  `$Request->Body->raw`, `$Request->raw`, `$Request->input()`, `$Request->receive()`, or
  `$Request->download()`) throws a `LogicException` instead of silently returning empty strings
  or arrays.
- Calling `$Request->Body->read()` outside a live `Response::defer()` Fiber throws a
  `LogicException`.
- **`BodyParser`** checks `Content-Length` immediately and applies `$maxSize` to the streamed
  reader via `$Request->Body->limit($maxSize)`.
- **`Decompression`**, **`CSRF`**, and **`Validator`** on `Sources::Fields` or `Sources::Files`
  refuse streamed requests with a `LogicException` naming the middleware (`Validator` on
  `Sources::Headers`, `Sources::Queries`, and `Sources::Cookies` continues to work normally).

## Built-in protection

The HTTP/2 decoder enforces RFC 9113 limits per connection, with safe defaults:

- **128 concurrent streams** (`MAX_CONCURRENT_STREAMS`) — excess streams are refused
  without killing the connection.
- **16 KB frames and 16 KB decoded header lists** — larger input is a connection error.
- **Rapid-reset mitigation** (CVE-2023-44487) — more than 64 stream resets inside a
  10-second window closes the connection with `ENHANCE_YOUR_CALM`. The data that was still on its way
  when the server refused a request is discarded and does not count.
- **Flow control** on both directions — responses larger than the peer's window are
  parked and drained as `WINDOW_UPDATE` credit arrives (requiring a 16 KiB progress quantum across
  raw, pad, and file branches so 1-byte trickles cannot defeat `maxWriteWallTime`); request bodies
  are capped by `Request\Configs(maxBodySize:)`, forms with files by `maxFileSize`, and streamed
  requests by `maxStreamBodySize` (`413` past it).
- **Worker memory budget** — each stream body is charged at what the allocator spends to
  keep it (a body over about 680 KiB is charged a whole 2 MiB chunk) to the bodies share of the
  worker's [memory budget](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#memory-budget), shared with
  HTTP/1.1 bodies; a stream that does not fit is refused with `413` (`503` for the text
  fields of a form) while the connection and its other streams carry on. Parked response tails are charged the same way, to the output
  share and to the 12 MiB a connection may hold — a tail that does not fit resets its stream.
- Malformed requests and trailers (uppercase header names, CTL bytes, leading/trailing SP/HTAB,
  pseudo-headers in trailers, connection-specific fields, `te`, `content-length` in trailers or
  mismatch) are rejected per stream with `400`/`RST_STREAM(PROTOCOL_ERROR)` — one bad stream never
  takes down the connection.

## Current limitations

- **No server push** — `PUSH_PROMISE` is never sent (deprecated in practice; Chrome
  removed support). `PRIORITY` frames are accepted and ignored (RFC 9113 deprecated the
  priority tree).
- **WebSockets over HTTP/2** (RFC 8441 extended CONNECT) is out of scope — WebSocket
  upgrades stay on HTTP/1.1.

---

## Reference

### `HTTP_Server_CLI\Configs`

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs(
   host: '0.0.0.0',
   port: 8080,
   workers: 8,
   secure: null,
   protocols: null
   // ...
)
```

The server Configs handed to `configure()` — named arguments only (its first slot is the
`Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`). The full field list is on
the [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reference) page.

`protocols` accepts `Bootgly\WPI\Modules\HTTP\Protocols` (or `null`, which resolves to `Protocols::Auto`):

- `Protocols::Auto` (default) — serves HTTP/1.x and HTTP/2: ALPN advertises `h2,http/1.1`
  whenever `secure` (or `AutoTLS`) is set, and the prior-knowledge preface is accepted
  **only on cleartext connections** (RFC 9113 §3.2/§3.3).
- `Protocols::HTTP1` — serves HTTP/1.x only, with no `h2` in ALPN and no prior-knowledge probe.
- `Protocols::HTTP2` — serves HTTP/2 only: ALPN defaults to `h2` when TLS is configured and every
  connection enters `Decoder_HTTP2` directly, replying `GOAWAY(PROTOCOL_ERROR)` to invalid prefaces
  on both cleartext and TLS.

A custom `alpn_protocols` key inside `secure` takes precedence over the default advertisement
under `Protocols::Auto`; `Protocols::HTTP2` rejects any `alpn_protocols` value other than `'h2'`
at configuration time, and rejects encrypted connections that did not negotiate `h2` via ALPN with
`GOAWAY(PROTOCOL_ERROR)` instead of promoting via prior knowledge. The resolved mode is exposed as
`HTTP_Server_CLI::$protocols`.

> `enableHTTP2` (`null|bool`) is **deprecated as of `1.5.0`** (removed in `2.0.0`): use `protocols:`
> (`enableHTTP2: false` maps to `Protocols::HTTP1`). Passing both `protocols:` and `enableHTTP2:`
> throws `InvalidArgumentException`.

### `Router::route()` streamed opt-in

```php
route (string $route, callable $handler, null|string|array $methods = null, array $middlewares = [], null|array $cache = null, null|bool $stream = null): false
```

Passing `stream: true` opts the route (or a `:*` route group and its descendants) into HTTP/2
`HEADERS`-time dispatch; `stream: false` explicitly opts a child out inside a streamed group,
`serve()` never streams, and combining `cache:` with `stream: true` throws
`InvalidArgumentException`. During `Router::warm()` (invoked automatically per worker in
`HTTP_Server_CLI::wire()`), Bootgly compiles active streamed routes into
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Decoders\Decoder_HTTP2\Matcher` (`Router::$Streamed`) with full
grammar and shadowing parity against `Router::resolve()` — including static, typed parameters
(`:id<int>`, `:slug<slug>`, …), inline/pre-set regex constraints, and catch-all routes.

### `Request\Configs` streamed limits

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs(
   maxStreamBodySize: 104_857_600,
   maxStreamIdleTime: 30,
   maxStreamWallTime: 300
)
```

Dedicated bounds for opt-in streamed HTTP/2 requests (independent of buffered `maxBodySize`):

- `maxStreamBodySize` — maximum total decoded request body bytes (default `100 MiB`; `0` =
  unlimited, negative throws `InvalidArgumentException`).
- `maxStreamIdleTime` — seconds without at least `16 KiB` of real `DATA` progress while the stream
  receive window is open (default `30`, must be `>= 1`). Pauses while the handler backpressures
  the stream window to `0`.
- `maxStreamWallTime` — absolute stream lifetime in seconds from `HEADERS` receipt (default `300`,
  must be `>= 1`).

### `Request\Raw\Body` streaming API

```php
public function read (): null|string
```

Pulls the next non-empty request body chunk inside a live `Response::defer()` Fiber, parking until
peer `DATA` arrives and reopening the HTTP/2 stream window as chunks are consumed. Returns `null`
only on verified EOF (`END_STREAM` with matching `Content-Length`). On HTTP/1.1, returns the
buffered body as one chunk followed by `null`. Throws `LogicException` outside `defer()` and
`Request\Raw\Body\Failure` on integrity, cap, timeout, reset, or disconnect errors.

```php
public function limit (int $bytes): void
```

Tightens the active streamed reader's maximum byte cap to `min($current, $bytes)` (or sets
`$bytes` when the server ceiling is `0` / unlimited; used by `BodyParser` for per-route caps).

```php
public function close (): void
```

Closes the active streamed request body reader and releases any queued bytes while keeping
`$streamed` and buffered-body traps armed so any subsequent `read()` throws
`Request\Raw\Body\Failure` (`Causes::Closed`) instead of returning a silent `null` EOF.

Additional read-only virtual properties on `$Request->Body`:

- `public bool $streamed` — `true` on opt-in streamed HTTP/2 requests, `false` otherwise.
- `public array $trailers` — validated inbound HTTP/2 request trailers (`array<string, string|array<int, string>>`), populated once `read()` reaches `null`.
- `public int $received` — decoded body bytes received so far.
- `public bool $ended` — `true` once `END_STREAM` arrived cleanly.

### `Response::open()` and `Response\Writer`

```php
public function open (null|int $code = null, array $headers = [], int $watermark = 65_536, null|int|float $idleTimeout = null): Writer
```

Commits the response head immediately inside `Response::defer()` and returns a
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Writer`. `$watermark` must be `>= 1` (default
`65_536`); `$idleTimeout` (seconds, `null` or `0` = disabled, exposed on `Writer::$idleTimeout`)
aborts write-silent producers with `Response\Timeout` while not backpressured. Throws
`LogicException` outside `defer()`, on bodyless statuses (`204`/`304`), or if the response is
already committed, sent, upgraded, or handed off to SSE; throws `InvalidArgumentException` for
`$watermark < 1`, negative/non-finite `$idleTimeout`, informational (`1xx`), or invalid status
codes; throws `Decoders\Bodies\Refusal` (`503`) before committing bytes when the worker
active-stream ceiling (`Response\Configs(maxStreams:)`) or `memory_limit` headroom is reached.

Additional read-only properties on `Response\Writer`:

- `public private(set) float $idleTimeout` — resolved producer-idle timeout in seconds (`0.0` when disabled).

```php
public function write (string $data): bool
```

Writes one response chunk, slicing to `$watermark` and parking the deferred Fiber while pending
outbound bytes reach `$watermark`. Returns `false` if the stream/connection closed or aborted.

```php
public function close (array $trailers = []): void
```

Validates optional `$trailers` (RFC 9113 §8.2 / RFC 9110 §6.5.1 — lowercase tokens, no
pseudo-headers, no CTLs, no leading/trailing SP/HTAB, no forbidden connection/framing/routing
fields) and terminates the stream with `END_STREAM` (HTTP/2) or the `0\r\n` chunk + trailer
section (HTTP/1.1). Throws `InvalidArgumentException` on invalid trailers and `LogicException` on
HTTP/1.0 trailers.

```php
public function abort (Errors $Error = Errors::Cancel): void
```

Aborts a committed response stream (`RST_STREAM($Error)` on HTTP/2; closes the socket without
`0\r\n\r\n` on HTTP/1.1).

```php
public static function validate (array $trailers): array
```

Validates a trailer map and returns normalized `[name, value]` pairs, throwing
`InvalidArgumentException` on any forbidden or malformed field.

### `Decoders\Decoder_HTTP2` statics

```php
public static int $streams = 128;
```

Advertised and enforced `SETTINGS_MAX_CONCURRENT_STREAMS`. Streams opened past it are
refused with `RST_STREAM(REFUSED_STREAM)`.

```php
public static int $list = 16384;
```

Advertised and enforced `SETTINGS_MAX_HEADER_LIST_SIZE` in octets, measured on the
decoded header list (name + value + 32 per field, per RFC 7541 §4.1).

```php
public static int $resets = 64;
```

Stream resets tolerated inside a 10-second window before the connection is closed with
`GOAWAY(ENHANCE_YOUR_CALM)` — the rapid-reset (CVE-2023-44487) budget.

### `Request` members

```php
public string $protocol;
```

`'HTTP/2'` on HTTP/2 streams; `'HTTP/1.1'` / `'HTTP/1.0'` otherwise.

```php
public int $stream;
```

The HTTP/2 stream id that carried this Request; `0` on HTTP/1.x connections.

### Protocol primitives

The wire-level building blocks live in `Bootgly\WPI\Modules\HTTP2` and are reusable
outside the server: `HTTP2` (frame/flag/settings constants), `Frame::pack()`,
`Settings` (parse/pack of SETTINGS payloads), `HPACK` (full RFC 7541 codec with
Huffman decoding) and `Errors` (RFC 9113 §7 error codes).
