# Observability

Bootgly ships a native, dependency-free metrics stack at `Bootgly\ACI\Observability`. A central
`Observability` registry holds **instruments** (counter, gauge, histogram) and **collectors**
(process + runtime health). Calling `gather()` snapshots everything into a `Snapshot`, which an
**exporter** turns into bytes (JSON, Prometheus text, OTLP). The HTTP server exposes it itself — a
built-in `/health` probe and a built-in `/metrics` endpoint that merges every worker's metrics.
Everything is built in —
no Composer dependency, and the collector lives one layer below the web server (`WPI` feeds `ACI`,
never the other way around).

## Built-in health endpoint (K8s probes)

The HTTP server answers health probes natively — no route, no middleware, no
Observability registry required. Opt in with the `health:` parameter of `HTTP_Server_CLI\Configs`:

```php
$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      health: '/health'   // ← built-in probe endpoint (null = disabled, the default)
   )
);
```

`configure()` is variadic over **Configs** value objects — one per concern, in any order — and every
Configs is **named-arguments only**: a positional `new HTTP_Server_CLI\Configs('0.0.0.0', 8080, 4)`
raises a `TypeError`.

On the Web platform (`Web\App`) it is **on by default** at `/health` — pass
`health: null` on the `Web\App\Configs` handed to `configure()` to disable it.

```bash
curl -s http://127.0.0.1:8080/health
# {"status":"ok"}
```

The guard answers `GET`/`HEAD` on the exact configured path **before the middleware
pipeline** — RateLimit, Authentication or any user middleware can never break a probe —
and always with `Cache-Control: no-store`. The body is deliberately minimal: the
endpoint is middleware-proof (auth cannot gate it), so it never leaks process internals;
rich vitals (pid, memory, connections) live in the metrics endpoint below, which only the
scrapers you allow can read. A reachable worker that accepts and serves the request
*is* the health signal, which makes one endpoint valid for both Kubernetes probes:

```yaml
livenessProbe:
  httpGet: { path: /health, port: 8080 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /health, port: 8080 }
  periodSeconds: 5
```

When configured, the framework path shadows an identical user route. Deep readiness
(database pings, queue depth) stays an application concern.

## Serve `/metrics`

The HTTP server serves its metrics itself — no route, no registry to build. Turn the endpoint on with
the `metrics:` parameter of `HTTP_Server_CLI\Configs`:

```php
$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      metrics: '/metrics'   // ← built-in metrics endpoint (null = off, the default)
   )
);
```

Scrape it from the same host:

```bash
# Prometheus text exposition (v0.0.4) by default:
curl -s http://127.0.0.1:8080/metrics
# # HELP http_requests_total Total HTTP requests handled.
# # TYPE http_requests_total counter
# http_requests_total 1024
# # TYPE server_connections_accepted_total counter
# server_connections_accepted_total{transport="tcp"} 980
# # TYPE process_memory_bytes gauge
# process_memory_bytes{pid="12345"} 6291456
# ...

# …or the JSON exporter's document, when you ask for it:
curl -s -H 'Accept: application/json' http://127.0.0.1:8080/metrics
# {"timestamp":...,"metrics":{"http_requests_total":{...}, ...}}
```

What the endpoint does:

- **It runs before the middleware pipeline**, like the health probe: no middleware or route ever
  sees a request to it. The path is matched with any trailing slashes and any query (`/metrics/`,
  `/metrics?x=1`); `GET` and `HEAD` scrape, any other method gets a `404`.
- **Every worker, merged.** A scrape lands on one worker; it answers with its own live metrics
  plus every other worker's latest snapshot (see *How the workers' metrics merge*, below).
- **Everything a worker measures.** Turning it on turns `collectors` on (transport and loop-lag
  series), and each worker records the HTTP request metrics (`Telemetry`) unless your application
  already booted them on its registry. The registry is `Observability::$Instance`, with the
  `Process` and `Runtime` collectors — any instrument you push onto it is exported too.
- **Never cached**: every scrape it answers carries `Cache-Control: no-store`.
- **Off costs nothing measurable**: with `metrics: null` the only work left is one `null` compare per
  request.

The path is one exact absolute path — no query, fragment, whitespace, empty segment or trailing
slash — and cannot be the `health` path; anything else is refused when the Configs are built. On the
Web platform, pass the same options on `Web\App\Configs`.

### Who may scrape

By default only **this host** may scrape: the socket peer must be a loopback address (`127.0.0.0/8`
or `::1`), and no token is asked. Open it to your scrapers with an `Access` policy — the addresses
they connect from, and a Bearer token:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Access;

$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      metrics: '/metrics',
      Access: new Access(
         allow: ['10.0.0.0/8', 'fd00::/8'],     // IP literals and CIDR ranges, IPv4 and IPv6
         token: getenv('METRICS_TOKEN') ?: null  // ≥ 32 characters, e.g. bin2hex(random_bytes(32))
      )
   )
);
```

```bash
curl -s -H "Authorization: Bearer $METRICS_TOKEN" http://10.0.0.8:8080/metrics
```

- The policy decides on the **socket peer** — never on an address a client wrote in a header — and
  compares the token in constant time.
- A scrape the policy refuses is answered **`404` with an empty body**: no metrics, and nothing that
  tells a wrong token from a missing one. It still counts in `http_responses_total{class="4xx"}`.
- A policy that would let **every** address scrape without a token (`0.0.0.0/0`, `::/0`, or ranges
  that add up to them) is refused when the Configs are built. With a token, any range is allowed.
- Without a token the server logs a warning when it starts, naming the path and the allowed
  addresses.

### Behind a reverse proxy

A reverse proxy connects from its own address — often loopback — so the socket peer the policy sees
is the proxy, not the client. Two rules keep the endpoint private:

1. **A request that carries a forwarding header** (`Forwarded`, `X-Forwarded-For`, `X-Real-IP`,
   `Via`, and the CDN variants such as `CF-Connecting-IP`) came through a proxy: it is allowed only
   **with the token**, whatever its peer.
2. **Never forward the path** to a server that has no token — a proxy that adds no forwarding header
   would look like a local scraper. Block it at the proxy:

```nginx
location = /metrics { return 404; }
```

If Prometheus scrapes through the proxy, allow the proxy's address and set a token.

### In a container

Inside a container the scraper is not on loopback: allow its network and set a token, then publish
the port only where the scraper runs.

```php
Access: new Access(allow: ['172.16.0.0/12'], token: getenv('METRICS_TOKEN') ?: null)
```

### How the workers' metrics merge

Each worker writes its registry to `projects/<Name>/storage/observability/<instance>/worker-<pid>.json`
when a project is mounted (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/observability/<instance>/worker-<pid>.json` when unmounted) every 5
seconds and when it stops (`<instance>` is the server's state id, e.g. `HTTP_Server_CLI.8080`, or `Demo~HTTP_Server_CLI.8080` in a project).
The master creates the directory owner-only (`0700`) before the workers start, and each file is
`0600`, written atomically. A server whose directory is a link, belongs to another user or is open
to others refuses to start, saying which; started as root with a `user`, the directory is created
for that user.

- **Counters never go back.** When a worker leaves — recycled, crashed or killed — the master folds
  its counters and histograms into the instance's retired totals, so the merged sums keep growing.
  The worker that answers a scrape writes the snapshot it exposes first, so the next scrape —
  whichever worker answers it — never shows less. Gauges and series labelled by `pid` (the process collectors) leave with the process.
- **A worker that cannot write its snapshot** (its directory gone or read-only, a full disk)
  answers the scrapes that reach it with `503` (empty body, `no-store`) until a write lands, and
  logs one warning naming the directory and the cause — one per failure streak, and one more only
  when the cause changes (a full disk is one cause, however many writes it refuses) — alert on
  failed scrapes, not only on missing series.
- **A `NaN` or infinite sample is no failure.** The text shows `NaN`, `+Inf` or `-Inf`; JSON holds
  no such number, so the JSON document writes the same token as a string (`"value": "NaN"`) and
  marks itself `"finite": false`.
- **A worker that dies without stopping** loses at most its last 5 seconds.
- **A restart or a reload starts from zero** — a counter reset, which `rate()` reads as one.
- **Recycling adds `pid` series**: each new worker brings its own `process_*{pid=…}` series. With
  aggressive `maxRequests` recycling, aggregate them by `sum without (pid)`.
- An orderly stop removes the instance directory.

> [!NOTE]
> The demo project turns the endpoint on (`metrics: '/metrics'`). Its `Observability` route set
> (`router/routes/Observability.routes.php`) keeps a richer `/health` route (this worker's pid,
> uptime and memory) and bridges the socket counters onto the same registry, so they are exported
> too.

## Record your own metrics

Create instruments and register them on a registry. There are three kinds:

```php
use Bootgly\ACI\Observability;
use Bootgly\ACI\Observability\Metrics\Counter;
use Bootgly\ACI\Observability\Metrics\Gauge;
use Bootgly\ACI\Observability\Metrics\Histogram;

$O = new Observability();

$Requests = new Counter(name: 'http_requests_total', help: 'Total requests.', labels: ['method' => 'GET']);
$Workers  = new Gauge(name: 'workers_active', help: 'Active workers.');
$Latency  = new Histogram(name: 'request_duration_seconds', help: 'Request latency.');

$O->Metrics->push($Requests)->push($Workers)->push($Latency);

$Requests->increment();        // +1 (counters are monotonic; negative deltas throw)
$Workers->set(8.0);            // absolute value (also increment()/decrement())
$Latency->observe(0.042);      // one observation into the buckets
```

A **counter** only goes up (totals). A **gauge** is a value that moves in both directions. A
**histogram** buckets observations — its default buckets are Prometheus' (`0.005s … 10s`), override
with `buckets:`. Instruments sharing a `name` but different `labels` become distinct series under
that name.

> [!NOTE]
> Make the registry reachable from anywhere by assigning the optional global instance:
> `Observability::$Instance = $O;`. Routes and the metric bridge then share one registry.

## Collect process & runtime health

`new Observability()` auto-registers two **collectors**, so a snapshot carries self-health out of
the box (each series is labelled by the `pid` of the process that collects it — a registry built
before the fork labels each worker with its own — so worker series stay distinct when merged):

| Collector | Metrics |
|---|---|
| `Process` | `process_memory_bytes`, `process_memory_peak_bytes`, `process_cpu_seconds_total`, `process_uptime_seconds`, `process_open_fds` |
| `Runtime` | `runtime_gc_runs_total`, `runtime_gc_collected_total`, `runtime_included_files`, `runtime_opcache_memory_used_bytes`, `runtime_opcache_hit_rate` |

They read only PHP builtins and `/proc/self` — never higher-layer classes. Pass
`new Observability(collectors: false)` for a bare registry with no health metrics.

## Collect transport and loop-lag metrics

The TCP and UDP servers count their own traffic. Turn the counts into metrics with `collectors:` —
every server that builds on them takes it (`TCP_Server_CLI`, `UDP_Server_CLI`, and through TCP,
`HTTP_Server_CLI` and `WS_Server_CLI`):

```php
use Bootgly\ACI\Observability;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

// The registry the workers report to — built before start(), so every worker inherits it
Observability::$Instance = new Observability;

$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      collectors: true   // ← transport + loop-lag metrics in each worker (false = the default)
   )
);
```

Each worker registers these series on `Observability::$Instance` when it boots (it builds one when
none is set):

| Metric | Type | What it counts |
|---|---|---|
| `server_connections_accepted_total` | counter | Connections (UDP: peers) the server admitted |
| `server_connections_closed_total` | counter | Admitted connections (peers) closed |
| `server_connections_active` | gauge | Admitted connections (peers) open now |
| `server_connections_refused_total{reason}` | counter | Connections (UDP: new peers' datagrams) refused, by `reason` |
| `server_received_bytes_total` / `server_sent_bytes_total` | counter | Bytes received / sent |
| `server_received_datagrams_total` / `server_sent_datagrams_total` | counter | Datagrams received / sent (UDP only) |
| `event_loop_lag_seconds` | histogram | How late the worker's event loop runs a timer due every 0.1 s |
| `event_loop_poll_scanning` | gauge | `1` while PHP 8.6's per-wait scan of every watcher is on (`Poll` loop only) |
| `event_loop_poll_forced_rearms_total` | counter | Re-arms (`EPOLL_CTL_MOD`) the `Poll` loop issued after wakeups |
| `event_loop_poll_exemptions_total` | counter | `Poll` reads that skipped the re-arm through `Drain` |
| `event_loop_poll_revisits_total` | counter | `Poll` custom-owner dispatches repeated for buffered bytes |

The `event_loop_poll_*` series exist only on TCP workers running the
[Poll](/manual/WPI/Events/Poll/overview/#edge-triggered-readiness-on-epoll) loop (PHP 8.6+).
Every series carries `transport="tcp"` or `transport="udp"` (the `event_loop_*` series have no label) and no
`pid`: each one is a per-worker total that sums into the fleet's when worker snapshots are merged.
Refusal reasons exist at zero from the first scrape:

- **TCP** — `accept` (the accept call failed), `peer` (unreadable peer address), `blacklist`,
  `capacity` (`maxConnections`), `headroom` (the descriptor reserve), `ip`
  (`maxConnectionsPerIP`), `handshakes` (too many pending TLS handshakes), `loop` (the event loop
  had no room for the socket).
- **UDP** — `peer`, `blacklist`, `capacity`, `ip`, `rollback` (an admission undone before it
  completed), `budget` (the admission ran out of its bounded work).

A TCP connection counts as accepted once it is registered, so a `loop` refusal also counts as accepted
and closed — `accepted − closed` always equals `active`. A UDP peer counts as accepted only once its
admission is final, and as closed when it is forgotten (closed and released, or expired). The bytes
count what a write delivered, never what it attempted.

The totals live as long as the worker: `stats reset` on the console never zeroes them, and a worker
that is replaced starts again from zero, which a counter-aware consumer (Prometheus `rate()`) reads
as a reset. With `collectors: false` no instrument, registry or timer is built; the only cost left is
two integer increments per UDP datagram received or sent, one per connection accepted, closed or
refused, and one weak-map entry per admitted UDP peer.

The lag histogram arms one recurring timer on the worker's event loop, which hands each run the
instant it was due at. Each run observes how far past that instant it ran: a callback, a blocking
call or a long pass that holds the loop shows up as lag. A stall of S seconds records at least
S − 0.1 s; one shorter than 0.1 s is recorded only when it overlaps a due point.

## Bridge existing server counters

The web server already counts socket reads, writes, bytes and errors (`Connections::$stats`). Surface
them as **observable** instruments — a callback that reads the live value at snapshot time. This is
how `WPI` feeds `ACI` without the collector ever importing the server:

```php
use Bootgly\ACI\Observability\Metrics\Counter;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Connections;

Connections::$stats = true;   // enable the server's socket counters (lazy, like the `stats` command)

$O->Metrics
   ->push(new Counter(name: 'http_bytes_read_total',    help: 'Bytes read.',    observe: static fn () => Connections::$read))
   ->push(new Counter(name: 'http_bytes_written_total', help: 'Bytes written.', observe: static fn () => Connections::$written));
```

Because the counters are per-process after the fork, each worker reports its own totals — merging the
per-worker files sums them into a fleet total. `Gauge` accepts the same `observe:` callback.

## Watch how much of the reactor deferred work is using

Every `$Response->wait($socket)` parks a Fiber on its own descriptor inside the event loop, and those
descriptors share one budget with your client connections. `Select::$parked` is the **high-water
mark** of that population — the most scheduled waiters the reactor has held at once, since the worker
started:

```php
use Bootgly\ACI\Observability\Metrics\Gauge;
use Bootgly\WPI\Events\Select;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$O->Metrics->push(new Gauge(
   name: 'reactor_parked_peak',
   help: 'Most scheduled waiters this reactor held at once.',
   // ? `$Event` is a typed static: guard with isSet() so a snapshot taken
   //   before the reactor exists reads 0 instead of raising an Error.
   observe: static fn () => isSet(HTTP_Server_CLI::$Event)
      && HTTP_Server_CLI::$Event instanceof Select
         ? HTTP_Server_CLI::$Event->parked
         : 0
));
```

A synchronous application reports `0` forever — nothing is ever scheduled. A value that climbs toward
the selector's 1000-descriptor ceiling is the early warning that deferred work is crowding out new
connections: past that ceiling the reactor refuses the wait and the deferred handler fails instead of
parking.

Read it as a peak, not a level. Sampling the live count from inside a request almost always returns
`1` — the caller's own generation — which is why a spot check cannot tell a busy reactor from an idle
one, and why a load test that "showed nothing" may simply never have filled the queues.

## Record HTTP request metrics

`Telemetry` records per-request metrics through the HTTP server's request admission — the server
hands it each request as it arrives and reports back when the request ends. One `boot()` call wires
it onto a registry:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Telemetry;

new Telemetry($O)->boot();
```

It records `http_requests_total`, `http_responses_total{class}` (`2xx`, `4xx`, …),
`http_request_duration_seconds` (histogram) and `http_requests_in_flight`.

> [!IMPORTANT]
> **`http_requests_total` and `sum(http_responses_total)` are not meant to match.**
>
> A request whose client disconnected, or whose deferred work was torn down before a response
> became observable, still counts as a request: it increments `http_requests_total`, observes a
> duration, and leaves `http_requests_in_flight`. But it has no status, and Bootgly does not
> invent one — there is no synthetic `499` — so it adds nothing to `http_responses_total`.
> A request a `Received` listener refuses is answered, though — `500`, or `503` for a worker
> budget refusal — and counts under that class.
>
> The difference is therefore a real signal rather than a bookkeeping error:
>
> ```promql
> http_requests_total - sum(http_responses_total)
> ```
>
> is the number of exchanges that ended without an observable response. A steady trickle is
> normal (clients do go away mid-request). A jump means clients are abandoning requests or a
> worker is tearing down deferred work — worth correlating with the duration histogram, since
> both point at the same requests.

> [!NOTE]
> Until `boot()` the server admits nothing — the hot path is unaffected when telemetry is off. With
> telemetry on, every request is tracked from its admission to its end, synchronous, deferred or
> cancelled, so its duration is exact either way; the per-request recording is allocation-light
> (counters/gauge are plain accumulators exposed by *observable* instruments; only the duration
> histogram records per request).
>
> Telemetry does not switch on the public `Received`/`Handled` events: its own listeners on them are
> passive (see [Listen without switching work on](/guide/events/overview/#listen-without-switching-work-on)).
> Nor does it keep routes declared with `cache:` out of the route cache: a request served from it is
> recorded like any other, under its status and with its own duration.

## Export a snapshot

`gather()` builds a `Snapshot`; an exporter encodes it. The JSON exporter emits one
`{timestamp, metrics}` document (float values preserved, e.g. `5.0`):

```php
use Bootgly\ACI\Observability\Exporters\JSON;

$Snapshot = $O->gather();
$json = $O->export(new JSON);     // shorthand for (new JSON)->export($O->gather())
```

## Snapshots of your own

The built-in endpoint does the per-worker merging for you. To keep snapshots elsewhere — another
process, a sidecar — `dump()` writes one atomically (temp + rename, owner-only `0600` by default):

```php
use Bootgly\ACI\Observability\Exporters\JSON;

$O->dump(new JSON, "$dir/worker-" . getmypid() . ".json");
```

`Snapshot->merge()` sums counter/gauge values and adds histogram buckets/sum/count for series with
the same name **and** labels; series with different labels are kept side by side.

> [!NOTE]
> `Observability::aggregate()` — a glob-and-merge of dump files — is deprecated since 1.4.0: the
> built-in endpoint merges the workers itself, and never lets a counter go back when a worker
> leaves. It stays until 2.0.

## Scrape with Prometheus

Point a scrape job at the endpoint — with the token in a file, never in the job itself:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: bootgly
    metrics_path: /metrics
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/bootgly.token
    static_configs:
      - targets: ['10.0.0.8:8080']
```

On the same host, with the default policy (loopback, no token), `static_configs` alone is enough.

The `Prometheus` exporter is also usable directly — `# HELP`/`# TYPE` headers, one line per series,
histograms expanded to `_bucket`/`_sum`/`_count`:

```php
use Bootgly\ACI\Observability\Exporters\Prometheus;

echo $O->export(new Prometheus);
# # HELP http_requests_total Total requests.
# # TYPE http_requests_total counter
# http_requests_total{method="GET"} 5
```

Pass `new Prometheus(namespace: 'bootgly')` to prefix every metric name.

## Push with OpenTelemetry (OTLP)

For push pipelines, encode the snapshot as OTLP/HTTP JSON and POST it to a collector. The encoder is
pure (ACI — counter → `sum`, gauge → `gauge`, histogram → `histogram`):

```php
use Bootgly\ACI\Observability\Exporters\OTLP;

$body = $O->export(new OTLP(service: 'my-service'));
```

Bootgly ships a ready ship script that merges the running server's worker snapshots — as the
endpoint does — and POSTs them once. Run it on an interval (cron / systemd-timer), from the Bootgly
root, as the server's runtime user (the snapshot directory is owner-only):

```bash
cd /path/to/bootgly
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318 \
OTEL_SERVICE_NAME=my-service \
php scripts/observability-ship.php
# observability-ship: POST http://collector:4318/v1/metrics → HTTP 200
```

It reads the one server instance under `storage/observability/`; with several, name the one to
ship with `BOOTGLY_OBSERVABILITY_DIR`. The server must run with its metrics endpoint on — the
workers write their snapshots then, whether or not anyone scrapes.

## Reference

```php
new Observability (bool $collectors = true)
```
The registry. Holds public `Metrics` and `Collectors`; when `$collectors` is true (default)
auto-registers the `Process` + `Runtime` health collectors. Static `$Instance` is an optional shared
handle.

```php
Observability->gather (): Snapshot
```
Reads every instrument and runs every collector into one point-in-time `Snapshot`.

```php
Observability->export (Exporter $Exporter): string
```
Encodes the current snapshot through an exporter (shorthand for `$Exporter->export($this->gather())`).

```php
Observability->dump (Exporter $Exporter, string $path, int $permissions = 0600, bool $durable = true): bool
```
Gathers, encodes and atomically writes the snapshot to `$path` (temp + rename, creating its
directory), with mode `$permissions` (owner-only by default). `$durable: false` skips syncing to disk
— for a snapshot rewritten every few seconds.

```php
Observability::aggregate (string $pattern, float $maxAge = 0.0): Snapshot
```
**Deprecated since 1.4.0** (removed in 2.0) — the HTTP server's metrics endpoint merges its workers
itself. Reads and merges every JSON snapshot matching the glob `$pattern`; when `$maxAge > 0`, files
older than that many seconds are skipped.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Access (array $allow = ['127.0.0.0/8', '::1'], null|string $token = null)
```
Who may scrape the metrics endpoint (`HTTP_Server_CLI\Configs(Access:)`). `$allow` lists IP literals
and CIDR ranges (IPv4, IPv6, IPv4-mapped) of the socket peers allowed; `$token` is the Bearer token
every scrape must carry — an RFC 6750 `b64token` of at least `Access::LENGTH` (32) characters. Throws
`InvalidArgumentException` on an empty or malformed `$allow`, a short or malformed token, or ranges
that cover every IPv4 or every IPv6 address without a token. The token never shows in a dump or a
trace. Public `$allow`; `$guarded` tells whether a token is required.

```php
Access->authorize (string $peer, string $token, bool $forwarded): bool
```
Decides one scrape: the socket peer must fall inside `$allow`; with a token set, `$token` (the Bearer
credential the request carried, `''` for none) must equal it, compared in constant time; without
one, a `$forwarded` request (one carrying a forwarding header) is refused.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Census (string $directory)
```
The per-worker snapshots of one server instance (`projects/<Name>/storage/observability/<instance>/`
when a project is mounted — or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment — or `storage/observability/<instance>/` when unmounted), as the
endpoint and the ship script read them. Public `$directory` and `$failure` (the cause of this
worker's last failed write — `no such directory`, `Permission denied`, `No space left on device`,
… — or `null`); constants `INTERVAL` (5 s between writes), `AGE` (30 s, after which a
dead worker's file keeps only its counters), `KEEP` (300 s a fold is remembered), `BYTES` (largest
file read).

```php
Census::encode (Snapshot $Snapshot): string
```
Encodes a snapshot as one JSON line — the JSON exporter's `{timestamp, metrics}` document, as a
worker file holds it and as the endpoint answers `Accept: application/json`. JSON holds no `NaN`
or infinity: only when the snapshot holds one is each non-finite value or histogram sum written as
the token the text exposition prints (`"NaN"`, `"+Inf"`, `"-Inf"`), in a document marked
`"finite": false`, which the census reads back as the number. A finite snapshot is encoded exactly
as the JSON exporter encodes it. Returns `''` when the snapshot cannot be JSON even so (invalid
UTF-8, or a non-finite number outside a value or a histogram sum).

```php
Census->write (Snapshot $Snapshot): bool
```
Writes this worker's snapshot to `worker-<pid>.json` (`0600`, atomic). It never creates the
directory: a write into a missing one returns `false`. A non-finite sample is written as its token
(`Census::encode()`): it is no failure. A write that fails sets `$failure` to its cause and logs
one warning per failure streak, and one more only when the cause changes. The cause is PHP's
reason without the byte count a refused write names, so a full disk logs once, not once per write.
The next write that lands, or one refused for its size, ends the streak and clears `$failure`. A
snapshot larger than `BYTES` is refused without a warning and leaves `$failure` `null`.

```php
Census->Published: null|Snapshot
```
The last snapshot this worker wrote: `Census->write()` sets it only when the file lands, so it is
`null` until the first write does. A write that fails, or one refused for its size (`BYTES`),
leaves it as it was. When a scrape's own snapshot is refused for its size, the endpoint merges this
one in its place (an empty snapshot while it is still `null`). Read-only: only `write()` sets it.

```php
Census->merge (Snapshot $Live): Snapshot
```
Merges a worker's live snapshot with every other worker's file and the retired totals. Outside a
worker (the ship script), pass an empty `new Snapshot`.

```php
Census->fold (array $PIDs): int
```
Master only: folds the counters and histograms of every worker not in `$PIDs` into `retired.json`
and removes its file; returns how many were folded.

```php
Census->clear (): void
```
Empties the directory: worker files, retired totals and leftover temporary files.

```php
Census->remove (): bool
```
Empties and removes the directory; `true` when it is gone.

```php
new Counter (string $name, string $help = '', array $labels = [], null|Closure $observe = null)
```
Monotonic total. `increment(int|float $by = 1): void` (negative throws); `read(): array`. With
`observe:` set, `read()` pulls the live total from the callback.

```php
new Gauge (string $name, string $help = '', array $labels = [], null|Closure $observe = null)
```
A value that moves both ways. `set(float): void`, `increment($by = 1)`, `decrement($by = 1)`,
`read(): array`. With `observe:`, `read()` pulls the live value.

```php
new Histogram (string $name, string $help = '', array $labels = [], array $buckets = Histogram::BUCKETS)
```
Buckets observations. `observe(float): void`; `read()` returns cumulative `le => count` buckets
(plus a `+Inf` total), `sum` and `count`. `Histogram::BUCKETS` is the Prometheus default ladder.

```php
Observability\Collector
```
Abstract source: `collect(): array`. Concretes `Collectors\Process` and `Collectors\Runtime`, whose
series carry the `pid` of the process collecting them. The `Collectors` collection exposes
`push(Collector): self` and `collect(): array`; two sources that report one metric name with the
same type merge into one metric holding both series (a same-named metric of another type is
dropped, and a series whose labels the metric already holds keeps its first reading). `gather()`
merges instruments and collectors the same way, the instrument winning on a type conflict or on
the same labels. The static `Collectors::fold(array $metrics, array $incoming): array` is that
merge, for metrics read in one process.

```php
new Observability\Probes\Transport (Metrics $Metrics, Closure $Accepted, Closure $Closed, Closure $Active, Closure $Refused, array $reasons, Closure $Received, Closure $Sent, array $labels = [], null|Closure $Arrivals = null, null|Closure $Departures = null)
```
Registers a server's transport series on `$Metrics` as observable instruments: each closure returns
the server's current total and is read only when a snapshot is gathered. `$Refused(string $reason)`
answers for every name in `$reasons`, one `server_connections_refused_total` series each.
`$Arrivals`/`$Departures` add the datagram series. The servers build it themselves when
`collectors:` is on.

```php
new Observability\Probes\Lag (Metrics $Metrics, Repeating $Loop, float $interval = Lag::INTERVAL, array $buckets = Lag::BUCKETS, array $labels = [])
```
Registers the `event_loop_lag_seconds` histogram and arms one recurring timer on `$Loop` every
`$interval` seconds (default `0.1`; at least `0.001`, else `InvalidArgumentException`). Each run
observes `now − due`, where `due` is the instant the loop hands it (see `Repeating::repeat()`). `Lag::BUCKETS` runs from 1 ms to 10 s. Public
`$timer` is the timer id, for `$Loop->cancel()`.

```php
Observability\Data\Snapshot
```
DTO: public `$timestamp` and `$metrics` (series grouped by name). `merge(Snapshot): self` folds
another snapshot in (additive on matching name+labels); static `import(array): self` rebuilds one
from a decoded document.

```php
Observability\Exporters\JSON
```
Implements `Observability\Exporter` (`export(Snapshot): string`). Emits a newline-terminated
`{timestamp, metrics}` JSON document, preserving float values.

```php
new Observability\Exporters\Prometheus (string $namespace = '')
```
Implements `Exporter`. Renders Prometheus text exposition (v0.0.4): `# HELP`/`# TYPE` + one sample
per series; histograms expand to cumulative `_bucket{le=…}` plus `_sum`/`_count`. `$namespace`
prefixes every metric name.

```php
new Observability\Exporters\OTLP (string $service = 'bootgly', string $scope = 'bootgly.observability')
```
Implements `Exporter`. Renders an OTLP/HTTP metrics request as JSON (no protobuf): counters →
monotonic cumulative `sum`, gauges → `gauge`, histograms → `histogram` with de-cumulated
`bucketCounts` + `explicitBounds`; int64 fields (`timeUnixNano`, `count`, `bucketCounts`) are
strings. Shipped to a collector by `scripts/observability-ship.php`. A `NaN` or infinite double is
written as the string the proto3 JSON mapping names for it (`"NaN"`, `"Infinity"`, `"-Infinity"`);
`export()` returns `''` only for a snapshot that cannot be JSON even so (invalid UTF-8).

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Telemetry (Observability $Observability)
```
Registers HTTP request instruments on the registry; `boot(): void` registers it on the server's
request admission — plus passive `Request\Events::Received`/`Handled` listeners for pairs your own
code emits by hand — to record `http_requests_total`, `http_responses_total{class}`,
`http_request_duration_seconds` and `http_requests_in_flight`. Off until `boot()` (the server admits
no request while nothing observes admission).

- **Layering** — `ACI\Observability` depends only on ABI and itself; `Collectors` read PHP builtins
  and `/proc/self`, never `ACI\Process` or any `WPI` class. The server feeds it through observable
  instruments — no `ACI → WPI` back-dependency.

## Next references

- **[Logging](/guide/logging/overview/)** — the sibling `ACI` pipeline that shares the pipe/sink model.
- **[Events](/guide/events/overview/)** — the ABI event bus (`Worker::Boot`) used to wire per-worker setup.
- **[Performance](/guide/performance/overview/)** — the zero-allocation patterns these instruments follow.
