# Build a Web SPA with React

Build **Campaigns**, an ad campaign dashboard: KPI cards, a table of campaigns with their spend, click-through rate and conversions, a dialog to create one, a switch to pause or resume it and a page with its daily metrics. The interface is a **React** single-page app built with **Vite** and styled with **MUI**, Google's Material Design for React; the data comes from a **JSON API** that Bootgly serves from **PostgreSQL** — and the same Bootgly project serves the built app too, on one port, with the history fallback that lets every client-side URL be reloaded or shared.

> [!TIP]
> **This is the recommended way to build a full-stack web project with Bootgly**: a single-page app (React or Vue) for the interface, a Bootgly JSON API for the data, one Bootgly project serving both. The server-side templates of the [Guestbook](/cookbook/web/guestbook/overview/), [Shop](/cookbook/web/shop/overview/) and [Polls](/cookbook/web/polls/overview/) pages still work, and fit pages without a client app — but a new full-stack project starts here, or on the [Vue](/cookbook/web/publisher/overview/) page.

You will write 31 short files (about an hour) and learn how a `Web\App` serves a JSON API with problem+json errors, how a migration, a seeder and ORM models prepare PostgreSQL, how the Query Builder composes a `LEFT JOIN` with sums from enum-named tables and columns, how the ORM loads a relation and deletes inside a transaction, how API resources shape the JSON, how `RateLimit` guards the writes, how `Web\App\SPA` serves a Vite build with a history fallback, how the Vite dev server proxies the API while you code, how CORS lets a frontend on another origin call it, and how a project is tested with `bootgly test`.

```text
$ curl -s -i -X POST http://localhost:8093/api/campaigns -H 'Content-Type: application/json' \
     -d '{"name":"Holiday retargeting","channel":"meta","budget":2500}' | grep -E "^HTTP|^\{"
HTTP/1.1 201 Created
{"data":{"id":4,"name":"Holiday retargeting","channel":"meta","status":"active","budget":2500,"metrics":[]}}
$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8093/campaigns/4
200 text/html; charset=UTF-8
```

<d-block-stepper>
  <d-block-step title="Install Bootgly and Node.js">

One command installs Bootgly on Linux (or WSL2): it checks for **git** and **PHP 8.4+** (with the extensions Bootgly's built-ins use), offers to install what is missing through your package manager and clones the Bootgly Kit into `./bootgly.kit`. `--no-wizard` skips the interactive project wizard — a later step creates the project with an explicit command instead.

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash -s -- --no-wizard
cd bootgly.kit
```

The interface is built with **Node.js 22.22 or newer** and **npm** — Vite and React Router need them; Bootgly itself does not. Check what you have:

```bash :toolbar="true";
node --version && npm --version
```

No Node.js, or an older one? Install the current LTS release from [nodejs.org](https://nodejs.org/en/download) (its page gives the command for your system, `nvm` included). Node.js only builds the interface: the server that runs it is Bootgly.

> [!TIP]
> The installer also asks whether to install the `bootgly` command globally — either answer is fine, every page here uses `php bootgly …`. Already have a kit? The installer resumes the one it finds at `./bootgly.kit` and offers to move it to the current release — accept it, this page assumes 1.4.10 or newer — then `cd` into it and go to the next step. Every command below runs from the kit directory as `php bootgly …` — if you installed the CLI globally (`php bootgly setup`), `bootgly …` works too. The [Getting started](/guide/getting-started/overview/) guide explains the installer and the kit layout.

  </d-block-step>

  <d-block-step title="Start PostgreSQL">

The API needs a PostgreSQL server. The quickest one is the official image in a container — a database `campaigns` owned by the user `campaigns`, password `secret`, on the default port:

```bash :toolbar="true";
docker run --name campaigns-postgres -e POSTGRES_USER=campaigns -e POSTGRES_PASSWORD=secret -e POSTGRES_DB=campaigns -p 127.0.0.1:5432:5432 -d postgres:16
```

PostgreSQL takes a few seconds to initialize on its first start. This loop returns as soon as the server accepts connections — run it before going on, or the project would try to migrate a database that is not there yet. It prints `no response` while PostgreSQL initializes; if it keeps going for more than a minute, the container did not start (`docker ps -a`, `docker logs campaigns-postgres` — a PostgreSQL already on port 5432 is the usual reason):

```bash :toolbar="true";
until docker exec campaigns-postgres pg_isready -U campaigns -h 127.0.0.1; do sleep 1; done
```

> [!NOTE]
> Docker runs the database only (on Linux, your user must be in the `docker` group, or prefix the two commands with `sudo`). Already have a PostgreSQL server? Skip the container and point the project at it with environment variables when you start it: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASS` — the database config you write in a moment reads them. Bootgly's PostgreSQL driver is native: it speaks the wire protocol itself, so no `pgsql` or PDO extension is needed.

  </d-block-step>

  <d-block-step title="Create the project">

Create a **WPI** (web) project named `Campaigns` on the **Web** platform, on port 8093. On the first run this also sets the platform up (its git submodule and the shipped examples — `Demo/SPA` serves a React and a Vue build side by side), so it takes a moment:

```bash :toolbar="true";
php bootgly projects create Campaigns --platform=web --interfaces=WPI --port=8093 --yes
```

The project lands in `projects/Campaigns/` as a git repository of its own (the scaffold becomes its first commit once git knows your name and e-mail) — `Campaigns.Project.php` (the signature), a `router/` with a welcome route set, `schedule.php` and `tests/`. You will replace the signature and the router manifest, add a `Campaigns.routes.php` route set (delete `Welcome.routes.php` if you like) and put the React app in `client/`; the next step creates every folder in one go. Everything goes inside `projects/Campaigns/`.

  </d-block-step>

  <d-block-step title="Create the folders">

Every folder the next steps write into, in one command — from here on you only create files and paste their content. Run it from the kit directory (`mkdir -p` leaves the folders the scaffold already created alone):

```bash :toolbar="true";
mkdir -p projects/Campaigns/Controllers \
   projects/Campaigns/Models \
   projects/Campaigns/Resources \
   projects/Campaigns/configs/database \
   projects/Campaigns/database/migrations \
   projects/Campaigns/database/seeders \
   projects/Campaigns/router/routes \
   projects/Campaigns/tests/project \
   projects/Campaigns/client/public \
   projects/Campaigns/client/src/pages
```

`client/` holds the React sources; `vite build` writes the finished app into `statics/`, the folder Bootgly serves — you never edit that one by hand.

  </d-block-step>

  <d-block-step title="Write the project signature">

Replace the scaffolded `Campaigns.Project.php`. Its `boot` function migrates and seeds PostgreSQL before the server forks, then starts a `Web\App` with the **API stack**: no CSRF — the app sends JSON from its own origin, never a form — and `Problems` as the error boundary that turns any thrown `Problem` into `application/problem+json`. Two details belong to the SPA: the Content-Security-Policy lets the styles MUI injects at runtime through, and a `CORS` middleware joins the stack only when `CORS_ORIGINS` names the origins of a frontend served elsewhere (a later step uses it):

**File** `projects/Campaigns/Campaigns.Project.php`

```php :filename="projects/Campaigns/Campaigns.Project.php";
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
   name: 'Campaigns',
   description: 'Campaigns — an ad campaign dashboard: a React + MUI single-page app over a JSON API on PostgreSQL',
   version: '1.0.0',
   author: 'Cookbook',
   exportable: true,

   // # Project Boot Function
   boot: function (array $arguments = [], array $options = []): void
   {
      // @ Migrate + seed PostgreSQL before the fork — on the connection settings the Database
      //   response resource reads too: configs/database/ (DB_HOST, DB_PORT, DB_NAME, …)
      $Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());
      new Migrations($Database, __DIR__ . '/database/migrations', __DIR__ . '/database/campaigns.migrations.lock')->up();
      new Seeds($Database, __DIR__ . '/database/seeders', __DIR__ . '/database/campaigns.seeders.lock')->run();

      // ! The API stack: no CSRF (the SPA sends JSON, never a form), Problems as the
      //   problem+json error boundary. The CSP allows the inline styles MUI injects.
      $Middlewares = [
         new SecureHeaders(contentSecurityPolicy: "default-src 'self'; style-src 'self' 'unsafe-inline'"),
         new RequestId,
         new BodyParser,
         new Problems
      ];
      // ? A frontend served from another origin (CORS_ORIGINS=http://localhost:5173)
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
            port: getenv('PORT') ? (int) getenv('PORT') : 8093,
            // ! Two workers — each one keeps its own pool of PostgreSQL connections
            workers: 2,
            Middlewares: $Middlewares
         ))
         ->load(__DIR__ . '/router')
         ->start();
   }
);
```

`Modes::Daemon` detaches the server from your terminal (`php bootgly project Campaigns stop` stops it); `-f` keeps it in the foreground with the logs in front of you.

  </d-block-step>

  <d-block-step title="Configure the database">

The `database` scope declares the PostgreSQL connection — read by the boot function for the migrations and by the `Database` response resource for every request — each value bound to an environment variable with the container's credentials as defaults. The `Secure` node binds the TLS mode: the driver's default, `prefer`, finds no certificate on the container, the server says so, and the connection carries on in plaintext — on a real server, `DB_SSLMODE=verify-full` with `DB_SSLCAFILE` makes it strict:

**File** `projects/Campaigns/configs/database/database.Config.php`

```php :filename="projects/Campaigns/configs/database/database.Config.php";
<?php

use Bootgly\API\Environment\Configs\Config;
use Bootgly\API\Environment\Configs\Config\Types;


return new Config(scope: 'database')
   ->Enabled->bind(key: 'DB_ENABLED', default: true, cast: Types::Boolean)
   ->Default->bind(key: 'DB_CONNECTION', default: 'pgsql')
   ->Connections
      ->PostgreSQL
         ->Driver->bind(key: '', default: 'pgsql')
         ->Host->bind(key: 'DB_HOST', default: '127.0.0.1')
         ->Port->bind(key: 'DB_PORT', default: 5432, cast: Types::Integer)
         ->Database->bind(key: 'DB_NAME', default: 'campaigns')
         ->Username->bind(key: 'DB_USER', default: 'campaigns')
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

Two tables: `campaigns`, and `metrics` with one row per campaign per day — `reference()` declares the foreign key, the unique index over `(campaign_id, day)` makes the "one row per day" rule the database's. Money is stored in **cents**, as integers, so totals add up exactly:

**File** `projects/Campaigns/database/migrations/20261208000000_create_campaigns.php`

```php :filename="projects/Campaigns/database/migrations/20261208000000_create_campaigns.php";
<?php

use Bootgly\ADI\Databases\SQL\Builder\Expression;
use Bootgly\ADI\Databases\SQL\Schema\Auxiliaries\Keys;
use Bootgly\ADI\Databases\SQL\Schema\Auxiliaries\Types;
use Bootgly\ADI\Databases\SQL\Schema\Blueprint;
use Bootgly\ADI\Databases\SQL\Schema\Migrating;
use Bootgly\ADI\Databases\SQL\Schema\Migration;


return new Migration(
   Up: function (Migrating $Schema) {
      // : Two tables and one index — the runner applies them in order, in one transaction
      return [
         $Schema->create('campaigns', function (Blueprint $Table): void {
            $Table->add('id', Types::BigInteger)
               ->generate()
               ->constrain(Keys::Primary);
            $Table->add('name', Types::String)
               ->limit(120);
            $Table->add('channel', Types::String)
               ->limit(20);
            $Table->add('status', Types::String)
               ->limit(10)->default = 'active';
            // ! Money in cents — integers add up exactly
            $Table->add('budget', Types::Integer);
            $Table->add('created_at', Types::Timestamptz)->default = new Expression('CURRENT_TIMESTAMP');
         }),
         $Schema->create('metrics', function (Blueprint $Table): void {
            $Table->add('id', Types::BigInteger)
               ->generate()
               ->constrain(Keys::Primary);
            $Table->add('campaign_id', Types::BigInteger)
               ->reference('campaigns');
            $Table->add('day', Types::Date);
            $Table->add('impressions', Types::Integer)->default = 0;
            $Table->add('clicks', Types::Integer)->default = 0;
            $Table->add('spend', Types::Integer)->default = 0;
            $Table->add('conversions', Types::Integer)->default = 0;
         }),
         // ! One row per campaign per day
         $Schema->index('metrics', ['campaign_id', 'day'], unique: true)
      ];
   },
   Down: function (Migrating $Schema) {
      return [
         $Schema->drop('metrics'),
         $Schema->drop('campaigns')
      ];
   }
);
```

The seeder writes three campaigns and a week of metrics for each, so the dashboard has numbers from the first request. Seeders run on **every** start — the runner keeps no ledger of applied seeders — which is why both `INSERT`s are an `upsert()` on the id: a restart rewrites the three sample campaigns (a status you changed on them goes back) and leaves the ones you create alone. The ids are fixed, and the seed runner moves each PostgreSQL sequence past them, so the first campaign you create gets id 4:

**File** `projects/Campaigns/database/seeders/campaigns.php`

```php :filename="projects/Campaigns/database/seeders/campaigns.php";
<?php

use Bootgly\ADI\Databases\SQL;
use Bootgly\ADI\Databases\SQL\Builder\Identifier;
use Bootgly\ADI\Databases\SQL\Seed;
use Bootgly\ADI\Databases\SQL\Seed\Seeder;


return new Seeder(
   Run: function (SQL $Database, Seed $Seed): array {
      // ! A week of daily metrics for each campaign: [impressions, clicks, spend in cents, conversions]
      $days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
      $weeks = [
         1 => [[12000, 340, 4100, 21], [13500, 362, 4380, 24], [11800, 298, 3920, 19], [14200, 401, 4650, 27], [15100, 433, 4870, 30], [9800, 254, 3300, 15], [10400, 276, 3510, 17]],
         2 => [[8200, 150, 2600, 6], [7900, 141, 2480, 5], [8800, 166, 2750, 8], [9100, 172, 2810, 7], [8600, 160, 2690, 6], [7400, 133, 2300, 4], [7700, 139, 2390, 5]],
         3 => [[22000, 610, 5200, 12], [21400, 588, 5050, 11], [23800, 655, 5480, 14], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      ];

      $ids = $campaigns = $dates = $impressions = $clicks = $spend = $conversions = [];
      foreach ($weeks as $campaign => $week) {
         foreach ($week as $index => [$shown, $clicked, $spent, $converted]) {
            $ids[] = count($ids) + 1;
            $campaigns[] = $campaign;
            $dates[] = $days[$index];
            $impressions[] = $shown;
            $clicks[] = $clicked;
            $spend[] = $spent;
            $conversions[] = $converted;
         }
      }

      // : Three campaigns and their 21 daily rows — `upsert(id)` makes the seeder safe to
      //   run again (ON CONFLICT DO UPDATE on PostgreSQL)
      return [
         $Database->table(new Identifier('campaigns'))
            ->insert()
            ->set(new Identifier('id'), 1, 2, 3)
            ->set(new Identifier('name'), 'Winter sale — search', 'Brand awareness', 'Product launch video')
            ->set(new Identifier('channel'), 'google', 'meta', 'youtube')
            ->set(new Identifier('status'), 'active', 'active', 'paused')
            ->set(new Identifier('budget'), 5000, 3000, 6000)
            ->upsert(new Identifier('id')),
         $Database->table(new Identifier('metrics'))
            ->insert()
            ->set(new Identifier('id'), ...$ids)
            ->set(new Identifier('campaign_id'), ...$campaigns)
            ->set(new Identifier('day'), ...$dates)
            ->set(new Identifier('impressions'), ...$impressions)
            ->set(new Identifier('clicks'), ...$clicks)
            ->set(new Identifier('spend'), ...$spend)
            ->set(new Identifier('conversions'), ...$conversions)
            ->upsert(new Identifier('id')),
      ];
   }
);
```

  </d-block-step>

  <d-block-step title="Write the models">

An ORM model is a plain class with attributes: `#[Table]` names the table, `#[Key]` the generated primary key, `#[Column]` maps a property (with the column name when it differs) and `#[Relation]` declares how two models connect — `HasMany` from the campaign's `id` to the metric's `campaign` property:

**File** `projects/Campaigns/Models/Campaign.php`

```php :filename="projects/Campaigns/Models/Campaign.php";
<?php

namespace Campaigns\Models;


use Bootgly\ADI\Databases\SQL\Model\Auxiliaries\Relations;
use Bootgly\ADI\Databases\SQL\Model\Column;
use Bootgly\ADI\Databases\SQL\Model\Key;
use Bootgly\ADI\Databases\SQL\Model\Relation;
use Bootgly\ADI\Databases\SQL\Model\Table;


#[Table('campaigns')]
class Campaign
{
   // * Data
   #[Key]
   public null|int $id = null;

   #[Column]
   public string $name = '';

   #[Column]
   public string $channel = '';

   #[Column]
   public string $status = 'active';

   // ! Daily budget, in cents
   #[Column]
   public int $budget = 0;

   // # Relations
   // ! HasMany: metrics.campaign_id → campaigns.id (local property, foreign property)
   /** @var array<int,Metric> */
   #[Relation(Relations::HasMany, Metric::class, 'id', 'campaign')]
   public array $Metrics = [];
}
```

A PostgreSQL `DATE` hydrates as a `DateTimeImmutable`, so `day` is typed as one:

**File** `projects/Campaigns/Models/Metric.php`

```php :filename="projects/Campaigns/Models/Metric.php";
<?php

namespace Campaigns\Models;


use DateTimeImmutable;

use Bootgly\ADI\Databases\SQL\Model\Column;
use Bootgly\ADI\Databases\SQL\Model\Key;
use Bootgly\ADI\Databases\SQL\Model\Table;


#[Table('metrics')]
class Metric
{
   // * Data
   #[Key]
   public null|int $id = null;

   #[Column('campaign_id')]
   public int $campaign = 0;

   // ! DATE — hydrates as a DateTimeImmutable
   #[Column]
   public null|DateTimeImmutable $day = null;

   #[Column]
   public int $impressions = 0;

   #[Column]
   public int $clicks = 0;

   // ! Spend, in cents
   #[Column]
   public int $spend = 0;

   #[Column]
   public int $conversions = 0;
}
```

The dashboard needs one query the ORM does not express — every campaign with the **sums** of its metrics — and the Query Builder writes it. The builder takes no plain strings for names: a table or a column is a case of a string-backed enum, so a typo is a PHP error at the call instead of an SQL error at runtime (a one-off name goes in an `Identifier`, as the seeder and `find()` do — only the database checks that one). Three small enums name what the report reads — the tables, the columns qualified by their table (a join names two), and the aliases of the sums, which are also the keys of each result row:

**File** `projects/Campaigns/Models/Tables.php`

```php :filename="projects/Campaigns/Models/Tables.php";
<?php

namespace Campaigns\Models;


/**
 * The tables the Query Builder reads — the names the application knows, as enum cases.
 */
enum Tables: string
{
   case Campaigns = 'campaigns';
   case Metrics = 'metrics';
}
```

**File** `projects/Campaigns/Models/Columns.php`

```php :filename="projects/Campaigns/Models/Columns.php";
<?php

namespace Campaigns\Models;


/**
 * The columns the dashboard report reads, qualified by their table — a join names two tables.
 */
enum Columns: string
{
   // # campaigns
   case Id = 'campaigns.id';
   case Name = 'campaigns.name';
   case Channel = 'campaigns.channel';
   case Status = 'campaigns.status';
   case Budget = 'campaigns.budget';

   // # metrics
   case Campaign = 'metrics.campaign_id';
   case Impressions = 'metrics.impressions';
   case Clicks = 'metrics.clicks';
   case Spend = 'metrics.spend';
   case Conversions = 'metrics.conversions';
}
```

**File** `projects/Campaigns/Models/Totals.php`

```php :filename="projects/Campaigns/Models/Totals.php";
<?php

namespace Campaigns\Models;


/**
 * The aliases of the report's sums — the keys each result row carries.
 */
enum Totals: string
{
   case Impressions = 'impressions';
   case Clicks = 'clicks';
   case Spend = 'spend';
   case Conversions = 'conversions';
}
```

`namespace Campaigns\Models;` mirrors the folder — that is how Bootgly autoloads your classes.

  </d-block-step>

  <d-block-step title="Write the resources">

A resource is the API's view of the data: `Web\API\Resource` asks for one method, `transform()`, and gives `collect()` for a list and `paginate()` for a page. The model is how the database sees a campaign; the resource is what leaves the server — a field added to the table never leaks into the JSON by accident. `Summary` shapes a row of the dashboard report — a campaign with no metrics sums to `NULL`, which becomes `0` — and `Detail` a campaign with its days:

**File** `projects/Campaigns/Resources/Summary.php`

```php :filename="projects/Campaigns/Resources/Summary.php";
<?php

namespace Campaigns\Resources;


use Campaigns\Models\Totals;
use Web\API\Resource;


/**
 * A dashboard row: a campaign with the sums of its metrics.
 */
class Summary extends Resource
{
   /**
    * @param object|array<string,mixed> $Entity A row of the report.
    *
    * @return array<string,mixed>
    */
   public function transform (object|array $Entity): array
   {
      $row = (array) $Entity;

      // : A sum over no metrics is NULL — zero for the dashboard
      return [
         'id' => (int) $row['id'],
         'name' => $row['name'],
         'channel' => $row['channel'],
         'status' => $row['status'],
         'budget' => (int) $row['budget'],
         'impressions' => (int) $row[Totals::Impressions->value],
         'clicks' => (int) $row[Totals::Clicks->value],
         'spend' => (int) $row[Totals::Spend->value],
         'conversions' => (int) $row[Totals::Conversions->value]
      ];
   }
}
```

**File** `projects/Campaigns/Resources/Detail.php`

```php :filename="projects/Campaigns/Resources/Detail.php";
<?php

namespace Campaigns\Resources;


use Campaigns\Models\Campaign;
use Web\API\Resource;


/**
 * One campaign with its daily metrics — the API decides what leaves the server, not the model.
 */
class Detail extends Resource
{
   /**
    * @param Campaign $Entity
    *
    * @return array<string,mixed>
    */
   public function transform (object|array $Entity): array
   {
      /** @var Campaign $Entity */
      $metrics = [];
      foreach ($Entity->Metrics as $Metric) {
         $metrics[] = [
            'day' => $Metric->day?->format('Y-m-d'),
            'impressions' => $Metric->impressions,
            'clicks' => $Metric->clicks,
            'spend' => $Metric->spend,
            'conversions' => $Metric->conversions
         ];
      }

      // :
      return [
         'id' => $Entity->id,
         'name' => $Entity->name,
         'channel' => $Entity->channel,
         'status' => $Entity->status,
         'budget' => $Entity->budget,
         'metrics' => $metrics
      ];
   }
}
```

  </d-block-step>

  <d-block-step title="Write the controller">

One controller, one action per endpoint, and no SQL written by hand. `list` is the Query Builder's: `table()`, `select()` of five columns, four `aggregate(Aggregates::Sum, …)`, a `join(…, Joins::Left)` so a campaign without metrics still gets its row, `group()` and `order()` — compiled for the connection's dialect, with every value bound as a parameter. `show` loads the campaign with its metrics through the ORM (`load('Metrics')` is one extra query for the relation). `create` and `update` validate with the core `Validation` and throw a `422` problem carrying the messages, which the React form shows under each field — a field sent is never blank, and the budget stays within its `INTEGER` column; `update` changes only the fields it receives, so the pause switch sends `{"status":"paused"}` alone, and the ORM's `save()` writes an `UPDATE` because the entity has an id. Every write is hydrated: in a route, `$Response->Database->await()` hands a failed operation back, and `hydrate()` is what throws it — so a write the database refuses never answers `200` or `204`. `delete` runs in one transaction: a Builder `DELETE` for the campaign's many metric rows, then the ORM's `delete()` for the campaign — if either fails, both roll back:

**File** `projects/Campaigns/Controllers/Campaigns.php`

```php :filename="projects/Campaigns/Controllers/Campaigns.php";
<?php

namespace Campaigns\Controllers;


use function array_intersect_key;
use function array_keys;
use function array_unique;
use function is_string;
use function trim;
use function usort;

use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Aggregates;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Joins;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Orders;
use Bootgly\ADI\Databases\SQL\Builder\Identifier;
use Bootgly\ADI\Databases\SQL\Transaction;
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\In;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Length;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Required;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database;
use Campaigns\Models\Campaign;
use Campaigns\Models\Columns;
use Campaigns\Models\Metric;
use Campaigns\Models\Tables;
use Campaigns\Models\Totals;
use Campaigns\Resources\Detail;
use Campaigns\Resources\Summary;
use Web\API\Problem;
use Web\App\Controller;


class Campaigns extends Controller
{
   // * Config
   public const array CHANNELS = ['google', 'meta', 'youtube', 'tiktok'];
   public const array STATUSES = ['active', 'paused'];


   public function list (Request $Request, Response $Response): Response
   {
      // @ Every campaign with the sums of its metrics — one LEFT JOIN … GROUP BY through the
      //   Query Builder, in the connection's dialect
      $Report = $Response->Database->table(Tables::Campaigns)
         ->select(Columns::Id, Columns::Name, Columns::Channel, Columns::Status, Columns::Budget)
         ->aggregate(Aggregates::Sum, Columns::Impressions, Totals::Impressions)
         ->aggregate(Aggregates::Sum, Columns::Clicks, Totals::Clicks)
         ->aggregate(Aggregates::Sum, Columns::Spend, Totals::Spend)
         ->aggregate(Aggregates::Sum, Columns::Conversions, Totals::Conversions)
         ->join(Tables::Metrics, Columns::Campaign, Operators::Equal, Columns::Id, Joins::Left)
         ->group(Columns::Id)
         ->order(Orders::Asc, Columns::Id);

      $Result = $Response->Database->fetch($Report);

      return $Response->JSON->send(['data' => new Summary()->collect($Result->rows)]);
   }

   public function show (Request $Request, Response $Response): Response
   {
      $Campaign = $this->find($Response);

      return $Response->JSON->send(['data' => new Detail()->transform($Campaign)]);
   }

   public function create (Request $Request, Response $Response): Response
   {
      $fields = $this->validate($Request->fields, partial: false);

      $Campaign = new Campaign;
      $Campaign->name = $fields['name'];
      $Campaign->channel = $fields['channel'];
      $Campaign->budget = $fields['budget'];

      // @ INSERT … RETURNING — hydrating the save writes the new id into the entity
      $Campaigns = $Response->Database->map(Campaign::class);
      $Campaign = $Campaigns->hydrate($Response->Database->await($Campaigns->save($Campaign)))->entity ?? $Campaign;

      // : 201 Created
      $Response->code(201);

      return $Response->JSON->send(['data' => new Detail()->transform($Campaign)]);
   }

   public function update (Request $Request, Response $Response): Response
   {
      $Campaign = $this->find($Response);

      // @ Partial update — only the fields sent change
      $fields = $this->validate($Request->fields, partial: true);
      $Campaign->name = $fields['name'] ?? $Campaign->name;
      $Campaign->channel = $fields['channel'] ?? $Campaign->channel;
      $Campaign->status = $fields['status'] ?? $Campaign->status;
      $Campaign->budget = $fields['budget'] ?? $Campaign->budget;

      // @ UPDATE — in a route `await()` hands a failed write back; `hydrate()` throws it
      $Campaigns = $Response->Database->map(Campaign::class);
      $Campaigns->hydrate($Response->Database->await($Campaigns->save($Campaign)));

      return $Response->JSON->send(['data' => new Detail()->transform($Campaign)]);
   }

   public function delete (Request $Request, Response $Response): Response
   {
      $Campaign = $this->find($Response);

      // @ The metrics first (they reference the campaign), then the campaign — all or nothing:
      //   a Builder DELETE for the many rows, the ORM for the entity, one transaction for both
      $Response->Database->transact(function (Transaction $Transaction, Database $Database) use ($Campaign): void {
         $Database->fetch(
            $Database->table(Tables::Metrics)
               ->delete()
               ->filter(Columns::Campaign, Operators::Equal, $Campaign->id)
         );
         $Campaigns = $Database->map(Campaign::class);
         $Campaigns->hydrate($Database->await($Campaigns->delete($Campaign)));
      });

      // : 204 No Content
      return $Response(code: 204);
   }

   // ---

   /**
    * Find the routed campaign (`:id`) with its daily metrics — a 404 problem when it does not exist.
    */
   private function find (Response $Response): Campaign
   {
      $id = (int) $this->Route->Params->id;

      // @ The campaign and its metrics — `load('Metrics')` is one extra query for the relation
      $Campaigns = $Response->Database->map(Campaign::class);
      $Selection = $Campaigns->select()
         ->filter(new Identifier('id'), Operators::Equal, $id)
         ->load('Metrics');

      /** @var null|Campaign $Campaign */
      $Campaign = $Campaigns->hydrate($Response->Database->await($Campaigns->fetch($Selection)))->entity;

      // ?
      if ($Campaign === null) {
         throw new Problem(404, detail: "Campaign {$id} not found.");
      }

      usort($Campaign->Metrics, fn (Metric $A, Metric $B): int => $A->day <=> $B->day);

      // :
      return $Campaign;
   }

   /**
    * Validate a campaign payload — a 422 problem carrying the errors on failure.
    *
    * @param array<string,mixed> $fields
    * @param bool $partial Whether absent fields are allowed (an update).
    *
    * @return array{name?:string,channel?:string,status?:string,budget?:int}
    */
   private function validate (array $fields, bool $partial): array
   {
      // ! Only the fields this API knows
      $fields = array_intersect_key($fields, ['name' => 0, 'channel' => 0, 'status' => 0, 'budget' => 0]);
      // ! Trim a name sent as text — anything else fails `Length`, an empty list fails `Required`
      if (isset($fields['name']) && is_string($fields['name'])) {
         $fields['name'] = trim($fields['name']);
      }

      $rules = [
         'name' => [new Length(maximum: 120)],
         'channel' => [new In(self::CHANNELS)],
         'status' => [new In(self::STATUSES)],
         // # Cents in an INTEGER column: $1.00 up to its 2,147,483,647
         'budget' => [new Integer, new Minimum(100), new Maximum(2147483647)]
      ];
      // ! A new campaign needs its name, channel and budget; a field sent may never be blank
      $required = $partial ? [] : ['name', 'channel', 'budget'];
      foreach (array_unique([...$required, ...array_keys($fields)]) as $field) {
         $rules[$field][] = new Required;
      }

      $Validation = new Validation(source: $fields, rules: $rules);

      // ?
      if ($Validation->valid === false) {
         throw new Problem(422, detail: 'The campaign is invalid.', extensions: ['errors' => $Validation->errors]);
      }

      // :
      if (isset($fields['budget'])) {
         $fields['budget'] = (int) $fields['budget'];
      }

      return $fields;
   }
}
```

A fresh controller instance is built per request; `$this->Route->Params->id` reads the matched route live.

  </d-block-step>

  <d-block-step title="Write the routes">

The router manifest names the active route sets:

**File** `projects/Campaigns/router/router.index.php`

```php :filename="projects/Campaigns/router/router.index.php";
<?php

return [
   'Campaigns'
];
```

The route set is the whole shape of a Bootgly SPA, in three blocks and in this order. **The API first**: `Routes::map()` expands the five REST routes under `/api/campaigns` (`:id` only matches digits) — in two declarations, so the writes carry a middleware the reads do not: `RateLimit` lets one client address make 30 writes a minute, counted in shared memory across every worker, answers `429` with `Retry-After` past that, and tells the client where it stands in `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. **Then a guard**: any other `/api` path answers a `404` problem — a mistyped endpoint must never get the app's HTML, its client could not parse it. **The interface last**: `Web\App\SPA` on `/` and on a catch-all. It serves a real file of the build (`/assets/index-….js`, `/favicon.svg`) as itself and answers every other path — a client-side route such as `/campaigns/2` — with `index.html`, the **history fallback**: React Router reads the URL and renders the page. A name with an extension that is not in the build (`/assets/missing.js`, `/wp-login.php`) and a dotfile answer `404`, never the HTML. `ETag` lets a browser revalidate any of them with a `304`:

**File** `projects/Campaigns/router/routes/Campaigns.routes.php`

```php :filename="projects/Campaigns/router/routes/Campaigns.routes.php";
<?php

use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\ETag;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;
use Web\API\Problem;
use Web\API\Routes;
use Web\App\SPA;

use Campaigns\Controllers\Campaigns;


return static function (Request $Request, Response $Response, Router $Router): Generator
{
   // * API — GET/POST /api/campaigns, GET/PATCH/PUT/DELETE /api/campaigns/:id
   //   Reads are free; writes share one limit per client address, counted across every worker
   $Writes = new RateLimit(limit: 30, window: 60);

   yield from Routes::map($Router, '/api/campaigns', Campaigns::class, only: ['list', 'show']);
   yield from Routes::map($Router, '/api/campaigns', Campaigns::class, except: ['list', 'show'], middlewares: [$Writes]);

   // ! Any other /api path is a problem+json 404 — never the SPA's index.html
   $Unknown = function (Request $Request, Response $Response) {
      throw new Problem(404, detail: 'No API route matches this path.');
   };
   yield $Router->route('/api', $Unknown);
   yield $Router->route('/api/:path*', $Unknown);

   // * Interface — the React build in statics/: its files, and index.html for every client route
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
php bootgly project Campaigns start
```

Port 8093 already taken? `PORT=8096 php bootgly project Campaigns start` — the boot function reads `PORT`; use that port in the commands below too, and in the `server.proxy` target of `client/vite.config.js`. PostgreSQL somewhere else? `DB_HOST=… DB_PORT=… php bootgly project Campaigns start`. The server is detached: `php bootgly project Campaigns logs -f` follows its log in a second terminal.

The API works before there is any interface — list the campaigns, create one, send an invalid one, call a path that does not exist, then ask for the app itself:

```bash :toolbar="true";
curl -s http://localhost:8093/api/campaigns | head -c 200; echo
curl -s -i -X POST http://localhost:8093/api/campaigns -H 'Content-Type: application/json' -d '{"name":"Holiday retargeting","channel":"meta","budget":2500}' | grep -E "^HTTP|^X-RateLimit-(Limit|Remaining)|^\{"
curl -s -X POST http://localhost:8093/api/campaigns -H 'Content-Type: application/json' -d '{"name":"","channel":"myspace","budget":50}'; echo
curl -s -i http://localhost:8093/api/nothing | grep -E "^HTTP|^\{"
curl -s -i http://localhost:8093/ | grep -E "^HTTP|^Service"
```

```text
{"data":[{"id":1,"name":"Winter sale \u2014 search","channel":"google","status":"active","budget":5000,"impressions":86800,"clicks":2364,"spend":28730,"conversions":153},{"id":2,"name":"Brand awarenes
HTTP/1.1 201 Created
X-RateLimit-Limit: 30
X-RateLimit-Remaining: 29
{"data":{"id":4,"name":"Holiday retargeting","channel":"meta","status":"active","budget":2500,"metrics":[]}}
{"type":"about:blank","title":"Unprocessable Entity","status":422,"detail":"The campaign is invalid.","errors":{"name":["name is required."],"channel":["channel must be one of the allowed values."],"budget":["budget must be at least 100."]}}
HTTP/1.1 404 Not Found
{"type":"about:blank","title":"Not Found","status":404,"detail":"No API route matches this path."}
HTTP/1.1 503 Service Unavailable
Service Unavailable
```

The JSON encoder writes non-ASCII characters as `\u` escapes — `\u2014` is the em dash, and the browser shows it as one. The last line is expected: `statics/` holds no build yet, so the fallback has no `index.html` to answer with. The next three steps write the React app and build it.

  </d-block-step>

  <d-block-step title="Write the React app">

The `client/` folder is a regular Vite project. `package.json` pins React, React Router, MUI with its Emotion styling engine and Material Icons, and the Roboto font — all bundled into the build, nothing loaded from a CDN:

**File** `projects/Campaigns/client/package.json`

```json :filename="projects/Campaigns/client/package.json";
{
  "name": "campaigns-client",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "@emotion/react": "^11.14.0",
    "@emotion/styled": "^11.14.1",
    "@fontsource/roboto": "^5.3.1",
    "@mui/icons-material": "^9.6.0",
    "@mui/material": "^9.6.0",
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "react-router": "^8.5.3"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^6.3.1",
    "vite": "^8.4.2"
  }
}
```

The Vite config is where the two halves meet. `build.outDir` writes the app into the project's `statics/`, the folder `SPA` serves; `assetsInlineLimit: 0` keeps every asset a file of its own, because Vite would otherwise inline small fonts as `data:` URLs, which the server's Content-Security-Policy refuses; and `server.proxy` sends the `/api` calls of the dev server to Bootgly (the "Develop with hot reload" step):

**File** `projects/Campaigns/client/vite.config.js`

```js :filename="projects/Campaigns/client/vite.config.js";
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // ! The build lands in the project's statics/ — the folder Bootgly's SPA handler serves
    outDir: '../statics',
    emptyOutDir: true,
    // ! Every asset a file of its own — no data: URLs, which the server's CSP refuses
    assetsInlineLimit: 0,
    // ! React + MUI make one ~550 kB script (~170 kB gzipped) — expected for this dashboard
    chunkSizeWarningLimit: 1024,
  },
  server: {
    port: 5173,
    // ! `npm run dev`: the API calls go to the Bootgly project on port 8093
    proxy: {
      '/api': 'http://localhost:8093',
    },
  },
});
```

The page Vite starts from, and the app's icon (files in `public/` are copied to the build as they are):

**File** `projects/Campaigns/client/index.html`

```html :filename="projects/Campaigns/client/index.html";
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <title>Campaigns</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

**File** `projects/Campaigns/client/public/favicon.svg`

```html :filename="projects/Campaigns/client/public/favicon.svg";
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1565c0"/><path d="M6 16l4-4 3 3 5-6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
```

`api.js` is the one place that talks to the server. Every call goes to `/api` on the same origin — the origin that served the app — so there is no URL to configure; `VITE_API_URL` exists only for a frontend served elsewhere (the CORS step). A `problem+json` answer becomes an `Error` carrying the problem's `detail` and its `errors`; the `429` of the rate limit is not JSON (a short `Too Many Requests`, sent as `text/html`), so the body is read as JSON only when its `Content-Type` says so:

**File** `projects/Campaigns/client/src/api.js`

```js :filename="projects/Campaigns/client/src/api.js";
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

export const money = (cents) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export const number = (value) => value.toLocaleString('en-US');

export const rate = (part, total) => (total > 0 ? `${((part / total) * 100).toFixed(2)}%` : '—');
```

`main.jsx` mounts the app inside MUI's `ThemeProvider` — Material Design's palette and typography, light or dark as the operating system prefers — and React Router's `BrowserRouter`, which keeps real paths in the address bar (`/campaigns/2`, not `#/campaigns/2`): the paths the history fallback answers:

**File** `projects/Campaigns/client/src/main.jsx`

```js :filename="projects/Campaigns/client/src/main.jsx";
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider, createTheme } from '@mui/material/styles';

import App from './App.jsx';

// Material Design theme — light and dark follow the operating system
const theme = createTheme({
  colorSchemes: { dark: true },
  palette: { primary: { main: '#1565c0' } },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </StrictMode>
);
```

`App.jsx` is the frame — a Material app bar and the three client-side routes:

**File** `projects/Campaigns/client/src/App.jsx`

```js :filename="projects/Campaigns/client/src/App.jsx";
import { Link as RouterLink, Route, Routes } from 'react-router';
import AppBar from '@mui/material/AppBar';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CampaignIcon from '@mui/icons-material/Campaign';

import Campaign from './pages/Campaign.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NotFound from './pages/NotFound.jsx';

export default function App() {
  return (
    <>
      <AppBar position="static" enableColorOnDark>
        <Toolbar>
          <CampaignIcon sx={{ mr: 1 }} />
          <Typography variant="h6" component={RouterLink} to="/" sx={{ color: 'inherit', textDecoration: 'none' }}>
            Campaigns
          </Typography>
        </Toolbar>
      </AppBar>
      <Container sx={{ py: 4 }}>
        {/* Client-side routes — on a reload, Bootgly answers index.html and these render */}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/campaigns/:id" element={<Campaign />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Container>
    </>
  );
}
```

  </d-block-step>

  <d-block-step title="Write the pages">

The dashboard loads the list once and derives the KPI cards from it. The switch in each row sends a `PATCH` with the new status and reloads the totals:

**File** `projects/Campaigns/client/src/pages/Dashboard.jsx`

```js :filename="projects/Campaigns/client/src/pages/Dashboard.jsx";
import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';

import { api, money, number, rate } from '../api.js';
import CampaignForm from './CampaignForm.jsx';

function Kpi({ label, value, hint }) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="overline" color="text.secondary">{label}</Typography>
        <Typography variant="h5">{value}</Typography>
        {hint && <Typography variant="body2" color="text.secondary">{hint}</Typography>}
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const [campaigns, setCampaigns] = useState(null);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = () => api('/campaigns').then(setCampaigns).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  // Pause or resume — PATCH only the status, then reload the totals
  const toggle = async (campaign) => {
    try {
      await api(`/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: { status: campaign.status === 'active' ? 'paused' : 'active' },
      });
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  if (campaigns === null) {
    return error ? <Alert severity="error">{error}</Alert> : null;
  }

  const total = (key) => campaigns.reduce((sum, campaign) => sum + campaign[key], 0);

  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h4" component="h1">Dashboard</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
          New campaign
        </Button>
      </Stack>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}><Kpi label="Spend" value={money(total('spend'))} /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}><Kpi label="Impressions" value={number(total('impressions'))} /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Kpi label="Clicks" value={number(total('clicks'))} hint={`CTR ${rate(total('clicks'), total('impressions'))}`} />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Kpi label="Conversions" value={number(total('conversions'))} hint={`${rate(total('conversions'), total('clicks'))} of clicks`} />
        </Grid>
      </Grid>

      <TableContainer component={Paper} variant="outlined">
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Campaign</TableCell>
              <TableCell>Channel</TableCell>
              <TableCell align="right">Daily budget</TableCell>
              <TableCell align="right">Spend</TableCell>
              <TableCell align="right">CTR</TableCell>
              <TableCell align="right">Conversions</TableCell>
              <TableCell align="center">Active</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {campaigns.map((campaign) => (
              <TableRow key={campaign.id} hover>
                <TableCell>
                  <Link component={RouterLink} to={`/campaigns/${campaign.id}`}>{campaign.name}</Link>
                </TableCell>
                <TableCell><Chip label={campaign.channel} size="small" /></TableCell>
                <TableCell align="right">{money(campaign.budget)}</TableCell>
                <TableCell align="right">{money(campaign.spend)}</TableCell>
                <TableCell align="right">{rate(campaign.clicks, campaign.impressions)}</TableCell>
                <TableCell align="right">{number(campaign.conversions)}</TableCell>
                <TableCell align="center">
                  <Switch
                    checked={campaign.status === 'active'}
                    onChange={() => toggle(campaign)}
                    slotProps={{ input: { 'aria-label': `${campaign.name} active` } }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <CampaignForm open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} />
    </Stack>
  );
}
```

The dialog posts a new campaign — the budget typed in dollars goes out in cents — and shows each field's message from a `422` problem under that field (the budget keeps its dollar hint, since the server counts in cents); any other failure — a `429`, a stopped server — shows its message above the fields, as a failed delete does on the campaign page:

**File** `projects/Campaigns/client/src/pages/CampaignForm.jsx`

```js :filename="projects/Campaigns/client/src/pages/CampaignForm.jsx";
import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';

import { api } from '../api.js';

const CHANNELS = { google: 'Google Ads', meta: 'Meta', youtube: 'YouTube', tiktok: 'TikTok' };

export default function CampaignForm({ open, onClose, onCreated }) {
  const [fields, setFields] = useState({ name: '', channel: 'google', budget: '50' });
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);

  const change = (name) => (event) => setFields({ ...fields, [name]: event.target.value });

  // POST the campaign — the budget goes in cents; a 422 shows its errors on the fields,
  // any other failure (a 429, a stopped server) its message above them
  const submit = async (event) => {
    event.preventDefault();
    try {
      await api('/campaigns', {
        method: 'POST',
        body: { name: fields.name, channel: fields.channel, budget: Math.round(Number(fields.budget) * 100) },
      });
      setFields({ name: '', channel: 'google', budget: '50' });
      setErrors({});
      setFailure(null);
      onCreated();
    } catch (e) {
      const invalid = e.errors ?? {};
      setErrors(invalid);
      setFailure(Object.keys(invalid).length === 0 ? e.message : null);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit} noValidate>
        <DialogTitle>New campaign</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {failure && <Alert severity="error">{failure}</Alert>}
            <TextField
              label="Name" value={fields.name} onChange={change('name')} autoFocus required
              error={Boolean(errors.name)} helperText={errors.name?.[0]}
            />
            <TextField
              select label="Channel" value={fields.channel} onChange={change('channel')}
              error={Boolean(errors.channel)} helperText={errors.channel?.[0]}
            >
              {Object.entries(CHANNELS).map(([value, label]) => (
                <MenuItem key={value} value={value}>{label}</MenuItem>
              ))}
            </TextField>
            <TextField
              label="Daily budget" type="number" value={fields.budget} onChange={change('budget')}
              error={Boolean(errors.budget)} helperText="At least $1.00"
              slotProps={{ input: { startAdornment: <InputAdornment position="start">$</InputAdornment> } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained">Create</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
```

The campaign page reads `:id` from the URL, so `/campaigns/2` can be opened directly, reloaded or shared — Bootgly answers it with `index.html` and this component fetches the rest. A campaign that does not exist shows the `404` problem's detail:

**File** `projects/Campaigns/client/src/pages/Campaign.jsx`

```js :filename="projects/Campaigns/client/src/pages/Campaign.jsx";
import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import DeleteIcon from '@mui/icons-material/Delete';

import { api, money, number, rate } from '../api.js';

export default function Campaign() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [campaign, setCampaign] = useState(null);
  const [error, setError] = useState(null);
  const [failure, setFailure] = useState(null);

  useEffect(() => {
    api(`/campaigns/${id}`).then(setCampaign).catch((e) => setError(e.message));
  }, [id]);

  // DELETE the campaign — a failure (a 429, a stopped server) shows its message
  const remove = async () => {
    try {
      await api(`/campaigns/${id}`, { method: 'DELETE' });
      navigate('/');
    } catch (e) {
      setFailure(e.message);
    }
  };

  if (error) {
    return <Alert severity="warning">{error} <Link component={RouterLink} to="/">Back to the dashboard</Link></Alert>;
  }
  if (campaign === null) {
    return <LinearProgress />;
  }

  return (
    <Stack spacing={3}>
      {failure && <Alert severity="error">{failure}</Alert>}
      <Breadcrumbs>
        <Link component={RouterLink} to="/">Dashboard</Link>
        <Typography color="text.primary">{campaign.name}</Typography>
      </Breadcrumbs>

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Typography variant="h4" component="h1" sx={{ flexGrow: 1 }}>{campaign.name}</Typography>
        <Chip label={campaign.channel} />
        <Chip label={campaign.status} color={campaign.status === 'active' ? 'success' : 'default'} />
        <Button color="error" startIcon={<DeleteIcon />} onClick={remove}>Delete</Button>
      </Stack>

      <Typography color="text.secondary">Daily budget {money(campaign.budget)}</Typography>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Day</TableCell>
              <TableCell align="right">Impressions</TableCell>
              <TableCell align="right">Clicks</TableCell>
              <TableCell align="right">CTR</TableCell>
              <TableCell align="right">Spend</TableCell>
              <TableCell sx={{ width: '25%' }}>Budget used</TableCell>
              <TableCell align="right">Conversions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {campaign.metrics.map((metric) => (
              <TableRow key={metric.day}>
                <TableCell>{metric.day}</TableCell>
                <TableCell align="right">{number(metric.impressions)}</TableCell>
                <TableCell align="right">{number(metric.clicks)}</TableCell>
                <TableCell align="right">{rate(metric.clicks, metric.impressions)}</TableCell>
                <TableCell align="right">{money(metric.spend)}</TableCell>
                <TableCell>
                  <LinearProgress variant="determinate" value={Math.min(100, (metric.spend / campaign.budget) * 100)} />
                </TableCell>
                <TableCell align="right">{number(metric.conversions)}</TableCell>
              </TableRow>
            ))}
            {campaign.metrics.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>No metrics yet — they arrive once the campaign runs.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}
```

**File** `projects/Campaigns/client/src/pages/NotFound.jsx`

```js :filename="projects/Campaigns/client/src/pages/NotFound.jsx";
import { Link as RouterLink } from 'react-router';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

export default function NotFound() {
  return (
    <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
      <Typography variant="h4" component="h1">Page not found</Typography>
      <Button component={RouterLink} to="/" variant="outlined">Back to the dashboard</Button>
    </Stack>
  );
}
```

  </d-block-step>

  <d-block-step title="Build it and open it">

Install the dependencies and build — from the kit directory, `--prefix` runs npm in `client/`:

```bash :toolbar="true";
npm install --prefix projects/Campaigns/client
npm run build --prefix projects/Campaigns/client
```

`vite build` writes `index.html`, `favicon.svg` and `assets/` (the scripts and styles with a content hash in their names, and the Roboto fonts) into `projects/Campaigns/statics/`. Bootgly reads the folder on every request, so the server picks the build up without a restart. Open <http://localhost:8093>: create a campaign, pause one, open one — then reload the campaign page, or paste its URL in another tab: it opens on that page.

The same checks from a terminal — the client route answers the app, a hashed asset is cached for a year (its name changes with its content), a missing file answers `404` and the API keeps answering JSON:

```bash :toolbar="true";
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8093/campaigns/2
curl -s -I http://localhost:8093/$(grep -o 'assets/index-[^"]*\.js' projects/Campaigns/statics/index.html) | grep -i "^cache-control"
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8093/assets/missing.js
curl -s http://localhost:8093/api/campaigns/99; echo
```

```text
200 text/html; charset=UTF-8
Cache-Control: public, max-age=31536000, immutable
404
{"type":"about:blank","title":"Not Found","status":404,"detail":"Campaign 99 not found."}
```

`node_modules/` and the build are generated — keep them out of the project's repository:

```bash :toolbar="true";
printf '%s\n' '/statics/' 'client/node_modules/' >> projects/Campaigns/.gitignore
```

> [!NOTE]
> Deploying is the same two commands on the server (or in a CI job), then `php bootgly project Campaigns start`: one process, one port, no Node.js at runtime. Build again after every change to `client/` — the server serves whatever `statics/` holds. This API has no sign-in: add authentication before you expose it. Behind a reverse proxy every client arrives from the proxy's address and shares one rate-limit bucket — pipe a [TrustedProxy](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#trustedproxy) with the proxy's addresses and give `RateLimit` `trustForwarded: true`.

  </d-block-step>

  <d-block-step title="Develop with hot reload">

Rebuilding after every change is slow while you design the interface. Keep the Bootgly project running — it serves the API — and start Vite's dev server in a second terminal:

```bash :toolbar="true";
npm run dev --prefix projects/Campaigns/client
```

Open <http://localhost:5173>: the same app, updated in the browser the moment you save a file in `client/src/`. The page comes from Vite; its `/api` calls go to Vite too, which forwards them to Bootgly on port 8093 — the `server.proxy` block of `vite.config.js`. To the browser it is all one origin, so nothing else changes: no CORS, no URL to configure. Stop it with `Ctrl+C`; `npm run build` turns the result into the build Bootgly serves.

**When the frontend runs on another origin.** A frontend that calls the API directly from another origin — another port, another domain, a CDN — is a cross-origin request: the browser asks the API first (a `OPTIONS` preflight) and refuses the answer unless the API allows that origin. That is the `CORS` middleware of the signature. Try it: restart the project with the dev server's origin allowed, and start Vite with `VITE_API_URL` pointing at Bootgly instead of using the proxy:

```bash :toolbar="true";
php bootgly project Campaigns stop
CORS_ORIGINS=http://localhost:5173,http://localhost:8093 php bootgly project Campaigns start
VITE_API_URL=http://localhost:8093 npm run dev --prefix projects/Campaigns/client
```

<http://localhost:5173> now calls `http://localhost:8093/api/…` itself. From another terminal, the preflight the browser sends for a `POST`, and a request from an origin not on the list:

```bash :toolbar="true";
curl -s -i -X OPTIONS http://localhost:8093/api/campaigns -H 'Origin: http://localhost:5173' -H 'Access-Control-Request-Method: POST' | grep -iE "^HTTP|^access-control-allow-(origin|methods)"
curl -s -i http://localhost:8093/api/campaigns -H 'Origin: https://elsewhere.example' | grep -E "^HTTP|not allowed"
```

```text
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, PATCH, OPTIONS
HTTP/1.1 403 Forbidden
Origin not allowed
```

> [!WARNING]
> List the API's **own** origin too — `http://localhost:8093` above. Browsers send an `Origin` header with every `POST`, `PATCH` and `DELETE`, the same-origin ones included, and the `CORS` middleware checks every request that carries one: with only the dev server listed, the build Bootgly serves would get `403` on every save. In production, list the exact origins (`https://app.example.com`), never `*` for an API that changes data.

Stop Vite with `Ctrl+C`, then restart the project without `CORS_ORIGINS` — the proxy needs none.

  </d-block-step>

  <d-block-step title="Test it">

A project carries its own suites. Replace the scaffolded registry so it lists a `Project` suite with four tests — the signature contract, the models' mapping as the ORM reads it, the build the SPA handler serves (run it after `npm run build`) and the JSON the resources shape. None needs the server or the database:

**File** `projects/Campaigns/tests/autoboot.php`

```php :filename="projects/Campaigns/tests/autoboot.php";
<?php

use Bootgly\ACI\Tests\Suites;


return new Suites(
   directories: [
      'tests/project/',
   ]
);
```

**File** `projects/Campaigns/tests/project/autoboot.php`

```php :filename="projects/Campaigns/tests/project/autoboot.php";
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

**File** `projects/Campaigns/tests/project/1.1-signature.Test.php`

```php :filename="projects/Campaigns/tests/project/1.1-signature.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;
use Bootgly\API\Projects\Project;


return new Test(
   description: 'Project signature: metadata contract',
   test: function () {
      $Project = include __DIR__ . '/../../Campaigns.Project.php';

      yield assert(
         assertion: $Project instanceof Project,
         description: 'the signature file returns a Project'
      );
      yield assert(
         assertion: $Project->name === 'Campaigns',
         description: 'name'
      );
   }
);
```

**File** `projects/Campaigns/tests/project/1.2-models.Test.php`

```php :filename="projects/Campaigns/tests/project/1.2-models.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;
use Bootgly\ADI\Databases\SQL\Model;
use Bootgly\ADI\Databases\SQL\Model\Auxiliaries\Relations;

use Campaigns\Models\Campaign;
use Campaigns\Models\Metric;


return new Test(
   description: 'Models: tables, columns and the relation, as the ORM reads them',
   test: function () {
      // ! Reflection only — the same metadata the repository compiles, no database needed
      $Model = Model::reflect(Campaign::class);
      $Relation = $Model->relations['Metrics'] ?? null;

      yield assert(
         assertion: $Model->table === 'campaigns' && $Model->key === 'id' && $Model->generated === true,
         description: 'Campaign maps the campaigns table with a generated id'
      );
      yield assert(
         assertion: $Relation !== null
            && $Relation->Type === Relations::HasMany
            && $Relation->target === Metric::class
            && $Relation->local === 'id'
            && $Relation->foreign === 'campaign',
         description: 'Campaign has many Metrics: campaigns.id → the metric\'s campaign property (metrics.campaign_id)'
      );

      $Model = Model::reflect(Metric::class);
      yield assert(
         assertion: $Model->columns === [
            'id' => 'id',
            'campaign_id' => 'campaign',
            'day' => 'day',
            'impressions' => 'impressions',
            'clicks' => 'clicks',
            'spend' => 'spend',
            'conversions' => 'conversions'
         ],
         description: 'Metric maps every column to its property'
      );
   }
);
```

**File** `projects/Campaigns/tests/project/1.3-client.Test.php`

```php :filename="projects/Campaigns/tests/project/1.3-client.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;


return new Test(
   description: 'Client: the React build is in statics/, ready for the SPA handler',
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

**File** `projects/Campaigns/tests/project/1.4-resources.Test.php`

```php :filename="projects/Campaigns/tests/project/1.4-resources.Test.php";
<?php

use Bootgly\ACI\Tests\Suite\Test;

use Campaigns\Models\Campaign;
use Campaigns\Models\Metric;
use Campaigns\Resources\Detail;
use Campaigns\Resources\Summary;


return new Test(
   description: 'Resources: a dashboard row and a campaign with its metrics, as the API shows them',
   test: function () {
      // ! A report row as the database returns it — a campaign without metrics sums to NULL
      $row = [
         'id' => '4',
         'name' => 'Holiday retargeting',
         'channel' => 'meta',
         'status' => 'active',
         'budget' => '2500',
         'impressions' => null,
         'clicks' => null,
         'spend' => null,
         'conversions' => null
      ];

      yield assert(
         assertion: new Summary()->collect([$row]) === [[
            'id' => 4,
            'name' => 'Holiday retargeting',
            'channel' => 'meta',
            'status' => 'active',
            'budget' => 2500,
            'impressions' => 0,
            'clicks' => 0,
            'spend' => 0,
            'conversions' => 0
         ]],
         description: 'A campaign without metrics shows zeros, as integers'
      );

      // ! A campaign built in memory with one day of metrics
      $Metric = new Metric;
      $Metric->day = new DateTimeImmutable('2026-12-01');
      $Metric->impressions = 8200;
      $Metric->clicks = 150;
      $Metric->spend = 2600;
      $Metric->conversions = 6;

      $Campaign = new Campaign;
      $Campaign->id = 2;
      $Campaign->name = 'Brand awareness';
      $Campaign->channel = 'meta';
      $Campaign->budget = 3000;
      $Campaign->Metrics = [$Metric];

      $body = new Detail()->transform($Campaign);

      yield assert(
         assertion: $body['id'] === 2
            && $body['metrics'] === [[
               'day' => '2026-12-01',
               'impressions' => 8200,
               'clicks' => 150,
               'spend' => 2600,
               'conversions' => 6
            ]],
         description: 'A campaign carries its days as YYYY-MM-DD'
      );
   }
);
```

The scaffold's `tests/example/` suite is no longer listed; delete it if you like. Run the project's suites from inside the project directory — the launcher is two levels up, in the kit root:

```bash :toolbar="true";
cd projects/Campaigns && php ../../bootgly test
```

```text
[test] PASSED — 1 suites: 0 failed, 0 skipped, 1 passed
```

Stop the server when you are done; the container keeps the data (`docker stop campaigns-postgres` pauses it, `docker start campaigns-postgres` brings it back) — or remove it:

```bash :toolbar="true";
cd ../.. && php bootgly project Campaigns stop
docker rm -f campaigns-postgres
```

  </d-block-step>
</d-block-stepper>

## Next steps

- Sign in: the [Authentication](/guide/authentication/overview/) guide adds session or token login to the API; the SPA sends the cookie on its own, same origin.
- Charts: MUI X Charts draws the daily metrics as a line — install `@mui/x-charts` and feed it `campaign.metrics`.
- Live numbers: the `SSE` response resource (`$Response->SSE`) can push new metrics to an open dashboard.
- Prefer Vue? The [Publisher](/cookbook/web/publisher/overview/) page builds the same architecture with Vue, Vuetify and MySQL.

## Reference

- [Web App](/manual/Web/App/overview/) — `App`, `Configs`, `SPA` (the history fallback, its cache headers and options), `Statics`.
- [Web API](/manual/Web/API/overview/) — `Routes::map()` (`only`, `except`, `middlewares`), `Problem`, the `Problems` boundary and `Resource`.
- [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/) — route sets and parameters; [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) — `RateLimit`, `CORS`, `ETag`, `SecureHeaders`.
- [Query Builder](/manual/ADI/Databases/SQL/Builder/overview/) — `table()`, `select()`, `aggregate()`, `join()`, `group()`, `delete()` and the enum identifiers ([Composing](/manual/ADI/Databases/SQL/Builder/Composing/overview/)).
- [Database DBAL](/guide/database-dbal/overview/) — the `database` config scope, drivers, the `Database` response resource.
- [PostgreSQL driver](/manual/ADI/Databases/SQL/Drivers/PostgreSQL/overview/) — native protocol, `$1` placeholders, `RETURNING`, TLS modes.
- [Database ORM](/guide/database-orm/overview/) — `#[Table]`, `#[Key]`, `#[Column]`, `#[Relation]`, repositories, `load()`, `save()`, `delete()`.
- [Database transactions](/guide/database-transactions/overview/) — `transact()`.
- [Database migrations](/guide/database-migrations/overview/) and [seeders](/guide/database-seeders/overview/) — `Migration`, `Blueprint`, `Seeder` and their runners.
- [Validation](/guide/validation/overview/) — `Validation` and the validators.
- [Testing](/testing/about/testing/overview/) — suites, assertions and `bootgly test`.
