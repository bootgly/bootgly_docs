# TCP Client CLI

The TCP Client CLI is Bootgly's low-level outbound TCP client for custom protocols, load generation and event-driven socket workflows. It is the foundation beneath higher-level clients and a practical way to script raw TCP traffic from pure PHP.

## Features

| Feature | Description |
|---|---|
| **Async connect** | Opens sockets with `STREAM_CLIENT_ASYNC_CONNECT` and completes connection flow through the event loop. |
| **Callback-based API** | Exposes hooks for worker boot, connection, disconnection, reads and writes. |
| **Multi-worker mode** | Can fork workers for benchmarking or coordinated outbound load. |
| **Raw package I/O** | Reads and writes raw socket payloads without imposing a protocol format. |
| **SSL/TLS** | Supports TLS through PHP stream context SSL options. |
| **Monitor mode** | Keeps the master process attached while workers run, useful for observation and benchmarks. |
| **Pure PHP** | No cURL or external extension required. |

## Quick Start

For a single TCP connection, configure the client, enqueue bytes on connect, switch to read mode after writing and close when you are done.

```php
use Bootgly\WPI\Interfaces\TCP_Client_CLI;
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Events;


$Client = new TCP_Client_CLI;

$Client->configure(
	new Configs(
		host: '127.0.0.1',
		port: 8080
	)
);

$Client
	->on(Events::ClientConnect, function ($Socket, $Connection) {
		$Connection->output = "PING\r\n";

		$Connection->Client->Event->add(
			$Socket,
			$Connection->Client->Event::EVENT_WRITE,
			$Connection
		);
	})
	->on(Events::DataRead, function ($Socket, $Connection, $Package) {
		echo $Package->input;
		$Connection->close();
	})
	->on(Events::DataWrite, function ($Socket, $Connection, $Package) {
		$Connection->Client->Event->add(
			$Socket,
			$Connection->Client->Event::EVENT_READ,
			$Connection
		);
	});

$Client->start();
```

The demo project uses monitor mode and a simple HTTP request payload to drive the server for 10 seconds:

```php
$Client
	->on(Events::WorkerStarted, function ($Client) {
		$Socket = $Client->connect();

		if ($Socket) {
			$Client->Event->loop();
		}
	})
	->on(Events::ClientConnect, function ($Socket, $Connection) {
		$Connection->output = "GET / HTTP/1.1\r\nHost: localhost:8080\r\n\r\n";

		$Connection->Client->Event->add($Socket, $Connection->Client->Event::EVENT_WRITE, $Connection);
	});
```

## Modes

The constructor accepts one of the client mode constants.

| Mode | Description |
|---|---|
| `TCP_Client_CLI::MODE_DEFAULT` | Single-process mode. Calls `connect()` and enters the event loop automatically when no custom `Events::WorkerStarted` hook is provided. |
| `TCP_Client_CLI::MODE_MONITOR` | Runs workers and keeps the master process alive in monitor mode until you stop it. |
| `TCP_Client_CLI::MODE_TEST` | Lightweight mode that skips process/commands infrastructure for tests or internal harnesses. |
| `TCP_Client_CLI::MODE_EMBEDDED` | Library mode for a client that lives inside another process — typically an HTTP server worker. It skips the process/commands infrastructure like `MODE_TEST` and additionally leaves the global debugging `Vars` untouched: the host process owns all of that. Pair it with `react()` to run on the host's reactor. |

## Configuration

`configure()` is variadic over **Configs** value objects — one per concern, applied in any order.
The transport lives in `TCP_Client_CLI\Configs`:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | — | Remote host or IP to connect to. |
| `port` | `int` | — | Remote TCP port. |
| `workers` | `int` | `0` | Number of worker processes to fork. |
| `secure` | `null\|array` | `null` | PHP stream context secure SSL/TLS options for TLS negotiation. |

```php
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Configs;


$Client->configure(
	new Configs(
		host: 'secure.example.com',
		port: 443,
		workers: 4,
		secure: [
			'peer_name' => 'secure.example.com',
			'verify_peer' => true,
			'verify_peer_name' => true,
		]
	)
);
```

> [!IMPORTANT]
> Every Configs is **named-arguments only**. Its first parameter is a guard slot you never fill, so a positional
> `new Configs('secure.example.com', 443)` raises a `TypeError` instead of silently binding the wrong values.

Handing two instances of the same Configs class to one `configure()` call throws an `InvalidArgumentException`, and a
`configure()` that never carried `host` and `port` throws an `ArgumentCountError`.

## Hooks

Register runtime callbacks through `on()`:

| Event | Signature | Purpose |
|---|---|---|
| `Events::WorkerStarted` | `Closure(TCP_Client_CLI $Client)` | Runs when a worker instance boots, useful for custom connect logic. |
| `Events::ClientConnect` | `Closure($Socket, $Connection)` | Runs once per dial, when the connection object is established and ready. Closing the connection here ends the dial: `connect()` returns `false` and, with a resolver, no other address is tried. A throw closes the connection too, and leaves `connect()`. |
| `Events::ClientDisconnect` | `Closure($Connection)` | Runs after the socket is closed and removed from the client pool. |
| `Events::DataWrite` | `Closure($Socket, $Connection, $Package)` | Runs after data is written, typically to switch the socket into read mode. |
| `Events::DataRead` | `Closure($Socket, $Connection, $Package)` | Runs after inbound data is read. |

> [!IMPORTANT]
> `Connection` inherits the package state, so the same object carries socket metadata plus `output`, `input`, counters and expiration metadata.

## Reactor adoption

Every client instance owns its own `Select` reactor, built in the constructor over its own `Connections` and readable as `$Client->Event`. That is the default: the client drives its own event loop and `start()` runs it.

A client embedded in another runtime must not do that — a second loop inside a process that already has one never gets to run. `react()` hands the client the reactor that runtime already owns:

```php
$Client->react($Event);
```

From that call on the client is *adopted*:

- `$Client->owned` becomes `false`.
- `start()` throws a `LogicException`. Event-driven mode owns the reactor by definition, so the two ownership models are exclusive.
- `halt()` never destroys the loop; it releases only this client's own accounting.

Adoption must come before any connection is opened — calling `react()` afterwards throws a `LogicException`.

### The wait bridge

An adopted client must not block either: a blocking `stream_select()` inside a worker freezes every other connection that worker serves. `schedule()` installs the bridge that turns those blocking waits into parks:

```php
$Client->schedule(function (mixed $value = null): void {
	Fiber::suspend($value);
});
```

The bridge is a closure that receives a `Readiness` — or a raw resource, or `null` — and suspends the calling Fiber on it. The host is then responsible for resuming that Fiber once the readiness arrives, which on the reactor side is `schedule (Fiber $Fiber, mixed $value = null, int $flag = self::SCHEDULE_READ): bool`. It is the same contract the HTTP server's response resources use.

With a bridge installed, and only while the call runs on a Fiber, the blocking waits of a dial become parks:

- **The name's lookup parks** when `$Resolution` is the [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) node and the client runs on a server worker's reactor: the queries go out and the Fiber waits on the worker's loop (see [Dialing a name](#dialing-a-name)).
- **`connect()` parks on write readiness.** One non-blocking probe comes first, so a dial that resolved immediately never pays a reactor round trip. Then finite 1 s slices: every slice re-proves the dial deadline — `connectTimeout`, narrowed by `$deadline` and `$monotonicDeadline` when those are set — on both the wall and the monotonic clock, and every wake re-probes the socket without blocking.
- **The TLS handshake parks on read readiness**, in the same 1 s slices against the same two deadlines, between `stream_socket_enable_crypto()` attempts.

Failure stays deterministic — the client never spins:

| Situation | Result |
|---|---|
| The bridge stops suspending | A tripwire counts 8 consecutive waits that returned in under 100 µs with the socket still not ready, then fails the dial (or the handshake) and logs it. |
| The reactor rejects the socket | A `selector admission` rejection — the fd budget is exhausted — fails the dial (or the handshake) deterministically and logs it. |
| The bridge raises anything else | The exception propagates to the caller. In the handshake it is rethrown after the connection is closed, never laundered into a TLS failure. |
| The Fiber is unwound mid-dial | The socket is closed in a `finally`. It is registered in no reactor yet, so nothing else would close it. |

Adoption and the bridge are the mechanism, not the everyday API. The ready-made forms are [`HTTP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/overview/) in embedded mode and the HTTP response resource reached as `$Response->Upstream`, both of which wire `react()` and `schedule()` for you — see their own pages. Reach for `TCP_Client_CLI` directly only when you are embedding a raw TCP protocol into a host runtime.

```php
use Bootgly\WPI\Interfaces\TCP_Client_CLI;
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Configs;


// $Event is the host runtime's reactor; this code runs on a Fiber it drives.
$Client = new TCP_Client_CLI(TCP_Client_CLI::MODE_EMBEDDED);

$Client
	->react($Event)
	->schedule(function (mixed $value = null): void {
		// A Readiness, a resource or null: hand it to the host and suspend
		// until the reactor resumes this Fiber.
		Fiber::suspend($value);
	})
	->configure(
		new Configs(
			host: '127.0.0.1',
			port: 8080
		)
	);

$Socket = $Client->connect();
```

## Connection Flow

### Self-driving client

The default lifecycle, where the client owns and runs the loop:

```text
configure() → start() → connect() → EVENT_CONNECT → Events::ClientConnect → EVENT_WRITE → Events::DataWrite → EVENT_READ → Events::DataRead → close()
```

- `connect()` opens the socket with `STREAM_CLIENT_ASYNC_CONNECT | STREAM_CLIENT_CONNECT`.
- If the socket cannot complete immediately, the client schedules a future connect event in the event loop, bounded by the dial deadline.
- When the connection becomes established, the `Events::ClientConnect` hook is called.
- Write and read callbacks are then responsible for advancing the protocol conversation.

### Adopted client

With a host reactor and a wait bridge, the dial is a park instead of a scheduled connect event:

```text
configure() → react() → schedule() → connect() → park on write readiness → [TLS: park on read readiness] → Events::ClientConnect → EVENT_WRITE → Events::DataWrite → EVENT_READ → Events::DataRead → close()
```

- `start()` is never called — the host process already runs the loop.
- No `EVENT_CONNECT` is armed: the calling Fiber parks on write readiness and resumes when the reactor signals it.
- With `secure` configured, the handshake then parks on read readiness between negotiation attempts.
- A dial belongs to the origin it started for. When `configure()` sets another host, port or TLS options while it waits, on the lookup, on the connect or on the handshake, `connect()` returns `false` when that wait ends and `Events::ClientConnect` is not called. `Events::ClientDisconnect` is, when the wait was on the handshake: the TCP connection was open already, as for a handshake that fails.
- From the established connection on, nothing changes: the same hooks fire, on the host's loop.

## Reading and Writing Raw Data

`TCP_Client_CLI` does not impose framing or message boundaries. You decide what goes into `output` and how `input` is interpreted.

Typical flow:

1. set `$Connection->output`
2. schedule `EVENT_WRITE`
3. in `write`, schedule `EVENT_READ`
4. inspect `$Package->input` in `read`
5. close or continue the conversation

The package layer tracks bytes read/written, read/write counts, transport errors and expiration state.

## Dialing a name

A raw client dials its `host` the way PHP does: `stream_socket_client()` resolves the name — blocking — and connects to its first address only. Give the client a resolver and it dials addresses instead:

```php
use Bootgly\WPI\Nodes\DNS_Client_CLI;


$Client->Resolution = new DNS_Client_CLI()->resolve(...);
```

[`HTTP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#dialing-a-name) and `WS_Client_CLI` install that resolver by default. With it, `connect()`:

- dials an IP literal — `192.0.2.10`, `[2001:db8::1]`, a bare `2001:db8::1` — as given, without asking the resolver, unless `$Client->resolveLiterals = true` opts IP literals into `$Resolution` too;
- resolves a name (and, when `$resolveLiterals` is `true`, an IP literal) and dials `tcp://{address}:{port}` (an IPv6 address in brackets), while TLS keeps checking the name: with `secure` set, `peer_name` defaults to `host` (with brackets stripped for IPv6 literals), so the server name sent (SNI) and the name the certificate must carry are the configured host, never a different resolved address;
- tries the addresses in the resolver's order with the families alternating (IPv6, IPv4, IPv6, …), and moves to the next address when one refuses, cannot be reached or stays silent through its share of the budget; a TLS failure, a spent budget or a local fault (a bridge that stopped suspending, a reactor that refused the socket, an `Events::ClientConnect` hook that closed the connection it was given) ends the dial — the hook runs once per dial, and no address is demoted for it;
- tries an address that failed last on the dials of the next 10 seconds (one memory per process, by address and port; a dial that reaches it clears it) — demoted, never skipped;
- spends one budget on the whole dial: `connectTimeout` (narrowed by `$deadline` and `$monotonicDeadline`) is taken before the lookup, each address's TCP connect gets the time left divided by the addresses left, at least 2 seconds, and the TLS handshake gets what remains.

An unresolved name, or a lookup that spent the budget, fails the dial without dialing; `Connections->errors['connection']` counts one failure per address tried (or one for the failed lookup). A socket the process could not create at all — out of file descriptors, say — moves on to the next address without demoting the one it failed on: the fault is the process's, not the address's.

`$Resolution` takes any closure with the resolver's shape — a fixed table in a test, say:

```php
$Client->Resolution = static fn (
	string $host,
	null|Closure $Wait,
	null|int $deadline,
	object $Reactor,
	int $port
): array => ['192.0.2.10'];
```

It receives the configured host; the wait bridge, only when the dial itself would park (an adopted reactor, a bridge installed by `schedule()`, a Fiber) and `null` otherwise; the dial's deadline on the monotonic clock (`hrtime(true)` nanoseconds, `null` = none); the client's reactor; and the target TCP port (`int`). It returns the addresses to try, in order; anything in the answer that is not an IP literal is dropped, and duplicates are dialed once. An exception it throws — a deferral's `Timeout` delivered into a parked lookup, or a policy refusal — propagates out of `connect()`.

When the URL comes from someone you do not trust — a URL a user submitted — enable `$resolveLiterals = true` and filter both names, IP literals and target ports through [`Resolver::classify()`](/manual/ABI/IO/Resolver/overview/) (`Scopes::Public`) before anything reaches the dial:

```php
use Closure;

use Bootgly\ABI\IO\Resolver;
use Bootgly\ABI\IO\Resolver\Scopes;
use Bootgly\WPI\Nodes\DNS_Client_CLI;


$DNS = new DNS_Client_CLI();
$Client->resolveLiterals = true;
// Also configure TLS (`secure: []`) — checking `$port !== 443` restricts the port, not transport security on its own.
$Client->Resolution = static function (
	string $host,
	null|Closure $Wait,
	null|int $deadline,
	object $Reactor,
	int $port
) use ($DNS): array {
	if ($port !== 443) {
		return [];
	}

	return array_values(array_filter(
		$DNS->resolve($host, $Wait, $deadline, $Reactor, $port),
		static fn (string $address): bool => Resolver::classify($address) === Scopes::Public
	));
};
```

With `$resolveLiterals = true`, caller-configured IP literals of every form — `169.254.169.254`, `[::1]`, `[::ffff:127.0.0.1]`, `fe80::1%lo` — pass through `$Resolution` alongside host names and ports, and `Resolver::classify($address) === Scopes::Public` refuses loopback, RFC 1918, CGNAT (`100.64.0.0/10`), link-local, ULA (`fc00::/7`), multicast, documentation/benchmarking, SIIT and NAT64-embedded non-public addresses. On `HTTP_Client_CLI`, every server-supplied cross-origin redirect hop (and any hop that re-dials another origin) always passes through `$Resolution` — including redirects to IP literals — even when `$resolveLiterals` is `false`; returning to the caller's configured home origin restores the `$resolveLiterals` setting.

## SSL/TLS

When `secure` is passed to `configure()`, the client merges those options into the socket context and performs a TLS handshake on the connection.

```php
$Client->configure(
	new Configs(
		host: 'secure.example.com',
		port: 443,
		secure: []
	)
);
```

The connection object negotiates TLS with client-side crypto methods for TLS 1.2 / 1.3.

## Multi-worker and Monitoring

When `workers > 0`, the client installs process signals, forks child workers and persists process state for the master process. This is especially useful for benchmarks, repetitive protocol tests or outbound load generation.

Monitor mode keeps the master process attached and logs worker lifecycle until you stop it.

## Runtime Notes

- Default connection expiration is `10` seconds in the connection object.
- The package layer attempts an extra non-blocking `fread()` on TLS sockets to drain any buffered decrypted bytes.
- `MODE_TEST` skips the process/commands infrastructure on purpose.
- The interactive command surface is intentionally minimal compared to `TCP_Server_CLI`.

> [!WARNING]
> **Breaking change in v1.0.0-beta.5.** The reactor, the transport hooks and the counters are per instance now. The former static `TCP_Client_CLI::$Event` no longer exists — read `$Client->Event`, or `$Connection->Client->Event` from inside a hook. Code that referenced the static must be updated. In exchange, two clients in the same process no longer share (or clobber) a loop, callbacks or stats.

See `Connection` and `Packages` for the low-level socket and package details.

## Full Example

```php
use Bootgly\ACI\Events\Timer;
use Bootgly\API\Projects\Project;
use Bootgly\WPI\Interfaces\TCP_Client_CLI;
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Configs;
use Bootgly\WPI\Interfaces\TCP_Client_CLI\Events;


return new Project(
	name: 'Demo TCP Client CLI',
	description: 'Demonstration project for Bootgly TCP Client CLI',
	version: '1.0.0',
	author: 'Bootgly',
	exportable: true,

	boot: function (array $arguments = [], array $options = []): void
	{
		$Client = new TCP_Client_CLI(TCP_Client_CLI::MODE_MONITOR);
		$Client->configure(
			new Configs(
				host: '127.0.0.1',
				port: getenv('PORT') ? (int) getenv('PORT') : 8082,
				workers: 1
			)
		);

		$Client
			->on(Events::WorkerStarted, function ($Client) {
				$Socket = $Client->connect();

				if ($Socket) {
					$Client->Event->loop();
				}
			})
			->on(Events::ClientConnect, function ($Socket, $Connection) {
				Timer::add(
					interval: 10,
					handler: function ($Connection) {
						$Connection->close();
					},
					args: [$Connection],
					persistent: false
				);

				$Connection->output = "GET / HTTP/1.1\r\nHost: localhost:8080\r\n\r\n";

				$Connection->Client->Event->add($Socket, $Connection->Client->Event::EVENT_WRITE, $Connection);
			})
			->on(Events::ClientDisconnect, function ($Connection) use ($Client) {
				$Client->Logger->log(
					'Connection #' . $Connection->id . ' (' . $Connection->address . ':' . $Connection->port . ')'
					. ' from Worker with PID @_:' . $Client->Process->id . '_@ was closed! @\\;'
				);
			})
			->on(Events::DataWrite, function ($Socket, $Connection, $Package) {
				$Connection->Client->Event->add($Socket, $Connection->Client->Event::EVENT_READ, $Connection);
			});

		$Client->start();
	}
);
```

## Reference

```php
public const int MODE_EMBEDDED = 4;
```

Embedded/library mode, passed to the constructor: `new TCP_Client_CLI(TCP_Client_CLI::MODE_EMBEDDED)`. The client runs inside another process's runtime, so it takes no `Process` state lock, builds no `Commands`/Terminal surface, broadcasts no shutdown `SIGINT` and does not overwrite the debugging `Vars` — the host owns all of that.

```php
public protected(set) Events & Loops & Scheduler $Event;
```

The reactor in use by this instance. Every client constructs its own `Select` over its `Connections`, and keeps it unless `react()` replaces it. Public to read, writable only from inside the class.

```php
public protected(set) bool $owned = true;
```

Whether this client still owns — and may destroy — its reactor. `react()` sets it to `false`; from then on `halt()` leaves the loop alone and `start()` refuses to run.

```php
public private(set) null|Closure $Wait = null;
```

The parking bridge installed by `schedule()`, or `null` when none was installed. It is honored only on an adopted reactor, and only from inside a Fiber.

```php
public bool $resolveLiterals = false;
```

Opt-in IP literal vetting through `$Resolution` for caller-configured endpoints. When `false` (default), caller-configured IP literals are dialed as given without calling `$Resolution` (server-supplied cross-origin redirects on `HTTP_Client_CLI` still always vet IP literals through `$Resolution`). When `true` and `$Resolution` is set, IP literals (IPv4, bracketed/bare IPv6, IPv4-mapped IPv6, zoned) pass through `$Resolution` alongside host names with the target `$port`. Inherited by `HTTP_Client_CLI` and `WS_Client_CLI` (and exposed on `MCP_Client_CLI` as `resolveLiterals:`).

```php
public null|Closure $Resolution = null;
```

The lookup a dial goes through, or `null` to dial the host as PHP does (a blocking lookup, the first address only). Its shape is `Closure(string $host, null|Closure $Wait, null|int $deadline, object $Reactor, int $port): list<string>` — see [Dialing a name](#dialing-a-name). `null` on a raw client; `HTTP_Client_CLI` and `WS_Client_CLI` set it to `DNS_Client_CLI::resolve()`. Caller-configured IP literals reach it only when `$resolveLiterals` is `true`, whereas server-supplied redirect IP literals on `HTTP_Client_CLI` always pass through it.

```php
public protected(set) int $origin = 0;
```

The number of the origin configured. Another host, port or TLS options change it, and so does an `abort()` of the clients that have one. Each `Connection` keeps, in its own `$origin`, the number it was dialed for: a different one means that the connection belongs to a previous origin.

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Adopts one Configs per concern — for this client, `TCP_Client_CLI\Configs` — in any order, and returns the client for chaining. Throws `InvalidArgumentException` on a repeated Configs class in the same call or on a Configs this node does not accept, and `ArgumentCountError` while `host` and `port` have never been set.

```php
public function react (Events & Loops & Scheduler $Event): self
```

Adopt a reactor already owned by another runtime. Sets `$owned` to `false` and returns the client for chaining. Throws `LogicException` when a connection is already open — adoption must precede any socket registration.

```php
public function schedule (Closure $Wait): self
```

Install the wait bridge used by the parking waits of an adopted client. `$Wait` receives a `Readiness` (or a resource, or `null`) and must suspend the calling Fiber on it. Returns the client for chaining.
