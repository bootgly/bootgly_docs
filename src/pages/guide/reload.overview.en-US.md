# Reload

`project reload` performs a **graceful hot-reload** of a running server: it drains the
in-flight requests, then re-executes the master process into a fresh PHP image so your whole
application — route closures **and** autoloaded classes — is reloaded from disk. The master
keeps the same PID, and no request in progress is dropped.

Use it to ship a code change to a running server without a full stop/start and without losing a
request.

## Reload a running server

Start a server, then reload it after editing your code:

```bash
# Start the project (daemon by default; -f foreground, -m monitor)
bootgly project Demo/HTTP_Server_CLI start

# ...edit your route handlers / project code...

# Graceful reload — new code is live, same master PID, no dropped requests
bootgly project Demo/HTTP_Server_CLI reload
```

The server answers `HTTP 200` before, during (for the requests already in progress) and after the
reload. A **new** connection is not refused meanwhile: it waits in the listen queue, and the fresh
workers answer it. How long it waits is how long the last old worker takes to leave — about half a
second when no request is in progress (see
[What happens to the open connections](#what-happens-to-the-open-connections)).

Inside an interactive session (`start -i`), type the command directly:

```text
reload
```

## What happens on reload

1. The master receives the reload signal (`SIGUSR2`).
2. **Preflight check (since v1.6.0).** Before draining any worker (TCP) or stopping workers (UDP)
   or stopping the Auto-TLS certifier, the master boots the new image on disk inside an isolated,
   read-only child process up to `Server::start()` (bounded to `TCP_Server_CLI::$preflightTimeout`
   or `UDP_Server_CLI::$preflightTimeout`, default `10` seconds). This validates PHP syntax,
   configuration, duplicate listeners, static `secure:` TLS certificate/key files, Auto-TLS
   `options` (read-only — using an active stored certificate when present, or a throwaway
   self-signed certificate outside the store when unseeded, retrying once at 3072 bits when the
   configured Auto-TLS key size is 3072 bits or larger), Auto-TLS `path` and external `challenges`
   writability without creating directories, and state/storage folder consistency and writability
   without binding ports, firing `Project.Shutdown`, or executing application
   `register_shutdown_function()` callbacks while the live server is serving. If any loaded PHP file
   is modified during the preflight window itself, preflight automatically re-runs once before
   draining workers. While preflight waits, the master keeps supervising and respawning dead workers.
   If preflight fails, the reload is aborted with a logged reason (prioritizing a dedicated error
   channel so verbose startup output cannot hide syntax errors) while the running server keeps
   serving uninterrupted.
3. Each worker stops accepting new connections, closes the ones nobody is using, **finishes its
   in-flight requests** (graceful drain), then exits. New connections wait in the listen queue
   until the last old worker leaves. After `drainTimeout` seconds (default `30`), workers exit and
   any request still in progress is cut off; a blocked worker that has not exited is force-stopped
   5 seconds later.
4. On TCP servers, if any file loaded during preflight changed on disk while workers were draining,
   the master runs a quick re-preflight before replacing the image; if the modified files fail, the
   reload aborts and the master respawns workers from the current in-memory image so the previous
   version keeps serving. Otherwise, the master replaces its own process image with a fresh one
   (`pcntl_exec`) using the command it was launched with, its PHP options (`-d`, `-c`, `-n`)
   included. Because the process image is replaced, PHP re-parses every file from disk — this is
   why classes reload, which an in-place reboot cannot do — and reads `php.ini` again.
5. The fresh master takes over the listening sockets of the old one, applies the configuration as it
   is now, and forks new workers running the new code.

The master PID never changes, so PID files, `project status` and any supervisor stay valid.

## What a reload takes, and what needs a restart

The fresh master runs your project's `configure()` again, so a reload applies a changed configuration
too. Since v1.5.9 that includes the listeners — before, a reload after any of them changed ended the
server:

| Change | On a reload |
|---|---|
| Code, `php.ini`, the number of workers, limits, TLS options | Taken |
| A listener added, removed, or in another position | Taken. One whose host and port did not change keeps its socket, and the clients waiting in its queue |
| The host or the port of a listener | Taken: the old address is closed, the new one is bound |
| The host or the port of the primary listener | Taken. The port names the instance: from then on it is `project reload <name> <new port>` |
| The primary port, on a server launched as root with a `user` | Served, but only a **restart** completes the move: see [when the primary address cannot be taken](#when-the-primary-address-cannot-be-taken) |
| A new address below port 1024, on a server launched as root with a `user` | **Restart.** Only root binds it, and the running master is not root anymore |
| Auto-TLS added, removed, its validation port, or the host of its listeners | Taken: the validation port follows them. On a server launched as root with a `user`, **adding** Auto-TLS takes a restart: the reload cannot create the certificate directory, and ends the server. So does a new host for a validation port below 1024: it stays on the former host, with a critical record |
| `user` or `group` | **Restart.** A server that dropped its privileges cannot take another identity: it goes on with the one it has, and logs a warning on every reload while the configuration asks for another |
| PHP options of the launch command (`-d`) and its environment variables | **Restart**: the reload keeps those of the launch |

An additional listener that cannot be bound — including a port already held by another Bootgly server,
probed exclusively without `SO_REUSEPORT` since v1.6.0 — is left out, and the others answer. The server says
so with a critical record: `Reloaded without the listener 0.0.0.0:8443: it could not be bound.` An Auto-TLS
that only this listener uses pauses with it.

The next reload tries the address again. After you change an address, read the log or ask the new
address before you point clients at it: `project reload` reports that the signal was sent, not what came
of it.

### When the primary address cannot be taken

The primary port names the instance: its state files and its lock. The server stays on its former primary
address when another process holds the new one, when only root can bind it, when another instance has its
port, or when the server was launched as root with a `user` and the port changed — it can no longer create
the files of another instance.

No address is served with the options of another one:

| Address | After the reload |
|---|---|
| The former primary one, which the new configuration names as an additional listener | Answers with the options configured for it now |
| The former primary one, which the new configuration does not name | Goes on as before: the same TLS options, certificate and protocol — with the new code |
| The new primary one, when it can be bound | Answers as configured, as an additional listener |
| The new primary one, when another process or another instance has it, or only root can bind it | Does not answer |
| The other listeners | Answer as configured |

The log says which case it is, and how each address answers:

```text
Reloaded on the former address 0.0.0.0:443, not on 0.0.0.0:80: it could not be bound. 0.0.0.0:443 answers
over TLS, as before the reload; 0.0.0.0:80 has no listener. The next reload tries it again; a server
launched as root takes a restart.
```

That record is critical. It is a warning (`Reloaded with … still the primary listener`) when every
address answers as configured and only the name of the instance did not change — two listeners that changed
places, for example. Until a restart, use the former port in the commands: `project reload <name> <port>`.

Three cases end the server instead, with a critical record (`Server ended by the reload`), because going on
could expose an address:

- the former primary address would answer in cleartext for an address that the new configuration secures
  with TLS — from `0.0.0.0:80` in cleartext to `127.0.0.1:80` over TLS, on a server that cannot bind it;
- it would answer over TLS for an address that the new configuration secures with other TLS options — one
  that now asks for client certificates, for example. The certificate files and the protocols do not count;
- the server ran a version before v1.5.9, which does not say what its primary address served, and the new
  configuration does not name that address.

In the first two cases, two addresses on the same port count as the same one when either of them is a host name.

A server launched as root with a `user` takes a restart to close its primary address: when you remove it
from the configuration and another port becomes the primary one, the former address stays open, with the
critical record above.

A former address that kept an Auto-TLS certificate goes on renewing it only when the new configuration has
Auto-TLS with the same domains and options. Otherwise the certificate stays as it is until it expires.

A reload also returns the console to the mode the server was launched in: one started with `-i` and
switched with `monitor` is interactive again.

## What happens to the open connections

An HTTP or a WebSocket server waits for the work in progress, never for a connection that carries
none. A raw TCP server cannot tell the two apart, so it waits for both:

| Open connection | On a reload |
|---|---|
| HTTP/1.1, idle between two requests | Closed at once; the client reconnects to the new workers |
| HTTP/1.1, opened and never used (a browser's preconnect, a proxy's pool) | Closed at once, over TLS too once its handshake is done |
| HTTP/1.1, with a request in progress — half received, being handled, deferred, an upload, a download | The request is finished, then the connection ends. A request that reaches its handler during the drain is answered with `Connection: close`, so a client that never stops asking (a busy reverse proxy) gets its answer and reconnects |
| HTTP/2 | A `GOAWAY` at once. The open streams finish; a stream opened later is refused (`REFUSED_STREAM`: the client retries it on a new connection); the connection closes with its last stream |
| Server-Sent Events and other open-ended streams | They go on until `drainTimeout` cuts them; a browser's `EventSource` reconnects by itself |
| WebSocket session | Closed at once with `1001 Going Away` |
| WebSocket server (`WS_Server_CLI`), opened but its handshake never started | Closed at once |
| WebSocket server, in the middle of its handshake | The handshake is finished, then the session is closed with `1001 Going Away` |
| Raw TCP server | Kept until the peer closes it, or until `drainTimeout`: the server cannot tell an idle stream from one about to speak |

"At once" leaves room for a request that is already on its way: a connection opened or used a moment
ago is given a quarter of a second to speak. A request that has begun to arrive is waited for, over TLS
too.

So a reload lasts as long as the longest work in progress, `drainTimeout` at most, and new clients
wait that long. An event stream has no end of its own: it holds **every** reload for the whole
`drainTimeout`. If your project keeps streams open, give the drain a shorter limit, in seconds, before
the server starts:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;

TCP_Server_CLI::$drainTimeout = 5;
```

### Preflight check timeout :version="v1.6.0";

If your application warms caches or runs heavier bootstrap work before calling `Server::start()`
and takes longer than the default 10-second preflight limit, raise `$preflightTimeout` (in
seconds) before starting the server:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;

TCP_Server_CLI::$preflightTimeout = 20;
```

On a UDP server (`UDP_Server_CLI`), configure the matching property before calling `start()`:

```php
use Bootgly\WPI\Interfaces\UDP_Server_CLI;

UDP_Server_CLI::$preflightTimeout = 20;
```

The running master enforces its own `$preflightTimeout` during a reload, so changing this value
requires a full stop and start once before subsequent reloads use the updated budget.

## Reload vs restart

```bash
bootgly project <name> reload    # graceful: drains in-flight, re-execs, no dropped requests
bootgly project <name> restart   # hard: stop then start (drops connections, brief full downtime)
```

Prefer `reload` for deploying code to a live server. Use `restart` only when you want a clean
cold start.

## Caveats

- **A window without answers (drain wait and cutoff).** In-flight requests are finished and new
  connections wait in the listen queue instead of being refused, but no port of the server answers
  a new client until the last old worker has exited and the fresh workers have started. This is not
  overlapping zero-downtime: one slow request, download, upload or stream makes every new client
  wait for it up to `drainTimeout` (default `30` seconds), and any request still running when
  `drainTimeout` expires is cut off (with a 5-second hard kill ceiling for blocked workers).
- **A client that opens a TLS port and says nothing** — a TCP connection that never starts its
  handshake — holds the reload until `TCP_Server_CLI::$handshakeTimeout` (10 seconds) closes it.
- **Preflight scope and double boot.** Since v1.6.0, both TCP (`HTTP_Server_CLI`, `WS_Server_CLI`,
  `TCP_Server_CLI`) and UDP (`UDP_Server_CLI`) reloads run preflight: a syntax error, a missing
  class, a throwing configuration, a duplicate listener, a premature `die()`/`exit()`, an
  unwritable state directory, an invalid static `secure:` TLS file, invalid Auto-TLS `options`
  (even before a certificate is stored), an unwritable Auto-TLS `path` or external `challenges`
  directory, or a release whose state directory differs from the running server's aborts the reload
  while the running server stays up. Application `register_shutdown_function()` callbacks do not run
  in the preflight process itself (neither on pass nor on refusal); open `tmpfile()` and spilled
  `php://temp` streams created during boot are closed before preflight terminates so they unlink
  cleanly, whereas an `SplTempFileObject` or a preflight killed for exceeding `$preflightTimeout`
  may leave its temporary file in `TMPDIR`. If boot code spawns a child with `pcntl_fork()`, that
  child exits normally and runs any shutdown callbacks it inherited, just as on a normal start.
  Loaded PHP files modified during preflight
  trigger at most one automatic re-preflight before draining workers (capped at 1 so cache-writing
  apps never loop), and files modified on disk during the TCP worker drain window trigger a
  post-drain re-preflight with worker respawn rollback on failure. Keep three tradeoffs in mind:
  (1) boot code that runs before `Server::start()` executes **twice** per reload (once in preflight
  and once in the live re-exec), so keep boot-time initialization side-effect-free or gate side
  effects outside `getenv('BOOTGLY_RELOAD_PREFLIGHT') !== false`; (2) preflight is bounded by
  `$preflightTimeout` (default `10` seconds) and cannot see code loaded lazily after
  `Server::start()` (for example on the first request); (3) file-drift checks only watch PHP files
  loaded via `include`/`require` (`get_included_files()`) — data files read directly from disk
  (such as JSON configs or `.env` files) are not watched during preflight or during the drain
  window.
- **Symlink-flip deploys.** `reload` preserves both the invoked launch directory (`PWD`, or under
  systemd `WorkingDirectory` where `PWD` is unset, the matching parent directory of an absolute
  `argv[0]`) and the invoked entry path (`argv[0]`) without resolving symlinks, and the `bootgly`
  CLI accepts symlinked invocations (including `cd current && php bootgly project <Name> start`,
  `php current/bootgly project <Name> start`, a link in another directory pointing to
  `current/bootgly`, and `systemd` units with `WorkingDirectory=/path/to/current` and relative
  `require` calls). Atomic symlink-flip deploys where `current` flips from `releases/1` to
  `releases/2` load the new release on `reload` while closing the old entry-script descriptor. When
  each release ships its own copy of Bootgly (and therefore its own default `storage/` directory),
  set `BOOTGLY_STORAGE_DIR` to a shared directory **outside** the release folders before starting
  the server: the running master hands its state lock to the reloaded process, so preflight aborts
  any reload whose new release points to a different state folder instead of terminating the live
  server.
- **PHP options.** Since v1.5.6, a reload keeps the PHP options the server was launched with: those of
  `php -d … bootgly project <name> start`, and those the global `bootgly` command adds for OPcache and
  the JIT. A value set there wins over `php.ini`, so a new one needs a `restart`, which takes the options
  of the command you run it with. The reload that brings v1.5.6 to a server launched by an earlier
  release still loses them: `restart` that server instead. Where PHP cannot read `/proc` — macOS,
  or an `open_basedir` that leaves `/proc` out —, Bootgly falls back once at start to
  `ps -ww -o args= -p <PID>` as long as no option value holds a space; when `ps` is unavailable or
  an option holds a space, set those options in `php.ini`.
- **Production OPcache.** Reload re-executes into a new process, which normally re-reads files
  from disk. If you run OPcache with `opcache.validate_timestamps=0` (common in production),
  the new process may still serve cached bytecode — reset OPcache on deploy, or keep timestamp
  validation on, so reload actually picks up the new code.
- **Automatic reload on file change** (watch the project on disk and reload when it changes) is
  not wired yet; `reload` is the explicit, canonical trigger.

## Reference

```bash
bootgly project <name> reload
```

Sends `SIGUSR2` to the project's master process, which runs the graceful re-exec described
above. Requires the project to be running; prints an error if it is not.

```text
reload
```

The interactive-mode command (available under `start -i`). Signals the master of the current
server to reload — identical behavior to `project <name> reload`.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$preflightTimeout = 10;
```

Seconds the master waits for the reload preflight child process to boot the new image up to
`Server::start()` (clamped to `1`–`86400` seconds). If the timeout is exceeded, the reload is
aborted with a logged message naming this property and the running server continues serving.
The running master's value applies during a reload, so raising it requires a stop/start once
before later reloads use the new budget. Applies to `TCP_Server_CLI`, `HTTP_Server_CLI` and
`WS_Server_CLI`. Since v1.6.0.

```php
\Bootgly\WPI\Interfaces\UDP_Server_CLI::$preflightTimeout = 10;
```

Seconds the `UDP_Server_CLI` master waits for the reload preflight child process to boot the new
image up to `Server::start()` (clamped to `1`–`86400` seconds). If preflight fails or times out,
the reload is aborted and the running UDP workers continue serving uninterrupted. The running
master's value applies during a reload, so raising it requires a stop/start once before later
reloads use the new budget. Since v1.6.0.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$stopTimeout = 5;
```

Seconds each worker is given to finish its in-flight requests on `SIGTERM` (whether sent to the
master alone, as `docker stop` does, or to the whole process group, as `systemctl stop` with
`KillMode=control-group` does). Listeners close at once so new connections are refused immediately;
idle connections are shed using the same drain as `reload`, and remaining workers are force-stopped
once the budget expires (leaving headroom below `docker stop`'s 10-second `SIGKILL` limit). A
second `SIGTERM` or a `SIGINT` cuts the drain short immediately; setting `0` restores an immediate
stop. Applies to the HTTP, WebSocket and raw TCP servers.

```php
\Bootgly\WPI\Interfaces\TCP_Server_CLI::$drainTimeout = 30;
```

Seconds each worker is given to finish its in-flight requests during a reload. When they are over
the worker leaves and what is still open is cut; the master force-stops a worker that has not left
5 seconds later. Set higher for long-running requests; lower for a faster, more aggressive
reload. Applies to the HTTP, WebSocket and raw TCP servers. (UDP is connectionless and has no
drain phase.)

The same drain retires a single worker when [worker recycling](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#worker-recycling)
(`maxRequests`, `maxMemory`) replaces it, so `drainTimeout` bounds a recycle too — though its
replacement is already serving by then: the master forks it as the recycle begins, and, on the HTTP
and WebSocket servers, the old worker hands back its idle connections at once (raw TCP keeps each
connection until its peer closes it). Since its replacement serves everyone else, a recycle differs from
a reload in two ways: it leaves a connection opened and never used to the old worker, and it does not
give a connection used a moment ago the quarter of a second above. Nothing cuts that drain short: a slot drains one worker at a
time, so a replacement that reaches its own limit meanwhile serves on until the old worker is gone. As
for a reload, the master kills a recycling worker still draining `drainTimeout` + 5 s after its
recycle began. A recycle only replaces that worker, forked from the running master: it never reloads
code.
