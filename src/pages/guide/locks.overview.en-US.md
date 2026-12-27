# Locks

Bootgly ships a native, dependency-free non-blocking lock manager at `Bootgly\ACI\Locks`.
Coordinate exclusive work across processes on one host (File driver, `flock`) or across
multiple hosts sharing a SQL database (Database driver, PostgreSQL and MySQL session advisory
locks) — zero Redis required and zero third-party dependencies.

> [!NOTE]
> `ACI\Locks` provides **non-blocking** exclusive locks (`acquire()`, `release()`, `check()`):
> every call answers immediately with `true` or `false` and never sleeps waiting for contention.

## File locks on one host

The default `file` driver uses `flock(LOCK_EX | LOCK_NB)` with private `0600` lock files,
symlink/ancestor verification and persistent inode identity:

```php
use Bootgly\ACI\Locks;

$Locks = new Locks(['driver' => 'file']);
$Lock = $Locks->fetch('nightly-report');

if ($Lock->acquire() === false) {
   return; // another process or handle holds the lock
}

try {
   // exclusive work
}
finally {
   $Lock->release();
}
```

Each call to `$Locks->fetch($name)` returns a distinct `Lock` handle with its own unique owner
identity. Two `Lock` objects for the same name in the same process never both acquire — the
loser receives `false`, and calling `$Loser->release()` frees nothing. When a holding `Lock` is
destroyed in the process that acquired it, `__destruct()` releases the lock automatically
(forked children never release a parent's lock).

When a project is mounted (`Project::mount()`), the default `path` isolates per project under
`projects/<Name>/storage/locks/` (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/locks/` when
unmounted), and `prefix` defaults to `Context::qualify('')`.

## Database advisory locks across hosts

To coordinate multiple containers or hosts against a shared PostgreSQL or MySQL database, use
the `database` driver with a **primary-pinned single-connection session** built by
[`SQL::pin()`](/manual/ADI/Databases/SQL/overview/#reference):

```php
use Bootgly\ACI\Locks;
use Bootgly\ADI\Databases\SQL;

$Database = new SQL([
   'driver' => 'pgsql',          // or 'mysql'
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => $password,
   // Even when replicas are configured on the application facade,
   // pin() builds a dedicated single-connection session on the primary.
   'replicas' => [
      ['host' => '10.0.0.2', 'port' => 5432],
   ],
]);

$Locks = new Locks([
   'driver' => 'database',
   'dialect' => $Database->SQLConfig->driver,
   'runner' => $Database->pin(),
]);

$Lock = $Locks->fetch('billing-reconcile');
if ($Lock->acquire()) {
   try {
      // runs on at most one container across the fleet
   }
   finally {
      $Lock->release();
   }
}
```

> [!IMPORTANT]
> Advisory locks live for the lifetime of one **database session** on the **primary**:
> - Always use `$Database->pin()` (or an equivalent runner pinned to a single primary connection
>   with `replicas: []` and `pool: ['min' => 0, 'max' => 1]`). Routing to a read replica or
>   rotating across pooled connections breaks lock ownership.
> - If the holding process crashes (`SIGKILL`, OOM, host reboot), the database server releases
>   the session advisory lock automatically as soon as the TCP connection closes.
> - `ACI\Locks` never imports `ADI`: the runner closure
>   `Closure(string $SQL, array $parameters): array{rows: array, affected: int}` keeps the
>   `ACI → ADI` layer boundary intact.

### Dialect support

| Dialect | Mechanism | Key derivation |
|---|---|---|
| `pgsql` | `pg_try_advisory_lock($1)` / `pg_advisory_unlock($1)` / `pg_locks` (`pid = pg_backend_pid()`) | 60-bit non-negative integer from SHA-256 of length-framed `sprintf('bootgly:lock:%d:%s:%d:%s', strlen($prefix), $prefix, strlen($name), $name)` |
| `mysql` | `GET_LOCK(?, 0)` / `RELEASE_LOCK(?)` / `IS_USED_LOCK(?) = CONNECTION_ID()` | 61-char ASCII key `"bootgly:lock:" . substr(sha256(...), 0, 48)` over the same length-framed preimage (fits MySQL's 64-char limit) |
| `sqlite` | Refused at construction with `InvalidArgumentException` | SQLite has no server-side session advisory locks; use the `file` driver on one host |

### Same-process re-entrancy protection

PostgreSQL and MySQL advisory locks are re-entrant inside the same database session, unlike
`flock`. `ACI\Locks\Drivers\Database` tracks held keys per runner closure in a `WeakMap` so
database locks match file locks in-process: a second `Lock` object for the same name on the same
session returns `false` from `acquire()`, and its `release()` frees nothing. Local ownership is
cleared only after the unlock query succeeds (so a throwing `release()` on a still-live session
keeps blocking re-entrancy), and when a key is locally tracked `acquire()` probes the server
(`pg_locks` / `IS_USED_LOCK`) to clear stale entries automatically if the session dropped and
reconnected. `check()` likewise queries the database server directly to confirm the session still
holds the lock.

## Rolling upgrades with `Schedule\Lock`

`Bootgly\ACI\Schedule\Lock` delegates to `ACI\Locks\Drivers\File` over
`Context::locate('schedule/')` while keeping the exact `schedule/<safe-id>.lock` filename
mapping. Processes running v1.5 and v1.6 exclude each other on the same lock file during a
rolling upgrade.

## Reference

### Locks

`Bootgly\ACI\Locks` manages named locks over one configured driver.

```php
__construct (array|Config $config = [])
```

Builds the manager from a config array or `Locks\Config` (marked `#[SensitiveParameter]`).

```php
fetch (string $name): Lock
```

Returns a fresh `Lock` handle bound to `$name` and the configured driver. Each call produces an
independent owner identity.

### Locks\Config

```php
__construct (array $config = [])
```

| Key | Default | Description |
|---|---|---|
| `driver` | `'file'` | Active driver name (`'file'`, `'database'`, or custom registered name) |
| `prefix` | `Context::qualify('')` | Key namespace prefix (used by the Database driver; the File driver isolates via `path`) |
| `path` | `Context::locate('locks')` | Directory for the File driver |
| `dialect` | `'pgsql'` | SQL dialect for the Database driver (`'pgsql'` or `'mysql'`) |
| `runner` | `null` | Primary-pinned runner closure `Closure(string, array): array{rows: array, affected: int}` (required for `'database'`) |

### Locks\Lock

```php
acquire (): bool
```

Tries to acquire the lock without waiting. Returns `true` on ownership, `false` when already
held by another process or another handle in this process.

```php
release (): bool
```

Releases the lock if owned by this handle. Returns `false` without unlocking if another handle
or process owns it.

```php
check (): bool
```

Returns `true` if this handle currently holds the lock (`Database` confirms with the server via
`pg_locks` or `IS_USED_LOCK`).

### Locks\Driver

Abstract contract for lock backends (`File`, `Database`, or custom drivers registered via
`$Locks->Drivers->register($name, $class)`):

```php
acquire (string $name, string $owner = ''): bool
```

Tries to acquire `$name` for `$owner` without blocking.

```php
release (string $name, string $owner = ''): bool
```

Releases `$name` only when held by `$owner`.

```php
check (string $name, string $owner = ''): bool
```

Checks whether `$name` is currently held by `$owner`.

## Next references

- **[Queues](/guide/queues/overview/)** — database-backed queues using the same `SQL::pin()` runner.
- **[Scheduler](/guide/scheduler/overview/)** — cron overlap locks backed by `ACI\Locks\Drivers\File`.
- **[SQL Database](/manual/ADI/Databases/SQL/overview/)** — `SQL::pin()` primary-pinned session runner.
