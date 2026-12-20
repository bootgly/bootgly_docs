---
desc: Compare Bootgly HTTP Server CLI against Workerman, Swoole, FrankenPHP, RoadRunner, ReactPHP and Nginx+FPM across features and benchmarks.
---

Bootgly's HTTP Server CLI is a pure-PHP, event-driven server (workers + fibers, no C
extension). This page compares it with the alternatives measured in
[`bootgly_benchmarks`](https://github.com/bootgly/bootgly_benchmarks) across features,
performance and security.

## Features

### Runtime model

| Framework | Engine | Concurrency model | Core dependencies |
|---|---|---|---|
| **Bootgly** | Pure PHP | Workers + fibers, event loop | None (dependency-free core) |
| Swoole 6.2.0 | C extension | Coroutines | `ext-swoole` |
| Hyperf | C extension (Swoole) | Coroutines | `ext-swoole` + framework |
| ReactPHP | Pure PHP | Single-thread async event loop | ReactPHP packages |
| AMPHP | Pure PHP | Fibers async event loop | Amp packages |
| Laravel (Octane) | C extension (Swoole) | Persistent workers / coroutines | Laravel + Octane + `ext-swoole` |
| Laravel (nginx + PHP-FPM) | FPM process pool | Process per request | nginx + PHP-FPM |
| Laravel (OpenLiteSpeed + LSCache) | LSAPI + edge cache | Process pool + cache | OpenLiteSpeed |

Bootgly is the only entry that reaches this throughput class in **pure PHP** — no compiled
extension and no third-party runtime in its core.

### Feature comparison

Everything here ships inside the
[HTTP Server CLI core](https://github.com/bootgly/bootgly/tree/main/Bootgly/WPI/Nodes/HTTP_Server_CLI)
— no extra package.
[Routing](https://github.com/bootgly/bootgly/tree/main/Bootgly/WPI/Nodes/HTTP_Server_CLI/Router),
the [middleware pipeline](https://github.com/bootgly/bootgly/tree/main/Bootgly/WPI/Nodes/HTTP_Server_CLI/Router/Middlewares),
sessions, auth and the
[JSON / View / Database response resources](https://github.com/bootgly/bootgly/tree/main/Bootgly/WPI/Nodes/HTTP_Server_CLI/Response/Resources)
are wired into the request/response lifecycle and used directly (e.g. `$Response->JSON->send(...)`,
`$Response->View->render(...)`, `$Response->Database->...`). The table shows what each
alternative makes you assemble yourself.

_Legend: ✓ built-in · ➕ official/companion package · ✗ not provided_

| Feature | Bootgly | Swoole | Hyperf | ReactPHP | AMPHP | Laravel |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Built-in router | ✓ | ✗ | ✓ | ➕ | ➕ | ✓ |
| Middleware pipeline | ✓ | ✗ | ✓ | ➕ | ✓ | ✓ |
| JSON responses | ✓ | ➕ | ✓ | ➕ | ➕ | ✓ |
| Template / View rendering | ✓ | ✗ | ➕ | ✗ | ✗ | ✓ |
| Async database access (non-blocking) | ✓ | ✓ | ✓ | ➕ | ➕ | ✗ |
| Sessions | ✓ | ✗ | ✓ | ➕ | ➕ | ✓ |
| Authentication | ✓ | ✗ | ➕ | ✗ | ✗ | ✓ |
| Authorization | ✓ | ✗ | ➕ | ✗ | ✗ | ✓ |
| Request validation | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ |
| File downloads (range / streaming) | ✓ | ✓ | ✓ | ➕ | ➕ | ✓ |
| Queue dispatch | ✓ | ✗ | ✓ | ➕ | ➕ | ✓ |
| HTTP client | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [Auto-TLS](/guide/auto-tls/overview/) (Let's Encrypt / ACME, automatic renewal) | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |

**Auto-TLS** — Bootgly's server obtains its HTTPS certificate from Let's Encrypt (ACME v2) and
renews it by itself, hot-swapping it without a restart: no certbot, no cron, no reverse proxy.
The others take certificate files you provision — through certbot, a TLS-terminating proxy
(nginx, Caddy) or a hosting service.

Security middlewares (CORS, CSRF, rate limiting, trusted proxy, secure headers) are listed
under **Security**; raw throughput under **Performance**.

Laravel ships a similar feature checklist, but it runs **synchronously, one request per
process** (see Runtime model) — every database call blocks the worker. Bootgly is the only
stack here that pairs a full, batteries-included framework with an **async, event-driven core
in pure PHP** — exactly what the **Performance** gap reflects (≈ 150× Laravel + FPM on plaintext).

## Performance

### Bootgly vs Swoole — 2026-10-29 (current)

> [!NOTE]
> **Methodology** — 24 logical CPUs (Ryzen 9 3900X, Fedora 44, kernel 7.2 with CPU mitigations
> off), PHP 8.5.12, `tcp_client` runner, 514 connections, 10s per point after a 5s warmup,
> server workers swept from 16 to 24; figures are the peak req/s at each server's best worker
> count. PostgreSQL 16 runs on host networking — never behind Docker's `docker-proxy` — with
> `DB_POOL_MAX=1` for both servers. Bootgly: `main` 42a1398f (1.1.0-dev). Swoole 6.2.0 runs the
> upstream TechEmpower Swoole pattern (`PDOPool`, statement prepared on every request, exactly as
> upstream), with the pool normalized to one connection per worker.

| Route (req/s) | Bootgly | Swoole | Δ |
|---|--:|--:|--:|
| `/plaintext` | 1,049,381 @ 17 | 1,033,729 @ 23 | +1.5% |
| `/json` | 1,064,358 @ 16 | 1,026,736 @ 16 | +3.7% |
| `/db` (single query) | 133,882 @ 16 | 71,843 @ 24 | +86.4% |
| `/query` (20×) | 24,002 @ 24 | 11,687 @ 24 | +105.4% |
| `/fortunes` | 115,638 @ 17 | 77,152 @ 24 | +49.9% |
| `/updates` (20×) | 5,277 @ 24 | 5,033 @ 24 | +4.8% |
| `/cached-queries` | 538,849 @ 17 | 584,399 @ 18 | −7.8% |

Bootgly leads the routes that wait on PostgreSQL by a wide margin (`/db`, `/query`,
`/fortunes`); Swoole's database curves were still rising at 24 workers, the machine's CPU count.
On `/plaintext`, `/json` and `/updates` the two servers sit within a few percent of each other —
a tie at this client shape — and Swoole leads `/cached-queries`, the one route with no database
round trip once its cache is primed.

> [!IMPORTANT]
> **`/plaintext` claim protocol (`GET /`, 2026-10-29).** Same machine and run, worker counts
> 16-20, **three paired runs per point** (15 pairs; each run measures both servers back to back,
> so machine drift cancels):
>
> | Server workers | Bootgly (median) | Swoole (median) | Paired median |
> |---|--:|--:|--:|
> | 16 | **1,100,393** | 1,073,934 | +2.5% |
> | 17 | 1,069,254 | 1,072,373 | −0.2% |
> | 18 | 1,068,199 | 1,080,261 | −0.8% |
> | 19 | 1,096,348 | 1,071,922 | +1.4% |
> | 20 | 1,094,057 | **1,086,952** | +0.7% |
>
> Peak vs peak — Bootgly **1,100,393 @ 16** vs Swoole **1,086,952 @ 20** = **+1.2%**; 10 of 15
> pairs favour Bootgly and the paired median is +1.2% — a statistical tie with Swoole.

### Multi-framework sweep — 2026-07-04 (historical)

> [!NOTE]
> Kept for Hyperf, ReactPHP, AMPHP and Laravel, which were not re-measured. It ran on a
> different environment (WSL2, PHP 8.4.22, Bootgly v0.19.1-beta): do not compare its columns
> with the table above.

> [!NOTE]
> **Methodology** — 24 logical CPUs (WSL2), PHP 8.4.22, 514 connections, 10s per point,
> `DB_POOL_MAX=1` for **every** framework (symmetric database footprint). Each server's
> **worker count** (`--server-workers`) was swept from 1 to 24; figures are the peak req/s at
> each framework's best worker count. The Bootgly series was measured on
> **v0.19.1-beta** (persistent Fiber pool + DBAL hot path, 2026-07-04); opponent series are
> the published 2026-06 runs on the same machine and setup. Reproduce with the
> [HTTP_Server_CLI benchmark case](https://github.com/bootgly/bootgly_benchmarks/tree/main/HTTP_Server_CLI),
> full per-opponent runs under [results](https://github.com/bootgly/bootgly_benchmarks/tree/main/HTTP_Server_CLI/results).

Peak req/s per route, at each framework's best worker count:

| Route (req/s) | Bootgly | Swoole | Hyperf | ReactPHP | AMPHP | Laravel Octane |
|---|--:|--:|--:|--:|--:|--:|
| `/plaintext` | 1,030,930 | 964,908 | 358,576 | 267,158 | 99,093 | 11,482 |
| `/json` | 1,037,342 | 979,082 | 347,233 | 269,292 | 99,244 | 11,413 |
| `/db` (single query) | 166,746 | 95,718 | 75,883 | 43,190 | 29,008 | 8,094 |
| `/query` (20×) | 24,966 | 17,263 | 15,800 | 924 | 1,890 | 2,326 |
| `/fortunes` | 131,263 | 98,557 | 75,650 | 42,550 | 14,954 | 7,695 |
| `/updates` (20×) | 5,782 | 3,721 | 3,499 | 1,086 | 809 | 321 |

> [!NOTE]
> **Versions** — Bootgly v0.19.1-beta · Swoole 6.2.0 (ext-swoole) · Hyperf v3.2.0-beta.1
> (Swoole engine) · ReactPHP react/http v1.11.0 · AMPHP amphp/http-server v3.4.6 ·
> Laravel v13.16.1 + Octane v2.17.5 (Swoole engine).

In this sweep Bootgly led **every route against every framework**. Against Swoole — the
closest competitor — the lead ranged from +6.0% (`/json`) and +6.8% (`/plaintext`) to +33.2%
(`/fortunes`), +44.6% (`/query`), +55.4% (`/updates`) and **+74.2%** (`/db`). Laravel
(Octane) is shown; on nginx + PHP-FPM the gap widens to ≈ 150× on `/plaintext`.

> [!IMPORTANT]
> **`/plaintext` re-measured 2026-07-25 (v1.0.0 claim protocol).** Fresh boot, same machine
> and runner as the sweep above, worker counts 16-20, **six paired runs per point** (24 pairs;
> each run measures both servers back to back, so machine drift cancels):
>
> | Server workers | Bootgly (median) | Swoole (median) | Paired median |
> |---|--:|--:|--:|
> | 16 | **1,084,550** | 991,147 | +9.9% |
> | 17 | 1,078,706 | **1,003,388** | +6.8% |
> | 18 | 1,039,580 | 986,236 | +6.2% |
> | 19 | 1,008,614 | 980,385 | +4.6% |
> | 20 | 949,322 | 909,267 | +4.4% |
>
> Peak vs peak — each server at its own best worker count — Bootgly **1,084,550 @ 16** vs
> Swoole **1,003,388 @ 17** = **+8.1%**. Across all 24 pairs the median is +6.2% and 23 of 24
> favour Bootgly. This supersedes the `/plaintext` row in the table above (+6.8% on
> 2026-07-04); the other routes are unchanged.
>
> **The margin is client-shape dependent, and we say so.** Measured instead with the
> orchestrator runner — a heavier, co-located accounting client that competes with the server
> for the same CPUs — the two servers come out level at 18 workers. Roughly 62% of Bootgly's
> per-worker CPU is kernel syscall time in this workload, so a client that takes CPU away from
> the box compresses any framework-level difference. The figures published here use the
> `tcp_client` runner because that is the harness every report in this comparison uses.

Full sweep charts (server-workers 1→24, click for the complete report):

**vs Swoole 6.2.0** — [report](https://github.com/bootgly/bootgly_benchmarks/blob/main/HTTP_Server_CLI/results/swoole/RESULTS-techempower-2026-07-04_002103.md)

![Bootgly vs Swoole — TechEmpower throughput](https://github.com/bootgly/bootgly_benchmarks/raw/main/HTTP_Server_CLI/results/swoole/RESULTS-techempower-2026-07-04_002103.chart.throughput.png)

**vs Hyperf v3.2.0-beta.1** — [report](https://github.com/bootgly/bootgly_benchmarks/blob/main/HTTP_Server_CLI/results/hyperf/RESULTS-techempower-2026-07-04_002106.md)

![Bootgly vs Hyperf — TechEmpower throughput](https://github.com/bootgly/bootgly_benchmarks/raw/main/HTTP_Server_CLI/results/hyperf/RESULTS-techempower-2026-07-04_002106.chart.throughput.png)

**vs ReactPHP v1.11.0** — [report](https://github.com/bootgly/bootgly_benchmarks/blob/main/HTTP_Server_CLI/results/reactphp/RESULTS-techempower-2026-07-04_002108.md)

![Bootgly vs ReactPHP — TechEmpower throughput](https://github.com/bootgly/bootgly_benchmarks/raw/main/HTTP_Server_CLI/results/reactphp/RESULTS-techempower-2026-07-04_002108.chart.throughput.png)

**vs AMPHP v3.4.6** — [report](https://github.com/bootgly/bootgly_benchmarks/blob/main/HTTP_Server_CLI/results/amphp/RESULTS-techempower-2026-07-04_002111.md)

![Bootgly vs AMPHP — TechEmpower throughput](https://github.com/bootgly/bootgly_benchmarks/raw/main/HTTP_Server_CLI/results/amphp/RESULTS-techempower-2026-07-04_002111.chart.throughput.png)

**vs Laravel Octane v2.17.5** — [report](https://github.com/bootgly/bootgly_benchmarks/blob/main/HTTP_Server_CLI/results/laravel-octane/RESULTS-techempower-2026-07-04_002118.md)

![Bootgly vs Laravel Octane — TechEmpower throughput](https://github.com/bootgly/bootgly_benchmarks/raw/main/HTTP_Server_CLI/results/laravel-octane/RESULTS-techempower-2026-07-04_002118.chart.throughput.png)

## Security

The HTTP layer ships hardening **by default** (Bootgly HTTP security audit, June 2026), each
item exercised by the
[HTTP security test suite](https://github.com/bootgly/bootgly/tree/main/Bootgly/WPI/Nodes/HTTP_Server_CLI/tests/Security).
The benchmarked alternatives do not publish an equivalent comparative audit, so this section
documents Bootgly's built-in posture rather than ranking competitors — security in those
stacks is largely framework- and application-dependent.

| Area | Bootgly built-in default |
|---|---|
| HTTP protocol | Bare-LF request line rejected (`400`); unsupported version → `505` |
| Connection limits | Global **and** per-IP concurrency ceiling |
| Client IP trust | Immutable peer; `X-Forwarded-*` honored only behind an opt-in trusted proxy |
| Rate limiting | Sliding window, IPv6 `/64` grouping, global cap, pluggable key |
| CSRF | Per-response token masking (BREACH-resistant) with dual-accept validation |
| Chunked decoding | Absolute deadline + body-size cap on the decoder |
| JSONP | `text/javascript` + `X-Content-Type-Options: nosniff`, callback length cap |
| CORS | Restrictive default (no wildcard fallback), `Vary: Origin` on reflected origins |
| Security headers | CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, Referrer-Policy, Permissions-Policy |
| Sessions | Framework-owned `Secure` + `HttpOnly` cookies |
| Caching | ETag / compression gated to `2xx`/`3xx`; RFC 7232 `If-None-Match` handling |
| Views | Render-path whitelist + normalization |

> [!NOTE]
> These are server-layer defaults built into Bootgly's HTTP stack. Bring-your-own
> equivalents exist for most frameworks, but they are opt-in or live in application code
> rather than the server core.
