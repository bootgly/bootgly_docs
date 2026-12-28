# HTTP Client CLI

The HTTP Client CLI is the native HTTP client of the Bootgly PHP Framework. It is built on top of the TCP Client CLI infrastructure with a fully event-driven, non-blocking architecture — 100% pure PHP, no cURL, no extensions.

## Features

| Feature | Description |
|---|---|
| **HTTP Methods** | GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS |
| **RFC 9112 Decoding** | Chunked transfer-encoding, content-length, close-delimited |
| **100-Continue** | Two-phase request: headers-first, body on server acceptance |
| **1xx Informational** | Full handling of informational responses (at most 64 before the final one on HTTP/1.1 and HTTP/2, charged to `maxResponseBytes`) |
| **Body Encoding** | Raw, JSON, form-urlencoded, `Generator` uploads, and `Request\Events::Send` streams |
| **Streaming Bodies** | Incremental `Request\Events::Receive` / `Send` via `on()` / `forget()` and `Generator` `$body` on HTTP/1.1 and HTTP/2, with flow-control backpressure and `$idleTimeout` |
| **Response Trailers** | Validated HTTP/1.1 chunked and HTTP/2 trailing headers exposed separately on `$Response->trailers` |
| **Per-Call Cancel** | `cancel(Response)` cancels one call cleanly (`RST_STREAM(CANCEL)` on HTTP/2 keeping the connection; closes only that call's socket on HTTP/1.1) |
| **SSE Client Decoder** | Incremental WHATWG `text/event-stream` decoder (`Bootgly\WPI\Modules\HTTP\Client\SSE`) |
| **Headers** | Case-insensitive request headers, multi-value response headers, OWS trimming per RFC 7230 |
| **Keep-Alive** | Automatic connection reuse (`Connection: keep-alive`) |
| **Connection Pool** | Per-origin pool with `min`/`max` bounds, keep-alive reuse, stale re-dial |
| **HTTP/2** | TLS-ALPN negotiation, h2c prior knowledge, multiplexed batch streams |
| **Pipelining** | Queue multiple requests per connection |
| **Batch Mode** | `batch()` + multiple `request()` + `drain()` |
| **Event-Driven** | Async mode via `on()` hooks with per-socket request tracking |
| **SSL/TLS** | Full HTTPS support |
| **Redirects** | Followed up to a configurable limit, under a per-hop destination policy |
| **Outbound SSRF Guard** | Single-DNS IP pinning, pre-DNS & post-DNS scope vetting (`Guard`), per-hop `$Veto`, public → non-public redirect taint, and typed `Response::$refusal` / `$address` |
| **Timeouts** | Connection and response timeout |
| **Retries** | Exponential backoff with jitter, opt-in HTTP-level retry honoring `Retry-After` |
| **Multi-Worker** | Fork-based load generation for benchmarking |

## Quick Start

### Simple GET Request

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'example.com', port: 80)
);

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->code;   // 200
echo $Response->body;   // '<!doctype html>...'
```

### POST with JSON Body

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

$Response = $Client->request(
   method: 'POST',
   URI: '/users',
   headers: ['Accept' => 'application/json'],
   body: ['name' => 'Bootgly', 'role' => 'framework']
);

echo $Response->code;                       // 201
$data = $Response->Body->decode('json');     // ['id' => 1, ...]
```

### POST with Form Data

```php
$Response = $Client->request(
   method: 'POST',
   URI: '/login',
   headers: ['Content-Type' => 'application/x-www-form-urlencoded'],
   body: 'username=admin&password=secret'
);
```

## Configuration

`configure()` is variadic over **Configs** value objects — one per concern, applied in any order.
The client configuration lives in `HTTP_Client_CLI\Configs`:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — | Target host to connect to. |
| `port` | `int` | — | Target port. |
| `workers` | `int` | `0` | Number of worker processes (for benchmarking). |
| `secure` | `null\|array` | `null` | Secure SSL/TLS stream context options. Set to `[]` for default TLS. Auto-sets `peer_name` for hostname verification. |
| `pool` | `null\|array` | `null` | Connection pool bounds: `['min' => N, 'max' => N]`. Defaults: min `0`, max `1`. |
| `enableHTTP2` | `null\|bool` | `null` | HTTP/2 negotiation: `null` = ALPN when `secure` is set; `true` = also h2c on cleartext; `false` = never. |

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client->configure(
   new Configs(
      host: 'api.example.com',
      port: 443,
      secure: [],
      pool: ['min' => 2, 'max' => 8],
      enableHTTP2: true
   )
);
```

> [!IMPORTANT]
> Every Configs is **named-arguments only**. Its first parameter is a guard slot you never fill, so a positional
> `new Configs('api.example.com', 443)` raises a `TypeError` instead of silently binding the wrong values.

Handing two instances of the same Configs class to one `configure()` call throws an `InvalidArgumentException`, and a
`configure()` that never carried `host` and `port` throws an `ArgumentCountError`.

### Client Properties

| Property | Type | Default | Description |
|---|---|---|---|
| `maxRedirects` | `int` | `10` | Maximum redirects to follow; past it the request fails with `'Too Many Redirects'` (0 = disabled). |
| `Redirection` | `null\|Closure` | `null` | Destination policy asked on every redirect hop (see Redirect Handling). |
| `Guard` | `null\|Guard` | `null` | Outbound SSRF & per-hop redirect guard (see Outbound SSRF Guard). |
| `crossOriginHeaders` | `array` | `['accept', 'accept-encoding', 'accept-language', 'user-agent']` | Request headers a redirect carries to another origin. |
| `allowInsecureRedirect` | `bool` | `false` | Follow a redirect that steps down from `https` to `http`. |
| `connectTimeout` | `int\|float` | `30` | Connection timeout in seconds, per dial attempt — the name's lookup, the connect to each of its addresses and the TLS handshake together. On an adopted reactor they park instead of blocking the host loop (0 = no timeout). |
| `timeout` | `int\|float` | `30` | Response timeout in seconds. |
| `idleTimeout` | `int\|float` | `0` | Peer-silence timeout in seconds (`0` = disabled); pauses during streaming callbacks and backpressure. |
| `maxResponseBytes` | `int` | `16777216` | Maximum response bytes — headers + undelivered body (16 MiB; `0` = unbounded). Delivered `Request\Events::Receive` chunks free their charge so streams may exceed the cap. |
| `maxWireBytes` | `int` | `0` | Optional cumulative wire-byte cap (heads + raw body + trailers) per request leg, enforced even when streaming to `Request\Events::Receive` (`0` = disabled). |
| `maxControlBytes` | `int` | `1048576` | HTTP/2: maximum bytes of answers (acknowledgements) a server may make one connection owe it at once (1 MiB; `0` = unbounded). |
| `maxRetries` | `int` | `0` | Maximum retries on failure (0 = disabled). |
| `retryDelay` | `int\|float` | `1.0` | Base backoff delay in seconds — doubles on each attempt. |
| `retryMaxDelay` | `int\|float` | `30.0` | Backoff delay cap in seconds. |
| `retryTimeout` | `int\|float` | `60.0` | Wall-clock retry campaign budget per request in seconds (0 = unbounded). |
| `retryJitter` | `float` | `0.25` | Proportional jitter fraction applied to each backoff delay. |
| `retryOn` | `array` | `[]` | Opt-in HTTP-level retry status codes (e.g. `[429, 503]`). |
| `enableHTTP2` | `bool\|null` | `null` | HTTP/2 negotiation mode (see the HTTP/2 section). |

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

// ? Configure
$Client->maxRedirects = 5;
$Client->timeout = 10;
$Client->maxRetries = 3;
$Client->retryDelay = 0.5;
```

## SSL/TLS (HTTPS)

Enable HTTPS with the `secure` field of the Configs:

```php
// @ Default TLS settings (auto peer_name verification)
$Client->configure(
   new Configs(host: 'secure.example.com', port: 443, secure: [])
);

// @ Custom SSL options
$Client->configure(
   new Configs(host: 'secure.example.com', port: 443, secure: [
      'peer_name' => 'secure.example.com',
      'verify_peer' => true,
      'verify_peer_name' => true,
   ])
);
```

When `secure` is not `null` and `peer_name` is not set, the client automatically uses the `host` parameter (with brackets stripped for IPv6 literals) for hostname verification.

### Close-delimited responses over TLS :version="v1.6.0";

Over TLS, a response without `Content-Length` or `Transfer-Encoding: chunked` (a close-delimited body) is only accepted as complete when the peer ends the TLS session cleanly with a `close_notify` alert (RFC 9112 §9.8). A bare TCP `FIN` without `close_notify`, a TCP `RST`, a truncated TLS record (header or payload), or a corrupt TLS record / bad MAC fails the call with `code === 0` (`'Connection Lost'` / `'Truncated Response'`) instead of returning `200 OK` on partial bytes.

> [!NOTE]
> PHP's OpenSSL stream wrapper enables `SSL_OP_IGNORE_UNEXPECTED_EOF` and does not expose `SSL_get_shutdown()`. Bootgly tracks TLS record framing across partial reads and OpenSSL diagnostics before EOF so legitimate fragmented `close_notify` alerts succeed while bare FIN, RST, truncated/forged records and corrupt records fail; a benign complete post-handshake non-alert record (such as a TLS 1.3 `NewSessionTicket`) followed immediately by a bare FIN remains an OpenSSL/PHP stream boundary. Prefer `Content-Length`, `Transfer-Encoding: chunked`, or HTTP/2 whenever integrity of the response end is security-critical.

## Connection Pool

The client keeps a per-origin connection pool in sync/batch modes. Keep-alive connections are parked between requests and transparently reused, instead of dialing a new connection per request:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(
      host: 'api.example.com',
      port: 443,
      secure: [],
      pool: ['min' => 2, 'max' => 8]
   )
);

// @ The first request lazily pre-dials the pool up to `min` (2 connections)
$Response1 = $Client->request(method: 'GET', URI: '/users');

// @ Subsequent requests reuse the parked keep-alive connections
$Response2 = $Client->request(method: 'GET', URI: '/posts');
```

Combined with batch mode, `max` bounds the concurrency — overflow requests queue and are promoted as connections free up:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [], pool: ['max' => 4])
);

$Client->batch();

$Responses = [];
for ($id = 1; $id <= 10; $id++) {
   $Responses[] = $Client->request(method: 'GET', URI: "/users/{$id}");
}

$Client->drain();
// @ 10 requests over at most 4 connections — the overflow queued and promoted
```

Pool rules:

- Defaults are `min` = `0`, `max` = `1`; `max` is capped at 1000 (the Select event backend limit) and `min` is clamped to `max`.
- `min` pre-dials lazily on the first request — warm connections park idle in the pool.
- A keep-alive response releases its connection back to the pool; a `Connection: close` response drops it.
- Stale parked connections are handled transparently: a non-consuming liveness probe discards dead sockets on acquire, so a request — a POST included — goes out on a fresh connection when the server had already closed the parked one. `drain()` looks at the connections of a batch once more, for the time the batch waited. Over HTTPS HTTP/2, pending control frames and TLS `close_notify` alerts are drained on acquire so a connection closed without `GOAWAY` is also retired and redialed transparently.
- Over HTTP/1.1, a reused connection can still end after the request was written and before **any** response byte arrives. The server may have processed that request, so only an idempotent method (GET, HEAD, PUT, DELETE, OPTIONS, TRACE) is replayed, once, on a fresh connection, without consuming `maxRetries`. A POST or a PATCH, even one written only in part, is not sent again: it fails with code `0` and status `'Connection Closed'`, and whether to repeat it is your decision. It is replayed only when none of its bytes had been sent.
- The pool is per-origin by construction: reconfiguring to another host/port retires every pooled connection of the previous origin. In synchronous and batch modes, a request made for that origin does not go to the new one: what is still queued, in flight or waiting for a retry fails at once with code `0`, so call `drain()` before `configure()`. The same happens when only the TLS options change. When a later `configure()` hands over a Configs without `pool`, the previous bounds are kept.
- `configure()` may also come while the client is in use, in any mode: see [Pointing a client in use at another origin](#pointing-a-client-in-use-at-another-origin).

Idle connections can be aged out with the pool `expiration` (seconds; `0` = never evict):

```php
$Client->Pool->expiration = 60;  // evict connections parked for more than 60s
```

The pool state is publicly readable for observability:

```php
echo $Client->Pool->created;       // live pooled connections
echo count($Client->Pool->idle);   // parked connections
echo count($Client->Pool->busy);   // in-flight connections
```

## HTTP/2

The client speaks HTTP/2 with three negotiation modes, controlled by `enableHTTP2` (a `Configs` field or the public property):

| `enableHTTP2` | Behavior |
|---|---|
| `null` (default) | Offers `h2,http/1.1` via TLS-ALPN when `secure` is set. Cleartext stays HTTP/1.1. |
| `true` | Additionally speaks h2c **prior knowledge** on cleartext connections (explicit opt-in). |
| `false` | Never negotiates HTTP/2. |

This is for synchronous and batch modes. An [event-driven](#event-driven-mode) client speaks HTTP/1.1 only: it never offers h2, whatever `enableHTTP2` says, so a server that has both answers it over HTTP/1.1.

### h2 via TLS-ALPN

With TLS, no opt-in is needed — ALPN negotiates the protocol and the client transparently falls back to HTTP/1.1 when the server declines h2:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'http2.example.com', port: 443, secure: [])
);
// @ TLS-ALPN offers `h2,http/1.1` — the server picks the protocol

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->protocol;  // 'HTTP/2' (or 'HTTP/1.1' when the server declined h2)
```

### h2c prior knowledge (cleartext)

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: '127.0.0.1', port: 8080, enableHTTP2: true)
);
// @ Cleartext h2c with prior knowledge — no Upgrade handshake

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->protocol;  // 'HTTP/2'
```

### Disabling HTTP/2

```php
$Client->configure(
   new Configs(host: 'example.com', port: 443, secure: [], enableHTTP2: false)
);
// @ h2 is not offered via ALPN — the connection stays HTTP/1.1
```

### Multiplexing in batch mode

Over HTTP/2, batched requests multiplex as concurrent streams over **one** connection:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'http2.example.com', port: 443, secure: [])
);

$Client->batch();

$R1 = $Client->request(method: 'GET', URI: '/a');
$R2 = $Client->request(method: 'GET', URI: '/b');
$R3 = $Client->request(method: 'GET', URI: '/c');

$Client->drain();
// @ All three requests ran as streams on a single h2 connection
```

HTTP/2 notes:

- `$Response->protocol` reports `'HTTP/2'`; `$Response->status` is empty — HTTP/2 has no reason-phrase, use `$Response->code`.
- Redirects, timeouts, `INTERIM_LIMIT` (64 interim `1xx` heads per stream) and `maxResponseBytes` work over h2 identically to HTTP/1.1, including failing fast at `HEADERS` when a buffered response declares a `content-length` past `maxResponseBytes`.
- Outbound `TE: trailers` is permitted on HTTP/2 requests (all other `TE` values remain stripped per RFC 9113 §8.2.2). Validated trailing `HEADERS` frames are exposed on `$Response->trailers` without merging into `$Response->headers`.
- HTTP/2 makes the client answer some server frames (PING and SETTINGS acknowledgements, flow-control window updates). A server that keeps sending them without reading the answers cannot make the client owe more than `maxControlBytes` (1 MiB) of them at once — counted since the connection last drained its output: past it the connection is closed and every request on it fails with code `0` and status `'Control Flood'`, never retried. Uploads and request bodies never count. This also applies to HTTPS without any setting, since the client offers h2 by default there.
- A request that times out while its connection still had unsent bytes queued (for example, the server stopped reading) and no other stream is open closes that connection instead of returning it to the pool.
- A request the server refused — `REFUSED_STREAM`, or a stream above the last one its `GOAWAY` names — was never processed: it is sent once more, whatever its method, on the same connection when it still takes streams or on another one, and it does not consume `maxRetries`.
- After a connection error the client itself finds (a malformed frame, for example), the server may have processed the request: only an idempotent method (GET, HEAD, PUT, DELETE, OPTIONS, TRACE) is sent once more, and only when no response head had arrived. A POST or a PATCH fails with code `0` and the error's name, such as `'HTTP/2 Stream Error: Protocol'`.
- A connection that ends without a `GOAWAY` fails every request on it with code `0` and status `'Connection Closed'`, whatever the method: none is sent again by the pool, and `maxRetries` then applies as to any network failure.
- A request beyond the streams the server allows waits in the queue for one of them to end. When the server allows none (`SETTINGS_MAX_CONCURRENT_STREAMS` at `0`) and nothing else is in flight, the request is sent as soon as the server allows a stream again, or ends with status `'Timeout'` after `timeout` seconds.
- `Expect: 100-continue` is HTTP/1.1-only: connection-specific headers are stripped on h2 (RFC 9113 §8.2.2) and the body is sent immediately.
- The pool co-locates extra acquisitions on multiplexing-capable connections before dialing new ones — an h2 connection advertises its stream capacity to the pool.

## Redirect Handling

The client follows HTTP redirects (301, 302, 303, 307, 308) up to `maxRedirects`:

```php
$Client->maxRedirects = 5;  // default: 10

$Response = $Client->request(method: 'GET', URI: '/old-page');
// @ Automatically follows Location header
echo $Response->code;  // 200 (from the final destination)
```

### How a Location is resolved

`Location` is resolved against the current request as an RFC 3986 URI-reference: a relative path is
merged and its `.` / `..` segments removed, a network-path reference (`//host/path`) goes to the host
it names, and the scheme is case-insensitive — `HTTPS://` is TLS, never cleartext. Only `http` and
`https` targets are requests. Anything else fails the request with code `0` and status
`'Redirect Refused'` — it is never handed back as if the 3xx were the answer:

- another scheme (`gopher:`, `ftp:`, `file:`, `javascript:` ...) or a scheme without an authority (`https:foo`);
- user information in the authority (`http://user:pass@host/`);
- control bytes, spaces or backslashes, a port outside 1–65535, a malformed host;
- a request-target longer than `HTTP_Client_CLI::TARGET_LIMIT` (8 KiB), however the `Location` got there.

A 3xx without a `Location` is returned as the final response.

### Redirect behavior per RFC 9110

| Status Code | Method Change | Body and its fields |
|---|---|---|
| 301, 302, 303 | Changes to GET (except HEAD) | Dropped (`Content-Type`, `Content-Length`, `Content-Encoding`, `Expect` ...) — every other header stays |
| 307, 308 | Preserved | Preserved |

### Choosing where a redirect may go

Set `Redirection` to a `Closure` that decides every hop — the same origin included — before
anything is sent there. It receives the target's host (lowercased; an IPv6 literal without its
brackets, no trailing dot), its port and whether it is `https`. Return `true` to follow; anything
else, or an exception, fails the request with code `0` and status `'Redirect Refused'`:

```php
$Client->Redirection = static fn (string $host, int $port, bool $secure): bool =>
   $secure && ($host === 'api.example.com' || $host === 'files.example.com');
```

`pin()` installs the policy that keeps the client on the origin it is configured for — the exact
scheme, host and port. It is what the embedded [HTTP response resource](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/) applies by default:

```php
$Client->pin();
```

The policy runs on the client's event loop: keep it to a quick decision, never block or call the
client from it. It judges the host as `Location` names it, before DNS — a name can still resolve to
a private address. To guard resolved IP scopes, prevent DNS rebinding, and inspect resolved
addresses per hop, attach a [`Guard`](#outbound-ssrf-guard-and-per-hop-redirect-veto).

### Outbound SSRF Guard and per-hop redirect veto :version="v1.6.0";

Attach a `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard` instance to `$Client->Guard` whenever outbound
requests touch untrusted hosts, webhooks, or user-supplied URLs:

```php
use Bootgly\ABI\IO\Resolver\Scopes;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Hop;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'webhooks.example.com', port: 443, secure: [])
);

$Client->Guard = new Guard(
   ports: [443],
   scopes: [Scopes::Public],
   secureOnly: true,
   taint: true,
   mixed: false,
   Veto: static fn (Hop $Hop): bool => $Hop->hop <= 3 && $Hop->public
);

$Response = $Client->request(method: 'POST', URI: '/deliver', body: ['event' => 'order.paid']);

if ($Response->code === 0 && $Response->refusal !== null) {
   // Deterministic policy refusal (never retried by maxRetries):
   // $Response->refusal is a Guard\Reasons case (Address, Host, Port, Taint, ...)
   echo "Refused by policy ({$Response->refusal->value}): {$Response->status}\n";
}
else if ($Response->code === 0) {
   // Transient network / DNS / TLS error — safe to retry in job workers
   echo "Transient transport error: {$Response->status}\n";
}
else {
   // Connected remote peer IP (canonical, without port or brackets)
   echo "Delivered to {$Response->address} with HTTP {$Response->code}\n";
}
```

How `Guard` enforces the outbound boundary on every hop (sync, `batch()`/`drain()`, streaming `Request\Events`, HTTP/1.1, HTTP/2, and embedded `Response\Resources\HTTP`):

- **Pre-DNS screening** — runs before any DNS lookup or socket creation on both the initial request and every redirect `Location`:
  - Authority userinfo (`user:pass@`) is refused with `Reasons::Credentials`.
  - Non-HTTPS targets are refused with `Reasons::Scheme` when `secureOnly: true`.
  - Obscure or non-canonical IPv4 forms (`2130706433`, `0177.0.0.1`, `0x7f.1`, `127.1`, trailing dot) and malformed hosts are **always** refused with `Reasons::Host`, even when `Scopes::Loopback` is allowed.
  - Internal names (`localhost` / `*.localhost` unless `Scopes::Loopback` is allowed; `*.local`, `*.internal` and single-label names unless `Scopes::Private` is allowed) are refused with `Reasons::Host`. Canonical IP literals (`127.0.0.1`, `::1`, `[::1]`) bypass hostname checks and go straight to `Resolver::classify()`.
  - Destination ports outside `$ports` are refused with `Reasons::Port`. Default `$ports` is `[443]` when `secureOnly: true`, else `[80, 443]`; pass `[]` to allow any valid port `1..65535`.
- **Single-DNS resolve-once pinning** — when `$Client->Guard` is set, every dial (including IP literals, without mutating `$Client->resolveLiterals`) resolves **strictly once** through `$Client->Resolution` (defaulting to `DNS_Client_CLI::resolve()`). The client dials the vetted IP literal(s) directly while keeping `Host` / `:authority` and TLS `peer_name` (SNI) set to the original hostname.
- **Post-DNS IP vetting & mixed-RRset protection** — every resolved IP is classified via `Bootgly\ABI\IO\Resolver::classify()` (covering IPv4-mapped IPv6 and NAT64 `64:ff9b::/96`). Under the default `mixed: false`, any DNS answer mixing `Scopes::Public` and non-public addresses — or containing any disallowed scope alongside an allowed one — is refused fail-closed with `Reasons::Mixed`. Set `mixed: true` to filter to allowed addresses only (refusing with `Reasons::Address` if none remain).
- **Public → non-public redirect taint (`taint: true`)** — once any hop in a request chain answers from a `Scopes::Public` IP, any subsequent redirect hop resolving to a non-public IP is refused with `Reasons::Taint` even when `$scopes` also permits `Scopes::Private` or `Scopes::Loopback`. Taint is tracked per request, never leaked across independent calls on the same client.
- **Per-hop `$Veto` callback** — `Closure(Hop $Hop): bool` runs after IP vetting and before TCP connect (and on pooled connection reuse / same-origin keep-alive redirects using the connected peer IP without re-resolving DNS). Returning anything other than strict `true`, or throwing, refuses the hop with `Reasons::Redirect`. If both `$Client->Guard` and `$Client->Redirection` (such as `pin()`) are set, both must allow the hop.
- **Typed refusals vs transient errors** — deterministic policy refusals set `$Response->code = 0` and `$Response->refusal` (`Guard\Reasons`) and are **never** retried by `maxRetries`. Standard redirect refusals also populate `$Response->refusal` even when `$Client->Guard` is `null` (`Hops`, `Downgrade`, `Credentials`, `Redirect`), while `maxRedirects = 0` still returns the raw `3xx` with `$Response->refusal === null`. Transient DNS errors (`NXDOMAIN`, `SERVFAIL`, lookup timeout) and TCP/TLS failures always keep `$Response->refusal === null`.

### What a redirect leg carries

Headers belong to the origin that received them. A hop to another origin — a different scheme,
host or port, an `http` → `https` upgrade included — carries only the headers listed in
`crossOriginHeaders` (by default `Accept`, `Accept-Encoding`, `Accept-Language` and `User-Agent`),
plus the fields that describe a body a 307/308 replays. `Authorization`, cookies, API keys and a
`Host` you set stay behind — the new origin gets its own `Host` — and a later hop back to the first
origin does not bring them back. Add a name to carry it:

```php
$Client->crossOriginHeaders[] = 'X-Request-Id';
```

A hop that stays on the same origin keeps every header.

TLS options follow the same rule. The same origin keeps the leg's TLS context. Another origin gets
the options you passed to `configure()` minus those that belong to the origin you configured them
for: the client certificate (`local_cert`, `local_pk`, `passphrase`) is never presented there,
`verify_peer`, `verify_peer_name` and `allow_self_signed` fall back to PHP's secure defaults,
`SNI_server_name` is dropped and `peer_name` names the new host. A CA bundle (`cafile`, `capath`),
`peer_fingerprint` and the cipher list still apply — a pinned fingerprint makes every hop to another
host fail. Like headers, those options do not come back on a later hop to the configured origin: the
client identity is presented only on legs that never left it.

A hop that steps down from `https` to `http` is refused: the request fails with code `0` and status `'Insecure Redirect'`, and nothing is dialed. Since 307 and 308 replay the original body, following such a hop would put it on the wire in the clear. Opt in when you really want it:

```php
$Client->allowInsecureRedirect = true;
```

### When a chain stops

- Past `maxRedirects` the request fails with code `0` and status `'Too Many Redirects'`; the refused
  3xx head stays readable (`$Response->Header->get('Location')`). `maxRedirects = 0` disables
  redirects: every 3xx is returned as the final response.
- `'Redirect Refused'`, `'Too Many Redirects'`, `'Insecure Redirect'` and `'Redirect Failed'` are
  never retried.
- Batch and event-driven modes cannot re-dial: a hop that passes every check above but needs
  another connection (another origin, or a `Connection: close` 3xx) is delivered as the final 3xx.
  A refusal — by the scheme rules, the hop cap, the downgrade rule or `Redirection` — reaches them
  as code `0`, like any other failure.

A redirect chain never re-points the client. Wherever the chain ends — another origin, or a leg that could not be dialed — the host, port, TLS options and worker count you configured are restored and the connection pool is rebuilt for your own origin, so the next request goes where you sent it. A `configure()` called while the chain runs is kept instead. A `request()` made while the chain runs, by a signal handler, is not sent: the client is at the target of the redirect then, so the request fails with code `0` and status `'Connection Failed'`. `abort()` takes the client back to your origin at once. A leg that cannot be dialed fails with code `0` and status `'Redirect Failed'`, and it is never retried: retrying would send the redirect target's path to your original host.

## One client, one origin

A client is bound to the origin you give `configure()`, and instances do not interfere: two clients in the same process each keep their own host, port, TLS options and pool. Nothing is process-wide — each instance owns its own reactor, its own `on()` hooks, its own counters and its own pool, so any number of clients can run side by side in one process.

Event-driven mode is per instance too, and it is exclusive with reactor adoption: a client that adopted a host reactor through `react()` cannot enter event-driven mode — `on()` refuses it, and `start()` refuses to run. Event-driven mode owns a loop; an adopted-reactor client borrows one. Pick one ownership model per client.

### Pointing a client in use at another origin

`configure()` may be called at any moment: between two requests, in a response callback, in a timer of the loop. Another host, port or TLS options are **another origin**, and a request belongs to the origin it was made for — it never goes, credentials included, to another one. What happens to the work in progress depends on the mode:

| Mode | What `configure()` for another origin does |
|---|---|
| Synchronous and batch | Every request not answered yet fails with code `0`: queued, in flight, waiting for a retry or on a redirect leg. Call `drain()` first to keep them. |
| On a host reactor | The same. A request whose connection is still opening in a Fiber fails too, when that dial ends: its connection is closed and never serves the new origin. |
| Event-driven | A request already sent is still answered, by the origin that received it, and the callback gets that answer; a redirect in it is delivered as the final 3xx, not followed, even when it is the `Redirection` policy that calls `configure()`. A request prepared by `request()` and not sent yet is dropped: call `configure()` first, `request()` after it. |

The last `configure()` wins. When a timer or a signal handler calls it while a synchronous `request()` waits, that request fails with code `0` and the client stays on the new origin after the call returns, even when the call was following a redirect.

In event-driven mode, ask for the next request after `configure()`, in the same callback:

```php
$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response) use ($Client, $token): void {
      if ($Request->URI !== '/where') {
         return;
      }

      // The next request goes to files.example.com, on a new connection
      $Client->configure(new Configs(host: 'files.example.com', port: 443, secure: []));
      $Client->request(method: 'GET', URI: '/report', headers: ['Authorization' => "Bearer {$token}"]);
   }
);
```

The client dials the new origin right after the callback, sends the request there and closes the connection it was using. That dial blocks the loop until it connects or `connectTimeout` ends; when it fails, `Events::ResponseReceive` is called with code `0` and status `'Connection Failed'`. A request asked for in that call is not dialed for you: call `connect()` after it, for a fallback origin for example. A client with several connections moves each one when it answers and its callback asks for a request.

The same host, port and TLS options are the same origin: configuring them again (another `pool`, for example) ends no dial and moves no event-driven connection. In synchronous and batch modes, though, any `configure()` builds the pool again, the same origin included: its connections are closed, and a request in flight on one of them fails with code `0`, unless the [replay rule of the pool](#connection-pool) sends it again: an idempotent method on a reused connection, before any byte of the answer. Call `drain()` first there too.

## Dialing a name

The client dials an address, never a name: it resolves `host` through the [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) node and connects to what comes back. The name itself stays everywhere else — the `Host:` header (`:authority` on HTTP/2), redirects, and TLS: the server name sent (SNI) and the name the certificate must carry are `host`, not the address. An IP literal — `192.0.2.10`, `[2001:db8::1]` or a bare `2001:db8::1` — is dialed as given by default, with no lookup (unless `$resolveLiterals` is `true`).

```php
$Client->configure(new Configs(host: 'api.example.com', port: 443, secure: []));

// Resolves api.example.com, dials its first address, verifies the certificate for api.example.com
$Response = $Client->request(method: 'GET', URI: '/status');
```

When the name has several addresses, they are tried in turn:

- **Order** — the resolver's order (the destination it would pick first comes first), with the address families alternating: IPv6, IPv4, IPv6, …
- **Fallback** — an address that refuses the connection, cannot be reached, or stays silent through its share of the budget is skipped, and the next one is dialed. A TLS failure ends the dial instead: another address would show the same certificate.
- **Memory** — an address that failed is tried last on the dials of the next 10 seconds (per process, per address and port), never skipped: a name whose only address failed still dials it. Reaching it clears it.

One `connectTimeout` covers the whole dial, lookup included: it is taken before the lookup, so a slow nameserver spends the same budget. Each address's TCP connect gets the time left divided by the addresses left — at least 2 seconds — so a silent first address cannot spend it all, and the TLS handshake gets what remains.

On a worker, inside `defer()`, the lookup parks like the rest of the dial (see [What parks](#what-parks)). Anywhere else the lookup asks the system resolver — the answer PHP's own dial would get — and blocks, as the dial always did. Off a worker, a name the system resolver did not resolve is asked again on the next dial; on a worker its failure is kept for 5 seconds, so a name that does not resolve does not block every request.

The lookup is the client's `$Resolution` closure, inherited from [`TCP_Client_CLI`](/manual/WPI/TCP/TCP_Client_CLI/overview/#dialing-a-name), where its 5-argument contract (including the target `$port`) is described. Setting `$Client->resolveLiterals = true` opts caller-configured IP literals into `$Resolution` too. Every server-supplied cross-origin redirect hop always passes through `$Resolution` — including redirects to IP literals or disallowed ports — even when `$resolveLiterals` is `false`, so a remote `Location` header cannot bypass `$Resolution` by pointing at a literal IP (returning to the configured home origin restores `$resolveLiterals`). Setting `$Resolution` to `null` dials the name the way PHP does: a blocking lookup, and only its first address (when `$Guard` is `null`; when `$Guard` is set, a `null` `$Resolution` falls back to `DNS_Client_CLI::resolve()` so IP pinning cannot be bypassed).

## Timeouts

```php
// ? Connection timeout
$Client->connectTimeout = 5;  // 5 seconds

// ? Response timeout
$Client->timeout = 10;        // 10 seconds

$Response = $Client->request(method: 'GET', URI: '/slow-endpoint');

if ($Response->code === 0) {
   echo $Response->status;  // 'Timeout'
}
```

`code === 0` always means no HTTP response was produced, and `status` says why: `'Timeout'`, `'Cancelled'`, `'Connection Failed'`, `'Connection Lost'`, `'Connection Closed'`, `'Truncated Response'`, `'Response Too Large'`, `'Control Flood'` (HTTP/2: the server forced more than `maxControlBytes` of unsent answers), `'Request Header Fields Too Large'`, `'Response Header Fields Too Large'` when the response head (status line + header fields) exceeds 64 KiB, `'Invalid Response'` when the head is not valid HTTP/1.x framing or more than 64 interim responses came before the final one (HTTP/1.1 and HTTP/2), or `'Invalid Chunked Encoding'` when a chunked response's framing is not valid HTTP (a chunk-size line that is not hexadecimal, one too large to be real or longer than 8 KiB, an invalid chunk extension or control byte per RFC 9112 §7.1.1, an invalid or oversized trailer section past 64 KiB, or chunk data that is not terminated by CRLF as RFC 9112 §7.1 requires).

The client trusts no upstream's framing. A response is `'Invalid Response'` when its status line is not `HTTP/1.x SP 3DIGIT [SP reason]` with a code from 100 to 999 (a missing reason phrase is fine; a code from 600 to 999 is handled like a server error and keeps its value in `code`); when its head carries a bare CR or LF, a field line without a colon, a field name that is not a token (whitespace before the colon, a NUL, a control byte), or a NUL in a field value; when `Content-Length` is not one exact number (a sign, a suffix, an overflow, or repeats that disagree — identical repeats are fine); when `Transfer-Encoding` is empty; or when an HTTP/1.0 response uses `Transfer-Encoding`. A folded header line (obs-fold) is joined with a space before it is read. A response framed by both `Transfer-Encoding` and `Content-Length` is read by `Transfer-Encoding` and its connection is never reused. `Connection` is read as a token list: `Connection: TE, close` or `Connection:close` closes the connection.

Interim (1xx) responses — `100 Continue`, `102 Processing`, `103 Early Hints` — are read and dropped before the final response. On both HTTP/1.1 and HTTP/2, at most `HTTP_Client_CLI::INTERIM_LIMIT` (64) are accepted per response leg and each interim head counts toward `maxResponseBytes`; one more fails the request with `'Invalid Response'`, so an upstream cannot keep streaming interims instead of answering. The count starts again on each redirect leg and each retry.

The two timeouts bound different phases. `connectTimeout` bounds each **dial attempt** — the name's lookup, the TCP connect and the TLS handshake together (see [Dialing a name](#dialing-a-name)); it is spent again on every attempt (a retry, a redirect leg, a replay). `timeout` arms only the **response window**, and only once the connection is up and the request has been dispatched.

That split matters on an adopted reactor (see [Embedded Mode](#embedded-mode)): a peer that accepts the TCP connection but never negotiates keeps the deferred Fiber parked until `connectTimeout` elapses. With `connectTimeout = 0` there is no dial deadline at all, and the Fiber stays parked until the deferral's generation is cancelled.

## Retries & Backoff

Automatic retry on connection or timeout failure, with capped exponential backoff and jitter:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

$Client->maxRetries = 3;        // 0 = disabled (default)
$Client->retryDelay = 0.5;      // base delay: ~0.5s, ~1s, ~2s, ...
$Client->retryMaxDelay = 10.0;  // backoff cap in seconds
$Client->retryTimeout = 30.0;   // wall-clock budget for the whole retry campaign
$Client->retryJitter = 0.25;    // proportional jitter fraction (0 = no jitter)

$Response = $Client->request(method: 'GET', URI: '/unstable-endpoint');
```

### HTTP-level retry (`retryOn`)

Retrying on response status codes is opt-in via `retryOn`, honoring the `Retry-After` response header:

```php
$Client->maxRetries = 5;        // also budgets HTTP-level retries
$Client->retryOn = [429, 503];  // retry these status codes

$Response = $Client->request(
   method: 'POST',
   URI: '/jobs',
   body: ['task' => 'render']
);
// @ On 429/503 the client waits (backoff or Retry-After, whichever is
//   larger) and retries — up to maxRetries times
```

Retry rules:

- **Backoff**: `retryDelay` doubles on each attempt, capped at `retryMaxDelay`, plus a proportional jitter of up to `retryJitter` × delay.
- **Campaign budget**: `retryTimeout` (default `60.0`; `0` = unbounded) is a wall-clock budget per request — a retry whose wait would exceed it is vetoed and the request stays failed.
- **Network-failure retries** (connection refused/reset, timeout) apply to idempotent methods only: GET, HEAD, PUT, DELETE, OPTIONS, TRACE. Non-idempotent methods (POST, PATCH) are only retried when the request was provably never sent.
- **Deterministic failures are never retried**: any policy refusal (`$Response->refusal !== null`), plus `'Cancelled'`, `'Response Too Large'`, `'Control Flood'`, `'Response Header Fields Too Large'`, `'Invalid Response'`, `'Invalid Chunked Encoding'`, `'Request Header Fields Too Large'`, `'Insecure Redirect'`, `'Redirect Failed'`, `'Redirect Refused'` and `'Too Many Redirects'` — the same answer would come back. `'Truncated Response'`, `'Connection Lost'` and `'Timeout'` are network failures (with `$Response->refusal === null`) and follow the rules above. Nothing is retried once a chunk has been delivered to `Request\Events::Receive` or once a streamed request body (`Generator` or `Request\Events::Send`) has started yielding bytes.
- **HTTP-level retries** (`retryOn`) are server-solicited and apply to **any** method. `Retry-After` is honored in both delta-seconds and HTTP-date forms, clamped to 300 seconds (`MAX_RETRY_AFTER`); it can extend the computed backoff wait, never shorten it.
- `retryOn` requires `maxRetries > 0` — the same budget caps both retry kinds.
- Backoff is **scheduled on the event loop** — waiting for the next attempt never blocks the process.

## Batch Mode

Send multiple concurrent requests:

```php
$Client->batch();

$Response1 = $Client->request(method: 'GET', URI: '/users');
$Response2 = $Client->request(method: 'GET', URI: '/posts');
$Response3 = $Client->request(method: 'GET', URI: '/comments');

$Client->drain();

// @ All responses are now populated
echo $Response1->code;  // 200
echo $Response2->code;  // 200
echo $Response3->code;  // 200
```

## Streaming Bodies, Trailers & Per-Call Cancel :version="v1.6.0";

Buffered requests remain the default. To stream large downloads, live feeds, uploads or bidirectional exchanges without buffering whole payloads in memory, attach per-request `Request\Events::Receive` / `Request\Events::Send` callbacks via `on()` (one-shot or under a reusable `$key`), pass a `Generator` directly in `$body` for linear uploads, and optionally set `$Client->idleTimeout` — the same API works on both HTTP/1.1 and HTTP/2.

### Stream a response body (`Request\Events::Receive`)

Register `Request\Events::Receive` (`Closure(string $chunk, Response $Response): mixed`) with `on()` to receive decoded body slices as they arrive. `$Response` already has its status code and headers populated before the first chunk is delivered, `$Response->Body->raw` stays `''`, and returning `false` stops the stream early.

Without `$key`, the handler is **one-shot** (consumed and cleared by the next unkeyed `request()`); with a named `$key`, the handler is **reusable** across calls (including parallel `batch()` legs) until cleared with `forget()`:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response;


$Client = new HTTP_Client_CLI;
$Client->configure(new Configs(host: 'files.example.com', port: 443, secure: []));
$Client->idleTimeout = 15.0;

$File = fopen('/tmp/archive.bin', 'wb');
$Response = $Client
   ->on(RequestEvents::Receive, static function (string $chunk, Response $Response) use ($File): bool {
      fwrite($File, $chunk);

      return true; // return false to stop early
   })
   ->request(method: 'GET', URI: '/downloads/archive.bin');
fclose($File);
```

- `Request\Events::Receive` always runs on the **caller's Fiber** (embedded mode) or the **caller's stack** (standalone mode, leaving the event loop for each delivery) — never inside a reactor read callback.
- On HTTP/1.1, chunks are delivered as bytes arrive (a single 1 MiB chunk streams incrementally past the 64 KiB read watermark without deadlocking); reading pauses above 64 KiB undelivered and resumes below 32 KiB.
- On HTTP/2, **only the stream receive window** waits for `Receive` consumption; the connection window replenishes on receipt so one slow or parked callback never stalls sibling streams on the same connection.
- Delivered chunks free their `maxResponseBytes` charge, so multi-GiB streams pass a small `maxResponseBytes` while head + undelivered bytes remain bounded.
- Followed redirects (3xx) and `retryOn` statuses are decided at the response head so their bodies never reach `Receive`.
- Throwing from `Receive` cancels the call cleanly before rethrowing; subsequent calls on the same client continue working normally.

### Stream a request body (`Generator` or `Request\Events::Send`) & bidirectional HTTP/2

For linear uploads (files, generated streams), pass a **`Generator`** directly as `$body` — the client slices yielded chunks automatically to match peer flow-control credit:

```php
$Upload = $Client->request(
   method: 'PUT',
   URI: '/blobs/42',
   headers: ['Content-Type' => 'application/octet-stream'],
   body: (static function () use ($fh): Generator {
      while (($chunk = fread($fh, 65_536)) !== false && $chunk !== '') {
         yield $chunk;
      }
   })()
);
```

For full-duplex **ping-pong** exchanges where outbound chunks depend on inbound replies, register `Request\Events::Send` (`Closure(int $budget): null|string`) alongside `Request\Events::Receive` (pairing them with the same `$key` or one-shot; passing both a non-null `$body` and `Request\Events::Send` throws `InvalidArgumentException`). On HTTP/1.1, streamed uploads use `Transfer-Encoding: chunked` automatically unless you supply an explicit `Content-Length` header matching the emitted byte count; on HTTP/2, chunks are framed as `DATA` respecting peer flow control.

If a server emits an early `2xx` final response while a request body (`string`, `Generator`, or `Request\Events::Send`, on HTTP/1.1 or HTTP/2) is still uploading and stops reading the remaining payload, the client holds completion until the upload finishes rather than returning a premature `2xx` on a truncated upload. When the upload stalls past `$timeout`, the call fails closed with `code === 0` and `status === 'Timeout'` (with `$maxRetries > 0`, buffered idempotent uploads such as `PUT` follow network-failure retry rules, whereas a streamed `Generator` or `Request\Events::Send` source that has already started yielding bytes is never retried).

`Request\Events::Send` has three distinct return values:

- **Non-empty `string`** — body bytes to transmit.
- **`''` (empty string)** — *nothing yet*; keep the request body open without ending the stream and re-poll when peer data, window credit or write readiness arrives.
- **`null`** — end of request body (`0\r\n\r\n` on HTTP/1.1, `END_STREAM` on HTTP/2).

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;

$next = 'ping-1';
$step = 1;

$Client
   ->on(RequestEvents::Receive, static function (string $chunk) use (&$next, &$step): void {
      echo "Received: {$chunk}\n";
      $step++;
      $next = $step <= 3 ? "ping-{$step}" : null;
   }, key: 'rpc')
   ->on(RequestEvents::Send, static function (int $budget) use (&$next): null|string {
      if ($next === null) {
         return null; // close outbound stream
      }
      if ($next === '') {
         return '';   // nothing yet — wait for peer chunk
      }
      $chunk = $next;
      $next = '';

      return $chunk;
   }, key: 'rpc');

$Response = $Client->request(
   method: 'POST',
   URI: '/stream',
   headers: ['TE' => 'trailers'],
   key: 'rpc'
);
$Client->forget(key: 'rpc');
```

### Idle peer timeout (`$Client->idleTimeout`)

`$Client->idleTimeout` (`int|float` seconds; `0` disables it, negative/non-finite throws `InvalidArgumentException`) bounds peer silence independently of total `$timeout`. The idle clock runs **only while waiting for the peer** — it pauses automatically while `Receive` or `Send` is running or parked, and while flow-control backpressure prevents the peer from sending. When the peer truly goes silent for `$idleTimeout` seconds, the call terminates with `code === 0` and `status === 'Timeout'`.

### Re-entrancy rule

Calling `on()`, `forget()`, `request()`, `batch()`, `drain()`, or `abort()` on the **same** `HTTP_Client_CLI` instance from inside `Receive`, `Send`, or a `$body` `Generator` throws `LogicException` **before** mutating handlers or dispatching any request. When a streaming callback needs to make another outbound HTTP call, use a **second** `HTTP_Client_CLI` instance or a second `Response\Resources\HTTP` resource. Calling `cancel($Response)` inside `Receive` is allowed.

### Response trailers

Validated HTTP/1.1 chunked trailers and HTTP/2 trailing `HEADERS` frames are exposed on `$Response->trailers` (lowercased names, `string` or `array<int,string>` for repeated fields) and are **never** merged into `$Response->Header` / `$Response->headers`. Send `TE: trailers` on HTTP/2 requests to advertise trailer support:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;

$Response = $Client
   ->on(RequestEvents::Receive, static function (string $chunk): void {
      // handle response frames
   })
   ->request(
      method: 'POST',
      URI: '/rpc',
      headers: ['TE' => 'trailers']
   );

$grpcStatus = $Response->trailers['grpc-status'] ?? null;
```

Framing, routing, authentication/cookie and connection-specific fields (`authorization`, `connection`, `content-length`, `host`, `keep-alive`, `proxy-authenticate`, `proxy-authorization`, `proxy-connection`, `set-cookie`, `te`, `trailer`, `transfer-encoding`, `upgrade`, `www-authenticate`), pseudo-headers, control bytes and obs-fold are rejected in trailers; secret trailer fields are redacted in debug dumps, and trailers count toward `maxResponseBytes` on both HTTP/1.1 and HTTP/2.

### Per-call cancellation (`cancel()`)

Cancel a single active call by passing its `Response` handle to `cancel()`:

```php
$Client->batch();
$Slow = $Client->request(method: 'GET', URI: '/slow');
$Fast = $Client->request(method: 'GET', URI: '/fast');

// Cancel only $Slow — $Fast completes normally
$Client->cancel($Slow);
$Client->drain();
```

- On **HTTP/2**, `cancel()` sends `RST_STREAM(CANCEL)` for that stream while keeping the multiplexed connection and its connection-level flow-control window whole for sibling and subsequent calls.
- On **HTTP/1.1**, `cancel()` closes only that call's connection without touching sibling or pooled connections.
- Returns `true` when the call was active and cancelled (`code === 0`, `status === 'Cancelled'`); returns `false` if already completed, already cancelled, or unknown.

### Consuming Server-Sent Events

Combine `Request\Events::Receive` with the public WHATWG `text/event-stream` decoder `Bootgly\WPI\Modules\HTTP\Client\SSE` (the client-side mirror of `Bootgly\WPI\Modules\HTTP\Server\SSE`):

```php
use Bootgly\WPI\Modules\HTTP\Client\SSE;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;


$Client = new HTTP_Client_CLI;
$Client->configure(new Configs(host: 'api.example.com', port: 443, secure: []));
$Client->idleTimeout = 30.0;

$Decoder = new SSE(maxEventBytes: 1_048_576);

$Client
   ->on(RequestEvents::Receive, static function (string $chunk) use ($Decoder): bool {
      foreach ($Decoder->feed($chunk) as $Event) {
         echo "[{$Event->event}] ({$Event->id}) {$Event->data}\n";
         if ($Event->event === 'done') {
            return false; // stop the stream early
         }
      }

      return true;
   }, key: 'sse')
   ->request(
      method: 'GET',
      URI: '/events',
      headers: ['Accept' => SSE::TYPE],
      key: 'sse'
   );
$Decoder->finish();
$Client->forget(key: 'sse');
```

`Client\SSE` handles arbitrary chunk boundaries (including 1-byte splits across the leading UTF-8 BOM and `\r\n`), `\r` / `\n` / `\r\n` endings, comments (`:...`), `event`, `data`, `id` (ignoring values with `U+0000`, committing on blank line, resetting on empty `id:`), ASCII-digit-only `retry`, and enforces `$maxEventBytes` (`OverflowException`) without counting comment heartbeats. Per WHATWG, an unterminated trailing event on EOF is discarded by `finish()`.

> [!NOTE]
> `Request\Events` streaming, `Generator` request bodies, and `$idleTimeout` are supported in synchronous, batch and embedded modes (HTTP/1.1 and HTTP/2) without turning on legacy event-driven mode (`HTTP_Client_CLI\Events`). Event-driven mode stays HTTP/1.1 buffered and throws `LogicException` if `Request\Events`, a `Generator` `$body`, or `$idleTimeout > 0` is used. Response compression decoding (`gzip`/`deflate`) is not performed automatically.

## Event-Driven Mode

Register hooks for fully async operation:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: '127.0.0.1', port: 8080)
);

$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response): void {
      echo "Status: {$Response->code}\n";
      echo "Body: {$Response->body}\n";
   }
);

$Client->request(method: 'GET', URI: '/');
$Client->start();
```

### One request after another

`request()` prepares a request, and each `connect()` opens a connection that sends it. A request prepared in a response callback is sent as soon as the callback returns, with no `connect()`:

```php
$targets = ['/one', '/two', '/three', '/four', '/five'];
$left = count($targets);

$Client->on(
   Events::WorkerStarted,
   function (HTTP_Client_CLI $Client) use (&$targets): void {
      // Two connections, each one with a first request of its own
      for ($index = 0; $index < 2; $index++) {
         $Client->request(method: 'GET', URI: array_shift($targets));
         $Client->connect();
      }

      $Client->Event->loop();
   }
);
$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response) use ($Client, &$targets, &$left): void {
      echo "{$Request->URI}: {$Response->code}\n";

      // This connection goes on with the next target
      if ($targets !== []) {
         $Client->request(method: 'GET', URI: array_shift($targets));
      }
      // Every target was answered: close the connections, and the loop ends
      if (--$left === 0) {
         $Client->abort();
      }
   }
);

$Client->start();
```

- The client holds **one** prepared request: the last one, whether a response callback, a timer, another hook or the code after `connect()` prepared it. It carries only its own headers and body.
- When no connection has sent it yet, the next answer sends it, **once**: right after the callback, on the connection that answered, or on a new one when that one closes (`Connection: close`, a body that ends with the connection) or was closed by the callback.
- Every `connect()` sends the prepared request: connections opened one after another with a single `request()` before them send it once each. The answer of a connection that stays open uses it up, so a later `connect()` with no `request()` before it opens an idle connection: nothing goes out a second time.
- A callback that asks for nothing sends nothing: the connection stays open and idle, and when the server closes it later no callback is called.
- A request prepared in `Events::ClientConnect` takes the place of the one prepared before, and that connection sends it. On a connection the client opens by itself for a request, that request is the one sent.
- Opening a new connection blocks the loop until it connects or `connectTimeout` ends. When it fails, `Events::ResponseReceive` is called with code `0` and status `'Connection Failed'`.
- After a failure (code `0`) nothing is dialed for you: the request prepared in its callback, or later, waits for your `connect()`. To try the request that failed again, prepare it again: `request(...)`, then `connect()`.
- With nothing prepared since, `connect()` after a failure, or after an answer whose connection closed, depends on how the last request was sent. One that a `connect()` had sent goes out again, even when another request is the one that failed: the server may have processed it already, so prepare another one first when it must not be repeated. One that an answer had sent is not kept, and an idle connection opens.
- Each connection has its own `Request` and `Response`. A request for the method and target the connection has just used, with the same headers and body, fills the same two objects again: copy what you keep.

### Available Hooks

| Hook | Signature | Description |
|---|---|---|
| `Events::WorkerStarted` | `Closure(HTTP_Client_CLI $Client)` | Called on worker instance initialization. |
| `Events::ClientConnect` | `Closure($Socket, $Connection)` | Called when a connection is established. |
| `Events::ClientDisconnect` | `Closure($Connection)` | Called when a connection is closed. |
| `Events::DataRead` | `Closure($Socket, $Connection)` | Called after raw response data is read. |
| `Events::DataWrite` | `Closure($Socket, $Connection)` | Called after request data is written. |
| `Events::ResponseReceive` | `Closure(Request, Response)` | Called when a complete HTTP response is received, or when the request fails (code `0`). |

## Embedded Mode

A client can run **inside** another runtime instead of driving a loop of its own. In embedded mode it adopts the host's reactor — typically an HTTP server worker's — and every wait parks the calling Fiber instead of pumping a private event loop. The worker keeps serving its other connections while the upstream answers.

The hand-rolled recipe, inside a deferred response, is four calls in this order:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;


return $Response->defer(function (Response $Response) {
   $Client = new HTTP_Client_CLI(HTTP_Client_CLI::MODE_EMBEDDED);
   $Client->react(TCP_Server_CLI::$Event);
   $Client->schedule(fn (mixed $value = null): Response => $Response->wait($value));
   $Client->configure(
      new Configs(host: '127.0.0.1', port: 8080)
   );

   $Upstream = $Client->request(method: 'GET', URI: '/users/1');

   $Response->JSON->send(['code' => $Upstream->code]);
});
```

- `MODE_EMBEDDED` — the client runs inside another process's runtime: no process state lock, no Commands/Terminal, no shutdown signal broadcast and no debugging-vars overwrite. The host owns all of those.
- `react()` — adopt the host's reactor. The client stops owning its loop: `halt()` releases only its own accounting and never destroys the host reactor, and `start()` throws. It must be called before any connection is opened.
- `schedule()` — inject the wait bridge. `$Response->wait()` parks the deferred Fiber on a readiness (or a resource, or `null`), and the client uses that bridge for every wait it would otherwise spend inside a loop.
- `configure()` — the same origin configuration as any other client.

### What parks

`request()` parks the deferred Fiber until the `Response` is complete. `batch()` + `drain()` park it until every batched request settles — `drain()` does not run a loop here, it parks.

If a throw cuts that park — the deferral `Timeout`, say — `drain()` still ends batch mode on its way out, so a job that catches it can keep using the client. The interrupted batch's requests stay pending: the next `request()` or `drain()` waits for them too, unless `abort()` drops them first.

The dial parks too, from the name on: the host name is resolved by the [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) node on the worker's loop, then opening the connection parks on write readiness and the TLS handshake parks on read readiness, in 1-second slices bounded by the dial deadline. So a slow nameserver, or an unreachable or silent upstream, costs the worker nothing but a query and a dialing socket — the reactor keeps ticking and the other connections keep being served. How the name's addresses are tried is under [Dialing a name](#dialing-a-name).

### One Fiber owns one client

An embedded client is driven by exactly **one** Fiber. Code running on the reactor stack — a timer callback, another connection's handler — never dials: it enqueues the request and wakes the owner Fiber, which services the queue between parks. Retry campaigns follow the same rule: the backoff timer fires on the host reactor stack and only hands the re-dispatch over; the owner Fiber performs it.

Do not share one embedded client across deferred contexts, and do not call `request()` from a reactor callback.

### Read the request inside the Fiber

Inside the deferred Fiber, read inbound-request state from `WPI->Request` — never from a `$Request` captured by `use ()`:

```php
return $Response->defer(function (Response $Response) {
   $URI = WPI->Request->URI;  // ✅ this deferral's own admitted request
   // ...
});
```

`defer()` clones the admitted request into the deferral and installs it as `WPI->Request` for every execution segment of that Fiber. The live `$Request` object, on the other hand, belongs to whatever exchange the worker is currently decoding — by the time the Fiber resumes it may already carry another, interleaved request.

### Failure, abort and the parked episode

Every failure terminal resolves the parked episode: the Fiber resumes exactly once, with `code === 0` and a named `status` — the same contract the standalone client honors. That includes the two failures unique to this mode:

- An fd-budget rejection by the host reactor (*selector admission*) fails the in-flight set deterministically instead of hanging the Fiber forever.
- Capacity starvation — a whole silent deadline elapsed and the queue still could not be paired with a connection while nothing is in flight — fails the queue loud (`'Connection Failed'`) instead of parking indefinitely. It applies only to a request that nothing else bounds: with a `timeout` or a deadline, the wait ends there with `'Timeout'`, as on the client's own loop.

`abort()` abandons everything at once: queued, in-flight and retrying requests, and the one whose connection is still opening, terminalize with code `0` (`'Connection Failed'`, or `'Truncated Response'` once bytes had arrived), and **every** connection is closed — idle keep-alive ones included, because they hold reactor registrations too. A dial that waits in a Fiber ends when it wakes: its socket is closed and its request, never sent, returns then. The client stays usable and the next `request()` dials afresh, but the pool floor (`pool['min']`) is not re-warmed: warm-up is per configuration, and the pool re-fills on demand up to `pool['max']`. A parked drain episode, if one is open, is woken to observe the quiescence.

`unpark()` is the companion for a context that will **never** resume — an evicted Fiber whose generation was already settled. It retires that episode's notifier. Never call it while the parked Fiber can still resume: the reactor still holds the read end. `$parked` tells you whether an episode is open at all.

### Prefer the response resource

Everything above is what the built-in HTTP response resource already does for you. Register it once and call it from `defer()`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\HTTP;


$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(Resources: [
      'Upstream' => static fn (object $Context): HTTP => new HTTP(host: 'api.example.com', secure: [])
   ])
);

$Response->defer(function (Response $Response) {
   $Upstream = $Response->Upstream->request(method: 'GET', URI: '/users/1');
   $Response->JSON->send(['code' => $Upstream->code]);
});
```

It wires `MODE_EMBEDDED`, `react()` and `schedule()` for you, and it releases the client when the deferral settles. Reach for the hand-rolled recipe only when you need a client the resource does not give you. See the [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/) page.

The **[MCP client](/manual/API/RPC/MCP_Client/overview/)**'s HTTP transport
(**[`MCP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)**)
is built on this mode: inside `defer()` it mounts an HTTP response resource of its own on the
deferral's `Response`, with redirects and retries off.

## 100-Continue Support

The client automatically handles `Expect: 100-continue` for large request bodies:

```php
$Response = $Client->request(
   method: 'POST',
   URI: '/upload',
   headers: ['Expect' => '100-continue'],
   body: $largePayload
);
// @ Headers are sent first.
// @ Body is sent only after server responds with 100 Continue.
```

`Expect: 100-continue` is HTTP/1.1-only — on HTTP/2 connections the header is stripped (connection-specific fields are forbidden by RFC 9113 §8.2.2) and the body is sent immediately.

If an HTTP/1.1 server sends a final response without `100 Continue`, the client discards the unsent body and closes the connection instead of reusing it (RFC 9110 §10.1.1). Likewise, when a final response arrives before a request body finishes uploading (string, `Generator`, or `Request\Events::Send`), `4xx`/`5xx` (and `3xx` when aborting) stop the upload immediately — flushing `RST_STREAM(NO_ERROR)` on HTTP/2 — whereas an early `2xx` finishes sending the request body unless the peer closes or sends `RST_STREAM(NO_ERROR)` (a non-`NO_ERROR` reset fails the stream, and a stalled server fails closed with code `0` `'Timeout'`).

## Architecture

The HTTP Client CLI is built on top of the TCP Client CLI infrastructure:

| Layer | Component |
|---|---|
| **TCP** | `TCP_Client_CLI` + Connections + Packages |
| **HTTP** | `HTTP_Client_CLI` + Request + Response + Encoders/Decoders |

Each client instance owns a `Select` reactor of its own — the same reactor class that powers the HTTP Server — or adopts a host's through `react()` (see [Embedded Mode](#embedded-mode)). Connection management and the non-blocking I/O model are shared with the server either way.

## Reference

### `Bootgly\WPI\Nodes\HTTP_Client_CLI`

`react()`, `schedule()`, `$Event`, `$owned`, `$Wait` and `MODE_EMBEDDED` are inherited unchanged from [`TCP_Client_CLI`](/manual/WPI/TCP/TCP_Client_CLI/overview/) and are not repeated below.

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Adopts one Configs per concern — for this client, `HTTP_Client_CLI\Configs` — in any order, and returns the client for chaining. Throws `InvalidArgumentException` on a repeated Configs class in the same call or on a Configs this node does not accept, and `ArgumentCountError` while `host` and `port` have never been set. It retires every pooled connection, so in synchronous and batch modes a request in flight on one of them fails with code `0`, the same origin configured again included (there, an idempotent one on a reused connection may be sent again instead). Another host, port or TLS options also fail, in those modes, every other request still pending for the previous origin: queued, waiting for a retry, or whose connection is still opening. In event-driven mode a request already sent is still answered, one prepared and not sent is dropped, and the next one of a response callback goes out on a new connection. See [Pointing a client in use at another origin](#pointing-a-client-in-use-at-another-origin).

```php
new Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs(/* named arguments only */)
```

The client target and its transport. Named arguments only — the constructor's first slot is the `Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`. `secure` takes SSL/TLS stream context options (`[]` for defaults; `peer_name` is auto-set from `host`, with brackets stripped for IPv6 literals). `pool` takes the connection pool bounds `['min' => N, 'max' => N]` (defaults: min `0`, max `1`); when omitted on a reconfigure, the previous bounds are kept. `enableHTTP2` selects the HTTP/2 negotiation mode (`null` = ALPN when `secure` is set; `true` = also h2c prior knowledge on cleartext; `false` = never); when omitted, the current property value is kept.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — (required) | Target host to connect to. |
| `port` | `int` | — (required) | Target port. |
| `workers` | `int` | `0` | Number of worker processes to fork (for benchmarking). |
| `secure` | `null\|array` | `null` | Secure SSL/TLS stream context options. |
| `pool` | `null\|array` | `null` | Connection pool bounds: `['min' => N, 'max' => N]`. |
| `enableHTTP2` | `null\|bool` | `null` | HTTP/2 negotiation mode. |

```php
public function on (
   Event & BackedEnum $Event,
   Closure $Callback,
   null|string $key = null
): self
```

Registers either an event-driven lifecycle hook (`HTTP_Client_CLI\Events::*` — `$key` must be `null` or `InvalidArgumentException` is thrown) or a per-request streaming callback (`HTTP_Client_CLI\Request\Events::Receive` or `Request\Events::Send`, which never enables event-driven mode). When `$key` is `null` (default), `Request\Events` callbacks are one-shot and consumed by the next unkeyed `request()`; when `$key` is a non-empty string, they persist across `request(..., key: $key)` calls (including parallel `batch()` legs) until removed with `forget()`. Passing an empty string `$key` throws `InvalidArgumentException`; calling `on()` re-entrantly from inside a streaming callback throws `LogicException`.

```php
public function forget (
   null|(Event & BackedEnum) $Event = null,
   null|string $key = null
): self
```

Removes registered `Request\Events` streaming callbacks: when `$key` is `null`, `forget()` clears all pending one-shot handlers and `forget($Event)` clears only that pending one-shot event (leaving keyed handlers untouched); when `$key` is given, `forget(key: $key)` removes every `Request\Events` handler under that key and `forget($Event, key: $key)` removes only that specific event under `$key`. Throws `InvalidArgumentException` for non-`Request\Events` enums or an empty string `$key`, and `LogicException` if called re-entrantly from inside a streaming callback.

```php
public function request (
   string $method = 'GET',
   string $URI = '/',
   array $headers = [],
   mixed $body = null,
   null|string $key = null
): self|Response
```

Sends an HTTP request. `method` must be an HTTP token and `URI` must be origin-form (`/path?query`), or `*` with `OPTIONS`; raw spaces, controls, backslashes and fragments are rejected with `InvalidArgumentException` before any connection opens. `$body` accepts a `string`, `array`, or `Generator` (linear streamed upload sliced to peer flow-control budget; empty yielded `''` chunks are skipped). Passing a non-null `$body` together with a `Request\Events::Send` callback, an empty or unknown `$key`, or conflicting `Content-Length` + `Transfer-Encoding` with a streamed upload throws `InvalidArgumentException`. Using `Request\Events`, a `Generator` `$body`, or `$idleTimeout > 0` in event-driven mode, or calling `request()` re-entrantly from inside a streaming callback or `Generator`, throws `LogicException`. In sync mode it waits until the `Response` is complete (following redirects and running retries). In batch mode it returns a `Response` reference immediately — populated later by `drain()`. In event-driven mode it returns `self` and prepares the request that `connect()`, or the next answer, sends — see [One request after another](#one-request-after-another). On an adopted reactor the deferred Fiber parks per wait and runs streaming callbacks strictly on that Fiber.

```php
public function cancel (Response $Response): bool
```

Cancels one active request without affecting sibling calls. On HTTP/2 it sends `RST_STREAM(CANCEL)` while keeping the multiplexed connection and its connection-level flow-control window intact; on HTTP/1.1 it closes only that call's connection. Marks the response with `code = 0` and `status = 'Cancelled'`, withdraws timers and queue/retry entries, and wakes any parked drain episode. Returns `true` when the call was active and cancelled, or `false` if already completed, cancelled, or unknown.

```php
public function batch (): void
```

Enters batch mode: subsequent `request()` calls are deferred until `drain()` is called, enabling concurrent execution. Requests beyond the pool `max` queue and are promoted as capacity frees; over HTTP/2 they multiplex as streams on one connection.

```php
public function drain (): void
```

Runs the event loop until every pending request completes, then leaves batch mode. On an adopted reactor it parks the calling Fiber until every pending request completes instead of running a loop.

```php
public function abort (): void
```

Abandons every queued, in-flight and retrying request and closes every connection — pooled keep-alive ones included. A request whose connection is still opening is abandoned too: it is never sent, and its call returns when that dial ends. An event-driven client keeps the request prepared before, and only its next `connect()` sends it. The client stays usable: the next `request()` dials afresh. The pool floor (`pool['min']`) is not re-warmed — warm-up is per configuration, and the pool re-fills on demand up to `pool['max']`. Abandoned requests terminalize with code `0` (`'Connection Failed'`, or `'Truncated Response'` once bytes arrived), and a parked drain episode, if one is open, is woken to observe the quiescence — its notifier is closed by the parked Fiber itself when it resumes; `unpark()` is for one that never will.

```php
public function unpark (): void
```

Retires the parked drain episode of a context that will never resume. The episode notifier is this client's own pair of descriptors, closed by the parked Fiber when it resumes; an evicted Fiber (its generation settled) never does, so the settled path retires the pair itself. Never call it while the parked Fiber can still resume — the reactor still holds the read end.

```php
public function pin (): static
```

Installs a `Redirection` policy that follows a hop only when it keeps the exact scheme, host and port the client is configured for now, and returns the client. The pin does not move when the client is reconfigured later — call `pin()` again; `$Redirection = null` removes it. Throws `LogicException` on a client that was never configured: it has no origin to pin.

```php
public bool $parked { get; }
```

Whether a drain episode is currently parked on this client.

```php
public int $maxRedirects = 10;
```

Maximum redirects to follow per request. Past it the request fails with code `0` and status `'Too Many Redirects'`, never retried. `0` disables redirects: every 3xx is returned as the final response.

```php
public null|Closure $Redirection = null;
```

Destination policy for redirects: `Closure(string $host, int $port, bool $secure): bool`, asked on every hop — the same origin included — with the target's host (lowercased; an IPv6 literal without brackets, no trailing dot). Anything but `true`, or a throw, fails the request with code `0` and status `'Redirect Refused'` (`$Response->refusal === Reasons::Redirect`). `null` follows every http(s) target.

```php
public null|Guard $Guard = null;
```

Outbound SSRF & per-hop redirect guard (`null` = disabled). Enforces pre-DNS host/port/scheme/credentials checks, single-DNS resolve-once IP pinning through `$Resolution`, post-DNS IP scope/mixed/taint vetting, and per-hop `Guard::$Veto` before TCP connect or pooled reuse. Composes one-way with `$Redirection` (`pin()`): when both are set, both must allow the hop.

```php
public array $crossOriginHeaders = ['accept', 'accept-encoding', 'accept-language', 'user-agent'];
```

Request headers a redirect carries to another origin, compared case-insensitively. Every other header you set stays with the origin that received it; a 307/308 that replays the body also carries `Content-Type`, `Content-Length`, `Content-Encoding` and `Content-Language`.

```php
public null|bool $enableHTTP2 = null;
```

HTTP/2 negotiation mode. `null` (default): offer `h2,http/1.1` via TLS-ALPN when `secure` is set — cleartext stays HTTP/1.1. `true`: also speak h2c prior knowledge on cleartext connections. `false`: never negotiate HTTP/2.

```php
public int|float $idleTimeout = 0;
```

Peer-silence timeout in seconds (`0` = disabled; negative, `NAN`, or `INF` throws `InvalidArgumentException` on assignment). Runs independently of `$timeout`, pausing while streaming callbacks execute or while backpressure stalls the peer.

```php
public int $maxResponseBytes = 16_777_216;
```

Maximum response bytes (headers + undelivered body) per request — 16 MiB by default. `0` = unbounded (an explicit opt-out). Exceeding it fails the request with code `0` and status `'Response Too Large'`, and it is never retried. Enforced consistently on both HTTP/1.1 and HTTP/2: on buffered calls, a declared `Content-Length` (or HTTP/1.1 chunk size) that with the head exceeds the cap fails fast before the body is downloaded; with `Request\Events::Receive`, delivered chunks free their undelivered charge so streams may exceed the cap while unconsumed buffers stay bounded. The response head has its own fixed cap of 64 KiB (`'Response Header Fields Too Large'`), whatever this allows.

```php
public int $maxWireBytes = 0;
```

Optional cumulative wire-byte cap (heads + raw body + trailers, including HTTP/2 frame headers, `HEADERS`/`DATA` padding and priority overhead, and HTTP/1.1 chunk framing with immediate fail-fast on declared chunk sizes exceeding the cap) per request leg, enforced even when streaming to `Request\Events::Receive` (`0` = disabled, default, allowing multi-GiB streamed downloads bounded only by `$maxResponseBytes` undelivered). Past it the request fails with code `0` and status `'Response Too Large'`.

```php
public int $maxControlBytes = 1_048_576;
```

Maximum bytes of answers an HTTP/2 server may make one connection owe it — SETTINGS and PING acknowledgements, WINDOW_UPDATE replenishes — counted since the connection last drained its output, a single read's answers included, so a server that does not read them cannot grow the client. Uploads, request heads and bodies never count. Past it the connection is closed and every request on it fails with code `0` and status `'Control Flood'`, which is never retried. `0` = unbounded; budgets far below the default can trip on a bursty server that does read. HTTP/1.1 is not affected: the client owes an HTTP/1.1 server no answers.

```php
public const int INTERIM_LIMIT = 64;
```

Maximum interim (1xx) responses accepted before the final one, per HTTP/1.1 or HTTP/2 response leg. One more fails the request with code `0` and status `'Invalid Response'`, which is never retried, and interim heads are charged to `maxResponseBytes`. Counted per redirect leg and per retry.

```php
public const int TARGET_LIMIT = 8192;
```

Longest request-target, in bytes, a redirect may produce. A longer one — a hostile `Location`, or relative references compounding hop after hop — fails the request with code `0` and status `'Redirect Refused'`.

```php
public int $maxRetries = 0;
```

Maximum number of retries per request (`0` = disabled). Budgets both network-failure retries and HTTP-level (`retryOn`) retries.

```php
public int|float $retryDelay = 1.0;
```

Base backoff delay in seconds — doubles on each retry attempt.

```php
public int|float $retryMaxDelay = 30.0;
```

Backoff delay cap in seconds.

```php
public int|float $retryTimeout = 60.0;
```

Wall-clock retry campaign budget per request, in seconds (`0` = unbounded). A retry whose wait would exceed the budget is vetoed.

```php
public float $retryJitter = 0.25;
```

Proportional jitter fraction applied to each backoff delay (`0` = no jitter).

```php
public array $retryOn = [];
```

Opt-in HTTP-level retry status codes (e.g. `[429, 503]`). Requires `maxRetries > 0`. Honors the `Retry-After` response header and applies to any method.

```php
public const int MAX_RETRY_AFTER = 300;
```

Clamp, in seconds, applied to the `Retry-After` response header (both delta-seconds and HTTP-date forms).

```php
public protected(set) Pool $Pool;
```

The per-origin connection pool (sync/batch modes). Publicly readable for configuration (`expiration`) and observability.

### `Bootgly\WPI\Interfaces\TCP_Client_CLI\Pool`

```php
public int $min;
```

Pool floor — connections pre-dialed lazily on the first request. Default `0`.

```php
public int $max;
```

Pool ceiling — the maximum number of live pooled connections. Default `1`, capped at `1000` (Select event backend limit). `min` is clamped to `max`.

```php
public int|float $expiration = 0;
```

Idle eviction age in seconds (`0` = never evict). Idle connections parked longer than this are closed on the next acquisition.

```php
public protected(set) array $idle = [];
```

Parked connections, keyed by socket ID.

```php
public protected(set) array $busy = [];
```

In-flight connections, keyed by socket ID.

```php
public private(set) int $created = 0;
```

Live pooled connections (attached minus dropped).

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events`

Backed string enum implementing `Bootgly\WPI\Event` for per-request streaming callbacks registered via `on()` and removed via `forget()`.

| Case | Value | Signature | Description |
|---|---|---|---|
| `Receive` | `'receive'` | `Closure(string $chunk, Response $Response): mixed` | Receives decoded response body chunks on the caller's stack/Fiber; returning `false` stops the stream early while preserving response status and headers. |
| `Send` | `'send'` | `Closure(int $budget): null\|string` | Supplies outbound request body bytes on the caller's stack/Fiber (`string` sends bytes, `''` waits without ending the stream, `null` signals EOF). |

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response`

```php
public null|Reasons $refusal = null;
```

Deterministic policy refusal reason (`Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons`) populated alongside `code = 0` when a request or redirect is refused by policy (never retried by `$maxRetries`). Always `null` on normal HTTP responses and transient DNS/TCP/TLS failures. Reset to `null` by `Response::reset()`.

```php
public string $address = '';
```

Actual connected remote peer IP address (canonicalized without port or brackets, e.g. `'127.0.0.1'` or `'::1'`), populated once a transport connection is established to carry the request on HTTP/1.1 or HTTP/2 across fresh dials and pooled reuse (including if the peer closes without sending a response), or `''` when never connected or refused pre-connect. Reset to `''` by `Response::reset()`.

```php
public private(set) array $trailers = [];
```

Validated response trailer fields received on HTTP/1.1 chunked responses or HTTP/2 trailing `HEADERS` frames, keyed by lowercased field name (`string` or `array<int,string>` for repeated fields). Never merged into `$Header` or `$headers`.

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard` :version="v1.6.0";

Immutable `Redactable` policy value object. Configuration is exposed via `public private(set)` properties:

| Property | Type | Description |
|---|---|---|
| `ports` | `array<int,int>` | Normalized allowed destination ports (`1..65535`); `[]` allows any valid port. |
| `scopes` | `array<int,Scopes>` | Deduplicated non-empty list of allowed `Resolver\Scopes` cases. |
| `secureOnly` | `bool` | Whether HTTPS is required on the initial hop and every redirect hop. |
| `taint` | `bool` | Whether a prior `Scopes::Public` hop forbids redirecting to a non-public IP. |
| `mixed` | `bool` | `false` fails closed on mixed public/non-public or disallowed DNS answers; `true` filters to allowed addresses. |
| `Veto` | `null\|Closure(Hop):bool` | Optional per-hop veto closure (`#[Secret]`, masked in debug dumps). |

```php
public function __construct (
   null|array $ports = null,
   array $scopes = [Scopes::Public],
   bool $secureOnly = false,
   bool $taint = true,
   bool $mixed = false,
   null|callable $Veto = null
)
```

Creates an immutable outbound SSRF & per-hop redirect guard. Throws `InvalidArgumentException` on non-integer or out-of-range (`1..65535`) ports, empty `$scopes`, or non-`Scopes` entries. `$ports = null` defaults to `[443]` when `$secureOnly === true`, else `[80, 443]`; pass `[]` to allow any valid port `1..65535`. `$Veto` is normalized via `Closure::fromCallable()` and marked `#[Secret]` (`Redactable`).

```php
public function screen (
   string $host,
   int $port,
   bool $secure,
   bool $credentials = false
): null|Reasons
```

Runs pre-DNS destination validation (credentials, scheme, canonical host / obscure IPv4 / internal name policy, port). Returns `null` when allowed or the deterministic `Reasons` case when refused.

```php
public function vet (array $addresses, bool $tainted = false): array
```

Vets resolved canonical IP addresses against `$scopes`, `$mixed` and `$taint`. Returns `[null, list<string>, bool]` (`[null, $admitted, $allPublic]`) on admission or `[Reasons, [], false]` on refusal.

```php
public function approve (Hop $Hop): bool
```

Invokes `$Veto($Hop)` fail-closed: returns `true` when `$Veto === null` or `$Veto($Hop) === true`; returns `false` on any other value or thrown `Throwable`.

```php
public function probe (string $IP): bool
```

Returns `true` when `$IP` classifies as `Scopes::Public` (used to arm per-request redirect taint from the connected peer IP).

```php
public static function normalize (string $host): string
```

Canonicalizes a host into lowercased comparison form (IPv6 shortest form without brackets, no trailing dot).

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Hop` :version="v1.6.0";

Immutable `final readonly` value object passed to `Guard::$Veto`:

| Property | Type | Description |
|---|---|---|
| `host` | `string` | Canonical lowercased target host (IPv6 without brackets, no trailing dot). |
| `port` | `int` | Target port (`1..65535`). |
| `secure` | `bool` | `true` for HTTPS, `false` for cleartext HTTP. |
| `URI` | `string` | Target request-target path and optional query. |
| `method` | `string` | Effective HTTP method for this hop. |
| `code` | `int` | `0` for the initial hop; `301`/`302`/`303`/`307`/`308` for redirect hops. |
| `hop` | `int` | `0` for the initial hop; `1..N` for redirect hops. |
| `same` | `bool` | `true` for initial hop and same-origin redirects; `false` for cross-origin redirects. |
| `originHost` | `string` | Canonical lowercased host of the initial request origin. |
| `originPort` | `int` | Port of the initial request origin. |
| `originSecure` | `bool` | Whether the initial request origin used HTTPS. |
| `addresses` | `array<int,string>` | Vetted resolved IP address(es) for this hop, or connected peer IP on pooled reuse. |
| `public` | `bool` | `true` when every address in `$addresses` classifies as `Scopes::Public`. |

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons` :version="v1.6.0";

String-backed enum of deterministic policy refusals populated on `Response::$refusal`:

| Case | Value | Meaning |
|---|---|---|
| `Address` | `'address'` | Resolved IP scope is disallowed by `Guard::$scopes`. |
| `Credentials` | `'credentials'` | URL or `Location` carries authority userinfo (`user:pass@`). |
| `Downgrade` | `'downgrade'` | HTTPS → HTTP redirect downgrade refused. |
| `Hops` | `'hops'` | Redirect count exceeded `HTTP_Client_CLI::$maxRedirects`. |
| `Host` | `'host'` | Empty/invalid host, obscure/non-canonical IPv4, or disallowed internal hostname. |
| `Mixed` | `'mixed'` | DNS answer mixed public and non-public addresses (or disallowed scopes under `mixed: false`). |
| `Port` | `'port'` | Destination port outside `Guard::$ports`. |
| `Redirect` | `'redirect'` | Refused by `Guard::$Veto` / `$Redirection`, invalid `Location`, non-http(s) scheme, or target past `TARGET_LIMIT`. |
| `Scheme` | `'scheme'` | Non-HTTPS scheme refused under `Guard::$secureOnly`. |
| `Taint` | `'taint'` | Public origin/hop redirected to a non-public address under `Guard::$taint`. |

```php
public function describe (bool $redirect = false): string
```

Maps this refusal reason to its human-readable `Response::$status` text (`'Address Refused'`, `'Credentials Refused'` or `'Redirect Refused'` when `$redirect === true`, `'Insecure Redirect'`, `'Too Many Redirects'`, `'Host Refused'`, `'Mixed Address Refused'`, `'Port Refused'`, `'Redirect Refused'`, `'Scheme Refused'`, `'Taint Refused'`).

### `Bootgly\WPI\Modules\HTTP\Client\RetryAfter`

```php
public static function parse (null|string $value, null|int $now = null): null|int
```

Parses an RFC 9110 §10.2.3 `Retry-After` header value — non-negative ASCII delay-seconds or an HTTP-date (IMF-fixdate, RFC 850 with RFC 9110 §5.6.7 two-digit year window, or ANSI C `asctime()`) — into raw non-negative seconds without clamping. Past HTTP-dates clamp to `0`; `null`, empty, or malformed values return `null`. Optional `$now` overrides the current Unix timestamp for deterministic testing.

### `Bootgly\WPI\Modules\HTTP\Client\SSE`

```php
public const string TYPE = 'text/event-stream';
```

Canonical WHATWG Server-Sent Events MIME type (for `Accept` headers or content-type checks).

```php
public int $maxEventBytes;
```

Maximum bytes buffered for a single incomplete line or uncommitted event (`0` = unbounded; default `1_048_576`). Comment keep-alive lines do not count toward this cap.

```php
public private(set) string $lastEventId = '';
```

The last committed event ID across the stream (for `Last-Event-ID` resume).

```php
public private(set) null|int $retry = null;
```

The latest valid `retry:` reconnection delay in milliseconds (`null` until received).

```php
public function __construct (int $maxEventBytes = 1_048_576)
```

Creates an incremental WHATWG `text/event-stream` decoder. `$maxEventBytes` bounds the memory of any single incomplete line or uncommitted event (`0` = unbounded); throws `InvalidArgumentException` when negative.

```php
public function feed (string $chunk): array
```

Feeds the next decoded byte slice and returns an array of dispatched `Bootgly\WPI\Modules\HTTP\Client\SSE\Event` instances in wire order. Throws `OverflowException` if a line or event exceeds `$maxEventBytes` (clearing in-progress buffers while preserving committed `$lastEventId`).

```php
public function finish (): array
```

Signals EOF, discarding any unterminated trailing event per WHATWG and returning `[]`.

```php
public function reconnect (): void
```

Prepares the decoder for a reconnected SSE stream leg per WHATWG §9.2.6: resets the UTF-8 BOM probe, line/event buffers, and `CR` carry-over while preserving committed `$lastEventId` and `$retry`.

```php
public function reset (): void
```

Resets all decoder state (`$lastEventId`, `$retry`, BOM probe, and in-progress buffers) for a fresh stream.

### `Bootgly\WPI\Modules\HTTP\Client\SSE\Event`

```php
public private(set) string $data;
```

Joined `data:` payload lines for this event.

```php
public private(set) string $event;
```

Event type from `event:` (defaults to `'message'`).

```php
public private(set) null|string $id;
```

Active last-event ID at dispatch time (`null` when empty).

```php
public private(set) null|int $retry;
```

Per-event `retry:` delay in milliseconds (`null` when not set on this event).
