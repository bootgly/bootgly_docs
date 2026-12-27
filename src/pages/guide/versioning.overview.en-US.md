# Versioning

Bootgly follows [Semantic Versioning 2.0.0](https://semver.org/). This page is the compatibility
promise behind a version number: what an upgrade may change, what it may not, how long a
release is supported, and how a deprecated API leaves the framework.

## What a version number promises

| Bump | Example | What may change |
| --- | --- | --- |
| **Patch** | `1.2.3` → `1.2.4` | Repairs to existing behavior. Nothing documented changes its meaning. |
| **Minor** | `1.2.4` → `1.3.0` | New capabilities. Everything that worked and was documented keeps working the same way. |
| **Major** | `1.3.0` → `2.0.0` | Removals, renames, changed semantics — anything that can break an application. |

Concretely, the following are **major** changes and never ship in a `1.x` release:

- Removing or renaming a public class, method, property, config key, CLI command or option.
- Changing the established semantics of a public API — a different return, a different default,
  a different side effect for the same documented call.
- Adding a required method to an interface that applications implement (a handler, a driver,
  a middleware contract).
- Breaking wire or storage compatibility: a cache record, a session, a queue job or a PID/state
  file written by `1.x` is readable by every later `1.x`.

And these are **not** breaking changes — a minor or a patch may do them:

- Adding methods, properties, config keys, commands or optional parameters.
- Tightening validation of input the documentation already declared invalid.
- Fixing a behavior that contradicted its documentation (the documentation is the contract).
- Changing anything undocumented or marked `@internal`.

## Upgrading

Between `1.x` minors, an upgrade is a version bump, not a migration:

```bash
composer require bootgly/bootgly:^1.3
bootgly test <suite>      # your own suites
```

Read the release notes on the [GitHub release](https://github.com/bootgly/bootgly/releases) —
they are the changelog — and act on any deprecation notice they carry. A kit-based platform
upgrades its pinned framework with `bootgly kit upgrade`.

### Upgrading to v1.6.0 :version="v1.6.0";

- **Docker base image (`php:8.6-nts-bookworm`)**: Both `bootgly/bootgly` and `bootgly/bootgly.kit` now default to PHP 8.6 NTS with the native `Io\Poll` (`epoll`) event loop and `opcache.jit=1054` active. Pass `--build-arg PHP_IMAGE=php:8.5-cli-bookworm` to revert to PHP 8.5; custom images adding native extensions must build them against PHP 8.6 NTS. Host compatibility stays PHP 8.5+. See [Docker — Go back to PHP 8.5](/guide/docker/overview/#go-back-to-php-85).
- **`ext-shmop` requirement**: `Cache\Drivers\Shared` (and components backed by it such as `RateLimit` and `Router\MCP`) now stores raw bytes over `ext-shmop` decoded under an explicit allow-list instead of `ext-sysvshm` serialization. Ensure `ext-shmop` is enabled in your PHP installation; existing `v1.5` shared-memory segments are never overwritten in place.
- **Graceful `SIGTERM` drain & TLS deadlines**: `TCP_Server_CLI::$stopTimeout` defaults to `5` seconds so `SIGTERM` drains in-flight requests before exiting (set `0` to stop immediately); torn TLS records expire after `5` seconds even when `connectionIdleTimeout === 0`; parked deferrals account `27,648 B` (`Request::GENERATION`).
- **`Router::route()` signature**: `Router::route()` accepts a new trailing optional `null|bool $stream = null` parameter for declarative streamed HTTP/2 routes; custom subclasses overriding `Router::route()` must include it.
- **Strict validation, session, queue & DDL guards**: Invalid `Cron` expressions (inverted ranges, out-of-range fields, single-value steps, unknown tokens), non-positive `migrate up [N]` limits, colliding same-second migration slugs, non-scalar/array queue payloads, and `Session::save()` values containing objects/enums/references (or post-head `Session::regenerate()` and unloaded-session mutations) now throw instead of silently continuing. Lost database queue leases emit `Events::Failed` and keep the worker running, numeric-string root session keys now round-trip without rotating the session ID, and MySQL DDL string defaults containing `\` are now properly escaped.
- **`bootgly lint check` relaxations & path guard**: `bootgly lint check` now accepts at most one path argument and reports calls that relax `#[Relaxation]` security defaults (such as `WS_Server_CLI\Upgrade` with `anonymous: true` or custom `origins:`) unless waived with a reasoned `Exemption` in `bootgly.Lint.php`. See [Linter](/guide/linter/overview/).
- **Reserved project names**: `AI` and `Desktop` join the names a project path may not start with. An existing project keeps running and `bootgly projects list` points it out; creating or importing one is refused. See [Reserved names](/guide/getting-started/overview/) for the steps to rename.
- **Mounted-project `BOOTGLY_STORAGE_DIR` override**: Mounted projects still default to `projects/<Name>/storage/`, and now honor `BOOTGLY_STORAGE_DIR` when explicitly set in the process environment (`<BOOTGLY_STORAGE_DIR>/projects/<slug>/`) across `migrate`, `seed`, `startup`, sessions, queues, schedule, cache, storage and uploads, keeping the same ownership and `0775` safety checks on the chosen root. **Deployments that already export `BOOTGLY_STORAGE_DIR` must move existing `projects/<Name>/storage/` state** (sessions, file queues, schedule state, uploads, JWT keys and TLS certificates) to `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` before restarting so persisted data is not left behind. See [Storage](/guide/storage/overview/).
- **MySQL binary-protocol precision parity**: Parameterized MySQL/MariaDB queries now honor column `decimals` metadata so `FLOAT`, `FLOAT(M,D)`, `TIME(fsp)`, zero `DATE` (`'0000-00-00'`) and zero `DATETIME(fsp)`/`TIMESTAMP(fsp)` (`'0000-00-00 00:00:00.000…'`) return the exact same values as unparameterized text-protocol queries. Code that previously worked around `1.100000023841858`, `'0000-00-00 00:00:00'` on zero `DATE`, or 6-digit padded `TIME(fsp)` in binary rows should be reviewed. See [SQL Driver Types](/manual/ADI/Databases/SQL/Drivers/Types/overview/).
- **Generator (`yield`) HTTP handler warm-up**: A `yield`-based `HTTP_Server_CLI` handler now runs once per worker at startup with an empty `Request` (`method` and `URI` blank) before the first live request arrives (in v1.5.x that first execution waited for the first request). Avoid request-dependent code or side effects before the first `yield` / route match.
- **HTTPS HTTP/1.1 close-delimited responses without `close_notify`**: `HTTP_Client_CLI` now reports an HTTPS HTTP/1.1 response carrying neither `Content-Length` nor `Transfer-Encoding: chunked` whose peer closes TCP without a TLS `close_notify` alert as `0 Connection Lost` (preserving received bytes in `$Response->Body->raw`) per RFC 9112 §9.8, instead of `200`.
- **HTTP client header control-character validation**: Setting an `HTTP_Client_CLI` request header value containing any ASCII control character other than horizontal tab (`HTAB`, `0x09`) now throws `InvalidArgumentException` (previously only `CR` and `LF` threw).
- **HTTP/2 interim (`1xx`) response limit**: `HTTP_Client_CLI` over HTTP/2 now caps interim `1xx` responses before a final response at `64` (`INTERIM_LIMIT`), failing with `0 Invalid Response` if exceeded.

### Upgrading to v1.5.0

- **Dedicated WebSocket servers (`WS_Server_CLI`)**: `WS_Server_CLI\Configs` now accepts an `origins:` allowlist checked with `403` before authentication guards (clients sending no `Origin` are still admitted). It defaults to `[]` so cross-origin deployments keep working, and logs a startup warning when `Guards` is configured with `origins` empty. **Every cookie-authenticated or network-trusted dedicated WebSocket endpoint should list its page origins in `origins:`** — see [WS Server CLI — Allowed origins](/manual/WPI/WS/WS_Server_CLI/overview/#allowed-origins-cswsh-protection).
- **Per-project runtime storage layout**: Mounted projects now isolate runtime state inside `projects/<Name>/storage/` (`sessions/`, `queues/`, `schedule/`, `cache[-<euid>]/`, `temp/files/downloaded/`, `observability/`, `logs/`, `security/{jwt,tls}/`, `files/`, `systemd/`, `locks/`) via `Bootgly\ABI\Context`, **always ignoring `BOOTGLY_STORAGE_DIR`** (even in read-only containers). Add `/storage/` to each project's `.gitignore` so runtime files are never committed. Process tracking (`storage/pids/`) stays global at the kit root. Process inspection (`States::list()`) and `bootgly logs` keep discovering legacy `storage/projects/<scope>/{pids,logs}/` automatically; if upgrading an existing deployment from `storage/projects/<scope>/`, move or let it recreate persisted `sessions/`, `queues/`, `schedule/`, `security/jwt/` and `security/tls/` state under `projects/<Name>/storage/` and re-run `bootgly project <Name> startup` to regenerate systemd units.
- **Derived keys, cookies and secrets**: Because `Context::identify()` anchors mounted projects at `projects/<Name>/storage/` (with no UUID file), derived keys, cookies and secrets rotate if a project folder is renamed. Mounted projects using the default `'PHPSID'` session cookie now receive a deterministic per-project name `PHPSID_<hash8>` via `Request\Session::resolve()` (override `Session::$name` explicitly only when sibling apps intentionally share a session cookie).
- **Systemd restarts and startup readiness**: Generated systemd units now use `Restart=always` (instead of `Restart=on-failure`) and default to `--wait=auto` when `configs/database/`, `configs/kv/`, or a non-symlink `queues.php` is present (deferring Redis detection to boot time; controllable with `--wait=auto|targets`, `--wait-timeout=<seconds>`, and `--no-wait`). Re-run `bootgly project <Name> startup` to update existing units.
- **Sub-minute scheduling**: `Bootgly\ACI\Schedule\Cron` now accepts 6-field (`s m h dom mon dow`) expressions alongside 5-field expressions, `Frequencies::Secondly` is added, and `$at` accepts optional `HH:MM:SS` precision.
- **SQL Schema `Types::Decimal` and MySQL literal matching**: `Types::Decimal` now requires an explicit `->size(precision, scale)` uniformly across **SQLite, MySQL and PostgreSQL** in both `create()` and `alter()`/`change()` (missing or invalid precision/scale throws `InvalidArgumentException` naming the column) and compiles to `TEXT` on SQLite so exact decimal strings never suffer IEEE-754 float rounding (`Types::BigInteger` minor units remain a good fit for integer money arithmetic). On MySQL, `*Insensitive` `Matches` variants preserve collation-backed index use without wrapping columns in `LOWER()` (on binary collations, `LIKE` remains case-sensitive unless matched with an explicit `COLLATE` clause or lowercase expression). See [Schema Blueprint](/manual/ADI/Databases/SQL/Schema/Blueprint/overview/).
- **Fail-loud dispatch and queue directory preparation**: `WPI\Queues::dispatch()` and `WPI\Services\Mail::dispatch()` now throw `RuntimeException` when `enqueue()`/`push()` returns `false` (`Queues::push(): bool` is unchanged), and `ACI\Queues\Drivers\File::prepare()` throws `RuntimeException` (including `Context::$reason` on unsafe ancestors) when directory creation fails.
- **Shared-directory permissions and POSIX ACLs**: Non-sticky group-writable ancestors are refused by project-storage validation (set `chmod +t <dir>`, mode `1775`), and security-sensitive newly created files (`ACME_Client\Account`, `ACME_Client\Challenges`, `Schedule\State` lock and `.seal-<nonce>` files) are explicitly clamped to `0600` to counter default POSIX ACLs.

## What is public API

The public API is **what the documentation describes**: the guides and the manual on this site,
the PHPDoc of public members, the CLI `--help` output, and the documented configuration keys.
A class or method being `public` in PHP does not make it public API on its own — if it is not
documented, or is marked `@internal`, it may change in any release.

## Deprecation policy

- A replaced API is **deprecated in the minor that ships its replacement**: its PHPDoc gets a
  `@deprecated` tag, the docs say so and the release notes list it. Using it raises no runtime
  notice — under the framework's error handler an `E_USER_DEPRECATED` notice is thrown as an
  `ErrorException`, which would break every application still calling it.
- **A deprecation never authorizes a removal in the next minor.** The deprecated way keeps
  working, unchanged, until the next major.
- The next major (`2.0.0`) removes what was deprecated during `1.x` — nothing that was not
  deprecated first is removed.

## Support policy

| Version | Bug fixes | Security fixes |
| --- | --- | --- |
| Latest `1.x` minor | ✅ | ✅ |
| Older `1.x` minors | ❌ | ❌ — upgrade to the latest minor |
| `-alpha` / `-beta` / `-rc` pre-releases | until the release they precede ships | until the release they precede ships |
| `0.x` | ❌ | ❌ |

Fixes ship as **patch releases of the latest minor**; there are no backports. Because a minor
upgrade is designed to be a version bump, staying current is the supported path. `1.0` is
**not** a long-term-support line: an LTS line may be declared for a later minor, and would be
announced in the release notes and listed here; it is not promised.

Each `1.x` minor tracks the **two newest PHP minors** (`8.4+` at `1.0`, `8.5+` from `1.5`). Advancing that
two-minor window when a new PHP minor releases happens in a minor; dropping either currently
tracked PHP minor early is a major change.

## Pre-releases

Pre-releases follow [Semantic Versioning 2.0.0 §9](https://semver.org/#spec-item-9) and precede a
MINOR (`X.Y.0`) or MAJOR (`X.0.0`) release — PATCH releases never have pre-releases. They are
always numbered (`N >= 1`) across three stages:

| Stage | Example | Scope & expectations |
| --- | --- | --- |
| **Alpha** | `1.5.0-alpha.1` | Partial milestone scope for early validation and feedback. New APIs introduced in the milestone may change without notice between alphas. |
| **Beta** | `1.5.0-beta.1` | Core capabilities implemented and stabilizing. Targeted API adjustments are still possible before feature freeze. |
| **Release Candidate** | `1.5.0-rc.1` | Milestone scope frozen. Only critical bug and regression fixes before promoting to the stable release. |

Pre-releases carry no compatibility promise between one another and are supported only until the
stable release they precede ships. On Docker Hub a pre-release never moves `latest` or the
`1`/`1.x` aliases — only the exact tag and the `alpha`/`beta`/`rc` channel alias.

The platform repositories (`bootgly-console`, `bootgly-web`) and the starter kit
(`bootgly.kit`) are tagged in lockstep with the framework and follow the same rules.

## Reference

### Version string

```text
{MAJOR}.{MINOR}.{PATCH}                     # stable release (e.g. 1.4.14, 1.5.0, 2.0.0)
{MAJOR}.{MINOR}.0-{alpha|beta|rc}.{N}       # MINOR / MAJOR pre-release (N >= 1; e.g. 1.5.0-alpha.1, 2.0.0-rc.1)
```

The git tag carries a `v` prefix (`v1.2.3`, `v1.5.0-alpha.1`); `BOOTGLY_VERSION` and Docker tags
do not. Between releases `dev` reports the next target with a `-dev` suffix (`1.5.0-dev`); that
string is never tagged or published, and `main` always tracks the latest stable release.

### Commit convention

```text
<type>(<scope>): <description>
```

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). `feat` lands in a
minor, `fix` in a patch, `!` or a `BREAKING CHANGE:` footer in a major.

### Security policy

```text
https://github.com/bootgly/bootgly/blob/main/.github/SECURITY.md
```

Supported versions for security fixes, the private reporting channels and the audit history.
See also the [Security guide](/guide/security/overview/).
