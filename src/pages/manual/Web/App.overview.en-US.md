# Web App

`Web\App` is the MVC application shell: an opinionated boot of the canonical `HTTP_Server_CLI` with a default middleware stack, controller dispatch, resource routing, view conventions, inline static assets and single-page app hosting.

## A minimal app

The project's `boot` closure builds and starts the App:

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\API\Projects\Project;
use Web\App;
use Web\App\Configs;


return new Project(
   name: 'Blog',
   exportable: true,
   boot: function (array $arguments = [], array $options = []): void
   {
      $App = new App(Mode: Modes::Daemon);

      $App
         ->configure(new Configs(port: 8080, workers: 1))
         ->load(__DIR__ . '/router')
         ->start();
   }
);
```

`load()` reads the standard router folder (`router/router.index.php` + `router/routes/<Name>.routes.php`) — the same convention as any WPI project. `start()` wires the events, applies the view conventions and boots the server.

`configure()` takes **Configs** — the same typed value objects every WPI node takes. One `Web\App\Configs` carries every option of the underlying `HTTP_Server_CLI\Configs` (bind address, workers, TLS or Auto-TLS, privilege dropping, HTTP/2, health endpoint, connection caps, selector headroom, idle timeout, worker memory budget, worker recycling, transport metrics and the metrics endpoint) with the platform defaults filled in — `host: '0.0.0.0'`, `port: 8080`, `workers: 2`, `health: '/health'` — plus the three shell concerns, `Middlewares`, `Resources` and `deferredTimeout`. Nothing is required: `$App->configure()` alone boots on the defaults. Named arguments only — a positional `new Configs('0.0.0.0', 8080)` raises a `TypeError`.

> [!WARNING]
> **Breaking: the flat named parameters are gone.** `configure(port: 8080, middlewares: [...])` no longer exists, with no alias — the App follows the WPI nodes, which moved to typed Configs in `1.0.0-rc.1`. Wrap the same options in a `Web\App\Configs`: `middlewares:` becomes `Middlewares:`, `resources:` becomes `Resources:`, and `secure: new AutoTLS(...)` becomes `AutoTLS: new AutoTLS(...)` (`secure:` keeps the manual TLS context only).

Every route gets the **default middleware stack**: `SecureHeaders`, `RequestId`, `BodyParser` and `CSRF`. Replace it wholesale when the project needs a different one (a REST API drops CSRF, for example):

```php
$App->configure(new Configs(
   port: 8090,
   Middlewares: [
      new SecureHeaders,
      new RequestId,
      new BodyParser,
      new Problems  // problem+json error boundary (Web\API)
   ]
));
```

When the project ships `configs/database/` (or `configs/kv/`), the **Database** (or **KV**) response resource is provided automatically — controllers just use `$Response->Database`. Extra resources go in `Resources:` (name => factory); an explicit `Database`/`KV` entry wins over the automatic one.

The node Configs the server takes on its own travel in the same call: `Request\Configs` (body and multipart limits) is forwarded verbatim, in any order. A later `configure()` that carries only such a node Configs refines on top of the `Web\App\Configs` last applied — it never resets the transport to the platform defaults. `HTTP_Server_CLI\Configs` and `Response\Configs` are composed by the App from its own Configs — handing them directly throws `InvalidArgumentException` naming `Web\App\Configs` as the way. The whole set is validated first (a repeated class, an unsupported one), so a rejected call applies nothing:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs as RequestConfigs;

$App->configure(
   new Configs(port: 8080, workers: 1, health: null),  // health: null switches the built-in endpoint off
   new RequestConfigs(maxBodySize: 12 * 1024 * 1024)  // 12 MB — two such bodies at once fit the default worker memory budget
);
```

## Worker recycling

The server options that bound a worker travel in the same `Web\App\Configs`. To limit what a long-lived worker gathers — a leaking library, a cache without eviction, a fragmented heap — let the server replace workers on its own:

```php
// php.ini: memory_limit = 1G — maxMemory must stay below it
$App->configure(new Configs(
   port: 8080,
   maxRequests: 10_000,  // recycle a worker after about 10 000 requests...
   jitter: 0.1,          // ...each worker at its own limit, within ±10% (the default)
   maxMemory: '512M'     // ...or as soon as its real memory passes 512 MiB
));
```

A worker that reaches its limit answers the request in hand and finishes what is in flight, while the master forks its replacement at once — the slot never goes without a worker. `maxMemory` takes bytes or a size such as `'512M'`, and must lie between the memory a worker starts with and PHP's `memory_limit`: `start()` refuses to start otherwise, so raise `memory_limit` in `php.ini` first. A negative value, a `jitter` outside `0`–`1` or a size that does not parse throws `InvalidArgumentException` at `new Configs`.

Two more worker bounds travel the same way: `headroom` (`32` by default) keeps that many selector entries of each worker free for its own database, KV and HTTP-client waits, and `maxWorkerPendingBytes` (64 MiB by default) is the memory budget that unfinished request bodies, the route cache and pending output share in each worker. Their full semantics are on the HTTP Server page: [Worker recycling](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#worker-recycling), [Connection limits](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#connection-limits) and [Memory budget](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#memory-budget).

## Controllers

A controller is a plural noun of its resource; actions are single-word verbs receiving `(Request, Response)` — the same calling convention as closure handlers:

```php
namespace Demo\Blog\Controllers;

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Web\App\Controller;


class Posts extends Controller
{
   public function list (Request $Request, Response $Response): Response
   {
      $body = $Response->Database->paginate(Post::class);

      return $this->render('posts/list', ['Posts' => $body['items']]);
   }

   public function show (Request $Request, Response $Response): Response
   {
      $id = $this->Route->Params->id;
      // ...

      return $this->render('posts/show', ['post' => $post]);
   }
}
```

A **fresh controller instance is constructed per request** — the server is preforked and long-running, so no request state ever survives on the instance. The matched route is read live through the `$Route` hook.

## Resource routing

`Controllers::map()` expands one declaration into the HTML-form-aware route set, inside a route set file:

```php
use Web\App\Controllers;

use Demo\Blog\Controllers\Posts;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   yield from Controllers::map($Router, '/posts', Posts::class);
};
```

| Route              | Methods          | Action   | Notes             |
|--------------------|------------------|----------|-------------------|
| `/posts`           | GET              | `list`   |                   |
| `/posts/create`    | GET              | `create` | renders the form  |
| `/posts`           | POST             | `create` | persists          |
| `/posts/:id`       | GET              | `show`   |                   |
| `/posts/:id/edit`  | GET              | `edit`   | renders the form  |
| `/posts/:id`       | POST, PUT, PATCH | `update` | POST = HTML forms |
| `/posts/:id/delete`| POST             | `delete` | HTML forms        |
| `/posts/:id`       | DELETE           | `delete` |                   |

`create` is the one dual-faced action: GET renders the blank form and POST persists — branch on `$Request->method` inside the action. Filter the set with `only:` / `except:`, and adjust the `:id` constraint with `constraint:` (`'int'` by default).

## Views

Views live in the project `views/` directory and render through the core View resource. The platform convention: a default layout at `views/layouts/main.template.php` wraps every render (the view's loose output becomes the layout `content` section):

```php
<!-- views/layouts/main.template.php -->
<main>
   @yield content;
</main>
```

Change the convention through `$App->Views` before `start()`:

```php
$App->Views->layout = 'layouts/site';
$App->Views->share(['app' => 'Blog']);
```

## Static assets

`Statics` serves project assets **inline with the right media type** — `Response->upload()` is download semantics (`Content-Disposition: attachment`), which browsers reject for stylesheets and scripts under `nosniff`:

```php
use Web\App\Statics;

yield $Router->route('/statics/:file*', new Statics, [GET, HEAD]);
```

Files resolve inside the project `statics/` jail: the requested name is percent-decoded once (`/statics/a%20b.png` serves `a b.png`; a `+` stays a plus sign), path-normalized and base-contained. Before 1.1 `Statics` did not decode at all, so a file stored with a literal `%XX` in its name (`a%20b.png`) is now reached as `/statics/a%2520b.png` — rename such files instead. Unknown extensions stay `application/octet-stream`. Every file is sent with `Cache-Control: public, max-age=3600` unless the constructor's `cache:` says otherwise. Registering `HEAD` beside `GET` answers `HEAD` with the same headers and no body.

A public folder never hands out server-side code or secrets — these answer `404` even when the file exists:

- dotfiles and dot-directories: `/statics/.env`, `/statics/.git/config`, encoded or not;
- PHP sources: `.php`, `.phtml`, `.pht`, `.phar` and `.php<N>`/`.phps`, in any letter case — a symlink is judged by the file it points to, so `notes.txt -> config.php` is refused too, and a symlink out of the folder answers `404` like `../`;
- names the core `File` would complete to `<name>.php` or `<name>/index.php` (`/statics/config` with a `config.php` beside it).

These rules hold on every request: the file is read through the one handle the checks approved, and a name — its target, a folder on its path or the folder itself, such as a `statics` symlink switched to a new build — replaced since it was last served is judged afresh, by what it leads to now (new in 1.5). The folder is found in the project as resolved when the server starts: a `current` release symlink above the project is not followed by a request. The jail judges the disk as each request finds it: it is no defense against someone who can write to the folder while the server reads it, so keep the folder writable only by your build or deploy.

The one public dot-directory is `.well-known/` ([RFC 8615](https://www.rfc-editor.org/rfc/rfc8615)), as the first segment only: `/statics/.well-known/security.txt` and `/statics/.well-known/assetlinks.json` are served, while a dotfile below it (`/.well-known/.env`) and a nested `a/.well-known/` stay refused. Other server-side leftovers — `.inc` includes, `.bak` copies, editor swap files — are served like any other unknown extension: keeping them out of the public folder is the deployer's call.

`Statics` caches eligible assets (up to `maxFileSize`, 512 KiB by default) in a bounded per-worker LRU memory cache (`maxMemory`, 16 MiB by default) and reads larger files on demand — right for stylesheets, scripts, images and fonts, wrong for video or multi-megabyte downloads (use `Response->upload()` or a CDN). Add `middlewares: [new ETag, new Compression]` for `304` revalidation and gzip; [Static Files](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#static-files) in the HTTP Server CLI manual walks through the setup and the production trade-offs.

### Pre-compressed assets

Compress once at build time instead of on every request. With `precompressed: true`, `Statics` answers with the `<name>.br` or `<name>.gz` file stored beside an asset when the request accepts that coding, and with the asset itself otherwise (new in 1.5):

```php
yield $Router->route('/statics/:file*', new Statics(precompressed: true), [GET, HEAD]);
```

`precompressed` never compresses or writes a sidecar: generate them in your build step, next to each file, keeping the originals — each one written under a temporary name and renamed into place, so the step can run again after you edit a file; a failed compression leaves nothing behind and fails the step:

```bash
failed=0
for f in statics/assets/*.css statics/assets/*.js; do
   [ -f "$f" ] || continue
   brotli --best --stdout "$f" > "$f.br.tmp" && mv "$f.br.tmp" "$f.br" || { rm -f "$f.br.tmp"; failed=1; }
   gzip --best --stdout "$f" > "$f.gz.tmp" && mv "$f.gz.tmp" "$f.gz" || { rm -f "$f.gz.tmp"; failed=1; }
done
[ "$failed" -eq 0 ]
```

```text
statics/assets/
├── app.css
├── app.css.br
├── app.css.gz
└── logo.webp        ← no sidecar: always sent as it is
```

What `/statics/assets/app.css` answers:

| Request `Accept-Encoding` | Body | Added headers |
|---|---|---|
| `br, gzip` or `gzip, br` | `app.css.br` | `Content-Encoding: br`, `Vary: Accept-Encoding` |
| `gzip;q=1, br;q=0.5` | `app.css.gz` | `Content-Encoding: gzip`, `Vary: Accept-Encoding` |
| `br;q=0, gzip` | `app.css.gz` | `Content-Encoding: gzip`, `Vary: Accept-Encoding` |
| `identity`, `deflate, zstd` or no field | `app.css` | `Vary: Accept-Encoding` |
| `identity;q=1, br;q=0.5` | `app.css` | `Vary: Accept-Encoding` |

- **Choice** — the coding with the highest weight (`q`) wins and a tie goes to `br`. `q=0` refuses a coding, `*` stands for every coding the field does not name, `x-gzip` counts as `gzip`, and names are case-insensitive. An element with a parameter other than `q`, or a `q` outside the RFC 9110 grammar (`0` to `1`, at most three decimals — `q=1.5` and `q=.5` are not), is ignored. When the field weighs `identity`, by name or through `*`, a coding weighed below it loses to the file itself. When the preferred coding has no usable sidecar, the next accepted one is tried.
- **Headers** — the answer keeps the file's own `Content-Type` and `Cache-Control`; `Content-Length` is the sidecar's.
- **`Vary`** — every answer for a file that has a usable sidecar carries `Vary: Accept-Encoding`, the raw one included, so a shared cache keeps the representations apart. A file without a usable sidecar gets no `Vary` from `Statics` (the `Compression` middleware adds its own).
- **Usable sidecar** — a readable regular file, not empty, under the same rules as the file itself — inside the `Statics` folder, a symlink judged by its target (its modification time included), never a PHP source — and at least as new as the file. A sidecar older than its file is stale and ignored. Times compare in whole seconds, so regenerate the sidecars after the files they compress, never before.
- **Replacing sidecars** — by default (`revalidate: 0.0`), every cache hit validates the file and its sidecar on disk via `lstat()`, so a replaced, regenerated or removed sidecar shows on the next request and nothing is preloaded. Replace a sidecar atomically — write it under a temporary name, then rename it over the old one, as the recipe does: `gzip` and `brotli` write their output in place, and a sidecar still being written could be sent truncated. A sidecar that cannot be read whole — a read error, or a size other than the one it had when opened — falls back to the file and is not cached.
- **Trust** — a sidecar is sent as the file itself, with the file's media type: turn `precompressed` on only for a folder your build alone writes. If clients can upload into it, an uploaded `index.html.gz` answers for `index.html`.
- **`Range` and `HEAD`** — a `Range` field is not honored: the whole representation answers `200`. `HEAD` gets the same headers with no body.
- **Middlewares** — `ETag` tags each representation apart (it hashes the bytes sent), so a `br` tag never revalidates the raw file. `Compression` leaves a body that already has a `Content-Encoding` alone, so a sidecar is never encoded twice; a raw answer is still compressed by it as before.

`SPA` takes the same option, for the files of the build and for its `index.html` fallback: `new SPA(excludes: ['api'], precompressed: true)`.

### In-memory asset cache

`Files`, `Statics` and `SPA` cache served asset representations in a bounded per-worker LRU map (new in 1.5), avoiding repeated opens and disk reads across requests while keeping memory bounded and following disk updates:

```php
// Defaults: 16 MiB budget per worker, 512 KiB max per file, lstat() on every hit (0s stale)
yield $Router->route('/statics/:file*', new Statics(precompressed: true), [GET, HEAD]);

// High-throughput tuning: throttle disk lstat() checks to once every 0.5 s per asset
yield $Router->route('/statics/:file*', new Statics(
   precompressed: true,
   maxMemory: 32 * 1024 * 1024,
   maxFileSize: 1024 * 1024,
   revalidate: 0.5
), [GET, HEAD]);

// Opt out completely (always read from disk)
yield $Router->route('/statics/:file*', new Statics(maxMemory: 0), [GET, HEAD]);
```

- **Lazy & bounded** — assets are never preloaded at boot; each representation is cached on first serve when its size fits `maxFileSize` (default `524_288` bytes) and `maxMemory` (default `16_777_216` bytes per worker). When adding an entry would exceed `maxMemory`, least-recently-used entries are evicted automatically. Missing files (`404`) and refused names are never cached.
- **Live disk validation** — under the default `revalidate: 0.0`, every hit checks `lstat()` (`dev`, `ino`, `mode`, `size`, `mtime`, `ctime` — plus target `stat()` and `readlink()` for symlinks and every traversed ancestor folder and intermediate symlink hop inside the jail), so atomic `mv` replacements (even same-size updates within the same second), sidecar additions/removals and symlink swaps are observed on the very next request. Requests served in the same event loop wakeup share one check of the ancestor folders and symlink hops, never for more than 1 ms; the file and its sidecar are checked on every hit, so the bytes sent are always the ones on disk. What can come up to 1 ms late is how an unchanged file is judged after a folder or symlink hop on its path was replaced: its refusal (the path now leaves the jail or ends in a PHP source) or its media type.
- **Throttled revalidation** — setting `revalidate > 0` (e.g., `0.5` seconds) skips `lstat()` within that monotonic `hrtime()` window per entry and per pre-compressed sidecar variant for maximum RPS on hot static workloads, then runs full `lstat()` validation once the window elapses. Call `$Statics->Files->flush()` to drop cached entries immediately.

## Single-page apps

A React, Vue or Svelte build is an `index.html` plus fingerprinted assets, and the browser-side router owns the paths: a reload on `/settings/profile` must answer the `index.html`, while `/assets/index-4f9a2c1e.js` must answer the script. `SPA` does both — the history-API fallback — from one catch-all route.

> [!TIP]
> A SPA over a Bootgly JSON API is the recommended way to build a full-stack web project. The Cookbook builds two from an empty machine, [Campaigns](/cookbook/web/campaigns/overview/) with React and [Publisher](/cookbook/web/publisher/overview/) with Vue, including the Vite dev-server proxy, CORS and the tests.

### Serve a build with history routing

Copy the build output (Vite's `dist/`) into the project's `statics/` folder:

```text
projects/Shop/
├── router/
│   ├── router.index.php
│   └── routes/Shop.routes.php
└── statics/
    ├── index.html
    ├── favicon.svg
    └── assets/
        ├── index-4f9a2c1e.js
        └── index-7b3d8e05.css
```

Register the API first and the SPA last, on the root and on a catch-all:

```php
<?php

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;
use Web\App\SPA;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   // * API
   yield $Router->route('/api/health', function (Request $Request, Response $Response) {
      return $Response->JSON->send(['status' => 'ok']);
   }, GET);

   // * Interface — every other path
   $SPA = new SPA(excludes: ['api']);

   yield $Router->route('/', $SPA, [GET, HEAD], middlewares: [new ETag]);
   yield $Router->route('/:file*', $SPA, [GET, HEAD], middlewares: [new ETag]);
};
```

What each request gets:

| Request | Answer | `Cache-Control` |
|---|---|---|
| `/`, `/settings/profile` (no extension) | `200`, the `index.html` | `no-cache` |
| `/assets/index-4f9a2c1e.js` | `200`, the file | `public, max-age=31536000, immutable` |
| `/favicon.svg` | `200`, the file | `public, max-age=3600` |
| `/assets/missing.js` (an extension, no file) | `404` | — |
| `/api/unknown` (an excluded first segment) | `404` | — |
| `/.env`, `/.git/config`, `/index.php` | `404` | — |
| `/LICENSE` (no extension, a regular file of the build) | `200`, the file | `public, max-age=3600` |
| `/.well-known/assetlinks.json`, `/.well-known/apple-app-site-association` | `200`, the file | `public, max-age=3600` |
| `/.well-known/missing` | `404` | — |
| a client route while `statics/index.html` is missing | `503`, `Service Unavailable` | `no-store` |

A name with an extension is a file; so is a name under `.well-known/` and an extension-less name that is a regular file of the build (`LICENSE`, `.well-known/apple-app-site-association`). Any other name without an extension is a client route — so keep dots out of the last segment of your client routes (`/users/jane.doe` is looked up as a file and answers `404`), and do not name a client route after a file the build ships. The fallback is for routes only, so a bot probing `/wp-login.php` or `/.env` gets `404`, not `200` with your HTML, and an unmatched `/api/...` call gets `404` instead of a page its client cannot parse. Files resolve exactly as in `Statics` (one shared `Files` routine): the same jail, decoding, media types and refusals.

### Revalidate with ETag

`ETag` on the SPA routes tags every answer — the `index.html` included — and answers `304` with an empty body when the browser sends the tag back in `If-None-Match`. The `no-cache` on the index makes the browser revalidate it on every visit, so a new deploy is picked up at once while unchanged visits cost a `304`:

```text
HTTP/1.1 200 OK
Content-Type: text/html; charset=UTF-8
Cache-Control: no-cache
ETag: W/"5b49ea7eb15657d8"

HTTP/1.1 304 Not Modified
ETag: W/"5b49ea7eb15657d8"
```

The same middleware works on a `Statics` route: `middlewares: [new ETag]`.

### Robots, favicons and the API prefix

```php
$SPA = new SPA(
   excludes: ['api', 'auth'],
   robots: "User-agent: *\nDisallow: /\n",
   aliases: ['favicon.ico' => 'favicon.svg']
);
```

- `excludes` — first path segments that never receive the index: exact, case-sensitive matches (`'api'` excludes `/api/x`, not `/API/x` nor `/apis/x`).
- `robots` — the `/robots.txt` body, answered from the configuration (handy to keep a staging deploy out of search engines); `null` serves the build's own `robots.txt`.
- `aliases` — names browsers request on their own, mapped to the file the build ships.

### Several builds under path prefixes

One project can serve more than one build — a storefront and a back office, say — each from its own folder, under its own URL prefix. Build each one with Vite's `base` set to its prefix, so the asset URLs written into its `index.html` carry it, and give the client router the same base (React Router's `basename="/admin"`, Vue Router's `createWebHistory('/admin/')`):

```js
// frontends/admin/vite.config.js — the build lands in the project's builds/admin/
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/admin/',
  build: {
    outDir: '../../builds/admin',
    emptyOutDir: true
  }
});
```

Then mount one `SPA` per build, on the prefix and on a catch-all under it:

```php
<?php

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;
use Web\API\Problem;
use Web\App\SPA;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   // * API — its routes first, then a problem+json 404 for any other API path
   yield $Router->route('/api/health', function (Request $Request, Response $Response) {
      return $Response->JSON->send(['status' => 'ok']);
   }, GET);

   $Unknown = function (Request $Request, Response $Response) {
      return new Problem(404, detail: 'No API route matches this path.')->render($Response);
   };
   yield $Router->route('/api', $Unknown);
   yield $Router->route('/api/:path*', $Unknown);

   // * Interfaces — one SPA per build, each on its own prefix
   foreach (['admin', 'store'] as $name) {
      $SPA = new SPA(path: "builds/{$name}");

      yield $Router->route("/{$name}", $SPA, [GET, HEAD], middlewares: [new ETag]);
      yield $Router->route("/{$name}/:file*", $SPA, [GET, HEAD], middlewares: [new ETag]);
   }
};
```

The router drops a trailing slash, so `/admin` and `/admin/` both reach the prefix route and answer the index, as does a client route like `/admin/orders/42`; `/admin/assets/index-4f9a2c1e.js` is the file `builds/admin/assets/index-4f9a2c1e.js`, cached as immutable — the route param, and with it `immutable`, `aliases` and every name the handler serves, is relative to the build folder, not to the URL. An unmatched `/api/...` call gets a `404` problem from `$Unknown`, which renders the `Problem` instead of throwing it, so no `Problems` middleware is needed in the stack. Anything outside the prefixes — `/` included — needs routes of its own. The `Demo/SPA` example serves a React and a Vue build this way.

## Logs

`start()` registers a global file sink: exception reports and opted-in loggers persist to `Context::locate('logs/{channel}.log')` in every mode — `projects/<Name>/storage/logs/{channel}.log` when a project is mounted (or `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` when `BOOTGLY_STORAGE_DIR` is set in the environment), falling back to `BOOTGLY_STORAGE_DIR . 'logs/{channel}.log'` when `Context::locate()` returns an empty string (for example when unmounted; see [Move the storage directory](/guide/docker/overview/#move-the-storage-directory)). In **Daemon** mode the workers detach from the terminal — the log file is where errors land — and this sink takes the place of the default one the server would otherwise install at that path, so no record is persisted twice.

---

## Reference

### Web\App

```php
public function __construct (Modes $Mode = Modes::Daemon)
```

Creates the shell: a `HTTP_Server_CLI` in the given mode, the `Views` conventions and the default middleware stack (`SecureHeaders`, `RequestId`, `BodyParser`, `CSRF`).

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Configures the underlying HTTP Server: at most one `Web\App\Configs` (none applies the platform defaults) plus the node Configs the server takes on its own — `Request\Configs` is forwarded verbatim, in any order. Throws `InvalidArgumentException` on a repeated Configs class, on a Configs the App does not accept, and on `HTTP_Server_CLI\Configs` or `Response\Configs` handed directly (the App composes those from its own Configs). The whole set is validated before anything is applied.

```php
public function load (string $path): self
```

Loads the project router folder (`router.index.php` + `routes/*.routes.php`) and keeps the handler for `start()`.

```php
public function start (): void
```

Registers the global log sink, wires the platform events (view conventions + global middleware stack on the first-request drain, the launch banner on `Events::ServerAdvertised` — rendered by the process that owns the terminal, so it survives the Daemon detach — and the stop banner) and starts the server. Throws when no router was loaded.

```php
public array $Middlewares
```

The global middleware stack, applied to every route in order: the default stack (`SecureHeaders`, `RequestId`, `BodyParser`, `CSRF`) until a `configure()` whose `Configs` carries `Middlewares:` replaces it wholesale — a call without one leaves it as it is. `start()` reads it once, so change it before.

```php
public HTTP_Server_CLI $Server
```

The `HTTP_Server_CLI` node the shell configures and starts, in the constructor's mode — the way to what the shell does not wrap. `start()` registers `Events::RequestReceived`, `Events::ServerAdvertised` and `Events::ServerStopped` itself, and an event takes one callback, so `Events::ServerStarted` is the one left for `$App->Server->on()` (master-side setup: timers, schedulers); registering any of the other three makes `start()` throw `InvalidArgumentException`.

```php
public Views $Views
```

The view conventions — default layout and shared variables — that `start()` applies to each worker's View resource. Change them before `start()`.

### Web\App\Configs

```php
public function __construct (
   Argument $Named = Argument::Undefined,
   null|string $host = null,                 // '0.0.0.0'
   null|int $port = null,                    // 8080
   null|int $workers = null,                 // 2
   null|array $secure = null,
   null|string $user = null,
   null|string $group = null,
   null|AutoTLS $AutoTLS = null,
   null|Protocols $protocols = null,
   null|bool $enableHTTP2 = null,
   null|string $health = '/health',
   null|int $maxConnections = null,
   null|int $maxConnectionsPerIP = null,
   null|int $headroom = null,
   null|int $connectionIdleTimeout = null,
   null|int $maxWorkerPendingBytes = null,
   int $maxRequests = 0,
   float $jitter = 0.1,
   int|string $maxMemory = 0,
   bool $collectors = false,
   null|string $metrics = null,
   null|Access $Access = null,
   array $Listeners = [],
   null|array $Middlewares = null,
   null|array $Resources = null,
   null|int|float $deferredTimeout = null
)
```

Extends `HTTP_Server_CLI\Configs` and carries every one of its options — the worker memory budget and worker recycling included — with the Web platform defaults filled in (`host`, `port` and `workers` fall back instead of being required), plus the three shell concerns; `App->configure()` forwards them all to the server. Named arguments only — the first slot is the `Bootgly\ABI\Argument` guard, so a positional call raises a `TypeError`. Throws `InvalidArgumentException` at `new` when both `secure` and `AutoTLS` are given, when both `protocols` and `enableHTTP2` are given (or a non-`'h2'` `alpn_protocols` is set with `Protocols::HTTP2`), on a recycling option out of range (a negative `maxRequests` or `maxMemory`, a `jitter` outside `0`–`1`, a `maxMemory` size that does not parse), on a `Middlewares` entry that is not a `Middleware`, or on a `Resources` value that is not a Closure keyed by name.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `host` | `null\|string` | `null` (= `'0.0.0.0'`) | Bind address. |
| `port` | `null\|int` | `null` (= `8080`) | Listen port. |
| `workers` | `null\|int` | `null` (= `2`) | Number of forked worker processes. |
| `secure` | `null\|array` | `null` | Secure SSL/TLS stream context options; switches the scheme to `https://`. Mutually exclusive with `AutoTLS`. |
| `user` | `null\|string` | `null` | POSIX user name to demote the process to after binding. |
| `group` | `null\|string` | `null` | POSIX group name to demote the process to after binding. |
| `AutoTLS` | `null\|AutoTLS` | `null` | Automatic HTTPS via Let's Encrypt (ACME). Mutually exclusive with `secure`. See the [Auto-TLS](/guide/auto-tls/overview/) guide. |
| `protocols` | `null\|Protocols` | `null` (= `Protocols::Auto`) | Served HTTP protocol mode (`Protocols::Auto`, `Protocols::HTTP1`, or `Protocols::HTTP2`). |
| `enableHTTP2` | `null\|bool` | `null` | Deprecated (`1.5.0`, removed in `2.0.0`): use `protocols`. `false` maps to `Protocols::HTTP1`; passing both throws `InvalidArgumentException`. |
| `health` | `null\|string` | `'/health'` | Built-in health-check endpoint, answered before any middleware. `null` disables it. |
| `maxConnections` | `null\|int` | `null` (= `10000`) | Maximum established connections per worker; `0` disables the limit. |
| `maxConnectionsPerIP` | `null\|int` | `null` (= `0`) | Maximum established connections per client IP; `0` means unlimited. |
| `headroom` | `null\|int` | `null` (= `32`) | Selector entries each worker keeps free for its own dependency I/O — deferred database, KV and HTTP-client waits — by shedding clients earlier; `0` disables it. |
| `connectionIdleTimeout` | `null\|int` | `null` (= `15`) | Seconds an established connection may stay idle (no server write, no `>= 4 KiB` inbound body/`DATA` progress, and no retained deferred work) before it is closed; `0` disables idle expiration (protocol deadlines remain enforced). |
| `maxWorkerPendingBytes` | `null\|int` | `null` (= 64 MiB) | Worker memory budget shared by unfinished request bodies, the route cache and pending output, at their allocator footprint. Lowered to half of `memory_limit` at start, with a warning, when it does not fit. |
| `maxRequests` | `int` | `0` | Requests a worker dispatches before it recycles — its replacement is forked at once while it drains; `0` never recycles. |
| `jitter` | `float` | `0.1` | Spread of each worker's own limit around `maxRequests` (`0.1` = ±10%), so workers do not recycle together; from `0` to `1`. |
| `maxMemory` | `int\|string` | `0` | Real memory (`memory_get_usage(true)`) past which a worker recycles — bytes, or a size such as `'512M'`. Must lie between what a worker starts with and `memory_limit`, or `start()` refuses to start; `0` keeps it off. |
| `collectors` | `bool` | `false` | Transport and event-loop-lag metrics in each worker; implied by `metrics`. |
| `metrics` | `null\|string` | `null` | Built-in metrics endpoint path (e.g. `'/metrics'`), answered before any middleware with every worker's metrics in Prometheus text, to the scrapers `Access` allows. `null` keeps it off. See the [HTTP server](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) manual. |
| `Access` | `null\|Access` | `null` (= loopback, no token) | Who may scrape `metrics` — socket peers and an optional Bearer token. Only with `metrics`. |
| `Listeners` | `list<Listener>` | `[]` | Additional HTTP listeners (`Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs\Listener`) served under the same master and worker pool (plain, TLS, `AutoTLS`, and per-listener `Protocols`). See [Multiple listeners](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#multiple-listeners). |
| `Middlewares` | `null\|array<int,Middleware>` | `null` | Replaces the default middleware stack wholesale; `null` keeps it. |
| `Resources` | `null\|array<string,Closure>` | `null` | Extra response resources (name => factory), merged with the automatic Database/KV — explicit entries win. |
| `deferredTimeout` | `null\|int\|float` | `null` (= server default) | Seconds a deferred response may take before it is cancelled. |

The server options are the same as the node's — their full semantics are on the [HTTP Server](/manual/WPI/HTTP/HTTP_Server_CLI/overview/) page.

### Web\App\Controller

```php
public Route $Route { get }
```

The current matched route, read live from the server (params via `$this->Route->Params`).

```php
protected function render (string $view, null|array $data = null, null|string|false $layout = null): Response
```

Renders a project view through the Response View resource. `layout:` overrides the configured default (false/'' renders bare).

```php
protected function redirect (string $URI, null|int $code = null): Response
```

Redirects through the Response — to a `/`-relative target only. It calls `$Response->redirect($URI, $code)` without `allowExternal`, so the core's open-redirect guard sends `/` in place of an absolute URL (`https://example.com/`), a protocol-relative `//example.com` or any other target that does not start with `/` — and, external or not, in place of a target carrying a control character, a backslash or an executable scheme (`javascript:`, `data:`, `vbscript:`, `file:`). For an external target, call the Response from the action: `return $Response->redirect($URI, $code, allowExternal: true);` — after checking `$URI` against the hosts you allow, never with raw user input. A null code derives from the request method (POST → 303, otherwise 307), and so does a code other than 300–303, 307 or 308.

### Web\App\Controllers

```php
public static function map (Router $Router, string $path, string $controller, null|array $only = null, null|array $except = null, array $middlewares = [], null|string $constraint = 'int'): Generator
```

Expands one MVC resource declaration into the route table above. Unknown `only`/`except` action names throw at registration time; `middlewares:` applies to every expanded route.

### Web\App\Files

The file routine `SPA` and `Statics` share. Use it directly to serve files from a handler of your own.

```php
public function __construct (
   string $path = 'statics',
   bool $precompressed = false,
   int $maxMemory = 16_777_216,
   int $maxFileSize = 524_288,
   float $revalidate = 0.0
)
```

Jails every name under the project directory `path` (relative to the project root). `precompressed` makes `serve()` send a file's pre-compressed sidecar when the request accepts it. `maxMemory` sets the per-worker LRU byte budget (`0` disables caching), `maxFileSize` caps the largest single cached representation (clamped to `maxMemory`; `0` disables caching), and `revalidate` sets the disk `lstat()` interval in seconds (`0.0` validates every hit).

```php
public function flush (): void
```

Drops all cached file entries, memoized `Accept-Encoding` preference weights and verified folders held by this worker.

```php
public function resolve (string $file): null|string
```

Turns a requested name — the catch-all route param exactly as the router hands it, still percent-encoded — into a clean name relative to the jail: decoded once (`rawurldecode()`: `+` stays a plus sign), separators unified, `.`/`..` collapsed. Returns `null` for an empty name, a null byte, an absolute path, a name that normalizes to the jail itself (`./`, `a/../`) or any dotfile segment of the normalized name — except a first `.well-known` segment (RFC 8615).

```php
public function serve (string $file, Response $Response, string $cache): false|Response
```

Sends one resolved name inline with the media type of its real target's extension (a symlink is typed and judged by the file it points to) and the given `Cache-Control`. Representations up to `maxFileSize` are kept in the worker's bounded LRU cache (`maxMemory`, 16 MiB default; `0` disables caching) and served without re-opening or re-reading the file on repeat hits; larger files are read on demand. By default (`revalidate: 0.0`), every cache hit validates the cached descriptor — leaf `lstat()` (`dev`, `ino`, `mode`, `size`, `mtime`, `ctime`), target `stat()` and `readlink()` for symlinks, and verified ancestor folders and intermediate symlink hops — against disk so replacements, removals, symlink swaps and stale sidecars take effect on the next request (ancestor folders and hops once per event loop wakeup, for at most 1 ms); setting `revalidate > 0` throttles those disk checks per entry and per sidecar variant via monotonic `hrtime()`. Every cache miss resolves the file through one handle opened on its resolved path and checks that the name still leads to it on disk: a name — its target, a folder on its path or the jail itself — replaced since PHP cached its resolution is resolved afresh and judged by what it leads to now; one that still does not lead to the opened file is refused. The name is not decoded again. Returns `false`, writing nothing, when the file is a PHP source (`.php`, `.php<N>`, `.phps`, `.phtml`, `.pht`, `.phar`), missing, a directory, unreadable or outside the jail — the core `File` conversion to `<name>.php` / `<name>/index.php` is disabled. A writer of the folder can still race these checks: keep it writable only by your build or deploy. A `Range` field is not honored: the answer is always the whole representation.

With `precompressed`, the sidecar `<name>.br` or `<name>.gz` (see `CODINGS`) is sent instead when the request's `Accept-Encoding` accepts its coding — the highest weight wins, a tie goes to the order of `CODINGS`, `q=0` refuses, `*` covers the codings not named, `x-gzip` is `gzip`, an element with another parameter or a qvalue out of the RFC 9110 grammar is ignored, and a coding weighed below `identity` (when the field weighs it) loses to the file — and the sidecar is usable: a readable regular file in the jail, not empty, that is not a PHP source, judged like the file itself, and at least as new as the file (modification time, whole seconds). It keeps the file's `Content-Type`, adds `Content-Encoding` and has its own `Content-Length`; a sidecar that cannot be read whole (a read error, or a size other than the one it had when opened) falls back to the file. Every answer for a file with a usable sidecar, the file itself included, carries `Vary: Accept-Encoding`.

```php
public private(set) string $path
```

The jail directory, relative to the project root, as the constructor received it (`'statics'` by default). Read-only.

```php
public private(set) bool $precompressed
```

Whether `serve()` sends the pre-compressed sidecar of a file that the request accepts, instead of the file itself (`false` by default). Read-only.

```php
public private(set) int $maxMemory
```

Per-worker memory cache budget in bytes (`16_777_216` by default; `0` disables caching). Read-only.

```php
public private(set) int $maxFileSize
```

Maximum single representation size in bytes eligible for caching (`524_288` by default, clamped to `$maxMemory`; `0` disables caching). Read-only.

```php
public private(set) float $revalidate
```

Minimum interval in seconds between disk `lstat()` revalidations per cached entry (`0.0` by default — every cache hit validates against disk). Read-only.

```php
public string $base { get }
```

The absolute jail directory (the project path plus `path`), with a trailing slash. Read-only.

```php
public const array TYPES
```

Media type by lowercase extension (26 entries: CSS, JavaScript, JSON and source maps, HTML, SVG, the web manifest and the usual image, font, video, PDF and WebAssembly formats). Text types carry `charset=UTF-8`; JSON does not (RFC 8259 defines no charset parameter). An extension not listed is sent as `application/octet-stream`.

```php
public const array CODINGS
```

Content coding => sidecar suffix, in server preference order: `['br' => '.br', 'gzip' => '.gz']`. A tie between client weights goes to the coding listed first.

### Web\App\SPA

```php
public function __construct (
   string $path = 'statics',
   string $index = 'index.html',
   string $param = 'file',
   array $excludes = [],
   string $immutable = 'assets/',
   string $cache = 'public, max-age=3600',
   null|string $robots = null,
   array $aliases = [],
   bool $precompressed = false,
   int $maxMemory = 16_777_216,
   int $maxFileSize = 524_288,
   float $revalidate = 0.0
)
```

Invokable single-page-app handler for the root route and a catch-all param route (`/:file*`) — or for a prefix and the catch-all under it (`/admin`, `/admin/:file*`). Each argument is kept in the read-only property of the same name below; `path`, `precompressed`, `maxMemory`, `maxFileSize` and `revalidate` are read from its `Files`.

```php
public function __invoke (object $Request, object $Response): object
```

Answers one request. Reads the requested name from the `param` route param (empty on the root route) and serves the files of the build through `Files` — a name with an extension, a name under `.well-known/` or an extension-less regular file of the build — and the index to every other path. A refused or excluded name answers `404`, and so does a file name that is missing, unreadable or a PHP source; a fallback while the index is missing answers `503`. Returns the Response.

```php
public string $path { get }
```

Project directory (relative to the project root) holding the build — `'statics'` by default, read from `$Files->path`.

```php
public private(set) string $index
```

The document every client route falls back to (`'index.html'` by default), sent with `Cache-Control: no-cache` — also when requested by name. Missing, it makes every fallback answer `503` with the neutral body `Service Unavailable` and `Cache-Control: no-store`.

```php
public private(set) string $param
```

Route param carrying the requested path (`'file'` by default); empty on the root route.

```php
public private(set) array $excludes
```

First path segments (`['api']`) answered `404`, never the index — none by default. Exact, case-sensitive matches of the first segment, compared after decoding and normalization: `/%61pi/x` and `/./api/x` are excluded too, `/API/x` and `/apis/x` are not.

```php
public private(set) string $immutable
```

Path prefix of fingerprinted build output (`'assets/'` by default), relative to the build folder, sent with `Cache-Control: public, max-age=31536000, immutable`. `''` disables it.

```php
public private(set) string $cache
```

`Cache-Control` of every other served file (`'public, max-age=3600'` by default).

```php
public private(set) null|string $robots
```

Body of `/robots.txt`, sent as `text/plain; charset=UTF-8` with `Cache-Control: public, max-age=86400`. `null` (the default) serves the build's own file.

```php
public private(set) array $aliases
```

Requested name => served name (`['favicon.ico' => 'favicon.svg']`; none by default); the served file keeps its own media type.

```php
public bool $precompressed { get }
```

Whether the build's files and the index are answered with their pre-compressed sidecars (`<name>.br`, `<name>.gz`) when the request accepts them — `false` by default, read from `$Files->precompressed`. See [Pre-compressed assets](#pre-compressed-assets).

```php
public int $maxMemory { get }
```

Per-worker memory cache budget in bytes (`16_777_216` by default; `0` disables caching), read from `$Files->maxMemory`. See [In-memory asset cache](#in-memory-asset-cache).

```php
public int $maxFileSize { get }
```

Maximum single representation size in bytes eligible for caching (`524_288` by default), read from `$Files->maxFileSize`.

```php
public float $revalidate { get }
```

Disk `lstat()` revalidation interval in seconds (`0.0` by default — checks every hit), read from `$Files->revalidate`.

```php
public private(set) Files $Files
```

The jailed file server over `path` — the same `Files` routine `Statics` serves through.

### Web\App\Statics

```php
public function __construct (
   string $path = 'statics',
   string $param = 'file',
   string $cache = 'public, max-age=3600',
   bool $precompressed = false,
   int $maxMemory = 16_777_216,
   int $maxFileSize = 524_288,
   float $revalidate = 0.0
)
```

Invokable static-file handler for a catch-all param route (`/statics/:file*`). Each argument is kept in the read-only property of the same name below; `path`, `precompressed`, `maxMemory`, `maxFileSize` and `revalidate` are read from its `Files`.

```php
public function __invoke (object $Request, object $Response): object
```

Serves the file the `param` route param names through `Files` — inline, with the media type mapped from the file extension and the `cache` header — and answers `404` to a refused, missing or PHP-source name. The requested name is percent-decoded once (new in 1.1). Returns the Response.

```php
public string $path { get }
```

Project directory (relative to the project root) that jails the assets — `'statics'` by default, read from `$Files->path`.

```php
public private(set) string $param
```

Route param carrying the requested file (`'file'` by default).

```php
public private(set) string $cache
```

`Cache-Control` of every served asset (`'public, max-age=3600'` by default).

```php
public bool $precompressed { get }
```

Whether an asset is answered with its pre-compressed sidecar (`<name>.br`, `<name>.gz`) when the request accepts it — `false` by default, read from `$Files->precompressed`. See [Pre-compressed assets](#pre-compressed-assets).

```php
public int $maxMemory { get }
```

Per-worker memory cache budget in bytes (`16_777_216` by default; `0` disables caching), read from `$Files->maxMemory`. See [In-memory asset cache](#in-memory-asset-cache).

```php
public int $maxFileSize { get }
```

Maximum single representation size in bytes eligible for caching (`524_288` by default), read from `$Files->maxFileSize`.

```php
public float $revalidate { get }
```

Disk `lstat()` revalidation interval in seconds (`0.0` by default — checks every hit), read from `$Files->revalidate`.

```php
public private(set) Files $Files
```

The jailed file server over `path`.

### Web\App\Views

```php
public string $layout = 'layouts/main'
```

The default layout wrapping every render that declares no `@extends` — `views/layouts/main.template.php`. Empty disables it; a render's own `layout:` argument overrides it.

```php
public array $shared = []
```

Variables exported to every render, by name — what `share()` merges into.

```php
public function share (array $variables): self
```

Merges variables exported to every render (later values win).

```php
public function apply (Response $Response): void
```

Applies the layout + shared exports onto the Response View resource — called by `App->start()` on the first-request drain of each worker.
