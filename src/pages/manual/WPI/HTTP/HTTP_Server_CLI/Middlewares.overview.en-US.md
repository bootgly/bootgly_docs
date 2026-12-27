# HTTP Server CLI — Middlewares

Middlewares in the HTTP Server CLI follow an **onion pipeline** pattern. Each middleware wraps the next, allowing logic to run before (pre-processing) and after (post-processing) the request handler.

## Registration Scopes

Middlewares can be registered at three levels:

### Global (SAPI)

Applied to **every** request processed by the server:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\API\Workables\Server as SAPI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Compression;

SAPI::$Middlewares->prepend(new CORS);       // Add to the beginning
SAPI::$Middlewares->append(new Compression); // Add to the end
SAPI::$Middlewares->pipe(new CORS, new Compression); // Add multiple at once
```

### Route Group

Applied to all routes defined after `intercept()`, scoped to the current Router context:

```php
$Router->intercept(
   new CORS,
   new RateLimit(limit: 100, window: 60, scope: 'public-api')
);

yield $Router->route('/api/:*', function ($Request, $Response) use ($Router) {
   // All routes inside this group inherit CORS + RateLimit
   yield $Router->route('/users', function ($Request, $Response) {
      return $Response->JSON->send(['users' => []]);
   }, GET);
}, GET);
```

### Route Level

Applied to a single specific route:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;

yield $Router->route('/login', function ($Request, $Response) {
   // ...
}, POST, middlewares: [new RateLimit(limit: 5, window: 60, scope: 'auth-login')]);
```

When both group and route-level middlewares are present, they are **merged** — group middlewares execute first, then route-level ones, forming a single onion pipeline around the handler.

## Registration Methods

| Method | Description |
|---|---|
| `prepend(Middleware $Middleware)` | Add a middleware to the **beginning** of the pipeline |
| `append(Middleware $Middleware)` | Add a middleware to the **end** of the pipeline |
| `pipe(Middleware ...$middlewares)` | Add one or more middlewares to the end at once |

## Error Boundaries and Deferred Work

A middleware that wraps `$next()` in a `try`/`catch` is an error boundary for **synchronous** handlers only. A deferred response (`$Response->defer()`) runs its work after the pipeline has already returned — the handler returns at once and the work runs later, on a pooled Fiber — so a `Throwable` thrown inside that work never reaches the `catch` around `$next()`: the server answers it itself (`500 Internal Server Error`; `503 Service Unavailable` for a `Response\Timeout` or a `Decoders\Bodies\Refusal`).

To answer those failures too, implement `Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Recovering` — a `Middleware` with one more method, `recover()`, which the server calls when deferred work throws:

```php
namespace Demo\Blog\Middlewares;

use Closure;
use Throwable;

use Bootgly\ABI\Debugging\Data\Throwables;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Timeout;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Recovering;

class Errors implements Recovering
{
   public function process (object $Request, object $Response, Closure $next): object
   {
      try {
         return $next($Request, $Response);
      }
      catch (Throwable $Throwable) {
         Throwables::notify($Throwable, ['interface' => 'WPI']);
         $Response->Header->set('Content-Type', 'application/json');
         return $Response(code: 500, body: '{"error":"internal"}');
      }
   }

   public function recover (Request $Request, Response $Response, Throwable $Throwable): null|Response
   {
      $Response->Header->set('Content-Type', 'application/json');

      if ($Throwable instanceof Timeout) {
         return $Response(code: 503, body: '{"error":"timeout"}');
      }

      Throwables::notify($Throwable, ['interface' => 'WPI']);
      return $Response(code: 500, body: '{"error":"internal"}');
   }
}
```

Register it exactly like any other middleware — global, group or route level. When deferred work throws, the route's middlewares are asked in order, **innermost first** (the route-level ones before the group's `intercept()` entries), and then the global `SAPI::$Middlewares` pipeline, last entry first. The first `Response` returned is sent as-is; return `null` to decline. A deferred `Response` bound to no request — the detached stand-in a resource kept past its own deferred job answers with (see [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/)) — is no answer: returning it declines too, and so does a fresh `Response` the boundary flagged deferred itself (`$Response->deferred = true`; `defer()` on a Response bound to no request throws a `LogicException`). A `recover()` that throws hands its **new** `Throwable` to the boundaries further out, exactly as a rethrow inside `process()` reaches the enclosing middleware. When nobody answers, the server's own error response is sent. A `Response\Timeout` is offered as well: it is a server budget, not an application error — it is logged as a warning before any boundary is consulted, whichever answer wins — decline it to keep the `503`, or answer with an explicit unavailability of your own.

Reporting follows the answer. The framework's single `Throwables::notify()` intake runs when the built-in error response answers an application error — so a boundary that answers a generic `Throwable` owns the report too, and must call `Throwables::notify()` itself if it wants the `exceptions` channel, the `exceptions_total` counter and your reporters to see the failure. This is the same rule a synchronous `catch` around `$next()` has always followed (a `Response\Timeout` is never reported either way: it is a server budget, logged as a warning). The built-in `Web\API\Problems` already does this in Production/Staging.

`recover()` runs inside the deferred Fiber with the request snapshot bound: `$Request` is the request the work was answering (the same object as `$Response->Request`), the matched Route and its `Params` are still in place, and a Session written before the throw is persisted whichever answer wins. `$Response` is the deferred clone as the work left it — as a synchronous boundary's `$Response` carries what the handler wrote — so answering in place keeps what is already there: headers the work set, a session cookie set on first touch, a queued file. A boundary that wants a representation of its own — an error body that is not concatenated with a queued file — returns a fresh `Response` instead of answering in place. Answer synchronously: `wait()` is not refused, but the walk is not unbounded — when the generation has a budget (`defer(timeout:)` or `deferredTimeout`), a parked boundary is interrupted with a fresh `Response\Timeout` at its wait point after one budget re-armed for the walk; that Timeout replaces the Throwable that was offered, travels outward like any throwing `recover()`, and ends on the built-in `503` when nobody else answers. Without a budget, only transport teardown bounds it. The boundary is consulted only through `recover()`, never by running the pipeline again: `process()` is not re-executed, so admission middlewares in the same chain do not run twice.

The boundaries are the chain the route was dispatched with, captured while the pipeline is running. A deferral started after the pipeline returned — from a `Request\Events::Handled` listener, or from a global middleware after its `$next()` — carries no route chain: only the global `SAPI::$Middlewares` pipeline is offered its failures. Work that already handed the generation off is not offered to a boundary at all: a successful `$Response->SSE->open()` and a nested `defer()` both settle the generation, so a `Throwable` raised after that handoff reaches no `recover()`, no built-in error response and no `Throwables::notify()` — the SSE client keeps the stream it was given, with no error event and no terminating chunk, and a nested child's own answer is what the client sees. Report inside the work, before the handoff, when such a failure must be visible. (A handoff made from inside `recover()` is a different case: the boundary chose it.) A nested `defer()` made from inside `recover()` inherits the chain, so a child that throws is offered to the same boundaries again — a boundary that reports through a child must not let that child throw.

Headers set by a middleware **after** `$next()` do not reach a deferred response on their own: by then the pipeline has returned, and the response is built later, inside the work. Set them inside the work — or implement [`Sealing`](#sealing-deferred-responses) on the same middleware so that decoration runs again at settlement.

## Sealing Deferred Responses

The route onion is synchronous. The code a middleware runs **after** `$next()` — a policy header, a validator, a body encoding — mutates the live `Response` as the onion unwinds, while a deferred generation answers through a private clone taken inside `defer()`, before that unwind happened. Those mutations never reach the deferred wire, so a post-`$next()` decorator is silently lost on a deferred route. (A **pre**-`$next()` mutation survives: the clone inherits it.)

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Sealing` is the missing half. A middleware that also implements it is offered the deferred `Response` at settlement, immediately before serialization, with the **real** outcome in place — final status, final headers, final body:

```php
namespace Demo\Blog\Middlewares;

use Closure;

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middleware;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Sealing;

class Policy implements Middleware, Sealing
{
   /**
    * @param Request $Request
    * @param Response $Response
    */
   public function process (object $Request, object $Response, Closure $next): object
   {
      $Result = $next($Request, $Response);

      // @ One pass serves both cycles: here on the unwind, in seal() at settlement
      $this->seal($Request, $Result);

      return $Result;
   }

   public function seal (Request $Request, Response $Response): void
   {
      // ? Idempotent: set() replaces, so sealing the same answer twice is harmless
      $Response->Header->set('X-Policy', 'strict');

      if ($Response->code >= 500) {
         $Response->Header->set('Cache-Control', 'no-store');
      }
   }
}
```

`Sealing` is a **capability, not a second door**: it deliberately does not extend `Middleware`, so the pipeline's one way in stays `implements Middleware` and a sealing middleware declares both. Parity between the two cycles stays the author's job — share the logic through a private method both call, or call `seal()` right after `$next()` as above. The shipped `ETag`, `Compression` and `SecureHeaders` implement `Sealing`, so a deferred route is tagged, compressed and secured exactly like a synchronous one.

**When the pass runs.** On the success path: after the work completed, before serialization, and **before** the deferred Session save point — so a Session written by a seal still persists with the generation. On the errored path it runs over the answer an error boundary or the built-in Catcher chose, so a seal always sees the status that goes on the wire, never the placeholder the onion returned with. Both passes walk in the order the synchronous unwind runs post-`$next()` code: the route's middleware snapshot **innermost first**, then the global `SAPI::$Middlewares` stack — the same visibility `Recovering` documents. A deferral started after the pipeline returned carries no route chain, so only the global stack is walked.

**Mutate in place.** `seal()` returns nothing. Set headers, rewrite the body, or answer a conditional (`$Response(code: 304, ...)`) — `__invoke` mutates the same object.

**Throwing.** On the success path, a throw from `seal()` skips the remaining seals and flows into the `Recovering` boundaries, exactly as a throw after `$next()` skips the outer post-code and reaches the enclosing middleware; the error answer chosen there is then offered to the sealing pass **anew** — so seal idempotently, the way `Header->set()` naturally is. On the errored path a throwing seal is contained and reported through `Throwables::notify()`: the answer already chosen is never forfeited for a decorator.

**Seal synchronously.** `wait()` is not refused, but on the success path the generation's budget deadline is still armed — a parked seal is interrupted with `Response\Timeout` exactly like the work itself. On the errored path (a boundary's or the Catcher's answer) the boundary walk's deadline — the same budget, counted from the error and again from each expiry — bounds the seal and the Session save: a parked seal is interrupted there too, and its `Timeout` is contained like any other throw, so the answer still goes out.

## Built-in Middlewares

All built-in middlewares are in the namespace `Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares`.

---

### AccessLog

One log line per request, on its own channel — the access log the server itself never writes.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\AccessLog;

new AccessLog(
   channel: 'HTTP.Server.CLI.access', // Log channel → projects/<Name>/storage/logs/HTTP.Server.CLI.access.log when mounted (default)
   header: 'X-Request-Id',            // Response header the request id is read back from; null = no id (default: 'X-Request-Id')
   query: false,                      // Keep the query string in the logged target (default: false)
   Formatter: null                    // fn (array $entry): string — your own line (default: the line below)
);
```

Register it **once per channel, globally and outermost** — the first middleware of the global pipeline, so every request passes through it:

```php
use Bootgly\API\Workables\Server as SAPI;

SAPI::$Middlewares->pipe(new AccessLog, new TrustedProxy(proxies: [/* ... */]), new RequestId);
```

That is total coverage traded against the [route response cache](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/): a global pipeline with any middleware in it makes every response non-cacheable and skips replay, so `cache:` routes stop storing while this middleware is installed globally. `$Router->intercept(new AccessLog)` registers a **route-scoped** instance instead — it logs only the routes declared after it, and, like any route middleware, it makes those routes ineligible for the cache too.

Every request then writes one line, whatever its outcome — and only one:

```text
GET /api/health → 200 in 0.2ms
POST /api/account/sign-in → 401 in 353ms
GET /api/report → cancelled after 15002.4ms
```

Severity follows the outcome — 5xx `error`, 4xx `warning`, a cancelled request `notice`, everything else `info` — so the severity filter already separates noise from trouble:

```bash :toolbar="true";
bootgly logs -f --channel=HTTP.Server.CLI.access
bootgly logs --channel=HTTP.Server.CLI.access --level=warning --since=1h
```

The context of every record carries the raw fields (`--json` and the viewer's detail show them):

| Field | Meaning |
|---|---|
| `method`, `URI`, `protocol` | the request line — `URI` without its query unless `query: true`; `protocol` is `HTTP/1.1` or `HTTP/2` |
| `code` | the status the wire carried; `null` for a cancelled request |
| `ms` | duration — the handler's for a synchronous response, the whole generation's (parked time included) for a deferred one, and for a protocol switch until the protocol took the connection (its `Connected` handler included) |
| `bytes` | body bytes as the middleware saw them (after inner middlewares such as `Compression`); `null` on a throw or a handoff |
| `peer`, `address` | the socket peer (never forged) and the application-facing client address — behind a proxy, what [TrustedProxy](#trustedproxy) resolved |
| `id` | the request id read back from `header` — the one [RequestId](#requestid) stamped |
| `deferred`, `cancelled` | how the request settled |
| `throwable` | the class of a Throwable that left the onion (synchronous throw → 500) |

**Deferred responses and cancelled requests.** A deferred route answers after the onion unwound, so a plain post-`$next()` line would record the placeholder status and ~0 ms. `AccessLog` lets the request's lifecycle settle the line instead: it fires once the answer is chosen — the work's, a boundary's or the Catcher's (a budget that runs out is the Catcher's 503) — and also when there is **no** answer: the client left with the response parked, or the generation was abandoned. That request gets its line too, as `cancelled`, with the time it stayed parked. No application-level middleware can log that case; it is the reason the middleware ships with the framework.

**Protocol switches.** A route that upgrades its connection (`$Response->upgrade()`, see [Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)) is settled the same way, even when it is synchronous: the line takes the status the switch ends with — `101` once the protocol took the connection, `cancelled` when the protocol failed to take it, `503` when the switch no longer held at emission (a copy of the upgraded response was returned, the worker began draining, or the connection was already closing) — and keeps `deferred: false`.

**Your own line.** The `Formatter` receives the outcome fields plus two neutralized ones — `target` (the request target) and `method` — and returns the message:

```php
new AccessLog(Formatter: static fn (array $entry): string => "{$entry['method']} {$entry['target']} {$entry['code']} {$entry['ms']}ms")
```

The raw target is deliberately absent from what a formatter is handed: the message is rendered by the Output template engine, where every `@` opens a directive, and the target is client-controlled. Every `@` and every byte outside printable ASCII reaches `target` as `%XX` (`%40` is how `@` is written in a URI anyway), capped at 120 characters. The context, which is data, keeps the raw values — except a value that is not valid UTF-8, which would make the JSON encoder refuse the whole record: it is stored encoded too, and `encoded: true` says so. Return the message without a trailing newline: the log formatter terminates every record itself. A formatter that fails costs its line's shape, never the request: the default line is written instead.

**What it does not see.** A route-level `AccessLog` logs only its routes — never the 404 catch-all, an answer a global middleware short-circuited (401/403/429, a CORS preflight) or a deferral begun outside its chain. Neither logs the health probe, the ACME responder or a request the decoder rejected before routing. A response whose encoding failed after an error answer settles as `cancelled`. Two instances write two lines — one per channel.

**It never makes a cache key unshareable.** Nothing is stored on the request itself: the entry of a deferred generation is held against that generation's own lifecycle token. The per-request attribute bag is what the route response cache partitions on, and the key is composed twice — before the pipeline to look an entry up, after it to store one — so anything written there during a request would make the two disagree and every stored entry unreachable.

**Phase:** Both — pre-processing opens the entry; post-processing writes the synchronous line, the lifecycle writes the deferred one and a protocol switch's.

---

### Authentication

Protects routes with ordered Basic, Bearer, JWT, and Session guards. Authentication is configured with an `Authenticating` guard strategy and executed by the `Authentication` middleware.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Bearer = new Authenticating(
   new Bearer(function (string $token): bool {
      return $token === 'demo-bearer-token';
   })
);

yield $Router->route('/private', $Handler, GET, middlewares: [new Authentication($Bearer)]);
```

See the [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) page for Bearer, JWT, Basic, Session, middleware-owned challenges, and demo routes. When a guard must wait for I/O — a token stored in a database —, pass `deferred: true`: the guards and the handler then run inside a deferral of the request (see *Guards that wait for I/O* on that page).

**Phase:** Pre-processing — rejects unauthenticated requests before the handler runs.

---

### Authorization

Protects authenticated routes with ordered Scope, Role and Policy gates. Authorization is configured with an `Authorizing` gate strategy and executed by the `Authorization` middleware.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorizing;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorization;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorization\Scope;

$Authorizing = new Authorizing(new Scope('demo:read'));

yield $Router->route('/private', $Handler, GET, middlewares: [new Authorization($Authorizing)]);
```

See the [Authorization](/manual/WPI/HTTP/HTTP_Server_CLI/Authorization/overview/) page for Scope, Role, Policy gates, denial responses and the API/RBAC boundary.

**Phase:** Pre-processing — rejects unauthorized requests before the handler runs.

---

### CORS

Handles Cross-Origin Resource Sharing validation and preflight (`OPTIONS`) requests.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS;

new CORS(
   origins: ['https://example.com'],      // Allowed origins (default: [] — empty allowlist; pass ['*'] for wildcard)
   methods: ['GET', 'POST'],              // Allowed methods (default: ['GET','POST','PUT','DELETE','PATCH','OPTIONS'])
   headers: ['Content-Type'],             // Allowed headers (default: ['Content-Type','Authorization'])
   maxAge: 86400,                         // Preflight cache in seconds (default: 86400)
   credentials: false,                    // Allow credentials (default: false)
   expose: ['X-Request-Id'],              // Response headers readable by scripts (default: [])
   Fallback: null                         // Optional Closure(Request, Response): object on 403 refusal (default: null)
);
```

> **Secure by default.** `origins` defaults to an **empty allowlist** — every cross-origin
> request is rejected (`403`) until you list the origins you trust. Pass `origins: ['*']` to opt
> into a wildcard (origin-independent) policy. When a request's `Origin` is reflected (allowlist
> match), `Vary: Origin` is emitted so a shared cache (CDN / reverse proxy) never serves one
> origin's response to another. An allowlist with no request `Origin` emits no
> `Access-Control-Allow-Origin` — it never falls back to `*`.

`expose` lists the response headers a browser script may read besides the CORS-safelisted ones. It is sent as `Access-Control-Expose-Headers: A, B` on actual (non-preflight) responses to an allowed origin — never on a preflight, never on a rejected origin, and not on a no-`Origin` request under an allowlist. Each name must be an RFC 9110 token; anything else (a space, a comma-joined list, a control character, a non-string) throws `InvalidArgumentException`. Empty (the default) omits the header. An MCP endpoint, for example, exposes its session and challenge headers:

```php
new CORS(
   origins: ['https://app.example.com'],
   headers: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
   expose: ['Mcp-Session-Id', 'WWW-Authenticate']
);
```

Register `CORS` before `Authentication`/`Authorization` so their `401`/`403` challenges keep these headers — see [Protecting an MCP endpoint](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/).

**Problem refusals and `Fallback`.** When an unlisted `Origin` is rejected (`403 Forbidden`), `CORS` inspects the request's `Accept` header (RFC 9110 §12.5.1) and emits `Vary: Origin, Accept` (with zero `Access-Control-Allow-*` or `Access-Control-Expose-Headers` headers). Clients that prefer a specific JSON media range (`application/problem+json`, `application/json`, or any `+json` structured suffix) receive `Content-Type: application/problem+json` and an RFC 9457 body:

```json
{"type":"about:blank","title":"Forbidden","status":403,"detail":"Origin not allowed"}
```

Wildcard-only headers (`*/*`, `application/*`), browser defaults, `q=0` rejections, and requests without `Accept` keep the default text body (`text/html; charset=UTF-8`) `Origin not allowed`. Pass a `Fallback` closure to override the refusal — it runs after `Vary: Origin` is set and the status is primed to `403`, normalizes any returned or deferred response to `403` while preserving `Vary: Origin`, and lets thrown exceptions (such as `Web\API\Problem` when wrapped by `Web\API\Problems`) propagate cleanly to an outer error boundary:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS;

new CORS(
   origins: ['https://app.example.com'],
   Fallback: static fn (Request $Request, Response $Response): Response
      => $Response->JSON->send(['error' => 'origin_not_allowed'])
);
```

**Phase:** Pre-processing — validates the origin and handles preflight before the handler runs.

---

### Compression

Compresses response bodies using `gzip` or `deflate` based on the client's `Accept-Encoding` header.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Compression;

new Compression(
   level: 6,        // Compression level 1-9 (default: 6)
   minSize: 1024    // Minimum body size in bytes to compress (default: 1024)
);
```

**Phase:** Post-processing — compresses the response body after the handler produces it.

> **Only 2xx/3xx.** Only success and redirect bodies are compressed — `4xx`/`5xx` error and auth-challenge responses are left untouched.

---

### Decompression

Decompresses incoming request bodies declared with `Content-Encoding` (`gzip`, `x-gzip`, RFC 1950 `deflate`, and `identity`) incrementally in bounded slices using `ext-zlib` only, protecting handlers against zip bombs and codec bypasses without third-party dependencies.

```php
use Bootgly\API\Workables\Server as SAPI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Decompression;

// Order Decompression before BodyParser / Validator so downstream checks see the decoded payload
SAPI::$Middlewares->pipe(
   new Decompression(
      maxSize: 1_048_576,            // Maximum decompressed body size in bytes (default: 1 MiB)
      maxRatio: null,                // Optional decompressed/compressed ratio ceiling; null disables (default: null)
      maxLayers: 1,                  // Maximum chained Content-Encoding layers (default: 1)
      encodings: ['gzip', 'deflate'] // Allowed compression codings: gzip (includes x-gzip), deflate; identity is always accepted
   ),
   new BodyParser(maxSize: 1_048_576)
);
```

Requests without `Content-Encoding` pass straight to `$next` at zero inflation cost. When `Content-Encoding` is present, layers are peeled in reverse application order (RFC 9110 §8.4), `$Request->Body` is updated with the decoded bytes (`raw`, `length`, `downloaded`), cached `Body->input` and `$Request->fields` are reset, `Content-Encoding` is removed, and `Content-Length` is updated to the decoded byte count if the request carried one (chunked HTTP/1.1 and lengthless HTTP/2 requests never have `Content-Length` fabricated).

**Refusal policy:**

- **`415 Unsupported Media Type`** (with an `Accept-Encoding` header advertising the configured codings) — empty `Content-Encoding:` headers, malformed RFC 9110 tokens (such as parameters or whitespace-separated codings), empty-element/empty-line floods (`> 16`), unknown or disallowed codings (such as `br` or `zstd`), chains exceeding `maxLayers` (including `identity`), or `multipart/form-data` bodies, which are streamed to disk before any middleware runs (`$Body->streaming`).
- **`400 Bad Request`** — empty body with a non-`identity` coding on any method other than `HEAD`, corrupt or truncated streams (missing or invalid CRC32/ISIZE or Adler-32 trailer), raw RFC 1951 streams sent under `Content-Encoding: deflate`, trailing bytes after a stream, more than `16` concatenated `gzip` members, or pathological zero-output / header-padding floods (sustained running deficit `consumed - 2 × emitted > max(4096, maxSize / 64)`, clamped at zero).
- **`413 Content Too Large`** — compressed layer exceeding `maxSize + max(4096, maxSize / 64)` before inflation, decompressed payload exceeding `maxSize`, expansion exceeding the opt-in `maxRatio` (or the wire-relative intermediate-layer ceiling `max(4096, 4 × wireSize)` when `maxLayers > 1`), or a decoded JSON body breaching `Request::check()`'s structural memory budget.

> **`HEAD`, `identity`, and `maxRatio`.** A `HEAD` request with an empty body and a valid allowed `Content-Encoding` strips `Content-Encoding` and continues (unsupported codings still answer `415`, and non-empty `HEAD` bodies are validated normally). `identity` is always accepted as a pass-through regardless of `$encodings` (counted toward `maxLayers`); passing `encodings: ['identity']` disables all compression codings. `maxRatio` defaults to `null` so legitimate sparse or highly repetitive JSON/CSV payloads are not rejected unexpectedly; set it explicitly when your endpoint wants a ratio ceiling on top of `maxSize`.

**Phase:** Pre-processing — inflates compressed request bodies before downstream middlewares (`BodyParser`, `Validator`) and handlers read `$Request->input()` or `$Request->fields`. Works across HTTP/1.1 (buffered and chunked), HTTP/2, and deferred request snapshots. On opt-in streamed HTTP/2 requests (`Router::route(..., stream: true)`), `Decompression` throws a `LogicException` naming the middleware instead of silently skipping decompression.

---

### ETag

Generates and validates ETags for HTTP caching. Returns `304 Not Modified` when the client's `If-None-Match` header matches.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;

new ETag(
   weak: true  // Use weak ETags (default: true)
);
```

**Phase:** Post-processing — computes the ETag from the response body after the handler runs.

> **Only 2xx/3xx + RFC 7232.** An ETag is set (and `304` revalidation performed) only for success/redirect responses — never for `4xx`/`5xx` error or auth-challenge bodies. `If-None-Match` is evaluated per RFC 7232: `*` matches any representation, comma-separated lists are supported, and the weak comparison ignores the `W/` prefix. Order `ETag` **outside** `Compression` so the tag covers the encoded (delivered) body.

---

### RateLimit

Enforces rate limiting by tracking request counts per principal within time windows. The immutable TCP peer is the principal by default. Returns `429 Too Many Requests` when exceeded.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit\Algorithms;

new RateLimit(
   limit: 60,                        // Maximum requests per window (default: 60)
   window: 60,                       // Time window in seconds, 1 to Cache::HORIZON / 2 (default: 60)
   trustForwarded: false,            // Key on the proxy-resolved $Request->address (default: false)
   ipv6Prefix: 64,                   // Aggregate IPv6 keys to this prefix (default: /64)
   globalLimit: 0,                   // Optional cross-worker aggregate ceiling (default: 0 = off)
   algorithm: Algorithms::Sliding,   // Counting algorithm (default: Sliding; or Fixed)
   key: null,                        // Custom principal resolver fn (Request): ?string (default: IP)
   clock: null,                      // Clock the windows are counted on (default: the system Clock)
   scope: 'public-api',              // Stable per-principal policy identity (default: derived source line)
   globalScope: null,                // Aggregate policy identity (default: scope)
   Fallback: null                    // Optional Closure(Request, Response): object on 429 refusal (default: null)
);
```

**Counter key (security).** By default the limiter keys on `$Request->peer` — the **immutable TCP transport IP**, which a client cannot forge. This is deliberate: `TrustedProxy` can overwrite `$Request->address` from a client-supplied `X-Forwarded-For` header, so keying on `$address` would let a client behind (or co-located with) a trusted proxy rotate that header and open a fresh rate-limit bucket per request, evading the limit entirely.

Set `trustForwarded: true` **only** when the server sits behind a genuinely trusted proxy and you want per-real-client buckets — it makes the limiter key on `$Request->address` (the proxy-resolved client IP). Combine it with a correctly configured `TrustedProxy` so that address is itself trustworthy.

**IPv6 aggregation.** A single client is routinely allocated a whole `/64`, giving 2⁶⁴ distinct `/128` addresses. Keying on the full address would let such a client mint a fresh bucket per request, so IPv6 keys are masked to `ipv6Prefix` (default `/64`) — every address in the same `/64` shares one counter. IPv4 keys are used in full, and an IPv4-mapped address (`::ffff:192.0.2.1`) counts as the IPv4 address it is. Lower the prefix (e.g. `/56`, `/48`) to aggregate even more aggressively.

**Algorithm.** `Algorithms::Sliding` (default) is a weighted sliding window: it blends the current and previous windows by how much of the previous window is still in view, so a client cannot send `2 × limit` by bursting across a window boundary. `Algorithms::Fixed` is the cheaper classic counter (one key, resets on TTL) if you do not need boundary smoothing.

**Policy scope.** `scope` identifies the logical policy; `key` identifies the principal inside that policy. When `scope` is omitted, Bootgly derives an automatic identity from the normalized source file and line containing the `new RateLimit` expression. The same construction site therefore shares counters when lazy route declarations are built independently by different workers, while different source lines are isolated. Use an explicit stable scope for factories, subclasses, generated definitions, multiple logical policies created on one physical line, and security-critical rolling deployments: reusing a construction site unintentionally shares a policy, while moving it changes the automatic identity and starts a fresh quota. Explicit `scope` and `globalScope` values must contain between 1 and 256 bytes and cannot be empty or whitespace-only. A shared principal scope still cannot mix incompatible algorithms or windows; those semantics remain partitioned.

A `window` below 1 second raises `InvalidArgumentException` when the policy is built — it is also the counters' TTL, so it could never close — and so does one above half of `Cache::HORIZON` (about 34 years): the sliding algorithm keeps its counters two windows, and `Cache::HORIZON` is the longest TTL a counter keeps.

**Clock.** Windows are counted in whole seconds read from `clock`, a [`Clock`](/manual/ABI/Clock/overview/) — the system one by default. The default counter `Cache` reads the same Clock, so in a test one `Bootgly\ACI\Tests\Doubles\Fake\Clock` drives both: `new RateLimit(limit: 3, window: 60, clock: $Clock)`, then `$Clock->advance(60)` opens the next window. A closure returning a Unix timestamp is still accepted, but is deprecated since 1.1.0 and removed in 2.0.0.

**Global ceiling.** `globalLimit` (default `0` = off) adds one cross-worker aggregate counter per `globalScope` and window on top of the per-principal limit. When `globalScope` is omitted, it inherits `scope`, so independent policies have independent aggregate ceilings by default. Requests are counted globally only after they pass the per-principal check.

Route-disjoint policies can deliberately share one aggregate ceiling by using distinct principal scopes and the same explicit `globalScope`, cache namespace, window, and `globalLimit`:

```php
$LoginLimit = new RateLimit(
   limit: 5,
   window: 60,
   globalLimit: 1_000,
   scope: 'auth-login',
   globalScope: 'public-auth'
);

$ResetLimit = new RateLimit(
   limit: 3,
   window: 60,
   globalLimit: 1_000,
   scope: 'auth-reset',
   globalScope: 'public-auth'
);
```

Do not stack middleware instances with the same `globalScope` in one request pipeline: every middleware invocation increments the shared aggregate counter, so one request would be counted more than once.

**Custom key.** `key` is a resolver `fn (object $Request): ?string`. Return a string to rate-limit on something other than the IP — an API key owner, an authenticated user id, a tenant — or `null` to fall back to the default IP key. Authenticate and map untrusted credentials to a bounded, stable principal ID; never return a raw header value. Here `$APIKeys` represents an application authentication service whose `resolve()` returns that ID or `null`.

```php
// Rate-limit by the validated API-key owner instead of IP:
new RateLimit(
   limit: 1000,
   window: 3600,
   scope: 'api-key-hourly',
   key: static fn (object $Request): ?string =>
      $APIKeys->resolve($Request->Header->get('X-Api-Key'))
);
```

**Key from a route parameter.** To limit each tenant, order or document of a route, read the parameter from the Router. It works in the **route's own** `middlewares`: the route is already matched when they run. In a global middleware the route is not matched yet, and the parameter may still be the one of the **previous request**: never use this recipe there, or one tenant pays for another.

```php
yield $Router->route('/tenants/:tenant/reports', $handler, GET, middlewares: [
   new RateLimit(
      limit: 100,
      window: 60,
      scope: 'tenant-reports',
      key: static function (object $Request) use ($Router): null|string {
         $tenant = (string) $Router->Route->Params->tenant;

         // The value comes from the URL: accept only what a tenant ID can be
         return preg_match('/^[a-z0-9-]{1,40}$/', $tenant) === 1
            ? "tenant:{$tenant}"
            : null;
      }
   )
]);
```

The parameter is chosen by the client: a limit per tenant protects the tenant, not the server from one client that walks over many tenants. Keep a limit per IP beside it.

**Single-host default vs. multi-host fleets.** Without an explicit `Cache`, `RateLimit` builds a `shared` System V shared-memory cache. That store coordinates **every forked worker on the same host**, but is **single-host only**: behind a load balancer or across multiple servers, each host counts independently — multiplying effective limits by the number of hosts. For multi-host fleets, inject a shared Redis `Cache` with the same explicit `scope` and `prefix`:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;

$Redis = new Cache([
   'driver' => 'redis',
   'host' => 'redis.internal',
   'prefix' => 'ratelimit:',
]);

new RateLimit(limit: 60, window: 60, scope: 'public-api', Cache: $Redis);
```

**Per-project isolation & fail-fast startup.** Register and construct `RateLimit` at **server boot** (before forking workers) — never lazily inside per-request worker route closures. When a project is mounted (`Project::mount()`), the default `shared` store automatically derives a distinct SysV segment per project, project-local storage root (`projects/<Name>/storage/`), and effective UID (`Bootgly\ABI\Context::identify()`), and qualifies both its default cache prefix (`<scope>:ratelimit:`) and policy scope hash through `Context::qualify()`. Multiple projects and distinct Linux runtime users in one kit therefore never collide on SysV segments or quota buckets. On construction with the default `shared` store, non-root processes verify the SysV store eagerly via `probe()` so missing extensions (`ext-shmop`, `ext-sysvsem`), SysV ownership/permission/attach mismatches, or exhausted segment capacity throw `RuntimeException` at startup instead of surfacing as HTTP `500` on the first live request; for root-launched servers (a root master registering global middlewares before `fork()` and privilege drop), the constructor checks `ext-shmop`/`ext-sysvsem` immediately while deferring SysV attach and probing to `RateLimit::verify()`, which `HTTP_Server_CLI` invokes automatically after worker demotion (or directly at startup when `user: null`) before serving live traffic. Call `$RateLimit->probe()` explicitly during startup whenever you inject a custom `shared` store.

> [!NOTE]
> **Namespace migration.** Upgrading from legacy counters without policy scopes starts fresh counters once. During a mixed-version rolling deployment, old and new workers do not share one quota; drain the old workers or otherwise account for that temporary split. After the migration, use explicit scopes wherever quota continuity must survive source movement or rolling releases.

> [!WARNING]
> **Shared-memory capacity.** The default Shared backend has fixed capacity. A new counter that does not fit reclaims expired records first; when the segment is full of **live** counters it is refused, and the request fails. Sliding windows and changing principals create new records over time, and a custom `key` resolver can accelerate growth. Policy-scope hashing does not bound the custom principal key stored beside it. Never return unbounded, unauthenticated attacker-controlled values directly: bound both input length and cardinality and prefer stable authenticated identifiers. Hashing the principal yourself limits each entry's key size, but not the number of entries. For long-lived Shared deployments, size an injected cache for the principals you expect in two windows, or choose a backend whose reclamation and operational trade-offs fit the workload. Capacity exhaustion can surface as HTTP `500` responses. See [Cache](/guide/cache/overview/) for backend behavior.

> [!NOTE]
> **Redis backend.** On a Redis cache each window counter is created together with its expiry in one `EVAL` script, and Redis checks every command inside it against the ACL: the Redis user needs `EVAL` plus `SET`, `INCRBY` and `GET` (and `TTL`), for example `+eval +set +incrby +get +ttl` or `+@scripting +@string`. A denied or renamed `EVAL` surfaces as HTTP `500`, never as a counter that stops expiring. A window key that an earlier version already left without expiry is not repaired by the upgrade: delete the `<prefix>v2:*` keys whose `TTL` is `-1` once.

**Problem refusals and `Fallback`.** On both per-principal and `globalLimit` refusals (`429 Too Many Requests`), `RateLimit` stamps `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` before shaping the body. By default it emits `Vary: Accept` and checks whether `Accept` prefers a specific JSON media range (`application/problem+json`, `application/json`, or any `+json` suffix): JSON-preferring clients receive `Content-Type: application/problem+json` with an RFC 9457 body:

```json
{"type":"about:blank","title":"Too Many Requests","status":429}
```

Wildcard-only headers (`*/*`, `application/*`), browser defaults, `q=0` rejections, and requests without `Accept` keep the default text body (`text/html; charset=UTF-8`) `Too Many Requests`. Pass a `Fallback` closure to take over the refusal — it runs after the rate-limit and `Retry-After` headers are stamped and the status is primed to `429`, normalizes any returned or deferred response to `429` while preserving those headers, and lets thrown exceptions (such as `Web\API\Problem` when wrapped by `Web\API\Problems`) propagate with all rate-limit headers intact:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;
use Web\API\Problem;

new RateLimit(
   limit: 30,
   window: 60,
   scope: 'api-writes',
   Fallback: static fn (Request $Request, Response $Response): never
      => throw new Problem(429, detail: 'Write quota exceeded. Try again later.')
);
```

**Phase:** Pre-processing — rejects requests that exceed the rate limit before reaching the handler.

---

### BodyParser

Rejects a request whose body is larger than `maxSize` bytes. It checks the `Content-Length` header first, then the bytes the request received — of a `multipart/form-data` body too, whose files are on disk, with no `Content-Length` too (HTTP/1.1 chunks, HTTP/2; since v1.5.7) — and answers `413 Request Entity Too Large` with the body `Payload Too Large` — the handler never runs. It only measures: the server fills `$Request->fields` and `$Request->files` whether it runs or not.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;

new BodyParser(
   maxSize: 1_048_576  // Maximum body size in bytes (default: 1 MB)
);
```

The default, `1_048_576` bytes, is 1 MiB. On opt-in streamed HTTP/2 requests (`Router::route(..., stream: true)`), `BodyParser` checks `Content-Length` immediately and tightens the pull reader's cap via `$Request->Body->limit($this->maxSize)` so oversized bodies fail with `413` as chunks arrive without buffering them. In front of a `Validator` on `Sources::Files`, it caps the whole multipart body, so give it a `maxSize` above the largest file the rules accept, plus room for the boundaries and part headers — see the upload route in [Request Validation](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#end-to-end-example).

**Phase:** Pre-processing — validates the body size before the handler processes it.

---

### CSRF

Synchronizer-token CSRF protection. Generates a per-session token, stores it on `$Request->Session`, and validates submitted tokens on unsafe HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`) using a timing-safe comparison.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CSRF;

new CSRF(
   sessionKey: '_csrf_token',     // Session key for token storage (default: '_csrf_token')
   headerName: 'X-CSRF-Token',    // Request header carrying the token (default: 'X-CSRF-Token')
   formField: '_token',           // Form field carrying the token (default: '_token')
   checkOrigin: false,            // Validate Origin/Referer hostname against Host (default: false)
   allowedOrigins: [],            // Trusted cross-origin hostnames when checkOrigin=true (default: [])
   tokenBytes: 32                 // Random bytes; token is hex-encoded (default: 32 → 64-char token)
);
```

The token is read from the `X-CSRF-Token` header **or** the `_token` form field. Safe methods (`GET`, `HEAD`, `OPTIONS`) emit the token but skip validation. Unsafe methods that fail validation are rejected with `403 Forbidden`:

- `Invalid CSRF token` — token missing or mismatched.
- `Invalid CSRF origin` — only when `checkOrigin: true` and the `Origin` (fallback `Referer`) hostname does not match `Host` nor any entry in `allowedOrigins`.

The token rotates only when you call `$Request->Session->regenerate()` (e.g. after login or privilege escalation). Comparison uses `hash_equals()` to prevent timing attacks.

**Render the token masked (BREACH protection).** The session token is a stable secret; rendering it raw into a body that is also compressed (see [Compression](#compression)) and reflects attacker input exposes it to a BREACH compression-length oracle. Render `CSRF::mask()` instead of the raw token — it returns a per-response value (`hex(nonce ‖ (token XOR nonce))`, different every call), so there is no stable secret in the body. Validation unmasks the submitted token automatically (and still accepts a raw token, so existing forms keep working).

```php
// In your view/template — emit a masked token, never the raw session value:
<input type="hidden" name="_token"
       value="<?= CSRF::mask($Request->Session->get('_csrf_token')) ?>">
```

```php
// Equivalent for an API/JS client (e.g. a meta tag the front end reads):
$masked = CSRF::mask($Request->Session->get('_csrf_token'));
```

> An app that renders *its own* secret (an API key, a session value) alongside reflected request input in a compressed response should still avoid compressing that response — masking only covers the framework's CSRF token.

**Phase:** Pre-processing — generates and validates the token before the handler runs. On opt-in streamed HTTP/2 requests (`Router::route(..., stream: true)`), `CSRF` throws a `LogicException` naming the middleware because streamed bodies cannot be buffered to read form fields.

---

### Validator

Fail-closed request validation. Runs a set of rules against one Request source (`Fields`, `Queries`, `Headers`, `Cookies`, or `Files`) and short-circuits with an error response if any rule fails — the route handler never runs.

```php
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Required;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources;

new Validator(
   rules: [
      'email' => [new Required, new Email],
   ],
   Source: Sources::Fields,   // Fields | Queries | Headers | Cookies | Files
   code: 422,                  // HTTP status on validation failure (default: 422)
   fallback: null              // Optional Closure(Request, Response, Validation): object
);
```

A request that fails gets the status `code` — `422 Unprocessable Entity` by default — with `Content-Type: application/json` and the errors as compact JSON: one list of messages per failing field, in the order of the rules. For `email=invalid`, the body is:

```json
{"errors":{"email":["email must be a valid email address."]}}
```

Slashes are left unescaped, and non-ASCII characters are written as `\u` escapes (`é` as `\u00e9`). If the errors cannot be encoded — a message that is not valid UTF-8 — the body is `{"errors":[]}`. The constructor does not check `code`: one the server has no status for, such as `499`, makes every failing request throw `InvalidArgumentException` with `Invalid HTTP response status code: 499.`

Provide a `fallback` closure to render a custom error response while keeping the route fail-closed: the middleware returns whatever the closure returns. `code` is not applied then — set the status in the closure, or the response keeps `200`.

With `Sources::Headers`, rule keys match header names case-insensitively (RFC 9110) — a rule keyed `'X-API-Key'` binds to the header the client sent regardless of casing, and validation errors keep the key exactly as you wrote it. With `Sources::Cookies`, rules bind by cookie name, and a name sent on several `Cookie` lines takes the first line's value. All other sources match keys case-sensitively.

Since 1.2.0 a rule key is a path: a dot separates segments (see [Keys with dots](/manual/ADI/Validation/overview/#keys-with-dots)). Escape the dot of a cookie, header, query or field name that contains one — `'session\.token'`. Unescaped, `Required` reports the name as missing, and an optional rule passes without ever checking the value your handler then reads.

See the [Request Validation](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#request-validation) section for end-to-end examples. The rules are ADI objects: every built-in rule is on [Validators](/manual/ADI/Validators/overview/), how a set of rules runs — blank values, implicit rules, messages — on [Validation](/manual/ADI/Validation/overview/), and how to write a rule of your own in [Write a custom rule](/manual/ADI/Validation/overview/#write-a-custom-rule).

**Phase:** Pre-processing — validates input before the handler runs. On opt-in streamed HTTP/2 requests (`Router::route(..., stream: true)`), `Validator` with `Sources::Fields` or `Sources::Files` throws a `LogicException` naming the middleware; `Sources::Headers`, `Sources::Queries`, and `Sources::Cookies` continue to work normally.

---

### RequestId

Generates or propagates unique request identifiers for distributed tracing and logging.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RequestId;

new RequestId(
   header: 'X-Request-Id'  // Header name to read/write (default: 'X-Request-Id')
);
```

If the request already contains the specified header, the existing value is preserved. Otherwise, a new unique ID is generated.

**Phase:** Pre-processing — sets the request ID before the handler runs.

---

### SecureHeaders :updated="v1.6.0";

Adds security headers to protect against common web vulnerabilities (XSS, clickjacking, MIME sniffing, etc.).

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\SecureHeaders;

new SecureHeaders(
   contentSecurityPolicy: "default-src 'self'",                       // CSP directive (default: "default-src 'self'")
   hsts: true,                                                        // Enable HSTS (default: true)
   hstsMaxAge: 31536000,                                              // HSTS max-age in seconds (default: 31536000)
   permissionsPolicy: 'camera=(), microphone=(), geolocation=()',     // Permissions-Policy directive (default deny-all)
   hstsIncludeSubDomains: true                                        // Append `; includeSubDomains` to HSTS (default: true)
);
```

When other subdomains under the same registrable domain do not yet serve HTTPS, opt out of `includeSubDomains` so HSTS applies only to the exact host:

```php
new SecureHeaders(
   hstsIncludeSubDomains: false
);
```

When you need to allow a specific browser capability (such as fullscreen or camera on your own origin), pass `permissionsPolicy` explicitly:

```php
new SecureHeaders(
   permissionsPolicy: 'camera=(self), microphone=(), geolocation=(), fullscreen=(self)'
);
```

Omitting `permissionsPolicy` emits the deny-all default (`camera=(), microphone=(), geolocation=()`). The value must consist of visible ASCII characters (`0x21`–`0x7E`) with optional internal spaces or horizontal tabs and no leading or trailing whitespace; empty, padded, non-ASCII (`obs-text`), CR/LF, NUL, or other control characters are refused at construction with `InvalidArgumentException`.

To customize `Content-Security-Policy` for a specific route (such as a sandboxed preview or embedded iframe) without removing `SecureHeaders` globally, set the header in the handler — `SecureHeaders` preserves any valid non-empty ASCII `Content-Security-Policy` already present on the response (case-insensitively, across `Header->set()`, `append()`, `queue()`, `preset()`, and `$Response(headers:)`, on both synchronous and deferred responses) while still stamping the remaining security headers:

```php
yield $Router->route('/preview', function (Request $Request, Response $Response) {
   $Response->Header->set('Content-Security-Policy', "sandbox allow-scripts; default-src 'none'");

   return $Response(body: $html);
}, GET);
```

Absent, empty, whitespace-only, control-byte, or non-ASCII `Content-Security-Policy` values (including after `$Response->Header->remove('Content-Security-Policy')` or from `queue()`/`preset()`) are cleared or masked per response and receive the configured `contentSecurityPolicy` fallback.

**Phase:** Post-processing — appends security headers to the response. It implements [`Sealing`](#sealing-deferred-responses), so a deferred answer — the work's, an error boundary's or the Catcher's, including the answers of `Authentication` with `deferred: true` — carries them too.

---

### TrustedProxy

Resolves the real client IP (`$Request->address`) and scheme (`$Request->scheme`) from forwarding headers when the server runs behind a reverse proxy, load balancer or CDN — but only when the connection comes from a proxy you trust.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\TrustedProxy;

new TrustedProxy(
   // Trusted proxy IPs and CIDR ranges — set these explicitly in production
   proxies: ['10.0.0.1', '173.245.48.0/20', '2400:cb00::/32']
);
```

When the socket peer is in `proxies`, the middleware:
- Reads the client address according to its `strategy` (by default: `X-Forwarded-For` right-to-left, first untrusted hop, or `X-Real-IP` when there is no `X-Forwarded-For`) to update `$Request->address`
- Reads `X-Forwarded-Proto` to update `$Request->scheme`

Untrusted proxy IPs are ignored — the address and scheme are left unchanged. A missing or malformed value never replaces the address either: the request keeps the socket peer.

#### Pick the strategy your edge supports

No header can prove who wrote it. Each strategy is sound for one deployment shape only — pick the one that matches what your edge does with the header it reads.

**Behind proxies that append to `X-Forwarded-For` (AWS ALB, HAProxy `option forwardfor`, nginx with `$proxy_add_x_forwarded_for`, a CDN whose ranges you list)** — keep the default. Every hop that appends must be in `proxies`; the walk skips them from the right and stops at the first address none of them vouches for.

```php
new TrustedProxy(proxies: ['10.0.0.0/8']);
```

**Behind an nginx that sets only `X-Real-IP`** (`proxy_set_header X-Real-IP $remote_addr;` and no `X-Forwarded-For` line) — read that one header. Under the default strategy a client-written `X-Forwarded-For`, passed through by such an nginx, would win over it.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\TrustedProxy\Strategies;

new TrustedProxy(
   proxies: ['10.0.0.5'],
   strategy: Strategies::Header,
   header: 'X-Real-IP'
);
```

The same shape covers any edge that sets a header of its own on every request — `Fly-Client-IP`, `CF-Connecting-IP` when the origin is reached only through Cloudflare.

**Behind an edge that overwrites `X-Forwarded-For` and whose hops are not published** — the right-most walk would stop at an edge hop and share one address among every visitor that comes through it. Read the left-most entry instead:

```php
new TrustedProxy(proxies: ['10.0.0.0/8'], strategy: Strategies::Leftmost);
```

**With a CDN in front of the edge** — when the address the strategy picked is itself a trusted proxy (a CDN node), the CDN's visitor header names the client. Add the CDN's ranges to `proxies` and name that header as the `relay`:

```php
new TrustedProxy(
   proxies: ['10.0.0.2', '10.0.0.3', '173.245.48.0/20', '2400:cb00::/32'],
   strategy: Strategies::Leftmost,
   relay: 'CF-Connecting-IP'
);
```

The relay is read only when forwarded data picked a trusted address. A request that carries no forwarding header keeps the socket peer, so a client that reaches your edge directly cannot choose its address by writing `CF-Connecting-IP` itself — as long as the edge writes the field the strategy reads; the relay inherits the strategy's precondition. A missing or malformed relay value leaves the address at the socket peer, never at the CDN node, and so does a visitor inside the trust list: a front proxy names the client, never another proxy.

Every `proxies` entry is trusted to name the visitor through the `relay`, so keep the list to your real proxies — the edge's exact addresses rather than a whole private range. Any host inside a listed range that can reach the edge can set the relay header.

> **Security — `Leftmost` and `Header` trust your edge to overwrite the header.** Both read a value the edge must write itself on **every** request, dropping whatever the client sent. Behind an edge that appends to the header or passes it on untouched, **any client chooses its own address** — and with it its rate-limit bucket (`RateLimit(trustForwarded: true)`), any IP allowlist that reads `$Request->address`, and what `AccessLog` records. When unsure, keep the default strategy. Bootgly cannot detect this at runtime: it is a fact about your edge, not about the request.

> **Security — a CDN range proves the network, not the tenant.** A shared CDN serves many customers from the same addresses, and some of them can run code there (Workers, edge functions) that sends any `CF-Connecting-IP` it likes. Trusting the CDN's ranges trusts every customer of that CDN. If that matters for your application, lock the origin to your own zone at the network level (authenticated origin pulls, a private tunnel) — that is outside this middleware.

Every strategy fails closed: `Leftmost` never skips an invalid first entry to reach a later one, and the right-most walk stops at an invalid untrusted hop instead of walking past it — entries left of that hop are written by whoever wrote it, so walking on would let the client choose.

**CIDR ranges.** Behind a CDN every request arrives from a different edge address, so no literal list can express the trust set — list the provider's published ranges instead. An IP literal counts as `/32` | `/128`, so existing lists of valid IPs keep working; textual IPv6 variants (`0:0:0:0:0:0:0:1` vs `::1`) now match by value; an IPv4-mapped form (`::ffff:a.b.c.d`) matches its IPv4 equivalent on both sides; and surrounding whitespace is tolerated. A CIDR entry whose host bits are set (`10.0.0.8/8`) trusts its whole network, per the usual convention. The list is compiled once at construction, so per-request matching is a byte comparison — and an entry that is not a valid IP or CIDR now throws `InvalidArgumentException` at boot instead of silently never matching, which is the one breaking change here. The `X-Forwarded-For` walk skips trusted hops by the same range match, so an in-chain edge address is never mistaken for the client. Provider ranges change over time — load them from a file you can refresh (`proxies: require 'ranges.php'`) rather than hardcoding.

**Route cache.** A `header` or `relay` you configure is treated like `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Real-IP` by the [route response cache](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/): a request carrying it is looked up in its own key space and never stores an entry, so one visitor's representation is never replayed to another.

**`$Request->address` vs `$Request->peer`.** This middleware only ever changes `$Request->address` (the application-facing client IP). The real socket peer is always available, unaltered, as **`$Request->peer`** — use it for anti-abuse decisions that must not be spoofable (rate limiting keys on it by default; see [RateLimit](#ratelimit)).

> **Security — set `proxies` explicitly in production.** When you construct `TrustedProxy` without a `proxies` argument it falls back to the localhost default (`127.0.0.1`, `::1`) and logs a one-time `WARNING` the first time it trusts a forwarded header. With that default, anything that can reach the server from localhost — a sidecar, an SSRF pivot, a dev port-forward — is trusted and can spoof `$Request->address` via `X-Forwarded-For`. Always pass the actual IPs of your reverse proxy / load balancer.

**Phase:** Pre-processing — resolves the real client IP before the handler runs. Only processes forwarded headers when the request originates from a trusted proxy IP.

## Reference

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Recovering

```php
public function recover (Request $Request, Response $Response, Throwable $Throwable): null|Response
```

Answers a `Throwable` raised by deferred work, or declines with `null`. `$Request` is the generation's captured snapshot, `$Response` the deferred clone as the work left it, `$Throwable` the failure — a `Response\Timeout` when the deferral budget elapsed. Boundaries are walked innermost first along the route's chain, then along the global pipeline last entry first; the first `Response` wins (a detached stand-in — a deferred `Response` bound to no request — counts as a decline), a throwing `recover()` replaces the `Throwable` for the boundaries further out, and the server's own error response is sent when every boundary declines. Reporting follows the answer: the core's `Throwables::notify()` intake runs only when its own error response answers, so a boundary that answers owns the report. `Recovering` extends the `Middleware` contract, so `process()` keeps its synchronous role on the same class.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Sealing

```php
public function seal (Request $Request, Response $Response): void
```

Decorates the `Response` a deferred generation is about to serialize, in place — the pass exists because the post-`$next()` half of the onion never ran against the deferred clone. `$Request` is the generation's captured Request snapshot; `$Response` is the Response actually chosen for the wire (the work's, an error boundary's or the Catcher's), with its final status, headers and body. It runs at settlement, before the deferred Session save point, walking the route's middleware snapshot innermost first and then the global `SAPI::$Middlewares` stack. `seal()` returns nothing: mutate the object. On the success path a throw skips the remaining seals and reaches the `Recovering` boundaries, and the answer they choose is sealed again — so `seal()` must be idempotent; on the errored path a throw is contained and reported. `Sealing` deliberately does **not** extend `Middleware`: a sealing middleware declares `implements Middleware, Sealing`, and keeping `process()` and `seal()` in parity is the author's job.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS

```php
public function __construct (array $origins = [], array $methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'], array $headers = ['Content-Type', 'Authorization'], int $maxAge = 86400, bool $credentials = false, array $expose = [], null|Closure $Fallback = null)
```

Creates the CORS middleware. `$origins` is the allowlist (empty rejects every cross-origin request; `['*']` is the wildcard policy, which forces `$credentials` to `false`). `$methods`, `$headers` and `$maxAge` fill the `Access-Control-Allow-*` and `Access-Control-Max-Age` headers. `$expose` fills `Access-Control-Expose-Headers`. `$Fallback` is an optional `Closure(Request, Response): object` invoked on `403` refusals after `Vary: Origin` is stamped (with no `Access-Control-Allow-*` headers) and the status is primed to `403`; returning a response normalizes its status to `403`, and throwing propagates cleanly. When `$Fallback` is `null`, refusals emit `Vary: Origin, Accept` and answer `application/problem+json` if `Accept` prefers JSON or `'Origin not allowed'` otherwise. Throws `InvalidArgumentException` when an exposed name is not an RFC 9110 token.

```php
public private(set) array $expose
```

The exposed response header names, in configured order, joined with `, ` in `Access-Control-Expose-Headers` on actual responses to allowed origins.

```php
public private(set) null|Closure $Fallback
```

The custom `403` refusal callback `Closure(Request, Response): object`, or `null` for `Accept`-negotiated refusals.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Decompression

```php
public function __construct (int $maxSize = 1_048_576, null|int|float $maxRatio = null, int $maxLayers = 1, array $encodings = ['gzip', 'deflate'])
```

Creates the request decompression middleware. `$maxSize` caps the decompressed payload in bytes (`>= 0`). `$maxRatio` sets an optional finite positive ceiling on `decompressed / compressed` wire expansion (`null` disables it). `$maxLayers` limits the number of `Content-Encoding` codings per request (`>= 1`, default `1`, counting `identity`). `$encodings` lists the allowed compression codings (`gzip`, `x-gzip` normalized to `gzip`, `deflate`, `identity`), deduplicated in configured order and advertised in `Accept-Encoding` on `415` refusals; `identity` is always accepted as a pass-through regardless of `$encodings` (passing `['identity']` disables all compression codings). Throws `InvalidArgumentException` on invalid limits or unsupported codings, and `RuntimeException` when `ext-zlib` incremental inflation functions (`inflate_init`, `inflate_add`, `inflate_get_status`, `inflate_get_read_len`) are unavailable.

```php
public function process (object $Request, object $Response, Closure $next): object
```

When `Content-Encoding` is absent, delegates directly to `$next($Request, $Response)`. Otherwise inspects the raw `content-encoding` header map (so empty values and repeated empty lines are never stripped), validates the RFC 9110 coding chain, refuses empty/malformed/disallowed/over-depth headers or streaming multipart bodies with `415` (`Accept-Encoding` set), strips `identity`-only chains and empty `HEAD` headers, enforces an O(1) compressed-input ceiling and wire-relative intermediate-layer `max(4096, 4x)` cap (when `maxLayers > 1`), incrementally inflates `gzip`/`x-gzip` (up to `16` concatenated members) and strict RFC 1950 `deflate` layers in reverse order using bounded slices (`CHUNK_SIZE = 4096`, `MIN_CHUNK_SIZE = 32`), refuses invalid/truncated/trailing/excessive-deficit streams with `400` and size/ratio/JSON-budget breaches with `413`, synchronizes `$Request->Body`, `$Request->fields`, and headers (`Content-Encoding` removed, existing `Content-Length` updated), and calls `$next($Request, $Response)`.

```php
public private(set) int $maxSize
```

Maximum decompressed request body size in bytes (`1_048_576` by default).

```php
public private(set) null|int|float $maxRatio
```

Optional maximum expansion ratio (`decompressed / compressed`), or `null` when disabled.

```php
public private(set) int $maxLayers
```

Maximum number of chained `Content-Encoding` layers admitted (`1` by default).

```php
public private(set) array $encodings
```

Canonical deduplicated allowlist of content codings (`['gzip', 'deflate']` by default).

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit

```php
public function __construct (int $limit = 60, int $window = 60, bool $trustForwarded = false, int $ipv6Prefix = 64, int $globalLimit = 0, Algorithms $algorithm = Algorithms::Sliding, null|Closure $key = null, null|Clock|Closure $clock = null, null|Cache $Cache = null, null|string $scope = null, null|string $globalScope = null, null|Closure $Fallback = null)
```

Creates a rate-limit policy. `$limit` caps requests per `$window` seconds (`1` to `intdiv(Cache::HORIZON, 2)`). `$trustForwarded` switches the default IP key from `$Request->peer` to `$Request->address`; `$ipv6Prefix` masks IPv6 keys; `$globalLimit` enables an aggregate cross-worker ceiling; `$algorithm` chooses `Algorithms::Sliding` or `Algorithms::Fixed`; `$key` resolves a custom principal string; `$clock` injects a `Clock` (a closure is deprecated); `$Cache` injects the counter store (defaults to the single-host `shared` SysV driver with per-project segment derivation and `Context::qualify('ratelimit:')` prefix); `$scope` and `$globalScope` set the policy namespaces (qualified per project via `Context::qualify()`). `$Fallback` is an optional `Closure(Request, Response): object` invoked on per-principal and global `429` refusals after `X-RateLimit-*` and `Retry-After` are stamped and the status is primed to `429`; returning a response normalizes its status to `429`, and throwing propagates cleanly with those headers intact. When `$Fallback` is `null`, refusals emit `Vary: Accept` and answer `application/problem+json` if `Accept` prefers JSON or `'Too Many Requests'` otherwise. Throws `InvalidArgumentException` on an invalid `$window` or empty/oversized scope, and `RuntimeException` when the default `shared` store lacks `ext-shmop`/`ext-sysvsem` or fails its eager `probe()` attach on non-root processes (for root-launched servers, SysV attach is deferred to `RateLimit::verify()`).

```php
public static function verify (): void
```

Probes every default `shared` instance whose SysV attach was deferred while constructing under UID `0`. `HTTP_Server_CLI` invokes it automatically after worker demotion (or directly at startup when `user: null`) so SysV ownership, permission or attach errors abort startup before serving live traffic.

```php
public function probe (): void
```

Eagerly attaches and verifies the counter store before serving live requests. When backed by `Cache\Drivers\Shared`, delegates to `Shared::probe()` — which attaches the segment/semaphore and proves that a small record still fits, without creating one (reclaiming expired entries once before throwing `RuntimeException` with `CAPACITY_ERROR`) — so missing extensions, SysV owner/permission/attach errors and exhausted segments surface at startup; no-op for other cache drivers.

```php
public private(set) null|Closure $Fallback
```

The custom `429` refusal callback `Closure(Request, Response): object`, or `null` for `Accept`-negotiated refusals.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\SecureHeaders :updated="v1.6.0";

```php
public function __construct (string $contentSecurityPolicy = "default-src 'self'", bool $hsts = true, int $hstsMaxAge = 31536000, string $permissionsPolicy = 'camera=(), microphone=(), geolocation=()', bool $hstsIncludeSubDomains = true)
```

Creates the middleware. `$contentSecurityPolicy` sets `Content-Security-Policy`; `$hsts`, `$hstsMaxAge`, and `$hstsIncludeSubDomains` control `Strict-Transport-Security` (omitting `; includeSubDomains` when `$hstsIncludeSubDomains` is `false`); `$permissionsPolicy` sets `Permissions-Policy`. Throws `InvalidArgumentException` when `$permissionsPolicy` is empty, has leading or trailing whitespace, or contains non-ASCII or disallowed control characters (only visible ASCII `0x21`–`0x7E` with optional internal SP/HTAB is accepted).

```php
public function process (object $Request, object $Response, Closure $next): object
```

Invokes `$next($Request, $Response)` and stamps `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, `Referrer-Policy`, `Permissions-Policy`, (when `$hsts` is `true`) `Strict-Transport-Security`, and — unless the response already carries a valid non-empty ASCII `Content-Security-Policy` — `Content-Security-Policy` on the returned response.

```php
public function seal (Request $Request, Response $Response): void
```

Applies the same security headers to a deferred `Response` at settlement, preserving any valid non-empty ASCII `Content-Security-Policy` already set on the response.

```php
public private(set) string $contentSecurityPolicy
```

Default `Content-Security-Policy` value stamped when the response does not already carry a valid non-empty ASCII one (`"default-src 'self'"` by default).

```php
public private(set) bool $hsts
```

Whether `Strict-Transport-Security` is emitted (`true` by default).

```php
public private(set) int $hstsMaxAge
```

`Strict-Transport-Security` `max-age` in seconds (`31536000` by default).

```php
public private(set) string $permissionsPolicy
```

Configured `Permissions-Policy` value (`'camera=(), microphone=(), geolocation=()'` by default).

```php
public private(set) bool $hstsIncludeSubDomains
```

Whether `Strict-Transport-Security` appends `; includeSubDomains` (`true` by default).

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\TrustedProxy

```php
public function __construct (null|array $proxies = null, Strategies $strategy = Strategies::Rightmost, null|string $header = null, null|string $relay = null)
```

Creates the middleware. `$proxies` lists trusted IP literals and CIDR ranges; `null` falls back to `127.0.0.1` and `::1` with a one-time warning. `$strategy` picks where the client address is read from. `$header` names the field `Strategies::Header` reads. `$relay` names the visitor header of a trusted front proxy — every `$proxies` entry may author it, and a visitor inside the trust list is refused. Throws `InvalidArgumentException` when a `proxies` entry is not a valid IP or CIDR range, when `Strategies::Header` has no `$header` or another strategy has one, or when `$header`/`$relay` is not an RFC 9110 field-name token. A `$header` or `$relay` joins the forwarding fields the route cache keys on and never stores.

```php
public function process (object $Request, object $Response, Closure $next): object
```

When `$Request->peer` is trusted, sets `$Request->address` from the strategy's value — or from the relay, when that value is itself a trusted proxy — and `$Request->scheme` from `X-Forwarded-Proto` (`http` or `https` only). A missing or malformed value changes nothing, and a repeated `header`/`relay` field (comma-joined on arrival) is refused; repeated `X-Forwarded-For` lines are joined and read as one chain. Then calls `$next($Request, $Response)` and returns its result. An untrusted peer goes straight to `$next`.

```php
public private(set) array $proxies
```

The trust list, as configured (or the localhost default).

```php
public private(set) Strategies $strategy
```

Where the client address is read from: `Strategies::Rightmost` unless the constructor got another.

```php
public private(set) null|string $header
```

The header `Strategies::Header` reads, as configured; `null` under every other strategy.

```php
public private(set) null|string $relay
```

The visitor header of a trusted front proxy, as configured; `null` when there is no relay.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\TrustedProxy\Strategies

```php
enum Strategies: string
{
   case Rightmost = 'rightmost';
   case Leftmost = 'leftmost';
   case Header = 'header';
}
```

Where `TrustedProxy` reads the client address once the socket peer is trusted. `Rightmost` walks `X-Forwarded-For` from the right, skipping trusted hops, and stops at the first untrusted one — the client when it is a valid IP, nothing otherwise; without `X-Forwarded-For` it reads `X-Real-IP`. `Leftmost` reads only the first `X-Forwarded-For` entry and has no fallback. `Header` reads the one field named by `TrustedProxy::$header`; a repeated field arrives comma-joined and is refused.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator

```php
public function __construct (array $rules, Sources $Source, int $code = 422, null|Closure $fallback = null)
```

Stores the four arguments and checks none of them. `$rules` maps each field to a `Condition` or a list of them (`array<string,Condition|array<int,Condition>>`). A rule of another shape is accepted here and refused by the `Validation` that `process()` builds on each request, so every request that reaches it throws `InvalidArgumentException` — the messages are in [Validation → Errors](/manual/ADI/Validation/overview/#errors).

```php
public function process (object $Request, object $Response, Closure $next): object
```

Runs a `Bootgly\ADI\Validation` of `$rules` over the request data `$Source` names. A valid request goes on through `$next($Request, $Response)`. An invalid one gets what `fallback` returns, when there is one, or else `$Response` with `code`, `Content-Type: application/json` and the JSON errors (see [Validator](#validator)).

```php
public private(set) array $rules
```

The rules, as given to the constructor.

```php
public private(set) Sources $Source
```

The request data the rules read.

```php
public private(set) int $code
```

The status of the failure response: `422` unless the constructor got another.

```php
public private(set) null|Closure $fallback
```

The `Closure(Request, Response, Validation): object` that answers an invalid request instead of the JSON errors, or `null`.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Validator\Sources

```php
enum Sources
{
   case Queries;
   case Headers;
   case Cookies;
   case Fields;
   case Files;
}
```

The request data a `Validator` reads: `Queries` reads `$Request->queries`; `Headers` reads `$Request->headers`, matching rule keys case-insensitively; `Cookies` reads the cookies of every `Cookie` line merged by name, the first line winning; `Fields` reads `$Request->fields`; and `Files` reads `$Request->files`. Every source but `Headers` matches rule keys case-sensitively.
