# Background Workers

Bootgly ships two ACI primitives for long-running background work outside the Web (`WPI`)
layer: a **portable worker loop** (`Bootgly\ACI\Events\Watcher`) built on
[`ABI\Events\Selector`](/manual/ABI/Events/Selector/overview/), and a **process supervisor**
(`Bootgly\ACI\Process\Supervisor`) paired with consolidated lifecycle operations on
`Bootgly\ACI\Process`.

Neither depends on `WPI`, so CLI commands, queue consumers, schedulers and standalone worker
scripts share one event loop and one supervision engine.

## Run a portable worker loop (`Watcher`)

Use `Watcher` whenever a CLI process needs timers, stream readiness, synchronous POSIX signals
or Fibers without booting a TCP/HTTP server:

```php
use Bootgly\ACI\Events\Scheduler;
use Bootgly\ACI\Events\Watcher;

$Watcher = new Watcher();

$Watcher->trap(SIGTERM, static function () use ($Watcher): void {
   $Watcher->destroy();
});

$Watcher->repeat(5.0, static function (int $due): void {
   // runs on a fixed monotonic grid every 5 seconds
});

$Watcher->add($pipe, Scheduler::SCHEDULE_READ, static function ($Stream) use ($Watcher): void {
   $chunk = fread($Stream, 4096);
   if ($chunk === '' || $chunk === false) {
      $Watcher->del($Stream, Scheduler::SCHEDULE_READ);
   }
});

$Watcher->loop();
```

`Watcher` implements `Loops`, `Scheduler`, `Repeating` and `Signalling`:

- **No busy-wait polling**: `Selector::wait()` sleeps until the next timer deadline, stream
  readiness or signal interruption (bounded to 250 ms while signal traps are armed so a signal
  arriving right before `wait()` can never stall indefinitely).
- **Synchronous signal traps**: signal handlers run at pass boundaries (`pcntl_signal_dispatch()`),
  never mid-callback, and `untrap()` / `destroy()` restore previous dispositions cleanly.
- **Lag observability**: because `Watcher` implements `Repeating`, you can attach
  `Bootgly\ACI\Observability\Probes\Lag` directly to measure worker loop stalls.
- **Deterministic tests**: pass `Bootgly\ACI\Tests\Doubles\Fake\Clock` to `new Watcher($Clock)`
  to drive timers deterministically — advance the clock before calling `loop()` or from inside
  callbacks so due deadlines fire immediately without real waiting (`Selector::wait()` sleeps in
  real time for any future deadline).

### Sleep a Fiber without blocking the loop

A Fiber the loop schedules can pause by suspending with a `Bootgly\ACI\Events\Delay`: it parks on
one monotonic one-shot timer, counted on the `Watcher`'s own clock, and resumes when that timer
fires — every other timer, stream and Fiber keeps running meanwhile:

```php
use Bootgly\ACI\Events\Delay;

$Poller = new Fiber(static function (): void {
   for ($attempt = 1; $attempt <= 3; $attempt++) {
      // ... try something, then back off without blocking the loop
      Fiber::suspend(new Delay(0.5 * $attempt));
   }
});
$Watcher->schedule($Poller, $Poller->start());
```

`interrupt()` reaches a sleeping Fiber at once (its timer is cancelled with it), and `destroy()`
releases a sleeper through its `finally` blocks only. A `Delay` refuses a negative, `NAN` or
infinite number of seconds with an `InvalidArgumentException`.

## Supervise a worker pool (`Supervisor`)

`Supervisor` forks a fixed pool of worker slots and runs its own `Watcher` loop to reap
children on `SIGCHLD`, refork crashed slots with exponential backoff, recycle cleanly on exit
code `75` (`Supervisor::RECYCLE`), and drain gracefully on `SIGTERM`/`SIGINT`/`SIGQUIT`:

```php
use Bootgly\ACI\Events\Watcher;
use Bootgly\ACI\Process\Supervisor;
use Bootgly\ACI\Process\Supervisor\Restarts;

$Supervisor = new Supervisor(
   workers: 4,
   Restarts: Restarts::Failure,
   backoff: 0.25,
   backoffCap: 30.0,
   stability: 5.0,
   maxRestarts: 0,
   drain: 30.0
);

$ok = $Supervisor->run(static function (int $index): int {
   $Loop = new Watcher();
   $Loop->trap(SIGTERM, static function () use ($Loop): void {
      $Loop->destroy();
   });

   $Loop->repeat(1.0, static function () use ($index): void {
      // do periodic work for slot $index
   });

   $Loop->loop();

   return 0;
});
```

How `Supervisor` classifies each worker exit:

| Worker exit | Under `Restarts::Failure` (default) | Backoff |
|---|---|---|
| `0` | Slot completed cleanly — not reforked | none |
| `75` (`Supervisor::RECYCLE`) | Voluntary recycle (e.g. memory ceiling) — reforked immediately, streak reset | none |
| Non-zero / signal | Crash — reforked after exponential backoff (`backoff * 2^(streak-1)`, capped at `backoffCap`) | exponential |

A worker that survives at least `$stability` seconds resets its slot's crash streak. If
`$maxRestarts > 0` and a slot exceeds that many consecutive crashes, the slot stops being
reforked (`$Supervisor->exhausted[$index] = true`) and `run()` returns `false`.

When `SIGTERM`, `SIGINT` or `SIGQUIT` arrives (or `$Supervisor->stop()` is called), pending
backoff timers are cancelled, the stop signal is forwarded to every live child, and the
supervisor waits up to `$drain` seconds for children to finish in-flight work before escalating
stragglers to `SIGKILL`.

## Consolidate daemon, privilege drop and liveness (`Process`)

`Bootgly\ACI\Process` exposes three canonical process-lifecycle operations shared across the
framework:

### Check process liveness — `Process::check()`

```php
use Bootgly\ACI\Process;

if (Process::check($pid)) {
   // process exists (including another user's process returning EPERM)
}

if (Process::check($pgid, group: true)) {
   // process group -$pgid is alive
}
```

Non-positive PIDs always return `false`. On Linux, un-reaped zombie (`Z`) and dead (`X`)
individual PIDs are reported as not alive.

### Drop privileges fail-closed — `$Process->demote()`

```php
use Bootgly\ACI\Process;

$Process = new Process('my-worker');
$Process->demote('www-data', group: 'www-data', own: true);
```

`demote()` is idempotent when the process already runs as the target UID/GID. Otherwise it
requires root, optionally transfers `Process\State` ownership while still privileged
(`own: true`), executes `posix_setgid()` → `posix_initgroups()` → `posix_setuid()`, and
verifies both real and effective UID/GID afterwards — throwing `RuntimeException` on any
failure rather than silently continuing as root.

### Daemonize with readiness handshake — `$Process->daemonize()`

```php
use Bootgly\ACI\Process;

$Process = new Process('my-worker');
$daemonPID = $Process->daemonize(directory: '/', umask: 0022, detach: true, timeout: 10.0);

if ($daemonPID > 0) {
   // launcher process: daemon confirmed readiness
   echo "Started daemon (PID {$daemonPID})\n";
   exit(0);
}

// daemon child: session leader, STDIN/STDOUT/STDERR detached to /dev/null
// ... initialize resources ...
$Process->announce(); // wakes launcher (or pass a fault string to abort startup)
```

With `$timeout > 0.0`, the launcher waits on `ABI\Events\Selector` until the daemon calls
`$Process->announce()`. If the daemon reports a fault (`$Process->announce('bind failed')`) or
times out, the launcher terminates and reaps the daemon lineage and throws `RuntimeException`.

## Reference

### `Bootgly\ACI\Events\Watcher`

Implements `Events`, `Loops`, `Scheduler`, `Repeating` and `Signalling`.

```php
public function __construct (null|Clock $Clock = null)
```

Create a portable worker loop backed by `ABI\Events\Selector` and `$Clock` (system `Clock` by default).

```php
public function add ($Socket, int $flag, $payload): bool
```

Watch a selectable stream for `Scheduler::SCHEDULE_READ` or `Scheduler::SCHEDULE_WRITE`, invoking a `Closure(resource):void` payload on readiness.

```php
public function del ($Socket, int $flag): bool
```

Stop watching a stream callback for the given interest (`SCHEDULE_READ` or `SCHEDULE_WRITE`).

```php
public function defer (float|int $deadline, Closure $Callback): int
```

Schedule a one-shot callback at a wall-clock (`float` seconds) or monotonic (`int` nanoseconds) deadline.

```php
public function repeat (float $interval, Closure $Callback, float $slack = 0.0): int
```

Schedule a fixed-grid monotonic recurring callback receiving its due nanosecond instant; returns a timer ID cancelled via `cancel()`.

```php
public function cancel (int $ID): bool
```

Cancel a one-shot (`defer()`) or recurring (`repeat()`) timer.

```php
public function trap (int $signal, Closure $Handler): void
```

Install a synchronous signal handler on the loop (exclusive per signal per process).

```php
public function untrap (int $signal): bool
```

Release a trapped signal and restore its prior disposition.

```php
public function schedule (Fiber $Fiber, mixed $value = null, int $flag = self::SCHEDULE_READ): bool
```

Schedule a suspended `Fiber` for tick-based, stream/`Readiness` I/O or `Delay` timer resumption.

```php
public function interrupt (Fiber $Fiber, Throwable $Throwable): bool
```

Deliver a `Throwable` at the suspension point of a parked `Fiber`.

```php
public function loop (): void
```

Run the event loop until `destroy()` is called or nothing remains to wait on.

```php
public function destroy (): void
```

Stop the loop, drop all streams/timers/Fibers and restore every trapped signal disposition.

### `Bootgly\ACI\Process\Supervisor`

Constants: `Supervisor::RECYCLE = 75`. Enum: `Bootgly\ACI\Process\Supervisor\Restarts` (`Always`, `Failure`, `Never`).

```php
public function __construct (
   int $workers = 1,
   Restarts $Restarts = Restarts::Failure,
   float $backoff = 0.25,
   float $backoffCap = 30.0,
   float $stability = 5.0,
   int $maxRestarts = 0,
   float $drain = 30.0,
   int $signal = SIGTERM,
   null|Clock $Clock = null,
   null|Logger $Logger = null
)
```

Configure the supervisor pool, restart policy, backoff bounds, stability window (`0.0` disables crash-streak resets), drain timeout (`<= Watcher::HORIZON`), stop signal and optional `Clock`/`Logger`.

```php
public function run (Closure $Worker): bool
```

Fork `$workers` slots executing `Closure(int $index): (int|void)` and supervise until all slots complete, drain finishes, or `$maxRestarts` is exhausted.

```php
public function stop (null|int $signal = null): void
```

Initiate graceful drain: cancel pending reforks, forward the stop signal to live children and escalate stragglers to `SIGKILL` after `$drain`.

### `Bootgly\ACI\Process` lifecycle verbs

```php
public static function check (int $PID, bool $group = false): bool
```

Check whether a PID (or process group `-$PID` when `$group` is true) is alive, respecting `EPERM` and treating Linux zombies as gone.

```php
public function demote (string $user, null|string $group = null, bool $own = false): void
```

Fail-closed privilege transition (`setgid` → `initgroups` → `setuid`) with post-verification and optional `State::own()` handoff.

```php
public function daemonize (
   null|string $directory = null,
   null|int $umask = 0022,
   bool $detach = true,
   float $timeout = 0.0
): int
```

Single-fork daemonization (`setsid`, `claim()`, optional `umask`/`chdir`, `/dev/null` FD detach and optional readiness handshake). Returns daemon PID in the launcher and `0` in the daemon child.

```php
public function announce (string $fault = ''): bool
```

Acknowledge daemon readiness (`''`) or report a startup fault to a waiting `daemonize(timeout: ...)` launcher.

## Next references

- **[Queues](/guide/queues/overview/)** — run supervised multi-worker queue consumers with `--workers`, `--memory` and `--stop-when-empty`.
- **[Scheduler](/guide/scheduler/overview/)** — minute-aligned cron jobs running on `Watcher`.
- **[Selector](/manual/ABI/Events/Selector/overview/)** — the ABI readiness primitive underlying `Watcher`.
