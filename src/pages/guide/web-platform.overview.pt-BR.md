# Plataforma Web

Construa aplicações web — sites MVC e APIs REST — com a plataforma Web opinativa do Bootgly. Controllers, resource routing, erros problem+json e convenções de views sobre o servidor HTTP nativo. Zero dependências, PHP puro.

> [!TIP]
> **O formato recomendado para um projeto web full-stack** é um single-page app (React ou Vue) para a interface sobre uma API JSON do Bootgly. Um único projeto serve a API e o app já buildado, com o fallback de histórico do `Web\App\SPA`. O Cookbook constrói isso passo a passo: [Campaigns](/cookbook/web/campaigns/overview/) com React e [Publisher](/cookbook/web/publisher/overview/) com Vue. O shell MVC e as views abaixo continuam sendo a ferramenta para sites renderizados no servidor.

## Configure

O [instalador canônico](/guide/getting-started/overview/) já a configura de imediato — toda plataforma vem instalada, sem nenhuma pergunta:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

## Seu primeiro app web

Crie um projeto (interface **WPI**) com o wizard, e faça o `.Project.php` dele inicializar um `Web\App`:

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

Rotas vivem na pasta de router padrão. Declare um recurso CRUD completo com uma linha:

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

E escreva o controller — um substantivo plural com ações em verbos de uma palavra:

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

Views renderizam pelo template engine, envolvidas pelo layout `views/layouts/main.template.php`. Inicie:

```bash :toolbar="true";
php bootgly project Hello start
```

O shell vem de graça: SecureHeaders, RequestId, BodyParser e CSRF em toda rota, sessões prontas para o token CSRF, logs de exceção em `storage/logs/` e uma instância nova de controller por request.

## Uma API REST

Troque a stack (sem CSRF; uma fronteira de erros problem+json no lugar) e use o mapeamento REST:

```php
$App->configure(new Configs(
   port: 8090,
   Middlewares: [new SecureHeaders, new RequestId, new BodyParser, new Problems]
));
```

```php
// router/routes/Tasks.routes.php (trecho)
yield from Routes::map($Router, '/tasks', Tasks::class, only: ['list', 'show']);
yield from Routes::map(
   $Router, '/tasks', Tasks::class,
   except: ['list', 'show'],
   middlewares: [new Authentication($JWTStrategy)]
);
```

Controllers lançam problems em vez de montar JSON de erro na mão:

```php
throw new Problem(404, detail: "Task {$id} not found.");
```

```json
{"type":"about:blank","title":"Not Found","status":404,"detail":"Task 13 not found."}
```

A paginação vem do core: `$Response->Database->paginate(Task::class)` lê `?page`/`?limit`/`?cursor` e define os headers `X-Total-Count`/`Link` — um transformador `Resource` dá forma aos items.

## Experimente os demos

A plataforma inclui projetos exportáveis completos — um kit novo os importa em `projects/Demo/` automaticamente — execute:

```bash
php bootgly project Demo/Blog start    # MVC: CRUD de posts + forms CSRF + SQLite → :8080
php bootgly project Demo/Tasks start   # REST: JWT + problem+json + paginação    → :8090
php bootgly project Demo/Chat start    # Salas WS em tempo real (client incluso) → :8085
php bootgly project Demo/Site start    # Páginas de landing + layouts + estáticos → :8088
php bootgly project Demo/Auth start    # Auth por sessão/cookie + SQLite         → :8087
php bootgly project Demo/SPA start     # Builds Vite de React + Vue sobre uma API JSON → :8092
```

Cada um é uma referência compacta: **Blog** para o ciclo MVC completo (models do ORM, migrations + seeds no boot, flash de Session, tokens CSRF mascarados), **Tasks** para o shell REST, **Chat** para os Channels de WebSocket (abra <http://localhost:8085> em duas abas — o servidor WS serve a própria página do cliente), **Site** para páginas despachadas por controller sem banco, **Auth** para autenticação por sessão/cookie — cadastro, verificação de e-mail, login com remember-me, redefinição de senha (veja [Autenticação](/guide/authentication/overview/)) — e **SPA** para single-page apps: a mesma lista de tarefas em React e em Vue, cada build do Vite servido pelo `Web\App\SPA` no seu próprio prefixo (`/react/`, `/vue/`) sobre uma única API JSON. O start dele faz o build dos frontends quando um build falta ou é mais antigo que os fontes (Node.js e npm necessários; sem eles o start avisa e cada frontend responde `503` até ser buildado).

## Indo além

- [Web](/manual/Web/overview/) — como a plataforma inicializa e como projetos se vinculam a ela.
- [App](/manual/Web/App/overview/) — o shell MVC: App, Controller, Controllers, Statics, Views.
- [Arquivos Estáticos](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#arquivos-estáticos) — servir assets e downloads, cache no navegador e quando um CDN deve ficar na frente.
- [API](/manual/Web/API/overview/) — o shell REST: Action, Problem/Problems, Resource, Routes.
- Cookbook — construa um SPA full-stack, o formato recomendado: o [Campaigns](/cookbook/web/campaigns/overview/) (React sobre uma API JSON em PostgreSQL) e o [Publisher](/cookbook/web/publisher/overview/) (Vue sobre uma API JSON em MySQL). Depois, o [Guestbook](/cookbook/web/guestbook/overview/), um app MVC no shell App, o [Contacts](/cookbook/web/contacts/overview/), uma API REST no shell API, o [Shop](/cookbook/web/shop/overview/), uma loja em MySQL, e o [Polls](/cookbook/web/polls/overview/), um app de votação em PostgreSQL, passo a passo.
