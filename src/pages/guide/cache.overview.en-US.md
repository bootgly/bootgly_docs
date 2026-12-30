# Cache

Bootgly ships a native, dependency-free cache layer at `Bootgly\ABI\Resources\Cache`.
One facade, six blocking drivers — **Memory**, **File**, **APCu**, **Shared-memory**,
**Database** and **Redis** — with TTL, tags, atomic counters and tag invalidation. It is the
same cache used internally by the multi-worker rate limiter.

> [!NOTE]
> The cache lives in the ABI layer, so every driver is **blocking**. Inside the async
> `HTTP_Server_CLI` worker, prefer `memory` (per-worker, pure array — never touches a syscall)
> or `shared`/`apcu` (no network) for hot paths. When a route needs Redis, use the
> **[`$Response->KV` resource](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#await-key-value-work)**
> inside `$Response->defer()`; the resource parks the response Fiber until Redis replies — a
> blocking Redis call would stall the loop, and so would the `await()` of the
> [raw KV facade](#async-redis-on-the-event-loop).

## Store and read

Create a cache, then store and fetch values. Scalars and arrays round-trip with type
fidelity; objects round-trip once their class is declared (see [Security](#security)):

```php
use Bootgly\ABI\Resources\Cache;

$Cache = new Cache(['driver' => 'file']);

$Cache->store('user:42', ['name' => 'Ada'], TTL: 300);
$User = $Cache->fetch('user:42');   // ['name' => 'Ada'], or null on miss/expiry
$Cache->check('user:42');           // true while present and unexpired
$Cache->delete('user:42');
```

`fetch()` returns `null` on a miss or once an entry has expired. Use `check()` when you must
tell a stored `null` apart from a miss.

## Counters and TTL

`increment()` and `decrement()` are atomic. A positive `TTL` is applied **only when the
counter is first created** — in the same atomic step that creates it — so the window does not
slide on later hits, and a counter created with a `TTL` never exists without its expiry:
exactly the behavior a fixed-window rate limiter needs. A counter that already exists keeps its
expiry, including having none:

```php
$hits = $Cache->increment('hits:home');            // 1, 2, 3, ...
$left = $Cache->increment("quota:$ip", TTL: 60);    // window opens on first call
$owed = $Cache->decrement("credits:$id", TTL: 86400);
$secs = $Cache->remain("quota:$ip");                // seconds left (-1 = no expiry, -2 = missing)
```

`decrement()` takes the same `TTL` and applies it the same way. Leaving `TTL` out applies the
cache's configured default, like every other write does — a counter created on a cache
configured with `TTL: 0` therefore never expires, so pass an explicit `TTL` when the window
must close.

`remain()` reports the remaining time-to-live following Redis semantics: `-2` when the key is
missing or expired, `-1` when it exists without an expiry, otherwise the seconds left.

### TTL rules

Every method that takes a `TTL` (`store`, `create`, `swap`, `renew`, `increment`, `decrement`,
`resolve`) reads it the same way, on every driver:

- `0` (or leaving it out) applies the cache's configured `TTL` — itself `0`, "never expires", by
  default.
- A negative `TTL` raises `InvalidArgumentException` and writes nothing.
- `renew()` only moves an expiry: a `renew()` whose `TTL` resolves to `0` (none given on a cache
  configured with `TTL: 0`) raises `InvalidArgumentException` and leaves the entry's deadline as it
  was. To keep an entry forever, write it again with `store()`.
- A `TTL` above `Cache::HORIZON` (2 147 483 647 seconds, about 68 years) is stored as
  `Cache::HORIZON` — the longest deadline every driver keeps (APCu truncates a TTL to 32 bits) —
  so `PHP_INT_MAX` means "as long as possible" on every driver.

```php
$Cache->renew('session:42', 900);   // slide the expiry 15 minutes ahead
$Cache->store('flag', true, -1);    // InvalidArgumentException
```

## Tags and invalidation

Group keys with tags, then drop the whole group in one call:

```php
$Cache->store('post:1', $a, tags: ['posts']);
$Cache->store('post:2', $b, tags: ['posts']);

$Cache->invalidate('posts');   // post:1 and post:2 are gone
$Cache->purge();               // evict expired entries; returns the count removed
$Cache->clear();               // empty this cache's namespace
```

## Get-or-compute

`resolve()` returns the cached value, computing and storing it on a miss:

```php
$Report = $Cache->resolve('report:daily', TTL: 3600, compute: function () {
   return build_expensive_report();
});
```

The store after the compute is unconditional: a `delete()` or `invalidate()` that lands while
the compute runs is overwritten with what it computed. When an invalidation must win against
a compute in flight — permission lists, for example — bind each value to a generation key read
before the compute instead (`RBAC` does).

## Choose a driver

| Driver | `driver` | Scope | Use it for |
|---|---|---|---|
| Memory | `memory` | Per-process, in heap | Fastest; single-process caches, tests, an L1 tier in front of a shared backend (no extension; not shared across workers) |
| File | `file` (default) | Per-host, on disk | Always available; safe default |
| APCu | `apcu` | Per-process | Single-worker hot data (needs `ext-apcu`) |
| Shared-memory | `shared` | Per-host, **cross-worker** | Multi-worker shared state, rate limiting (needs `ext-shmop` + `ext-sysvsem`) |
| Database | `database` | Shared SQL, multi-host | Portable `Atomic` cache on PostgreSQL, MySQL or SQLite without Redis (via `SQL::pin()`) |
| Redis | `redis` | Network, multi-host | Distributed cache; native RESP, optional `ext-redis` |

```php
$Cache = new Cache(['driver' => 'shared', 'prefix' => 'app:']);
$Cache = new Cache(['driver' => 'redis', 'host' => '127.0.0.1', 'port' => 6379]);
```

The **Memory** driver keeps entries in a plain PHP array inside the driver instance: every
operation is a direct hash lookup with no serialization, no locks and no extension — the
fastest backend. The trade-off is scope: each worker holds its own copy, nothing is shared
across forked workers, and the store dies with the process. Reach for it as a single-process
cache, a test double, or an L1 tier in front of a slower shared backend.

The **Shared-memory** driver is the canonical cross-worker backend: it keeps data in a
System V shared-memory segment guarded by a System V semaphore, so every forked worker on the
host sees the same entries and `increment()` is atomic across processes. The segment has a fixed
size: a write that does not fit throws `RuntimeException` and leaves what was there; only
`increment()` first reclaims expired records. An existing segment is used at the size it has —
`size` applies to a new one.

`clear()` and `invalidate()` stay under the cache's own `prefix`, so two caches with different
prefixes can share a segment. A cache with an empty prefix empties the whole segment on `clear()`.

There is no index of tags: `invalidate()` reads every record under the prefix (with an empty prefix,
every record of the segment), also when no record has the tag. That is a few tenths of a millisecond
with 1,000 records, and grows with them. On a path that runs on every request, put a version in the
key and change it, or use `redis`.

The **Redis** driver is native by default — a blocking socket speaking RESP via the shared
`Bootgly\ABI\Data\RESP` codec, with no Composer dependency. When `ext-redis` is loaded it is
used as a faster C-path transport behind the same interface.

### Database driver :version="v1.7.0";

The **Database** driver (`driver: 'database'`) stores cache entries in one portable SQL table
across PostgreSQL, MySQL, and SQLite with zero external Redis/Valkey infrastructure — ideal for
multi-worker or multi-replica deployments, `Router\MCP` sessions, and shared rate limits.

First generate and apply the built-in table migration:

```bash
bootgly project <Name> migrate create --template=cache
bootgly project <Name> migrate up
```

Then wire `Cache` to a primary-pinned runner via `SQL::pin()` (or a zero-argument per-process
factory `Closure(): Closure` across `pcntl_fork()`):

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ADI\Databases\SQL;

$DB = new SQL([
   'driver' => 'pgsql', // or 'mysql' / 'sqlite'
   'host' => '127.0.0.1',
   'database' => 'app',
   'username' => 'app',
   'password' => $password,
]);

$Cache = new Cache([
   'driver' => 'database',
   'dialect' => $DB->SQLConfig->driver,
   'table' => 'bootgly_cache', // default; also accepts 'schema.table'
   'prefix' => 'app:',         // valid UTF-8, NUL-free, <= 128 bytes
   'runner' => $DB->pin(),     // or fn (): Closure => $DB->pin() for per-process factory
]);
```

Key guarantees of `Cache\Drivers\Database`:

- **Portable `Atomic` primitives:** `create()`, `swap()`, `evict()`, `renew()`, and bounded CAS
  `increment()`/`decrement()` are atomic on PostgreSQL, MySQL, and SQLite (never using
  `RETURNING` on SQLite). `increment()`/`decrement()` preserve existing `expires_at` and tags,
  refuse non-integer entries and integer overflow with `RuntimeException`, and retry transient
  lock/deadlock/busy contention up to a total `50 ms` per-call backoff cap (shared with
  opportunistic `purge()` so a contended worker never stalls — prefer Redis or Shared memory for
  hot high-contention counters).
- **Hashed keys & prefix isolation:** Keys are stored SHA-256 hashed with length-delimited
  prefix separation (`key_hash` `CHAR(64)` primary key) so raw keys or session IDs never sit in
  the PK column and distinct prefixes never collide. `clear()`, `invalidate()`, and `purge()`
  scope strictly to `Config::$prefix`; MySQL uses binary-exact UTF-8 comparisons on `prefix`,
  `payload`, and `tags` so case-distinct prefixes, trailing spaces, and case-distinct tags never
  collide under `_ci` collations.
- **Clock, sweeping & fork safety:** All timestamps come from `Config::$Clock->time` (never SQL
  `now()`). Opportunistic best-effort `purge()` runs at most once per `Database::SWEEP` (300 s)
  per process on writes. `Config::$Runner` and `Database::$Runner` are marked `#[Secret]`
  (`Redactable`) so closures capturing credentials never leak in debug dumps; forked children
  using a zero-arg factory keep inherited runners parked so they never close the parent's socket.

### Inject a custom driver :version="v1.6.0";

Pass a pre-built `Cache\Driver` instance as the second argument (or named `Driver:`) to use a
custom backend without subclassing `Cache`. Registry lookup is skipped — no built-in driver is
resolved or connected, even when `$Driver->Config->driver` names an unregistered driver or the
default `file` driver:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ABI\Resources\Cache\Config;

$Config = new Config([
   'driver' => 'custom',
   'prefix' => 'app:',
   'TTL' => 300,
]);
$CustomDriver = new MyCacheDriver($Config);

// Inherits $CustomDriver->Config directly (prefix, TTL, classes, Clock)
$Cache = new Cache(Driver: $CustomDriver);

// Passing the same Config instance alongside $CustomDriver is also accepted
$Same = new Cache($Config, $CustomDriver);
```

The facade and driver always share one `Config`: passing a non-empty array or a different
`Config` instance alongside `$Driver` raises `InvalidArgumentException` so `prefix`, `TTL`,
`Clock` and `classes` cannot diverge between the facade and the driver (create a separate driver
with its own `Config` for each namespace or allow-list).

A custom driver that implements `Bootgly\ABI\Resources\Cache\Atomic` can be injected directly
into `Cache` and passed to `Bootgly\API\Security\JWT\Vault` (with a shared 32+ byte `secret`).

## Atomic compare-and-mutate contract

`Bootgly\ABI\Resources\Cache\Atomic` marks drivers whose `create()`, `swap()` and
`evict()` operations are atomic across the complete visibility scope of their backend.
**Database**, **File**, **Memory**, **Shared-memory** and **Redis** implement that contract.
**APCu** does not provide generic compare-and-evict, so it is not an `Atomic` driver; a custom
driver opts in only after implementing all three primitives.

| Operation | Guarantee |
|---|---|
| `create($key, $value, $TTL)` | Writes only when no live value owns the key |
| `swap($key, $expected, $value, $TTL)` | Replaces only the exact expected value |
| `evict($key, $expected)` | Deletes only the exact expected value |

Security components that elect one winner across workers or hosts require this marker. In
particular, a JWT `Vault` backed by a prepared Cache rejects APCu and non-atomic custom
drivers at construction time:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\API\Security\JWT\Vault;

$Cache = new Cache([
   'driver' => 'redis',
   'host' => 'redis.internal',
   'prefix' => 'security:',
]);

$Vault = new Vault(
   $Cache,
   secret: getenv('JWT_VAULT_SECRET') ?: '' // same secret (>= 32 bytes) on every host
);
```

`Vault::claim()` and `Vault::take()` use backend-atomic winner election. New Vault envelopes
also carry an authenticated random nonce, so a stale compare-and-evict cannot remove a later
same-value write (ABA). Legacy envelopes remain readable during a rolling update; the full
nonce guarantee starts after legacy writers leave the fleet.

> [!WARNING]
> `Vault::lock()` is a host-local file lock, not a Redis/distributed multi-key transaction.
> It serializes compound work inside one host only. Do not build a cross-host transaction by
> composing several Vault keys under `lock()`. `JWT\Tokens` needs no cross-host lock: on one
> linearizable store with `noeviction` (see the Authentication manual), its rotations stay safe
> across hosts through the order of their writes around the atomic `take()`.

## Configuration

Pass an array (or a prepared `Cache\Config`) to the constructor:

| Key | Default | Applies to | Meaning |
|---|---|---|---|
| `driver` | `file` | all | Active driver |
| `prefix` | `''` (or `<scope>:` when a project is mounted) | all | Namespace prepended to every key |
| `TTL` | `0` | all | Default TTL (seconds; `0` = forever) |
| `path` | this process's own cache directory — `projects/<Name>/storage/cache[-<uid>]` when mounted (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/cache[-<uid>]` unmounted) or a private temp directory (see `Config::locate()`) | file | Base directory |
| `segment` | `0` | shared | System V key, of 32 bits (`0` derives one scoped per mounted project via `Context::identify()`) |
| `size` | `16 MiB` | shared | Size in bytes of the segment it creates (at least 4096); an existing one keeps its own |
| `host` / `port` | `127.0.0.1` / `6379` | redis | Server endpoint |
| `password` / `database` | `''` / `0` | redis | AUTH / SELECT |
| `timeout` | `5.0` | redis | Connect/read seconds |
| `secure` | `false` | redis | TLS connection |
| `dialect` | `'pgsql'` | database | SQL dialect (`'pgsql'`, `'mysql'`, or `'sqlite'`) |
| `table` | `'bootgly_cache'` | database | Target table name (also accepts `'schema.table'`) |
| `runner` | `null` | database | Primary-pinned statement runner `Closure(string, array): array{rows: array, affected: int}` (such as `$DB->pin()`) or zero-arg per-process factory `Closure(): Closure` (`#[Secret]`) |
| `classes` | `[]` | database, file, redis, shared, apcu | Classes the cache may reconstruct (see [Security](#security)) |
| `clock` | system `Clock` | database, file, shared, memory | The [`Clock`](/manual/ABI/Clock/overview/) TTLs are read from (whole seconds) — pass `Fake\Clock` in tests. APCu and Redis expire entries on their own server clock, so the option does not move their TTLs. A `Closure(): int` still works but is deprecated since 1.1.0 (removed in 2.0.0) |

The option names are the names of the properties they fill, and only those names are
accepted: an unknown key — `ttl` for `TTL`, a typo, an option meant for another subsystem —
raises `InvalidArgumentException` instead of silently falling back to the default. A `TTL`
that is not a non-negative number is refused for the same reason (`'1h'` would otherwise
become one second).

## Rate limiting (shared backend)

The `RateLimit` HTTP middleware uses this cache as its backend. With the **Shared-memory**
driver (the default), the limit is enforced **across all workers attached to the same segment
on that host** instead of being multiplied per worker — it is **single-host only** (behind a load
balancer, inject a shared Redis `Cache` instead). Mounted projects derive distinct SysV segments
and qualified key prefixes automatically. Register and construct `RateLimit` at server boot
(never lazily inside per-request worker route closures) so missing extensions, SysV permission
mismatches, or exhausted segments fail fast at startup via `Shared::probe()` (call `probe()` at
startup when injecting a custom `shared` `Cache`):

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;

$Cache = new Cache([
   'driver' => 'shared',
   'prefix' => 'ratelimit:',
]);
$RateLimit = new RateLimit(
   limit: 60,
   window: 60,
   scope: 'public-api',
   Cache: $Cache
);
// Or use one common Redis backend for a multi-host fleet:
$Redis = new Cache(['driver' => 'redis', 'prefix' => 'ratelimit:']);
$RateLimit = new RateLimit(
   limit: 60,
   window: 60,
   scope: 'public-api',
   Cache: $Redis
);
```

`scope` names the logical policy, not the client. Reuse the same explicit value for that policy
on every worker that shares the Cache backend, and give unrelated policies distinct values. A
scope does not distribute state by itself: across hosts, use the same scope, Cache prefix, and
genuinely shared backend such as Redis. When it is omitted, `RateLimit` derives a deterministic
scope from the normalized file and line of the `new RateLimit` callsite. That default works across
workers running the same code, but moving the expression changes its identity. Use
an explicit scope in factories and multi-host rolling deployments, where old and new revisions
can overlap. `globalScope` defaults to `scope`; share it explicitly only when distinct,
route-disjoint policies should contribute to one aggregate ceiling.

The default `Sliding` algorithm uses weighted current and previous buckets aligned to clock
epochs; it does **not** open a private TTL window on a client's first request. `Fixed` is the
first-request behavior: creating the counter sets its TTL, and later increments do not extend
that window. Both algorithms emit `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and
`X-RateLimit-Reset`; a rejected request returns `429` with `Retry-After`.

> [!WARNING]
> The v2 policy-namespace migration starts fresh counters on its first deployment, so active v1
> quotas reset once. Expired records stop counting, and a counter that does not fit reclaims them
> from the Shared-memory segment. The segment still has a fixed size: when it is full of **live**
> counters, a new one throws. Provision headroom for the principals you expect in a window, or run
> `purge()` periodically outside hot traffic to spare requests the reclaim.

## Async Redis on the event loop

Bootgly reaches Redis three ways, and the Cache driver above is one of them:

| | Cache `redis` driver | KV facade | Queues `redis` driver |
|---|---|---|---|
| Class | `Bootgly\ABI\Resources\Cache` | `Bootgly\ADI\Databases\KV` | `Bootgly\ACI\Queues` |
| What it does | Stores PHP values with TTLs, tags and atomic counters | Sends the Redis commands you write, pipelined | Runs background jobs, with retries, delays and a dead-letter store |
| How it waits | Blocks the process on every call | Its driver blocks only to resolve a host name, and its `await()` until the reply; in a route, `$Response->KV` parks the request instead | Blocks the worker process |
| Connection keys | Its own: port `6379`, `timeout` `5.0`, `secure` `true` or `false` | The database keys: port `5432`, `timeout` `30.0`, `secure.mode` `'prefer'` by default | Its own: port `6379`, `timeout` `5.0`, `secure` `true` or `false` |

In an `HTTP_Server_CLI` route, reach Redis through the KV facade's response resource:
[register the `KV` resource](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#register-the-kv-resource)
and use `$Response->KV` inside `$Response->defer()` — `fetch()` for one command, `command()` and
`drain()` to pipeline several. It parks the response Fiber on the connection's readiness until Redis
replies (see
[Await key-value work](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#await-key-value-work)).
The facade's own `await()` loops on `stream_select()` and never suspends the calling Fiber — inside
`defer()` too, where it stalls every request on the worker — so call it directly only in CLI
scripts, console commands and queue workers.

The facade itself — opening it, commands and replies, pipelining, deadlines and cancellation, the
`kv` config scope — is documented in **[KV database](/manual/ADI/Databases/KV/overview/)**, and its
driver — authentication, database selection, TLS and when `prefer` falls back to plaintext — in
**[Redis driver](/manual/ADI/Databases/KV/Drivers/Redis/overview/)**. Its connection keys are the
database ones, with a local PostgreSQL's defaults, so a KV array always sets `driver` and `port`,
and declares a plaintext Redis with `'secure' => ['mode' => 'disable']`: the default `prefer` opens
every connection with a TLS handshake that a plaintext Redis never answers.

## Security

The cache store is a **trust boundary**: only your app should be able to write to
`projects/<Name>/storage/cache/` (`storage/cache/` when unmounted), the SysV segment, the APCu pool, the SQL cache table, or the Redis instance — protect them with
filesystem, database and network permissions. As defense in depth, the `database`, `file`, `redis` and `shared` drivers hand
every stored record to a **fail-closed `allowed_classes` allow-list** before anything is
rebuilt, so a tampered record can never run an object-injection gadget
(`__wakeup`/`__destruct`) while it is being read. Rejecting the value afterwards is not a
defense — by then the gadget has already run. `apcu` decodes under the same list, but only
*after* the PHP extension has rebuilt the record — see the caveat below.

By default nothing is reconstructed except the File driver's own `Cache\Item` record wrapper.
Caching an object means declaring its class:

```php
$Cache = new Cache([
   'driver' => 'file',
   'classes' => [Product::class, Money::class],
]);
```

> [!WARNING]
> This changed in this release. An object cached **without** being declared reads back as a
> **miss** — `fetch()` returns `null` and `check()` returns `false` — it is never handed back
> half-built. Declare every class you cache, including classes nested inside a cached array
> or held by another object, in a private property or in an `SplObjectStorage` too.
> A class that only has the old `Serializable` form writes a body Bootgly cannot parse: whatever reads
> like the name of a class in it must be declared too. Give it `__serialize()` and `__unserialize()`.
> Values made only of scalars and arrays need no configuration at all.

Records are decoded with a nesting bound of 256, which leaves room for roughly **250 levels**
of nesting in your own value — far past any real cached structure, and there to cap the
recursion a tampered record can force. A value deeper than that, like a record whose bytes no
longer match its declared property types, reads as a **miss** rather than raising.

Name the enums you cache as well: PHP resolves an enum outside `allowed_classes`, so Bootgly reads
the names out of the bytes first and never hands one you did not declare to the autoloader. On
`database` and `shared` (`ENUMS = false`) an undeclared enum is always a **miss** (whether its
class is already loaded or not). On the other drivers it still comes back when its class
is already loaded, and is a miss when it is not.

```php
$Cache = new Cache([
   'driver' => 'shared',
   'classes' => [Status::class],   // enum Status: string { … }
]);
```

`file`, `redis` and `shared` apply the list **before** anything is reconstructed: they gate an
`unserialize()` call directly. The bytes of a `shared` segment are also bounds-checked, and a
corrupt segment is emptied instead of being followed. A process of the same user can still change
or remove the *values* there, so keep `permissions` at `0600` and do not widen the segment to a
group.

`apcu` keeps Bootgly's records as opaque strings and decodes them under the same list — but
`apcu_fetch()` accepts no options and rebuilds whatever the store holds **before** any driver code
runs. There the list stops a tampered *record*, not a planted *object*. APCu memory belongs to one
SAPI: only code already running in that same PHP pool can write it. Do not share a pool with code
you do not trust; `ext-apcu` offers no read the driver could use to refuse such an object.
`memory` needs no list at all: it keeps live values in the process heap and never serializes.

> [!NOTE]
> An app that must not share cache identity with its neighbors should prefer `file` or `redis` —
> and so should any host where code you do not trust runs as the same user.

A debug dump of the cache, of its config or of the Redis driver masks the Redis password, and
the `AUTH` command never appears as a stack-trace argument. See [Redaction](/manual/Bootgly/essential/debugging/overview/#redaction).

## Reference

- **Contract** — `Cache\Driver` (abstract): `fetch`, `store`, `delete`, `clear`, `check`,
  `increment`, `decrement`, `remain`, `invalidate`, `purge`. The `Cache` facade applies the
  key `prefix` and adds `resolve()`.
- **Facade vs driver** — `Cache` exposes the active driver (`$Cache->Driver`) and the
  `Drivers` registry (`$Cache->Drivers->register('name', MyDriver::class)`), which builds
  drivers lazily on first use. Pass a pre-built `Cache\Driver` to `Cache::__construct()`
  (`new Cache(Driver: $CustomDriver)`) to bypass registry lookup directly.
- **Layering** — the cache is an ABI component and therefore blocking; it cannot reach the
  event loop. Async Redis is an ADI concern (`Bootgly\ADI\Databases\KV`).
- **RESP codec** — `Bootgly\ABI\Data\RESP` provides a stateless `Encoder` and an incremental
  `Decoder` (RESP2 + RESP3), shared by the blocking Redis driver and the async KV driver.
- **Drivers** — `Cache\Drivers\{Memory, File, APCu, Shared, Database, Redis}`. Memory holds entries in a
  per-process PHP array (no serialization, no locks; fastest, but not shared across workers and
  cleared on process exit); File stores one hash-sharded
  file per key (atomic temp + rename through `File->replace()`, not synced to the disk — a
  record can be rebuilt —, `flock` for counters); Shared keeps raw bytes in a System V segment
  — a hash index over 64-byte blocks — guarded by a semaphore, and `clear` (under a prefix),
  `invalidate` and `purge` visit it a few hundred records per lock; Database (`Atomic`,
  `Database::SWEEP = 300`, `Config::DEFAULT_DIALECT = 'pgsql'`,
  `Config::DEFAULT_TABLE = 'bootgly_cache'`) wraps payloads in a base64-encoded array envelope
  stored under SHA-256 `key_hash` PK in `bootgly_cache` via an injected `Config::$Runner`
  (`SQL::pin()` or zero-arg factory), keeping `ABI` free of `ADI`; Redis maps the contract to
  `SET`/`GET`/`INCRBY`/`EXPIRE`/`TTL`/`SADD`/`SMEMBERS`/`SCAN`. A counter with a `TTL` and
  `swap`/`evict`/`renew` run as one `EVAL` script each, and Redis checks every command inside
  a script against the ACL too: counters need `EVAL` plus `SET`, `INCRBY` and `GET` (for
  example `+eval +set +incrby +get`, or `+@scripting +@string`); a counter without `TTL` is a
  plain `INCRBY`. When Redis refuses an increment — a value that is not a counter, a `TTL`
  it cannot store, a command the ACL denies — the driver raises on both transports instead
  of answering `0`. The driver batches multi-command
  operations into single round-trips (tagged stores pipeline `SET`+`SADD`s; `invalidate`
  and `clear` use chunked variadic `UNLINK`) and accepting a `persistent` config key for
  persistent connections. `persistent` is honoured only for a connection whose session is
  the server default — no `database`, no `password`, no TLS: PHP pools a persistent stream
  by `tcp://host:port` alone, so a connection that needs a session of its own would carry
  that session for every other client on the endpoint, and theirs for it. A config that asks
  for both still works; it simply opens its own socket.
- **resolve() semantics** — hit/miss is decided by a single `fetch()`, so a stored `null`
  is treated as a miss and recomputed. Do not cache `null` values.

```php
Bootgly\ABI\Resources\Cache::__construct (array|Cache\Config $config = [], null|Cache\Driver $Driver = null)
```

Creates a `Cache` facade backed by a built-in driver from `$this->Drivers` or an injected
`$Driver` instance. When `$Driver` is provided, `$this->Drivers->fetch()` is skipped — no
built-in driver is instantiated or connected, and unregistered `driver` names on
`$Driver->Config` do not throw. Omit `$config` (or pass `[]` or `$Driver->Config` itself) so
the facade reuses `$Driver->Config` directly — preserving its `prefix`, `TTL`, `classes` and
`Clock` without running `new Config([])` or `Context::qualify()`. Passing a separate non-empty
array or a different `Config` instance alongside `$Driver` throws `InvalidArgumentException` to
prevent prefix and deserialization allow-list divergence. `$config` is marked
`#[SensitiveParameter]`.

```php
Bootgly\ABI\Resources\Cache\Config::locate (null|string $storage = null): string
```

Resolves this process's own cache directory — the default `path` of the File driver and the
directory compiled templates live under. When a project is mounted (`Bootgly\ABI\Context`), the
candidates are scoped inside `projects/<Name>/storage/` (`projects/<Name>/storage/cache`, then
`projects/<Name>/storage/cache-<uid>`) — or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; outside a mounted
project they resolve under top-level
`storage/` (`storage/cache`, then `storage/cache-<uid>`). A directory is used only when it is a
plain directory of the current user that nobody else may write, under ancestors only root or that
user can change; a missing one is created owner-only (`0700`) inside a parent of its own. Non-sticky
group-writable ancestors are refused with an actionable message recommending `chmod +t <dir>`
(`1775`) (or `chmod g-w <dir>`). When the
storage tree cannot be trusted (another user's or group-writable `storage/`, a host-owned bind
mount, or an untrusted ancestor), `locate()` falls back to a private `bootgly-<uid>/<app>` (one per
storage root) in the system temporary directory (or `/tmp`) and emits a **loud warning once per
rejected storage root** via `Config::warn()` to `STDERR` when `STDERR` is a valid resource, falling
back to `error_log()` when `STDERR` is closed or unavailable (such as in Daemon mode), naming the
rejected path and fallback directory so broken permissions never fail silently into `/tmp`.
The storage root is checked as written before it is resolved: a component on the way that belongs
to someone else, or a directory others may write without the sticky bit, keeps the process out of
that tree. `$storage` defaults to the booted storage root (project-scoped when mounted), memoized
per effective UID and mounted project: a location in the storage tree is kept until `forget()` —
under a sticky shared directory (`/tmp/app/storage`), only while the entry just below it is still
the same directory of the same owner —, while a temporary one is proven again on every call. A
relative `$storage` is taken from the working directory, and `/` keeps its own `/cache`; a
component of it that does not exist — on the written path or where one of its links leads — also
keeps the process out of that tree. The location is per process and kept while it serves: a process
moves only when it finds its cache tree gone or untrusted — a template compile after its
`templates/` directory went away, a File write after the cache directory went away — and the other
workers keep the old tree until then. Restart the workers after changing the permissions of
`storage/`. Throws `RuntimeException`, naming the directories tried, when not even a temporary
directory can be trusted.

```php
Bootgly\ABI\Resources\Cache\Drivers\Shared::probe (): void
```

Eagerly attaches and validates the System V shared-memory segment, semaphore and writable capacity
(checking `ext-shmop`, `ext-sysvsem`, segment ownership and permissions) instead of deferring
attachment to the first read/write. Under the semaphore, `probe()` writes a few bytes into free
memory and reads them back, creating no record; on capacity failure it reclaims expired entries once before throwing
`RuntimeException` with code `Shared::CAPACITY_ERROR`. When `$segment` is `0`, `Shared` derives the
SysV key from `Context::identify()`, the effective UID and the format version, so distinct mounted projects never share a
segment. Throws `RuntimeException` on missing extensions, permission errors, attachment failure, or
an exhausted segment.

```php
Bootgly\ABI\Resources\Cache\Config::forget (): void
```

Drops the current user's located cache directory, so the next `locate()` resolves it again — for
code that found the directory gone (a cache cleared by hand while serving). The template cache
calls it when its tree went away and cannot be made again, or can now be changed by another
user; the File driver calls it on its next write when the directory is gone (reads miss until
then).

```php
Bootgly\ABI\Resources\Cache\Config->located: bool
```

Whether this `Config`'s `path` is the located default (no `path` given) rather than a given one —
read-only.

```php
Bootgly\ABI\Resources\Cache\Config::trust (string $directory, int $EUID, bool $sticky = false): bool
```

Whether user `$EUID` can trust `$directory` — the rule `locate()` applies to each candidate, and
the template cache to its `templates/` subdirectory: a plain directory (not a link) of that user
that its group and others cannot write, under ancestors only root or that user can change
(group/world-writable ones only with the sticky bit). Every ancestor is checked first; then it
**creates** a missing directory owner-only (`0700`) when its parent is that user's own — or,
with `$sticky` (what `locate()` passes for the system temporary directory), a sticky one of
root's — and creates nothing otherwise.

## Benchmarking

Profile every driver across the full operation set (store, fetch, increment, tags,
resolve, ...) with the `Cache` benchmark case:

```bash :toolbar="true";
./bootgly test benchmark Cache
```

It prints a driver×operation matrix (fastest highlighted) and saves `.marks` under
`storage/tests/benchmarks/Cache/`. Drivers whose backend is unavailable (missing
extension / unreachable Redis server) show **N/A**, so the run still succeeds on minimal
installs. Requires the sibling `bootgly_benchmarks` repo checked out next to `bootgly`; see
its `Cache/README.md` for the operation list and tuning flags.

## Next references

- **[Configuration](/guide/configuration/overview/)** - load scoped configs and `.env` values.
- **[Performance](/guide/performance/overview/)** - tune workers, pools and concurrency.
- **[KV database](/manual/ADI/Databases/KV/overview/)** - send Redis commands over the async DBAL pool.
