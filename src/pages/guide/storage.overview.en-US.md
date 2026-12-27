# Storage

Bootgly ships a native, dependency-free storage layer at `Bootgly\ABI\Resources\Storage`.
One facade, named **disks**, and pluggable **drivers** — **Local** (filesystem), **Memory**
(in-process) and **S3** (remote) out of the box — behind a single file API: `write`, `read`,
`check`, `list`, `copy`, `move`, `delete`, and more.

**`write` and `read` are stream-based.** `write` takes a *readable* stream as its source and
`read` pumps the stored file into a *writable* stream you provide. Bytes move in bounded
chunks, so even a multi-gigabyte file never lands whole in PHP memory.

> [!NOTE]
> Bootgly's runtime data folder is `storage/` (renamed from `workdata/`). Its absolute path
> is the `BOOTGLY_STORAGE_DIR` constant. To move it (e.g. to a mounted volume), set the
> `BOOTGLY_STORAGE_DIR` environment variable — validated at boot, see
> **[Move the storage directory](/guide/docker/overview/#move-the-storage-directory)** — or
> pre-define the constant in a launcher of your own. Inside a mounted project (`Bootgly\ABI\Context`),
> the default **local** disk is isolated under `projects/<Name>/storage/files`
> (`Context::locate('files')`) by default, or under `<BOOTGLY_STORAGE_DIR>/projects/<slug>/files`
> when `BOOTGLY_STORAGE_DIR` is explicitly set in the process environment (falling
> back to `BOOTGLY_STORAGE_DIR` directly when unmounted). HTTP uploads stream into `Context::upload()` —
> `projects/<Name>/storage/temp/files/downloaded/` (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/temp/files/downloaded/`
> when `BOOTGLY_STORAGE_DIR` comes from the environment) when mounted,
> or `BOOTGLY_UPLOADS_DIR` (`BOOTGLY_STORAGE_DIR . 'temp/files/downloaded/'`) when unmounted: each
> server sweeps only its own staging directory at start, so booting one project never removes
> another project's in-flight uploads (`BOOTGLY_UPLOADS_DIR` follows `BOOTGLY_STORAGE_DIR` and
> cannot be pre-defined — boot throws a `LogicException`). Add `/storage/` to each project's
> `.gitignore` so runtime files are never committed, and keep your own files on a disk, never in
> upload staging. On shared group-writable ancestors, set the sticky bit (`chmod +t <dir>`, mode
> `1775`) — validation refuses non-sticky group-writable ancestors. Permissive default POSIX ACLs
> (`setfacl -d`) override `umask(0077)` during file creation — which is why Bootgly explicitly clamps
> sensitive newly created files to `0600` — so any default ACL placed on shared directories must
> explicitly avoid granting read or write access to unrelated users or groups.

## Folders others may write to

A project keeps its sessions, uploads, logs, queues and schedule under `projects/<Name>/storage/`,
and refuses to when another account could replace that folder: when it, or any folder above it up
to `/`, is writable by its group (without the sticky bit) or by everyone. That is what an ordinary
`mkdir` or `git clone` makes where the umask is `0002`, the login default of Ubuntu 24.04.

Since v1.5.8 the installer, `projects create`, `projects import` and `project <Name> migrate`
never leave these folders writable by the group or by everyone, whatever the umask (`0755` under
`0002`). What an earlier release created stays as it was: a request that uses the session answers
`500`, and `project <Name> schedule run` does not start. Log files keep being written only where
`storage/logs/` already exists. The message names every folder to correct and the command for each:
on the terminal when a server starts in either Daemon or Foreground mode, and in the error itself otherwise.
When an ancestor outside your control cannot be tightened (e.g. a shared group-writable parent you do not own),
export `BOOTGLY_STORAGE_DIR` pointing at a safe directory owned by you or root (`0700`/`0755`) so mounted projects
store runtime state under `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` instead. To correct
a kit at once, from its folder:

```bash :toolbar="true";
chmod g-w . storage projects projects/<Name> projects/<Name>/storage
```

Leave out what does not exist yet. For a nested project (`Shop/API`), include the folder between
them (`projects/Shop`). A folder above the kit counts too, such as a `~/sites` made by hand:
running the installer again from the folder that holds the kit lists all of them. On a folder a
team shares, set the sticky bit instead (`chmod +t <dir>`), except on the project's own
`storage/`, which only its owner may write to. The sticky bit is not enough on a folder everyone may
write to (`1777`), other than `/tmp`, `/var/tmp` and `/dev/shm`: run `chmod o-w <dir>` there. Below
`storage/`, the folders of the migration locks and of metrics snapshots follow the umask: under
`0002`, the accounts of a group share them, as long as they can enter `storage/`. When a server or a
session creates `storage/` first, only its owner can: that account opens it to the group with
`chmod 750 projects/<Name>/storage`.

In your own code, create folders of your own through a **disk** (below), or with
`Context::share($path)`, which follows the umask below `storage/` and keeps `storage/` itself closed
to the group: a plain `mkdir($path, 0775, true)` that creates `storage/` on its way leaves it
writable by the group under that umask.

## Store and fetch files

`write(path, $source)` copies a **readable stream** into storage; `read(path, $sink)` copies
the stored file into a **writable stream**. The natural sources and sinks are the ones you
already have — an upload, an open file, the request or response body:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage();   // default 'local' disk (projects/<Name>/storage/files when mounted, else storage/)

// store the raw request body without buffering it in memory
$Storage->write('uploads/avatar.png', fopen('php://input', 'r'));

// stream a stored file straight to the response (or any writable stream)
$Storage->read('uploads/avatar.png', fopen('php://output', 'w'));

$Storage->check('uploads/avatar.png');   // true while the path exists
$Storage->delete('uploads/avatar.png');
```

`write()` returns `true` on success and is atomic on the local disk (temp file + rename), so
readers never observe a half-written file. `read()` returns `false` when the path is missing
or unreadable (and writes nothing to the sink).

### Small strings

When all you have is a string, wrap it in an in-memory stream; to capture a small file, read
into one and rewind:

```php
// write a string
$source = fopen('php://temp', 'r+');
fwrite($source, 'hello');
rewind($source);
$Storage->write('reports/daily.txt', $source);

// read back into a string
$sink = fopen('php://temp', 'r+');
$Storage->read('reports/daily.txt', $sink);
rewind($sink);
$body = stream_get_contents($sink);   // 'hello'
```

For brevity, the examples below seed strings with this tiny helper:

```php
function stream (string $contents) {
   $Stream = fopen('php://temp', 'r+');
   fwrite($Stream, $contents);
   rewind($Stream);
   return $Stream;
}
```

## List, copy, move

```php
$Storage->write('a.txt', stream('1'));
$Storage->write('logs/app.log', stream('...'));

$Storage->list();          // ['a.txt']                  — immediate files only
$Storage->list('', true);  // ['a.txt', 'logs/app.log']  — recursive, disk-relative

$Storage->copy('a.txt', 'backup/a.txt');
$Storage->move('a.txt', 'archive/a.txt');   // source removed
```

`list()` returns disk-relative paths. Pass `recursive: true` to walk subdirectories.

## Inspect and manage

```php
$Storage->measure('archive/a.txt');     // bytes, or false when missing
$Storage->inspect('archive/a.txt');     // ['size' => …, 'modified' => …] or false (S3 adds type, etag, meta)

$Storage->make('exports');             // create a directory (recursively)
$Storage->clear('exports');            // empty a directory, keeping it
$Storage->clear();                     // empty the whole disk
```

## Large files

Because `write`/`read` stream by design, peak memory is bounded by the chunk size, not the
file size:

- **Local** copies through `stream_copy_to_stream` with a fixed-size buffer.
- **S3** uploads a small object in a single request and automatically switches to a
  **Multipart Upload** for a large one — parts of ~16 MiB, so peak memory stays around one
  part regardless of the total. Downloads stream the response straight into your sink.

```php
// move a multi-GB export up to S3 without buffering it
$Storage->open('cdn')->write('exports/2026.csv', fopen('/data/2026.csv', 'r'));

// stream it back down to a local file
$Storage->open('cdn')->read('exports/2026.csv', fopen('/data/restore.csv', 'w'));
```

> [!NOTE]
> The **Memory** driver keeps objects in a PHP array, so it buffers whole values by nature —
> use it for tests and small, request-scoped data, not large files.

## Persist an HTTP upload

In the HTTP server a `multipart/form-data` upload is streamed to a temp file as it arrives
(an empty file input — `filename=""`, no file chosen — creates no temp file and is reported
as `UPLOAD_ERR_NO_FILE`); `$Request->store()` then moves that temp file into a Storage disk —
Local, S3, or any registered driver — streaming the bytes (constant memory) and removing the
temp on success:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => ['uploads' => ['driver' => 's3', 'bucket' => 'assets', /* … */]],
]);

// in a route handler
$Request->download();
$path = $Request->store('avatar', 'users/1/avatar.png', $Storage->open('uploads'));
// the stored path on success, false otherwise — the reason is on the disk's `error`
```

`store()` forwards the same write options as the driver (S3 `type`/`meta`), and a large upload to
S3 takes the automatic multipart path, so worker memory stays bounded regardless of file size. See
the [Request reference](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/) for the full signature.

## Multiple disks

A disk is a named driver plus its options. Configure as many as you need and address them by
name with `open()`; the default disk backs the facade's own methods:

```php
$Storage = new Storage([
   'default' => 'local',
   'disks' => [
      'local'   => ['driver' => 'local', 'root' => BOOTGLY_STORAGE_DIR],
      'uploads' => ['driver' => 'local', 'root' => BOOTGLY_STORAGE_DIR . 'uploads'],
      'scratch' => ['driver' => 'memory'],
   ],
]);

$Storage->write('x.txt', stream('...'));            // → default 'local' disk
$Storage->open('uploads')->write('y.txt', stream('...'));
$Storage->open('scratch')->write('z.txt', stream('...'));   // in-process, no filesystem
```

Each disk's driver is built once, lazily, on first access and jailed inside its own `root`:
`../` traversal is normalized away and clamped, and a `realpath()` check rejects symlinks that
would escape the root. On the local disk that check runs before anything is created, so a
refused `write()`, `copy()`, `move()` or `make()` leaves no directory behind; symlinks that stay
inside the root — a link to the root itself included — work like ordinary paths.

## Choose a driver

| Driver | `driver` | Scope | Use it for |
|---|---|---|---|
| Local  | `local` (default) | Per-host, on disk | Always available; safe default |
| Memory | `memory` | Per-process, ephemeral | Tests and request-scoped scratch space |
| S3     | `s3` | Remote (AWS / S3-compatible) | Object storage, CDNs, cross-host durable files |

### Amazon S3 (and S3-compatible)

The `s3` driver is **built in** — it speaks the S3 REST API over a blocking socket, signed
with native SigV4 (no SDK). Just configure a disk:

```php
use Bootgly\ABI\Resources\Storage;

$Storage = new Storage([
   'disks' => [
      'cdn' => [
         'driver' => 's3',
         'bucket' => 'assets',
         'region' => 'us-east-1',
         'key'    => '…',
         'secret' => '…',
         // S3-compatible (MinIO / Cloudflare R2 / Wasabi): point at a custom endpoint
         // 'endpoint'   => 'https://…',
         // 'path_style' => true,
         // 'insecure'   => true,   // required to allow http:// or verify => false (test/MinIO only)
         // 'timeout'    => 30,     // seconds to wait for the store (a completion or a copy waits at least 120)
      ],
   ],
]);

$Storage->open('cdn')->write('logo.png', fopen('logo.png', 'r'), ['type' => 'image/png']);
$Storage->open('cdn')->read('logo.png', fopen('php://output', 'w'));
```

The options of an `s3` disk:

| Option | Default | What it sets |
|---|---|---|
| `bucket` | — | The bucket every path is in. |
| `region` | `us-east-1` | The signing region (and the AWS host). |
| `key`, `secret` | — | The access key pair. |
| `token` | — | The session token of temporary credentials. |
| `endpoint` | the AWS host | The URL of an S3-compatible store (MinIO, R2, Wasabi). |
| `path_style` | `false` (`true` with an `endpoint`) | Address the bucket in the path (`/bucket/key`) instead of the host. |
| `service` | `s3` | The signing service. |
| `verify` | `true` | Verify the store's TLS certificate. |
| `insecure` | `false` | Allow `http://` or `verify => false` (development only). |
| `timeout` | `30` | Seconds (`int` or `float`, from 0.001) the disk waits to connect and for each read or write of the socket; a Multipart Upload's completion and a copy wait at least 120. |

Raise `timeout` for a store that answers slowly; a value that is not a number of seconds from
0.001 to 2147483647 is refused when the disk opens (`InvalidArgumentException`).

Pass `type` (Content-Type) and `meta` (a `x-amz-meta-*` map) as write options so the stored
object is served correctly; Local/Memory ignore them. When an operation returns `false`, the
reason is on the driver — `$Storage->open('cdn')->error` (drivers can't log directly; ABI
cannot depend on the ACI logger, so failures are surfaced for a higher layer to log).

```php
$Storage->open('cdn')->write('report.csv', $source, ['type' => 'text/csv', 'meta' => ['owner' => 'reports']]);
```

A disk's `root` acts as a key prefix.

A debug dump of a disk shows where it points, never its `secret` or its session `token`, and
the disk options stay out of stack-trace arguments. See [Redaction](/manual/Bootgly/essential/debugging/overview/#redaction).

#### Direct transfers

The S3 driver can also keep the bytes off your server: a presigned URL lets someone download or
upload one object for a limited time, the `Uploads` handle lets a browser send a large file
straight to the bucket in parts, and `read()` takes an offset and a length to fetch a window of
an object. They belong to the driver, not to the facade:

```php
/** @var Storage\Drivers\S3 $S3 */
$S3 = $Storage->open('cdn');

$URL = $S3->presign('GET', 'report.csv', 300);                      // a link valid for 5 minutes
$id = $S3->Uploads->create('videos/source.mp4', ['type' => 'video/mp4']);
$S3->read('videos/source.mp4', $Sink, 0, 1024);                     // the first 1024 bytes
```

A browser upload can also take a part from the server — one your application builds, such as
a trailer written once the browser is done. The server opens the upload, the browser sends its
parts through signed URLs, the server puts its own, and `complete()` joins what the store holds:

```php
$path = 'videos/source.mp4';
$id = $S3->Uploads->create($path, ['type' => 'video/mp4']);

// the browser PUTs parts 1..n-1 to the URLs of $S3->Uploads->sign($path, $id, $part, 900);
// the server sends the last part itself — the only part allowed to be under 5 MiB
$ETag = $S3->Uploads->put($path, $id, $last, $trailer);

$Parts = $ETag !== false ? $S3->Uploads->list($path, $id) : false;
if (
   $Parts === false
   || array_keys($Parts) !== range(1, $last)                // a part never arrived
   || $S3->Uploads->complete($path, $id, $Parts) === false
) {
   // a call that failed left its reason on $S3->Failure: the store's code
   // (EntityTooSmall, NoSuchUpload, …), the status and the kind
   $S3->Uploads->abort($path, $id);
}
```

Check every result: a part that failed is simply missing from `list()`, and `complete()` would
join the others without it. Every part but the last must be at least 5 MiB, whoever sends it.
When a call fails, `$S3->Failure` holds what went wrong as data — the status, the store's code,
whether the store was unreachable or said no — so the code can retry or give up without parsing
`error`.

The [S3 manual](/manual/ABI/Resources/Storage/Drivers/S3/overview/) has the whole flow — what a
presigned URL authorizes, the browser upload step by step, a part sent by the server, branching on a failure, and the notes for S3-compatible
stores.

#### S3 inside a request handler

The driver blocks the worker while the store answers — fine in a command or a job, but inside an
HTTP server every other connection of that worker waits with it. In a handler, register the
[S3 response resource](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#register-the-s3-resource)
for the same disk and call it from `defer()`: it sends the same signed requests through the
worker's reactor, so the deferred request parks and the worker keeps answering.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\S3;

$HTTP_Server_CLI->configure(new ResponseConfigs(Resources: [
   'S3' => S3::provide($Storage, 'cdn'),
]));

// in a route
return $Response->defer(function (Response $Response) use ($bytes): void {
   $saved = $Response->S3->write('logo.png', $bytes, ['type' => 'image/png']);

   $Response->JSON->send(['saved' => $saved, 'code' => $Response->S3->Failure?->code]);
});
```

It writes, reads, checks and deletes objects and has the same `Uploads` handle, and it fails the
same way — `false`, `$error` and `$Failure`. Each worker bounds the bytes its writes have in flight
(32 MiB by default): a write that does not fit is refused by name, never cut.

### Register your own driver

```php
$Storage->Drivers->register('custom', MyDriver::class);   // class extends Storage\Driver
$Storage->Config->disks['x'] = ['driver' => 'custom'];
```

## Events

The facade emits domain events through the shared `Emitter::$Instance`, so a write/read/delete
is observable with zero allocation when nobody is listening:

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ABI\Resources\Storage\Events;

Emitter::$Instance->listen(Events::Written, function (Emission $Emission) {
   [$path, $written] = $Emission->payload;
});
Emitter::$Instance->listen(Events::Read, function (Emission $Emission) {
   [$path, $found] = $Emission->payload;
});
```

`Events::Written` carries `[path, written]`, `Events::Read` carries `[path, found]`, and
`Events::Deleted` carries `[path, deleted]`.

A listener may use the same disk — check the file it was told about, write an audit entry. Its
calls do not touch what the caller reads afterwards: the facade runs the listeners through the
disk's `preserve()`, so after `$Storage->write()` returns `false`, the disk's `error` (and an S3
disk's `Failure`) still say why that write failed.

## Reference

### Facade

```php
public function open (string $name = ''): Driver
```

Opens a disk by name, building its driver once on first access. With no argument it
returns the default disk. The facade's own file methods (below) proxy to the default disk.

It throws an `InvalidArgumentException` for a disk that is not configured or names a driver
that is not registered, and when the driver refuses its options as it is built: an `s3` disk
whose `key`, `region`, `service` or `token` holds a space or a control character — a trailing
newline read from a secrets file, for one — or that asks for `http://` or `verify => false`
without `'insecure' => true`. The facade's own file methods open the default disk the same way,
so they throw it too.

### Driver contract

Concrete drivers extend `Bootgly\ABI\Resources\Storage\Driver`. Every path is disk-relative
and resolved against the driver's `root`. `$source`/`$sink` are PHP stream resources. On the
local disk, a path containing a NUL byte is refused by every method: `false` (`[]` from
`list()`) with the reason on `error`.

```php
public function write (string $path, $source, array $options = []): bool
```

Streams the readable resource `$source` into `$path`, creating parent directories as needed —
on the local disk only inside the root: a parent that would resolve outside it is refused
before anything is created.
On S3 this is a single PUT for a small object and an automatic Multipart Upload (parallel
parts) for a large one. `$options` are driver-specific — S3 reads `type` (Content-Type) and
`meta` (a `x-amz-meta-*` map); Local/Memory ignore them. Returns `true` on success; on `false`
the reason is on the driver (`$Storage->open()->error`).

```php
public function read (string $path, $sink): bool
```

Streams the file at `$path` into the writable resource `$sink`. Returns `false` when the path
is missing or unreadable (nothing is written to `$sink`), `true` otherwise.
On S3, `read()` also takes an offset and a length — see the
[S3 manual](/manual/ABI/Resources/Storage/Drivers/S3/overview/).

```php
public function delete (string $path): bool
```

Removes one file. Returns `true` when the path no longer exists (a missing path is a no-op
success).

```php
public function check (string $path): bool
```

Whether a file or directory exists at the path.

```php
public function list (string $path = '', bool $recursive = false): array
```

Lists file paths (disk-relative) under a directory. With `recursive: true` it walks
subdirectories; otherwise it returns immediate files only.

```php
public function copy (string $from, string $to): bool
```

Copies a file within the disk, creating the target's parent directories (inside the root, as
`write()` does). Returns `false` when the source is missing or when the target's parent would
resolve outside the root.

```php
public function move (string $from, string $to): bool
```

Moves (renames) a file within the disk, creating the target's parent directories (inside the
root, as `write()` does). Returns `false` when the source is missing or when the target's parent
would resolve outside the root.

```php
public function measure (string $path): int|false
```

File size in bytes, or `false` when the path is missing.

```php
public function inspect (string $path): array|false
```

File metadata — `['size' => int, 'modified' => int]` (bytes and Unix mtime), or `false` when
the path is missing. On an S3 disk it also carries `type`, `etag` and `meta` — see the
[S3 manual](/manual/ABI/Resources/Storage/Drivers/S3/overview/).

```php
public function make (string $path): bool
```

Creates a directory, and any missing parent, inside the disk root. Returns `true` when it
exists there afterwards; `false` when it would resolve outside the root — an existing directory
reached through an escaping symlink included — or cannot be created. On the local disk each call
re-checks the tree and flushes PHP's realpath cache, so make a directory once at setup rather
than on every request.

```php
public function clear (string $path = ''): bool
```

Removes every entry under a directory, keeping the directory itself. With no argument it
empties the whole disk.

```php
public function preserve (Closure $Work): void
```

Runs `$Work` — code that may call this disk again, such as the facade's event listeners — and
then gives the disk back the outcome of the call made before it: `error` reads what it read
before `$Work`, whatever the calls inside it left. A driver that keeps more of a call's outcome
(the S3 driver's `Failure`) restores that too. `error` is one per disk, shared by every Fiber that
uses it: code that shares a disk across Fibers reads the return value (or the S3 `Failure`, kept
per Fiber).

### Layering

- **Facade vs driver** — `Storage` exposes the `Drivers` registry
  (`$Storage->Drivers->register('name', MyDriver::class)`) and the per-disk driver cache.
  Built-in drivers are `local`, `memory` and `s3`.
- **ABI component** — storage is an ABI resource, so the Local driver is blocking. Bootgly's
  internal runtime paths resolve through `Bootgly\ABI\Context::locate()` (`projects/<Name>/storage/`
  for mounted projects by default, or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/` when `BOOTGLY_STORAGE_DIR`
  is explicitly set in the environment; and `BOOTGLY_STORAGE_DIR` for global `pids/`
  and unmounted processes) rather than this facade, keeping hot, lock-based paths overhead-free.

## Next references

- **[S3 driver](/manual/ABI/Resources/Storage/Drivers/S3/overview/)** — presigned URLs, browser uploads straight to the bucket, server-sent parts, failures to branch on, ranged reads.
- **[Cache](/guide/cache/overview/)** — the sibling ABI resource facade (TTL, tags, drivers).
- **[Configuration](/guide/configuration/overview/)** — load scoped configs and `.env` values.
- **[Docker](/guide/docker/overview/)** — persist `storage/` across containers with a volume.
