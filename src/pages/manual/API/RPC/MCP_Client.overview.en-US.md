# MCP client

`Bootgly\API\RPC\MCP_Client` lists and calls the tools of **another** MCP server — a rendering
engine, a search service, a local tool an AI vendor ships as a command. It speaks both protocol
eras on its own: the stateless revision `2026-07-28` when the server offers it, and the session
revisions (`initialize` first) otherwise. The wire is a transport you hand it:

- **Streamable HTTP** — `Bootgly\WPI\Nodes\MCP_Client_CLI`, for a server behind a URL;
- **stdio** — `Bootgly\CLI\MCP\Client`, for a server you launch as a child process.

The client is minimal on purpose: tools only (list and call), answers read whole, a token hook
instead of an OAuth flow. **[What it leaves out](#limits)** is listed at the end.

## Call a tool over HTTP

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

`call()` returns the tool's result decoded: `content`, `structuredContent`, `isError`… —
**[reading results](#reading-results)** shows what to take from it. `walk()` returns every tool
the server lists (each one an array with `name`, `inputSchema`, …); `list()` returns one page when
you want to page yourself.

The first request decides the era. The client sends `server/discover`: a server that answers it
is called without a session, every request carrying its revision, capabilities and client
information in `_meta`; any other answer falls back to `initialize` and a session (the
`Mcp-Session-Id` header), which `close()` ends with a `DELETE` — so does an `initialize` answer
the client refuses (a revision it does not speak, no tools), for the session that answer opened.
Either way the code above does not change — `$Client->revision` and `$Client->stateless` tell you which one was agreed.

The verdict is remembered per worker by the server's URL, so a client built for each job does not
probe every time. A failed probe (a `5xx`, a timeout) remembers nothing: the next client asks
again. A server remembered as legacy that now refuses `initialize` (it moved to the stateless
era) is probed again, once.

On HTTP the transport owns its HTTP client: HTTP/1.1, **no redirect followed, no request
retried**. A `3xx` fails the call (`Protocol`), a `5xx` fails it (`Transport`, whatever its body
says). A call is sent again only on the answers that say the server did not run it: a lost legacy
session (`404`, after a new `initialize`), a header mismatch (`-32020`, after the tools are listed
again) and a stateless revision the server no longer speaks (`-32022`, or a `400` without a
modern error, after a new probe) — each once. A server that answers `400` to a call it ran
would see it twice: such a server breaks the protocol.

One client per transport: a second `MCP_Client` on a transport already in use throws
`LogicException` — keep the client (and its transport) for as long as you need the server.
Neither is ever copied: `clone` of a client or a transport throws `LogicException` too.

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

Build **one client per deferral**. A client is owned by the deferral that first used it: a call
from another deferred context while it is in use raises `LogicException`, and a transport built
inside a deferral without its `Response` raises `LogicException` too — its own event loop would
block the worker.

Each era costs round trips on a fresh client: a stateless server takes the probe and the call
(two requests); a session server takes the probe, `initialize`, `notifications/initialized` and
the call (four), plus the `DELETE` on `close()`. With the era remembered per worker, the next
client skips the probe.

## Call a tool over stdio

Many MCP servers ship as a command. `CLI\MCP\Client` starts it on the first message and speaks
one JSON-RPC message per line on its stdin and stdout:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\CLI\MCP\Client;

$Client = new MCP_Client(
   new Client(
      ['npx', '-y', 'some-mcp-server'],
      environment: ['ENGINE_API_KEY' => $key]
   ),
   name: 'App',
   version: '1.0.0'
);

$result = $Client->call('search', ['query' => 'bootgly']);
$Client->close();
```

- **The command** is an argv list, run without a shell, in `directory` (the parent's when null).
- **The environment** is an allowlist of the parent's (`Client::ENVIRONMENT`: `PATH`, `HOME`,
  `USER`, `LOGNAME`, `SHELL`, `TERM`, `LANG`, `TMPDIR`) plus the `environment` you give —
  credentials go there. `inherit: true` passes the whole parent environment instead.
- **stderr** goes to the `Sink` closure (`fn (string $chunk): void`) or is read and dropped, so
  a chatty server never fills its pipe and stalls.
- **The wait** on the pipes is `stream_select`, so they must be numbered below `FD_SETSIZE` (1024
  by default): a process already holding that many descriptors gets a `Transport` failure naming
  it at once. A signal that cuts the wait short is waited through.
- **An exit** fails the message in flight; the next message starts a new process. A server
  that exited while idle is started again for the next message (in the legacy era after a new
  `initialize`).
- **The descriptors** the parent holds (its sockets, its files) never reach the child: each one
  it would inherit is set to `/dev/null` there. They are read from `/proc/self/fd` on Linux and
  from `/dev/fd` elsewhere; where neither lists them, the child inherits them. Starting the child
  takes one more descriptor for each one mapped, so the soft open-files limit is raised by exactly
  that for the moment (within the hard limit) and restored right after (the child keeps the raised
  limit). When the parent has no room for the mapping plus the three pipes even so (the soft limit
  already equals the hard one, ext-posix is missing, or too few descriptors are free for the pipes),
  the start fails (`Transport`, naming the limit to raise).
- **`close()`** (and destruction) closes stdin, waits `Client::GRACE` seconds, then sends
  `SIGTERM`, then `SIGKILL`.

It blocks the caller: use it in commands and jobs, never in a request handler.

## The token hook

A server behind OAuth wants `Authorization: Bearer <token>` on every request. Give the HTTP
transport a `Token` closure; it is asked **once per HTTP request** — the probe, `initialize`,
every notification and call, the `DELETE` — and its answer is never cached, never put in a URL,
never sent after a redirect (none is followed). Return `null` to send none.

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

The token and the URL's userinfo never reach a dump: `var_dump()`, `print_r()` and Bootgly's
`Dumper` show the transport's `Token` as redacted,
`$Transport->URL` drops the userinfo, and a `Failure` carries no request bytes.

## Reading results

A tool's result arrives as the server sent it, decoded into arrays:

```php
$result = $Client->call('render', ['scene' => 42]);

if (($result['isError'] ?? false) === true) {
   // the tool ran and failed: its content explains why
}

$data = $result['structuredContent'] ?? null;     // the tool's typed output, when it has one
foreach ($result['content'] ?? [] as $block) {
   match ($block['type']) {
      'text' => print($block['text']),
      'resource_link' => print($block['uri']),
      default => null
   };
}
```

- **`isError: true`** is a tool failure, reported as a result — never an exception.
- **`structuredContent`** is returned as decoded, not validated against the tool's
  `outputSchema`: check what you rely on.
- **`{}` and `[]`** decode alike (an empty array). On the way out the client keeps objects:
  empty `arguments`, capabilities and `_meta` go as `{}`; for a nested empty object pass
  `new stdClass`.

When a stateless server answers `input_required`, the client resends the call with the server's
`requestState`, unchanged, up to `MCP_Client::RESENDS` times; the server's `inputRequests` are not
served.

## Errors

Two exceptions, one rule: **a server's JSON-RPC error is a `Rejection`, anything else is a
`Failure`.**

- **`MCP_Client\Rejection`** — the server answered an error: `getCode()`, `getMessage()` and
  `$data`.
- **`MCP_Client\Failure`** — no MCP answer: branch on `$kind` (`MCP_Client\Failure\Kinds`):
  - `Transport` — no answer: the connection failed or dropped, a `5xx`, the stdio server exited.
    Trying again may help.
  - `Timeout` — the deadline passed. The tool **may have run**: retrying blindly may run it twice.
  - `Protocol` — an answer that is not the MCP answer: a redirect, an unexpected status or media
    type, a malformed message, too many `input_required` rounds, a walk past its bounds.
  - `Authentication` — `401`/`403`: `$status` and `$challenge` are set.
  - `Version` — client and server share no protocol revision.

A `Rejection` is deliberately **not** a `JSON\Fault`. Inside a tool of your own Bootgly MCP server,
an uncaught `Rejection` becomes your server's Internal error (`-32603`): a remote server's code and
data never leak out as your answer. Forward one on purpose:

```php
use Bootgly\API\RPC\JSON;

catch (Rejection $Rejection) {
   throw new JSON\Fault(JSON::INTERNAL_ERROR, 'The engine refused the job.');
}
```

## Limits

What the client does not do, so you can plan around it:

- **Answers are buffered.** An event-stream answer is read whole and scanned for the response;
  progress notifications and server requests on it are skipped, and a stream the server keeps
  open after the answer fails at the timeout.
- **Answers are bounded.** An HTTP answer past `bytes` (4 MiB) fails (`Transport`), like a stdio
  line past `line`; a message with more than `Transport::CONTAINERS` (131,072) arrays and objects
  fails (`Protocol`) before it is decoded. Decoded, an object costs some 420 bytes and a short
  string about twelve times its size, so the worst answer under both bounds takes about 25 times
  its size in memory — some 95 MiB at the default 4 MiB: leave that much room in `memory_limit`,
  or lower `bytes`.
- **A timeout is not a "no".** After a `Timeout` the tool may have run; a call with side effects
  needs an idempotency key of yours before you retry it.
- **No listening.** No `GET` listening stream, no `subscriptions/listen`: notifications outside
  an answer are never received.
- **No sampling, elicitation or roots.** The client declares no capabilities; a server request
  for them is answered Method not found (stdio) or skipped (HTTP).
- **No OAuth flow.** The token hook is the integration point.
- **No destination vetting.** The HTTP transport dials whatever its URL names. When the URL comes
  from users, vet the addresses in a `Resolution` closure (the HTTP client's dial seam) — refuse
  private, loopback and link-local ones.
- **POSIX only** for stdio: the constructor throws on Windows.
- **Grandchildren.** `close()` stops the direct child; a wrapper that starts another process
  (`npx`, `uvx`, a shell script) may leave it running.

## Reference

### MCP_Client

```php
new MCP_Client (Transport $Transport, string $name, string $version, null|Closure $Reporter = null)
```

The client over a transport. `name` and `version` are sent as `clientInfo`. `Reporter`
(`fn (Failure $Failure): void`) is told of what the client leaves out — a tool whose
`x-mcp-header` annotation is invalid, a server request skipped. Throws `LogicException` when
the transport already serves another client.

```php
$Client->list (null|string $cursor = null): array
```

One page of `tools/list`: the result as sent (`tools`, and `nextCursor` when more pages follow).
Pass the previous `nextCursor` for the next page; an empty string is a cursor, not the end.

```php
$Client->walk (): array
```

Every tool, `list()` page after page until one has no `nextCursor`. Fails with `Protocol` past
`MCP_Client::TOOLS` tools or `MCP_Client::BYTES` bytes of answers.

```php
$Client->call (string $name, array $arguments = []): array
```

Calls a tool and returns its result decoded. `arguments` must be an object (an associative
array, or empty); a list raises `InvalidArgumentException`.

```php
$Client->close (): void
```

Ends the conversation: the legacy session's `DELETE` (HTTP) or the server process (stdio). The
client keeps its era; a later call opens a new session.

```php
$Client->revision   // null|string
```

The protocol revision agreed with the server; null before the first request.

```php
$Client->stateless   // bool
```

Whether the server is spoken to in the stateless era.

```php
MCP_Client::PROBE · CANCEL · RESENDS · TOOLS · BYTES
```

Seconds the stdio probe waits (`5`), seconds a cancellation may take (`1`), the most
`input_required` resends (`3`), the most tools (`10_000`) and answer bytes (64 MiB) a walk reads.

### MCP_Client\Rejection

```php
$Rejection->getCode () · getMessage () · $Rejection->data
```

The server's JSON-RPC error: its code, message and decoded `data` (null when none).

### MCP_Client\Failure

```php
$Failure->kind   // MCP_Client\Failure\Kinds
```

`Transport`, `Timeout`, `Protocol`, `Authentication` or `Version`.

```php
$Failure->status   // int
```

The HTTP status, `0` when none arrived or on stdio.

```php
$Failure->challenge   // null|string
```

The `WWW-Authenticate` challenge of an `Authentication` failure.

### MCP_Client\Transport

```php
abstract class Transport
```

The wire the client speaks over: `send (Exchange $Exchange): Reply` and `close (): void`, plus
`$peer` (the key of the era cache; empty: never cached), `$HTTP` and `$generation`. The shipped
transports are the supported ones; later members arrive with default bodies, never as new
abstract methods within 1.x.

```php
$Transport->prepare (): void
```

Called before the client composes each message: a transport whose peer ended while idle releases
it here and changes its `generation` (the stdio transport does). Nothing by default.

```php
$Transport->end (string $session, string $revision): void
```

Called when the client refuses an `initialize` answer that opened a legacy session — a revision it
does not speak, or no tools: the HTTP transport sends that session's `DELETE` naming `$revision`,
best effort. An id that is not a valid `Mcp-Session-Id` is never passed. Nothing by default.

```php
Transport::decode (string $JSON): mixed
```

Decodes one message of the peer (objects as arrays) — the one way the client and the shipped
transports read what a server wrote. Throws `JsonException` for invalid JSON and `Failure`
(`Protocol`) past `Transport::CONTAINERS` arrays and objects, counted outside the strings.

### WPI transport: MCP_Client_CLI

```php
new MCP_Client_CLI (
   string $URL,
   null|Closure $Token = null,
   int|float $timeout = 30,
   int|float $connectTimeout = 30,
   int $bytes = 4_194_304,
   null|array $secure = null,
   null|Closure $Resolution = null,
   null|Response $Response = null
)
```

The Streamable HTTP transport. `URL` must be an absolute `http(s)` URL. `Token`:
`fn (): null|string`, asked once per request. `timeout`: seconds the answer may take once
connected; `connectTimeout`: the lookup, connection and TLS handshake. `bytes`: the largest
answer, head included — past it the call fails (`Transport`). `secure`: TLS stream
context options (null: the secure defaults on `https`). `Resolution`: the dial's name resolution,
with the signature of `HTTP_Client_CLI->Resolution`. `Response`: the deferral's `Response`,
inside `defer()`. Throws `InvalidArgumentException` for another URL, a non-positive timeout or
a non-positive `bytes`.

```php
$Transport->URL   // string
```

The endpoint without its userinfo (which is never sent).

```php
$Transport->timeout · $Transport->connectTimeout · $Transport->bytes
```

The timeouts and the answer bound given.

### CLI transport: CLI\MCP\Client

```php
new Client (
   array $command,
   null|string $directory = null,
   array $environment = [],
   bool $inherit = false,
   int|float $timeout = 30,
   int $line = 4_194_304,
   null|Closure $Sink = null,
   null|Closure $Reporter = null
)
```

The stdio transport. `command`: the argv list (strings, no shell). `environment`: variables over
the allowlist; `inherit`: the parent's whole environment instead. `timeout`: seconds one request
waits. `line`: the longest line read, in bytes. `Sink`: `fn (string $chunk): void`, the child's
stderr. `Reporter`: `fn (Failure $Failure): void`, what the transport skips. Throws
`InvalidArgumentException` for an empty command or a non-positive bound, `RuntimeException` on
Windows.

```php
$Transport->pid   // int
```

The running server's process id; `0` when none runs.

```php
Client::ENVIRONMENT · Client::GRACE
```

The parent variables passed by default, and the seconds `close()` waits before each signal.
