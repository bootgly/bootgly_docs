# Response Resources

`Response Resources` are the canonical extension point for response helpers in
`HTTP_Server_CLI`. They keep the route flow on the `Response` object while moving body
formatting, view rendering or async bridges into named resources.

Built-in resources are available lazily on every response:

- `$Response->JSON` - sends JSON through the normal response sender.
- `$Response->JSONP` - sends JSONP through the normal response sender.
- `$Response->Plaintext` - sends plain text and sets the `text/plain` media type.
- `$Response->Pre` - formats debug output for preformatted HTML.
- `$Response->SSE` - opens a `text/event-stream` and pushes events; supports both timer-driven
  `open()` and deferred Fiber `stream()`. See the [SSE guide](/guide/sse/overview/).
- `$Response->Stream` - streams chunked binary/text payloads or newline-delimited JSON
  (`application/x-ndjson`) inside `Response::defer()` with backpressure and optional trailers.
- `$Response->View` - renders project views; worker-persistent `$layout` and `$shared` (`share()`) survive per-request resets and carry lazily into `Response::defer()` forks (for `'View'` and any custom-named `View` resource).

Project resources are registered once — through a `Response\Configs` handed to
`HTTP_Server_CLI->configure()` — and then accessed by name from the route, for example `$Response->Database` (async SQL), `$Response->KV`
(async Redis key-value), `$Response->Upstream` (an outbound HTTP call through the native
client embedded on the worker reactor) or `$Response->S3` (objects in the bucket of an S3 storage
disk, through that same client).

## Use built-in resources :updated="v1.7.0";

```php
return $Response->JSON->send([
   'status' => 'ok',
]);
```

```php
return $Response->Plaintext->send('Hello, World!');
```

```php
return $Response->View->render('welcome', [
   'title' => 'Welcome Page',
]);
```

> **Plaintext** sets the response media type through `Response->Header->type` (the default
> Content-Type) instead of writing a `Content-Type` header field. The response keeps `build()`'s
> empty-fields fast path and the raw wire-cache, so a constant plain-text route serializes its
> headers once and reuses them — no per-request header array, no validation regex. An explicit
> `Content-Type` set via `Header->set()` still wins when present.

> **View names** are restricted to `[A-Za-z0-9_/-]` — a `..` or `.` segment, a leading `/`, or a null byte is rejected with `403`. Use a plain name (optionally with `/` for subdirectories), without the `.template.php` suffix.

## Stream responses (`$Response->Stream`) :version="v1.6.0";

Use `$Response->Stream` inside `$Response->defer()` to send chunked bodies or NDJSON feeds
incrementally over both HTTP/1.1 (`Transfer-Encoding: chunked`) and HTTP/2 (`DATA` frames +
optional trailing `HEADERS`) while awaiting upstream I/O in the same Fiber.

### Stream raw chunks with trailers

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

$Router->route('/export', function (Request $Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Stream = $Response->Stream->open(
         type: 'text/plain; charset=utf-8',
         headers: ['Trailer' => 'X-Row-Count'],
         idleTimeout: 30,
      );

      // HEAD responses commit their header block and close immediately
      if ($Stream->closed) {
         return;
      }

      $rows = 0;
      foreach (['alpha', 'beta', 'gamma'] as $row) {
         if ($Stream->write("{$row}\n") === false) {
            return;
         }
         $rows++;
         $Response->sleep(0.05);
      }

      $Stream->close(['x-row-count' => (string) $rows]);
   });
}, [GET, HEAD]);
```

### Stream NDJSON (`emit()`)

`emit()` JSON-encodes each record into a single line followed by `\n` (clearing
`JSON_PRETTY_PRINT` and `JSON_PARTIAL_OUTPUT_ON_ERROR`) and auto-opens the stream as
`application/x-ndjson` (`Stream::NDJSON`) on the first record — encoding *before* opening so
a `JsonException` on record 1 still fails cleanly before committing `200 OK`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Stream;

$Router->route('/feed', function ($Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Stream = $Response->Stream->open(Stream::NDJSON);
      if ($Stream->closed) {
         return;
      }

      $Stream->emit(['id' => 1, 'status' => 'started']);
      $Response->sleep(0.1);
      $Stream->emit(['id' => 2, 'status' => 'done']);
      // Returning without calling close() auto-closes cleanly once
   });
}, GET);
```

- **Single-head guarantee.** Once `open()` (or the first `emit()`) commits the head, calling
  `$Response->send()`, `$Response->code()`, `$Response->defer()`, `$Response->View->render()`,
  `$Response->Stream->open()`, or `$Response->SSE->stream()` throws `LogicException`. If an
  exception escapes mid-stream, the server aborts cleanly (`RST_STREAM` on HTTP/2, connection
  close without `0\r\n\r\n` on HTTP/1.1) and never appends a `500` response into the body.
- **Backpressure & pressure-aware close.** `write()` and `emit()` park the Fiber at
  `$watermark` bytes until the peer drains. Under high worker connection utilization with
  kernel `SO_MEMINFO` active, HTTP/1.1 chunked streams announce `Connection: close` at the
  head and close after the terminal chunk without executing pipelined requests behind them.

### `Stream` Reference

```php
public const string NDJSON = 'application/x-ndjson';
```

Canonical media type used by `emit()` when auto-opening a response that has no `Content-Type`.

```php
public function open (
   null|string $type = null,
   null|int $code = null,
   array $headers = [],
   null|int|float $idleTimeout = null,
   int $watermark = 65_536
): static
```

Commits the streaming response head inside a live `Response::defer()` Fiber without settling
the generation. `null` `$type` preserves an already-set `Content-Type` or falls back to
`application/octet-stream`; empty, whitespace-only, or control-character media types throw
`InvalidArgumentException`. `null` `$code` preserves `$Response->code` (status must be
`>= 200`, excluding `204` and `304`). Throws `LogicException` outside a live deferral or
after head commit, and `Decoders\Bodies\Refusal` (`503`) before mutating headers when the
worker stream cap (`Response\Configs(maxStreams:)`) or `memory_limit` headroom is reached.

```php
public function write (string $chunk): bool
```

Writes one raw chunk, parking the deferred Fiber when pending output reaches `$watermark`.
Returns `false` once closed, aborted, or stalled; throws `LogicException` before `open()` or
outside the owning Fiber.

```php
public function emit (mixed $record, int $flags = 0): bool
```

JSON-encodes `$record` as a single NDJSON line (`JSON_THROW_ON_ERROR` always applied;
`JSON_PRETTY_PRINT` and `JSON_PARTIAL_OUTPUT_ON_ERROR` cleared), auto-opening with
`Stream::NDJSON` if needed, and writes it with backpressure.

```php
public function close (array $trailers = []): void
```

Closes the stream cleanly, emitting optional RFC-validated trailers (`END_STREAM` on HTTP/2
or chunked trailer block on HTTP/1.1). Idempotent after close.

```php
public function abort (Errors $Error = Errors::Cancel): void
```

Aborts an open stream without sending a clean terminator (`RST_STREAM($Error)` on HTTP/2, where
`$Error` is `Bootgly\WPI\Modules\HTTP2\Errors`; TCP close without `0\r\n\r\n` on HTTP/1.1).

```php
public private(set) bool $opened;
public private(set) bool $closed;
public private(set) int $written;
```

Live stream state (`$closed` reflects transport disconnects and idle timeouts immediately)
and cumulative payload bytes written.

## Register project resources

Register custom resources through the `Resources` field of `Response\Configs`. Each factory is a
`Closure(object): Response\Resource` that receives the current response context and returns a
`Response\Resource` instance — created lazily the first time the route reads the resource by name.

A resource name may not collide with a publicly readable property of the response (`Request`, `Header`, `Body`, `Resources`, `code`, …): the property would win every read, so `define()`, `load()` and `mount()` refuse such a name with an `InvalidArgumentException` at registration time. Names of private or protected properties, and of the response's static settings, stay free.

`Database` and `KV` ship a static `provide()` factory that encapsulates this wiring: it reads a
config scope from the project `configs/` directory, builds one database per worker — with the
connection pool that scope sizes — and wraps it. Pass the path of the project `configs/` directory,
with its trailing `/`, and register each resource in a single line:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database as DatabaseResource;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\KV as KVResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Database' => DatabaseResource::provide(__DIR__ . '/configs/'),
         'KV' => KVResource::provide(__DIR__ . '/configs/'),
      ]
   )
);
```

`Database::provide()` reads the `database` scope (`configs/database/database.Config.php` plus the
local `.env` files), builds one `SQL` database per worker — its pool holds up to `DB_POOL_MAX`
connections, `8` when the scope binds no `Pool->Max` — and wraps it. The resource is
created lazily the first time the route reads `$Response->Database`, so that read is where the
factory throws. A context that is not a `Response` throws
`Database response resource expects a Response context.` Every other refusal is one
`RuntimeException`,
`Enable DB_ENABLED=true in the database config scope and set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASS as needed.`,
whatever the cause: an `Enabled` node that does not hold the boolean `true` (`DB_ENABLED=false`,
no `Enabled` node, or one bound without `cast: Types::Boolean`, which leaves an environment
`true` as a string), or a scope that did not load (for example, no `database.Config.php`, a file
declaring another scope, a `.env` key outside the list `provide()` accepts, or a `configs` path
without its trailing `/`). Errors raised
while the scope loads keep their own exception: a value a `cast:` cannot parse (an empty
`DB_ENABLED=` throws `Invalid boolean config value.`) or a missing `required: true` key. The list
of accepted keys, and where `DB_SERVER_PUBLIC_KEY` can come from instead of a `.env` file, are in
**[Keys a `.env` file may set](/guide/database-dbal/overview/#keys-a-env-file-may-set)**.

The factory propagates `DatabaseConfig` validation. The driver selected by `DB_CONNECTION` must
have its canonical block (`Connections->PostgreSQL`, `Connections->MySQL` or
`Connections->SQLite`) in the scope. If it is absent, first access throws an
`InvalidArgumentException`, such as
`Database config is missing the selected connection scope: Connections->SQLite.` No ADI-default
endpoint or pooled `SQL` instance is created.

A factory is just a closure, so when you need full control over construction you can build and wrap
the resource yourself instead of calling `provide()`:

```php
use Bootgly\ADI\Databases\SQL;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database as DatabaseResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Database' => static function (object $Context): DatabaseResource {
            if ($Context instanceof Response === false) {
               throw new RuntimeException('Database response resource expects a Response context.');
            }

            static $Database = null;

            if ($Database instanceof SQL === false) {
               $Database = new SQL(['driver' => 'pgsql', 'host' => '127.0.0.1']);
            }

            return new DatabaseResource($Database);
         },
      ]
   )
);
```

## Await database work

`Database` is an async response resource. It adapts DBAL `Readiness` to
`$Response->wait()` so routes can await SQL work from inside `defer()`. Prefer Query Builder
for application queries; use raw SQL only when the builder is not the right fit.

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

enum Tables: string { case Users = 'users'; }
enum Columns: string { case Id = 'id'; case Name = 'name'; case Active = 'active'; }

return $Response->defer(function (Response $Response): void {
   $Database = $Response->Database;
   $Query = $Database
      ->table(Tables::Users)
      ->select(Columns::Id, Columns::Name)
      ->filter(Columns::Active, Operators::Equal, true);

   $Result = $Database->fetch($Query);

   $Response->JSON->send([
      'status' => 'ok',
      'rows' => $Result->rows,
   ]);
});
```

A wait that does not come back does not strand its connection. When the selector refuses it
(`Fiber I/O resource failed selector admission.` — see `headroom` in
[Connection limits](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#connection-limits)), a `defer()` timeout
interrupts it, or the client disconnects and the request Fiber is destroyed, the operations it
was waiting for are withdrawn locally — see `withdraw()` in
[Withdrawn operations](/manual/ADI/Database/Pool/overview/#withdrawn-operations) — and the pool takes their slot back instead of
leaving the connection busy forever. A statement the server already received keeps its session:
the connection goes back to the pool and the next operation on it drains the rest of that answer,
so a burst of client disconnects does not stall the pool for the statements' timeout. Only when a
session with work on the server has to be dropped — a batch half written, or a statement withdrawn
on a transaction's reserved connection — does its slot stay counted until the statement's own
deadline. The refusal or the `Timeout` still reaches your handler — unless the withdrawal itself
fails: its exception then propagates instead, with the original chained at the end of its
`getPrevious()` chain.

Because that session is kept, it is **reset** before it is lent again. The withdrawal taints it, and
the release that returns it to the pool — once no other request still reads on it — writes
`SELECT pg_advisory_unlock_all(); UNLISTEN *` (PostgreSQL) or `DO RELEASE_ALL_LOCKS()` (MySQL)
behind what the session still owes, so session-level advisory locks, `GET_LOCK` locks and `LISTEN`
registrations a withdrawn statement took do not outlive the client that disconnected. If the reset
cannot be written, the session is dropped instead. The reset also ends what a request that still
shared the session took at session level outside a transaction, so take such locks inside
`transact()`, whose connection is reserved. Session variables are **not** reset: `SET` /
`SET SESSION` stays on the pooled session handed to later requests, so prefer `SET LOCAL` or restore
the value explicitly. An operation queued behind a withdrawn statement waits for it; if it times out,
what it already sent may still run on the server, so its outcome is unknown.

## Await outside defer() :version="v1.6.0";

`Database` and `KV` await in two modes, and where the code runs selects one.

**Asynchronous** — inside the work `defer()` started, on the `Response` that work receives. The Fiber
parks on the socket and the worker answers other requests until the reply arrives:

```php
return $Response->defer(function (Response $Response): void {
   $users = $Response->Database->fetch('SELECT name FROM users')->rows;

   $Response->JSON->send($users);
});
```

**Synchronous** — anywhere else: a route that awaits with no `defer()`, a `Response` captured from
outside the work, work that already handed off to SSE or a nested `defer()`. The same calls return the
same results. The worker sleeps on the socket until the reply arrives, and answers no other request
meanwhile:

```php
$users = $Response->Database->fetch('SELECT name FROM users')->rows;

return $Response->JSON->send($users);
```

In the synchronous mode an operation fails at once with
`Database pool has no capacity for the operation.` when every connection of the pool is reserved by
other requests, by their transactions for instance: they go on only after this route returns, so none
would be freed while it waits. A `transact()` needs a connection of its own, so there it also fails when
every connection is merely in use, by a plain statement of another request. A slot the pool holds for a
withdrawn statement comes back at that statement's deadline, and is waited for.

### After the client left

What happens when a client disconnects while `Database` or `KV` is awaiting depends on whether
eviction is opted in (`Response\Configs(deferredEviction: true)` or `defer(..., evict: true)`):

**Default in 1.x (`deferredEviction: false`).** The Fiber of the work is destroyed: no `catch`
runs, only the pending `finally` blocks do (see
[When the client leaves](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#when-the-client-leaves)). What
such a block awaits through `Database` or `KV` runs in the synchronous mode — an audit row, for
instance:

```php
return $Response->defer(function (Response $Response): void {
   $done = false;

   try {
      $report = $Response->Database->fetch('SELECT build_report() AS report')->rows;
      $done = true;
      $Response->JSON->send($report);
   }
   finally {
      if ($done === false) {
         $Response->Database->fetch('INSERT INTO audits (event) VALUES ($1)', ['not delivered']);
      }
   }
});
```

- The operation the work was waiting for is withdrawn. A statement already sent may still run on the server,
  so its outcome is unknown.
- The worker answers no other request during that synchronous wait, so keep it short. The pool may lend the
  block the very session that still answers the withdrawn statement: the wait then includes the rest of it.
- When the client left during a statement of `transact()` (or during a pause inside it), that transaction
  can only be rolled back: `commit()` is refused even if the work catches an error from its own cleanup. A
  statement asked of it while the one left in flight is still active fails immediately with
  `SQL transaction operation is still active.`; write the audit row outside `transact()`. A loop that
  retries it ends: after 1,000 of those refusals each new one waits a millisecond for the statement in flight,
  and the loop goes on when that statement ends.

**Opt-in eviction (`deferredEviction: true` / `evict: true`).** The parked `Database`, `KV`,
`HTTP` or `S3` wait throws one `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction` (`extends Error`)
instead of destroying the Fiber right away, and gives the work's `finally` blocks `Evictions::$grace`
(10 seconds by default) to finish their awaits **asynchronously** while the worker keeps serving
other requests:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction;

return $Response->defer(function (Response $Response): void {
   $done = false;

   try {
      $report = $Response->Database->fetch('SELECT build_report() AS report')->rows;
      $done = true;
      $Response->JSON->send($report);
   }
   catch (Eviction $Eviction) {
      // Always rethrow Eviction before any broad catch (Throwable)
      throw $Eviction;
   }
   finally {
      if ($done === false) {
         // Awaits asynchronously inside the grace window — other clients are served meanwhile
         $Response->Database->fetch('INSERT INTO audits (event) VALUES ($1)', ['not delivered']);
      }
   }
}, evict: true);
```

- **Retry loops stop immediately.** Because `Eviction` extends `Error`, a `catch (RuntimeException)`
  retry loop around `transact()` exits right away — including when the client leaves while the
  `ROLLBACK` of a failed attempt is in flight (`Eviction::getPrevious()` preserves the prior
  failure, and the adopter finishes the rollback).
- **Listeners that await.** If an `Executed`, `Failed` or `Connected` listener is awaiting inside
  the work's Fiber when the client leaves, the listener finishes first and the postponed `Eviction`
  is delivered before the next resource operation starts (`transact()` entry before `BEGIN`,
  `query()`, `await()`, `drain()`, or before `HTTP` / `S3` dispatches outbound I/O), as well as at
  the next `Response::wait()` or `Response::sleep()`.
- **HTTP and S3 in `finally`.** Unlike default mode, `HTTP` and `S3` remain usable asynchronously
  inside `finally` during the grace window.

## Database methods

```php
provide (string $configs): Closure
```

Static factory. Reads the `database` scope from the given project `configs/` directory and returns a
lazy `Closure(object): Database` for `Response\Configs(Resources:)`. Builds one `SQL` database per worker,
whose pool holds up to `DB_POOL_MAX` connections, `8` when the scope binds none. The
closure throws `RuntimeException` when the context is not a `Response`, and the
`Enable DB_ENABLED=true…` `RuntimeException` when the scope does not load or its `Enabled` is not
the boolean `true` (see [Register project resources](#register-project-resources)); configuration
errors (`DatabaseConfig`, a failed `cast:`, a missing `required: true` key) propagate unchanged.

```php
table (BackedEnum|Stringable|Builder|Query $Table, null|BackedEnum|Stringable $Alias = null): Builder
```

Starts a SQL query builder for one table through the wrapped database.

```php
query (string|Builder|Query $query, array $parameters = [], null|object $Scope = null): Operation
```

Creates a SQL operation, waits until it finishes and returns the `Operation`. Use it when you
want to inspect `error`, `Result`, pool state or protocol details yourself.

```php
fetch (string|Builder|Query $query, array $parameters = [], null|object $Scope = null): Result
```

Creates a SQL operation, waits until it finishes and returns `Result`. If the operation fails,
it throws `RuntimeException`.

```php
await (Operation $Operation): Operation
drain (array $Operations): array
```

Await one operation or a group of operations created elsewhere, for example by the wrapped
`SQL` instance. Outside `defer()` the wait is synchronous (see
[Await outside `defer()`](#await-outside-defer)).

```php
transact (callable $work): mixed
```

Begins a SQL transaction, waits for `BEGIN`, runs the callback, commits on success and rolls
back when the callback throws.

It ends the transaction, not one level of it. A callback is free to nest with
`$Transaction->begin()` and leave the nested level open; `transact()` then keeps committing —
or rolling back — until nothing is left open, so the outer transaction is always finished and
its pinned connection always returned. A single teardown would only have released the
innermost savepoint, leaving the transaction open on a connection nothing hands back.

The callback receives `($Transaction, $Database)`, and **that second argument is this resource
speaking for the transaction**: while the callback runs, `query()`, `fetch()`, `map()` and
`paginate()` all run inside the transaction, on the connection it pinned.

```php
$Response->Database->transact(function ($Transaction, $Database) {
   $Database->query('INSERT INTO orders (total) VALUES ($1)', [99]);

   // Reads the row above: same transaction, same connection.
   return $Database->fetch('SELECT sum(total) AS due FROM orders')->rows;
});
```

That routing is what makes the unit of work whole. Dispatching to the pool instead would ask
for a *different* connection: with capacity to spare the query would run outside the
transaction — seeing none of its writes and covered by none of its rollback — and with a
single-connection pool it would wait for the connection the caller is itself holding.

A `transact()` inside another `transact()` is a nested level of the same transaction, opened as
a savepoint. It is released when the inner callback returns, so its writes are still the outer
transaction's to commit or roll back — an inner unit that returned successfully is still
discarded if the outer one fails.

A transaction is a **serial** surface: it carries one operation at a time. Issue the next query
after awaiting the previous one, and keep `drain()` for groups created on the pool.

If the request Fiber is destroyed or receives a `Response\Eviction` mid-transaction — the client
left, or the request was evicted — the outermost `transact()` never commits a half-done unit of work
(even if the callback caught an error from its own cleanup) and hands the transaction to an adopter,
a detached Fiber scheduled on the worker reactor the way deferred responses are. The adopter drives to completion whatever the request left in flight on
the pinned connection — its `BEGIN`, a statement, a savepoint or the final `COMMIT`, results
discarded — and then, if the transaction is still open, runs the top-level `ROLLBACK` of
`Transaction::abort()` on that same session. The session survives and keeps its slot, and the
connection reservation is released only when that teardown answers, so the connection is never
lent with the transaction open — and the release that ends the reservation is the one that writes
the session reset described above, since the adoption marks the session for it. The same holds
when the Fiber is destroyed or evicted during the final `COMMIT` or during the rollback of a failed
work (in opt-in mode the rollback throws `Eviction` with the original failure as `getPrevious()` so
retry loops stop at once), and when the work's own unwinding throws while it is destroyed. The
adoption is bounded by each operation's own deadline: an expired one fails, which ends it — the pool
drops that session and the server rolls back what it still held.

When nothing can adopt the transaction — no worker reactor (synchronous usage), a `BEGIN` that never
reached the server, or an adopter or a readiness wait the reactor refuses — the previous behaviour
applies: what the request left in flight is withdrawn, then the `ROLLBACK` of
`Transaction::abort()` is withdrawn before it reaches the wire, the session is severed, the server
rolls back and the connection reservation is released.

A wait that comes back with an error inside the work — a selector refusal, a `defer()` timeout — is
not adopted: it withdraws its statement, which severs the reserved session, and its error reaches
the work like anywhere else.

The final `COMMIT` carries a risk of its own. When the wait for it does not come back because of a
`defer()` timeout or a selector refusal, that `COMMIT` is withdrawn and its session severed like any
other teardown. A `COMMIT` that never reached the server ends in a server-side rollback, but one
that already reached it may have committed. `transact()` only reports that it
failed (the `Timeout` or the refusal reaches your handler), so do not retry the unit of work
blindly: check whether its writes landed, or make it idempotent. A Fiber destroyed while the
`COMMIT` waits is adopted instead: the `COMMIT` is driven to its answer on its own session, and
nobody reads whether it committed — a client that retries after its disconnect should make the unit
of work idempotent too.

## Register the KV resource

`KV` adapts the async key-value database to the response scheduler the same way `Database`
adapts SQL. It wraps the `KV` facade of **[KV database](/manual/ADI/Databases/KV/overview/)**
(Redis): commands, replies and limits are the facade's, while the resource parks the response Fiber
where the facade's own `await()` would block the worker. Register it once, by name:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\KV as KVResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'KV' => KVResource::provide(__DIR__ . '/configs/'),
      ]
   )
);
```

`KV::provide()` reads the `kv` scope and builds one `KV` database per worker. Its pool holds up to
`KV_POOL_MAX` connections: `1` in the scope below, so the commands of every request the worker
serves pipeline on one connection, and `8` when the scope binds no `Pool->Max`. A command takes an
idle connection, or opens one while the pool is below that size, and is pipelined behind the
commands of a busy connection only once the pool is full.

Declare the `kv` scope in `configs/kv/kv.Config.php`. Each node binds an env key with a default, so
the connection is configurable through the environment without touching code:

```php
use Bootgly\ADI\Database\Config as ADIConfig;
use Bootgly\API\Environment\Configs\Config;
use Bootgly\API\Environment\Configs\Config\Types;

return new Config(scope: 'kv')
   ->Enabled->bind(key: 'KV_ENABLED', default: true, cast: Types::Boolean)
   ->Driver->bind(key: 'KV_DRIVER', default: 'redis')
   ->Host->bind(key: 'KV_HOST', default: '127.0.0.1')
   ->Port->bind(key: 'KV_PORT', default: 6379, cast: Types::Integer)
   ->Database->bind(key: 'KV_DATABASE', default: '0')
   ->Password->bind(key: 'KV_PASS', default: '')
   ->Timeout->bind(key: 'KV_TIMEOUT', default: 30.0, cast: Types::Float)
   ->Secure
      ->Mode->bind(key: 'KV_SSLMODE', default: ADIConfig::SECURE_DISABLE)
      ->Verify->bind(key: 'KV_SSLVERIFY', default: null, cast: Types::Boolean)
      ->Peer->bind(key: 'KV_SSLPEER', default: null)
      ->CAFile->bind(key: 'KV_SSLCAFILE', default: null)
      ->up()
   ->Pool
      ->Min->bind(key: 'KV_POOL_MIN', default: 0, cast: Types::Integer)
      ->Max->bind(key: 'KV_POOL_MAX', default: 1, cast: Types::Integer);
```

`KV::provide()` allow-lists all keys shown above, and a node you leave out takes the database
defaults — port `5432` and `prefer` among them (see
**[Configure from the kv scope](/manual/ADI/Databases/KV/overview/#configure-from-the-kv-scope)**).
For a remote Redis deployment, set `KV_SSLMODE=verify-full` — it verifies the certificate chain and
the peer name by itself; `KV_SSLVERIFY=true` is how `prefer`/`require` opt into verification — and
provide `KV_SSLPEER`/`KV_SSLCAFILE` when using an internal CA (a `KV_SSLCAFILE` under `prefer` or
`require` without `KV_SSLVERIFY=true` is refused at config time; under `disable`, this sample's
default, it is ignored and the connection stays plaintext, so set `KV_SSLMODE` with it). Strict
modes (`require`, `verify-ca`, `verify-full`) complete TLS before `AUTH`, `SELECT` or an application
command is created on the wire. `prefer` attempts TLS first and reconnects in plaintext only when
the peer **explicitly** refuses it (resets or closes the connection during the TLS handshake, or
answers non-TLS bytes) — never on a certificate failure when verification is on, and never on
silence: a peer that has not answered within the handshake budget (1 s, or half `KV_TIMEOUT` when
that is shorter) fails the command naming `disable`, because a plaintext Redis never answers a
ClientHello and cannot be told from a TLS server that is merely late. The budget is `prefer`'s alone
— the strict modes wait for the ServerHello until `KV_TIMEOUT`. A plaintext Redis is therefore
declared with `KV_SSLMODE=disable` — the default of this config — rather than discovered, and pays
no handshake budget at all. With `KV_SSLCAFILE` unset, OpenSSL's default trust store applies
(`openssl.cafile`, `SSL_CERT_FILE`/`SSL_CERT_DIR`), so set it whenever the CA is private. Keep
`KV_PASS` in the process environment or a runtime secret, never in a committed `.env`.

`KV::provide()` itself reads nothing: it returns the factory, and the resource is created lazily
the first time the route reads `$Response->KV`, so that read is where the factory throws. A context
that is not a `Response` throws `KV response resource expects a Response context.` Every other
refusal is one `RuntimeException`,
`Enable KV_ENABLED=true in the kv config scope and set KV_HOST and KV_PORT as needed.`, whatever the
cause: an `Enabled` node that does not hold the boolean `true` (`KV_ENABLED=false`, no `Enabled`
node, or one bound without `cast: Types::Boolean`, which leaves a `true` read from the environment
or a `.env` file as a string), or a scope that did not load (for example, no `kv.Config.php`, a file
declaring another scope, a `.env` key outside the list above, or a `configs` path without its
trailing `/`). The check runs again on every request until it passes, so a disabled scope fails
each request that reads `$Response->KV`. Errors raised while the scope loads or converts keep their
own exception: an `InvalidArgumentException` for a value a `cast:` cannot parse (an empty
`KV_ENABLED=` throws `Invalid boolean config value.`) or an unsupported driver (`KV_DRIVER=memcached`
throws `Unsupported KV driver: memcached.`), and a `RuntimeException` for a missing
`required: true` key (`Required config value is missing: KV_HOST`).

## Await key-value work

`KV` parks the response Fiber on the Redis connection readiness instead of blocking the
worker loop. The simplest path is `fetch()`, which issues one command, awaits it and returns
the reply (throwing `RuntimeException` when the command fails):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $KV = $Response->KV;

   $KV->fetch('SET', ['bootgly:demo', 'async-kv']);

   $Response->JSON->send([
      'status' => 'ok',
      'value' => $KV->fetch('GET', ['bootgly:demo']),
   ]);
});
```

Each `fetch()` is a full round-trip. To overlap several commands, issue them with `command()`
— on a ready connection it writes the command at once and returns, so the commands that follow
overlap it — and `drain()` the group in one pass:

```php
return $Response->defer(function (Response $Response): void {
   $KV = $Response->KV;
   $Operations = [];

   for ($i = 0; $i < 8; $i++) {
      $Operations[] = $KV->command('GET', ['bootgly:demo']);
   }

   $values = [];
   foreach ($KV->drain($Operations) as $Operation) {
      $values[] = $Operation->error ?? $Operation->response;
   }

   $Response->JSON->send([
      'status' => 'ok',
      'values' => $values,
   ]);
});
```

Against a local Redis, 8 reads through `drain()` took about a third of the time of 8 sequential
`fetch()` calls, because their round-trips overlap instead of running one at a time.

Inside `defer()` these waits are asynchronous: the worker answers other requests during a 1-second
`BLPOP`. On the synchronous route path `fetch()`, `await()` and `drain()` return the same replies, and
the worker answers no other request during that second. See
[Await outside `defer()`](#await-outside-defer).

A command that fails makes `fetch()` throw a `RuntimeException` with its `error`, whatever the
cause: a Redis error reply (`ERR value is not an integer or out of range`), its deadline
(`Database operation timed out after 30 seconds.` — `KV_TIMEOUT` bounds each command), a lost
transport or a withdrawal. `command()`, `await()` and `drain()` do not throw for a failed command:
read `$Operation->error`, as the loop above does. An error reply fails only its own command; the
connection, and the commands pipelined with it, carry on.

On a lost transport the driver always drops the session, whatever the pool size. A connection Redis
closed while it was idle — its `timeout`, a restart — is
[replaced before it is lent](/manual/ADI/Database/Pool/overview/#sessions-the-server-ended). A peer
close with commands on it — a restart, a failover, a proxy drop — fails the command in flight and every
command pipelined behind it on that connection with `Redis socket closed.` — or
`Redis socket write failed.` when a write notices the close first —, fails a command not written
yet with `Redis connection was torn down before the command was sent.`, and takes the connection
out of the pool; the next command opens a fresh one. The failure is therefore transient:
the commands in flight when the transport died are lost and must be retried by the caller, but the
worker's KV keeps working.

Commands are not pinned to a connection: consecutive commands of one request can run on different
connections of the pool, and on a single connection every request of the worker pipelines behind
the others. A blocking command (`BLPOP`, `XREAD BLOCK`, `WAIT`) holds every command queued behind it
until it returns — three 1-second `BLPOP`s took 3 s on one connection, 1 s with `Pool->Max` unbound.
A command that changes its connection reaches whoever shares it: another request's `GET` sent
between your `MULTI` and `EXEC` answers `QUEUED` and runs inside your transaction, and with more
connections your `EXEC` can land on one that never saw the `MULTI` (`ERR EXEC without MULTI`); a
`SELECT` switches the database of the commands behind it; a `SUBSCRIBE` leaves the connection
subscribed — over RESP2, the default, it then refuses ordinary commands, so on the sample's single
connection every later `GET` or `SET` of the worker fails — and one to several channels hands its
extra confirmations to the commands behind it as replies. Never send `SUBSCRIBE`, `PSUBSCRIBE`,
`SSUBSCRIBE` or `MONITOR` through the resource. Run an atomic multi-step update as one `EVAL`
script, and see **[KV database](/manual/ADI/Databases/KV/overview/)** for the facade's limits.

## KV withdrawal and cleanup

When a wait of `fetch()`, `await()` or `drain()` does not come back — refused by the selector,
interrupted by a `defer()` timeout, or ended by the client disconnecting — it withdraws what it was
waiting for. On an exception only the awaited commands go, and the exception still reaches your
handler, which can catch it and keep using the others (if the withdrawal itself fails, its
exception propagates instead, with the original at the end of its `getPrevious()` chain). When the
request Fiber is destroyed while parked in one of these waits, every unfinished command it issued
through this resource is withdrawn too.

Before withdrawing, the resource gives each command already waiting for its reply one
non-blocking read: one whose reply has already arrived is finished by it, with that reply, and its
connection stays up. The rest fail with `Database operation was withdrawn: its caller stopped waiting.` and free their
pool slot. A withdrawn command already on the wire closes its session unless a command that is not
being withdrawn still reads on that connection, and one still being written or dialed always
closes it: the connection is not handed back open, and the next command dials it again (plus TLS,
`AUTH` and `SELECT` when configured). A command withdrawn while still waiting for a connection was
never sent and never runs; one already sent may have run on the server although it fails as
withdrawn.

Commands nobody awaits are covered as well. When a deferred job ends, the response cleans the
job's own resources and keeps them mounted — `Resources::release()` calls `clean()` on every
instance the job built from a registered definition, this one included — so a stream the job
opened, such as SSE, stays reachable through the response. This resource's `clean()` treats every
unfinished command issued through it the same way: one you never awaited, one left behind by an
uncaught exception, one issued by a Fiber destroyed while parked on another wait (a database
query, for example), or one issued outside any Fiber. Await every command whose effect you rely on.

Await a command through the resource that issued it. Handing the `Operation` to another deferred
job — a nested `defer()`, for example — and awaiting it there is unsupported: when the issuing job
ends, its resource withdraws the command even while that other job is still waiting for it, and
unless its reply has already arrived the command fails as withdrawn instead of delivering it.

The same goes for the synchronous handler and its `defer()`. `$Response->KV` in the handler and
`$Response->KV` inside `defer()` are different instances: the deferral runs on a clone of the
response, which builds its own. The handler's instance stays on the worker's response until the
worker's next request resets it, and that reset withdraws a command issued before `defer()` that
has no reply yet, even while the deferral waits for it. The next request can come from any client,
so this fails under load while it passes with a single client in development. Issue the command
inside the deferral:

```php
// ❌ issued by the handler's instance, awaited by the deferral's
$Operation = $Response->KV->command('SET', ['bootgly:demo', 'async-kv']);

return $Response->defer(function (Response $Response) use ($Operation): void {
   $Response->KV->await($Operation);
});
```

```php
// ✅ issued and awaited inside the deferral
return $Response->defer(function (Response $Response): void {
   $Response->KV->fetch('SET', ['bootgly:demo', 'async-kv']);
});
```

Only definition-backed instances, such as the one `KV::provide()` registers, are cleaned per job.
An instance you mount yourself — `$Response->mount()`, which calls `Resources::set()`, with no
definition registered — is carried into every response clone and shared across contexts, so it is
not cleaned when a job ends: its unfinished commands are withdrawn only by a wait that does not
come back, or when the instance itself is destroyed.

## KV methods

```php
provide (string $configs): Closure
```

Static factory. Reads nothing itself: it returns a lazy `Closure(object): KV` for
`Response\Configs(Resources:)`, which builds one `KV` database per worker from the `kv` scope of the
given project `configs/` directory — a path that ends with `/` — with a pool of up to `KV_POOL_MAX`
connections, `8` when the scope binds none, and a new resource around it for each response. The
closure throws `RuntimeException` when the context is not a `Response`, and the
`Enable KV_ENABLED=true…` `RuntimeException` when the scope does not load or its `Enabled` is not
the boolean `true` (see [Register the KV resource](#register-the-kv-resource)); errors raised while
the scope loads or converts (a failed `cast:`, an unsupported `KV_DRIVER`, a missing
`required: true` key) propagate unchanged.

```php
command (string $command, array $arguments = []): Operation
```

Creates one command and advances it once, without awaiting it. On a ready connection — an idle one,
or, once the pool is full, a busy one it is pipelined on — that writes the command at once. One
that opens its own connection is written when it is advanced again; one parked in `pending` — no
connection can take it, such as a full pool whose connections are all still being opened — is
written once something advances it: the release that promotes it, or its await. Issue several, then
pass them to `drain()` to overlap their round-trips.

```php
fetch (string $command, array $arguments = []): mixed
```

Creates one command, awaits it and returns its decoded reply. Throws `RuntimeException` with the
command's `error` when it fails, whatever the cause: a Redis error reply, its timeout, a lost
transport or a withdrawal.

```php
await (Operation $Operation): Operation
```

Parks the response Fiber on the operation's readiness until it finishes, and returns it; outside
`defer()` the wait is synchronous (see [Await outside `defer()`](#await-outside-defer)). A failed
command does not throw: read `$Operation->error`. Throws `RuntimeException`
(`KV response resource is not bound.`) when the instance was never attached to a response and has
to wait.

```php
drain (array $Operations): array
```

Awaits a group of operations and returns it, keys kept, once every one has finished. Each pass
advances every unfinished operation, then re-scans the whole group — pipelined replies arrive in
order, so advancing a later command can finish earlier ones — and parks on the readiness of the
first one still unfinished. Like `await()`, it does not throw for a failed command, and throws
`KV response resource is not bound.` when the instance was never attached to a response and has to
wait.

```php
__construct (KVDatabase $KV)
```

Wraps a `Bootgly\ADI\Databases\KV` facade (imported as `KVDatabase`). `provide()` calls it. An
instance you build yourself can wait only once it is attached to a response — returned by a
`Response\Configs(Resources:)` factory, or mounted with `$Response->mount()` (see
[KV withdrawal and cleanup](#kv-withdrawal-and-cleanup) for how the two differ).

```php
public KVDatabase $KV
```

The wrapped facade — with `provide()`, the one per worker that every response shares. It is the way
to the pool (`$Response->KV->KV->Pool`) and to what the resource does not expose. Do not call its
`await()` in a route: it blocks the worker until the reply arrives.

```php
schedule (Closure $Wait): static
```

Binds the response wait bridge. The framework calls it when the resource is attached to a
response.

```php
clean (): void
```

Hands back the commands this instance issued and left unfinished: one whose reply has already
arrived is finished by one non-blocking read, the rest are withdrawn. The response calls it when a
deferred job ends, and the instance when it is destroyed.

## Register the HTTP resource

`HTTP` is the outbound leg of the same idea. It wraps one native `HTTP_Client_CLI` embedded on
the worker reactor, so a route can call another service from inside `defer()` while the worker
keeps serving its other connections. Register it once, by name:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\HTTP;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Upstream' => static fn (object $Context): HTTP => new HTTP(
            host: 'api.example.com',
            secure: [],
         ),
      ]
   )
);
```

`secure: []` enables TLS with the defaults: `peer_name` is filled from `host` for hostname
verification, and `h2,http/1.1` is offered through ALPN. The port follows the scheme — `null`
means `80`, or `443` when `secure` is set — so pass it only when the upstream listens elsewhere:

```php
'Upstream' => static fn (object $Context): HTTP => new HTTP(
   host: '127.0.0.1',
   port: 8080,
),
```

`secure` is a stream context option array, so verifying the upstream certificate against a
specific CA bundle is one key:

```php
'Secure' => static fn (object $Context): HTTP => new HTTP(
   host: 'internal.example.com',
   secure: ['cafile' => __DIR__ . '/certificates/ca.pem'],
),
```

`pool` bounds how many connections one deferral may hold at the same time. The default is
`['min' => 0, 'max' => 1]` — a single connection — so raise `max` when one deferral fires
concurrent legs over HTTP/1.1:

```php
'Mirror' => static fn (object $Context): HTTP => new HTTP(
   host: '127.0.0.1',
   port: 8080,
   pool: ['min' => 0, 'max' => 2],
),
```

Every upstream response is capped at 16 MiB by default — a single answer from the upstream (or from
any redirect target it sends you to) cannot grow past it. An answer past the cap reaches your handler as
`code` `0` with `status` `'Response Too Large'`. Set `maxResponseBytes` to size it for the upstream
you trust:

```php
'Reports' => static fn (object $Context): HTTP => new HTTP(
   host: 'reports.example.com',
   secure: [],
   maxResponseBytes: 64 * 1024 * 1024,
),
```

The factory runs lazily in the worker, the first time a deferral reads the name — and it runs
again for the next deferral. Each one therefore gets its own `HTTP` instance with its own fresh
embedded client, adopted onto the worker reactor; never a shared prototype whose pool, connection
registry and hooks would leak across deferrals. Constructing an `HTTP` outside the server reactor
throws `RuntimeException`:
`HTTP response resource requires the HTTP server reactor — construct it from a Response\Configs(Resources:) factory.`

## Call an upstream over HTTP

Inside `defer()` the call is one line. `request()` parks the deferred Fiber until the upstream
answers, then returns the client's `Request\Response` — `code`, `status`, `headers` and `body`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream->request(method: 'GET', URI: '/users/1');

   $Response->JSON->send([
      'code' => $Upstream->code,
      'body' => $Upstream->body,
   ]);
});
```

To overlap several legs, open a batch first. In batch mode `request()` queues and returns
immediately, and the `Response` objects it handed back are filled later, by `drain()`:

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;

   $Upstream->batch();
   $Profile = $Upstream->request(method: 'GET', URI: '/profile');
   $Orders = $Upstream->request(method: 'GET', URI: '/orders');
   $Upstream->drain();

   $Response->JSON->send([
      'profile' => $Profile->body,
      'orders' => $Orders->body,
   ]);
});
```

Two resources are two embedded clients on the one adopted reactor, so their batches interleave:
each `drain()` settles only the legs its own client issued, in whatever order you drain them.

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;
   $Mirror = $Response->Mirror;

   $Upstream->batch();
   $A = $Upstream->request(method: 'GET', URI: '/delay');
   $B = $Upstream->request(method: 'GET', URI: '/fast');
   $Mirror->batch();
   $C = $Mirror->request(method: 'GET', URI: '/fast');

   $Mirror->drain();
   $Upstream->drain();

   $Response->JSON->send([
      'codes' => [$A->code, $B->code, $C->code],
   ]);
});
```

Failures do not throw — they arrive as a completed `Response` with `code` `0` and a named
`status`: `Timeout`, `Cancelled`, `Connection Failed`, `Connection Lost`, `Connection Closed`,
`Truncated Response`, `Response Too Large`, `Response Header Fields Too Large`,
`Invalid Response`, `Redirect Failed`, `Redirect Refused`, `Too Many Redirects`, `Insecure Redirect` or `Invalid Chunked Encoding`. A route that reads `code` alone already treats every one of them as
"no answer"; read `status` when the reason matters.

You can also stream upstream responses and requests inside `defer()` using `on(Request\Events::Receive|Send, ..., null|string $key)` / `forget()`, passing a `Generator` directly in `$body`, and setting `idleTimeout:` on the constructor (or `$Upstream->Client->idleTimeout`) — callbacks execute strictly on the caller's deferred Fiber, never inside a reactor callback (see [Streaming Bodies, Trailers & Per-Call Cancel](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#streaming-bodies-trailers--per-call-cancel)). To make another outbound request from inside a streaming callback, use a second registered `HTTP` resource — re-entering the same resource throws `LogicException` before dispatch. Use `cancel($Upstream)` to cancel one active call without disturbing sibling batched legs.

Redirects stay on the upstream. The resource's client comes pinned to the scheme, host and port
you constructed it with: a same-origin redirect is followed, and a hop anywhere else fails the leg
with `code` `0` and status `Redirect Refused` before anything is sent there — an upstream cannot
bounce the worker's requests, with their API keys and bodies, to a service the worker can reach.
When an upstream legitimately redirects elsewhere — a CDN, a file host — replace the policy in the
factory:

```php
'Upstream' => static function (object $Context): HTTP {
   $HTTP = new HTTP(host: 'api.example.com', secure: []);
   // ! One more trusted destination, over TLS only
   $HTTP->Client->Redirection = static fn (string $host, int $port, bool $secure): bool =>
      $secure && ($host === 'api.example.com' || $host === 'files.example.com');

   return $HTTP;
},
```

`$HTTP->Client->Redirection = null` follows any http(s) target. Either way, a hop to another
origin carries only the client's `crossOriginHeaders` — never `Authorization`, cookies or API keys
(see [Redirect Handling](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#redirect-handling)). Inside `batch()`
the pin refuses the same hops; a same-origin hop that needs another connection comes back as the
final 3xx, since a batch never re-dials.

Every leg of the exchange parks the deferred Fiber instead of pumping a private event loop: the
wait for the response, the lookup of the upstream's name (through
[`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/)), the dial that opens the connection, and the
TLS handshake. The worker keeps serving its other connections throughout, and a slow nameserver or
an unreachable upstream costs it nothing but a query and the dialing socket. The client dials the
name's addresses in turn and still checks TLS against the name — see
[Dialing a name](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#dialing-a-name). The two deadlines split
accordingly: `connectTimeout` alone bounds the lookup, the dial **and** the handshake, while
`timeout` arms only the response window, after the connection is up.
`connectTimeout: 0` means no connect deadline at all — a peer that accepts TCP but never
negotiates keeps the Fiber and its socket parked until the deferral's own generation is cancelled.

## HTTP ownership and lifecycle

The first `on()`, `forget()`, `request()`, `cancel()`, `batch()` or `drain()` claims the running deferred context — the Fiber
`$Response->defer()` created — and the resource is that context's until the deferral settles.
Every other case is refused with `LogicException`, before the client is touched: no dial, no
queue, no timer.

- Outside `defer()`, or in a Fiber that is not a live deferred context — no generation token, or
  one that already settled, such as after handing off to SSE or into a nested `defer()`:
  `HTTP response resource must be used inside a live deferred context — call it from defer(), before handing off to SSE or a nested defer().`
- While another deferred context owns it:
  `HTTP response resource is owned by another deferred context.`
- When the resource's attach was refused because a context still owned it — a carried instance
  pulled across contexts:
  `HTTP response resource was attached to another response while owned — a carried instance cannot serve interleaved deferred contexts; register it as a Response\Configs(Resources:) factory instead.`

Release runs when the deferral's generation settles, and every way of settling runs it: normal
completion, and the peer leaving mid-wait. Under the default mode (`deferredEviction: false`),
cancellation destroys the Fiber without resuming it; the resource releases the client at once —
`abort()` abandons every queued, in-flight and retrying request and closes every connection,
pooled keep-alive ones included, and `unpark()` retires a parked drain episode whose Fiber will
not resume. Under opt-in eviction (`deferredEviction: true` / `evict: true`), `Eviction` aborts
any in-flight call on the client before unwinding so `finally` sees a clean client and may
re-claim `HTTP` on the grace generation; release then runs when that grace generation finishes or
expires. The consequence is deliberate: **no upstream connection is reused across deferrals**.
Every deferral dials afresh, and pays one parked dial for it.

`Client` is the knob surface, not a request path. Every knob the constructor does not cover is
set on it, before the first call:

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;
   $Upstream->Client->retryOn = [429, 503];

   $Reply = $Upstream->request(method: 'GET', URI: '/quota');

   $Response->JSON->send(['code' => $Reply->code]);
});
```

Never send through `Client`: only `on()`, `forget()`, `request()`, `cancel()`, `batch()` and `drain()` claim the deferred
context, and only that claim releases the client when the deferral settles.

An instance can also be carried by hand — `$Response->mount(new HTTP(host: 'api.example.com', secure: []))`,
with no definition registered. That works sequentially, but the same object is then re-attached by
every `Response` clone (`defer()` forks the resources of the clone it works on), and a wait bridge
is only accepted while no context owns the resource — so a second, interleaved context is refused
at its first claim. Prefer the factory: a definition-backed resource is rebuilt per deferral and
never crosses contexts.

## HTTP methods

```php
__construct (string $host, null|int $port = null, null|array $secure = null, null|array $pool = null, int|float $timeout = 30, int|float $connectTimeout = 30, int $maxRedirects = 10, int $maxRetries = 0, null|bool $enableHTTP2 = null, null|int $maxResponseBytes = null, int|float $idleTimeout = 0, null|Guard $Guard = null)
```

Builds the resource and the fresh `HTTP_Client_CLI` it embeds on the worker reactor. `$host` is
the upstream host; `$port` defaults to `80`, or `443` when `secure` is set; `$secure` carries TLS
stream context options (`[]` enables TLS with the defaults); `$pool` bounds the connection pool
inside one deferral (`['min' => N, 'max' => N]`); `$timeout` is the response timeout in seconds
(`0` = no timeout); `$connectTimeout` is the connection timeout per dial attempt and alone bounds
the name's lookup, the dial **and** the TLS handshake (`0` = no timeout); `$maxRedirects` caps redirect following,
which stays within the upstream origin (`0` = disabled); `$maxRetries` caps retries on connection/timeout failure (`0` = disabled); `$enableHTTP2` selects HTTP/2 negotiation (`null` = ALPN when secure; `true` = also h2c;
`false` = never); `$maxResponseBytes` caps the raw bytes of each upstream response (`null` = the
client's default, 16 MiB; `0` = unbounded); `$idleTimeout` bounds peer silence in seconds (`0` = disabled); and `$Guard` attaches an optional `HTTP_Client_CLI\Guard` outbound SSRF & per-hop redirect policy to the embedded client (keeping `pin()` active unless `$Client->Redirection` is replaced). Throws `RuntimeException` when constructed outside the HTTP server reactor.

```php
on (Event & BackedEnum $Event, Closure $Callback, null|string $key = null): static
```

Registers a `HTTP_Client_CLI\Request\Events::Receive` or `Request\Events::Send` streaming callback
(one-shot when `$key` is `null`, reusable across calls under a non-empty `$key`) on the embedded
client. Throws `LogicException` when called outside a live deferred context, re-entrantly from
inside a streaming callback, or while another context owns this resource.

```php
forget (null|(Event & BackedEnum) $Event = null, null|string $key = null): static
```

Clears registered `Request\Events` streaming callbacks: when `$key` is `null`, clears only pending
one-shot handlers (all one-shot handlers when `$Event` is `null`, or that one-shot `$Event` alone);
pass `key: $key` to remove keyed handlers (all events under `$key`, or one `$Event` under `$key`).
Throws `LogicException` when called outside a live deferred context, re-entrantly from inside a
streaming callback, or while another context owns this resource.

```php
request (string $method = 'GET', string $URI = '/', array $headers = [], mixed $body = null, null|string $key = null): Response
```

Sends one HTTP request through the embedded client and returns the upstream response (the
client's `Request\Response`). Outside `batch()` the deferred Fiber parks until the response
completes; inside it, the returned `Response` is filled later, by `drain()`. Passing a `Generator`
in `$body` streams outbound chunks; registering `Request\Events::Receive` / `Send` via `on()` (one-shot
or paired via `$key`) streams chunks on the deferred Fiber (`$Response->Body->raw` stays `''`).
Throws `LogicException` when called outside a live deferred context, re-entered from a streaming
callback or `Generator`, or while another context owns this resource.

```php
cancel (Response $Response): bool
```

Cancels one active upstream call without disturbing sibling calls (`RST_STREAM(CANCEL)` on HTTP/2
keeping the connection and its connection-level window whole; closes only that call's connection on
HTTP/1.1). Returns `true` when the call was active and cancelled, or `false` if already settled or
unknown. Throws `LogicException` when called outside a live deferred context, or while another one
owns this resource.

```php
batch (): static
```

Enters batch mode: subsequent `request()` calls are dispatched concurrently and settled together
by `drain()`. Throws `LogicException` when called outside a live deferred context, or while
another one owns this resource.

```php
drain (): static
```

Parks the deferred Fiber until every batched request completes. Throws `LogicException` when
called outside a live deferred context, or while another one owns this resource.

```php
schedule (Closure $Wait): static
```

Binds the response wait bridge. The framework calls it when the resource is attached to a
response; a carried instance is re-attached by every `Response` clone, so a bridge is only
accepted while no deferred context owns the resource — the refused context is told so at its
first claim instead.

```php
public private(set) HTTP_Client_CLI $Client
```

The embedded client — knob surface only. Every knob the constructor does not cover is set here:
`retryOn`, `retryDelay`, `retryMaxDelay`, `retryTimeout`, `retryJitter`,
`allowInsecureRedirect`, `Redirection` (pinned to the upstream origin by default),
`crossOriginHeaders`, `enableHTTP2`, and the `timeout` family. Never send through it.

## Register the S3 resource

`S3` stores objects in the bucket of an S3 [Storage](/guide/storage/overview/) disk from inside a deferred
request. It speaks to the same bucket, under the same prefix and with the same signatures as the
blocking `s3` driver of that disk, but sends its requests through an `HTTP_Client_CLI` embedded on
the worker reactor: while the store answers, the deferred Fiber parks and the worker keeps serving
its other connections. Register it once, from the disk definition:

```php
use Bootgly\ABI\Resources\Storage;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\S3;

$Storage = new Storage([
   'disks' => [
      'uploads' => [
         'driver' => 's3',
         'bucket' => 'assets',
         'region' => 'us-east-1',
         'key'    => '…',
         'secret' => '…',
      ],
   ],
]);

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'S3' => S3::provide($Storage, 'uploads'),
      ]
   )
);
```

`provide()` reads the disk definition once, at registration — a disk that is not configured, is
not an `s3` disk or cannot be built throws `InvalidArgumentException` there, not at the first
request. The factory it returns keeps only the disk's request composer, never the options array
with the credentials, and builds a fresh `S3` for each deferral. The disk name `''` is the layer's
default disk.

The defaults size one worker; pass the knobs to `provide()` to change them:

```php
'S3' => S3::provide($Storage, 'uploads', part: 16 * 1024 * 1024, budget: 64 * 1024 * 1024, concurrency: 4),
```

The resource is not mounted by default: a project defines its disks in code, so it registers the
resource next to them.

## Store objects from a handler

Inside `defer()` every call is one line, and each one parks the deferred Fiber until the store
answers:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response) use ($bytes): void {
   $saved = $Response->S3->write('avatars/1.png', $bytes, ['type' => 'image/png']);

   $Response->JSON->send([
      'saved' => $saved,
      'code' => $Response->S3->Failure?->code,
   ]);
});
```

`write()` takes a string or a readable stream, and the `type` and `meta` options of the driver.
`read()` returns the object — or a window of it, with an offset and a length — as a string;
`check()` tells whether it exists; `inspect()` reads its size, modification time, stored
Content-Type, ETag and `x-amz-meta-*` metadata; `delete()` removes it:

```php
return $Response->defer(function (Response $Response): void {
   $S3 = $Response->S3;

   $head = $S3->read('reports/2026.csv', 0, 1024);   // the first 1024 bytes
   $exists = $S3->check('reports/2025.csv');
   $object = $S3->inspect('reports/2025.csv');      // ['size' => …, 'type' => …, 'etag' => …, …] or false
   $removed = $S3->delete('reports/draft.csv');

   $Response->JSON->send(['head' => $head, 'exists' => $exists, 'type' => $object['type'] ?? null, 'removed' => $removed]);
});
```

A write larger than one `part` goes as a Multipart Upload: its parts travel up to `concurrency`
at a time, and the next ones leave when that group answered. The `$Uploads` handle is the
driver's — `create()`, `sign()`, `put()`, `list()`, `complete()`, `abort()` — for an upload a
browser sends in parts:

```php
return $Response->defer(function (Response $Response): void {
   $Uploads = $Response->S3->Uploads;

   $id = $Uploads->create('videos/source.mp4', ['type' => 'video/mp4']);
   $URL = $id !== false ? $Uploads->sign('videos/source.mp4', $id, 1, 900) : false;

   $Response->JSON->send(['id' => $id, 'part1' => $URL]);
});
```

Every call fails like the driver's: `false`, the reason on `$error`,
and the failure as data on `$Failure` — the HTTP status, the store's code and the kind
(`Refusal`, `Transport`, `Protocol`) — so a route branches on it without parsing words. A call
that succeeds clears both.

## S3 bounds and lifecycle

**The in-flight budget.** `budget` is the request-body bytes all `S3` resources of one worker may
have handed to their clients at once. A write reserves what it sends before it reads a byte — a multipart write reserves its group of parts and holds it until its last part answered, then only
the completion body while the store joins the parts — so a write that does not
fit is refused at its start, by name, and never truncated or sent halfway. A large write never
takes the last part of the budget (at the defaults, one write holds three parts of 8 MiB), so a
write of one part or less always finds room while only large writes run — a stream too, whose size
shows only as it is read: its first part may take that last part, and it is refused before it sends
a byte if a second part follows; a second large write that would take that last part is refused.
With a budget under two parts, one write takes it all:

```text
S3 write /big.bin: the worker's in-flight budget (33554432 bytes) cannot take one more part
```

The budget counts request bodies; `read()` buffers its answer whole, bounded by
`maxResponseBytes` (16 MiB by default) — past it the read fails as `Protocol`.

**Deadlines.** `connectTimeout` bounds the endpoint's lookup, the dial and the TLS handshake, and `timeout` bounds one
request from its dispatch to its last answer byte — a part of 8 MiB on a slow link needs a
`timeout` that covers its upload. Both must be above `0`: a store that never answers never parks
a request forever. The completion of a Multipart Upload waits at least 120 s, since the store joins
every part before it answers; when its answer is lost — or is a `NoSuchUpload`, what the replay of a
completion the store already handled gets — the resource asks the store: an upload still listed
fails the write (and is aborted); otherwise an object at the key whose ETag is the one the parts
make (and, for `write()`, of the written size and headers; for `Uploads->complete()`, of the
headers `Uploads->create()` sent, when the upload was created through a resource of the same disk
in the worker — the last 256 such uploads are remembered; for any other upload, whose headers are not
known, no object is a success) is a success, and anything else fails
with the outcome unknown — the object at the key is left as it is, and an upload the store would
not list is aborted all the same, which leaves a completed object untouched. A store whose part
ETags are not MD5s (SSE-KMS, SSE-C, some S3-compatible stores) never shows a match: its lost
completions end with the outcome unknown.

**A write that ends early.** A stream source must block: an empty read before its end (a
non-blocking socket with nothing yet) fails the write as `source stream read error` — never a
truncated object. A failed part or completion aborts the upload before `write()` returns. A deferral `Timeout` or opt-in `Response\Eviction` thrown into a waiting write aborts the upload
before the throw leaves the write (under `Eviction`, `write()` aborts the interrupted client
request, re-claims the grace generation via `own()`, and aborts the multipart upload before
rethrowing `Eviction`) — and `$Failure` then says what the throw left of the object, for a handler
that catches it: `null` only when the object is stored. The write's budget, and the part bodies it
held, are given back at once. A throw during the completion — or during the abort that follows a
completion judged not done —, when the store may already have made the object, asks the store once
more (`HeadObject`, bounded like the abort): the object these parts make, of the written size and
headers, at the key means it is stored — the `503` only cut the store's answer; else the failure
says nothing was stored (the store aborted the upload and shows no such object) or that the
outcome is unknown (the store did not abort it, or will not show the object). A throw before the
completion — while the call aborts uploads left open, too — means nothing was stored; a throw
during a single `PUT` leaves its outcome unknown. A `LogicException` thrown before the call runs
(the resource is owned by another deferred context, or called outside one) leaves `$Failure` as it
was. An abort waits at most 3 s to connect and 3 s for its answer; an upload it could not abort —
such as one left open when the Fiber is destroyed immediately (default mode, memory cap full) or
when `Evictions::$grace` expires during the abort, its budget given back at once — is left to the
next deferral that uses a resource of the same disk in that worker, which aborts two of them at
most before its own call. One whose abort fails again is kept for later claims, three tries in all —
the write's own abort counts; one the store refuses to abort for good (`AccessDenied`,
`InvalidAccessKeyId`, `NoSuchBucket`, `SignatureDoesNotMatch`) is forgotten at once, while a refusal
that may pass (`RequestTimeTooSkewed`, a throttle) is tried again. Configure an `AbortIncompleteMultipartUpload` lifecycle rule on the
bucket too: a worker that stops loses what it remembered.

**Ownership.** As with `HTTP`, the first call claims the running deferred context and every other
case is refused with `LogicException` — outside `defer()`:
`S3 response resource must be used inside a live deferred context — call it from defer(), before handing off to SSE or a nested defer().`
— or while another context owns it. The embedded client is private: its pending requests carry
the signed headers, and a dump of the resource shows neither them, the secret nor a session token.

**Names.** The endpoint host is resolved when a connection opens, through
[`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/): the lookup parks like the rest of the dial,
and the signed `Host` stays the endpoint's name.

## S3 methods

```php
static provide (Storage $Storage, string $disk = '', int $part = 8388608, int $budget = 33554432, int $concurrency = 4, int|float $timeout = 30, int|float $connectTimeout = 10, int $maxResponseBytes = 16777216): Closure
```

Returns the factory to register under `Response\Configs(Resources:)`. `$disk` names an `s3` disk
of the layer (`''` = its default disk); the knobs are those of the constructor. Throws
`InvalidArgumentException` when the disk is not configured, is not an S3 disk, or a knob is out of
range.

```php
__construct (Writer $Writer, int $part = 8388608, int $budget = 33554432, int $concurrency = 4, int|float $timeout = 30, int|float $connectTimeout = 10, int $maxResponseBytes = 16777216)
```

Builds the resource on the disk's request composer (`Storage\Drivers\S3\Writer`) and embeds its
client on the worker reactor. `$part` is the size of each part of a Multipart Upload (5 MiB to
5 GiB, at most `$budget`); `$budget` is the worker's in-flight budget in bytes; `$concurrency` is
how many parts of one write travel at once (at least `1`, and never the budget's last part); `$timeout` and `$connectTimeout` are in
seconds (above `0`); `$maxResponseBytes` bounds the answer `read()` buffers, its head included.
Throws `InvalidArgumentException` for a bound out of range and `RuntimeException` outside the
HTTP server reactor.

```php
write (string $path, mixed $source, array $options = []): bool
```

Uploads an object from a string or a readable stream — one `PUT`, or a Multipart Upload when it
is larger than one part. A stream must block: an empty read before its end fails the write. `$options` takes `type` (Content-Type) and `meta` (a `x-amz-meta-*`
map). Throws `LogicException` outside a live deferred context.

```php
read (string $path, int $offset = 0, null|int $length = null): string|false
```

Downloads an object, or the window of `$length` bytes from `$offset`, buffered whole; `false` when
it is missing, past `maxResponseBytes`, or the answer is not that object or that window. Throws
`LogicException` outside a live deferred context.

```php
check (string $path): bool
```

Whether an object exists. `false` both when it does not — no failure is recorded — and when the
store could not tell, with the failure on `$Failure`; on AWS, credentials without `s3:ListBucket`
get a `403` for a missing key, which keeps its failure. Throws `LogicException` outside a live
deferred context.

```php
inspect (string $path): array|false
```

An object's metadata, as the S3 driver's `inspect()` reads it: `['size' => int, 'modified' => int,
'type' => string, 'etag' => string, 'meta' => array]` — the size in bytes, the Unix
modification time (`0` without an HTTP date), the stored Content-Type, the ETag as sent (quoted)
and the `x-amz-meta-*` map by name without the prefix (a name of digits is an integer key); a header
the store did not send reads `''` or `[]`. `false` with the failure on `$Failure` — a `404` when the
object is missing (a `403` on AWS without `s3:ListBucket`), a `Protocol` failure when the answer
declares no valid `Content-Length`. Throws `LogicException` outside a live deferred context.

```php
delete (string $path): bool
```

Deletes an object; a key already gone is success. Throws `LogicException` outside a live deferred
context.

```php
schedule (Closure $Wait): static
```

Binds the response wait bridge; the framework calls it when the resource is attached to a
response.

```php
public private(set) Uploads $Uploads
```

The Multipart Upload handle of the disk, with the driver's methods and refusals; every call but
`sign()` (which sends nothing) parks the deferred Fiber.

```php
public private(set) null|Failure $Failure
```

The failure of the last call — the first request that failed in it — or `null` after a success.

```php
public private(set) string $error
```

The reason of the last failure, in words; `''` after a success.

## Resources kept past their deferred job

Inside `defer()`, the `$Response` your work receives is a private clone of the worker's response,
and the resources you read from it — `$Response->JSON`, `$Response->Database`, a project resource —
are built for that clone. When the job ends, the clone is freed as soon as nothing else holds it.

If your code keeps the clone itself, nothing changes: the resources reached through it keep answering
on it exactly as before. Its exchange is over, so late sends land on it and are never written, and
`defer()` or an SSE head on it is refused.

If your code keeps only a resource, or the `Resources` registry, and not the clone, every call made
after the clone is gone still completes, and every `Response` one of them answers with — a
formatter's `send()`, a wait — is a **detached stand-in** instead:

- a fresh one per call — nothing one call writes (body, headers, status) reaches another;
- deferred and bound to no request and no connection, so it is never written anywhere — a handler or
  a route that returns it leaves its request unanswered, as any deferred `Response` that no job
  answers does;
- never adopted as the worker's `Response`, which keeps its configured resources and Header presets;
- a `Recovering` middleware that returns it declines — the next boundary out, or the server's own
  error response, answers instead (see [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)).

A late call never throws, so the mistake is silent. Read resources from the `$Response` the work
receives, every time:

```php
// ❌ kept across requests: from the second request on, its send never reaches the request
//    being answered, which goes out as an empty 200
static $JSON = null;

return $Response->defer(function (Response $Response) use (&$JSON): void {
   $JSON ??= $Response->JSON;

   $JSON->send(['status' => 'ok']);
});
```

```php
// ✅ read from the Response the work receives
return $Response->defer(function (Response $Response): void {
   $Response->JSON->send(['status' => 'ok']);
});
```

## Boundary

Resources do not replace `Response`. Keep status codes, headers and body delivery on
`Response`, and use resources only for focused response capabilities.

`Database`, `KV`, `HTTP` and `S3` are the async bridges of that set: they park the deferred Fiber on
readiness, and the worker answers other requests meanwhile. On the synchronous route path `Database`
and `KV` wait synchronously (see [Await outside `defer()`](#await-outside-defer)), and `HTTP` and `S3`
throw.
