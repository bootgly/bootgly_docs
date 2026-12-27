# Queues

Bootgly ships a native, dependency-free job queue at `Bootgly\ACI\Queues`. Push slow work —
emails, PDFs, image resizing, third-party API calls — out of the request and run it later in
supervised background worker processes. Four drivers (File, Database for PostgreSQL/MySQL/SQLite,
Redis, and an in-memory Sync test driver), cooperative lease renewal, in-process test draining,
retry with backoff, a dead-letter store and lifecycle events come built in. The File driver needs
zero setup; the Database driver shares your existing SQL server without Redis; the Redis driver
speaks the protocol through Bootgly's own RESP codec (no Composer dependency, optional `ext-redis`
fast-path).

> [!NOTE]
> This is the **on-demand job queue** (run work as soon as a worker is free), distinct from the
> **[Scheduler](/guide/scheduler/overview/)** (wall-clock cron jobs). Reach for a queue to email
> a receipt after checkout; reach for the scheduler to prune a cache every five minutes.

## Write a handler

A job is a serializable message: a **handler class-string** plus a **payload array**. The
handler is any class implementing `Queues\Handler`:

```php
use Bootgly\ACI\Queues\Handler;
use Bootgly\ACI\Queues\Job;

final class SendEmail implements Handler
{
   public function handle (Job $Job): void
   {
      $to = $Job->payload['to'];
      // ... send the email ...
   }
}
```

> [!IMPORTANT]
> A job crosses process boundaries, so it carries **only scalar, `null`, and array data** — a
> handler class-string and a scalar/array payload, never a Closure, enum, or object
> (`Job::__construct()` refuses objects and enums with `InvalidArgumentException`). Unlike a
> scheduled `Schedule\Job`, which may hold a Closure in memory.

### Renewing a lease in long-running handlers :version="v1.6.0";

Because a blocking handler pauses the worker loop while it runs, call `$Job->renew()` between
steps of a long job to extend its reservation lease before `visibility` expires:

```php
use Bootgly\ACI\Queues\Handler;
use Bootgly\ACI\Queues\Job;

final class ImportReport implements Handler
{
   public function handle (Job $Job): void
   {
      foreach ($Job->payload['chunks'] as $chunk) {
         // ... process chunk ...
         if ($Job->renew() === false) {
            // Lease was already lost and reclaimed by another worker; stop early
            return;
         }
      }
   }
}
```

`Worker` binds `$Job->renew()` before calling `handle()` and detaches it in `finally` (and
`Job::__serialize()` never serializes the renewal closure). `false` means **only** that the
lease was lost: `Database` extends `reserved_until` fenced by its claim token, `Sync` always
answers `true`, and drivers that cannot renew (`File`, `Redis`) throw `RuntimeException`.

## Enqueue from a request handler

On the Web platform, enqueue with one call through the `Bootgly\WPI\Queues` facade:

```php
use Bootgly\WPI\Queues;

Queues::dispatch(SendEmail::class, ['to' => 'user@example.com']);   // default queue
Queues::dispatch(SendEmail::class, $payload, 'emails');             // a named queue
```

`dispatch()` builds the `Job`, enqueues it and returns it — a quick local write (File) or one
Redis round-trip. It never blocks the HTTP event loop: the slow part runs later in the worker
process. If the backing driver fails to enqueue the job (`enqueue()` returns `false`), both
`WPI\Queues::dispatch()` and `WPI\Services\Mail::dispatch()` throw `RuntimeException` instead of
silently returning an unqueued `Job` (`Queues::push(): bool` stays unchanged).

Already hold a `Job`? Push it directly:

```php
use Bootgly\ACI\Queues\Job;

Queues::push(new Job(SendEmail::class, ['to' => '...']), 'emails');
```

Outside the Web platform (a CLI script, a test), use the `ACI\Queues` manager directly:

```php
use Bootgly\ACI\Queues;

$Queues = new Queues(['driver' => 'file']);
$Queues->fetch('emails')->enqueue(new Job(SendEmail::class, ['to' => '...']));
```

## Run supervised workers

For a project, address it by name — the command **mounts** the project environment
(`BOOTGLY_PROJECT`, `Bootgly\ABI\Context`, configs, i18n catalogs, Composer autoloader) without
running its boot entry, so a WPI project's server never starts. It reads `<project>/queues.php`
exclusively (no bleed from the working directory or kit root) and enrolls a PID-qualified instance
addressable by `show`, `stop <PID>` and [`logs`](/guide/logs/overview/):

```bash
bootgly project App queue run                                      # 1 supervised worker on 'default'
bootgly project App queue run emails --workers=4 --memory=128M     # 4 workers, recycle cleanly at 128M
bootgly project App queue run emails --workers=4 --stop-when-empty # drain and exit 0 (batch / CI)
bootgly project App queue run emails --drain=30 --sleep=0.1        # custom drain timeout & idle poll
bootgly project App queue list                                     # print known queues and ready counts
```

When `<project>/queues.php` exists, [`bootgly project <Name> startup`](/manual/Bootgly/essential/projects/overview/#project-startup)
automatically generates a dedicated `bootgly-<Project>.queue.service` systemd unit alongside the
server and schedule units. `bootgly project <Name> reload` targets servers and schedule workers
only without signaling queue supervisors — stop and start (or restart) the queue worker explicitly
to deploy updated handler code.

Standalone or kit-root queues keep working with the bare form:

```bash
bootgly queue run [queue] [--workers=N] [--memory=SIZE] [--stop-when-empty] [--drain=SECONDS] [--sleep=SECONDS]
bootgly queue list
```

`queue run` hosts its worker processes under [`ACI\Process\Supervisor`](/guide/workers/overview/)
(with each worker running on the portable `ACI\Events\Watcher` loop — zero `usleep()` polling
and zero `WPI` dependency):

- **Crash recovery**: if a worker dies mid-job (fatal error, `SIGKILL`, OOM), the supervisor
  reforks its slot with exponential backoff, and the visibility-timeout reaper returns the
  stale reserved job to ready so at-least-once delivery is preserved.
- **Memory recycling (`--memory=SIZE`)**: parsed with `Bytes::parse()` (`128M`, `512MB`, `1G`,
  matching server `maxMemory`). After completing the current job past the real-memory ceiling,
  the worker exits cleanly with code `75` (`Supervisor::RECYCLE`) and is immediately replaced
  without crash backoff.
- **Graceful drain (`--drain=SECONDS`)**: on `SIGTERM`/`SIGINT`/`SIGQUIT`, each worker finishes
  its in-flight job, leaves remaining queued jobs untouched and exits `0`; stragglers past the
  drain budget are escalated to `SIGKILL`.
- **Empty-queue termination (`--stop-when-empty`)**: workers exit `0` once no due job remains
  and are not reforked, making batch and CI runs exit cleanly.
- **Fork safety**: each worker builds its own `Queues` / `Driver` instance after `pcntl_fork()`,
  so Redis sockets are never shared across workers.

| Option | Default | Description |
|---|---|---|
| `--workers=N` | `1` | Number of supervised worker processes (`>= 1`) |
| `--memory=SIZE` | `0` (off) | Real-memory ceiling per worker (`Bytes::parse()`, e.g. `128M`, `512MB`, `1G`) |
| `--stop-when-empty` | off | Exit cleanly with status `0` once the queue has no due job |
| `--drain=SECONDS` | `30` | Graceful drain timeout in seconds before `SIGKILL` escalation |
| `--sleep=SECONDS` | `0.1` | Idle poll interval in seconds on the `Watcher` loop |

## Configure retries, backoff and drivers

An optional `queues.php` at your project root returns a config array (the worker reads it;
without it, sensible defaults run):

```php
// queues.php
use Bootgly\ACI\Queues\Backoffs;

return [
   'driver'     => 'file',                 // 'file' (default), 'database', 'redis', or 'sync' (tests)
   'durable'    => false,                  // File driver: true fsyncs job files and parent directories on write
   'attempts'   => 3,                      // tries before a job is dead-lettered
   'backoff'    => Backoffs::Exponential,  // Fixed | Linear | Exponential
   'base'       => 10,                     // backoff base, in seconds
   'visibility' => 60,                     // a reserved job returns to ready after N s if its worker died

   // Database driver (generate the table with `bootgly project <Name> migrate create --template=queues`):
   // 'driver'  => 'database',
   // 'dialect' => $Database->SQLConfig->driver, // 'pgsql', 'mysql', or 'sqlite'
   // 'table'   => 'bootgly_jobs',               // default table name
   // 'runner'  => $Database->pin(),             // primary-pinned single-connection runner

   // Redis driver:
   'host' => '127.0.0.1', 'port' => 6379,
];
```

Job timestamps — when a job becomes available, and when a released one is due again — are read
from the `clock` option, a [`Clock`](/manual/ABI/Clock/overview/) (the system one by default). In a test,
pass `Bootgly\ACI\Tests\Doubles\Fake\Clock` and move time by hand instead of sleeping:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Tests\Doubles\Fake\Clock;

$Clock = new Clock(1_000_000);
$Queue = new Queues(['clock' => $Clock])->fetch('default');

$Queue->release($Job, 50); // due in 50 s
$Clock->advance(50);
$Queue->reserve();         // the job again
```

A `clock` closure returning a Unix timestamp still works, but is deprecated since 1.1.0 and
removed in 2.0.0.

`persistent => true` reuses one socket across the process, and is honoured only when the
connection's session is the server default — no `database`, no `password`, no TLS. PHP pools a
persistent stream by `tcp://host:port` alone, so a connection that needs a session of its own
would carry it for every other client on that endpoint — one `SELECT` would move everybody's
database. Asking for both is not an error; the connection simply opens its own socket.

Backoff delay for retry number *n* (with `base` = 10s):

| Policy | Delay | Example (n = 1, 2, 3) |
|---|---|---|
| `Fixed` | `base` | 10, 10, 10 |
| `Linear` | `base × n` | 10, 20, 30 |
| `Exponential` | `base × 2^(n-1)` | 10, 20, 40 |

## Delay a job

Set a future availability before enqueuing — the job stays invisible until then:

```php
$Job = new Job(SendEmail::class, ['to' => '...']);
$Job->postpone(time() + 300);   // becomes due in 5 minutes
Queues::push($Job, 'emails');
```

## Drivers

| Driver | Setup | Scope | Best for |
|---|---|---|---|
| **File** (default) | none | one host | zero-config, single host; atomic-rename claim under `projects/<Name>/storage/queues/<name>/` (or `storage/queues/<name>/` unmounted) |
| **Database** | SQL migration (`--template=queues`) | cross-host (PG/MySQL) or one host (SQLite) | multi-container deploys sharing PostgreSQL, MySQL (5.7 / 8.0 / 8.4) or SQLite with no Redis; token-fenced claims and `$Job->renew()` |
| **Redis** | a Redis server | cross-host | high-throughput multi-host workers; atomic Lua (`EVAL`) transitions keyed by unique `<seq>:<id>` claim token under `<scope>:queue:<name>` |
| **Sync** | none | in-process | tests and local verification; executes jobs synchronously inside `enqueue()` without disk, SQL or Redis |

### Database driver setup :version="v1.6.0";

Generate the portable `bootgly_jobs` migration (works unchanged on PostgreSQL, MySQL and SQLite)
and apply it:

```bash
bootgly project App migrate create --template=queues
bootgly project App migrate up
```

Then wire `<project>/queues.php` with a primary-pinned runner from
[`SQL::pin()`](/manual/ADI/Databases/SQL/overview/#reference):

```php
// queues.php
use Bootgly\ADI\Databases\SQL;
use Bootgly\API\Environment\Configs\DatabaseConfig;

$Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());

return [
   'driver'     => 'database',
   'dialect'    => $Database->SQLConfig->driver, // 'pgsql', 'mysql', or 'sqlite'
   'table'      => 'bootgly_jobs',
   'visibility' => 60,
   'runner'     => $Database->pin(),
];
```

- **Atomic claim per engine**: PostgreSQL claims in one `UPDATE … FOR UPDATE SKIP LOCKED … RETURNING`
  statement; MySQL marks with `UPDATE … ORDER BY available_at ASC, id ASC LIMIT 1` (compatible
  with MySQL 5.7, 8.0 and 8.4 without requiring `SKIP LOCKED`) and reads by unique claim token;
  SQLite marks with `UPDATE … WHERE id = (SELECT … LIMIT 1) AND status = 'ready'` and reads by
  claim token (never using `RETURNING`). Transient deadlock, lock-wait timeout and SQLite busy
  errors are retried up to a bound and then read as an idle queue instead of crashing the worker.
- **Object-fenced leases**: `complete()`, `release()`, `bury()` and `renew()` are fenced by the
  per-claim token held in a `WeakMap` keyed by the exact `Job` object `reserve()` returned — a
  reclaimed job never inherits the new holder's token. On MySQL, a `renew()` that reports `0`
  affected rows (e.g. renewed twice within the same second) confirms with a `SELECT` before
  returning `false`.
- **Clock synchronization**: all availability and visibility timestamps come from
  `Config::$Clock->time`, never the database server's `now()`. Keep worker host clocks
  synchronized (e.g. NTP/chrony) so clock skew stays well below `Config::$visibility`; a worker
  whose clock runs ahead of another by more than `visibility` could reclaim an active job early.
- **Binary-safe payloads**: payloads are stored as base64-encoded serialized `Job` records, so
  strings containing NUL bytes (`"\0"`) or arbitrary binary/invalid UTF-8 bytes round-trip intact
  on all three engines.
- **Queue listing (`bootgly queue list`)**: `Driver::list()` enumerates queues from the active
  backend — subdirectories on `File`, `SELECT DISTINCT queue` (scoped by `prefix`) on `Database`,
  and in-memory queue names on `Sync`. Drivers that cannot enumerate queues (`Redis`) return
  `null`, and `bootgly queue list` reports that instead of printing `"No queues found."`.

### Per-project isolation

When a project is mounted (`Project::mount()`), queue storage is isolated automatically through
`Bootgly\ABI\Context` — two projects in the same kit using the same queue name (e.g. `default`)
never share jobs:

- **File driver** — resolves its default `path` to `projects/<Name>/storage/queues/<name>/{ready,reserved,failed}/`
  (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/queues/<name>/...` when unmounted).
- **Database driver** — qualifies its default `prefix` through `Context::qualify()` (`<scope>:`)
  and scopes every row and `list()` query by `"{$prefix}{$queue}"`, so multiple projects can
  safely share one `bootgly_jobs` table.
- **Redis driver** — qualifies its default `prefix` through `Context::qualify()` (`<scope>:`),
  producing keys `<scope>:queue:<name>` (plus `:reserved`, `:payloads`, `:seq`, and `:failed`) so
  multiple projects can safely share one Redis instance and logical database.

### FIFO ordering guarantees

With a **single worker** on a queue, both the File and Redis drivers guarantee **strict FIFO
ordering** — including bursts of jobs enqueued within the same second:

- **File** names each job `<available-ts>-<16-hex-monotonic-seq>-<id>.job` (combining `hrtime(true)`
  with a process-local monotonic guard so lexical scan order matches enqueue order; legacy
  `<available-ts>-<id>.job` files remain readable and claimable).
- **Redis** mints an atomic per-queue sequence via `INCR <key>:seq`, stores payloads in the
  `<key>:payloads` hash keyed by unique `<20-digit-seq>:<id>` claim token, and indexes due and
  reserved entries by that same token in the ready and reserved sorted sets. Legacy pre-v1.5.0
  Redis jobs stored directly as serialized payloads in the sorted sets are detected on `reserve()`
  and upgraded atomically via Lua (`EVAL`) into `<seq>:<id>` tokens and `:payloads` entries.

**Ordering boundaries:** strict FIFO applies to a **single worker** consuming due jobs. There is
**no global ordering guarantee** when running multiple concurrent workers (`--workers > 1` or
workers across multiple hosts, where jobs execute in parallel) or across delayed retries and
visibility-timeout recoveries (a released or recovered job receives a new availability timestamp
and a fresh sequence number).

### Durability and fail-loud reliability

- **Crash-durable File writes (`'durable' => true`)**: by default (`'durable' => false`), the File
  driver writes each job atomically (temp file + rename via `FSFile->replace()` so a worker sees a
  job whole or not at all) without `fsync` for higher throughput. Set `'durable' => true` in
  `Queues\Config` to `fsync` both the job file and its parent directory on every write so committed
  jobs survive power loss or kernel crashes. For large backlogs or multi-host fleets, prefer
  **Redis** with server persistence (AOF/RDB) — the File driver scans `ready/` (`O(N·log N)`) per
  reserve.
- **Atomic Redis Lua transitions & `ext-redis` parity**: every Redis state transition (`enqueue`,
  `reserve`, legacy job upgrade, `complete`, `release`, `bury`, `recover`, and corrupt-record
  quarantine) executes atomically inside one Lua script (`EVAL`) keyed by unique per-claim
  `<seq>:<id>` token — never matching serialized payload bytes and preventing stale-worker claim
  theft. Both native RESP and `ext-redis` surface server/transport errors as `RuntimeException`
  (checking `rawCommand() === false` and `getLastError()`).
- **Corrupt-record quarantine**: neither driver silently drops or infinitely recycles corrupt
  records. The File driver moves undecodable `.job` files (in `ready/` or `reserved/`) into
  `failed/corrupt-<file>` and throws `RuntimeException`, and `reserve()` distinguishes a lost
  multi-worker race (`ENOENT`, skipped) from permission/filesystem errors (throws
  `RuntimeException`). The Redis driver atomically quarantines undecodable or mismatched payloads
  into `<key>:failed` and throws `RuntimeException` instead of cycling them between `ready` and
  `reserved`.
- **Fail-loud dispatch and directory preparation**: `WPI\Queues::dispatch()` and
  `WPI\Services\Mail::dispatch()` throw `RuntimeException` whenever `enqueue()`/`push()` returns
  `false` (`Queues::push(): bool` keeps its boolean contract). On the File driver, `prepare()`
  throws `RuntimeException` when directory creation fails (e.g. unwritable parent or file obstacle)
  and includes `Context::$reason` when project storage ancestor validation refuses a path.
- **Lost-lease vs driver-error handling in `Worker`**: on every driver, `complete()`, `release()`,
  and `bury()` return `false` when the job's reservation was already lost or reclaimed by
  visibility-timeout recovery (so a stale worker never duplicates a dead-letter entry or emits
  `Events::Processed`). `Worker::process()` reports a lost lease (`false`) through
  `Events::Failed` with a `RuntimeException` cause and **keeps the worker running** for the next
  job. A real driver exception (database outage, Redis transport failure, filesystem error) still
  emits `Events::Failed` and rethrows.

### Drain a real queue in process in tests (`Worker::drain()`) :version="v1.6.0";

When you want to test real serialization, delayed job chains, or database/file claim behavior
without spawning a worker subprocess or sleeping, call `Worker::drain()`:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Queues\Job;
use Bootgly\ACI\Queues\Worker;
use Throwable;

$Queues = new Queues(['driver' => 'file', 'path' => $tmpPath]);
$Queue = $Queues->fetch('emails');
$Worker = new Worker($Queue, $Queues->Config);

$Job = new Job(SendEmail::class, ['to' => 'test@example.com']);
$Job->postpone(time() + 300);
$Queue->enqueue($Job);

$failures = [];
$processed = $Worker->drain(
   max: 0,                // 0 = drain until empty
   ignoreDelay: true,     // claim delayed jobs (and delayed follow-up chains) in due order
   OnFailure: static function (Job $Failed, Throwable $Error) use (&$failures): void {
      $failures[] = [$Failed->id, $Error->getMessage()];
   }
);
```

`drain()` uses the active driver's real `reserve()` path (advancing `Config::$Clock` only for
the claim step when `ignoreDelay: true`, then restoring it before running the handler). When
`$OnFailure` is given, a failing job is buried immediately and handed to `$OnFailure($Job, $Error)`
without waiting through retry backoffs.

### Test synchronously without a worker process

Select `'driver' => 'sync'` in tests to run every enqueued job synchronously in memory with
the same retry, dead-letter and event semantics (`Dispatch` → `Failed` / `Processed`) as
`Worker`:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Queues\Drivers\Sync;
use Bootgly\ACI\Queues\Job;

$Queues = new Queues(['driver' => 'sync', 'attempts' => 2]);
$Queues->fetch('emails')->enqueue(new Job(SendEmail::class, ['to' => 'test@example.com']));

/** @var Sync $Driver */
$Driver = $Queues->Drivers->fetch();
$processed = $Driver->Processed['emails'] ?? []; // completed jobs
$failed = $Driver->Failed['emails'] ?? [];       // dead-lettered jobs after exhausting attempts
```

The `Sync` driver is registered through the same `Drivers` registry seam (`'sync'`) and
never propagates handler exceptions out of `enqueue()` — exhausted jobs are dead-lettered in
`$Driver->Failed` and announced via `Events::Failed` with `$willRetry === false`.

## Lifecycle events

The queue emits domain events through the ABI event bus (`Bootgly\ABI\Events\Emitter`).
Listeners are opt-in and cost nothing when none are attached (zero-allocation `check()` guard):

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ACI\Queues\Events;

Emitter::$Instance->listen(Events::Dispatch,  function (Emission $E) {
   [$queue, $Job] = $E->payload;
});
Emitter::$Instance->listen(Events::Processed, function (Emission $E) {
   [$Job, $durationMs] = $E->payload;
});
Emitter::$Instance->listen(Events::Failed,    function (Emission $E) {
   [$Job, $Throwable, $willRetry] = $E->payload;
});
```

| Event | When | Payload |
|---|---|---|
| `Dispatch` | a job was stored (or before synchronous execution) | `$queue`, `Job` |
| `Processed` | a job ran successfully | `Job`, `$durationMs` (float) |
| `Failed` | a job threw | `Job`, `Throwable`, `$willRetry` (bool) |

`Queues\Events` implements `Observing`: a listener that throws is reported through
`Throwables::notify()` and never aborts or re-executes a completed job. See the
**[Events](/guide/events/overview/)** guide for the full bus API.

## Security

The job store is a **trust boundary**: only your app should be able to write to
`projects/<Name>/storage/queues/` (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/queues/` when unmounted),
the `bootgly_jobs` database table, or the Redis instance — protect them with filesystem, SQL, and
network permissions. As defense in depth, `Job` accepts only scalars, `null`, and arrays in its
payload (up to `Job::DEPTH = 255` nested array levels, matching `Driver::decode()`'s `max_depth`
of 256 including the outer `Job` object), and the shared `Driver::decode()` scans stored bytes
with `Bootgly\ABI\Data\Serialized`
**before** calling `unserialize()` — rejecting any `E:` enum token (before its class name can
reach PHP's autoloader), any `C:` `Serializable` body, any `S:` escaped string, and any object
class other than `Job` across the `File`, `Redis`, and `Database` drivers. The worker also
refuses to instantiate a handler that is not a declared `Queues\Handler`.

A debug dump of the queue configuration masks the Redis password, and the `AUTH` command
never appears as a stack-trace argument. See [Redaction](/manual/Bootgly/essential/debugging/overview/#redaction).

## Reference

- **Config** — `Queues\Config(array $config = [])`: `driver` (`'file'`), `dialect` (`'pgsql'`),
  `table` (`'bootgly_jobs'`), `prefix` (`Context::qualify('')`), `path`
  (`Context::locate('queues')`), `durable` (`false`, read-only `public private(set) bool $durable`),
  `attempts` (`3`), `backoff` (`Backoffs::Exponential`), `base` (`10`), `visibility` (`60`),
  `Runner` (primary-pinned query closure for `'database'`), Redis connection options
  (`host`, `port`, `password`, `database`, `timeout`, `secure`, `persistent`), and `Clock`.
- **Manager** — `Bootgly\ACI\Queues`: `fetch(string $name = 'default'): Queue`,
  `list(): null|array`. Holds the `Config` and the `Drivers` registry.
- **Queue** — `Queues\Queue`: `enqueue(Job)`, `reserve(): null|Job`, `complete(Job): bool`,
  `release(Job, int $delay = 0): bool`, `bury(Job): bool`, `renew(Job): bool`, `recover(): int`,
  `count(): int`, `clear()`.
- **Job** — `Queues\Job(class-string $Handler, array $payload = [])`: read-only `$Handler`,
  `$payload` (scalars, `null`, and arrays only), `$attempts`, `$available`, `$id`; `attempt()`,
  `postpone(int $timestamp)`, `bind(null|Closure $Renewer): static`, `renew(): bool`,
  `Job::verify(array $payload): bool`.
- **Handler** — `Queues\Handler`: `handle(Job $Job): void`.
- **Worker** — `Queues\Worker(Queue, Config)`: `tick(): bool` (process one job),
  `drain(int $max = 0, bool $ignoreDelay = false, null|Closure $OnFailure = null): int`
  (in-process test draining via the real driver),
  `run(float $sleep = 0.1, float $recover = 10.0, int|string $memory = 0, bool $stopWhenEmpty = false, null|Watcher $Loop = null): int`
  (long-running consume loop over `ACI\Events\Watcher`, returning `0` or `Supervisor::RECYCLE`),
  and `stop(): void`. Driven under `ACI\Process\Supervisor` by `QueueCommand`
  (`bootgly queue run|list`) and `ProjectCommand` (`bootgly project <Name> queue run|list`).
- **Drivers** — `Queues\Drivers` registry (`'database'`, `'file'`, `'redis'`, `'sync'`);
  `register(name, class)` plugs in a custom driver. All extend `Queues\Driver` (concrete `renew()`,
  `list()`, and shared `decode()`).
- **Enums** — `Queues\Backoffs` (`Fixed`, `Linear`, `Exponential`) and `Queues\Events`
  (`Dispatch`, `Processed`, `Failed`, implementing `Observing`).
- **WPI adapter** — the `Bootgly\WPI\Queues` facade (`dispatch()` — throws `RuntimeException` on enqueue failure; `push(): bool` — unchanged; `boot()`) over `WPI\Queues\Messenger`. `WPI\Services\Mail::dispatch()` likewise throws `RuntimeException` when `Queues::push()` returns `false`.
- **Layering** — `ACI\Queues` depends only on `ABI` and earlier `ACI` roots (`Events`,
  `Process`); the CLI worker and the `WPI\Queues` adapter consume it — zero `ACI → WPI`
  or `ACI → ADI` dependency.

## Next references

- **[Locks](/guide/locks/overview/)** - File and Database advisory locks sharing the `SQL::pin()` runner.
- **[Background Workers](/guide/workers/overview/)** - portable `Watcher` loop, `Process\Supervisor` and process lifecycle verbs.
- **[Scheduler](/guide/scheduler/overview/)** - run wall-clock cron jobs with a worker command.
- **[Events](/guide/events/overview/)** - the full event bus API (`Emission`, priorities).
- **[Cache](/guide/cache/overview/)** - File/APCu/Shared/Redis caching over the same RESP codec.
