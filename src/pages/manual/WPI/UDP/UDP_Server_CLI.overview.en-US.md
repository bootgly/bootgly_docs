# UDP Server CLI

The UDP Server CLI is Bootgly's low-level server for datagram-based protocols. It lets you bind to a UDP port, register a raw datagram handler and run the server in multi-worker modes that fit development, monitoring and background execution.

## Features

| Feature | Description |
|---|---|
| **Datagram-based server** | Receive raw UDP payloads and return raw payloads back to the sender. |
| **Multi-worker runtime** | Start one or more worker processes to handle traffic. |
| **Operational modes** | Run in `Daemon`, `Foreground`, `Interactive`, `Monitor` or `Test` mode. |
| **Worker recovery** | In `Daemon`, `Foreground`, `Monitor` and `Interactive` mode a worker that dies — an application `exit()` with any status, an operator kill, an OOM kill — is reforked from the master loop and serves exactly like the original: its timers tick, it fields its lifecycle signals and it stops with the master. A slot whose workers die before entering their event loop three times in a row (a boot that always fails) is reforked after 0.5 s, doubling up to 5 s, while a worker that served is always reforked at once. A refused fork (a process limit reached) keeps the master and the slot and is retried every second. Run production servers in `Daemon` or `Foreground` mode; `Monitor` and `Interactive` are development consoles. |
| **Simple handler API** | Register a single `on(Events::DatagramReceive, Closure $Callback)` callback for received datagrams. |
| **Bounded peer state** | Apply per-worker global/per-IP retention ceilings, idle expiry and a finite dispatch batch before peer state can exhaust the worker. |
| **CLI controls** | Use commands such as `status`, `stop`, `pause`, `resume` and `reload` in interactive workflows. |
| **Privilege drop support** | Optionally switch to a lower-privilege POSIX user and group after binding the socket. |
| **Pure PHP** | No external server dependency required. |

## Bootstrapping with Projects

In Bootgly, UDP servers are typically started from a Project. The project creates the server, configures it, registers the datagram handler and then calls `start()`.

```php
use Bootgly\API\Projects\Project;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\UDP_Server_CLI;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Events;


return new Project(
   name: 'Demo UDP Server CLI',
   description: 'Demonstration project for Bootgly UDP Server CLI',
   version: '1.0.0',
   author: 'Bootgly',
   exportable: true,

   boot: function (array $arguments = [], array $options = []): void
   {
      $Server = new UDP_Server_CLI(Mode: match (true) {
         isset($options['f']) => Modes::Foreground,
         isset($options['i']) => Modes::Interactive,
         isset($options['m']) => Modes::Monitor,
         default => Modes::Daemon
      });

      $Server->configure(
         new Configs(
            host: '0.0.0.0',
            port: getenv('PORT') ? (int) getenv('PORT') : 9999,
            workers: max(1, (int) shell_exec('nproc') ?: 1)
         )
      );

      $Server->on(Events::DatagramReceive, fn ($input) => $input);

      $Server->start();
   }
);
```

## Quick Start

The minimal public flow is straightforward: configure the socket, register a handler and start the server.

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\UDP_Server_CLI;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Events;


$Server = new UDP_Server_CLI(Modes::Monitor);

$Server->configure(
   new Configs(
      host: '0.0.0.0',
      port: 9999,
      workers: 1
   )
);

$Server->on(
   Events::DatagramReceive,
   static fn (string $input): string => $input
);

$Server->start();
```

This example behaves like an echo server: whatever payload the client sends is returned unchanged.

> [!IMPORTANT]
> Keep the handler focused on the datagram payload you want to accept and reply to. The public API is intentionally simple: receive bytes, return bytes.

## Operation Modes

The constructor accepts `Bootgly\API\Endpoints\Server\Modes`.

| Mode | Description |
|---|---|
| `Modes::Daemon` | Runs in the background without an interactive UI; reforks a worker that dies. |
| `Modes::Foreground` | Stays in the foreground as the container or service process (logs to stdout, `SIGTERM`/`SIGINT` stop it); reforks a worker that dies. |
| `Modes::Interactive` | Keeps the server attached to the terminal so you can issue commands. The prompt does not block supervision: workers are reforked and signals handled while you type (on libedit, an unfinished ESC, ^V or ^R holds timed reforks until the next key). Ctrl-D on an empty line stops the server; a non-terminal stdin (a pipe, `/dev/null`) is read line by line, and once it ends the master keeps supervising until it is stopped. |
| `Modes::Monitor` | Shows live runtime status and is convenient during development. |
| `Modes::Test` | Uses a test-oriented server instance for automated flows. |

## Configuration

`configure()` is variadic over **Configs** value objects — one per concern, applied in any order before
startup. The transport lives in `UDP_Server_CLI\Configs`:

Configuration is a pre-start operation. Calls made after the server reaches `Starting`, `Running`,
`Paused` or `Stopping` are rejected without changing status, transport, admission policy or the
Router already registered in the event loop; use `reload()` for a live replacement. `start()` also
fails closed until one complete, validated transport `Configs` has been committed.

The same value object defines immutable peer-protection boundaries for the configured server.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — | Address to bind to, such as `0.0.0.0` for all interfaces. A name (`localhost`) is resolved once at start, and every worker binds that same address. |
| `port` | `int` | — | UDP port to listen on. |
| `workers` | `int` | — | Number of worker processes. |
| `user` | `null\|string` | `null` | Optional POSIX user to switch to after binding. |
| `group` | `null\|string` | `null` | Optional POSIX group to switch to after binding. |
| `maxConnections` | `int` | `1024` | Maximum retained `ip:port` peers per worker; `0` disables the global ceiling. |
| `maxConnectionsPerIP` | `int` | `256` | Maximum retained peers from one canonical source IP, per worker; `0` disables the per-IP ceiling. |
| `connectionIdleTimeout` | `int` | `30` | Idle-peer lifetime in seconds; `0` disables idle expiry. |
| `maxDatagramsPerTick` | `int` | `64` | Datagram count handled in one read-ready turn before yielding; must be at least `1`. |
| `collectors` | `bool` | `false` | Register each worker's transport and event-loop lag metrics on `Observability::$Instance`. See [Metrics](#metrics). |

```php
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Configs;


$Server->configure(
   new Configs(
      host: '0.0.0.0',
      port: 9999,
      workers: 4,
      user: 'www-data',
      group: 'www-data',
      maxConnections: 1024,
      maxConnectionsPerIP: 256,
      connectionIdleTimeout: 30,
      maxDatagramsPerTick: 64,
   )
);
```

> [!IMPORTANT]
> Every Configs is **named-arguments only**. Its first parameter is a guard slot you never fill, so a positional
> `new Configs('0.0.0.0', 9999, 4)` raises a `TypeError` instead of silently binding the wrong values.

Handing two instances of the same Configs class to one `configure()` call throws an `InvalidArgumentException`, and a
`configure()` that never carried `host`, `port` and `workers` throws an `ArgumentCountError`.

Negative ceilings or idle timeouts, and a dispatch batch below one, throw an
`InvalidArgumentException` while constructing `Configs`.

### Bounding retained peers

`UDP_Server_CLI` retains one lightweight `Connection` state per source `ip:port`, not a
transport connection. Admission checks run before that state is allocated. The global and
per-IP ceilings are **per worker** because `SO_REUSEPORT` gives every worker its own socket,
registry and timer state. With four workers and `maxConnections: 1024`, the deployment can
therefore retain at most 4096 peer states.

The per-IP default limits ordinary source-port churn, while the global ceiling remains the
authoritative memory bound when source addresses are spoofed. Raise `maxConnectionsPerIP`
for a trusted NAT that legitimately represents many active UDP clients. Do not set
`maxConnections` to `0` on an untrusted listener unless an equivalent external memory bound
exists. Disabling `connectionIdleTimeout` also lets one burst occupy finite slots until those
peers close or the worker restarts. Use any `0` opt-out only behind equivalent protection.

Once either ceiling is full, a datagram from a new peer is dropped without a response or
peer allocation. A peer already in the registry continues to be handled at the ceiling.
The source IP is the direct address observed on the UDP socket; there is no proxy-header
equivalent at this transport layer.

One central supervisor per worker expires peers after `connectionIdleTimeout`; receiving a
new datagram refreshes that peer even when stats collection is disabled. The finite
`maxDatagramsPerTick` batch then yields to timers, signals and other ready descriptors during
continuous traffic. The supervisor's nominal interval is no longer than five seconds. An idle peer expires on
the first nominal pass after its timeout while the event loop remains responsive; blocking
application or decoder code can delay that cooperative pass. The batch is a scheduling
fairness bound, not a traffic rate limit.

Each admission stores its server's immutable idle-timeout snapshot. The most recently
constructed manager is the sole admission authority for the process-local registry; replacing
it invalidates older Routers before cleanup callbacks run. The shared supervisor selects the
shortest positive snapshot still represented in its private ledger. Connection I/O authority is
also process-local and is revoked before terminal cleanup. Changing legacy public status or
payload properties cannot restore it after close.

Managed admission is represented by a private `Lease` tied to the actual lifetime of the exact
`Connection` object. Closing removes the peer from active routing, but its global and per-IP slot
is released only after that object is truly dead. Any strong owner&mdash;including a Timer, Reset
observer, callback, application property or executing stack frame&mdash;naturally keeps both the
object and its admission charge alive. The implementation does not inspect object graphs or
classify callback payloads to predict that ownership.

When PHP finalizes the weak-map key, the Lease queues its tokenized release with a
`WeakReference`. Queue draining releases the token only when the reference is still empty. If a
destructor resurrects the `Connection`, its slot stays charged and the queued entry is retained
until a later drain observes the object's actual death. Manager construction, admission,
sweeping, routing and the manager's explicit peer-close path all provide drain boundaries.
Each drain consumes one stable queue snapshot; entries created re-entrantly are preserved for the
next drain. Released callback captures and bounded cyclic collection are finalized while the
lifecycle guard is still active. If cyclic collection cannot quiesce in eight passes, direct
construction remains fail-closed until a later drain completes it. Every drain and terminal scrub
also blocks re-entrant manager construction. A stable terminal peer that is still owned remains
represented by the single supervisor even when idle expiry is disabled, so an otherwise
unreachable PHP cycle is collected on a later bounded sweep.

While live, each UDP `Connection` exposes the established public self-view. After terminal
cleanup, `close()` breaks its backed self-view so an ordinary shell can finalize promptly.
Bootgly still enables PHP's cyclic garbage collector before construction, even when the
process started with `zend.enable_gc=0`, because application owners and re-entrant cleanup
can form independent cycles that must not accumulate across churn waves.

Closing remains terminal even though legacy public status and payload properties stay
mutable. Terminal cleanup reads and clears backed compatibility properties without invoking
their hooks; a virtual override is an opaque application-owned view and is not trusted as
framework state. Cleanup gives re-entrant application destructors a bounded 32-pass budget. A
peer that does not stabilize remains privately retained and charged while the supervisor retries,
so application code cannot force an early slot release. Application destructors should not
mutate a closing connection. Authority is indexed by the immutable peer key in process-keyed,
fixed weak buckets. Before granting a managed object, admission uses its shared finite budget to
revoke every pre-authorized direct generation with that exact key, then revalidates the manager,
key, blacklist and both ceilings after those cleanup callbacks. Exhaustion or re-entrant
occupation rejects the outer admission without overwriting accounting. Terminal close likewise
revokes every authorized same-key generation it observes; a foreign object stored under the
wrong public key loses only that alias and keeps its own peer authority.

Authority grant and ledger publication run as one process-local transaction. A re-entrant
`accept()`, manager `close()` or idle sweep during that transaction fails closed; a later datagram
is the natural retry. If application cleanup interrupts publication, rollback rebuilds the
per-IP, timeout and quarantine counters from the authoritative peer tuples and reconciles the
supervisor before admission resumes. This prevents an asynchronous callback or signal from
interleaving the final ceiling check with ledger commit.

A peer's `check()` and `limit()` act on the source IP the peer was admitted with — rewriting a
connection's public `$ip` changes neither. Once an IP is blacklisted, every peer already admitted
from it is retired on its next datagram, which is then refused like a new peer from that IP.

Network sends and terminal rejections use the readonly `Connection::$id` captured by the
constructor. Mutating or hooking the legacy public `peer` field cannot retarget an authorized
datagram.

Cloned and unserialized `Connection` shells never receive the constructor-seeded process-local
authority or a managed Lease. They are inert for application I/O. Closing one marks only that
shell terminal: it cannot cancel timer identifiers copied from another object or mutate the
managed admission ledgers.

Manager replacement clears the public compatibility mirror with finite work. If that bounded
clear is exhausted while an exact previous manager is still live, Bootgly restores that precise
manager/identity pair and rejects the replacement. Without a live predecessor, the first manager
remains authoritative but fail-closed and leaves the final mirror generation untouched. That
generation is neither trusted as authority nor parked as a substitute manager. Manager
construction is itself transactional: cleanup callbacks cannot construct a nested manager, and
an unexpected failure restores the exact prior live authority pair.

The central supervisor covers peers admitted by `UDP_Server_CLI`. Extensions that construct
the internal `Connection` class directly remain outside admission accounting and keep their
legacy per-object expiry timer only while connection stats are enabled. Timer setup uses immutable
constructor input and raw backed storage, so property hooks cannot orphan a timer. A direct object
created during manager construction, admission, withdrawal, Lease draining, terminal cleanup, or
while its exact peer key is reserved starts without I/O authority. A later managed admission also
revokes pre-existing direct authority for that key before it commits. Direct construction does not
create the managed admission Lease described above; outside those guarded boundaries its cleanup
and lifetime remain separate from the server's global and per-IP ledgers.

### Port exclusivity

The server owns its UDP port: while a worker holds it, no socket of another account can share it, so no
other account can read the datagrams sent to it or answer in its place.

- `start()` refuses a port another socket already holds — of another account, of another project of
  the same account, or a leftover process — and exits with status 1:
  "Could not bind to 0.0.0.0:9999 exclusively: Address already in use. Another socket — possibly another
  account's — holds this UDP port." Starting the same project again keeps its own message,
  "Another instance is already running on port 9999."
- While a worker holds the port, a bind by any other account is refused. The workers share the port
  among themselves with `SO_REUSEPORT`; a socket of the **same** account that also sets `SO_REUSEPORT`
  can still join, as the kernel trusts the same account — run separate services under separate accounts.
- The port is briefly free when every worker is down — during a reload, or when all workers died at
  once. Any local account can bind it then: it receives every datagram sent to the port, and can answer
  as the server, until it lets go. The server logs it and its workers retry with the usual backoff
  (0.5 s doubling up to 5 s), serving again once it is gone (a same-account `SO_REUSEPORT` socket is
  joined instead, as above); a reload never stops the server for it. On a shared host, keep services
  under separate accounts.
- When a reload changes the configured non-ephemeral UDP port (or moves to a non-overlapping address on
  the same port), reload preflight probes the new endpoint exclusively before stopping workers. When the
  reload switches to a different port in the same storage directory, preflight also performs a
  non-blocking instance-lock check on the target port without creating any lock file. If another socket
  or another Bootgly instance already holds the target port, the reload aborts cleanly with a logged
  error citing the port and the running server keeps answering on its original port.
- When a reload widens or changes the bind address across an overlapping endpoint (for example from
  `127.0.0.1:9999` to `0.0.0.0:9999`) and the new bind hits `EADDRINUSE` because another socket holds a
  sibling address (such as `127.0.0.2:9999`), the reloaded master logs a warning and falls back to the
  previously served endpoint so traffic keeps being answered instead of entering a bind-retry loop (and
  fails closed with an error if the fallback endpoint cannot be bound either). When the endpoint is
  unchanged, the same-port reload-gap retry above still applies.
- The server needs the `sockets` extension (`php-sockets`) to bind this way; without it, `start()` exits
  with "UDP_Server_CLI needs ext-sockets to bind its port exclusively (install php-sockets)."

### Privilege Dropping

If you bind to a privileged port, you can start as root and drop to a lower-privilege POSIX account after the socket is created.

> [!WARNING]
> `user` and `group` rely on POSIX functions and are only useful on supported systems when the process starts with enough privileges.

### Metrics

`collectors: true` makes each worker register its transport metrics — connections (peers) accepted, closed,
open and refused by reason, bytes and datagrams received and sent — and the lag of its event loop on the
observability registry (`Observability::$Instance`, built in the worker when none is set):

```php
use Bootgly\ACI\Observability;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Configs;


Observability::$Instance = new Observability;   // before start(): every worker inherits it

$Server->configure(
	new Configs(
		host: '0.0.0.0',
		port: 5353,
		workers: 4,
		collectors: true
	)
);
```

The series are named `server_*` with `transport="udp"`, plus `event_loop_lag_seconds`; each worker
keeps its own totals and `stats reset` never zeroes them. With `collectors: false` (the default) nothing
is registered and no timer is armed. See [Collect transport and loop-lag metrics](/guide/observability/overview/#collect-transport-and-loop-lag-metrics)
for every series and refusal reason.

## Datagram Handler

Register the receive handler with `on()`:

```php
$Server->on(
   Events::DatagramReceive,
   function (string $input): string {
      return strtoupper($input);
   }
);
```

This is the main consumer-facing extension point for `UDP_Server_CLI`.

### Handler Contract

| Side | Contract |
|---|---|
| Input | Raw datagram payload received by the server. |
| Output | Raw payload to be sent back as the server response. |
| Execution | Runs in worker processes while the server is active. |
| Empty datagram | A zero-length datagram is counted as a read error and never delivered; it does not end the batch of datagrams queued behind it. |

Because UDP is datagram-oriented, design the callback around self-contained messages instead of connection sessions.

## CLI Commands

When running interactively, the server exposes commands such as:

- `status`
- `stop`
- `pause`
- `resume`
- `reload`
- `monitor`
- `stats` (`stats reset` zeroes the counters)
- `connections`
- `help`

These are useful for operating and observing the running server from the terminal.

`connections` prints each worker's peers, numbered, as an allowlist of fields — `status`, `IP`,
`port`, `expiration`, `started`, `used`, `writes`, `timers`, `input bytes`, `output bytes`,
`consumed bytes`, `rejected`, `decoder` and `encoder` (`DEFAULT` or `CUSTOM`) and `decoded` (`NONE`
or `PRESENT`) — and closes with `Connections diagnostic complete.` (after `No active peer.` when
there is none). A datagram and a reply are represented by their lengths only, never by their bytes,
and an error thrown inside the command is caught instead of ending the worker. Since 1.0.12.

## Notes for Consumers

- `UDP_Server_CLI\Configs` does **not** expose SSL/TLS or DTLS options.
- UDP is message-oriented and does not provide the same delivery guarantees as TCP.
- This server handles raw UDP; it does not implement QUIC or HTTP/3. Its admission caps,
  dispatch fairness and lifetime authority are reusable foundations, but QUIC additionally needs
  connection IDs, migration, anti-amplification, TLS 1.3, streams and congestion control.
- Pausing is a console feature: in `Interactive` mode, `pause` (or `SIGTSTP` / Ctrl+Z to the master)
  stops the workers from reading and `resume` (or `SIGCONT`) restarts them; in `Monitor` the first
  Ctrl+Z switches to `Interactive`. `Daemon` and `Foreground` ignore `SIGTSTP`. A paused worker keeps
  its socket bound, so datagrams sent meanwhile are neither refused nor answered: they queue in its
  receive buffer (the kernel drops what overflows it) and are answered after the resume.
  A worker whose socket the selector refuses on resume (its entries taken by dependency waits) logs a
  critical message, stays `Paused` and retries every second until it gets back in — it never reports
  `Running` while reading nothing. A `pause()` cancels a pending retry and the worker stays
  `Paused`; a successful `resume()` cancels it too.
- A start whose worker socket the event backend could not watch (a process already holding about
  FD_SETSIZE descriptors) is refused before any worker is forked:
  "Listener rejected by the event backend during startup." and exit status 1. A worker that cannot
  register its socket logs a critical message and exits instead of serving nothing. The master reforks
  it at once twice, then after 0.5 s doubling up to 5 s for as long as it keeps failing: keep the
  process's descriptor count well below FD_SETSIZE.
- Every worker — forked at start, reforked after a death or forked by a reloaded master — serves
  under the signal mask the launcher held when it called `start()`. A launcher that blocks `SIGTERM`
  or `SIGALRM` therefore gets workers that cannot field them. The worker hands the server's signals
  to its event loop, which runs their handlers between callbacks (see
  [Select](/manual/WPI/Events/Select/overview/)).
- In `Interactive` mode, a worker reforked while the server is paused starts paused and joins the next
  resume.
- Since v1.6.0, a reload (`SIGUSR2` / `reload`) runs an isolated, read-only preflight check up to
  `start()` before stopping workers — validating syntax, configuration, handler wiring, host
  resolution, state writability, target instance-lock availability when switching ports, and
  exclusive availability of a changed non-overlapping non-ephemeral UDP endpoint without binding
  the live serving port or running application `register_shutdown_function()` callbacks (bounded by
  `UDP_Server_CLI::$preflightTimeout`, default `10` seconds; see [Reload](/guide/reload/overview/)).
  If preflight fails, the reload is aborted and the running workers keep serving. If a reload widens
  to an overlapping wildcard address whose sibling IP is occupied by another socket, the reloaded
  master logs a warning and falls back to the previously served endpoint; if the previous endpoint
  is also temporarily held (`EADDRINUSE`, such as by an orphan `pcntl_fork()` child still holding
  the old socket), the master keeps the previous endpoint with a warning so workers serve once they
  can bind it (datagrams may be lost while the other socket stays open), failing closed only on
  other bind errors or lock conflicts. If any file loaded during preflight changes on disk while workers
  are stopping, the master re-runs preflight before replacing its process image; if that re-check
  fails, the reload aborts, the interactive command prompt remains armed, and the master respawns
  live workers from the running in-memory image.
- For symlink-flip deploys (such as `current -> releases/2`), `start()` preserves both the invoked
  entry path and the invoked working directory (`PWD`, or the matching ancestor directory of an
  absolute entry path — such as a systemd `WorkingDirectory=/srv/app/current` unit where `PWD` is
  unset) without resolving symlinks when they point to the same file or directory (or across a
  reload handoff if the symlink flipped again while booting). Starting with `php current/udp.php`,
  `cd current && php udp.php`, or `cd current && php /srv/app/current/udp.php` therefore reloads
  into the new release target and resolves relative `require` paths against the new release while
  closing the previous release's script descriptor. If the entry script calls `chdir()` before
  `start()`, starting with an absolute symlink path (for example `php /srv/app/current/udp.php`) is
  safest so resolution does not depend on `PWD`.
- A stop signal (`SIGTERM`, `SIGINT`, `SIGQUIT`, `SIGHUP`) that arrives while a reload is under way
  stops the server instead of being lost in the re-executed master.
- As PID 1 — a container whose entrypoint runs the server without an init — the master also reaps
  the orphans it inherits, such as background processes a handler started, so they never pile up
  as zombies. Run containers in `Foreground` mode: a `Daemon` launcher exits once the daemon is up,
  which ends a container whose entrypoint it is.

## Full Example

```php
use Bootgly\API\Projects\Project;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Interfaces\UDP_Server_CLI;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Configs;
use Bootgly\WPI\Interfaces\UDP_Server_CLI\Events;


return new Project(
   name: 'Demo UDP Server CLI',
   description: 'Demonstration project for Bootgly UDP Server CLI',
   version: '1.0.0',
   author: 'Bootgly',
   exportable: true,

   boot: function (array $arguments = [], array $options = []): void
   {
      $Server = new UDP_Server_CLI(Mode: match (true) {
         isset($options['f']) => Modes::Foreground,
         isset($options['i']) => Modes::Interactive,
         isset($options['m']) => Modes::Monitor,
         default => Modes::Daemon
      });

      $Server->configure(
         new Configs(
            host: '0.0.0.0',
            port: getenv('PORT') ? (int) getenv('PORT') : 9999,
            workers: max(1, (int) shell_exec('nproc') ?: 1)
         )
      );

      $Server->on(Events::DatagramReceive, fn ($input) => $input);

      $Server->start();
   }
);
```

## Reference

### `UDP_Server_CLI`

```php
public static int $preflightTimeout = 10;
```

Maximum time in seconds the master waits for the reload preflight child to reach `start()`
(clamped to `1`–`86400` seconds). Cited in the `Reload aborted` timeout log when exceeded. The
running master's value applies during a reload, so raising it requires a stop/start once before
later reloads use the new budget. Since v1.6.0.

```php
public function __construct (
   Modes $Mode = Modes::Monitor
)
```

Creates the UDP server shell in the selected operational mode.

```php
public function configure (Configuring ...$Configs): self
```

Applies each configuration concern atomically before startup. A running server rejects
reconfiguration without mutating its active transport, policy or Router.

### `UDP_Server_CLI\Configs`

```php
public function __construct (
   Argument $Named = Argument::Undefined,
   null|string $host = null,
   null|int $port = null,
   null|int $workers = null,
   null|string $user = null,
   null|string $group = null,
   int $maxConnections = 1024,
   int $maxConnectionsPerIP = 256,
   int $connectionIdleTimeout = 30,
   int $maxDatagramsPerTick = 64,
   bool $collectors = false
)
```

Creates the transport configuration and fixes worker-local peer-retention boundaries for
that server. Global, per-IP and idle values of `0` explicitly disable that boundary.
