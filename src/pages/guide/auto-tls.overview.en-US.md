# Auto-TLS

Bootgly's HTTP Server can manage its own HTTPS certificate. Pass a typed `AutoTLS` config in the `AutoTLS:` parameter of the server Configs and the server obtains a certificate from **Let's Encrypt** (ACME v2, RFC 8555) by itself — no certbot, no cron, no third-party package:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\AutoTLS;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;

$Server = new HTTP_Server_CLI;
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 443,
      workers: 8,
      AutoTLS: new AutoTLS(
         domains: ['example.com', 'www.example.com'],
         email: 'admin@example.com'
      ),
      user: 'www-data',
      group: 'www-data'
   )
);
```

That is the whole setup. The same Configs still accepts the raw SSL context array (`local_cert` / `local_pk`) in its `secure:` parameter exactly as before — `AutoTLS:` is the managed alternative, and the two are mutually exclusive: passing both throws `InvalidArgumentException` at construction. Every WPI project scaffold (and the shipped Web projects) carries an Auto-TLS block commented in its `configure()` — set your domain and uncomment. The scaffolded block ships with `staging: true`: validate the flow against the staging CA first, then flip it to `false` for the real certificate.

> [!NOTE]
> On the Web platform, `App->configure()` takes the very same instance through its own typed Configs — `new Web\App\Configs(AutoTLS: new AutoTLS(...))` — and builds the server Configs for you.

## What happens on first boot

1. **The server binds immediately** on a temporary self-signed certificate — no waiting on the CA, no downtime window.
2. A background **certifier** process registers an ACME account, places the order and answers the `HTTP-01` challenge natively.
3. The issued certificate is installed and **hot-swapped** into every live worker — new TLS handshakes present the real certificate, without a restart.
4. A supervision tick in the master **renews automatically** when 1/3 of the certificate's lifetime remains by default (30 days on a 90-day certificate, 21.3 days on 64 days, 15 days on 45 days, 2 days on 6 days, 8 hours on 1 day — checked at the earlier of 12h and the due time, lock-guarded), hot-swapping again on success.

If the CA is unreachable, the server keeps serving on its current certificate and retries with backoff (60s → 5m → 15m → 1h → 6h). The schedule (`attempts`, `retry`, `error`) is persisted in `order.json` inside the certificate store: both the failure log and any server restarted while waiting log the next retry time (UTC) and the last error. To force an immediate retry after fixing an outage, delete `order.json`. Issuance failures never take the server down.

**Startup is a barrier.** The server does not advertise itself as started until *every* worker has bound its socket, activated the certificate and acknowledged it. A worker that cannot activate its credential refuses traffic and exits, and the launcher reports the failure with a non-zero exit — you never get a half-started server silently listening with the wrong identity.

## Port 80

`HTTP-01` validation always arrives over plain HTTP on port 80, so the server needs it answered. Auto-TLS covers the three deployments:

- **Only the 443 server (default)** — the master binds port 80 before dropping privileges and keeps a tiny **helper** process on it: ACME tokens are answered and every other request is redirected to HTTPS (`308`), like Caddy does.
- **A Bootgly server already on port 80** — opt it in explicitly by pointing it at the shared token directory (the route is never reserved implicitly, so existing user routes or another ACME client keep working):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\ACME_Client\Challenges;

Challenges::configure('/path/to/projects/<Name>/storage/security/tls/challenges/');
```

  With it set, that instance answers `/.well-known/acme-challenge/` before any middleware or route — nothing you configure can break a validation.
- **Another server (nginx, etc.) on port 80** — proxy `/.well-known/acme-challenge/` to this host; Auto-TLS logs a notice and keeps working through the proxy.

### Behind a mapped port or TCP proxy (`publicPort`) :version="v1.6.0";

By default, the port-80 helper redirects plain HTTP requests (`308`) to the port the Auto-TLS listener binds. When Bootgly listens on an internal port behind Docker port mapping (`-p 443:8443`), NAT, or a TCP pass-through balancer, pass `publicPort:` so browsers are redirected to the external port instead (`443` is omitted from the URL):

```php
$Server->configure(
   new ServerConfigs(
      host: '0.0.0.0',
      port: 8443,
      workers: 8,
      AutoTLS: new AutoTLS(
         domains: ['example.com'],
         email: 'admin@example.com',
         publicPort: 443
      )
   )
);
```

Requests to `http://example.com/path` then receive `308` with `Location: https://example.com/path` (or `https://example.com:9443/path` when `publicPort: 9443`).

### Privileged ports without root

Prefer granting PHP the bind capability and running the whole server as a regular user — no root, no demotion, no ownership split:

```bash :toolbar="true";
sudo setcap 'cap_net_bind_service=+ep' "$(readlink -f "$(which php)")"
```

> [!NOTE]
> The capability makes every PHP process non-dumpable, so `lsof -i`, `ss -p` and
> `fuser` stop resolving PHP sockets to their owning process. `bootgly project
> <name> stop` is unaffected — it reads the kernel lock table (`/proc/locks`).

Starting as root also works: pass `user:`/`group:` (required with Auto-TLS) and the privileged boot hands the whole credential store — including its parent directories — to that runtime identity before demoting. A startup that cannot reach the store fails naming the exact path and owner, on the terminal that launched it.

## Renewal and the reload fallback

Renewal is automatic — nothing to schedule. The swap applies to **new** handshakes; established connections keep the old certificate until they reconnect.

A swap only counts as applied once **every live worker acknowledges the exact certificate it activated**. Each worker copies the validated bytes into a private artifact, probes it and reports back; the master keeps the generation pending until all of them converge. If they do not, the master retries and then falls back on its own to a bounded graceful reload. You can also force a full re-read from disk at any time:

```bash :toolbar="true";
bootgly project reload   # SIGUSR2 — graceful re-exec, re-reads the secure config
```

**Read-only reload preflight (since v1.6.0).** On `reload`, preflight validates Auto-TLS `options` (such as `ciphers`, `cafile` and `capath`) without mutating the live certificate store — using the active stored certificate when one exists, or probing with a throwaway self-signed RSA keypair in a temporary directory outside the store when Auto-TLS is being enabled for the first time or a new domain identity has no stored certificate yet. The throwaway probe starts at 2048 bits for speed and retries once at 3072 bits if the probe fails and the configured `bits:` is 3072 or higher (so configurations such as `bits: 4096` with OpenSSL `HIGH:@SECLEVEL=3` pass preflight cleanly without paying 4096-bit keygen latency). When `path` does not exist yet or no valid certificate is stored, preflight verifies that no existing component is a symlink and that the nearest existing ancestor is a writable directory (under the configured runtime `user`/`group`) without creating any directory. Likewise, whenever `challenges` points outside `path` and does not already exist as a real directory, preflight validates its safety and ancestor writability even when a valid unexpired certificate is already stored.

**Isolated `/proc` (`hidepid`) and shared `/tmp` across containers (since v1.6.0).** Each process seals its private TLS key copy in `TMPDIR` (or `/dev/shm`) under a non-blocking shared file lock (`flock(LOCK_SH)`) retained for the process's lifetime. When sweeping abandoned `bootgly-tls-*` directories, Bootgly verifies liveness through `/proc/<pid>/stat` ticks, falls back to signal probing (`kill(pid, 0)`) whenever `/proc/<pid>/stat` is hidden by `hidepid=1`/`hidepid=2`, systemd `ProtectProc=invisible`, or `setcap`, and probes each regular file with a non-blocking exclusive lock (`flock(LOCK_EX | LOCK_NB)`) before unlinking — so sibling workers under `hidepid` and separate containers sharing `/tmp` or `/dev/shm` never delete each other's live key copies.

**Full-disk and unwritable-store resilience (since v1.6.0).** If the certificate store, swap directory, or temporary directory becomes unwritable (full disk, read-only mount, exhausted inodes, or full `TMPDIR`) while the server already holds a valid certificate, Auto-TLS degrades instead of crashing or downgrading a CA-issued certificate back to the self-signed bootstrap: startup and reloads verify worker activation via an internal beacon, log the failing path once, suppress `SIGUSR2` fallback loops, and keep an in-memory certifier backoff ladder (`60 s → 5 m → 15 m → 1 h → 6 h`) whenever `order.json` cannot be persisted — logging the next retry time (`issuance waiting until <UTC>`) once per failed attempt while noting whether the certifier was killed by a signal (`the certifier was killed by signal <N>`) or the backoff could not be persisted to disk. When `TMPDIR` is full or unwritable, bootstrap generation, sealed credential copies, and reload handoff fall back to `/dev/shm` automatically (and report every tried directory if all fail). If `/tmp` cleanup removes the master's sealed copy while the server is running, `reload()` recovers the credential from its open file handles instead of aborting, and cleans up the previous master's private copies after the reload settles.

**Resuming interrupted issuances (since v1.6.0).** Before calling ACME `finalize`, the certifier persists the pending order URL (`pending.json`, including `finalize` and `created`) and its private key (`pending.key.pem`, mode `0600`) inside the identity-named certificate store. If a `reload`, stop/restart, or polling timeout interrupts issuance during or after `finalize`, the next attempt resumes the existing order — re-sending `finalize` once with the persisted private key if the CA still reports `ready` — and installs the issued certificate instead of placing a duplicate order against the CA's rate limits. Pending orders that remain stuck in `processing` without a CA `expires` field are bounded by a 24-hour ceiling from `created` (`ACME_Client::PENDING_CEILING`) before being discarded in favor of a fresh order.

## Staging and local testing

Let's Encrypt rate-limits production issuance. Use the staging environment while wiring things up:

```php
AutoTLS: new AutoTLS(
   domains: ['example.com'],
   email: 'admin@example.com',
   staging: true
)
```

Staging certificates are stored apart (`certificates/example.com-staging-{identity}/`) and never satisfy production checks.

For fully local end-to-end testing, point Auto-TLS at [Pebble](https://github.com/letsencrypt/pebble) (Let's Encrypt's own test CA):

```bash
docker run --rm --net=host -e PEBBLE_VA_NOSLEEP=1 \
   ghcr.io/letsencrypt/pebble -config test/config/pebble-config.json
```

```php
AutoTLS: new AutoTLS(
   domains: ['localhost'],
   email: 'dev@example.com',
   directory: 'https://localhost:14000/dir',   // Pebble
   port: 5002,        // Pebble validates HTTP-01 on 5002 (unprivileged)
   verify: false,     // Pebble uses its own test root
   allowPrivate: true // private/test-CA egress is opt-in
)
```

The repository ships this exact scenario as an opt-in suite: `BOOTGLY_ACME_E2E=1 bootgly test`.

## Storage

By default, mounted projects isolate ACME state under `projects/<Name>/storage/security/tls/`
(`Context::locate('security/tls/')` — or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment; `storage/security/tls/`
when unmounted, overridable via `path:`), plain PEM guarded by file permissions — inspectable with
`openssl x509` and portable to other tooling:

```text
projects/<Name>/storage/security/tls/   (or storage/security/tls/ when unmounted)
├── account/{ca-host}-{service}/    ← account key (0600) + registered URL —
│                                      one per ACME SERVICE (full directory URL)
├── certificates/{domain}-{id128}/  ← one store per configuration identity
│   ├── bootstrap.pem               ← temporary self-signed (with the SAN set)
│   ├── current.json                ← atomic manifest (the commit point)
│   ├── order.json                  ← backoff schedule (attempts, retry, error)
│   ├── pending.json                ← in-flight ACME order metadata (resumed after reload)
│   ├── pending.key.pem             ← pending order private key (0600)
│   └── {issued-ts}/                ← versioned: fullchain.pem, certificate.pem,
│                                      chain.pem, key.pem (0600)
├── challenges/                     ← HTTP-01 tokens (shared across processes)
└── renew.lock                      ← cross-process renewal lock
```

The `{id128}` suffix (128 bits of the identity digest) and the manifest carry a **configuration identity** (the sorted, deduplicated SAN set plus the ACME directory URL): adding a domain or switching CAs never silently reuses a certificate issued for another configuration — and the readable domain label is truncated, so even a maximal 253-byte hostname never overflows filesystem name limits. Installs are validated before the manifest commit — certificate/key match, every chain block parsed, validity window and SAN coverage; the credential snapshot is all-or-nothing (a certificate whose key went missing is never served).

**POSIX ACLs and shared ancestors.** Default POSIX ACLs on a parent directory can override `umask(0077)` during exclusive file creation, so both `ACME_Client\Account` (account key and registered URL files) and `ACME_Client\Challenges` (HTTP-01 token files) verify the freshly created regular inode (`fstat()`/`lstat()`, `nlink === 1`, matching device/inode, not a symlink), clamp it to `0600` via `chmod()`, and re-verify before writing any credential or token bytes — failing loudly if sealing fails (`Account` throws `RuntimeException`; `Challenges::save()` returns `false`). Non-sticky group-writable ancestor directories are refused at validation time; set the sticky bit on shared group-writable ancestors with `chmod +t <dir>` (`1775`), or remove group write with `chmod g-w <dir>`.

Wildcards are not supported — they require the `DNS-01` challenge (deferred; `HTTP-01` only for now). Use explicit SANs: `domains: ['example.com', 'www.example.com', 'api.example.com']`.

## Reference

### AutoTLS

```php
public function __construct (
   array $domains,
   string $email,
   bool $staging = false,
   null|string $directory = null,
   null|string $path = null,
   null|string $challenges = null,
   null|int $threshold = null,
   int $bits = 2048,
   bool $agreement = true,
   int $port = 80,
   bool $verify = true,
   array $options = [],
   array $authorities = [],
   bool $allowPrivate = false,
   null|int $publicPort = null
)
```

Validates the whole configuration at construction (`InvalidArgumentException` on any invalid value — misconfiguration never reaches the CA). `domains` is the SAN set; `domains[0]` is the Common Name and names the certificate directory. `directory` overrides `staging`. `path` overrides the TLS storage base directory (defaults to `Context::locate('security/tls/')` — `projects/<Name>/storage/security/tls/` when a project is mounted — or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment — or `storage/security/tls/` when unmounted). `threshold` (`null|int`, default `null`) controls the renewal window. When omitted (`null`), Auto-TLS renews proportionally when remaining validity is at most `1/3` of the certificate's lifetime (`30` days on a 90-day cert, `21.3` days on 64 days, `15` days on 45 days, `2` days on 6 days, `8` hours on 1 day; the `$threshold` property stays `int` and reports `AutoTLS::DEFAULT_THRESHOLD` = `30` for compatibility). Passing an explicit integer (`1`–`89` days) overrides the window whenever it is strictly shorter than the certificate's lifetime; if `threshold * 86400 >= $lifetime`, Auto-TLS clamps the window back to `1/3` of the lifetime (at least `60` seconds when lifetime exceeds 60 s) and logs a warning so short-lived certificates never loop. `bits` sizes the RSA account and certificate keys (≥ 2048). `agreement` is the RFC 8555 Terms-of-Service agreement — configuring Auto-TLS implies it (the Caddy model), so it defaults to `true` and passing `false` throws. `port` is the HTTP-01 validation port the CA connects to. `verify` controls TLS peer verification toward the ACME directory. `challenges` overrides the HTTP-01 token spool directory — instances sharing one validation port must point at the same spool. `options` are extra SSL context options merged into the server socket context (explicit options win over managed values) — except the credential-selecting keys `local_cert`, `local_pk`, `passphrase` and `SNI_server_certs`, which are managed by Auto-TLS and rejected at construction: no accepted option can serve a certificate outside the validated, acknowledged generation. `authorities` lists extra `https://` origins (no path, query, credentials or fragment) trusted for CA-delegated ACME endpoints — the directory's own origin is always trusted. `allowPrivate` is the explicit opt-in for reaching a private or test CA (each origin still pins its first resolved IP). `publicPort` (`1`–`65535`, default `null`) overrides the HTTPS port advertised by the port-80 `308` redirect helper when the server sits behind port mapping, NAT, or a TCP pass-through proxy (`null` uses the listener's bound port; `443` is omitted from the URL).

```php
public function check (): bool
```

Whether an installed (non-bootstrap) certificate exists and has not expired.

```php
public function forge (): void
```

Ensures a servable certificate exists: reuses the current one while unexpired, else generates the temporary self-signed bootstrap. The server calls it during `configure()`.

```php
public function schedule (null|CertificateSnapshot $Snapshot = null): null|array
```

Computes the renewal schedule for the given (or current) installed non-bootstrap certificate: `['due' => int, 'window' => int, 'lifetime' => int, 'clamped' => bool]`, where `'due'` is the Unix timestamp at which renewal becomes due and `'window'` and `'lifetime'` are durations in seconds — or `null` when no valid non-bootstrap certificate is installed. Used by both `AutoTLS::renew()` and the master supervisor loop.

```php
public function renew (): bool
```

Threshold-, lock- and backoff-guarded issuance: registers the account when needed, orders, installs. Returns `true` when a new certificate was installed (the hot-swap signal), `false` when nothing was due, issuance is waiting inside its recorded backoff window, or another process holds the renewal lock. Failures record the backoff and are rethrown as `Exceptioning` (the ACME exception marker).

```php
public array $context
```

The SSL stream-context options for the server socket — the installed certificate when committed, else the bootstrap. Never cached: the underlying manifest changes under a live server.

```php
public array $backoff
```

Read-only snapshot of the persisted issuance backoff schedule from `order.json`: `['attempts' => int, 'retry' => int, 'error' => string]` (zeros and empty string when no backoff is active).

### HTTP Server

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Takes one Configs per concern, in any order — Auto-TLS belongs to the server Configs. See [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#reference) for the whole configuration model.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs(
   host: '0.0.0.0',
   port: 443,
   workers: 8,
   AutoTLS: new AutoTLS(domains: ['example.com'], email: 'admin@example.com'),
   user: 'www-data',
   group: 'www-data'
)
```

`AutoTLS` hands the certificate lifecycle to the server (bootstrap, background issuance, hot swap, renewal); `secure` keeps the raw SSL context array. They are mutually exclusive — one certificate source, never two — and passing both throws `InvalidArgumentException`. In both forms the server socket never requests a **client** certificate: `verify_peer` and `verify_peer_name` default to `false` server-side (PHP's inherited `true` would make browsers prompt for mTLS). Enable mTLS deliberately via the AutoTLS `options: ['verify_peer' => true, 'cafile' => ...]` (or `capath` / `peer_fingerprint` with `verify_peer => true`) — explicit options always win and are probed with the real server SSL context across TLS 1.2 and TLS 1.3 during activation. Named arguments only: the Configs constructor's first slot is the `Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`.

```php
public function swap (array $secure): bool
```

Low-level hot swap (inherited from `TCP_Server_CLI`): replaces the SSL context options of the live listening socket. Subsequent handshakes present the new credentials; established connections keep the old ones. Auto-TLS drives it automatically — direct use is only needed for custom certificate tooling.
