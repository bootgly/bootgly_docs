# Build a Web SPA with Vue

Build **Publisher**, a planner for social media posts: a paginated list with a search box and a tab per status (drafts, scheduled, published) showing how many posts each holds, a form to write a post for a channel and pick when it goes out, and the same form to edit or delete it. The interface is a **Vue** single-page app built with **Vite** and styled with **Vuetify**, the Material Design component framework for Vue; the data comes from a **JSON API** that Bootgly serves from **MySQL** — and the same Bootgly project serves the built app too, on one port, with the history fallback that lets every client-side URL be reloaded or shared.

> [!TIP]
> **This is the recommended way to build a full-stack web project with Bootgly**: a single-page app (React or Vue) for the interface, a Bootgly JSON API for the data, one Bootgly project serving both. The server-side templates of the [Guestbook](/cookbook/web/guestbook/overview/), [Shop](/cookbook/web/shop/overview/) and [Polls](/cookbook/web/polls/overview/) pages still work, and fit pages without a client app — but a new full-stack project starts here, or on the [React](/cookbook/web/campaigns/overview/) page.

You will write 29 short files (about an hour) and learn how a `Web\App` serves a JSON API with problem+json errors, how a migration, a seeder and an ORM model prepare MySQL, how the ORM paginates a filtered, searched selection with the REST headers, how the Query Builder counts rows per status with `GROUP BY`, how an API resource shapes the JSON, how `RateLimit` guards the writes, how `Web\App\SPA` serves a Vite build with a history fallback, how the Vite dev server proxies the API while you code, how CORS lets a frontend on another origin call it, and how a project is tested with `bootgly test`.

```text
$ curl -s -i -X POST http://localhost:8094/api/posts -H 'Content-Type: application/json' \
     -d '{"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}' | grep -E "^HTTP|^\{"
HTTP/1.1 201 Created
{"data":{"id":6,"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}}
$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8094/posts/6
200 text/html; charset=UTF-8
```

<d-block-stepper>
  <d-block-step title="Install Bootgly and Node.js">

One command installs Bootgly on Linux (or WSL2): it checks for **git** and **PHP 8.4+** (with the extensions Bootgly's built-ins use), offers to install what is missing through your package manager and clones the Bootgly Kit into `./bootgly.kit`. `--no-wizard` skips the interactive project wizard — a later step creates the project with an explicit command instead.

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash -s -- --no-wizard
cd bootgly.kit
```

The interface is built with **Node.js 22.12 or newer** and **npm** — Vite needs them (it still accepts 20.19, a line past its end of life); Bootgly itself does not. Check what you have:

```bash :toolbar="true";
node --version && npm --version
```

No Node.js, or an older one? Install the current LTS release from [nodejs.org](https://nodejs.org/en/download) (its page gives the command for your system, `nvm` included). Node.js only builds the interface: the server that runs it is Bootgly.

> [!TIP]
> The installer also asks whether to install the `bootgly` command globally — either answer is fine, every page here uses `php bootgly …`. Already have a kit? The installer resumes the one it finds at `./bootgly.kit` and offers to move it to the current release — accept it, this page assumes 1.4.10 or newer — then `cd` into it and go to the next step. Every command below runs from the kit directory as `php bootgly …` — if you installed the CLI globally (`php bootgly setup`), `bootgly …` works too. The [Getting started](/guide/getting-started/overview/) guide explains the installer and the kit layout.

  </d-block-step>

  <d-block-step title="Start MySQL">

The API needs a MySQL server. The quickest one is the official image in a container — a database `publisher` with a user `publisher`, password `secret`, on the default port:

```bash :toolbar="true";
docker run --name publisher-mysql -e MYSQL_ROOT_PASSWORD=secret -e MYSQL_DATABASE=publisher -e MYSQL_USER=publisher -e MYSQL_PASSWORD=secret -p 127.0.0.1:3306:3306 -d mysql:8
```

MySQL takes a few seconds to initialize on its first start. This loop returns as soon as the server accepts connections — run it before going on, or the project would try to migrate a database that is not there yet. It is quiet while MySQL initializes; if it keeps printing errors for more than a minute, the container did not start (`docker ps -a`, `docker logs publisher-mysql` — a MySQL already on port 3306 is the usual reason):

```bash :toolbar="true";
until docker exec -e MYSQL_PWD=secret publisher-mysql mysqladmin ping -h 127.0.0.1 -u publisher --silent; do sleep 1; done
```

> [!NOTE]
> Docker runs the database only (on Linux, your user must be in the `docker` group, or prefix the two commands with `sudo`). Already have a MySQL server? Skip the container and point the project at it with environment variables when you start it: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASS` — the database config you write in a moment reads them. Bootgly's MySQL driver is native: it speaks the wire protocol itself (`caching_sha2_password` included), so no `mysqli` or PDO extension is needed.

  </d-block-step>

  <d-block-step title="Create the project">

Create a **WPI** (web) project named `Publisher` on the **Web** platform, on port 8094. On the first run this also sets the platform up (its git submodule and the shipped examples — `Demo/SPA` serves a React and a Vue build side by side), so it takes a moment:

```bash :toolbar="true";
php bootgly projects create Publisher --platform=web --interfaces=WPI --port=8094 --yes
```

The project lands in `projects/Publisher/` as a git repository of its own (the scaffold becomes its first commit once git knows your name and e-mail) — `Publisher.Project.php` (the signature), a `router/` with a welcome route set, `schedule.php` and `tests/`. You will replace the signature and the router manifest, add a `Publisher.routes.php` route set (delete `Welcome.routes.php` if you like) and put the Vue app in `client/`; the next step creates every folder in one go. Everything goes inside `projects/Publisher/`.

  </d-block-step>

  <d-block-step title="Create the folders">

Every folder the next steps write into, in one command — from here on you only create files and paste their content. Run it from the kit directory (`mkdir -p` leaves the folders the scaffold already created alone):

```bash :toolbar="true";
mkdir -p projects/Publisher/Controllers \
   projects/Publisher/Models \
   projects/Publisher/Resources \
   projects/Publisher/configs/database \
   projects/Publisher/database/migrations \
   projects/Publisher/database/seeders \
   projects/Publisher/router/routes \
   projects/Publisher/tests/project \
   projects/Publisher/client/public \
   projects/Publisher/client/src/views
```

`client/` holds the Vue sources; `vite build` writes the finished app into `statics/`, the folder Bootgly serves — you never edit that one by hand.

  </d-block-step>

  <d-block-step title="Write the project signature">

Replace the scaffolded `Publisher.Project.php`. Its `boot` function migrates and seeds MySQL before the server forks, then starts a `Web\App` with the **API stack**: no CSRF — the app sends JSON from its own origin, never a form — and `Problems` as the error boundary that turns any thrown `Problem` into `application/problem+json`. Two details belong to the SPA: the Content-Security-Policy lets the styles Vuetify injects at runtime through, and a `CORS` middleware joins the stack only when `CORS_ORIGINS` names the origins of a frontend served elsewhere (a later step uses it):

**File** `projects/Publisher/Publisher.Project.php`

```php :filename="projects/Publisher/Publisher.Project.php";
<?php

use Bootgly\ADI\Databases\SQL;
use Bootgly\ADI\Databases\SQL\Schema\Runner as Migrations;
use Bootgly\ADI\Databases\SQL\Seed\Runner as Seeds;
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\API\Environment\Configs\DatabaseConfig;
use Bootgly\API\Projects\Project;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\BodyParser;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RequestId;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\SecureHeaders;
use Web\API\Problems;
use Web\App;
use Web\App\Configs;


return new Project(
   // # Project Metadata
   name: 'Publisher',
   description: 'Publisher — a social post planner: a Vue + Vuetify single-page app over a JSON API on MySQL',
   version: '1.0.0',
   author: 'Cookbook',
   exportable: true,

   // # Project Boot Function
   boot: function (array $arguments = [], array $options = []): void
   {
      // @ Migrate + seed MySQL before the fork — on the connection settings the Database
      //   response resource reads too: configs/database/ (DB_HOST, DB_PORT, DB_NAME, …)
      $Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());
      new Migrations($Database, __DIR__ . '/database/migrations', __DIR__ . '/database/publisher.migrations.lock')->up();
      new Seeds($Database, __DIR__ . '/database/seeders', __DIR__ . '/database/publisher.seeders.lock')->run();

      // ! The API stack: no CSRF (the SPA sends JSON, never a form), Problems as the
      //   problem+json error boundary. The CSP allows the inline styles Vuetify injects.
      $Middlewares = [
         new SecureHeaders(contentSecurityPolicy: "default-src 'self'; style-src 'self' 'unsafe-inline'"),
         new RequestId,
         new BodyParser,
         new Problems
      ];
      // ? A frontend served from another origin (CORS_ORIGINS=http://localhost:5173,…)
      if (getenv('CORS_ORIGINS')) {
         $Middlewares[] = new CORS(origins: explode(',', getenv('CORS_ORIGINS')));
      }

      $App = new App(Mode: match (true) {
         isset($options['f']) => Modes::Foreground,
         isset($options['i']) => Modes::Interactive,
         isset($options['m']) => Modes::Monitor,
         default => Modes::Daemon
      });

      $App
         ->configure(new Configs(
            port: getenv('PORT') ? (int) getenv('PORT') : 8094,
            // ! Two workers — each one keeps its own pool of MySQL connections
            workers: 2,
            Middlewares: $Middlewares
         ))
         ->load(__DIR__ . '/router')
         ->start();
   }
);
```

`Modes::Daemon` detaches the server from your terminal (`php bootgly project Publisher stop` stops it); `-f` keeps it in the foreground with the logs in front of you.

  </d-block-step>

  <d-block-step title="Configure the database">

The `database` scope declares the MySQL connection — read by the boot function for the migrations and by the `Database` response resource for every request — each value bound to an environment variable with the container's credentials as defaults. The `Secure` node binds the TLS mode: the driver's default, `prefer`, encrypts the connection to the container's self-signed certificate without verifying it; on a real server, `DB_SSLMODE=verify-full` with `DB_SSLCAFILE` makes it strict:

**File** `projects/Publisher/configs/database/database.Config.php`

```php :filename="projects/Publisher/configs/database/database.Config.php";
<?php

use Bootgly\API\Environment\Configs\Config;
use Bootgly\API\Environment\Configs\Config\Types;


return new Config(scope: 'database')
   ->Enabled->bind(key: 'DB_ENABLED', default: true, cast: Types::Boolean)
   ->Default->bind(key: 'DB_CONNECTION', default: 'mysql')
   ->Connections
      ->MySQL
         ->Driver->bind(key: '', default: 'mysql')
         ->Host->bind(key: 'DB_HOST', default: '127.0.0.1')
         ->Port->bind(key: 'DB_PORT', default: 3306, cast: Types::Integer)
         ->Database->bind(key: 'DB_NAME', default: 'publisher')
         ->Username->bind(key: 'DB_USER', default: 'publisher')
         ->Password->bind(key: 'DB_PASS', default: 'secret')
         ->Secure
            ->Mode->bind(key: 'DB_SSLMODE', default: 'prefer')
            ->CAFile->bind(key: 'DB_SSLCAFILE', default: '')
            ->up()
         ->up()
      ->up();
```

  </d-block-step>

  <d-block-step title="Write the migration and the seeder">

One table. `scheduled_at` is a `TIMESTAMP` that may be empty — `nullable` — because a draft has no date yet; on MySQL it holds dates from 1970 to 2038-01-19:

**File** `projects/Publisher/database/migrations/20261208000000_create_posts.php`

```php :filename="projects/Publisher/database/migrations/20261208000000_create_posts.php";
<?php

use Bootgly\ADI\Databases\SQL\Schema\Auxiliaries\Keys;
use Bootgly\ADI\Databases\SQL\Schema\Auxiliaries\Types;
use Bootgly\ADI\Databases\SQL\Schema\Blueprint;
use Bootgly\ADI\Databases\SQL\Schema\Migrating;
use Bootgly\ADI\Databases\SQL\Schema\Migration;


return new Migration(
   Up: function (Migrating $Schema) {
      return $Schema->create('posts', function (Blueprint $Table): void {
         $Table->add('id', Types::BigInteger)
            ->generate()
            ->constrain(Keys::Primary);
         $Table->add('channel', Types::String)
            ->limit(20);
         $Table->add('caption', Types::String)
            ->limit(500);
         $Table->add('status', Types::String)
            ->limit(10);
         // ! When the post goes out — empty (NULL) for a draft
         $Table->add('scheduled_at', Types::Timestamp)->nullable = true;
      });
   },
   Down: function (Migrating $Schema) {
      return $Schema->drop('posts');
   }
);
```

The seeder writes five posts across the three states, so the list has content from the first request. Seeders run on **every** start — the runner keeps no ledger of applied seeders — which is why the `INSERT` is an `upsert()` on the id (`ON DUPLICATE KEY UPDATE` on MySQL): a restart rewrites the five sample posts (an edit you made to them goes back) and leaves the ones you create alone, from id 6 on:

**File** `projects/Publisher/database/seeders/posts.php`

```php :filename="projects/Publisher/database/seeders/posts.php";
<?php

use Bootgly\ADI\Databases\SQL;
use Bootgly\ADI\Databases\SQL\Builder\Identifier;
use Bootgly\ADI\Databases\SQL\Seed;
use Bootgly\ADI\Databases\SQL\Seed\Seeder;


return new Seeder(
   Run: function (SQL $Database, Seed $Seed): array {
      // : Five posts across the three states — `upsert(id)` makes the seeder safe to run
      //   again (ON DUPLICATE KEY UPDATE on MySQL)
      return [
         $Database->table(new Identifier('posts'))
            ->insert()
            ->set(new Identifier('id'), 1, 2, 3, 4, 5)
            ->set(new Identifier('channel'), 'instagram', 'linkedin', 'youtube', 'facebook', 'instagram')
            ->set(
               new Identifier('caption'),
               'Behind the scenes of our winter collection shoot ❄️',
               'We are hiring: three backend engineers who love PHP.',
               'New video: how we cut our page load time in half.',
               'Thank you for 10k followers!',
               'Sneak peek of next week\'s launch — stay tuned.'
            )
            ->set(new Identifier('status'), 'published', 'scheduled', 'scheduled', 'published', 'draft')
            ->set(
               new Identifier('scheduled_at'),
               '2026-12-01 09:00:00',
               '2026-12-15 14:30:00',
               '2026-12-18 18:00:00',
               '2026-11-28 12:00:00',
               null
            )
            ->upsert(new Identifier('id')),
      ];
   }
);
```

  </d-block-step>

  <d-block-step title="Write the model">

An ORM model is a plain class with attributes: `#[Table]` names the table, `#[Key]` the generated primary key and `#[Column]` maps a property — with the column name when it differs, as `scheduled_at` → `scheduled`. A MySQL `TIMESTAMP` hydrates as a `DateTimeImmutable`, `NULL` as `null`:

**File** `projects/Publisher/Models/Post.php`

```php :filename="projects/Publisher/Models/Post.php";
<?php

namespace Publisher\Models;


use DateTimeImmutable;

use Bootgly\ADI\Databases\SQL\Model\Column;
use Bootgly\ADI\Databases\SQL\Model\Key;
use Bootgly\ADI\Databases\SQL\Model\Table;


#[Table('posts')]
class Post
{
   // * Data
   #[Key]
   public null|int $id = null;

   #[Column]
   public string $channel = '';

   #[Column]
   public string $caption = '';

   #[Column]
   public string $status = 'draft';

   // ! TIMESTAMP — hydrates as a DateTimeImmutable; null for a draft
   #[Column('scheduled_at', nullable: true)]
   public null|DateTimeImmutable $scheduled = null;
}
```

The queries name tables and columns as cases of string-backed enums — the ORM's selection and the Query Builder both take them, and a typo becomes a PHP error at the call instead of an SQL error at runtime. One enum for the columns the controller filters, searches and orders by, one for the table and one for the alias of the count, which is also the key of each result row:

**File** `projects/Publisher/Models/Columns.php`

```php :filename="projects/Publisher/Models/Columns.php";
<?php

namespace Publisher\Models;


/**
 * The columns the queries name — the names the application knows, as enum cases.
 */
enum Columns: string
{
   case Id = 'id';
   case Caption = 'caption';
   case Status = 'status';
   case Scheduled = 'scheduled_at';
}
```

**File** `projects/Publisher/Models/Tables.php`

```php :filename="projects/Publisher/Models/Tables.php";
<?php

namespace Publisher\Models;


/**
 * The tables the Query Builder reads.
 */
enum Tables: string
{
   case Posts = 'posts';
}
```

**File** `projects/Publisher/Models/Totals.php`

```php :filename="projects/Publisher/Models/Totals.php";
<?php

namespace Publisher\Models;


/**
 * The alias of the count per status — the key each result row carries.
 */
enum Totals: string
{
   case Posts = 'posts';
}
```

`namespace Publisher\Models;` mirrors the folder — that is how Bootgly autoloads your classes.

  </d-block-step>

  <d-block-step title="Write the resource">

A resource is the API's view of the data: `Web\API\Resource` asks for one method, `transform()`, and gives `collect()` for a list and `paginate()` for a page. The model is how the database sees a post; the resource is what leaves the server — its date as `2026-12-24T09:30`, the value an `<input type="datetime-local">` gives and takes. `FORMAT` lives here, and the controller parses the dates it receives with the same constant:

**File** `projects/Publisher/Resources/Detail.php`

```php :filename="projects/Publisher/Resources/Detail.php";
<?php

namespace Publisher\Resources;


use Publisher\Models\Post;
use Web\API\Resource;


/**
 * A post as the API shows it — its date in the format an `<input type="datetime-local">` uses.
 */
class Detail extends Resource
{
   // * Config
   /** The date-time format of the API. */
   public const string FORMAT = 'Y-m-d\TH:i';


   /**
    * @param Post $Entity
    *
    * @return array<string,mixed>
    */
   public function transform (object|array $Entity): array
   {
      /** @var Post $Entity */
      return [
         'id' => $Entity->id,
         'channel' => $Entity->channel,
         'caption' => $Entity->caption,
         'status' => $Entity->status,
         'scheduled' => $Entity->scheduled?->format(self::FORMAT)
      ];
   }
}
```

  </d-block-step>

  <d-block-step title="Write the controller">

One controller, one action per endpoint, and no SQL written by hand. `list` builds an ORM selection — ordered by date, drafts (no date) first; narrowed to one status by `filter()` when the request carries `?status=`; narrowed by caption with `match(…, Matches::Insensitive)` when it carries `?search=` — and hands it to `$Response->Database->paginate()`, which reads `?page=` and `?limit=`, runs the page and its `COUNT`, sets the `X-Total-Count` and `Link` headers and returns the envelope: `items`, `page`, `pages`, `limit`, `total`. The resource's `paginate()` shapes the items and keeps the rest. Beside the page, the Query Builder counts the posts of each status for the same search — `select()`, `count()`, `group()` — so each tab shows its number. A `LIKE` pattern treats `%` and `_` as wildcards, so the search escapes them first: typing `50%` finds "50%", not every caption with a 50. `create` and `update` share `fill()`: it validates with the core `Validation`, copies what was sent into the post and throws a `422` problem carrying the messages, which the Vue form shows under each field; a post that goes out without a date is refused the same way, and so are a field sent blank (an empty `scheduled` clears the date instead) and a date outside 1970-01-02 to 2038-01-18 — a day inside what MySQL's `TIMESTAMP` holds, so it fits in any session time zone. Every write is hydrated: in a route, `$Response->Database->await()` hands a failed operation back, and `hydrate()` is what throws it — so a write the database refuses never answers `200` or `204`. `create` saves a new post — on MySQL the hydrated save writes the generated id back into the entity, so the `201` answer carries it:

**File** `projects/Publisher/Controllers/Posts.php`

```php :filename="projects/Publisher/Controllers/Posts.php";
<?php

namespace Publisher\Controllers;


use function addcslashes;
use function array_fill_keys;
use function array_intersect_key;
use function array_key_exists;
use function array_keys;
use function array_unique;
use function in_array;
use function is_string;
use function trim;
use DateTimeImmutable;

use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Matches;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Orders;
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Date;
use Bootgly\ADI\Validators\In;
use Bootgly\ADI\Validators\Length;
use Bootgly\ADI\Validators\Required;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Publisher\Models\Columns;
use Publisher\Models\Post;
use Publisher\Models\Tables;
use Publisher\Models\Totals;
use Publisher\Resources\Detail;
use Web\API\Problem;
use Web\App\Controller;


class Posts extends Controller
{
   // * Config
   public const array CHANNELS = ['instagram', 'facebook', 'linkedin', 'youtube', 'tiktok'];
   public const array STATUSES = ['draft', 'scheduled', 'published'];
   public const string EARLIEST = '1970-01-02 00:00';
   public const string LATEST = '2038-01-18 00:00';


   public function list (Request $Request, Response $Response): Response
   {
      // ! `?status=` picks a tab, `?search=` narrows by caption (case-insensitive, `%` and `_` taken literally)
      $status = $Request->queries['status'] ?? null;
      $status = in_array($status, self::STATUSES, true) ? $status : null;
      $search = $Request->queries['search'] ?? '';
      $search = is_string($search) ? trim($search) : '';
      $escaped = addcslashes($search, '\\%_');
      $pattern = "%{$escaped}%";

      // @ One page of posts through the ORM — soonest first, drafts (no date) on top
      $Posts = $Response->Database->map(Post::class);
      $Selection = $Posts->select()
         ->order(Orders::Asc, Columns::Scheduled)
         ->order(Orders::Asc, Columns::Id);
      if ($status !== null) {
         $Selection->filter(Columns::Status, Operators::Equal, $status);
      }
      if ($search !== '') {
         $Selection->match(Columns::Caption, $pattern, Matches::Insensitive);
      }

      //   `paginate()` reads `?page=` and `?limit=`, sets `X-Total-Count` and `Link`, and
      //   returns the envelope: items, page, pages, limit, total
      $body = new Detail()->paginate($Response->Database->paginate($Posts, $Selection));

      // @ How many posts each tab holds, for the same search — COUNT(*) … GROUP BY status
      $Counting = $Response->Database->table(Tables::Posts)
         ->select(Columns::Status)
         ->count(Totals::Posts)
         ->group(Columns::Status);
      if ($search !== '') {
         $Counting->match(Columns::Caption, $pattern, Matches::Insensitive);
      }

      $body['counts'] = array_fill_keys(self::STATUSES, 0);
      foreach ($Response->Database->fetch($Counting)->rows as $row) {
         $body['counts'][$row['status']] = (int) $row[Totals::Posts->value];
      }

      return $Response->JSON->send($body);
   }

   public function show (Request $Request, Response $Response): Response
   {
      return $Response->JSON->send(['data' => new Detail()->transform($this->find($Response))]);
   }

   public function create (Request $Request, Response $Response): Response
   {
      $Post = $this->fill(new Post, $Request->fields, partial: false);

      // @ INSERT — hydrating the save writes the new id (MySQL's insert id) into the entity
      $Posts = $Response->Database->map(Post::class);
      $Post = $Posts->hydrate($Response->Database->await($Posts->save($Post)))->entity ?? $Post;

      // : 201 Created
      $Response->code(201);

      return $Response->JSON->send(['data' => new Detail()->transform($Post)]);
   }

   public function update (Request $Request, Response $Response): Response
   {
      // @ Partial update — only the fields sent change
      $Post = $this->fill($this->find($Response), $Request->fields, partial: true);

      // @ UPDATE — in a route `await()` hands a failed write back; `hydrate()` throws it
      $Posts = $Response->Database->map(Post::class);
      $Posts->hydrate($Response->Database->await($Posts->save($Post)));

      return $Response->JSON->send(['data' => new Detail()->transform($Post)]);
   }

   public function delete (Request $Request, Response $Response): Response
   {
      $Post = $this->find($Response);

      $Posts = $Response->Database->map(Post::class);
      $Posts->hydrate($Response->Database->await($Posts->delete($Post)));

      // : 204 No Content
      return $Response(code: 204);
   }

   // ---

   /**
    * Find the routed post (`:id`) — a 404 problem when it does not exist.
    */
   private function find (Response $Response): Post
   {
      $id = (int) $this->Route->Params->id;
      $Posts = $Response->Database->map(Post::class);

      /** @var null|Post $Post */
      $Post = $Posts->hydrate($Response->Database->await($Posts->find($id)))->entity;

      // ?
      if ($Post === null) {
         throw new Problem(404, detail: "Post {$id} not found.");
      }

      // :
      return $Post;
   }

   /**
    * Validate a payload and copy it into the post — a 422 problem carrying the errors on failure.
    *
    * @param array<string,mixed> $fields
    * @param bool $partial Whether absent fields are allowed (an update).
    */
   private function fill (Post $Post, array $fields, bool $partial): Post
   {
      // ! Only the fields this API knows
      $fields = array_intersect_key($fields, ['channel' => 0, 'caption' => 0, 'status' => 0, 'scheduled' => 0]);
      // ! Trim a caption sent as text — anything else fails `Length`, an empty list fails `Required`
      if (isset($fields['caption']) && is_string($fields['caption'])) {
         $fields['caption'] = trim($fields['caption']);
      }

      $rules = [
         'channel' => [new In(self::CHANNELS)],
         'caption' => [new Length(maximum: 500)],
         'status' => [new In(self::STATUSES)],
         'scheduled' => [new Date(Detail::FORMAT, message: '{field} must be a date and time like 2026-12-24T09:30.')]
      ];
      // ! A new post needs its channel, caption and status; one sent may never be blank
      //   (an empty `scheduled` is allowed: it clears the date)
      $required = $partial ? [] : ['channel', 'caption', 'status'];
      foreach (array_unique([...$required, ...array_keys($fields)]) as $field) {
         if ($field !== 'scheduled') {
            $rules[$field][] = new Required;
         }
      }

      $Validation = new Validation(source: $fields, rules: $rules);

      // ?
      if ($Validation->valid === false) {
         throw new Problem(422, detail: 'The post is invalid.', extensions: ['errors' => $Validation->errors]);
      }

      // @ Copy what was sent — an empty `scheduled` clears the date
      $Post->channel = $fields['channel'] ?? $Post->channel;
      $Post->caption = $fields['caption'] ?? $Post->caption;
      $Post->status = $fields['status'] ?? $Post->status;
      if (isset($fields['scheduled']) && $fields['scheduled'] !== '') {
         $Post->scheduled = DateTimeImmutable::createFromFormat(Detail::FORMAT, $fields['scheduled']) ?: null;
      }
      else if (array_key_exists('scheduled', $fields)) {
         $Post->scheduled = null;
      }

      // ? MySQL's TIMESTAMP holds 1970 to 2038-01-19 UTC — a day short of each end keeps
      //   every session time zone inside it
      if ($Post->scheduled !== null && ($Post->scheduled < new DateTimeImmutable(self::EARLIEST) || $Post->scheduled > new DateTimeImmutable(self::LATEST))) {
         throw new Problem(422, detail: 'The post is invalid.', extensions: [
            'errors' => ['scheduled' => ['scheduled must fall between 1970-01-02 and 2038-01-18.']]
         ]);
      }

      // ? A post that goes out needs a date
      if ($Post->status !== 'draft' && $Post->scheduled === null) {
         throw new Problem(422, detail: 'The post is invalid.', extensions: [
            'errors' => ['scheduled' => ['scheduled is required unless the post is a draft.']]
         ]);
      }

      // :
      return $Post;
   }
}
```

A fresh controller instance is built per request; `$this->Route->Params->id` reads the matched route live.

  </d-block-step>

  <d-block-step title="Write the routes">

The router manifest names the active route sets:

**File** `projects/Publisher/router/router.index.php`

```php :filename="projects/Publisher/router/router.index.php";
<?php

return [
   'Publisher'
];
```

The route set is the whole shape of a Bootgly SPA, in three blocks and in this order. **The API first**: `Routes::map()` expands the five REST routes under `/api/posts` (`:id` only matches digits) — in two declarations, so the writes carry a middleware the reads do not: `RateLimit` lets one client address make 30 writes a minute, counted in shared memory across every worker, answers `429` with `Retry-After` past that, and tells the client where it stands in `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. **Then a guard**: any other `/api` path answers a `404` problem — a mistyped endpoint must never get the app's HTML, its client could not parse it. **The interface last**: `Web\App\SPA` on `/` and on a catch-all. It serves a real file of the build (`/assets/index-….js`, `/favicon.svg`) as itself and answers every other path — a client-side route such as `/posts/2` — with `index.html`, the **history fallback**: Vue Router reads the URL and renders the page. A name with an extension that is not in the build (`/assets/missing.js`, `/wp-login.php`) and a dotfile answer `404`, never the HTML. `ETag` lets a browser revalidate any of them with a `304`:

**File** `projects/Publisher/router/routes/Publisher.routes.php`

```php :filename="projects/Publisher/router/routes/Publisher.routes.php";
<?php

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;
use Web\API\Problem;
use Web\API\Routes;
use Web\App\SPA;

use Publisher\Controllers\Posts;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   // * API — GET/POST /api/posts, GET/PATCH/PUT/DELETE /api/posts/:id
   //   Reads are free; writes share one limit per client address, counted across every worker
   $Writes = new RateLimit(limit: 30, window: 60);

   yield from Routes::map($Router, '/api/posts', Posts::class, only: ['list', 'show']);
   yield from Routes::map($Router, '/api/posts', Posts::class, except: ['list', 'show'], middlewares: [$Writes]);

   // ! Any other /api path is a problem+json 404 — never the SPA's index.html
   $Unknown = function (Request $Request, Response $Response) {
      throw new Problem(404, detail: 'No API route matches this path.');
   };
   yield $Router->route('/api', $Unknown);
   yield $Router->route('/api/:path*', $Unknown);

   // * Interface — the Vue build in statics/: its files, and index.html for every client route
   $SPA = new SPA(excludes: ['api']);

   yield $Router->route('/', $SPA, [GET, HEAD], middlewares: [new ETag]);
   yield $Router->route('/:file*', $SPA, [GET, HEAD], middlewares: [new ETag]);
};
```

`SPA` serves `statics/` by default; `excludes: ['api']` keeps `/api/...` out of the fallback even if a route above is removed.

  </d-block-step>

  <d-block-step title="Run the API">

Start the server from the kit directory — the boot function migrates and seeds the database first:

```bash :toolbar="true";
php bootgly project Publisher start
```

Port 8094 already taken? `PORT=8095 php bootgly project Publisher start` — the boot function reads `PORT`; use that port in the commands below too, and in the `server.proxy` target of `client/vite.config.js`. MySQL somewhere else? `DB_HOST=… DB_PORT=… php bootgly project Publisher start`. The server is detached: `php bootgly project Publisher logs -f` follows its log in a second terminal.

The API works before there is any interface — list the scheduled posts, schedule one, search the captions for `our`, one post per page, send an invalid one, ask to schedule a post that has no date, then ask for the app itself:

```bash :toolbar="true";
curl -s "http://localhost:8094/api/posts?status=scheduled"; echo
curl -s -i -X POST http://localhost:8094/api/posts -H 'Content-Type: application/json' -d '{"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}' | grep -E "^HTTP|^X-RateLimit-(Limit|Remaining)|^\{"
curl -s -i "http://localhost:8094/api/posts?search=OUR&limit=1" | grep -E "^HTTP|^X-Total-Count|^Link|^\{"
curl -s -X POST http://localhost:8094/api/posts -H 'Content-Type: application/json' -d '{"channel":"myspace","caption":"","status":"scheduled","scheduled":"tomorrow"}'; echo
curl -s -X PATCH http://localhost:8094/api/posts/5 -H 'Content-Type: application/json' -d '{"status":"scheduled"}'; echo
curl -s -i http://localhost:8094/ | grep -E "^HTTP|^Service"
```

```text
{"items":[{"id":2,"channel":"linkedin","caption":"We are hiring: three backend engineers who love PHP.","status":"scheduled","scheduled":"2026-12-15T14:30"},{"id":3,"channel":"youtube","caption":"New video: how we cut our page load time in half.","status":"scheduled","scheduled":"2026-12-18T18:00"}],"page":1,"pages":1,"limit":10,"total":2,"counts":{"draft":1,"scheduled":2,"published":2}}
HTTP/1.1 201 Created
X-RateLimit-Limit: 30
X-RateLimit-Remaining: 29
{"data":{"id":6,"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}}
HTTP/1.1 200 OK
X-Total-Count: 3
Link: </api/posts?search=OUR&limit=1&page=2>; rel="next"
{"items":[{"id":1,"channel":"instagram","caption":"Behind the scenes of our winter collection shoot \u2744\ufe0f","status":"published","scheduled":"2026-12-01T09:00"}],"page":1,"pages":3,"limit":1,"total":3,"counts":{"draft":0,"scheduled":2,"published":1}}
{"type":"about:blank","title":"Unprocessable Entity","status":422,"detail":"The post is invalid.","errors":{"channel":["channel must be one of the allowed values."],"caption":["caption is required."],"scheduled":["scheduled must be a date and time like 2026-12-24T09:30."]}}
{"type":"about:blank","title":"Unprocessable Entity","status":422,"detail":"The post is invalid.","errors":{"scheduled":["scheduled is required unless the post is a draft."]}}
HTTP/1.1 503 Service Unavailable
Service Unavailable
```

A list is the pagination envelope itself — `items` and the page keys — plus the `counts` of each tab; one post comes in `data`. `OUR` found three captions — the search ignores case — and `Link` points at the next of three pages. The JSON encoder writes non-ASCII characters as `\u` escapes (`\u2744\ufe0f` is the ❄️ of post 1); the browser shows them as they are. The last line is expected: `statics/` holds no build yet, so the fallback has no `index.html` to answer with. The next three steps write the Vue app and build it.

  </d-block-step>

  <d-block-step title="Write the Vue app">

The `client/` folder is a regular Vite project. `package.json` pins Vue, Vue Router, Vuetify, the Material Design Icons font and the Roboto font — all bundled into the build, nothing loaded from a CDN:

**File** `projects/Publisher/client/package.json`

```json :filename="projects/Publisher/client/package.json";
{
  "name": "publisher-client",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "@fontsource/roboto": "^5.3.1",
    "@mdi/font": "^7.4.47",
    "vue": "^3.5.47",
    "vue-router": "^5.6.1",
    "vuetify": "^4.3.6"
  },
  "devDependencies": {
    "@vitejs/plugin-vue": "^6.1.1",
    "vite": "^8.4.2",
    "vite-plugin-vuetify": "^2.1.3"
  }
}
```

The Vite config is where the two halves meet. `vite-plugin-vuetify` imports each Vuetify component a template uses, so only those ship; `build.outDir` writes the app into the project's `statics/`, the folder `SPA` serves; `assetsInlineLimit: 0` keeps every asset a file of its own, because Vite would otherwise inline small fonts as `data:` URLs, which the server's Content-Security-Policy refuses; and `server.proxy` sends the `/api` calls of the dev server to Bootgly (the "Develop with hot reload" step):

**File** `projects/Publisher/client/vite.config.js`

```js :filename="projects/Publisher/client/vite.config.js";
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';

export default defineConfig({
  // ! vuetify(): imports each Vuetify component a template uses — nothing else ships
  plugins: [vue(), vuetify({ autoImport: true })],
  build: {
    // ! The build lands in the project's statics/ — the folder Bootgly's SPA handler serves
    outDir: '../statics',
    emptyOutDir: true,
    // ! Every asset a file of its own — no data: URLs, which the server's CSP refuses
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    // ! `npm run dev`: the API calls go to the Bootgly project on port 8094
    proxy: {
      '/api': 'http://localhost:8094',
    },
  },
});
```

The page Vite starts from, and the app's icon (files in `public/` are copied to the build as they are):

**File** `projects/Publisher/client/index.html`

```html :filename="projects/Publisher/client/index.html";
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <title>Publisher</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
```

**File** `projects/Publisher/client/public/favicon.svg`

```html :filename="projects/Publisher/client/public/favicon.svg";
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#6a1b9a"/><path d="M7 6h7a3 3 0 0 1 0 6H9v6H7z" fill="#fff"/></svg>
```

`api.js` is the one place that talks to the server. Every call goes to `/api` on the same origin — the origin that served the app — so there is no URL to configure; `VITE_API_URL` exists only for a frontend served elsewhere (the CORS step). A `problem+json` answer becomes an `Error` carrying the problem's `detail` and its `errors`; the `429` of the rate limit is not JSON (a short `Too Many Requests`, sent as `text/html`), so the body is read as JSON only when its `Content-Type` says so. One post comes back unwrapped from `data`, a page as its envelope. The channels and statuses the API accepts get their labels, icons and colors here:

**File** `projects/Publisher/client/src/api.js`

```js :filename="projects/Publisher/client/src/api.js";
// The API lives on the same origin (Bootgly serves this build) — or on VITE_API_URL
// when the frontend runs elsewhere (see the CORS step).
const base = import.meta.env.VITE_API_URL ?? '';

// Call the JSON API; an error answer becomes an Error with its detail (and, from a
// problem+json, the errors of each field).
export async function api(path, options = {}) {
  const response = await fetch(`${base}/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (response.status === 204) {
    return null;
  }

  // A middleware that answers before the API (a 429 from the rate limit) sends no JSON
  const json = response.headers.get('Content-Type')?.includes('json');
  const body = json ? await response.json() : { detail: await response.text() };
  if (response.ok === false) {
    const error = new Error(body.detail ?? body.title);
    error.errors = body.errors ?? {};
    throw error;
  }

  // One resource comes in `data`; a page of them is the pagination envelope itself
  return 'data' in body ? body.data : body;
}

export const CHANNELS = {
  instagram: { title: 'Instagram', icon: 'mdi-instagram' },
  facebook: { title: 'Facebook', icon: 'mdi-facebook' },
  linkedin: { title: 'LinkedIn', icon: 'mdi-linkedin' },
  youtube: { title: 'YouTube', icon: 'mdi-youtube' },
  tiktok: { title: 'TikTok', icon: 'mdi-music-note' },
};

export const STATUSES = {
  draft: { title: 'Draft', color: 'grey' },
  scheduled: { title: 'Scheduled', color: 'primary' },
  published: { title: 'Published', color: 'success' },
};
```

`main.js` creates Vuetify — Material Design components, with the `system` theme following the operating system's light or dark mode — and mounts the app with its router:

**File** `projects/Publisher/client/src/main.js`

```js :filename="projects/Publisher/client/src/main.js";
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';

import { createApp } from 'vue';
import { createVuetify } from 'vuetify';

import App from './App.vue';
import router from './router.js';

// Material Design — Vuetify's 'system' theme follows the operating system's light or dark mode
const vuetify = createVuetify({
  theme: {
    defaultTheme: 'system',
    themes: {
      light: { colors: { primary: '#6a1b9a' } },
      dark: { colors: { primary: '#ce93d8' } },
    },
  },
});

createApp(App).use(router).use(vuetify).mount('#app');
```

`createWebHistory()` keeps real paths in the address bar (`/posts/2`, not `#/posts/2`): the paths the history fallback answers. `(\\d+)` makes `/posts/abc` a "not found" page, as `:id<int>` does on the server:

**File** `projects/Publisher/client/src/router.js`

```js :filename="projects/Publisher/client/src/router.js";
import { createRouter, createWebHistory } from 'vue-router';

import NotFound from './views/NotFound.vue';
import Post from './views/Post.vue';
import Posts from './views/Posts.vue';

// HTML5 history — real paths like /posts/2; on a reload, Bootgly answers index.html
export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/posts' },
    { path: '/posts', component: Posts },
    { path: '/posts/new', component: Post },
    { path: '/posts/:id(\\d+)', component: Post },
    { path: '/:path(.*)*', component: NotFound },
  ],
});
```

`App.vue` is the frame — a Material app bar and the page the router picks:

**File** `projects/Publisher/client/src/App.vue`

```vue :filename="projects/Publisher/client/src/App.vue";
<template>
  <v-app>
    <v-app-bar color="primary">
      <v-app-bar-title>
        <router-link to="/posts" class="text-decoration-none" style="color: inherit">
          <v-icon icon="mdi-send-clock" class="me-2" />Publisher
        </router-link>
      </v-app-bar-title>
    </v-app-bar>
    <v-main>
      <v-container style="max-width: 960px">
        <router-view />
      </v-container>
    </v-main>
  </v-app>
</template>
```

  </d-block-step>

  <d-block-step title="Write the views">

The list keeps its tab, its search and its page in the URL — `/posts?status=scheduled&search=hiring&page=2` — so a reload, the back button or a shared link opens the same list. Each change asks the API for five posts of that page (a search waits until you stop typing); the tabs show the `counts` as badges and `v-pagination` the `pages`:

**File** `projects/Publisher/client/src/views/Posts.vue`

```vue :filename="projects/Publisher/client/src/views/Posts.vue";
<script setup>
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { api, CHANNELS, STATUSES } from '../api.js';

const route = useRoute();
const router = useRouter();
const page = ref(null);
const error = ref(null);

// Tab, search and page live in the URL (?status=scheduled&search=hiring&page=2),
// so a reload, the back button or a shared link opens the same list
const tab = ref(route.query.status ?? 'all');
const search = ref(route.query.search ?? '');
const current = ref(Number(route.query.page ?? 1));

async function load() {
  const query = {};
  if (tab.value !== 'all') query.status = tab.value;
  if (search.value) query.search = search.value;
  if (current.value > 1) query.page = current.value;
  router.replace({ query });

  try {
    page.value = await api(`/posts?${new URLSearchParams({ ...query, limit: 5 })}`);
    error.value = null;
  } catch (e) {
    error.value = e.message;
  }
}

// A new tab or a new search starts on page 1; a new page keeps both
let typing;
watch(tab, () => { current.value = 1; load(); });
watch(search, () => {
  clearTimeout(typing);
  typing = setTimeout(() => { current.value = 1; load(); }, 300);
});
watch(current, load);
load();

const total = (name) => (page.value === null ? null
  : name === 'all' ? Object.values(page.value.counts).reduce((sum, count) => sum + count, 0)
  : page.value.counts[name]);
</script>

<template>
  <div class="d-flex align-center mb-4">
    <h1 class="text-h4 flex-grow-1">Posts</h1>
    <v-btn color="primary" prepend-icon="mdi-plus" to="/posts/new">New post</v-btn>
  </div>

  <v-alert v-if="error" type="error" class="mb-4">{{ error }}</v-alert>

  <v-text-field
    v-model="search"
    label="Search captions"
    prepend-inner-icon="mdi-magnify"
    variant="outlined"
    density="comfortable"
    clearable
    hide-details
    class="mb-2"
  />

  <v-tabs v-model="tab" color="primary" class="mb-4">
    <v-tab value="all">All <v-badge v-if="page" :content="total('all')" color="secondary" inline /></v-tab>
    <v-tab v-for="(status, name) in STATUSES" :key="name" :value="name">
      {{ status.title }} <v-badge v-if="page" :content="total(name)" :color="status.color" inline />
    </v-tab>
  </v-tabs>

  <v-progress-linear v-if="page === null && !error" indeterminate />

  <template v-else-if="page?.items.length">
    <v-list lines="two" border rounded>
      <v-list-item v-for="post in page.items" :key="post.id" :to="`/posts/${post.id}`">
        <template #prepend>
          <v-avatar color="primary" variant="tonal">
            <v-icon :icon="CHANNELS[post.channel]?.icon" />
          </v-avatar>
        </template>
        <v-list-item-title>{{ post.caption }}</v-list-item-title>
        <v-list-item-subtitle>
          {{ CHANNELS[post.channel]?.title }} · {{ post.scheduled?.replace('T', ' ') ?? 'not scheduled' }}
        </v-list-item-subtitle>
        <template #append>
          <v-chip :color="STATUSES[post.status].color" size="small" label>{{ STATUSES[post.status].title }}</v-chip>
        </template>
      </v-list-item>
    </v-list>

    <v-pagination v-if="page.pages > 1" v-model="current" :length="page.pages" class="mt-4" />
  </template>

  <v-empty-state v-else-if="page" icon="mdi-calendar-blank" title="No posts here" text="Plan one with the New post button, or search for something else." />
</template>
```

One view writes a new post (`/posts/new`) and edits an existing one (`/posts/6`): it `POST`s or `PATCH`es and shows each field's message from a `422` problem under that field; any other failure of a save or a delete — a `429`, a stopped server — shows its message above the form. The date field appears once the post is not a draft:

**File** `projects/Publisher/client/src/views/Post.vue`

```vue :filename="projects/Publisher/client/src/views/Post.vue";
<script setup>
import { computed, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { api, CHANNELS, STATUSES } from '../api.js';

const route = useRoute();
const router = useRouter();
const id = route.params.id;

const post = reactive({ channel: 'instagram', caption: '', status: 'draft', scheduled: '' });
const errors = ref({});
const error = ref(null);
const failure = ref(null);
const saving = ref(false);
// A post being edited is saved or deleted only once it has loaded
const loaded = ref(!id);

const channels = Object.entries(CHANNELS).map(([value, { title, icon }]) => ({ value, title, icon }));
const statuses = Object.entries(STATUSES).map(([value, { title }]) => ({ value, title }));
const draft = computed(() => post.status === 'draft');

// Editing: load the post — a 404 problem shows its detail
if (id) {
  api(`/posts/${id}`)
    .then((data) => { Object.assign(post, data, { scheduled: data.scheduled ?? '' }); loaded.value = true; })
    .catch((e) => { error.value = e.message; });
}

// POST a new post or PATCH this one — a 422 shows its errors on the fields, any other
// failure (a 429, a stopped server) its message above them
async function save() {
  saving.value = true;
  try {
    await api(id ? `/posts/${id}` : '/posts', {
      method: id ? 'PATCH' : 'POST',
      body: { ...post, scheduled: draft.value ? '' : post.scheduled },
    });
    router.push('/posts');
  } catch (e) {
    errors.value = e.errors ?? {};
    failure.value = Object.keys(errors.value).length === 0 ? e.message : null;
  } finally {
    saving.value = false;
  }
}

async function remove() {
  try {
    await api(`/posts/${id}`, { method: 'DELETE' });
    router.push('/posts');
  } catch (e) {
    failure.value = e.message;
  }
}
</script>

<template>
  <v-alert v-if="error" type="warning">
    {{ error }} <router-link to="/posts">Back to the posts</router-link>
  </v-alert>

  <v-card v-else :title="id ? `Post #${id}` : 'New post'" border>
    <v-form @submit.prevent="save">
      <v-card-text class="d-flex flex-column ga-2">
        <v-alert v-if="failure" type="error" class="mb-2">{{ failure }}</v-alert>
        <v-select
          v-model="post.channel" label="Channel" :items="channels"
          :error-messages="errors.channel"
        >
          <template #item="{ props, item }">
            <v-list-item v-bind="props" :prepend-icon="item.raw.icon" />
          </template>
        </v-select>
        <v-textarea
          v-model="post.caption" label="Caption" counter="500" rows="3"
          :error-messages="errors.caption"
        />
        <v-btn-toggle v-model="post.status" color="primary" variant="outlined" mandatory divided class="mb-4">
          <v-btn v-for="status in statuses" :key="status.value" :value="status.value">{{ status.title }}</v-btn>
        </v-btn-toggle>
        <v-text-field
          v-if="!draft" v-model="post.scheduled" label="Goes out at" type="datetime-local"
          :error-messages="errors.scheduled"
        />
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="id" color="error" prepend-icon="mdi-delete" :disabled="!loaded" @click="remove">Delete</v-btn>
        <v-spacer />
        <v-btn to="/posts">Cancel</v-btn>
        <v-btn type="submit" color="primary" variant="flat" :loading="saving" :disabled="!loaded">Save</v-btn>
      </v-card-actions>
    </v-form>
  </v-card>
</template>
```

**File** `projects/Publisher/client/src/views/NotFound.vue`

```vue :filename="projects/Publisher/client/src/views/NotFound.vue";
<template>
  <h1 class="text-h4 mb-4">Page not found</h1>
  <v-btn variant="outlined" to="/posts">Back to the posts</v-btn>
</template>
```

  </d-block-step>

  <d-block-step title="Build it and open it">

Install the dependencies and build — from the kit directory, `--prefix` runs npm in `client/`:

```bash :toolbar="true";
npm install --prefix projects/Publisher/client
npm run build --prefix projects/Publisher/client
```

`vite build` writes `index.html`, `favicon.svg` and `assets/` (the scripts and styles with a content hash in their names, and the fonts) into `projects/Publisher/statics/`. Bootgly reads the folder on every request, so the server picks the build up without a restart. Open <http://localhost:8094>: search, switch tabs, write a post, schedule it, edit it — then reload an edit page, or paste its URL in another tab: it opens on that post.

The same checks from a terminal — the client route answers the app, a hashed asset is cached for a year (its name changes with its content), a missing file answers `404` and the API keeps answering JSON:

```bash :toolbar="true";
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8094/posts/2
curl -s -I http://localhost:8094/$(grep -o 'assets/index-[^"]*\.js' projects/Publisher/statics/index.html) | grep -i "^cache-control"
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8094/assets/missing.js
curl -s http://localhost:8094/api/posts/99; echo
```

```text
200 text/html; charset=UTF-8
Cache-Control: public, max-age=31536000, immutable
404
{"type":"about:blank","title":"Not Found","status":404,"detail":"Post 99 not found."}
```

`node_modules/` and the build are generated — keep them out of the project's repository:

```bash :toolbar="true";
printf '%s\n' '/statics/' 'client/node_modules/' >> projects/Publisher/.gitignore
```

> [!NOTE]
> Deploying is the same two commands on the server (or in a CI job), then `php bootgly project Publisher start`: one process, one port, no Node.js at runtime. Build again after every change to `client/` — the server serves whatever `statics/` holds. This API has no sign-in: add authentication before you expose it. Behind a reverse proxy every client arrives from the proxy's address and shares one rate-limit bucket — pipe a [TrustedProxy](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#trustedproxy) with the proxy's addresses and give `RateLimit` `trustForwarded: true`.

  </d-block-step>

  <d-block-step title="Develop with hot reload">

Rebuilding after every change is slow while you design the interface. Keep the Bootgly project running — it serves the API — and start Vite's dev server in a second terminal:

```bash :toolbar="true";
npm run dev --prefix projects/Publisher/client
```

Open <http://localhost:5173>: the same app, updated in the browser the moment you save a file in `client/src/`. The page comes from Vite; its `/api` calls go to Vite too, which forwards them to Bootgly on port 8094 — the `server.proxy` block of `vite.config.js`. To the browser it is all one origin, so nothing else changes: no CORS, no URL to configure. Stop it with `Ctrl+C`; `npm run build` turns the result into the build Bootgly serves.

**When the frontend runs on another origin.** A frontend that calls the API directly from another origin — another port, another domain, a CDN — is a cross-origin request: the browser asks the API first (a `OPTIONS` preflight) and refuses the answer unless the API allows that origin. That is the `CORS` middleware of the signature. Try it: restart the project with the dev server's origin allowed, and start Vite with `VITE_API_URL` pointing at Bootgly instead of using the proxy:

```bash :toolbar="true";
php bootgly project Publisher stop
CORS_ORIGINS=http://localhost:5173,http://localhost:8094 php bootgly project Publisher start
VITE_API_URL=http://localhost:8094 npm run dev --prefix projects/Publisher/client
```

<http://localhost:5173> now calls `http://localhost:8094/api/…` itself. From another terminal, the preflight the browser sends for a `PATCH`, and a request from an origin not on the list:

```bash :toolbar="true";
curl -s -i -X OPTIONS http://localhost:8094/api/posts/2 -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: PATCH' | grep -iE "^HTTP|^access-control-allow-(origin|methods)"
curl -s -i http://localhost:8094/api/posts -H 'Origin: https://elsewhere.example' | grep -E "^HTTP|not allowed"
```

```text
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH, OPTIONS
HTTP/1.1 403 Forbidden
Origin not allowed
```

> [!WARNING]
> List the API's **own** origin too — `http://localhost:8094` above. Browsers send an `Origin` header with every `POST`, `PATCH` and `DELETE`, the same-origin ones included, and the `CORS` middleware checks every request that carries one: with only the dev server listed, the build Bootgly serves would get `403` on every save. In production, list the exact origins (`https://app.example.com`), never `*` for an API that changes data.

Stop Vite with `Ctrl+C`, then restart the project without `CORS_ORIGINS` — the proxy needs none.

  </d-block-step>

  <d-block-step title="Test it">

A project carries its own suites. Replace the scaffolded registry so it lists a `Project` suite with four tests — the signature contract, the model's mapping as the ORM reads it, the build the SPA handler serves (run it after `npm run build`) and the JSON the resource shapes. None needs the server or the database:

**File** `projects/Publisher/tests/autoboot.php`

```php :filename="projects/Publisher/tests/autoboot.php";
<?php

use Bootgly\ACI\Tests\Suites;


return new Suites(
   directories: [
      'tests/project/',
   ]
);
```

**File** `projects/Publisher/tests/project/autoboot.php`

```php :filename="projects/Publisher/tests/project/autoboot.php";
<?php

use Bootgly\ACI\Tests\Suite;


return new Suite(
   // * Config
   autoBoot: __DIR__,
   autoInstance: true,
   autoReport: true,
   autoSummarize: true,
   exitOnFailure: true,
   // * Data
   suiteName: 'Project',
   tests: [
      '1.1-signature',
      '1.2-models',
      '1.3-client',
      '1.4-resources',
   ]
);
```

**File** `projects/Publisher/tests/project/1.1-signature.Test.php`

```php :filename="projects/Publisher/tests/project/1.1-signature.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;
use Bootgly\API\Projects\Project;


return new Test(
   description: 'Project signature: metadata contract',
   test: function () {
      $Project = include __DIR__ . '/../../Publisher.Project.php';

      yield assert(
         assertion: $Project instanceof Project,
         description: 'the signature file returns a Project'
      );
      yield assert(
         assertion: $Project->name === 'Publisher',
         description: 'name'
      );
   }
);
```

**File** `projects/Publisher/tests/project/1.2-models.Test.php`

```php :filename="projects/Publisher/tests/project/1.2-models.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;
use Bootgly\ADI\Databases\SQL\Model;

use Publisher\Models\Post;


return new Test(
   description: 'Model: the posts table, as the ORM reads it',
   test: function () {
      // ! Reflection only — the same metadata the repository compiles, no database needed
      $Model = Model::reflect(Post::class);

      yield assert(
         assertion: $Model->table === 'posts' && $Model->key === 'id' && $Model->generated === true,
         description: 'Post maps the posts table with a generated id'
      );
      yield assert(
         assertion: $Model->columns === [
            'id' => 'id',
            'channel' => 'channel',
            'caption' => 'caption',
            'status' => 'status',
            'scheduled_at' => 'scheduled'
         ],
         description: 'Post maps scheduled_at to its scheduled property'
      );
   }
);
```

**File** `projects/Publisher/tests/project/1.3-client.Test.php`

```php :filename="projects/Publisher/tests/project/1.3-client.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;


return new Test(
   description: 'Client: the Vue build is in statics/, ready for the SPA handler',
   test: function () {
      $statics = __DIR__ . '/../../statics';
      $index = (string) @file_get_contents("{$statics}/index.html");

      yield assert(
         assertion: $index !== '',
         description: 'statics/index.html exists — run `npm run build` in client/ first'
      );
      yield assert(
         assertion: preg_match('#<script type="module" crossorigin src="/assets/index-[\w-]+\.js">#', $index) === 1,
         description: 'the index loads a content-hashed bundle from /assets/ (cached as immutable)'
      );
   }
);
```

**File** `projects/Publisher/tests/project/1.4-resources.Test.php`

```php :filename="projects/Publisher/tests/project/1.4-resources.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;

use Publisher\Models\Post;
use Publisher\Resources\Detail;


return new Test(
   description: 'Resource: a post as the API shows it',
   test: function () {
      // ! A post built in memory — the resource only shapes it, no database needed
      $Post = new Post;
      $Post->id = 6;
      $Post->channel = 'linkedin';
      $Post->caption = 'Our December newsletter is out';
      $Post->status = 'scheduled';
      $Post->scheduled = DateTimeImmutable::createFromFormat(Detail::FORMAT, '2026-12-24T09:30') ?: null;

      $Detail = new Detail;

      yield assert(
         assertion: $Detail->transform($Post) === [
            'id' => 6,
            'channel' => 'linkedin',
            'caption' => 'Our December newsletter is out',
            'status' => 'scheduled',
            'scheduled' => '2026-12-24T09:30'
         ],
         description: 'A scheduled post carries its date in the format a datetime-local input uses'
      );

      $Draft = new Post;
      $Draft->id = 7;
      $Draft->caption = 'Idea';

      yield assert(
         assertion: $Detail->transform($Draft)['scheduled'] === null,
         description: 'A draft without a date shows null'
      );

      // @ The pagination envelope keeps its keys — only the items are shaped
      $body = $Detail->paginate(['items' => [$Post], 'page' => 1, 'pages' => 1, 'limit' => 5, 'total' => 1]);

      yield assert(
         assertion: $body['items'][0]['id'] === 6 && $body['total'] === 1 && $body['limit'] === 5,
         description: 'paginate() shapes the items and keeps page, pages, limit and total'
      );
   }
);
```

The scaffold's `tests/example/` suite is no longer listed; delete it if you like. Run the project's suites from inside the project directory — the launcher is two levels up, in the kit root:

```bash :toolbar="true";
cd projects/Publisher && php ../../bootgly test
```

```text
[test] PASSED — 1 suites: 0 failed, 0 skipped, 1 passed
```

Stop the server when you are done; the container keeps the data (`docker stop publisher-mysql` pauses it, `docker start publisher-mysql` brings it back) — or remove it:

```bash :toolbar="true";
cd ../.. && php bootgly project Publisher stop
docker rm -f publisher-mysql
```

  </d-block-step>
</d-block-stepper>

## Next steps

- Sign in: the [Authentication](/guide/authentication/overview/) guide adds session or token login to the API; the SPA sends the cookie on its own, same origin.
- Publish on time: a [scheduled job](/guide/scheduler/overview/) can flip every `scheduled` post whose date has passed to `published` — one `UPDATE` through the Builder each minute.
- A calendar: Vuetify's `v-calendar` lays the scheduled posts out by day from the same `/api/posts?status=scheduled` call.
- Prefer React? The [Campaigns](/cookbook/web/campaigns/overview/) page builds the same architecture with React, MUI and PostgreSQL.

## Reference

- [Web App](/manual/Web/App/overview/) — `App`, `Configs`, `SPA` (the history fallback, its cache headers and options), `Statics`.
- [Web API](/manual/Web/API/overview/) — `Routes::map()` (`only`, `except`, `middlewares`), `Problem`, the `Problems` boundary and `Resource`.
- [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/) — route sets and parameters; [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) — `RateLimit`, `CORS`, `ETag`, `SecureHeaders`.
- [Query Builder](/manual/ADI/Databases/SQL/Builder/overview/) — `table()`, `select()`, `count()`, `group()`, `match()` and the enum identifiers ([Reading](/manual/ADI/Databases/SQL/Builder/Reading/overview/)).
- [Database DBAL](/guide/database-dbal/overview/) — the `database` config scope, drivers, the `Database` response resource.
- [MySQL driver](/manual/ADI/Databases/SQL/Drivers/MySQL/overview/) — native protocol, `?` placeholders, insert ids, TLS modes.
- [Database ORM](/guide/database-orm/overview/) — `#[Table]`, `#[Key]`, `#[Column]`, repositories, selections; [Pagination](/manual/ADI/Databases/SQL/Repository/Pagination/overview/) — `paginate()`, its envelope and headers.
- [Database migrations](/guide/database-migrations/overview/) and [seeders](/guide/database-seeders/overview/) — `Migration`, `Blueprint`, `Seeder` and their runners.
- [Validation](/guide/validation/overview/) — `Validation` and the validators.
- [Testing](/testing/about/testing/overview/) — suites, assertions and `bootgly test`.
