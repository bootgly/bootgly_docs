# Views

On the Web side, a **view** is a project template rendered into an HTTP response. Views are
files of the same engine described in [Templates](/guide/templates/overview/) — `.template.php` files living
under your project `views/` directory — reached through the `View` response resource. On top of
plain rendering, the Web layer adds a **default layout** and **content negotiation**: one
payload served as JSON, XML or HTML depending on the request `Accept` header.

> [!NOTE]
> Everything in [Templates](/guide/templates/overview/) (`@extends`, `@section`, `@yield`, `@include`,
> `@component`, `@>>`, verbatim, the compilation cache and template-line error reporting)
> applies to `views/*.template.php` unchanged. This page is the Web-side wiring around it.

> [!TIP]
> Building a full-stack web app? Server-rendered templates fit sites and pages that need no client app. For an interactive app, the recommended way is a React or Vue single-page app over a Bootgly JSON API: see the Cookbook's [Campaigns](/cookbook/web/campaigns/overview/) (React) and [Publisher](/cookbook/web/publisher/overview/) (Vue).

## Render your first view

`render()` compiles and renders a view into the response body; chain `send()` to flush it:

```php
$Response->View->render('home')->send();
```

The name resolves to `views/home.template.php`. Pass data as the second argument — it becomes
local variables in the template:

```php
$Response->View->render('users/show', [
   'name' => 'Ada',
   'role' => 'admin'
])->send();
```

`send()` is shorthand for the common case — render one view and flush it, optionally overriding
the default layout in the same call:

```php
$Response->View->send('users/show', ['name' => 'Ada']);
$Response->View->send('fragment', ['name' => 'Ada'], layout: false);
```

The current route is always available inside the view as `$Route`.

## Sharing data across views

There are two scopes for shared template variables:

- **`export()` (per-request):** registers variables for later `render()` calls on the **current
  request** only — cleared automatically between requests by `View::clean()` so user, tenant, or
  CSRF values never leak to the next request on the worker:

```php
$Response->View
   ->export(['User' => $User, 'csrf' => $token])
   ->render('dashboard', ['stats' => $stats])
   ->send();
```

- **`share()` / `$shared` (worker-persistent)** :version="v1.7.0";: registers application-wide
  variables (site name, asset version, app metadata) once at worker boot. Unlike `export()`,
  `$shared` survives per-request `clean()` resets and is carried lazily into `$Response->defer()`
  forks (including when `Web\App\Views::share()` applies shared variables):

```php
// At worker startup / boot:
$Response->View->share(['site' => 'Bootgly', 'version' => '1.7']);

// Every request — including deferred routes — sees $site and $version:
$Response->View->send('dashboard', ['stats' => $stats]);
```

Merge precedence on key clashes is: **`'Route'`** → per-render **`$data`** → per-request
**`export()`** → worker-persistent **`share()`**.

## Layouts

Views compose through the engine's `@extends`/`@section`/`@yield` — a layout declares the
holes, a view fills them. The conventional home for shared templates:

```text
views/
├── layouts/
│   └── app.template.php
├── partials/
│   └── nav.template.php
└── dashboard.template.php
```

`views/layouts/app.template.php`:

```text
<!doctype html>
<title>@yield title;</title>
<body>
   @include partials/nav;
   @yield content;
</body>
```

### Default layout

Set a **default layout** and any view that does not declare its own `@extends` is wrapped in
it automatically — the view's whole output becomes the layout's `content` section:

```php
$Response->View->layout = 'layouts/app';

// dashboard.template.php has no @extends — it is wrapped in layouts/app
$Response->View->render('dashboard', ['stats' => $stats])->send();
```

> [!WARNING]
> The `View` resource is **persistent per worker**: `layout` survives across requests. Treat
> it as an application default — set it once at startup, not conditionally inside one route
> (that would leak to every later request on the worker). For per-route choices, use the
> per-render `layout:` argument below.

The default is opt-in (empty by default). Rules:

- A view with its own `@extends` ignores the default — explicit inheritance always wins.
- A view that declares `@section content:` fills `content` itself; only a view's *loose*
  output falls back into `content`.
- Override per render with the `layout:` argument on `render()` or `send()` — a name picks
  another layout, `false` renders bare:

```php
$Response->View->send('report', $data, layout: 'layouts/print');
$Response->View->send('fragment', $data, layout: false); // no layout
```

> [!IMPORTANT]
> **Upgrading to `v1.7.0`:** `$Response->View->layout` and `$Response->View->shared` are now
> carried lazily into `$Response->defer()` forks (for `'View'` and any custom-named `View`
> resource). Previously, a deferred route under a configured default layout (including
> `Web\App`'s default `layouts/main`) started with an empty layout and rendered bare. If a
> deferred route intentionally renders a bare HTML fragment (such as an HTMX partial), pass
> `layout: false` explicitly to `render()` or `send()`.

## Content negotiation

The `Negotiation` resource serves **one payload** in the representation the client asked for.
It reads the request `Accept` header (already parsed, q-sorted, by `Request::negotiate()`) and
picks among the offers — `application/json` and `application/xml` always, plus `text/html`
when you pass a `view`:

```php
$Response->Negotiation->send(
   ['id' => 7, 'name' => 'Ada'], // the single payload
   view: 'users/show'            // used only if HTML is selected
);
```

Same route, three clients:

```text
Accept: application/json  →  {"id":7,"name":"Ada"}
Accept: application/xml   →  <?xml version="1.0" encoding="UTF-8"?><response><id>7</id><name>Ada</name></response>
Accept: text/html         →  users/show rendered with ['id' => 7, 'name' => 'Ada']
```

For the HTML branch the payload becomes the view's data, so the array does double duty. Omit
`view` for an API-only endpoint (JSON/XML only).

Selection details:

- The most-preferred acceptable offer wins; `*/*`, `*` and `type/*` wildcards are honored.
  Types refused with `q=0` are never served (RFC 9110).
- **No `Accept` header** → JSON (the default representation) — keeps curl and health checks
  working.
- **`Accept` present but unsatisfiable** (e.g. `image/png`, everything refused with `q=0`, or
  `text/html` with no `view`) → `406 Not Acceptable`.
- Every negotiated response — the `406` included — carries `Vary: Accept`, so shared caches
  store each representation separately.

## XML representation

The `XML` resource is a dependency-free array→XML encoder (you can also use it directly via
`$Response->XML->send($data)`). The mapping:

- Root element `<response>`.
- Associative keys become elements; numeric/list keys become `<item>`.
- Scalars are text (XML-escaped); booleans render `true`/`false`; `null` is an empty element.
- Objects expose **only their public properties** (`json_encode` parity — private/protected
  state never reaches the output).
- Nesting past 64 levels truncates to an empty element, so reference cycles cannot crash the
  encoder.
- Keys are sanitized to valid XML names (invalid characters → `_`, a leading digit is
  prefixed with `_`).
- A non-empty string payload is treated as already-encoded XML and passed through untouched.

```php
$Response->XML->send(['tags' => ['php', 'web'], 'active' => true]);
// <?xml version="1.0" encoding="UTF-8"?><response><tags><item>php</item><item>web</item></tags><active>true</active></response>
```

## Security: the view whitelist

View names are validated at the sink before any file resolution — `render()` is
include-based, so a traversal would be remote code execution, not mere disclosure. Empty
names, null bytes, absolute paths and any character outside `[A-Za-z0-9_/-]` are rejected with
`403`, then the name is normalized and jailed (realpath-contained) to the `views/` directory:

```php
$Response->View->render('../../../etc/passwd')->send(); // 403 Forbidden
```

Keep view names static or drawn from a fixed allowlist — never interpolate raw user input into
a view name.

## Reference

```php
public function render (string $view, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response
```

Renders `views/{$view}.template.php` into the response body (not yet sent) and returns the
`Response`. `$data` is extracted as template variables; `$callback($content, $Throwable)` runs
after rendering. `$layout` overrides the default: `null` uses the configured default, a name
selects that layout, `false`/`''` renders bare. Invalid names return `403`; render failures are
reported and yield an empty body.

```php
public function send (mixed $view = null, null|array $data = null, null|Closure $callback = null, null|string|false $layout = null): Response
```

Renders and flushes in one call. A non-string `$view` returns `403`. `$layout` overrides the
configured default layout (`null` uses `$this->layout`, a name picks another layout, `false`/`''`
renders bare).

```php
public function export (array ...$variables): static
```

Registers per-request variables shared with every later `render()` on this response; cleared
automatically between requests by `clean()`. Returns `$this` for chaining.

```php
public function share (array ...$variables): static
```

Registers worker-persistent variables in `$this->shared`. Unlike `export()`, shared variables
survive per-request `clean()` resets and carry into `Response::defer()` forks. Later calls
overwrite earlier keys; precedence in `render()` is `'Route'` → `$data` → `export()` → `share()`.

```php
public array $shared = [];
```

Worker-persistent variables shared with every rendered view across requests and `Response::defer()`
forks.

```php
public string $layout = '';
```

Default layout applied to views without their own `@extends`. Empty disables it. The `View`
resource is persistent, so the value lives for the whole worker (and is carried into
`Response::defer()` forks) — set it at startup and use the `layout:` argument on `render()` or
`send()` for per-route overrides.

```php
public function send (mixed $payload = null, null|string $view = null): Response
```

`Negotiation` — serves `$payload` as JSON, XML or HTML based on the request `Accept` header.
`view` is the template used when HTML is selected (and enables HTML as an offer). No `Accept`
defaults to JSON; an unsatisfiable `Accept` returns `406`.

```php
public static function choose (array $accepted, array $offers): null|string
```

`Negotiation` — the pure matcher: given the client's q-sorted media types and the server's
offers, returns the first offer that satisfies a preference (honoring `*/*`, `*`, `type/*`), or
`null` when none match.

```php
public function send (mixed $body = null): Response
```

`XML` — sets `Content-Type: application/xml` and sends `$body` encoded as XML (a non-empty
string is treated as pre-encoded and passed through).
