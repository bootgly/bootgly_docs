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

### Upgrading to v1.5.0

- **Dedicated WebSocket servers (`WS_Server_CLI`)**: `WS_Server_CLI\Configs` now accepts an `origins:` allowlist checked with `403` before authentication guards (clients sending no `Origin` are still admitted). It defaults to `[]` so cross-origin deployments keep working, and logs a startup warning when `Guards` is configured with `origins` empty. **Every cookie-authenticated or network-trusted dedicated WebSocket endpoint should list its page origins in `origins:`** — see [WS Server CLI — Allowed origins](/manual/WPI/WS/WS_Server_CLI/overview/#allowed-origins-cswsh-protection).
- **Per-project runtime storage isolation**: Mounted projects now isolate runtime state under `storage/projects/<scope>/` (`pids/`, `sessions/`, `queues/`, `schedule/`, `cache[-<euid>]/`, `temp/files/downloaded/`, `observability/`, `logs/`, `security/{jwt,tls}/`, `files/`, `systemd/`) via `Bootgly\ABI\Context`. Process inspection (`project show`/`stop`/`reload`, `projects show`) and `bootgly logs` keep discovering legacy top-level `storage/pids/` and `storage/logs/` automatically; if upgrading an existing single-project deployment in place, move or let it recreate persisted `sessions/`, `queues/`, `schedule/`, `security/jwt/` and `security/tls/` state under `storage/projects/<scope>/`, and re-run `bootgly project <Name> startup` to pick up the updated systemd units.
- **SQL Schema `Types::Decimal`**: MySQL and PostgreSQL now require an explicit `->size(precision, scale)` on `Types::Decimal` columns in both `create()` and `alter()`/`change()` (omitting it throws `InvalidArgumentException` instead of silently truncating fractional digits). On SQLite, `Types::Decimal` maps to `NUMERIC` affinity — store minor units in `Types::BigInteger` for exact monetary arithmetic. See [Schema Blueprint](/manual/ADI/Databases/SQL/Schema/Blueprint/overview/).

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
