# Poll

`Poll` is the event loop every TCP-based server worker — `TCP_Server_CLI`, `HTTP_Server_CLI` and
`WS_Server_CLI` — selects automatically on **PHP 8.6+** when the native `Io\Poll` API is available
(`epoll` on Linux, `kqueue` on BSD/macOS, `poll()` elsewhere). On PHP 8.5, workers fall
back to [Select](/manual/WPI/Events/Select/overview/) automatically with zero configuration.

It keeps the same contracts as `Select` — reactor, Fiber scheduler, one-shot and recurring timers,
POSIX signals and admission capacity — while storing interest sets in the kernel instead of
rebuilding `fd_set` bitmaps on every pass. Each wait scales with the **ready** descriptors rather
than the total registered, and no `FD_SETSIZE` (`1 024`) ceiling limits per-worker connections.
On `epoll`, read interests are edge-triggered, so a worker holding thousands of idle connections
pays nothing for them on each wait (see
[Edge-triggered readiness on epoll](#edge-triggered-readiness-on-epoll)).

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
accept-and-shed descriptor reserve so a finite `RLIMIT_NOFILE` cannot trap the listener in an
`EMFILE` accept spin.

## Embedded dependency clients past 1 024 descriptors

When a `Poll` worker holds more than 1 024 client sockets, newly opened dependency sockets receive
OS file descriptors above `FD_SETSIZE`. Built-in adopted clients — `$Response->Resources->HTTP`,
S3 multipart uploads, `Database` / `KV` pools, `UDP_Client_CLI` and `DNS_Client_CLI` — probe
readiness through `Selector::poll()` (which switches transparently to `Io\Poll` at or above
`FD_SETSIZE`), so deferred dependency I/O continues to work normally at high connection counts.

Inside a high-FD `Poll` worker, prefer adopted clients (`$Response->Resources->*` or
`$Client->react($Loop)`) over constructing a standalone un-adopted `TCP_Client_CLI` /
`HTTP_Client_CLI` instance (standalone clients still instantiate a private `Select` loop).

## Edge-triggered readiness on epoll

On the `Epoll` backend, every watcher that reads (`EVENT_CONNECT`, `EVENT_READ`) is registered
edge-triggered with read hang-up (`Event::EdgeTriggered` + `Event::ReadHangUp`); write-only
watchers stay level-triggered. `Kqueue` and `Poll` backends keep level-triggered lists. A
level-triggered read watcher makes PHP 8.6's `Io\Poll\Context::wait()` walk every registered
watcher on every wait, which at tens of thousands of idle connections keeps a worker busy without
serving anything; edge-triggered reads keep that scan off.

The loop keeps level-triggered behavior for every owner: after each wakeup it re-arms each
harvested watcher (`EPOLL_CTL_MOD`) before the next wait, so bytes still queued in the kernel are
reported again. Bytes the kernel cannot see are delivered too:

- **Fibers.** A read wait (`schedule()` / `Readiness::read()`) on a stream that already holds
  unread bytes — in PHP's read buffer or decrypted inside OpenSSL — resumes on the next tick
  instead of waiting for an edge.
- **Custom `add()` owners.** After each `reading()` dispatch, and when `add()` seats an owner on
  a stream that already buffers bytes, the loop checks the stream and dispatches it again on the
  next pass while bytes remain.
- **Accepts.** A listener accepts its whole backlog per readiness.

An owner that proves it drained the socket can skip the re-arm by implementing
`Bootgly\WPI\Connections\Drain`. The built-in TCP server and client transports and the
WebSocket relay do. A custom owner may report `$drained = true` only when its last read emptied
the kernel queue on a plain (non-TLS) socket with a stream read buffer of `0`; implementing
`Drain` also opts it out of the buffered-bytes check, so `reading()` must leave nothing in PHP's
buffer or in OpenSSL. Leaving `$drained` `false` is always safe:

```php
use Bootgly\WPI\Connections\Drain;
use Bootgly\WPI\Events\Poll;

final class Reader implements Drain
{
   public private(set) bool $drained = false;

   public function reading (mixed $Socket): void
   {
      $chunk = fread($Socket, 65_536);
      // ... handle $chunk ...

      // ? A short read on a plain, unbuffered socket emptied the kernel queue
      $this->drained = is_string($chunk) && strlen($chunk) < 65_536;
   }
}

stream_set_read_buffer($Socket, 0);
$Loop->add($Socket, Poll::EVENT_READ, new Reader);
```

TCP urgent data (`MSG_OOB`) is not supported on `epoll`. A read stops at the urgent byte, so it is
short with bytes still behind it, and `Io\Poll` has no event for that mark. What the peer sent after
the urgent byte is not lost, but it may be read only with the next bytes that peer sends.

Read waits must consume what they wait for: a Fiber that wakes, reads nothing and waits again
more than `16` times in a row on a stream holding buffered bytes is parked on I/O readiness (the
worker logs once). On `epoll` it then wakes only on new peer bytes or its deadline, while the
level-triggered backends keep reporting the buffered bytes.

If anything registers a level-triggered read watcher on an edge-triggered context, the scan turns
back on: `$Loop->scanning` becomes `true` and the worker logs one warning. With
`collectors: true`, servers register the loop's counters as metrics (see
[Collect transport and loop-lag metrics](/guide/observability/overview/#collect-transport-and-loop-lag-metrics)):

| Metric | Type | Meaning |
|---|---|---|
| `event_loop_poll_scanning` | gauge | `1` while the per-wait scan is on, `0` when edge-clean |
| `event_loop_poll_forced_rearms_total` | counter | Re-arms (`EPOLL_CTL_MOD`) after a wakeup |
| `event_loop_poll_exemptions_total` | counter | Reads that skipped the re-arm through `Drain` |
| `event_loop_poll_revisits_total` | counter | Custom-owner dispatches repeated for buffered bytes |

## TLS, forks and closed descriptors

- **TLS.** OpenSSL decrypts an entire TLS record at once; a read smaller than one record leaves
  decrypted bytes inside OpenSSL with the kernel socket drained, invisible to `Io\Poll`. Server
  connections read `Packages::READ` (64 KiB) per wakeup — covering a full 16 KiB TLS record — and
  every Fiber read wait (`schedule()` / `Readiness::read()`) surfaces `SSL_pending()` automatically
  before waiting. Custom persistent `add()` owners on TLS streams that do not implement `Drain` are
  dispatched again while OpenSSL still holds decrypted bytes; owners that implement it must read
  whole TLS records (at least 16 KiB per wakeup) and never report a TLS read as drained.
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
public bool $edge { get; }
```

Whether the open kernel context uses edge-triggered read interests (`Backend::Epoll`).

```php
public bool $scanning { get; }
```

Whether PHP 8.6's per-wait scan of every watcher is active on the open context: `false` on an
edge-clean `epoll` context, `true` once a level-triggered read watcher joined it (and on level
backends with read watchers).

```php
public int $rearms { get; }
```

Total forced re-arms (`EPOLL_CTL_MOD` with an unchanged mask) the loop issued after wakeups.

```php
public private(set) int $exemptions
```

Read dispatches whose owner proved it drained through `Drain` and skipped the re-arm.

```php
public private(set) int $revisits
```

Custom-owner read dispatches queued again because bytes were still buffered.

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
