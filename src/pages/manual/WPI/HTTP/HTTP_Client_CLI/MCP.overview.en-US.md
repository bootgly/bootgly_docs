# MCP client over HTTP

`Bootgly\WPI\Nodes\MCP_Client_CLI` is the **Streamable HTTP** transport of the
**[MCP client](/manual/API/RPC/MCP_Client/overview/)**: it carries the client's messages to an MCP
server behind a URL. Every message is one `POST` to the endpoint — answered either with
`application/json`, or with a `text/event-stream` decoded incrementally via
`Bootgly\WPI\Modules\HTTP\Client\SSE` and returned as soon as the response to the request arrives.

The transport builds and owns its **[HTTP client](/manual/WPI/HTTP/HTTP_Client_CLI/overview/)**:
HTTP/1.1, **no redirect followed, no request retried**. From your application it takes only the
endpoint, a token hook, the timeouts, the answer bound, TLS options, a dial seam and — inside a
request handler — the deferral's `Response`.

## Call a tool from a command

From a command or a job, build the transport with the server's URL, the client with your
application's name and version, and call:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

$Client = new MCP_Client(
   new MCP_Client_CLI('https://engine.example.com/mcp'),
   name: 'App',
   version: '1.0.0'
);

$tools = $Client->walk();                       // every tool, page after page
$result = $Client->call('render', ['scene' => 42]);

$Client->close();
```

Here the transport runs on an event loop of its own and **blocks the caller** while the server
answers, for as long as you keep it. `close()` ends a legacy session with its `DELETE` (best
effort: a `405` or a failure is ignored) and closes the connections. What `call()` returns, and
how the client agrees on a protocol era, is the same on every transport: see the
**[MCP client](/manual/API/RPC/MCP_Client/overview/)**.

## Call a tool from a request handler

A command can block while the server answers; a request handler cannot — the worker serves other
connections. Inside a handler, call from **[`defer()`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)**
and pass the deferral's `Response` to the transport: the call parks the deferred Fiber on the
worker's reactor and resumes it when the answer arrives.

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\API\RPC\MCP_Client\Rejection;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

yield $Router->route('/preview', function (Request $Request, Response $Response) {
   return $Response->defer(function (Response $Response) {
      $Client = new MCP_Client(
         new MCP_Client_CLI('https://engine.example.com/mcp', timeout: 10, Response: $Response),
         name: 'App',
         version: '1.0.0'
      );

      try {
         $result = $Client->call('render', ['scene' => 42]);
         $Response->JSON->send($result['structuredContent'] ?? []);
      }
      catch (Rejection | Failure) {
         $Response(code: 502)->JSON->send(['error' => 'The engine is unavailable.']);
      }
   });
});
```

With `Response`, the transport mounts an HTTP response resource of its own on the deferral's
`Response` — the **[embedded mode](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#embedded-mode)** of the HTTP
client, with redirects and retries off.

Build **one client per deferral**. A client is owned by the deferral that first used it: a call
from another deferred context while it is in use raises `LogicException`, and a transport built
inside a deferral without its `Response` raises `LogicException` too — its own event loop would
block the worker.

Each era costs round trips on a fresh client: a stateless server takes the probe and the call
(two requests); a session server takes the probe, `initialize`, `notifications/initialized` and
the call (four), plus the `DELETE` on `close()`. The era is remembered per worker by the server's
URL (scheme, host, port, path and query), so the next client skips the probe.

## The token hook

A server behind OAuth wants `Authorization: Bearer <token>` on every request. Give the transport a
`Token` closure; it is asked **once per HTTP request** — the probe, `initialize`, every
notification and call, every `Last-Event-ID` resume `GET`, and the `DELETE` — and its answer is
never cached, never put in a URL, never sent after a redirect (none is followed). Return `null` to
send none.

```php
$Transport = new MCP_Client_CLI(
   'https://engine.example.com/mcp',
   Token: static fn (): null|string => $Tokens->fetch('engine')
);
```

Bootgly 1.4 ships no OAuth flow: the closure is where your application's OAuth plugs in (its
token store, its refresh). When the server refuses the token (`401` or `403`), the call raises a
`Failure` of kind `Authentication` carrying the `WWW-Authenticate` challenge — refresh and call
again:

```php
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\API\RPC\MCP_Client\Failure\Kinds;

try {
   $result = $Client->call('render', ['scene' => 42]);
}
catch (Failure $Failure) {
   if ($Failure->kind !== Kinds::Authentication) {
      throw $Failure;
   }
   $Tokens->refresh('engine', challenge: $Failure->challenge);
   $result = $Client->call('render', ['scene' => 42]);
}
```

If your token provider discovers the authorization server through RFC 9728 (the challenge's
`resource_metadata`, then `/.well-known/oauth-protected-resource` plus the MCP URL's path, then
the root document), it **must** check the `resource` of the document that answers: equal to the
MCP URL — for the root document, the origin (`https://host[:port]`) is accepted too — compared
exactly apart from a trailing slash (no case folding, no default-port normalization), and refuse
the document otherwise. A document that answers and is refused **fails the discovery**: the
provider does not fall through to the next URL, since a document that names another resource must
not be used (RFC 9728 §3.3). Only a URL that yields no JSON object — a failed fetch, a status
other than `200`, a body that is not an object — moves on to the next one. This client ships no
OAuth flow, so the check is your provider's.

The token, `Mcp-Session-Id`, and the URL's userinfo never reach a dump or trace: `var_dump()`,
`print_r()` and Bootgly's `Dumper` show the transport's `Token` and session as redacted (along with
a `passphrase` in `secure` and `Mcp-Session-Id` in `HTTP::SECRET_HEADERS`), `$Transport->URL` drops
the userinfo — which is never sent either — and a `Failure` carries no request bytes.

## TLS and the destination

An `https` URL is dialed with TLS and the secure defaults: the certificate is verified against the
URL's host. Pass `secure` to add stream context options — a private CA, a client certificate:

```php
$Transport = new MCP_Client_CLI(
   'https://engine.internal.example.com/mcp',
   secure: ['cafile' => '/etc/ssl/certs/internal-ca.pem']
);
```

The options are those of the HTTP client's **[SSL/TLS](/manual/WPI/TCP/TCP_Client_CLI/overview/#ssltls)**.

The transport **vets no destination**: it dials whatever its URL names. When the URL comes from
users, pass `resolveLiterals: true` together with a `Resolution` closure — the HTTP client's dial
seam, with the 5-argument signature described in
**[Dialing a name](/manual/WPI/TCP/TCP_Client_CLI/overview/#dialing-a-name)** — and classify every
resolved address through [`Bootgly\ABI\IO\Resolver::classify()`](/manual/ABI/IO/Resolver/overview/)
(`Scopes::Public`) while checking the target `$port`:

```php
use const PHP_URL_SCHEME;
use function parse_url;
use function strtolower;
use Closure;
use InvalidArgumentException;

use Bootgly\ABI\IO\Resolver;
use Bootgly\ABI\IO\Resolver\Scopes;
use Bootgly\WPI\Nodes\DNS_Client_CLI;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

if (strtolower((string) parse_url($URL, PHP_URL_SCHEME)) !== 'https') {
   throw new InvalidArgumentException('Only https MCP endpoints are permitted.');
}

$DNS = new DNS_Client_CLI();

$Transport = new MCP_Client_CLI(
   $URL,
   Resolution: static function (
      string $host,
      null|Closure $Wait,
      null|int $deadline,
      object $Reactor,
      int $port
   ) use ($DNS): array {
      if ($port !== 443) {
         return [];
      }

      return array_values(array_filter(
         $DNS->resolve($host, $Wait, $deadline, $Reactor, $port),
         static fn (string $address): bool => Resolver::classify($address) === Scopes::Public
      ));
   },
   resolveLiterals: true
);
```

Without `Resolution`, the HTTP client's own resolver dials every address the name answers. Passing
`resolveLiterals: true` ensures IP-literal endpoints (`http://169.254.169.254/mcp`,
`http://[::ffff:127.0.0.1]/mcp`, etc.) also pass through `Resolution` alongside host names and
ports (on both standalone and deferred `Response:` transports). Without `resolveLiterals: true`
(the default `false`), IP-literal URLs bypass `Resolution`.

## Streaming and resuming event streams :version="v1.6.0";

When a server answers a `POST` with `Content-Type: text/event-stream`, the transport feeds chunks
incrementally into `Bootgly\WPI\Modules\HTTP\Client\SSE` as they arrive instead of buffering the
entire stream:

- **Immediate return on open streams.** Progress notifications and server requests arriving before
  the answer are skipped. Once the JSON-RPC response matching the request's `id` arrives, a stream
  that ends in the bytes already read or within a short keep-alive grace (50 ms) finishes cleanly
  and **keeps its pooled TCP connection alive** for the next call; a stream the server holds open
  past that grace is cancelled so the call returns right away instead of waiting for `timeout`.
- **Resuming broken legacy streams (`Last-Event-ID`).** If a legacy-era event stream breaks or
  closes before the matching response after committing at least one event `id:`, the transport
  resumes it via `GET` carrying `Last-Event-ID`, `Accept: text/event-stream`,
  `MCP-Protocol-Version`, `Mcp-Session-Id` and a fresh `Token` — up to `MCP_Client_CLI::RESUMES`
  (`5`) attempts. Server `retry:` delays are honored strictly within the remaining call deadline
  (parked non-blockingly via `Response::sleep()` inside `defer()`); a `retry:` longer than the
  remaining deadline fails `Timeout` at once.
- **Never re-POSTed.** A `POST` call (`tools/call`, etc.) is never sent again when a reused
  connection drops after reading it or when a resume `GET` fails (even with `404`/`405`). Stateless
  event streams never `GET`-resume.

## Timeouts and the answer bound

- **`connectTimeout`** (30 seconds) bounds the name's lookup, the connection and the TLS handshake.
- **`timeout`** (30 seconds) bounds the answer once connected (and any `Last-Event-ID` `retry:`
  pauses and resume legs). A call past it fails `Timeout` — the tool **may have run**. In the
  session era the client then tells the server, best effort and within `MCP_Client::CANCEL`
  seconds, with `notifications/cancelled` (that budget is split in half between the dial and the
  answer); in the stateless era the closed answer already is the cancellation.
- **`bytes`** (4 MiB) is the largest answer, head included (enforced on both buffered JSON answers
  and streamed event streams): past it the call fails (`Transport`). The
  **[MCP client](/manual/API/RPC/MCP_Client/overview/#limits)** gives the decoded-memory arithmetic.

## What the transport refuses

The rules below are the HTTP side of the protocol: they hold whatever the era.

- **No redirect, no retry.** A `3xx` fails the call (`Protocol`). A `5xx`, a `408` or a `429`
  fails it (`Transport`, whatever its body says; a JSON-RPC error in that body is kept as the
  failure's previous exception, a `Rejection`): trying again may help, after a pause of your own.
  Any valid `Retry-After` header (RFC 9110 delay-seconds or HTTP-date, parsed raw via
  `Bootgly\WPI\Modules\HTTP\Client\RetryAfter` without clamping) is surfaced on
  `$Failure->retryAfter` (`null` when absent or malformed). A `401`/`403` fails it
  (`Authentication`).
- **Only the MCP answer.** A `200` whose media type is neither `application/json` nor
  `text/event-stream`, or an event stream without the response to the request, fails the call
  (`Protocol`).
- **Sent again only when the server did not run it.** A lost legacy session (`404`, after a new
  `initialize`), a header mismatch (`-32020`, after the tools are listed again) and a stateless
  revision the server no longer speaks (`-32022`, or a `400` without a modern error, after a new
  probe) — each once. A server that answers `400` to a call it ran would see it twice: such a
  server breaks the protocol.
- **The probe's answer.** `server/discover` settles the stateless era when it is answered `200`
  with a discovery, or `400` with a modern refusal (`-32020`, `-32021`, or `-32022` with the
  revisions the server speaks). A redirect, a `5xx`, a `408` or `429`, a `406`, `413` or `415`, a
  `401`/`403` or no answer at all (a failed connection, a timeout) fails the call and remembers
  nothing — the next client asks again. Any other answer means the legacy era.

## Limits

- **Bounded streaming.** Event-stream answers are decoded incrementally as chunks arrive (so a
  stream kept open after the answer returns right away), while progress notifications and server
  requests on it are skipped and total bytes read for an answer remain bounded by `bytes`.
- **No standalone listening.** No standalone `GET` listening stream: notifications outside an
  answer are never received (`GET` is issued only to resume a broken legacy-era response stream
  carrying `Last-Event-ID`).
- **No server requests.** Sampling, elicitation or roots requests on a stream are skipped.

## Reference

```php
public function __construct (
   string $URL,
   null|Closure $Token = null,
   int|float $timeout = 30,
   int|float $connectTimeout = 30,
   int $bytes = 4_194_304,
   null|array $secure = null,
   null|Closure $Resolution = null,
   null|Response $Response = null,
   bool $resolveLiterals = false
)
```

Creates the transport for one endpoint. `$URL` must be an absolute `http(s)` URL; `$Token`
(`fn (): null|string`) is asked once per request; `$timeout` is the seconds the answer may take
once connected and `$connectTimeout` the lookup, connection and TLS handshake; `$bytes` the largest
answer, head included — past it the call fails (`Transport`); `$secure` the TLS stream context
options (null: the secure defaults on `https`); `$Resolution` the dial's name resolution, with the
5-argument signature of `HTTP_Client_CLI->Resolution`; `$Response` the deferral's `Response`,
inside `defer()`; `$resolveLiterals` opts IP-literal endpoint hosts into `$Resolution` too
(`HTTP_Client_CLI::$resolveLiterals`, default `false`). Throws `InvalidArgumentException` for a URL
that is not an absolute `http(s)` URL, a non-positive timeout or a non-positive `$bytes`, and
`LogicException` when built inside a deferral without its `Response`.

```php
public function send (Exchange $Exchange): Reply
```

`POST`s one message and streams its answer incrementally (`application/json` or
`text/event-stream`), resuming a broken legacy-era event stream via `GET` with `Last-Event-ID` up
to `MCP_Client_CLI::RESUMES` attempts without ever re-POSTing — called by the client, not by your
code. Throws `Failure` of kind `Transport` (no answer, or `5xx`/`408`/`429` on a resume `GET` with
raw `retryAfter`; on `POST`, non-`200` statuses are returned on `Reply`), `Timeout` (past the
deadline) or `Protocol` (a `200` without the answer, an unexpected media type), and
`LogicException` from another deferred context than the owner's.

```php
public function end (string $session, string $revision): void
```

Sends the `DELETE` of a legacy session the client refused before using it, naming `$revision`
(empty: none) — best effort: a `405` or a failure is ignored.

```php
public function close (): void
```

Ends the legacy session with its `DELETE` (best effort) and closes the connections.

```php
public private(set) string $URL;
```

The endpoint without its userinfo (which is never sent).

```php
public private(set) int|float $timeout;
```

The seconds the answer may take once connected.

```php
public private(set) int|float $connectTimeout;
```

The seconds the lookup, the connection and the TLS handshake may take.

```php
public private(set) int $bytes;
```

The largest answer, in bytes, head included.

```php
public private(set) bool $resolveLiterals;
```

Whether IP-literal endpoint hosts pass through `$Resolution` alongside host names (`false` by
default).

```php
MCP_Client_CLI::RESUMES
```

The most `GET` resume attempts with `Last-Event-ID` for one broken legacy-era event stream (`5`).
