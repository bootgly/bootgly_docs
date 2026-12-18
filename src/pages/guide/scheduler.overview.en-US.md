# Scheduler

Bootgly ships a native, dependency-free job scheduler at `Bootgly\ACI\Schedule`. Declare
cron-style jobs in one file, run them with a single worker command, and get overlap
prevention, missed-run catch-up and lifecycle events out of the box. The cron engine is
written from scratch — no Composer dependency.

> [!NOTE]
> This is the **job scheduler** (wall-clock cron jobs), distinct from the async I/O
> `Bootgly\ACI\Events\Scheduler` (Fiber loop) and [`Events\Timer`](/guide/timers/overview/)
> (interval timers). Use
> this one to run a backup at 03:00 or prune a cache every five minutes.

## Declare jobs

Jobs live in a `schedule.php` file at your project root. It returns a
`Closure(Schedule $Schedule): void`:

```php
// schedule.php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ACI\Schedule;
use Bootgly\ACI\Schedule\Catchups;
use Bootgly\ACI\Schedule\Frequencies;

return function (Schedule $Schedule): void {
   $Cache = new Cache(['driver' => 'file']);

   $Schedule->add('backup', BackupJob::class)       // invokable class-string or Closure
      ->repeat(Frequencies::Daily, at: '03:00')     // every day at 03:00
      ->lock()                                       // never overlap with a previous run
      ->recover(Catchups::Once);                     // run once if minutes were missed

   $Schedule->add('cleanup', fn () => $Cache->purge())
      ->repeat('*/5 * * * *');                       // raw 5-field cron, same verb
};
```

The worker looks for `schedule.php` in the booted project directory
(`BOOTGLY_PROJECT->path`), falling back to the working directory (`BOOTGLY_WORKING_DIR`)
when no project is booted.

Every from-scratch `projects create` scaffolds a `schedule.php` with two commented-out
examples — a `heartbeat` closure on a raw `*/5 * * * *` cron and the `backup` job above —
delete-safe, zero jobs until you activate one (`schedule list` says so instead of printing
nothing).

## Set the cadence — `repeat()`

`repeat()` is the single way to define when a job runs. It accepts a `Frequencies` case, a
raw cron string, or a prepared `Cron`:

```php
$Job->repeat(Frequencies::Minutely);             // * * * * *
$Job->repeat(Frequencies::Hourly);               // 0 * * * *
$Job->repeat(Frequencies::Daily, at: '03:00');   // 0 3 * * *
$Job->repeat(Frequencies::Weekly, at: '08:30');  // 30 8 * * 0  (Sunday)
$Job->repeat(Frequencies::Monthly);              // 0 0 1 * *
$Job->repeat('*/5 9-17 * * 1-5');                // raw cron string
```

The native cron engine parses the standard five fields (`minute hour day-of-month month
day-of-week`) and supports `*`, lists (`,`), ranges (`a-b`) and steps (`*/n`, `a-b/n`). It
follows Vixie semantics: when **both** day-of-month and day-of-week are restricted, the job
runs when **either** matches.

| Frequency | Cron | `at:` |
|---|---|---|
| `Minutely` | `* * * * *` | — |
| `Hourly` | `<m> * * * *` | minute |
| `Daily` | `<m> <h> * * *` | `HH:MM` |
| `Weekly` | `<m> <h> * * 0` | `HH:MM` (Sunday) |
| `Monthly` | `<m> <h> 1 * *` | `HH:MM` (1st) |

## Prevent overlap — `lock()`

Call `lock()` so a slow run can never overlap the next one. The scheduler takes a
non-blocking exclusive `flock` on `storage/projects/<scope>/schedule/<id>.lock` (or
`storage/schedule/<id>.lock` when unmounted) before dispatching; if the lock is held, the
run is skipped and a `Skipped` event (`'overlap'`) is emitted:

```php
$Schedule->add('report', ReportJob::class)
   ->repeat(Frequencies::Minutely)
   ->lock();   // if last minute's report is still running, skip this minute
```

## Catch up missed runs — `recover()`

If the worker was down across one or more scheduled minutes, `recover()` decides what
happens on the next boot:

```php
$Job->recover(Catchups::Skip);   // default — ignore the gap, resume from now
$Job->recover(Catchups::Once);   // run a single catch-up, then resume
```

The worker calls `Schedule->recover(time())` once on startup. Last-run timestamps are
persisted per job in `storage/projects/<scope>/schedule/state.json` when mounted
(`storage/schedule/state.json` when unmounted), so two projects in the same kit using the
same job id (such as `cleanup`) never share locks or catch-up history.

**Atomic, lock-safe state and corruption recovery.** Constructing `Schedule\State` is strictly
read-only (no `schedule/` directory or lock file is created until the first write). On update,
`Schedule\State` lazily creates the state directory, serializes writes through an exclusive
`flock(LOCK_EX)` on `state.json.lock`, re-reads `state.json` from disk as the single source of
truth so concurrent writers never overwrite one another, writes atomically via
`ABI\IO\FS\File::replace()`, and maintains a sibling `state.json.bak` backup. Directory, lock, and
write errors raise `RuntimeException` rather than failing silently. If `state.json` is corrupted on
disk, `State` recovers automatically from `state.json.bak` (logging a diagnostic and preserving a
`state.json.corrupt` copy on the next update); when no valid backup exists, it logs an error,
preserves the corrupt file, and throws `RuntimeException` instead of silently resetting
`Catchups::Once` baselines to `[]`.

## Run the worker

For a project's `schedule.php`, address the project by name — the command **mounts** the
project environment (configs, i18n, autoloader, log provenance) without running its boot
entry, so a WPI project's server never starts:

```bash
bootgly project App schedule run    # the project's minute-aligned worker loop
bootgly project App schedule list   # read-only: prints jobs and next runs (creates no schedule/ or lock files)
```

The worker registers a PID-qualified instance in the registry, so `bootgly project App
show`, `stop <PID>` and [`logs -f`](/guide/logs/overview/) address it like any other
running instance — and its records carry the project's provenance and the worker's PID as
their `instance`, so `logs --instance=<PID>` isolates one worker.

A `schedule.php` in the kit root (no project) keeps working with the bare form:

```bash
bootgly schedule run    # start the minute-aligned worker loop
bootgly schedule list   # print registered jobs and their next run
```

`schedule run` runs on the portable [`ACI\Events\Watcher`](/guide/workers/overview/) loop: it
recovers missed runs once, then defers each tick to the exact wall-clock minute boundary (zero
`sleep()` polling). It traps `SIGTERM`/`SIGINT`/`SIGQUIT` for immediate graceful shutdown — any
running minute finishes and the worker stops cleanly. Each job runs inside a
`try/catch (\Throwable)`, so one failing job can never kill the worker.

### Live reload without restarting

`schedule run` also traps `SIGUSR2` and `SIGHUP` to re-read `schedule.php` live (invalidating
stat and OPcache entries first):

- When reloading succeeds, the active `Schedule` job set is replaced immediately with zero
  downtime.
- When `schedule.php` throws or fails to return a `Closure`, the error is reported to output
  and `STDERR` and the previous schedule keeps running untouched.

The systemd unit generated by
[`bootgly project <Name> startup`](/manual/Bootgly/essential/projects/overview/#project-startup)
(`bootgly-<Project>.schedule.service`) carries `ExecReload=/bin/kill -USR2 $MAINPID`, and
`bootgly project <Name> reload` sends `SIGUSR2` to running servers and schedule workers (without
signaling queue supervisors), so reloading edited schedules in production is a single command:

```bash
bootgly project App reload
sudo systemctl reload bootgly-App.schedule.service
```

```text
$ bootgly project App schedule list
backup    0 3 * * *      next: 2026-06-12 03:00
cleanup   */5 * * * *    next: 2026-06-11 22:05
```

## Lifecycle events

The scheduler emits domain events through the ABI event bus
(`Bootgly\ABI\Events\Emitter`). Listen to them to log, alert or collect metrics — listeners
are opt-in and cost nothing when none are attached (zero-allocation `check()` guard):

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ACI\Schedule\Events;

Emitter::$Instance->listen(Events::Started,  function (Emission $E) {
   [$id, $Job] = $E->payload;
});
Emitter::$Instance->listen(Events::Finished, function (Emission $E) {
   [$id, $duration] = $E->payload;
});
Emitter::$Instance->listen(Events::Failed,   function (Emission $E) {
   [$id, $Throwable] = $E->payload;
});
Emitter::$Instance->listen(Events::Skipped,  function (Emission $E) {
   [$id, $reason] = $E->payload;
});
```

See the **[Events](/guide/events/overview/)** guide for the full bus API (`Emission`,
priorities, propagation).

| Event | When | Payload |
|---|---|---|
| `Started` | a job is about to run | `$id`, `Job` |
| `Finished` | a job completed | `$id`, `$durationMs` (float) |
| `Failed` | a job threw | `$id`, `Throwable` |
| `Skipped` | a run was skipped | `$id`, `$reason` (`'overlap'` \| `'catchup-skip'`) |

## Reference

- **Engine** — `Bootgly\ACI\Schedule`: `add(id, Task): Job`, `tick(int $timestamp)`,
  `recover(int $now)`. Holds the `Job` collection in `$Schedule->Jobs`.
- **Job** — `Schedule\Job` (fluent config holder): `repeat()`, `lock()`, `recover()`,
  `run()`. A task is an invokable `class-string` or a `Closure`.
- **Cron** — `Schedule\Cron`: `check(int $timestamp): bool` (does this minute match?) and
  `advance(int $from): int` (next matching timestamp).
- **Enums** — `Schedule\Frequencies` (`Minutely`, `Hourly`, `Daily`, `Weekly`, `Monthly`)
  and `Schedule\Catchups` (`Skip`, `Once`).
- **Lock & State** — `Schedule\Lock` (per-job `flock`) and `Schedule\State` (locked,
  atomic JSON last-run map with `state.json.bak` corruption recovery), both isolated under
  `storage/projects/<scope>/schedule/` when mounted (`storage/schedule/` when unmounted) via
  `Bootgly\ABI\Context::locate('schedule/')`. Orchestrated by the engine, never by `Job`.
- **Layering** — `Schedule` is an ACI component that depends only on the ABI layer; the
  `ScheduleCommand` worker lives in the CLI layer and traps `SIGTERM`/`SIGINT`/`SIGQUIT`
  (graceful stop) plus `SIGUSR2`/`SIGHUP` (live reload of `schedule.php`).
- **Project mount** — `Bootgly\API\Projects\Project->mount(): void` prepares the project
  environment (`BOOTGLY_PROJECT` constant, `Bootgly\ABI\Context`, log provenance, configs,
  i18n catalogs, Composer autoload) without running the boot entry closure — what
  `project <Name> schedule` uses so a worker can execute project code with no server started.
  `boot()` = `mount()` + entry.

## Next references

- **[Background Workers](/guide/workers/overview/)** - portable `Watcher` loop and `Process\Supervisor`.
- **[Cache](/guide/cache/overview/)** - prune or warm caches from a scheduled job.
- **[Configuration](/guide/configuration/overview/)** - load scoped configs and `.env` values.
- **[Performance](/guide/performance/overview/)** - tune workers, pools and concurrency.
