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
2. Each worker stops accepting new connections, closes the ones nobody is using, **finishes its
   in-flight requests** (graceful drain), then exits. After `drainTimeout` seconds (default `30`)
   it leaves with whatever is still open, and one that is stuck is force-stopped.
3. The master replaces its own process image with a fresh one (`pcntl_exec`) using the command it
   was launched with, its PHP options (`-d`, `-c`, `-n`) included. Because the process image is
   replaced, PHP re-parses every file from disk — this is why classes reload, which an in-place
   reboot cannot do — and reads `php.ini` again.
4. The fresh master re-binds (via `SO_REUSEPORT`) and forks new workers running the new code.

The master PID never changes, so PID files, `project status` and any supervisor stay valid.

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

## Reload vs restart

```bash
bootgly project <name> reload    # graceful: drains in-flight, re-execs, no dropped requests
bootgly project <name> restart   # hard: stop then start (drops connections, brief full downtime)
```

Prefer `reload` for deploying code to a live server. Use `restart` only when you want a clean
cold start.

## Caveats

- **A window without answers.** In-flight requests are finished and new connections wait instead of
  being refused, but no port of the server answers a new client until the last old worker is gone.
  This is not zero-downtime: a long download, upload or stream makes every new client wait for it, up
  to `drainTimeout`.
- **A client that opens a TLS port and says nothing** — a TCP connection that never starts its
  handshake — holds the reload until `TCP_Server_CLI::$handshakeTimeout` (10 seconds) closes it.
- **PHP options.** Since v1.5.6, a reload keeps the PHP options the server was launched with: those of
  `php -d … bootgly project <name> start`, and those the global `bootgly` command adds for OPcache and
  the JIT. A value set there wins over `php.ini`, so a new one needs a `restart`, which takes the options
  of the command you run it with. The reload that brings v1.5.6 to a server launched by an earlier
  release still loses them: `restart` that server instead. Where PHP cannot read `/proc` — macOS, or an
  `open_basedir` that leaves it out —, no reload keeps them; set them in `php.ini` there.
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
