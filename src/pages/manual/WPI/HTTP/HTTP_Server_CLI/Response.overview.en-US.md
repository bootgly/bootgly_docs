# HTTP Server CLI — Response

## Overview

The `Response` object is automatically available in every route handler of the HTTP Server CLI. It provides an easy-to-use API for managing HTTP responses — configuring statuses, headers, and body content, as well as facilitating view rendering, file uploads, authentication, and redirection.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
```

## Usage

Below are the methods provided by the `Response` object with examples demonstrating their usage.

### Invocation

```php
public function __invoke (int $code = 200, array $headers = [], string $body = '') : self;
```

**Description:**

This magic method allows the Response object to be invoked as a function, resetting the response with the provided parameters.

**Example:**

```php
return $Response(404, ['Content-Type' => 'text/plain'], 'Not Found');
```

### Append body

```php
public function append ($body);
```

**Description:**

Appends data to the response body. After an accepted `upgrade()` it throws a `LogicException`: the connection leaves HTTP, so no body could follow the `101`.

**Parameters:**

- `$body` (mixed): Data to append to the response.

**Example:**

```php
return $Response->append('Additional information');
```

### Render a view :updated="v1.7.0";

```php
$Response->View->render (string $view, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response
```

**Description:**

Renders a project view through the built-in `View` response resource and appends it to the
response body. Worker-persistent `$Response->View->layout` and `$Response->View->shared`
(`$Response->View->share(array ...$variables): static`) persist across requests and carry lazily
into `$Response->defer()` forks, while per-request `export()` resets between requests. Merge
precedence is `'Route'` → `$data` → `export()` → `share()`. `send(mixed $view = null, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response`
renders and flushes in one call.

> [!IMPORTANT]
> **Upgrading to `v1.7.0`:** Deferred routes under a configured `$Response->View->layout`
> (including `Web\App`'s default `layouts/main`) now inherit that layout inside
> `$Response->defer()`. Pass `layout: false` when rendering a bare HTML fragment.

**Parameters:**

- `$view` (string): The view to render.
- `$data` (array|null, optional): Data to pass to the view.
- `$callback` (Closure|null, optional): An additional callback executed after rendering the view.
- `$layout` (string|false|null, optional): Layout override (`null` uses `$View->layout`, a name selects that layout, `false`/`''` renders bare).

**Example:**

```php
return $Response->View->render('welcome', ['title' => 'Welcome Page']);
```

### Send content

```php
public function send ($body = null, ...$options) : self;
```

**Description:**

Finalizes the response by setting the body content and sending the response to the client.

**Parameters:**

- `$body` (mixed|null, optional): Optional body content to send.
- `...$options` (mixed): Additional options that may be passed, specifics depend on implementation.

**Examples:**

```php
return $Response->send('{"status":"success"}');
```

```php
return $Response->JSON->send(['Hello' => 'World!']);
```

### Deferred I/O resources

Use `defer()` for response work that must wait for external I/O. Response Resources loaded
with `Response\Configs(Resources:)` can bridge that I/O to the response scheduler, but the response is
still finalized with the normal `send()` flow.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $Database = $Response->Database;
   $Result = $Database->fetch('SELECT 1 AS ok');

   $Response->JSON->send([
      'rows' => $Result->rows,
   ]);
});
```

See **[Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/)** for built-in resources and the DBAL bridge.

### Upload files

```php
public function upload (string $file, int $offset = 0, null|int $length = null, bool $close = true) : self;
```

**Description:**

Sends the contents of a file to the HTTP client **as a download**. The file is streamed from disk in chunks — it is never loaded into memory whole — so `upload()` is the method for files of any size. ("Upload" is named from the server's point of view: the server uploads the file to the client.)

A whole-file (or single-range) response carries `Content-Type: application/octet-stream` and `Content-Disposition: attachment; filename="<basename>"`, so browsers save the file instead of displaying it. To show a file's contents in the browser, see [Send file contents inline](#send-file-contents-inline) below. Every `upload()` response also carries `Last-Modified`, `Cache-Control: no-cache, must-revalidate` and `Expires: 0` — and `Accept-Ranges: bytes` when the whole file is sent.

**How the bytes move:** each slice is read by PHP and written to the non-blocking connection — up to 1 MiB at a time on HTTP/1.1, sized by the stream's flow-control window on HTTP/2 — and the worker keeps serving its other connections while a slow client drains. There is no `sendfile(2)` zero-copy path: PHP has no binding to that system call. [Static Files](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#static-files) in the HTTP Server CLI manual covers when to put a CDN or a reverse proxy in front.

**Parameters:**

- `$file` (string): The file path, **relative to the project directory** (`BOOTGLY_PROJECT->path`). A leading `/` is still read from the project directory, and a path that resolves outside it answers `403 Forbidden`.
- `$offset` (int): The byte offset where the data starts.
- `$length` (int|null): How many bytes to send (`null` = up to the end of the file).
- `$close` (bool): Close the connection once the file is sent (the default). The response says `Connection: close` on HTTP/1.1, and a request the client pipelined behind it is never handled, as behind any response that ends its connection. This applies to HTTP/1.x only: on HTTP/2 the file ends its stream, never the connection the other streams share, and a `HEAD` answer sends no file, so it keeps the connection open. Pass `false` to keep the connection open for the next request.

**Example 1 — the whole file:**

```php
return $Response->upload('storage/files/report.pdf');
```

**Example 2 — a window of the file (the first 2 bytes, answered as `206 Partial Content`):**

```php
return $Response->upload('statics/alphanumeric.txt', offset: 0, length: 2);
```

**Byte ranges:**

A client `Range` header overrides `$offset` / `$length`. The accepted set is coalesced — overlapping and adjacent ranges are merged — and a set larger than [`Request::$maxRanges`](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#byte-range-limit) (16 by default) is rejected with `416 Range Not Satisfiable`. A `Range` value that is not even a ranges-specifier — no `=` separator at all, e.g. `Range: bytes 0-1` — is rejected with `400 Bad Request` (RFC 9110 §14.2 allows a server to ignore or reject it; Bootgly rejects).

**Representation identity:**

`upload()` resolves the path, opens it once and records the identity of what it opened — device, inode, mode, size, modification time and change time — then closes the descriptor. Nothing is kept open while the response waits on a slow client, so the server reopens the file for each chunk it writes and checks that identity again every time, on both HTTP/1 and HTTP/2.

If the file no longer matches, the response is refused rather than completed with the wrong bytes: on HTTP/1 the connection is closed (there is no way to retract a `Content-Length` already sent), and on HTTP/2 the stream is reset. A warning naming the path and the field that changed is logged.

Two consequences are yours to plan for:

- **Do not serve a file while it is being written.** Any change — an append, a rewrite, an atomic redeploy, even a `chmod` or `chown` that only moves the change time — aborts a transfer already in flight. `stat` cannot tell a harmless append from a substitution, so the check cannot make an exception for one. Snapshot the file first:

```php
$Router->route('/logs/download', function ($Request, $Response) {
   $snapshot = 'storage/snapshots/' . bin2hex(random_bytes(8)) . '.log';
   copy(BOOTGLY_PROJECT->path . 'storage/logs/app.log', BOOTGLY_PROJECT->path . $snapshot);

   return $Response->upload($snapshot);
});
```

- **Serve from a filesystem with stable inodes.** Mounts that regenerate `st_dev` / `st_ino` between two opens of the same path — some FUSE-backed remote filesystems, an overlay copy-up triggered mid-transfer — are indistinguishable from a substitution and will abort. Local filesystems (ext4, XFS, Btrfs, tmpfs) are fine.

Symbolic links are supported: the link is resolved once, while the path is being checked against the project jail, and the file it pointed to at that moment is what gets served. Repointing the link afterwards does not redirect a response already under way.

**The jail confines paths, not inodes:**

`upload()` rejects any path that resolves outside `BOOTGLY_PROJECT->path`. That check is about *names*. A hard link has no target to resolve — it is simply a second name for one inode — so a hard link created inside the served tree resolves to a path inside the jail and is served, whatever the file's other name points at:

```sh
ln /srv/app/.env  /srv/app/public/uploads/notes.txt   # now servable
```

Linux blocks the interesting half of this by default: with `fs.protected_hardlinks=1` (the default on current kernels) you may only hard-link a file you own or can already read, so this cannot be used to reach a file you were denied. What remains is a change of *exposure* — code running as the application can turn a file it could already read locally into one the world can fetch.

So: **do not let less-trusted code write into a served tree.** A directory that accepts uploads should not be the same directory a route serves back, and neither should sit next to application secrets. If you cannot separate them, serve uploads through a handler that reads and returns the bytes itself, rather than through `upload()`.

### Send file contents inline

`upload()` marks the file as a download. To have the browser display it instead — a PDF, an image, a text file — call `upload()` and then replace the two headers it set. The file is still streamed from disk, never loaded into memory:

```php
$Router->route('/terms', function (Request $Request, Response $Response) {
   $Response->upload('statics/terms.txt');

   // ? Only a single-body answer (the whole file or one range) carries these headers
   if ($Response->Header->get('Content-Disposition') !== '') {
      $Response->Header->set('Content-Type', 'text/plain; charset=utf-8');
      $Response->Header->set('Content-Disposition', 'inline');
   }

   return $Response;
}, GET);
```

Headers are serialized only after the handler returns, so values set after `upload()` replace the ones it wrote. Keep the `Content-Disposition` check: when a client asks for several ranges at once, `upload()` answers `206` with `Content-Type: multipart/byteranges; boundary=…` and sets no `Content-Disposition`. Overwriting that `Content-Type` would break the multipart body. The check also skips error answers (`403`, `416`, …), which set neither header.

In a Web platform project, [`Statics`](/manual/Web/App/overview/) serves a whole folder of assets inline, with the media type mapped from the extension — it reads each file into memory, so keep this recipe for large files. [Static Files](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#static-files) in the HTTP Server CLI manual compares both paths.

> Looking for `serve()`? It is not a Response method and it does not read files: [`Router::serve()`](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/#fixed-body-routes) registers a route that always answers with a fixed string you pass at registration.

### HTTP Authentication

```php
public function authenticate (Authentication $Method) : self
```

**Description:**

Sends an authentication challenge to the client, typically in response to a protected resource being accessed without proper credentials.

**Parameters:**

- `$Method` (Authentication): A HTTP Authentication Method. Supported method: Basic.

**Basic example:**

```php
use Bootgly\WPI\Modules\HTTP\Server\Response\Authentication;

return $Response
   ->authenticate(new Authentication\Basic(realm: "Bootgly Protected Area"));
```

Bearer challenges are emitted by `Router\Middlewares\Authentication\Bearer` and `Router\Middlewares\Authentication\JWT`. See [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) for middleware guards and challenge details.

### Redirect to new URI

```php
public function redirect (string $URI, int|null $code = null, bool $allowExternal = false) : self;
```

**Description:**

Redirects the client to a new URI.

By default, **external URLs are blocked** to prevent open redirect vulnerabilities. If the `$URI` starts with `http://`, `https://`, or `//`, it is replaced with `/` unless `$allowExternal` is explicitly set to `true`.

**Parameters:**

- `$URI` (string): The URI to redirect to.
- `$code` (int|null, optional): HTTP status code for the redirection. Defaults to 307 for GET or 303 for POST redirects.
- `$allowExternal` (bool, default `false`): Whether to allow redirects to external URLs. When `false`, absolute URLs with a scheme are rejected and replaced with `/`.

**Examples:**

Internal redirect (relative URI):

```php
return $Response->redirect('/dashboard');
```

Internal redirect with specific status code:

```php
return $Response->redirect('/new-location', 301);
```

External redirect (must opt-in with `allowExternal: true`):

```php
return $Response->redirect('https://docs.bootgly.com/', allowExternal: true);
```

External redirect with specific status code:

```php
return $Response->redirect('https://docs.bootgly.com/', 302, allowExternal: true);
```

> ⚠️ **Security:** Never pass user-supplied input directly to `redirect()` without validation. If the redirect target may be controlled by the user (e.g., a `?next=` parameter), validate that the URI is relative or matches an allowed host before calling `redirect()`.

### Terminate the HTTP Response

```php
public function end (null|int $code = null, null|string $context = null) : self;
```

**Description:**

Definitively terminates the HTTP response. When `$code` is given, it is set as the response status exactly as passed — headers and body already set by the handler are kept as-is.

`416 Range Not Satisfiable` is the one preset code: `end(416, (string) $size)` cleans the headers already set, ships a minimal one-space body and — when `$context` is given — emits `Content-Range: bytes */{$context}`.

**Parameters:**

- `$code` (int|null, optional): The status code to send before ending the response.
- `$context` (string|null, optional): Context for preset codes — for `416`, the representation size used to build the `Content-Range` header. Ignored for every other code.

## Deferred Responses (Async)

```php
public function defer (Closure $work, int|float $timeout = 0, null|bool $evict = null): Response;
```

Executes `$work` asynchronously via a PHP Fiber, allowing the event loop to handle other connections while this response is being prepared.

Inside `$work()`, call `$Response->wait()` to yield control back to the event loop:

- **Wait with `null`** → the Fiber resumes on the next event loop tick (tick-based scheduling).
- **Wait with a `resource`** → the Fiber resumes when `stream_select()` detects I/O readiness on that resource (I/O-bound scheduling).

To pause for a while instead, call `$Response->sleep($seconds)`: the Fiber resumes once that time has passed, and the worker serves every other connection meanwhile (timer-based scheduling).

The response is sent automatically when `$work()` returns. If the work throws, the route's middlewares that implement `Recovering` are asked to answer — innermost first, then the global pipeline (see *Error Boundaries and Deferred Work* on the [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) page); when none does, a `500 Internal Server Error` is returned (`503 Service Unavailable` for a `Response\Timeout` or a `Decoders\Bodies\Refusal`). The boundaries are the chain of the route this request was dispatched with; a deferral started after the pipeline returned (a `Request\Events::Handled` listener, a global middleware after its `$next()`) only reaches the global pipeline, and work that already handed off (an open SSE stream, a nested `defer()`) reaches no boundary at all.

**What the work sees.** `defer()` calls your closure as `function (Response $Response, Request $Request)`: the `Response` is a private clone for this deferral and the `Request` is a *snapshot* of the request taken at the moment of the call — the same object as `$Response->Request`, which is how you reach it from anywhere that only has the `Response` (a nested `defer()`, a resource). The snapshot is handed only to a second parameter that accepts a `Request` (typed `Request`, or untyped and required); a closure that declares an optional second parameter of another type keeps that parameter's default. Method, URI, fields, uploaded files, authentication, identity, claims, attributes and the Session survive every `wait()`. Route parameters live on the Route, not on the request: `defer()` re-binds the matched Route for every segment of the work, so `WPI->Router->Route->Params` keeps answering for this request. Read the request only through the closure parameters — never through a copy of the route's `$Response` kept in a `use ()` or on `$this`: that object is the worker's shared response, and once your work parks its `$Request` is whichever request the worker is serving now, cookies and Session included. The `$Request` your route received is the live per-connection object: the server empties its body, fields, headers, cookies, URI, query and decoded credentials as soon as the synchronous cycle ends and reuses it for the next request on that connection once your deferral has answered, so a `use ($Request)` inside deferred work reads empty values after the first `wait()`, and its Session is not emptied. Headers a middleware sets after `$next()` do not apply to a deferred response — the pipeline has returned by then; set them inside the work.

A Session written inside deferred work is persisted when the deferral answers — on success, on error, when it hands off to SSE (right before the wire leaves) and when it hands off to a nested `defer()` (at the handoff itself, whether or not the child ever answers) — and a session first touched after a `wait()` sets its cookie on the deferred response when the work returns normally. The server's own error answer never carries that cookie: `Catcher` builds the `500`/`503` on a fresh `Response`, exactly as it does for a route that throws synchronously, so a session created by a request that fails is persisted under an ID the client is never told — a `Recovering` middleware answering in place on the deferred `Response` keeps it. A cancelled deferral (the client left while it was parked) gets no save point of its own — the server does not persist it. Do not read that as a discard: the Session's own destructor is a safety net, so a write made before the client left can still reach storage later, when the cycle collector reclaims the abandoned generation; when an abandoned request must leave nothing behind, write the Session in the last segment of the work — after the last `wait()` and after any handoff: a write made before a nested `defer()` is persisted at that handoff, so it must go inside the child instead.

`$timeout` bounds, in seconds, how long the work may stay parked (`0` uses the server-wide `deferredTimeout`, where `0` means unbounded): when it elapses a `Response\Timeout` is thrown at the wait point — catch it to answer yourself, let a `Recovering` middleware answer it, or let it answer `503 Service Unavailable`. The budget re-arms on every expiry: work that catches the `Timeout` and parks again is interrupted again one budget later. `$evict` controls what happens if the client leaves while the work is parked: `null` inherits `Response\Configs(deferredEviction:)` (`false` by default in 1.x), `true` wakes the wait with `Response\Eviction` so `finally` cleanups can await asynchronously without holding the worker, and `false` keeps the default v1.5 destroy-on-disconnect behavior for this call. A parked deferral is never cut by the connection idle reaper. `defer()` needs the Response the handler received: on one you built yourself (`new Response`), bound to no request, it throws a `LogicException` and runs nothing. See *Deferred Response Lifecycle* on the [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) page.

**One parked deferral per connection, answered in order.** HTTP/1.1 matches responses to requests by their order, so requests a client pipelines behind a parked deferral wait — undecoded, in the connection's receive buffer — until its response is written, and are then answered in the order they arrived. A client that half-closes (shuts its sending side) counts as leaving: once the responses already queued are out the connection closes, cancelling a deferral still parked, and the requests held behind it are not answered. A connection therefore parks one deferral at a time; more than one transport read (64 KiB) pipelined behind it closes the connection, which also cancels the parked work. HTTP/2 streams are independent and are not held. A request held this way is stamped, admitted and measured (`$Request->time`, `Received` listeners, access logs) when it is decoded, not when its bytes arrived. Each parked deferral is charged to the worker memory budget — its request snapshot plus about 36 KiB for the generation parked around it (the Response clone, the Fiber and its stack) — so a worker answers new deferrals `503 Service Unavailable` once that share is full (a `Decoders\Bodies\Refusal`, never reported as an error); give long-polls a `$timeout` so a silent client cannot hold its share forever. A request that asks to close — `Connection: close`, an HTTP/1.0 request without keep-alive, or any request a recycling worker serves — ends its connection after its deferred answer, as a synchronous one does: the answer says `Connection: close` (HTTP/1.1), the connection ends once it is written — with a lingering close, see the [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) manual — and nothing pipelined behind it is answered, whether the work parked or completed without waiting.

### Tick-based example

Useful for CPU-bound work that should not block other connections:

```php
yield $Router->route('/defer/tick', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      $partial = '';
      for ($i = 1; $i <= 5; $i++) {
         $partial .= "chunk {$i}\n";
         $Response->wait(); // Resume on next tick
      }
      $Response->send($partial);
   });
}, GET);
```

### I/O-aware example

Useful for waiting on external resources (databases, APIs, sockets):

```php
yield $Router->route('/defer/io', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      [$read, $write] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
      stream_set_blocking($read, false);

      // Simulate async I/O: write in a non-blocking way
      fwrite($write, 'Hello from async I/O!');
      fclose($write);

      // Suspend until the read socket has data
      $Response->wait($read);

      $data = stream_get_contents($read);
      fclose($read);

      $Response->send($data);
   });
}, GET);
```

### Timer-based example

Useful for a delay that must not hold the worker — a retry back-off, a rate-limited upstream, an artificial latency:

```php
yield $Router->route('/delay/:ms<int>', function ($Request, Response $Response) {
   $ms = (int) $this->Params->ms;
   // A duration taken from the request is clamped: a parked request keeps its connection
   if ($ms > 10_000) {
      return $Response(code: 400, body: 'Bad Request');
   }

   return $Response->defer(function (Response $Response) use ($ms): void {
      // Park this request only: the worker answers other connections meanwhile
      $Response->sleep($ms / 1000);

      $Response->send("slept {$ms} ms");
   });
}, GET);
```

A thousand clients sleeping at once cost one timer each, not one blocked worker each. The deferral budget (`$timeout`) keeps running while the work sleeps: when it elapses first, `sleep()` throws the `Response\Timeout` at that line. A client that leaves while its work sleeps ends the work there — unwinding only `finally` blocks by default, or throwing `Response\Eviction` when eviction is enabled.

Clamp every duration that comes from the request: a parked deferral is exempt from the connection idle timeout and from capacity reclaim, so an unbounded `ms` lets a client hold its connection for as long as it likes. Work that also waits on something open-ended gets a `timeout:` as well.

### When the client leaves :version="v1.6.0";

By default in 1.x (`deferredEviction: false`), a client disconnecting while deferred work is parked destroys the Fiber without resuming it: no `catch` runs, and only pending `finally` blocks execute (synchronously for `Database` and `KV`).

When you opt in — server-wide via `Response\Configs(deferredEviction: true)` or per call via `$Response->defer($work, evict: true)` — the parked `wait()`, `sleep()` or resource call throws one `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction` (`extends Error`) instead. Because `Eviction` is a `Throwable`, **always rethrow it before any broad `catch (Throwable)`**; a `catch (RuntimeException)` retry loop stops automatically because `Eviction` extends `Error`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction;

yield $Router->route('/report', function ($Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      try {
         $report = $Response->Database->fetch('SELECT build_report()')->rows;
         $Response->JSON->send($report);
      }
      catch (Eviction $Eviction) {
         throw $Eviction;
      }
      catch (Throwable $Throwable) {
         $Response(code: 500, body: 'Report failed');
      }
      finally {
         // Awaits asynchronously without blocking other requests on this worker
         $Response->Database->fetch('INSERT INTO audit (event) VALUES ($1)', ['finished']);
      }
   }, evict: true);
}, GET);
```

- **Read uploads before the wait:** their temporary files are deleted when the client leaves (`$Request->fields` remain readable).
- **Grace window (`Evictions::$grace`, 10 s default):** evicted `finally` blocks keep awaiting asynchronously for up to 10 seconds, even when `defer(timeout:)` was shorter, accounted inside the worker's inbound memory share (half of `maxWorkerPendingBytes`, shared with live deferred request bodies), and are waited for during graceful reload (`SIGUSR2`), recycle and stop (`SIGTERM`) within `$drainTimeout` / `$stopTimeout`. If the inbound memory share is already full at disconnect, no `Eviction` is thrown and the Fiber is destroyed immediately at its wait (`finally` unwinds synchronously). Past `$grace`, an admitted Fiber is destroyed: the `finally` block currently awaiting is abandoned at that wait, and any remaining outer `finally` blocks still unwind.
- **Nested `defer()`:** omitting `evict:` (or passing `null`) in a nested `$Response->defer()` inherits the server-wide `Response::$deferredEviction` default rather than the parent deferral's per-call override; pass `evict:` explicitly when the child needs a different mode.
- **No error boundary or late write:** `Recovering` middlewares are not invoked for `Eviction`, and sending a response or starting a nested `defer()` after the client left writes nothing to the wire.

### wait()

```php
public function wait (mixed $value = null): Response;
```

Yields control back to the event loop from inside a `defer()` closure. The behavior depends on the value passed:

- **`$Response->wait()`** — tick-based: the Fiber resumes on the next event loop iteration.
- **`$Response->wait($stream)`** — I/O-bound: the Fiber resumes when `stream_select()` detects readiness on the given stream resource.
- **`$Response->wait($Readiness)`** — explicit I/O-bound scheduling through a DBAL or event-loop readiness object.

When eviction is enabled and the client left, `wait()` throws `Response\Eviction` once. If called outside of a deferred context (`$this->deferred === false`), the method returns immediately with no effect, and `$Response->parked` is then `false`; inside a cancelled, unparkable Fiber, direct calls throw `Response\Eviction` after `256` refusals so a runaway retry loop cannot spin the worker forever. `Database` and `KV` wait synchronously there: see [Await outside `defer()`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#await-outside-defer). Any other value throws an `InvalidArgumentException` — a timed pause is `sleep()`.

**Parameters:**

- `$value` (Readiness|resource|null, default `null`): A readiness request, PHP stream resource, or `null` for tick-based scheduling.

### sleep()

```php
public function sleep (int|float $seconds): Response;
```

Pauses the work of a `defer()` closure for `$seconds` without blocking the worker: the Fiber parks on one monotonic one-shot timer of the event loop (a `Bootgly\ACI\Events\Delay`) and the call returns once it fires. Over HTTP/2 every stream sleeps on its own. While it sleeps:

- the deferral budget keeps running — when `$timeout` (or `deferredTimeout`) elapses first, the `Response\Timeout` is thrown from this call;
- a client that goes away cancels the work at this call — unwinding only its `finally` blocks by default, or throwing `Response\Eviction` when eviction is enabled;
- its connection is exempt from the idle timeout and from capacity reclaim — clamp any duration taken from the request.

It returns at once for `0` (without counting toward the `256`-call refusal cap), and outside work started by `defer()` (throwing `Response\Eviction` after `256` positive calls inside a cancelled, unparkable Fiber).

**Parameters:**

- `$seconds` (int|float): Seconds to pause — finite, zero or more. A negative, `NAN` or infinite value throws an `InvalidArgumentException`.

## Streamed Responses (`open()`) :version="v1.6.0";

Inside `Response::defer()`, call `$Response->open()` to commit the status and headers immediately
and stream body chunks incrementally with backpressure and optional trailing header fields — on
both **HTTP/2** (`HEADERS` + `DATA` + optional trailing `HEADERS(END_STREAM)`) and **HTTP/1.1**
(`Transfer-Encoding: chunked` + optional chunked trailers):

```php
yield $Router->route('/stream/report', function (Request $Request, Response $Response) {
   return $Response->defer(function (Response $Response): void {
      $Writer = $Response->open(
         code: 200,
         headers: ['Content-Type' => 'text/plain; charset=UTF-8'],
         watermark: 65_536
      );

      for ($i = 1; $i <= 5; $i++) {
         if ($Writer->write("line {$i}\n") === false) {
            return; // Peer reset or disconnected
         }
         $Response->sleep(0.1);
      }

      $Writer->close(['x-lines' => '5']);
   });
}, GET);
```

- **Backpressure:** `$Writer->write()` parks the deferred Fiber whenever pending outbound bytes
  reach `$watermark` (respecting HTTP/2 stream/connection flow-control windows and the TCP write
  backlog) and resumes automatically as the peer drains.
- **Full-duplex HTTP/2:** on routes opted into `Router::route(..., stream: true)`, `$Response->open()` and
  `$Writer->write()` may emit response frames before the request body reaches `END_STREAM`.
- **Committed guard:** once `$Response->open()` succeeds, `$Response->committed` is `true` —
  calling `open()`, `send()`, `append()`, `upload()`, `code()`, `end()`, `defer()`, `upgrade()`,
  or `$Response->SSE->open()` throws `LogicException` (calling `hint()` returns `$this` without
  emitting interim headers). `Session::regenerate()` and starting a brand-new (unloaded) session
  via `set()`, `put()`, `delete()`, `pull()`, `forget()`, or `flush()` also throw `LogicException`
  after headers are committed (`$Response->open()` or `$Response->SSE->open()`), while mutations on
  an already-loaded session persist on completion without emitting `Set-Cookie`.
- **Completion & errors:** returning cleanly from `defer()` auto-closes an open writer; throwing
  after `open()` aborts the stream (`RST_STREAM(CANCEL)` on HTTP/2, connection close without
  `0\r\n\r\n` on HTTP/1.1) instead of emitting a second head.

See [HTTP/2 — Stream request bodies and full-duplex responses](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/#stream-request-bodies-and-full-duplex-responses)
for the complete `Response\Writer` reference.

## Upgrading to WebSocket

Since v1.4.9 a route can switch its connection to WebSocket with `upgrade()`, so the router and the WebSocket endpoint share the server's port. The endpoint is a [`WS_Server_CLI\Upgrade`](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/): build it once, at the top level of the route file — before the workers fork — and capture it in the route:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
use Bootgly\WPI\Nodes\WS_Server_CLI\Message;
use Bootgly\WPI\Nodes\WS_Server_CLI\Session;
use Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade;

// ! Built once, at the top level of the route file
$Echo = new Upgrade(anonymous: true);
$Echo->on(Events::MessageReceived, fn (Session $Session, Message $Message): string => $Message->payload);

return static function
(Request $Request, Response $Response, Router $Router) use ($Echo): Generator
{
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Echo), GET);
};
```

Try the handshake:

```bash :toolbar="true";
curl -i -N http://localhost:8082/ws \
   -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
   -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='
```

The server answers `HTTP/1.1 101 Switching Protocols` with `Upgrade: websocket`, `Connection: Upgrade` and `Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=`, and the connection speaks WebSocket from then on.

`anonymous: true` accepts a handshake no middleware authenticated. Without it, the endpoint refuses with `403` every request that reaches it with `$Request->identity` still `null`: authenticate the route with its middlewares, as any other route (see [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)). The endpoint also checks the `Origin` (same-origin by default); its options, handlers and rules are on the [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) page.

**How the switch runs.** `upgrade()` writes nothing. The route's middlewares run first, as on every route, and the endpoint decides while the route runs:

- **Accepted** — the status becomes `101`, and the switch happens when the response is emitted, after every middleware and the `Request\Events::Handled` event (its listeners see `101`). The `101` carries the handshake fields and the `Set-Cookie` lines the response carries — set by the route or by its middlewares, queued through `Cookies`, set as a header field or preset, as an ordinary response would carry them — and nothing else: `Server`, `Date` and every other header do not reach it.
- **Refused** — a normal response with the endpoint's status and header fields: `400` for a malformed handshake or one that asks `Connection: close`, `426` with `Sec-WebSocket-Version: 13` for an unsupported version, `417` when it carries `Expect`, `403` for a refused `Origin` or a missing identity. The route and its middlewares may still change it.

Refused before the endpoint is asked: a request on an HTTP/2 stream (`400` — WebSocket over HTTP/2 is not supported), a request with a body or a `Transfer-Encoding` (`400`), and a worker that is draining or recycling (`503`).

**After an accepted `upgrade()`:**

- `hint()` sends nothing, and `defer()`, `send()`, `append()`, `upload()` (and the resources that send through them, such as `JSON->send()`), `View->render()` and opening an SSE stream throw a `LogicException`: the connection leaves HTTP, so no body could follow the `101`;
- a status set afterwards — `$Response->code(500)`, `$Response(...)`, `redirect()`, or a middleware that replaces the response — cancels the switch: that response is sent as it is, with no `101`;
- `code(101)` itself still throws an `InvalidArgumentException`, and so does `$Response(code: 101, ...)` — on a copy (`clone`) of an upgraded Response too: only `upgrade()` sets `101`;
- if the switch no longer holds when the response is emitted — the connection is closing, or the worker began draining — the client gets `503` with `Connection: close`, never a `101`;
- a `Response\Protocol` of your own that throws while it takes the connection is reported (the `exceptions` log channel) and that connection is closed: nothing can be answered once the switch began, and the worker goes on serving.

When the worker drains (a reload, a stop, a recycle), every WebSocket session it holds is closed with `1001 Going Away`.

## Reference

```php
public function open (null|int $code = null, array $headers = [], int $watermark = 65_536, null|int|float $idleTimeout = null): Writer
```

Commits the response head immediately inside a live `Response::defer()` Fiber and returns a
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Writer` for incremental streaming with backpressure
(`$watermark >= 1`), optional producer-idle timeout (`$idleTimeout` in seconds; `null` or `0` =
disabled, exposed on `Writer::$idleTimeout`), and optional RFC 9113/9110 validated trailers on both
HTTP/2 and HTTP/1.1. Sets `public private(set) bool $committed = true` and stops the pre-head
`deferredTimeout` on live non-`HEAD` streams. Throws `LogicException` outside `defer()`, for
bodyless statuses (`204`, `304`), or when the response is already committed, sent, upgraded, or
handed off to SSE; throws `InvalidArgumentException` for `$watermark < 1`, negative/non-finite
`$idleTimeout`, informational (`1xx`), or invalid status codes; throws `Decoders\Bodies\Refusal`
(`503`) before committing bytes when the worker active-stream ceiling (`Response\Configs(maxStreams:)`)
or `memory_limit` headroom is reached.

```php
public function upgrade (Protocol $Protocol): self
```

Switches this request's connection to another protocol with `101 Switching Protocols` — `$Protocol` is a WebSocket endpoint (`Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade`), which implements `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Protocol`. Nothing is written by the call: the endpoint either accepts (the status becomes `101` and the switch happens when the response is emitted) or refuses (a normal response with its status and header fields). A request on an HTTP/2 stream or with a body is answered `400`, and a draining or recycling worker `503`, before the endpoint is asked. An accepted upgrade opens the request's lifecycle, as `defer()` does, so what observes it — the [AccessLog](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#accesslog) middleware, telemetry — records the outcome of the switch: `101`, none when the protocol fails to take the connection, or the `503` of a switch that no longer holds. Returns the Response, for chaining. Throws a `LogicException` when the Response is bound to no request (one you built yourself), was already upgraded, sent, streamed or deferred, already sent a `103` with `hint()`, or answers a request that already ended.
