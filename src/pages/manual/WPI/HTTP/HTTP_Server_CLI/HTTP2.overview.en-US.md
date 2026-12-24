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

## Built-in protection

The HTTP/2 decoder enforces RFC 9113 limits per connection, with safe defaults:

- **128 concurrent streams** (`MAX_CONCURRENT_STREAMS`) — excess streams are refused
  without killing the connection.
- **16 KB frames and 16 KB decoded header lists** — larger input is a connection error.
- **Rapid-reset mitigation** (CVE-2023-44487) — more than 64 stream resets inside a
  10-second window closes the connection with `ENHANCE_YOUR_CALM`. The data that was still on its way
  when the server refused a request is discarded and does not count.
- **Flow control** on both directions — responses larger than the peer's window are
  parked and drained as `WINDOW_UPDATE` credit arrives; request bodies are capped by
  the same `Request\Configs(maxBodySize:)` used for HTTP/1.1, and forms with files by
  `maxFileSize` (413 past it).
- **Worker memory budget** — each stream body is charged at what the allocator spends to
  keep it (a body over about 680 KiB is charged a whole 2 MiB chunk) to the bodies share of the
  worker's [memory budget](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#memory-budget), shared with
  HTTP/1.1 bodies; a stream that does not fit is refused with `413` (`503` for the text
  fields of a form) while the connection and its other streams carry on. Parked response tails are charged the same way, to the output
  share and to the 12 MiB a connection may hold — a tail that does not fit resets its stream.
- Malformed requests (uppercase header names, connection-specific fields, `content-length`
  mismatch) are rejected per stream with `400`/`RST_STREAM` — one bad stream never takes
  down the connection.

## Current limitations

- **No server push** — `PUSH_PROMISE` is never sent (deprecated in practice; Chrome
  removed support). `PRIORITY` frames are accepted and ignored (RFC 9113 deprecated the
  priority tree).
- **Response streaming APIs are HTTP/1.1-oriented**: over HTTP/2, `$Response->upload()`
  file ranges are materialized into DATA frames (up to 16 MiB) and `Transfer-Encoding`
  is stripped — chunked framing does not exist in HTTP/2.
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
