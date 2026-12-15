# Poll

`Poll` is the event loop every TCP-based server worker — `TCP_Server_CLI`, `HTTP_Server_CLI` and
`WS_Server_CLI` — selects automatically on **PHP 8.6+** when the native `Io\Poll` API is available
(`epoll` on Linux, `kqueue` on BSD/macOS, `poll()` elsewhere). On PHP 8.4 and 8.5, workers fall
back to [Select](/manual/WPI/Events/Select/overview/) automatically with zero configuration.

It keeps the same contracts as `Select` — reactor, Fiber scheduler, one-shot and recurring timers,
POSIX signals and admission capacity — while storing interest sets in the kernel instead of
rebuilding `fd_set` bitmaps on every pass. Each wait scales with the **ready** descriptors rather
than the total registered, and no `FD_SETSIZE` (`1 024`) ceiling limits per-worker connections.

## Automatic selection and inspecting the active loop

Servers pick `Poll` automatically whenever `Io\Poll\Context` exists; no knob is needed. Inside a
worker — a route handler, for example — you can check the active loop, its OS backend and its
current descriptor capacity:

```php
use Bootgly\WPI\Events\Capacity;
use Bootgly\WPI\Events\Poll;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Loop = HTTP_Server_CLI::$Event;

if ($Loop instanceof Poll) {
   $backend = $Loop->Backend?->name; // e.g. 'Epoll', 'Kqueue', 'Poll'
   $capacity = $Loop->capacity;      // process open-file budget (or PHP_INT_MAX)
}
```

`$Loop->Backend` is `null` until the first descriptor is admitted (in a server worker, the
listening socket is admitted before any request runs).

## High concurrency: sizing `RLIMIT_NOFILE`, `maxConnections` and `headroom`

With `Select`, each worker stops at `Select::CAPACITY` (`1 000` entries per descriptor table).
With `Poll`, `$Loop->capacity` follows the process's soft `RLIMIT_NOFILE` minus the descriptors
already open when first read and an explicit reserve for the kernel context and accept-and-shed
slot (or `PHP_INT_MAX` when `RLIMIT_NOFILE` is unlimited).

Raise the process open-file limit and `maxConnections` together when holding tens of thousands of
concurrent connections per worker:

```bash
ulimit -n 65536
```

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Server->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 16,
      maxConnections: 32_000, // per worker (default: 10 000; 0 = unlimited)
      headroom: 64            // reserved for listener + deferred DB/KV/HTTP-client waits
   )
);
```

Each worker's accept gate still caps clients at `min(maxConnections, $Event->capacity - headroom)`
(with `maxConnections: 0` removing the global cap). Even with `headroom: 0`, `Poll` keeps its
accept-and-shed descriptor reserve so a finite `RLIMIT_NOFILE` cannot trap the level-triggered
listener in an `EMFILE` accept spin.

## Embedded dependency clients past 1 024 descriptors

When a `Poll` worker holds more than 1 024 client sockets, newly opened dependency sockets receive
OS file descriptors above `FD_SETSIZE`. Built-in adopted clients — `$Response->Resources->HTTP`,
S3 multipart uploads, `Database` / `KV` pools, `UDP_Client_CLI` and `DNS_Client_CLI` — probe
readiness through `Selector::poll()` (which switches transparently to `Io\Poll` at or above
`FD_SETSIZE`), so deferred dependency I/O continues to work normally at high connection counts.

Inside a high-FD `Poll` worker, prefer adopted clients (`$Response->Resources->*` or
`$Client->react($Loop)`) over constructing a standalone un-adopted `TCP_Client_CLI` /
`HTTP_Client_CLI` instance (standalone clients still instantiate a private `Select` loop).

## TLS, forks and closed descriptors

- **TLS.** OpenSSL decrypts an entire TLS record at once; a read smaller than one record leaves
  decrypted bytes inside OpenSSL with the kernel socket drained, invisible to `Io\Poll`. Server
  connections read `Packages::READ` (64 KiB) per wakeup — covering a full 16 KiB TLS record — and
  every Fiber read wait (`schedule()` / `Readiness::read()`) surfaces `SSL_pending()` automatically
  before waiting. Custom persistent `add()` owners on TLS streams must likewise read at least
  16 KiB per wakeup.
- **Forks.** An `Io\Poll\Context` belongs to the process that created it. A forked child abandons
  the inherited kernel context without touching the parent's watches and creates its own on
  `loop()`, `add()`, `del()`, `schedule()`, `interrupt()`, `destroy()`, or at shutdown. Never call
  raw `fclose()` on an inherited watched stream in a child before touching the loop — PHP's stream
  close hook would remove that descriptor from the parent's kernel context too (upstream
  `php/php-src#25611`). Likewise, a non-self-deleting read/write callback that forks inside `loop()`
  should stop the loop (`$loop = false` / `destroy()`) or `exec`/`exit` in the child rather than
  returning into sibling ready sockets of the same wakeup batch.
- **Closed descriptors.** Closing a watched stream removes it from the kernel silently. Fibers
  awaiting a closed descriptor are released on the next pass (for up to 64 awaited descriptors, or
  after a short bounded cooldown for larger wait sets); persistent owners closed without `del()`
  are swept every 1 024 passes.
- **Timers and signals.** `Poll` implements `Repeating` (`repeat()` / `cancel()`) and `Signalling`
  (`trap()` / `untrap()`) with the same semantics documented in the
  [Timers guide](/guide/timers/overview/) and [Select](/manual/WPI/Events/Select/overview/).
  Signal handlers run synchronously on the loop between callbacks; mutating or re-entering `Poll`
  from an asynchronous `pcntl_async_signals(true)` handler is outside the `Signalling` contract.

## Reference

`Bootgly\WPI\Events\Poll` implements `Events`, `Loops`, `Scheduler`, `Cancelling`, `Repeating`,
`Signalling` and `Capacity`.

```php
public const float RESOLUTION = 0.001
```

Shortest recurring interval in seconds (`repeat()` raises smaller values up to it).

```php
public const float HORIZON = 1_000_000_000.0
```

Longest recurring interval in seconds (~31 years); longer intervals throw `InvalidArgumentException`.

```php
public null|Backend $Backend { get; }
```

The concrete `Io\Poll\Backend` selected by `Backend::Auto`, or `null` until the first descriptor is
admitted.

```php
public int $capacity { get; }
```

Descriptors this loop can watch at once: soft `RLIMIT_NOFILE` minus currently open descriptors and
the context/accept-shed reserve (`PHP_INT_MAX` when `RLIMIT_NOFILE` is unlimited, floored at `2`,
or `0` transiently under `EMFILE`). Measured lazily on first read and cached until post-fork
renewal or `destroy()`.

```php
public int $parked { get; }
```

Peak number of scheduled waiters (tick queue, awaited descriptors and `Delay` sleepers) observed on
this reactor.

```php
public private(set) int $wakeNS
```

Monotonic `hrtime(true)` timestamp captured once per dispatching wakeup for hot read callbacks to
reuse.

```php
public function __construct (Connections &$Connections)
```

Creates the `Poll` reactor bound to `$Connections`. Throws `LogicException` when `Io\Poll\Context`
is not available (PHP < 8.6).

```php
public function add ($Socket, int $flag, mixed $payload): bool
```

Admits `$Socket` for `EVENT_CONNECT`, `EVENT_READ` or `EVENT_WRITE`. Returns `false` for
unsupported flags (including `EVENT_EXCEPT`) or descriptors the kernel refuses (regular files,
`php://memory`, closed streams).

```php
public function del ($Socket, int $flag): bool
```

Removes `$flag` interest for `$Socket`. Drops the kernel watcher immediately outside `loop()` (so
the stream is not pinned open), or reconciles it before the next wait inside `loop()`.

```php
public function loop (): void
```

Runs the reactor until `$loop` becomes `false` or `destroy()` is called. Non-reentrant: calling
`loop()` recursively throws `LogicException`.

```php
public function schedule (Fiber $Fiber, mixed $value = null, int $flag = self::SCHEDULE_READ): bool
```

Schedules a suspended Fiber for tick or I/O readiness resumption (`resource` or `Readiness`).
Regular files, `php://temp` and `/dev/null` resume on the next tick; unpollable streams
(`php://memory`, directories, closed streams) are rejected into the Fiber with `RuntimeException`.
A `Bootgly\ACI\Events\Delay` parks the Fiber on one monotonic one-shot timer and resumes it when
the delay elapses (what `Response::sleep()` suspends with); `interrupt()`, a cancelled generation
and `destroy()` withdraw the seat and its timer together.

```php
public function bind (Fiber $Fiber, Closure $Enter, Closure $Leave): void
```

Binds enter/leave execution-segment hooks around every resumption of `$Fiber`.

```php
public function interrupt (Fiber $Fiber, Throwable $Throwable): bool
```

Withdraws a parked `$Fiber` from tick/I/O queues and throws `$Throwable` at its suspension point.

```php
public function defer (float|int $deadline, Closure $Callback): int
```

Registers a one-shot callback (`float` wall-clock `microtime(true)` seconds or `int` monotonic
`hrtime(true)` nanoseconds). Returns its timer id.

```php
public function repeat (float $interval, Closure $Callback, float $slack = 0.0): int
```

Registers a fixed-grid monotonic recurring callback every `$interval` seconds (optional `$slack`
for shared wakeups). Returns its timer id.

```php
public function cancel (int $ID): bool
```

Cancels a one-shot or recurring timer registered with `defer()` or `repeat()`.

```php
public function trap (int $signal, Closure $Handler): void
```

Installs `$Handler` to run on the loop between callbacks whenever the process receives `$signal`.

```php
public function untrap (int $signal): bool
```

Releases `$signal` and restores its prior disposition.

```php
public function destroy (): void
```

Empties all watched sets, drops the kernel context, cancels timers, restores trapped signals,
stops the loop and safely reaps parked Fibers.
