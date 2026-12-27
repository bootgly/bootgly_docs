# Queues

The HTTP Server CLI runs on a non-blocking `stream_select` event loop, so a request handler must
never do slow, blocking work inline — it would stall every other connection on that worker. The
queue is how you offload that work: a handler **enqueues a job and returns immediately**, while a
separate `bootgly queue run` worker process does the heavy lifting later.

```
request ──► route handler ──► Queues::dispatch(Handler, payload) ──► response (now)
                                            │
                                      queue store (File / Redis)
                                            │
                          bootgly queue run ─┴─► Handler->handle($Job)   (another process)
```

> [!IMPORTANT]
> From inside the HTTP server, **only enqueue** — a fast local write (File) or a single Redis
> round-trip. Never run the blocking consume loop (`reserve()` / `queue run`) on the event loop.
> That loop belongs to the dedicated worker process.

## Configure the messenger in the project boot

The `Bootgly\WPI\Queues` facade wraps the `ACI/Queues` contract. Boot it once in your project's
`boot` closure, before `start()`, so every worker shares it:

```php
use Bootgly\WPI\Queues;

// inside Project boot:
Queues::boot(['driver' => 'file']);   // or 'redis' (+ host/port) for cross-host workers
```

## Enqueue from a route handler

`Queues::dispatch()` builds the job and enqueues it, returning the `Job` (with its id) without
blocking:

```php
use Bootgly\WPI\Queues;

yield $Router->route('/email/:to', function (Request $Request, Response $Response) {
   $Job = Queues::dispatch(SendEmail::class, [
      'to' => $this->Params->to,
   ], 'emails');

   return $Response->JSON->send(['queued' => true, 'job' => $Job->id]);
}, GET);
```

The handler (`SendEmail`) implements `Bootgly\ACI\Queues\Handler` and runs later in the worker —
not in this request. The payload must be serializable (scalars/arrays), never a Closure.

`Bootgly\WPI\Queues::dispatch()` and `Bootgly\WPI\Services\Mail::dispatch()` fail loudly by throwing
`RuntimeException` if the backing queue driver returns `false` when enqueueing the job (`push(): bool`
stays unchanged and still returns a boolean). On the default `file` driver, `File::prepare()` also
throws `RuntimeException` when the queue directory cannot be created (for example, under an
unwritable parent directory or a file obstacle), and `Context::prepare()` refusals include the
diagnostic reason. Catch `RuntimeException` in handlers that should map enqueue failures to HTTP
`503`.

## Inspect a queue from a route

```php
yield $Router->route('/queue', function (Request $Request, Response $Response) {
   $ready = Queues::$Messenger->Queues->fetch('emails')->count();

   return $Response->JSON->send(['queue' => 'emails', 'ready' => $ready]);
}, GET);
```

## Run the worker

The worker is a **separate process** from the server. Address your project by name so the CLI
**mounts** the project environment (`BOOTGLY_PROJECT`, `Bootgly\ABI\Context`, configs, Composer
autoloader, and per-project queue isolation under `projects/<Name>/storage/queues/` (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when
`BOOTGLY_STORAGE_DIR` is set in the environment) or `<scope>:queue:<name>` on Redis) without starting the HTTP server:

```bash
bootgly project App queue run emails                    # drains the 'emails' queue until SIGTERM/SIGINT
bootgly project App queue run emails --workers=4        # 4 supervised workers
bootgly project App queue list                          # list this project's queues
```

Put a `queues.php` in the project root that returns the queue config (and `require_once`s any
non-Composer handler files) — `project <Name> queue run` reads `<project>/queues.php` exclusively,
and [`bootgly project <Name> startup`](/manual/Bootgly/essential/projects/overview/#project-startup)
automatically generates a dedicated `bootgly-<Project>.queue.service` systemd unit whenever
`<project>/queues.php` exists:

```php
// queues.php
require_once __DIR__ . '/SendEmail.php';   // make non-Composer handlers loadable in the worker

return ['driver' => 'file'];               // must match what the server enqueues with
```

Run several workers (even across hosts on Redis) for more throughput — each job is claimed
atomically, so it is never processed twice. Note that strict FIFO ordering holds per queue only with
a **single worker** (`--workers=1`, no retries or requeues, including bursts within the same second);
multiple concurrent workers claim jobs atomically without guaranteeing completion order.

Standalone or kit-root queues outside a project still work with `bootgly queue run emails`.

## Working example

A complete, runnable project lives at `projects/Demo/Queue-HTTP_Server_CLI/`:
`GET /email/:to` enqueues a job and responds instantly; `bootgly queue run emails` processes it
and appends proof to `storage/queue-demo.log`. See its `README.md` for the full run.

## See also

- **[Queues](/guide/queues/overview/)** — the full queue API, drivers, retry/backoff, events and security.
- **[Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/)** — declaring the routes that enqueue.
- **[Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)** — sending the immediate reply.
