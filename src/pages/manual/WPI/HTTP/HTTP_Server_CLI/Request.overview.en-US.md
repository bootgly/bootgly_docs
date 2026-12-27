# HTTP Server CLI — Request

The `Request` object is automatically available in every route handler of the HTTP Server CLI. It provides a concise structure to access common request parameters such as headers, URI, query strings, and body content.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
```

## Connection

`address`: The IP address from which the request originated.

```php
$Request->address; // '127.0.0.1'
```

`port`: The port number of the remote client that opened the connection.

```php
$Request->port; // 52252
```

`serverPort` :version="v1.6.0";: The local port of the server listener that accepted the connection (`0` on unbound synthetic requests). Derived from the accepting socket — never from the client-controlled `Host` header — so multi-listener handlers can reliably distinguish public and internal ports over both HTTP/1.1 and HTTP/2.

```php
$Request->serverPort; // 8080
```

`listener` :version="v1.6.0";: The zero-based listener index that accepted the connection (`0` = primary `Configs` listener, `1+` = extra `Configs::$Listeners` in order). Read-only from outside `Request`.

```php
$Request->listener; // 0
```

`scheme`: The protocol scheme, either `http` or `https`.

```php
$Request->scheme; // 'https'
```

## HTTP

`method`: The HTTP method used for the request. Implemented methods are `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, and `OPTIONS`; any other valid HTTP token method is rejected with `501 Not Implemented` (in both HTTP/1.1 and HTTP/2), while malformed method tokens are rejected with `400 Bad Request` (HTTP/1.1) or `PROTOCOL_ERROR` (HTTP/2).

```php
$Request->method; // 'GET'
```

`URI`: The Uniform Resource Identifier of the request. Bootgly accepts RFC 9112 §3.2 `origin-form` (`/...`), server-wide `OPTIONS *` (answered directly with `200 OK`, `Allow`, and `Content-Length: 0` before middlewares and routing), and `absolute-form` (`http://...` over cleartext or `https://...` over TLS — normalized to its path and query, defaulting an empty path to `/`, while its authority overrides `Host`). Request targets containing bytes outside the RFC 3986 URI alphabet (such as spaces, `#`, `\`, control bytes, or raw non-ASCII bytes) or `*` with a method other than `OPTIONS` are rejected with `400 Bad Request`:

```php
$Request->URI; // '/test/foo?query=abc&query2=xyz'
```

`protocol`: The protocol version used in the request (`HTTP/1.1` or `HTTP/1.0`). Syntactically valid unsupported versions (`HTTP/DIGIT.DIGIT`) return `505 HTTP Version Not Supported`; malformed version tokens return `400 Bad Request`. On `HTTP/1.0`, `Expect: 100-continue` is ignored and no `1xx` interim response is sent (RFC 9110 §15.2):

```php
$Request->protocol; // 'HTTP/1.1'
```

### Resource

`URL`: The URL (Uniform Resource Locator) path part of the URI. Still based on the above context of a URI on HTTP Servers in Bootgly and as a URL is a subset of a URI, in Bootgly a URL (locator) is the path where the resource is located, without the query string:

```php
$Request->URL; // '/test/foo'
```

`URN`: The URN (Uniform Resource Name) last path part of the URL. Based on the above context of a URL, a URN (name) is the last part (node) of a URL path and identifies the name of the resource. Obviously, this semantics only remains if its use in practice follows this same pattern.

```php
$Request->URN; // 'foo'
```

### Query

`query`: The query string portion of the URI.

```php
$Request->query; // 'query=abc&query2=xyz'
```

`queries`: An associative array of the parsed query string.

```php
$Request->queries; // Array ( [query] => abc [query2] => xyz )
```

## HTTP Header

`Header`: The Header class.

```php
$Request->Header->get('X-Requested-With'); // Get value of X-Requested-With Header
```

`Header->remove()` drops one field from `Header->get()` and `headers` for the rest of the request — `true` when it was there. The cookies already parsed stay parsed (and paid for), unless the field removed is `Cookie` itself — then they are dropped, and on deferred work what they were charged stays charged until the request is cleaned. The raw header block is not rewritten — on HTTP/1 `$Request->raw` still shows the field, on HTTP/2 (no raw block: `raw` is built from the current fields) it does not — and values already read from the field stay as they were: removing `Authorization` after `$Request->token` was read leaves that token readable.

```php
$Request->Header->remove('X-Debug'); // true; Header->get('X-Debug') is null from now on
```

`Header->append()` adds one field that `Header->get()` and `headers` see — `true` when it was added. It returns `false`, adding nothing, when a field of that name is already there, or when the field is one no request decoder would accept: a name that is not an HTTP token, or a value carrying a control character other than a tab (CR and LF included). Like `remove()`, it leaves the raw header block as received: the field shows in `$Request->raw` on HTTP/2 only.

```php
$Request->Header->append('X-Trace', 'abc');        // true
$Request->Header->append('X-Note', "v\r\nX-A: 1"); // false: CR/LF in the value
```

`headers`: The HTTP Headers in array.

```php
$Request->headers;
/*
Array (
  User-Agent] => BootglyHTTPClient/1.0
  [Accept] => */*,
  [Set-Cookie] => Array (
    [0] => user_id=123; Expires=Wed, 21 Oct 2024 07:28:00 GMT
    [1] => session_token=abc; HttpOnly
  )
)
*/
```

### Host Information

`host`: The fully qualified domain name of the server.

```php
$Request->host; // 'v1.docs.bootgly.com'
```

`domain`: The domain part of the host.

```php
$Request->domain; // 'bootgly.com'
```

`subdomain`: The subdomain part of the host.

```php
$Request->subdomain; // 'v1.docs'
```

`subdomains`: An array containing individual subdomain components.

```php
$Request->subdomains; // Array ( [0] => 'docs' [1] => 'v1' )
```

### Cookies

`Cookies`: The class that represents the HTTP Header Cookies of the request.

```php
$Request->Header->Cookies;
```

`cookies`: An array of cookies sent with the request.

```php
$Request->cookies; // Array ( [cookie_name] => cookie_value )
```

## HTTP Body

`Body`: The class that represents the HTTP Body of the request.

```php
$Request->Body;
```

### Streamed request bodies (`Body->read()`) :version="v1.6.0";

When a route is opted in via `Router::route(..., stream: true)`, HTTP/2 dispatches the
request on `HEADERS` without buffering the body first. Read chunks inside `Response::defer()` with
`$Request->Body->read()`, inspect `$Request->Body->trailers` after EOF (`null`), and configure
dedicated bounds via `Request\Configs(maxStreamBodySize:, maxStreamIdleTime:, maxStreamWallTime:)`:

```php
return $Response->defer(function (Response $Response, Request $Request): void {
   $total = 0;
   while (($chunk = $Request->Body->read()) !== null) {
      $total += strlen($chunk);
   }

   $Response->send("received {$total} bytes");
});
```

On HTTP/1.1, `$Request->Body->read()` inside `defer()` returns the buffered body as a single chunk
followed by `null`, so handlers remain portable across protocols.

On a streamed HTTP/2 request (`$Request->Body->streamed === true`):

- Calling `$Request->Body->read()` outside a live `Response::defer()` Fiber throws `LogicException`.
- Reading buffered body accessors (`$Request->input`, `$Request->fields`, `$Request->files`,
  `$Request->Body->raw`, `$Request->raw`, `$Request->input()`, `$Request->receive()`, and
  `$Request->download()`) throws `LogicException` instead of silently returning empty data.
- Integrity, limit, timeout, and peer-reset failures throw `Request\Raw\Body\Failure` with a
  `Request\Raw\Body\Causes` case rather than returning `null`.

See [HTTP/2 — Stream request bodies and full-duplex responses](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/#stream-request-bodies-and-full-duplex-responses)
for full-duplex examples, flow control, middleware behavior, and the complete Reference.

### Input

`input`: The raw input content data from the request.

```php
$Request->input; // Raw input content data as string
```

A `multipart/form-data` body is the one exception: it never lands in `input`, which stays
empty for it. That body streams straight into `fields` and `files` while it is being
received, so reading `input` on an upload is expected to give you `''` — read `fields` and
`files` instead.

### Fields

`fields`: The decoded request body, as an associative array.

Parsing is dispatched on the `Content-Type`, never on the request method — `POST`, `PUT`,
`PATCH` and `DELETE` all produce the same fields for the same bytes:

- `application/json` — the decoded JSON array;
- `application/x-www-form-urlencoded` — the parsed form fields;
- `multipart/form-data` — the text parts (file parts land in `files` instead).

Any other media type yields `[]`: Bootgly never guesses how to parse a body whose type it
was not told. A request with no body yields `[]` as well, without touching the parser.

```php
$Request->fields; // Array ( [field_name] => field_value )
```

### Files

`files`: An associative array of files uploaded through the request. It replaces the
legacy `$_FILES` superglobal, and each record carries the same keys: `name` (the
sanitized file name — preserving valid UTF-8 letters and combining marks such as
accents while stripping directory traversal, leading dots, control bytes and
unsafe symbols, falling back to ASCII on invalid UTF-8), `type`, `size`, `error`
(an `UPLOAD_ERR_*` constant) and `tmp_name` (the temp file the streaming decoder
wrote to disk).

```php
$Request->files; // Array ( [file_name] => file_attributes )
```

`type` is the part's `Content-Type` as the client sent it (surrounding spaces trimmed) — a hint, never proof:
anything can claim `image/png`. To accept a file by what it really is, validate it with the
[`MIME` rule](/manual/ADI/Validators/overview/#mime), which sniffs the bytes.
`tmp_name` lives in `Context::upload()` — `projects/<Name>/storage/temp/files/downloaded/` when a
project is mounted (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment), or `BOOTGLY_UPLOADS_DIR` (`BOOTGLY_STORAGE_DIR . 'temp/files/downloaded/'`) when
unmounted — a folder owned by that project's server (booting another project only sweeps its own
staging directory): persist an upload with `store()` before the request ends. On a root launch with a
runtime `user`, the server hands that folder to the `user` before the workers fork, or says why it cannot (see [Privilege Dropping](/manual/WPI/TCP/TCP_Server_CLI/overview/#privilege-dropping)).

Each part's header block is parsed by the multipart grammar (RFC 7578): the
`Content-Disposition` parameters may come in any order, quoted or not, with or without a space
after `:` and `;`, and `Content-Type` may come before or after it. The outer
`multipart/form-data` `Content-Type` parameter list follows RFC 9110 §5.6.6 and RFC 2046 §5.1.1
strictly: `boundary` is matched case-insensitively in any parameter position (quoted or unquoted,
with internal spaces allowed when quoted), while unmatched or stray quotes, duplicate `boundary`
parameters, trailing spaces, and malformed parameters are rejected with **`400 Bad Request`**. A part that breaks the
grammar makes the whole request a **`400 Bad Request`**, before any temp file is written for
it:

- no `Content-Disposition`, or one whose type is not `form-data`;
- a missing or empty `name`;
- a repeated `Content-Disposition`, `Content-Type`, `name` or `filename`;
- a parameter that breaks the list: whitespace around `=`, no value, or text after its value;
- a header line that is not a field (folded, without `:`, or with an invalid field name);
- a control byte in a header value, or an unterminated quoted string.

Inside a quoted value, `\"` and `\\` are escapes (the quoted-string grammar) and every other
backslash is kept, so a Windows path arrives whole. Browsers do not escape `\`: a name or
filename that *ends* in `\` reads as an unterminated string and is refused.

`filename*` (the RFC 5987 form) is ignored: a part that carries only `filename*` is a text
field.

An **empty file input** — a form submitted with no file chosen — still arrives as a
multipart part (`filename=""`), and decodes exactly as PHP's native parser would: the
record carries `error` = `UPLOAD_ERR_NO_FILE` (4) with empty `name`, `type` and
`tmp_name`, and **no temp file is created** for it. Gate on
`$file['error'] === UPLOAD_ERR_OK` before treating a record as an actual upload.

When a repeated name pairs an empty file input with a real upload — two
`<input type="file" name="doc">` fields, only one of them filled — the real upload keeps the
name, whichever part comes first; between empty inputs alone, the last one is kept, as PHP
does. Two real uploads under one plain name are refused with **`400 Bad Request`**; a name
with a `[]` segment (`docs[]`, `rows[][doc]`) appends every part, empty inputs included, so
each row keeps its position.

A multipart body may also arrive with `Transfer-Encoding: chunked` — a client that streams an
upload without knowing its length. Its parts reach `files` and `fields` exactly as with
`Content-Length`. The bound differs: a chunked body is gathered in memory up to
`maxBodySize` before its parts are written out, while a `Content-Length` body streams to disk
up to `maxFileSize`. Over HTTP/2 a multipart body always streams to disk up to `maxFileSize`, with
or without a `Content-Length`.

### Persist an upload (store)

`store()` moves a finished upload from its temp file into a [Storage](/guide/storage/overview/)
disk — Local, S3, or any registered driver — streaming the bytes (constant memory) and
removing the temp file on success.

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => ['uploads' => ['driver' => 's3', 'bucket' => 'assets', /* … */]],
]);

$Request->download();
$path = $Request->store('avatar', 'users/1/avatar.png', $Storage->open('uploads'));
// $path === 'users/1/avatar.png' on success, false otherwise ($Disk->error has the reason)
```

```php
public function store (string $key, string $path, Driver $Disk, array $options = []): string|false
```

Persists the uploaded file under `$key` into `$Disk` at `$path` (an empty `$path`, or one ending
in `/`, falls back to the uploaded file name). `$options` are forwarded to the driver's `write()`
(e.g. S3 `type`/`meta`). Returns the stored path, or `false` when the key is missing, the part
failed to upload, or the disk write failed — in which case the temp file is left for `clean()` to
reclaim and the reason is on `$Disk->error`.

## Metadata

`raw`: The raw HTTP request data — the request line, the header block and the body, whether or
not `input` was read. It is not the bytes on the wire, so never forward it as a request: a chunked
body is held de-chunked under its `Transfer-Encoding: chunked` head, a multipart body streamed to
files is absent, and an HTTP/2 head is built from its decoded fields.

```php
$Request->raw; // HTTP request data as string
```

On HTTP/1 the header block is the one received (`Header->raw`). An HTTP/2 request has no raw
header block — HPACK carries none, so `Header->raw` is `''` and `Header->length` is `0` — and
`raw` builds its field lines from the current fields each time it is read, one line per value of a
repeated field. A field removed (or appended) before the read shows as it is now on HTTP/2, while
HTTP/1 keeps the block as received:

```php
$Request->Header->remove('X-Debug');
$Request->raw; // HTTP/2: no "x-debug" line · HTTP/1: "X-Debug: …" still there
$Request->Header->raw; // HTTP/2: '' · HTTP/1: the header block as received
```

`on`: The date on which the request was created.

```php
$Request->on; // '2020-03-10'
```

`at`: The time at which the request was created.

```php
$Request->at; // '17:16:18'
```

`time`: A Unix timestamp representing the time of request.

```php
$Request->time; // 1586496524
```

`secure`: Indicates if the request was made over HTTPS.

```php
$Request->secure; // true
```

## HTTP Authentication

```php
public function authenticate () : Basic|null;
```

This method extracts Basic authorization credentials from an HTTP Request. The Basic scheme match is case-insensitive as required by RFC 7235, so `Basic` and `basic` are both accepted. It only parses credentials; verification belongs to authentication guards and application resolvers. Bearer transport is exposed through `$Request->token` and handled by router authentication guards. Authentication parsing is cached per request and reset when the request is cloned or rebooted.

### Example of use

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Authentications\Basic;

$Credentials = $Request->authenticate();

if ($Credentials instanceof Basic) {
   $username = $Credentials->username;
   $password = $Credentials->password;

   // Verify username and password...
}

$token = $Request->token; // Bearer token for Router\Middlewares\Authentication\Bearer/JWT
```

### Generated metadata

`username`: The username provided in basic authentication.

```php
$Request->username; // 'bootgly'
```

`password`: The password provided in basic authentication.

```php
$Request->password; // 'example123'
```

`token`: The token provided in Bearer authentication.

```php
$Request->token; // 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9...'
```

`identity`: The authenticated principal exposed by authentication guards.

```php
$Request->identity; // Bootgly\API\Security\Identity|string|null
```

`claims`: Verified token claims exposed by token-based guards.

```php
$Request->claims; // ['sub' => 'user-1', 'scope' => 'demo:read']
```

> A debug dump of the request (`var_dump`, `print_r`, `Dumper`) masks the Basic password, the Bearer token, the credential header fields, the raw header block and the cookies. Reading `$Request->password`, `$Request->token` or a header still returns the real value. See [Redaction](/manual/Bootgly/essential/debugging/overview/#redaction).

See [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) for guard-based Basic, Bearer, JWT, and Session examples.

## HTTP Content Negotiation

```php
public function negotiate (int $with = self::ACCEPTS_TYPES) : array;
```

The negotiate method is responsible for parsing the client's HTTP request headers and negotiating preferences regarding media types, languages, charsets, and encodings.

The negotiate method checks the relevant HTTP request header (such as `Accept`, `Accept-Language`, `Accept-Charset`, or `Accept-Encoding`) to retrieve the client's preferences. It then parses the values using regular expressions to extract the items and their respective qualities (if specified). The results are sorted by quality and returned as an array.

If the request header is empty or cannot be parsed, the method returns an empty array.

### Example of use

```php
// Assume a client makes a request to the server
// and the server receives the request object

// Negotiate the client's preferred language
$preferred_languages = $Request->negotiate(Request::ACCEPTS_LANGUAGES);

// Determine the best language to use based on server-supported languages
$available_languages = ['en', 'fr', 'de']; // Assume these are the languages the server supports

$selected_language = '';
foreach ($preferred_languages as $language => $quality) {
  if ( in_array($language, $available_languages) ) {
    $selected_language = $language;
    break;
  }
}

// Set the response language
if ( ! empty($selected_language) ) {
  // Set the response headers to indicate the selected language
  $Response->Header->set('Content-Language', $selected_language);
}

// Now, the server can generate a response in the selected language
// and send it back to the client
// ...
```

### Parameters

#### $with (optional)

An integer indicating the type of negotiation to be performed. Possible values are:

- `self::ACCEPTS_TYPES`: Negotiate media types (default).
- `self::ACCEPTS_LANGUAGES`: Negotiate languages.
- `self::ACCEPTS_CHARSETS`: Negotiate charsets.
- `self::ACCEPTS_ENCODINGS`: Negotiate encodings.

### Generated / availables metadata

`types`: The MIME type preferred by the HTTP Client in order of relevance.

```php
$Request->types; // Array ( [0] => 'text/html' [1] => 'text/plain' )
```

`type`: The MIME type most preferred by the HTTP Client.

```php
$Request->type; // 'text/html'
```

`languages`: The languages preferred by the HTTP Client in order of relevance.

```php
$Request->languages; // Array ( [0] => 'en-US' [1] => 'pt-BR' )
```

`language`: The language most preferred by the HTTP Client.

```php
$Request->language; // 'en-US'
```

`charsets`: The charsets preferred by the HTTP Client in order of relevance.

```php
$Request->charsets; // Array ( [0] => 'UTF-8' [1] => 'ISO-8859-15' )
```

`charset`: The charset most preferred by the HTTP Client.

```php
$Request->charset; // 'UTF-8'
```

`encodings`: The encodings preferred by the HTTP Client in order of relevance.

```php
$Request->encodings; // Array ( [0] => 'gzip' [1] => 'deflate' )
```

`encoding`: The encoding most preferred by the HTTP Client.

```php
$Request->encoding; // 'gzip'
```

### Notes

- This method is useful for servers that wish to provide content tailored to the client's preferences, such as sending the correct version of an image file based on the format accepted by the user's browser.
- Make sure to use the return values of this method according to your application's business logic, such as selecting the best response format based on the client's preferences.

## HTTP Caching

```php
public function freshen () : bool;
```

The freshen() method is responsible for determining whether a client request is considered "fresh" or not, based on certain headers and cache settings. This is useful for deciding whether to provide a completely new response or if a cached response can be used.

### Return

- Returns true if the request is considered fresh and can be served with a `cached` response.
- Returns false if the request is not considered fresh, and a `new response` should be generated.

### Evaluation Criteria

- The request must be of type `GET` or `HEAD`. Other request types are not considered fresh.
- The `Cache-Control` header should not contain the `no-cache` directive, indicating that the response should not be served from the cache.
- The `If-None-Match` (ETag) header is checked against the ETag of the cached response. If the ETags match, the cached response is considered valid.
- The `If-Modified-Since` header is compared with the `Last-Modified` header of the cached response. If the modification date of the response is not more recent than (equal to or older than) the date specified in the `If-Modified-Since` header, the cached response is considered valid.

### Example with Last-Modified

```php
// Suppose the HTTP client request arrives like this...:

/*
GET / HTTP/1.1
Host: lab.bootgly.com:8080
User-Agent: insomnia/2023.4.0
If-Modified-Since: Fri, 14 Jul 2023 09:00:00 GMT
Accept: text/html

...
*/

$Response->Header->set('Last-Modified', 'Fri, 14 Jul 2023 08:00:00 GMT');

if ($Request->fresh) {
   return $Response(code: 304); // From the second response on, the return is here
}
else {
   return $Response(body: 'test')->send(); // On the first response, the return is here
}
```

### Generated metadata

`fresh`: Flag indicating if the request is to be considered fresh.

```php
$Request->fresh; // true
```

`stale`: Flag indicating if the request is to be considered stale.

```php
$Request->stale; // false
```

## Security Configuration

### Host Allowlist

```php
public static array $allowedHosts = [];
```

When non-empty, any request whose `Host` header (case-insensitive, port-agnostic) does not match an entry in the list is rejected with `400 Bad Request` at decode time — before any handler or middleware runs. For `absolute-form` requests (RFC 9112 §3.2.2), the request-target's authority overrides the received `Host` header and is the value checked against `$allowedHosts`.

This blocks Host-header spoofing attacks such as cache poisoning and password-reset poisoning in multi-tenant applications (RFC 9112 §3.2 / §7.2).

Each entry is a **lowercase hostname without port**. Wildcard prefix `*.example.com` matches any single-label subdomain (`api.example.com`) but NOT the apex domain itself (`example.com`) and NOT multi-label subdomains (`a.b.example.com`). An empty list (the default) disables enforcement for backward compatibility — zero overhead on the hot path.

#### Example

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

// ? Allow only known hosts
Request::$allowedHosts = [
   'example.com',
   '*.example.com',  // matches api.example.com, app.example.com, etc.
   'localhost',
];
// @ Any request with a Host header not in this list receives 400 Bad Request
```

#### IPv6 support

IPv6 bracketed literals are handled correctly — the port portion after the closing `]` is stripped before matching:

```php
Request::$allowedHosts = [
   '[::1]',
   'localhost',
];
```

#### Disabling enforcement

```php
// : Reset to default — no enforcement
Request::$allowedHosts = [];
```

> **Note:** Set `$allowedHosts` before the server starts (e.g. in your bootstrap or project file). The value is inherited by all worker processes.

### Head & Framing Compliance

The HTTP/1.1 head parser and chunked body decoder enforce RFC 9110 / RFC 9112 framing boundaries before any middleware or route runs:

- **Head size limits (16 KiB total head, 8 KiB target, `Request::$maxHeaderFields` lines):** exceeding a limit returns a part-specific status code whether the head arrived complete or fragmented — `414 URI Too Long` for oversized targets, `431 Request Header Fields Too Large` for oversized or excessive header fields, `501 Not Implemented` for unrecognized/oversized valid method tokens, and `400 Bad Request` for malformed syntax.
- **`Transfer-Encoding` list parsing:** comma-separated values are parsed per RFC 9110 §5.6.1.2 (empty elements ignored up to 16). Only `chunked` as the final coding is accepted: empty values, repeated or parameterized `chunked`, non-final `chunked`, `obs-fold`, or `Transfer-Encoding` combined with `Content-Length` return `400 Bad Request`; unsupported codings preceding a final `chunked` (such as `gzip, chunked`) return `501 Not Implemented`.
- **Chunked body framing:** bare LF line endings in chunk size, chunk data, or trailers are rejected immediately with `400 Bad Request`. Chunk sizes exceeding signed 64-bit integer range (`> PHP_INT_MAX`) return `400 Bad Request`, while valid sizes exceeding `Request::$maxBodySize` return `413 Request Entity Too Large`.
- **Request deadlines:** incomplete HTTP/1.1 request headers time out after `5 s` (closed silently). Body decoding is bounded by absolute deadlines anchored when body decoding starts (never refreshed per packet): `30 s` for `chunked` bodies (`5 s` for trailers once the terminal zero chunk arrives) and `60 s` for `Content-Length` and `multipart/form-data` bodies. Expiring a body deadline answers `408 Request Timeout` and immediately releases worker body memory (plus spooled-upload disk quota, file handles, and temp files for multipart), even if the peer stops sending bytes or `connectionIdleTimeout` is `0`.

### Byte-range Limit

```php
public static int $maxRanges = 16;
```

Maximum number of members accepted in a single `Range` header. A request whose range set exceeds the limit is answered with `416 Range Not Satisfiable` (`Content-Range: bytes */<size>`) — the file is never read and no body is produced.

This bounds response amplification: without it, a few hundred bytes of `Range` header repeating the same range over and over would turn into one file read and one body copy **per member** (RFC 9110 §14.2). A 32-member set against an 82 KB file is already a ~2.6 MB response from a 261-byte header.

The limit is enforced before the set is parsed — the header is split at most `$maxRanges + 1` times — so an oversized set costs nothing beyond the check itself.

#### Example

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

// ? Tighten the limit on a static-file server
Request::$maxRanges = 4;
// @ `Range: bytes=0-9,20-29,40-49,60-69,80-89` (5 members) now receives 416 Range Not Satisfiable
```

#### Coalescing

Within the limit, `Response::upload()` combines the accepted set: overlapping and adjacent ranges are merged into a single part, keeping each merged part at its earliest requested position. Duplicated ranges therefore cannot multiply the response body.

```php
// @ `Range: bytes=0-9,5-14,15-19` → one part: `Content-Range: bytes 0-19/<size>`
```

When coalescing leaves a single range, the response is a plain `206 Partial Content` with a `Content-Range` header instead of a `multipart/byteranges` body.

#### Disabling byte ranges

Any value below `1` rejects every `Range` header with `416`:

```php
// : Refuse all range requests
Request::$maxRanges = 0;
```

> **Note:** Set `$maxRanges` before the server starts (e.g. in your bootstrap or project file). The value is inherited by all worker processes.

## Session

`Session`: the session object, lazy-initialized and persisted through the configured handler (cache-backed, `file` driver by default).

By default, mounted projects isolate their session store under `projects/<Name>/storage/sessions/`
(`Context::locate('sessions')` — or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment) — records in `sessions/cache` beside the session key
`sessions/.cache.key` (or `sessions/.secret` for the File handler), with HMAC context and any
default SysV segment derived from `Context::identify()` so projects in the same kit never share
session keys or records. Outside a mounted project the paths resolve to `storage/sessions/cache` and
`storage/sessions/.cache.key`. Both directories are created owner-only (`0700`), and neither may be a link, group- or world-writable, or owned by another user — whether the key is managed or an explicit `secret` — so a process that does not own them (root, over the directory a root launch handed to the workers' runtime user) refuses the store instead of reading or writing through it. Earlier releases kept the records in `storage/cache` (and later `storage/projects/<scope>/sessions/`): an upgrade starts from an empty store, so every visitor signs in again once, and the old `session:` entries left in `storage/cache` can be deleted. To keep the records elsewhere, give the handler its own `path`.

```php
$Request->Session; // Session object
```

Read and write it through the instance API — `get()`/`set()`, the bulk `put()`/`forget()`, `pull()`, `has()`/`check()`, `list()`, `flush()`, and `regenerate()` right after a privilege change. Every signature is in the [Reference](#reference) at the end of this page.

The server persists the session for you: once at the end of the synchronous cycle, right before the response is encoded, and — when the route deferred its response — again when the deferred work completes — on success, on error, at a handoff to SSE (before its wire is built) and at a handoff to a nested `defer()` (at the handoff itself). Once response headers are committed (`$Response->open()` streaming deferral or `$Response->SSE->open()`), `Set-Cookie` can no longer be sent: calling `regenerate()` or mutating a brand-new (unloaded) session (`set()`, `put()`, `delete()`, `pull()`, `forget()`, `flush()`) throws a `LogicException` without mutating session data or creating an orphan record; writes to an already-loaded session succeed and are persisted synchronously when the deferred work completes (without emitting `Set-Cookie`). A cancelled deferral (the client left while it was parked) gets no save point of its own — the server does not persist it; the Session's own destructor is a safety net, though, so a write made before the client left can still reach storage later, when the cycle collector reclaims the abandoned generation. Inside deferred work reach the session through the snapshot — the closure's second argument, the same object as `$Response->Request` — as `$Request->Session`; a session first touched after the first `wait()` still emits its `Set-Cookie` on the deferred response when the work returns normally (before headers are committed), never on an error answer.

When the route touched the Session before `defer()`, the deferral shares that Session object with the live request. If another request presenting the same cookie writes while the deferral is still parked, the deferred save meets a stale revision and is discarded rather than silently overwriting the newer write: the deferred response still answers, its Session write is simply lost, and the client keeps its cookie and the newer data — keep the writes of one session on one side of a parked deferral.

### Configuration

Session policy lives on the `Session` statics. Declare it at boot, before the server starts — the workers inherit the values:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session;

Session::$name = 'SID';                // explicit cookie name override (default `'PHPSID'`; mounted projects resolve to `PHPSID_<hash8>`)
Session::$lifetime = 604800;           // seconds a record may stay idle before GC purges it
Session::$cookieLifetime = 604800;     // cookie Max-Age in seconds; 0 = browser-session cookie
Session::$cookiePath = '/';
Session::$domain = '';
Session::$autoUpdateTimestamp = true;  // sliding expiration: a read refreshes the record
Session::$gcProbability = [1, 20000];  // purge odds per finished request
Session::$secure = true;               // false only for HTTP-only development
Session::$httpOnly = true;
Session::$sameSite = 'Lax';            // or 'Strict'
```

When `Session::$name` is left at its default `'PHPSID'`, `Session::resolve()` appends a deterministic 8-hex-character SHA-256 suffix derived from `Context::identify()` on mounted projects (`PHPSID_<hash8>`) so sibling projects on the same host never overwrite each other's session cookie. An explicit `Session::$name` override is preserved unchanged, and unmounted processes keep `'PHPSID'`. Renaming or moving a project changes `Context::identify()` and therefore rotates the default cookie name.

With the Cache or Database handler, `Session::$lifetime` is also each record's TTL and must be at least 1 second: a lower value makes every save (`write()` / `commit()`) raise `InvalidArgumentException` instead of storing a session that never expires; `touch()` raises `InvalidArgumentException` on `Cache` and returns `false` without throwing on `Database`.

A value you assign wins. `php.ini` — `session.gc_maxlifetime`, `session.gc_probability`/`session.gc_divisor` and the cookie params — fills only the statics still holding their declared default, so a policy written at boot is never replaced when the first session initializes; with an untouched `php.ini` that makes the cookie a browser-session one and takes PHP's GC odds. `$secure`, `$httpOnly` and `$sameSite` are never read from `php.ini`. A static assigned after the first session takes effect on the next cookie or purge.

### Database-backed sessions :version="v1.6.0";

To share sessions across multiple hosts using your existing SQL database (PostgreSQL, MySQL 5.7/8.4, or SQLite), scaffold the portable `bootgly_sessions` table and point `Session\Handler` at `Handlers\Database` before the server starts:

```bash :toolbar="true";
php bootgly project <name> migrate create --template=sessions
php bootgly project <name> migrate up
```

Then configure the handler at boot (before workers fork):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handler;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers;

Session::$lifetime = 604800;
Session::$autoUpdateTimestamp = true;

Handler::$class = Handlers::Database->value;
Handler::$config = [
   'driver' => 'pgsql',          // 'pgsql', 'mysql', or 'sqlite'
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => getenv('DB_PASS'),
   'table' => 'bootgly_sessions',
   'timeout' => 3.0,             // short dedicated timeout (seconds)
   'touchInterval' => 60,        // throttle touch() writes in SQL (0 disables)
   // Optional authenticated encryption at rest (choose secret OR secret_path):
   'secret' => getenv('SESSION_SECRET'), // >= 32 bytes
];
```

You may pass either a database configuration array or a `Bootgly\ADI\Databases\SQL\Config` instance (for example `'config' => $SQLConfig`), never the application's `SQL` facade:

- **Isolated primary-only handle:** the handler always forces `replicas: []` and `pool: ['min' => 0, 'max' => 1]`, opening its own connection lazily on first use inside each worker (never before `pcntl_fork()`). Even when every connection in the application's own `SQL` pool is parked inside open transactions, sessions still load and commit.
- **Hashed IDs, atomic revisions and optional sealing:** raw session IDs are never written to the database (`id` stores `hash('sha256', $sessionId)`). Every update and revocation matches a 256-bit random `revision` and expiry predicate atomically in one SQL statement (`WHERE id = ? AND revision = ? AND expires_at > ?`), so two workers committing the same snapshot yield exactly one winner and revoked or expired sessions are never revived. Payloads are base64-encoded by default (safe across `latin1` MySQL 5.7 tables and arbitrary binary bytes) or sealed with AES-256-GCM bound to the session ID and project context when `secret` or `secret_path` is provided.
- **Throttled sliding expiry and outage containment:** `touch()` moves `expires_at` only when `updated_at <= now - touchInterval` without changing `revision`. Both `touch()` and `purge()` catch database errors and return `false` instead of throwing.
- **Blocking round trip:** each database session call blocks the worker event loop for one short primary-database round trip (bounded by `timeout`, default `3.0` s). An awaiting, non-blocking session handler variant is planned for a later minor release.

### Payload rules

Session payloads accept only scalars (`int`, `float`, `string`, `bool`), `null`, and arrays — up to depth `64` and `10 000` nodes, without reference cycles or shared references. `save()` validates the payload before writing and throws `InvalidArgumentException` if an object, enum, resource, reference graph, or oversized structure was stored, leaving the existing persisted record untouched. Numeric-string root keys (such as `$Session->set('123', 2)`) round-trip intact across File, Cache, and Database handlers.

<span id="request-validation"></span>

## Request Validation

Bootgly validates request data with composable rule objects before your handler runs. It revolves around three pieces:

- [`Bootgly\ADI\Validation`](/manual/ADI/Validation/overview/) — the standalone engine: runs a set of rules against an array of input data, accumulating errors per field. It lives in the ADI layer, so the same rules validate CLI input, jobs and seeders.
- [`Bootgly\ADI\Validators\*`](/manual/ADI/Validators/overview/) — built-in rule classes (`Required`, `Boolean`, `Integer`, `Minimum`, `Maximum`, `In`, `Email`, `URL`, `Date`, `Confirmed`, `Regex`, `Size`, `MIME`, `Extension`).
- `Validator` middleware — applies validation to one Request source and fails fast (default `422 Unprocessable Entity`) if invalid. See [Middlewares → Validator](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#validator).

### Standalone Validation

Run validation directly on any associative array — useful when you need access to the validation result inside a handler:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Required;

$Validation = new Validation(
   source: $Request->fields,
   rules: [
      'email' => [new Required, new Email],
      'age'   => [new Required, new Integer, new Minimum(18), new Maximum(120)],
   ]
);

$Validation->valid;  // true | false
$Validation->errors; // ['email' => ['email must be a valid email address.'], ...]
```

Errors are stored as `array<field, array<string>>` — a single field can accumulate multiple messages (one per failed rule). How the engine treats blank values, implicit rules and messages is on [Validation](/manual/ADI/Validation/overview/); the [Validation guide](/guide/validation/overview/) walks through it, with recipes outside HTTP.

### Available Sources

The `Validator` middleware reads one request source, picked with the `Sources` enum: `Fields`, `Queries`, `Headers`, `Cookies` or `Files`. Which `Request` property each case reads, and how it matches rule keys, is in the [`Sources` Reference](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#bootglywpinodeshttp_server_cliroutermiddlewaresvalidatorsources) of Middlewares.

### Built-in Validators

Each built-in rule's arguments, the values it accepts and rejects, and its default message are on [Validators](/manual/ADI/Validators/overview/). Every rule also takes an optional `message` as its last constructor argument, which replaces that default — see [Messages](/manual/ADI/Validation/overview/#messages).

### Custom Rules

Extend `Bootgly\ADI\Validators`, set the default error message in `$template` and implement `validate()` (returns `true` if valid):

```php
use Bootgly\ADI\Validators;

$InviteCode = new class extends Validators {
   protected string $template = '{field} must match the demo invite code.';

   public function validate (string $field, mixed $value, array $data): bool
   {
      return is_string($value) && $value === 'bootgly';
   }
};
```

List it like a built-in rule — `'code' => [new Required, $InviteCode]`. How to give it placeholders, make it run on blank fields or read other fields — and why not to override `format()` — is in [Write a custom rule](/manual/ADI/Validation/overview/#write-a-custom-rule).

### Validator Middleware

To plug validation directly into a route, use the `Validator` middleware. The handler is skipped if any rule fails:

```php
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Required;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources;

yield $Router->route('/users', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true, 'user' => $Request->fields]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'email' => [new Required, new Email],
   ], Source: Sources::Fields),
]);
```

See [Middlewares → Validator](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#validator) for the full middleware reference (status code, JSON errors, fallback closure).

### End-to-End Example

A complete router showcasing all validation modes — body, query string, file upload, custom rule, and a custom failure response:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Extension;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\MIME;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Regex;
use Bootgly\ADI\Validators\Required;
use Bootgly\ADI\Validators\Size;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources;

$Custom = new class extends Validators {
   protected string $template = '{field} must match the demo invite code.';

   public function validate (string $field, mixed $value, array $data): bool
   {
      return is_string($value) && $value === 'bootgly';
   }
};

// Fail-closed body validation
yield $Router->route('/validation/middleware', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true, 'fields' => $Request->fields]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'email' => [new Required, new Email],
      'age'   => [new Required, new Integer, new Minimum(18), new Maximum(120)],
   ], Source: Sources::Fields),
]);

// Custom failure response
yield $Router->route('/validation/fallback', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['created' => true]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(
      rules: ['email' => [new Required, new Email]],
      Source: Sources::Fields,
      fallback: function (Request $Request, Response $Response, Validation $Validation): Response {
         $Response->code(400);
         return $Response->JSON->send([
            'created' => false,
            'fields'  => $Request->fields,
            'errors'  => $Validation->errors,
         ]);
      }
   ),
]);

// Query validation
yield $Router->route('/validation/query', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['queries' => $Request->queries]);
}, GET, middlewares: [
   new Validator(rules: [
      'page'   => [new Integer, new Minimum(1)],
      'filter' => [new Regex('/\A[a-z0-9_-]+\z/')],
   ], Source: Sources::Queries),
]);

// File upload validation
yield $Router->route('/validation/files', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['files' => $Request->files]);
}, POST, middlewares: [
   new BodyParser(maxSize: 3 * 1024 * 1024),
   new Validator(rules: [
      'avatar' => [
         new Required,
         new Size(2 * 1024 * 1024),
         new MIME(['image/jpeg', 'image/png']),
         new Extension(['jpg', 'jpeg', 'png']),
      ],
   ], Source: Sources::Files),
]);

// Custom rule
yield $Router->route('/validation/custom', function (Request $Request, Response $Response) {
   return $Response->JSON->send(['accepted' => true]);
}, POST, middlewares: [
   new BodyParser,
   new Validator(rules: [
      'code' => [new Required, $Custom],
   ], Source: Sources::Fields),
]);
```

In the upload route, `BodyParser` gets a `maxSize` above the `Size` limit, because the multipart body also carries the boundaries and part headers. With its default of 1 MiB, it would answer `413` to any upload over 1 MiB before `Size` could run — see [Middlewares → BodyParser](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#bodyparser).

## Reference

### Session instance API

`$Request->Session` is a `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session`. Its payload lives in the object, never in `$_SESSION`, and the server persists it for you (see [Session](#session)) — a handler only reads and writes. Two properties are publicly readable: `$id`, the current session ID, and `$loaded`, `true` only when the ID presented by the cookie matched a server-issued record that was read back. Every mutator below also appends the session `Set-Cookie` to the current response, once; reading never does.

```php
public function get (string $name, mixed $default = null): mixed
```

Reads one value, or `$default` when the key is absent. The lookup is `??`-based, so a stored `null` yields `$default` too.

```php
public function set (string $name, mixed $value): void
```

Stores one value and marks the session dirty for the next save.

```php
public function put (array|string $key, mixed $value = null): void
```

Bulk store. An `array<array-key, mixed>` merges every pair in one call; a `string` key delegates to `set()` with `$value`.

```php
public function pull (string $name, mixed $default = null): mixed
```

Reads a value and deletes it in the same call — a `get()` followed by a `delete()`. Returns `$default` when the key is absent.

```php
public function delete (string $name): void
```

Removes one key.

```php
public function forget (array|string $name): void
```

Bulk remove. An `array<int, array-key>` unsets every listed key in one call; a `string` key delegates to `delete()`.

```php
public function has (string $name): bool
```

`true` when the key exists **and** its value is not `null` — it is an `isset()`.

```php
public function check (string $name): bool
```

`true` when the key exists, even when its value is `null` — it is an `array_key_exists()`. Use it to tell a stored `null` from a key that was never written.

```php
public function list (): array
```

Returns the whole payload as an `array<array-key, mixed>`.

```php
public function flush (): void
```

Drops every key. An emptied session is destroyed at the next save instead of being written back empty.

```php
public function regenerate (): void
```

Rotates the session ID — call it immediately after authenticating a user or elevating privileges. The old record is destroyed, a fresh cryptographically random ID is generated, the payload is migrated and the `Set-Cookie` of the current response is updated. When another request already changed or revoked the loaded snapshot, the stale payload is discarded rather than migrated into the new ID. Throws `RuntimeException` when a loaded session's handler does not implement the atomic commit/revoke contract.

```php
public function save (): void
```

Persists the session through the configured handler, or destroys the record when `flush()` emptied it. Validates that the payload contains only scalars, `null`, and arrays within the depth (`64`) and node (`10 000`) bounds without shared or cyclic references, throwing `InvalidArgumentException` before writing if violated. The server already calls it at every save point of the request cycle, so a handler rarely needs to; it returns immediately when nothing changed or no handler is configured.

```php
public static function resolve (): string
```

Resolves the active session cookie name. Returns `PHPSID_<hash8>` (first 8 hex characters of `hash('sha256', Context::identify())`) when a project is mounted and `Session::$name` is still `'PHPSID'`, preserving explicit `Session::$name` overrides and returning `'PHPSID'` when unmounted.

### Database session handler

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers\Database` implements `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Committing` and is registered on `Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Session\Handlers::Database`.

```php
public function __construct (array|SQLConfig $config = [])
```

Accepts a database configuration array or an `ADI\Databases\SQL\Config` value (never an `SQL` facade). Unknown keys, unsupported drivers (anything other than `pgsql`, `mysql`, or `sqlite`), invalid `[schema.]table` identifiers, non-positive/non-finite timeouts, negative `touchInterval`, or passing both `secret` and `secret_path` throw `InvalidArgumentException`. Read-only properties exposed after construction: `$table`, `$touchInterval`, `$timeout`, and `$Clock`.

| Option | Default | Description |
|--------|---------|-------------|
| `config` | `null` | Base `Bootgly\ADI\Databases\SQL\Config` instance (explicit keys override it; `replicas` and `pool` are always replaced) |
| `driver` | `'pgsql'` | Primary dialect: `'pgsql'`, `'mysql'`, or `'sqlite'` |
| `host`, `port`, `database`, `username`, `password`, `secure`, `statements`, `parameters`, `routing`, `migrations`, `datetime` | Driver defaults | Primary `SQL\Config` connection options (credentials redacted in debug dumps and stack traces) |
| `replicas`, `pool` | Forced | Admitted so an existing DB config array can be passed directly, but always forced to `replicas: []` and `pool: ['min' => 0, 'max' => 1]` |
| `table` | `'bootgly_sessions'` | Table (or `schema.table`) matching the `sessions` migration template |
| `timeout` | `3.0` | Dedicated primary query timeout in seconds (must be positive and finite; when `config` is passed without an explicit `timeout`, clamped to `min($Base->timeout, 3.0)`) |
| `touchInterval` | `60` | Minimum seconds between `touch()` updates in SQL (`0` updates every call) |
| `secret` | `null` | Explicit sealing secret (>= 32 bytes) for AES-256-GCM at rest; mutually exclusive with `secret_path` |
| `secret_path` | `null` | Owner-only (`0600`) key file path created/imported safely (symlinks and group/world-writable ancestors refused); mutually exclusive with `secret` |
| `clock` | `new Clock` | Optional `Bootgly\ABI\Clock` instance or `Closure` for deterministic time in tests |

```php
public function fetch (string $sessionId, null|string &$revision = null): string|false
```

Reads a non-expired session row by `hash('sha256', $sessionId)`, decodes base64 (or authenticates and decrypts the AES-256-GCM envelope when sealing is enabled), sets `$revision` to the stored 64-char hex revision on hit, and returns `false` on miss, expiry, or corruption/tampering.

```php
public function commit (string $sessionId, string $sessionData, null|string &$revision): bool
```

Atomically creates a row when `$revision === null` (only when absent or expired) or updates an existing live row matching `$revision` (`WHERE id = ? AND revision = ? AND expires_at > ?`), rotating `$revision` to a fresh 256-bit hex token on success and returning `false` on conflict, expiry, or revocation.

```php
public function revoke (string $sessionId, string $revision): bool
```

Atomically deletes a live row matching both `id` and `$revision`, returning `true` only when that exact snapshot was revoked.

```php
public function read (string $sessionId): string|false
```

Delegates to `fetch()` without returning the revision.

```php
public function write (string $sessionId, string $sessionData): bool
```

Unconditionally upserts a session row with a fresh revision and TTL (`Session::$lifetime >= 1`).

```php
public function touch (string $sessionId): bool
```

Extends `expires_at` (and `updated_at`) for a live row when `updated_at <= now - $touchInterval`, without changing `revision` or reviving expired/revoked rows. Catches failures and returns `false` instead of throwing.

```php
public function destroy (string $sessionId): bool
```

Deletes the session row by hashed ID, returning `true` even when absent.

```php
public function purge (int $maxLifetime): bool
```

Deletes expired rows (`expires_at <= now`). Catches failures and returns `false` instead of throwing.
