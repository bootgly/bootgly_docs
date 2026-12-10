# Queues

Bootgly ships a native, dependency-free job queue at `Bootgly\ACI\Queues`. Push slow work —
emails, PDFs, image resizing, third-party API calls — out of the request and run it later in
supervised background worker processes. Three drivers (File, Redis and an in-memory Sync test
driver), retry with backoff, a dead-letter store and lifecycle events come built in. The File
driver needs zero setup; the Redis driver speaks the protocol through Bootgly's own RESP codec
(no Composer dependency, optional `ext-redis` fast-path).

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
> A job crosses process boundaries, so it carries **only serializable data** — a handler
> class-string and a scalar/array payload, never a Closure or live object. (Unlike a scheduled
> `Schedule\Job`, which may hold a Closure in memory.)

## Enqueue from a request handler

On the Web platform, enqueue with one call through the `Bootgly\WPI\Queues` facade:

```php
use Bootgly\WPI\Queues;

Queues::dispatch(SendEmail::class, ['to' => 'user@example.com']);   // default queue
Queues::dispatch(SendEmail::class, $payload, 'emails');             // a named queue
```

`dispatch()` builds the `Job`, enqueues it and returns it — a quick local write (File) or one
Redis round-trip. It never blocks the HTTP event loop: the slow part runs later in the worker
process.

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

```bash
bootgly queue run                                              # 1 supervised worker on 'default'
bootgly queue run emails --workers=4 --memory=128M             # 4 workers, recycle cleanly at 128M
bootgly queue run emails --workers=4 --stop-when-empty         # drain and exit 0 (batch / CI)
bootgly queue run emails --drain=30 --sleep=0.1                # custom drain timeout & idle poll
bootgly queue list                                             # print known queues and ready counts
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
   'driver'     => 'file',                 // 'file' (default), 'redis', or 'sync' (tests)
   'attempts'   => 3,                      // tries before a job is dead-lettered
   'backoff'    => Backoffs::Exponential,  // Fixed | Linear | Exponential
   'base'       => 10,                     // backoff base, in seconds
   'visibility' => 60,                     // a reserved job returns to ready after N s if its worker died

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
| **File** (default) | none | one host | zero-config, single host; atomic-rename claim under `storage/queues/<name>/` |
| **Redis** | a Redis server | cross-host | many workers / hosts; `ZADD`/`ZREM` claim, `O(log N)` per op, one round-trip |
| **Sync** | none | in-process | tests and local verification; executes jobs synchronously inside `enqueue()` without disk or Redis |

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

The File driver scans the ready directory per reserve (`O(N·log N)`), which is fine for modest
backlogs; prefer **Redis** when a single queue holds a large backlog or workers span hosts.

The File driver writes each job atomically (a worker sees a job whole or not at all) but does not
sync it to the disk: a power loss or a kernel crash may lose the jobs written just before it — a
job released or recovered just before it included, which may come back as an empty file the
queue skips. Prefer **Redis** (with persistence) when every job must survive the machine.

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
`storage/queues/` or the Redis instance — protect them with filesystem and network
permissions. As defense in depth, the drivers deserialize stored jobs with `allowed_classes`
restricted to `Job` (so a tampered payload can never trigger an object-injection gadget), and the
worker refuses to instantiate a handler that is not a declared `Queues\Handler`.

A debug dump of the queue configuration masks the Redis password, and the `AUTH` command
never appears as a stack-trace argument. See [Redaction](/manual/Bootgly/essential/debugging/overview/#redaction).

## Reference

- **Manager** — `Bootgly\ACI\Queues`: `fetch(string $name = 'default'): Queue`. Holds the
  `Config` and the `Drivers` registry.
- **Queue** — `Queues\Queue`: `enqueue(Job)`, `reserve(): null|Job`, `complete(Job)`,
  `release(Job, int $delay = 0)`, `bury(Job)`, `recover(): int`, `count(): int`, `clear()`.
- **Job** — `Queues\Job(class-string $Handler, array $payload = [])`: read-only `$Handler`,
  `$payload`, `$attempts`, `$available`, `$id`; `attempt()`, `postpone(int $timestamp)`.
- **Handler** — `Queues\Handler`: `handle(Job $Job): void`.
- **Worker** — `Queues\Worker(Queue, Config)`: `tick(): bool` (process one job),
  `run(float $sleep = 0.1, float $recover = 10.0, int|string $memory = 0, bool $stopWhenEmpty = false, null|Watcher $Loop = null): int`
  (long-running consume loop over `ACI\Events\Watcher`, returning `0` or `Supervisor::RECYCLE`),
  and `stop(): void`. Driven under `ACI\Process\Supervisor` by `QueueCommand`
  (`bootgly queue run|list`).
- **Drivers** — `Queues\Drivers` registry (`'file'`, `'redis'`, `'sync'`);
  `register(name, class)` plugs in a custom driver. All implement `Queues\Driver`.
- **Enums** — `Queues\Backoffs` (`Fixed`, `Linear`, `Exponential`) and `Queues\Events`
  (`Dispatch`, `Processed`, `Failed`, implementing `Observing`).
- **WPI adapter** — the `Bootgly\WPI\Queues` facade (`dispatch()`, `push()`, `boot()`) over
  `WPI\Queues\Messenger`.
- **Layering** — `ACI\Queues` depends only on `ABI` and earlier `ACI` roots (`Events`,
  `Process`); the CLI worker and the `WPI\Queues` adapter consume it — zero `ACI → WPI`
  dependency.

## Next references

- **[Background Workers](/guide/workers/overview/)** - portable `Watcher` loop, `Process\Supervisor` and process lifecycle verbs.
- **[Scheduler](/guide/scheduler/overview/)** - run wall-clock cron jobs with a worker command.
- **[Events](/guide/events/overview/)** - the full event bus API (`Emission`, priorities).
- **[Cache](/guide/cache/overview/)** - File/APCu/Shared/Redis caching over the same RESP codec.
