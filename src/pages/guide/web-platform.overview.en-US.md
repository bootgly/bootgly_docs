# Web Platform

Build web applications — MVC sites and REST APIs — with Bootgly's opinionated Web platform. Controllers, resource routing, problem+json errors and view conventions over the native HTTP server. Zero dependencies, pure PHP.

> [!TIP]
> **The recommended shape for a full-stack web project** is a single-page app (React or Vue) for the interface over a Bootgly JSON API. One project serves both the API and the built app, with the history fallback of `Web\App\SPA`. The Cookbook builds it step by step: [Campaigns](/cookbook/web/campaigns/overview/) with React and [Publisher](/cookbook/web/publisher/overview/) with Vue. The MVC shell and its views below remain the tool for server-rendered sites.

## Set it up

The [canonical installer](/guide/getting-started/overview/) sets it up right away — every platform comes installed, with no question asked:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

## Your first web app

Create a project (interface **WPI**) with the wizard, then make its `.Project.php` boot a `Web\App`:

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\API\Projects\Project;
use Web\App;
use Web\App\Configs;


return new Project(
   name: 'Hello',
   exportable: true,
   boot: function (array $arguments = [], array $options = []): void
   {
      $App = new App(Mode: match (true) {
         isset($options['f']) => Modes::Foreground,
         default => Modes::Daemon
      });

      $App
         ->configure(new Configs(port: 8080, workers: 1))
         ->load(__DIR__ . '/router')
         ->start();
   }
);
```

Routes live in the standard router folder. Declare a full CRUD resource with one line:

```php
// router/routes/Hello.routes.php
use Web\App\Controllers;
use Web\App\Statics;

use Hello\Controllers\Posts;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   yield from Controllers::map($Router, '/posts', Posts::class);

   yield $Router->route('/statics/:file*', new Statics, GET);
};
```

And write the controller — a plural noun with single-word verb actions:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Web\App\Controller;


class Posts extends Controller
{
   public function list (Request $Request, Response $Response): Response
   {
      return $this->render('posts/list', ['Posts' => [/* ... */]]);
   }

   public function show (Request $Request, Response $Response): Response
   {
      $id = $this->Route->Params->id;

      return $this->render('posts/show', ['id' => $id]);
   }
}
```

Views render through the template engine, wrapped by the `views/layouts/main.template.php` layout. Start it:

```bash :toolbar="true";
php bootgly project Hello start
```

You get the shell for free: SecureHeaders, RequestId, BodyParser and CSRF on every route, sessions ready for the CSRF token, exception logs in `storage/logs/` and a fresh controller instance per request.

## A REST API

Swap the stack (no CSRF; a problem+json error boundary instead) and use the REST mapping:

```php
$App->configure(new Configs(
   port: 8090,
   Middlewares: [new SecureHeaders, new RequestId, new BodyParser, new Problems]
));
```

```php
// router/routes/Tasks.routes.php (excerpt)
yield from Routes::map($Router, '/tasks', Tasks::class, only: ['list', 'show']);
yield from Routes::map(
   $Router, '/tasks', Tasks::class,
   except: ['list', 'show'],
   middlewares: [new Authentication($JWTStrategy)]
);
```

Controllers throw problems instead of hand-rolling error JSON:

```php
throw new Problem(404, detail: "Task {$id} not found.");
```

```json
{"type":"about:blank","title":"Not Found","status":404,"detail":"Task 13 not found."}
```

Pagination comes from the core: `$Response->Database->paginate(Task::class)` reads `?page`/`?limit`/`?cursor` and sets the `X-Total-Count`/`Link` headers — a `Resource` transformer shapes the items.

## Try the demos

The platform ships complete exportable projects — a fresh kit imports them into `projects/Demo/` automatically — run:

```bash
php bootgly project Demo/Blog start    # MVC: posts CRUD + CSRF forms + SQLite  → :8080
php bootgly project Demo/Tasks start   # REST: JWT + problem+json + pagination → :8090
php bootgly project Demo/Chat start    # Realtime WS rooms (client page inside) → :8085
php bootgly project Demo/Site start    # Landing pages + layouts + statics      → :8088
php bootgly project Demo/Auth start    # Session/cookie auth scaffold + SQLite  → :8087
php bootgly project Demo/SPA start     # React + Vue Vite builds over a JSON API → :8092
```

Each is a compact reference: **Blog** for the full MVC loop (ORM models, migrations + seeds at boot, Session flash, masked CSRF tokens), **Tasks** for the REST shell, **Chat** for WebSocket Channels (open <http://localhost:8085> in two tabs — the WS server serves its own client page), **Site** for controller-dispatched pages without a database, **Auth** for session/cookie authentication — registration, e-mail verification, login with remember-me, password reset (see [Authentication](/guide/authentication/overview/)) — and **SPA** for single-page apps: the same task list in React and in Vue, each Vite build served by `Web\App\SPA` on its own prefix (`/react/`, `/vue/`) over one JSON API. Its start builds the frontends when a build is missing or older than its sources (Node.js and npm required; without them the start warns and each frontend answers `503` until it is built).

## Going deeper

- [Web](/manual/Web/overview/) — how the platform boots and how projects bind to it.
- [App](/manual/Web/App/overview/) — the MVC shell: App, Controller, Controllers, Statics, Views.
- [Static Files](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#static-files) — serving assets and downloads, browser caching and when a CDN belongs in front.
- [API](/manual/Web/API/overview/) — the REST shell: Action, Problem/Problems, Resource, Routes.
- Cookbook — build a full-stack SPA, the recommended shape: [Campaigns](/cookbook/web/campaigns/overview/) (React over a JSON API on PostgreSQL) and [Publisher](/cookbook/web/publisher/overview/) (Vue over a JSON API on MySQL). Then [Guestbook](/cookbook/web/guestbook/overview/), an MVC app on the App shell, [Contacts](/cookbook/web/contacts/overview/), a REST API on the API shell, [Shop](/cookbook/web/shop/overview/), a store on MySQL, and [Polls](/cookbook/web/polls/overview/), a voting app on PostgreSQL, step by step.
