# Construa um Web SPA com React

Construa o **Campaigns**, um painel de campanhas de anúncios: cards de KPI, uma tabela de campanhas com gasto, taxa de cliques e conversões, um diálogo para criar uma, um switch para pausá-la ou retomá-la e uma página com suas métricas diárias. A interface é um single-page app **React** construído com **Vite** e estilizado com **MUI**, o Material Design do Google para React; os dados vêm de uma **API JSON** que o Bootgly serve a partir do **PostgreSQL** — e o mesmo projeto Bootgly serve também o app construído, em uma porta, com o fallback de histórico que permite recarregar ou compartilhar qualquer URL do lado do cliente.

> [!TIP]
> **Esta é a forma recomendada de construir um projeto web full-stack com o Bootgly**: um single-page app (React ou Vue) para a interface, uma API JSON do Bootgly para os dados, um projeto Bootgly servindo os dois. Os templates do lado do servidor das páginas [Guestbook](/cookbook/web/guestbook/overview/), [Shop](/cookbook/web/shop/overview/) e [Polls](/cookbook/web/polls/overview/) continuam funcionando, e servem para páginas sem um app cliente — mas um projeto full-stack novo começa aqui, ou na página [Vue](/cookbook/web/publisher/overview/).

Você vai escrever 31 arquivos curtos (cerca de uma hora) e aprender como um `Web\App` serve uma API JSON com erros problem+json, como uma migration, um seeder e models do ORM preparam o PostgreSQL, como o Query Builder compõe um `LEFT JOIN` com somas a partir de tabelas e colunas nomeadas por enums, como o ORM carrega uma relação e apaga dentro de uma transação, como os resources da API moldam o JSON, como o `RateLimit` protege as escritas, como o `Web\App\SPA` serve um build do Vite com fallback de histórico, como o servidor de desenvolvimento do Vite faz proxy da API enquanto você programa, como o CORS deixa um frontend em outra origem chamá-la e como um projeto é testado com `bootgly test`.

```text
$ curl -s -i -X POST http://localhost:8093/api/campaigns -H 'Content-Type: application/json' \
     -d '{"name":"Holiday retargeting","channel":"meta","budget":2500}' | grep -E "^HTTP|^\{"
HTTP/1.1 201 Created
{"data":{"id":4,"name":"Holiday retargeting","channel":"meta","status":"active","budget":2500,"metrics":[]}}
$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8093/campaigns/4
200 text/html; charset=UTF-8
```

<d-block-stepper>
  <d-block-step title="Instale o Bootgly e o Node.js">

Um comando instala o Bootgly no Linux (ou WSL2): ele verifica **git** e **PHP 8.4+** (com as extensões que os recursos embutidos do Bootgly usam), oferece instalar o que faltar pelo seu gerenciador de pacotes e clona o Bootgly Kit em `./bootgly.kit`. `--no-wizard` pula o wizard interativo de projetos — um passo adiante cria o projeto com um comando explícito.

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash -s -- --no-wizard
cd bootgly.kit
```

A interface é construída com **Node.js 22.22 ou mais novo** e **npm** — o Vite e o React Router precisam deles; o Bootgly em si, não. Confira o que você tem:

```bash :toolbar="true";
node --version && npm --version
```

Sem Node.js, ou com um mais antigo? Instale a release LTS atual a partir de [nodejs.org](https://nodejs.org/en/download) (a página dá o comando para o seu sistema, `nvm` incluído). O Node.js só constrói a interface: o servidor que a executa é o Bootgly.

> [!TIP]
> O instalador também pergunta se deve instalar o comando `bootgly` globalmente — qualquer resposta serve, todas as páginas aqui usam `php bootgly …`. Já tem um kit? O instalador retoma o que encontrar em `./bootgly.kit` e oferece movê-lo para a release atual — aceite, esta página assume a 1.4.10 ou mais nova — depois entre nele com `cd` e vá para o próximo passo. Todos os comandos abaixo rodam da pasta do kit como `php bootgly …` — se você instalou a CLI globalmente (`php bootgly setup`), `bootgly …` também funciona. O guia [Começando](/guide/getting-started/overview/) explica o instalador e a estrutura do kit.

  </d-block-step>

  <d-block-step title="Suba o PostgreSQL">

A API precisa de um servidor PostgreSQL. O mais rápido é a imagem oficial em um container — um banco `campaigns` do usuário `campaigns`, senha `secret`, na porta padrão:

```bash :toolbar="true";
docker run --name campaigns-postgres -e POSTGRES_USER=campaigns -e POSTGRES_PASSWORD=secret -e POSTGRES_DB=campaigns -p 127.0.0.1:5432:5432 -d postgres:16
```

O PostgreSQL leva alguns segundos para inicializar na primeira subida. Este laço retorna assim que o servidor aceita conexões — rode-o antes de seguir, ou o projeto tentaria migrar um banco que ainda não existe. Ele imprime `no response` enquanto o PostgreSQL inicializa; se continuar por mais de um minuto, o container não subiu (`docker ps -a`, `docker logs campaigns-postgres` — um PostgreSQL já na porta 5432 é o motivo usual):

```bash :toolbar="true";
until docker exec campaigns-postgres pg_isready -U campaigns -h 127.0.0.1; do sleep 1; done
```

> [!NOTE]
> O Docker roda só o banco (no Linux, seu usuário precisa estar no grupo `docker`, ou prefixe os dois comandos com `sudo`). Já tem um servidor PostgreSQL? Pule o container e aponte o projeto para ele com variáveis de ambiente na hora de iniciar: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` e `DB_PASS` — a configuração de banco que você escreve daqui a pouco as lê. O driver PostgreSQL do Bootgly é nativo: ele fala o protocolo de rede sozinho, então nenhuma extensão `pgsql` ou PDO é necessária.

  </d-block-step>

  <d-block-step title="Crie o projeto">

Crie um projeto **WPI** (web) chamado `Campaigns` na plataforma **Web**, na porta 8093. Na primeira execução isso também configura a plataforma (o submódulo git e os exemplos embarcados — `Demo/SPA` serve um build React e um Vue lado a lado), então leva um momento:

```bash :toolbar="true";
php bootgly projects create Campaigns --platform=web --interfaces=WPI --port=8093 --yes
```

O projeto nasce em `projects/Campaigns/` como um repositório git próprio (o scaffold vira o primeiro commit assim que o git souber seu nome e e-mail) — `Campaigns.Project.php` (a assinatura), um `router/` com um conjunto de rotas de boas-vindas, `schedule.php` e `tests/`. Você vai substituir a assinatura e o manifesto do router, adicionar um conjunto de rotas `Campaigns.routes.php` (apague `Welcome.routes.php` se quiser) e colocar o app React em `client/`; o próximo passo cria todas as pastas de uma vez. Tudo vai dentro de `projects/Campaigns/`.

  </d-block-step>

  <d-block-step title="Crie as pastas">

Todas as pastas em que os próximos passos escrevem, em um comando — daqui em diante você só cria arquivos e cola o conteúdo deles. Rode da pasta do kit (`mkdir -p` não mexe nas pastas que o scaffold já criou):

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

`client/` guarda os fontes React; `vite build` grava o app pronto em `statics/`, a pasta que o Bootgly serve — você nunca edita essa à mão.

  </d-block-step>

  <d-block-step title="Escreva a assinatura do projeto">

Substitua o `Campaigns.Project.php` gerado. A função `boot` migra e popula o PostgreSQL antes de o servidor bifurcar e então inicia um `Web\App` com a **pilha de API**: sem CSRF — o app envia JSON da própria origem, nunca um formulário — e `Problems` como a fronteira de erros que transforma qualquer `Problem` lançado em `application/problem+json`. Dois detalhes pertencem ao SPA: a Content-Security-Policy deixa passar os estilos que o MUI injeta em tempo de execução, e um middleware `CORS` entra na pilha só quando `CORS_ORIGINS` nomeia as origens de um frontend servido em outro lugar (um passo adiante o usa):

**Arquivo** `projects/Campaigns/Campaigns.Project.php`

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

`Modes::Daemon` desprende o servidor do seu terminal (`php bootgly project Campaigns stop` o para); `-f` o mantém em primeiro plano com os logs à sua frente.

  </d-block-step>

  <d-block-step title="Configure o banco de dados">

O escopo `database` declara a conexão PostgreSQL — lida pela função de boot para as migrations e pelo recurso de resposta `Database` a cada requisição — cada valor vinculado a uma variável de ambiente com as credenciais do container como padrão. O nó `Secure` vincula o modo TLS: o padrão do driver, `prefer`, não encontra certificado no container, o servidor avisa, e a conexão segue em texto puro — em um servidor real, `DB_SSLMODE=verify-full` com `DB_SSLCAFILE` a torna estrita:

**Arquivo** `projects/Campaigns/configs/database/database.Config.php`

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

  <d-block-step title="Escreva a migration e o seeder">

Duas tabelas: `campaigns`, e `metrics` com uma linha por campanha por dia — `reference()` declara a chave estrangeira, o índice único sobre `(campaign_id, day)` transforma a regra "uma linha por dia" em uma regra do banco. Dinheiro é gravado em **centavos**, como inteiros, então os totais fecham exatos:

**Arquivo** `projects/Campaigns/database/migrations/20261208000000_create_campaigns.php`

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

O seeder grava três campanhas e uma semana de métricas para cada uma, então o painel tem números desde a primeira requisição. Os seeders rodam a **cada** subida — o runner não guarda um registro de seeders aplicados — e é por isso que os dois `INSERT`s são um `upsert()` no id: uma reinicialização regrava as três campanhas de exemplo (um status que você mudou nelas volta ao original) e não mexe nas que você cria. Os ids são fixos, e o runner de seeders move cada sequência do PostgreSQL para depois deles, então a primeira campanha que você criar recebe o id 4:

**Arquivo** `projects/Campaigns/database/seeders/campaigns.php`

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

  <d-block-step title="Escreva os models">

Um model do ORM é uma classe comum com atributos: `#[Table]` nomeia a tabela, `#[Key]` a chave primária gerada, `#[Column]` mapeia uma propriedade (com o nome da coluna quando difere) e `#[Relation]` declara como dois models se conectam — `HasMany` do `id` da campanha para a propriedade `campaign` da métrica:

**Arquivo** `projects/Campaigns/Models/Campaign.php`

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

Um `DATE` do PostgreSQL hidrata como `DateTimeImmutable`, então `day` é tipado como um:

**Arquivo** `projects/Campaigns/Models/Metric.php`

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

O painel precisa de uma consulta que o ORM não expressa — cada campanha com as **somas** das suas métricas — e o Query Builder a escreve. O builder não aceita strings soltas como nomes: uma tabela ou uma coluna é um case de um enum de string, então um erro de digitação é um erro de PHP na chamada em vez de um erro de SQL em tempo de execução (um nome avulso vai em um `Identifier`, como fazem o seeder e o `find()` — esse, só o banco confere). Três enums pequenos nomeiam o que o relatório lê — as tabelas, as colunas qualificadas pela tabela (uma junção nomeia duas) e os aliases das somas, que também são as chaves de cada linha do resultado:

**Arquivo** `projects/Campaigns/Models/Tables.php`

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

**Arquivo** `projects/Campaigns/Models/Columns.php`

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

**Arquivo** `projects/Campaigns/Models/Totals.php`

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

`namespace Campaigns\Models;` espelha a pasta — é assim que o Bootgly carrega suas classes.

  </d-block-step>

  <d-block-step title="Escreva os resources">

Um resource é a visão que a API tem dos dados: `Web\API\Resource` pede um método, `transform()`, e oferece `collect()` para uma lista e `paginate()` para uma página. O model é como o banco vê uma campanha; o resource é o que sai do servidor — um campo adicionado à tabela nunca vaza para o JSON por acidente. `Summary` molda uma linha do relatório do painel — uma campanha sem métricas soma `NULL`, que vira `0` — e `Detail` uma campanha com seus dias:

**Arquivo** `projects/Campaigns/Resources/Summary.php`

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

**Arquivo** `projects/Campaigns/Resources/Detail.php`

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

  <d-block-step title="Escreva o controller">

Um controller, uma ação por endpoint, e nenhum SQL escrito à mão. `list` é do Query Builder: `table()`, `select()` de cinco colunas, quatro `aggregate(Aggregates::Sum, …)`, um `join(…, Joins::Left)` para que uma campanha sem métricas ainda tenha sua linha, `group()` e `order()` — compilados para o dialeto da conexão, com cada valor vinculado como parâmetro. `show` carrega a campanha com suas métricas pelo ORM (`load('Metrics')` é uma consulta a mais para a relação). `create` e `update` validam com o `Validation` do core e lançam um problem `422` carregando as mensagens, que o formulário React mostra sob cada campo — um campo enviado nunca fica em branco, e o orçamento cabe na sua coluna `INTEGER`; `update` muda só os campos que recebe, então o switch de pausa envia `{"status":"paused"}` sozinho, e o `save()` do ORM grava um `UPDATE` porque a entidade tem id. Toda escrita é hidratada: em uma rota, `$Response->Database->await()` devolve uma operação que falhou, e é o `hydrate()` que a lança — então uma escrita que o banco recusa nunca responde `200` nem `204`. `delete` roda em uma transação: um `DELETE` do Builder para as muitas linhas de métricas da campanha, depois o `delete()` do ORM para a campanha — se qualquer um falhar, os dois são desfeitos:

**Arquivo** `projects/Campaigns/Controllers/Campaigns.php`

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

Uma instância nova do controller é criada por requisição; `$this->Route->Params->id` lê a rota casada ao vivo.

  </d-block-step>

  <d-block-step title="Escreva as rotas">

O manifesto do router nomeia os conjuntos de rotas ativos:

**Arquivo** `projects/Campaigns/router/router.index.php`

```php :filename="projects/Campaigns/router/router.index.php";
<?php

return [
   'Campaigns'
];
```

O conjunto de rotas é a forma inteira de um SPA no Bootgly, em três blocos e nesta ordem. **A API primeiro**: `Routes::map()` expande as cinco rotas REST sob `/api/campaigns` (`:id` só casa com dígitos) — em duas declarações, para que as escritas levem um middleware que as leituras não levam: `RateLimit` deixa um endereço de cliente fazer 30 escritas por minuto, contadas em memória compartilhada entre todos os workers, responde `429` com `Retry-After` além disso, e diz ao cliente onde ele está em `X-RateLimit-Limit`, `X-RateLimit-Remaining` e `X-RateLimit-Reset`. **Depois uma guarda**: qualquer outro caminho `/api` responde um problem `404` — um endpoint digitado errado nunca pode receber o HTML do app, o cliente dele não conseguiria interpretá-lo. **A interface por último**: `Web\App\SPA` em `/` e em uma rota coringa. Ele serve um arquivo real do build (`/assets/index-….js`, `/favicon.svg`) como ele mesmo e responde qualquer outro caminho — uma rota do lado do cliente como `/campaigns/2` — com `index.html`, o **fallback de histórico**: o React Router lê a URL e renderiza a página. Um nome com uma extensão que não está no build (`/assets/missing.js`, `/wp-login.php`) e um dotfile respondem `404`, nunca o HTML. `ETag` deixa um navegador revalidar qualquer um deles com um `304`:

**Arquivo** `projects/Campaigns/router/routes/Campaigns.routes.php`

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

`SPA` serve `statics/` por padrão; `excludes: ['api']` mantém `/api/...` fora do fallback mesmo que uma rota acima seja removida.

  </d-block-step>

  <d-block-step title="Rode a API">

Inicie o servidor da pasta do kit — a função de boot migra e popula o banco primeiro:

```bash :toolbar="true";
php bootgly project Campaigns start
```

A porta 8093 já está ocupada? `PORT=8096 php bootgly project Campaigns start` — a função de boot lê `PORT`; use essa porta também nos comandos abaixo e no destino do `server.proxy` de `client/vite.config.js`. PostgreSQL em outro lugar? `DB_HOST=… DB_PORT=… php bootgly project Campaigns start`. O servidor está desprendido: `php bootgly project Campaigns logs -f` acompanha o log em um segundo terminal.

A API funciona antes de existir qualquer interface — liste as campanhas, crie uma, envie uma inválida, chame um caminho que não existe e então peça o próprio app:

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

O encoder JSON escreve caracteres não ASCII como escapes `\u` — `\u2014` é o travessão, e o navegador o mostra como um. A última linha é esperada: `statics/` ainda não tem build, então o fallback não tem um `index.html` para responder. Os próximos três passos escrevem o app React e fazem o build dele.

  </d-block-step>

  <d-block-step title="Escreva o app React">

A pasta `client/` é um projeto Vite comum. O `package.json` fixa React, React Router, MUI com seu motor de estilos Emotion e os Material Icons, e a fonte Roboto — tudo empacotado no build, nada carregado de um CDN:

**Arquivo** `projects/Campaigns/client/package.json`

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

A configuração do Vite é onde as duas metades se encontram. `build.outDir` grava o app no `statics/` do projeto, a pasta que o `SPA` serve; `assetsInlineLimit: 0` mantém cada asset como um arquivo próprio, porque senão o Vite embutiria fontes pequenas como URLs `data:`, que a Content-Security-Policy do servidor recusa; e `server.proxy` envia as chamadas `/api` do servidor de desenvolvimento para o Bootgly (o passo "Desenvolva com hot reload"):

**Arquivo** `projects/Campaigns/client/vite.config.js`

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

A página da qual o Vite parte, e o ícone do app (arquivos em `public/` são copiados para o build como estão):

**Arquivo** `projects/Campaigns/client/index.html`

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

**Arquivo** `projects/Campaigns/client/public/favicon.svg`

```html :filename="projects/Campaigns/client/public/favicon.svg";
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1565c0"/><path d="M6 16l4-4 3 3 5-6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
```

`api.js` é o único lugar que fala com o servidor. Toda chamada vai para `/api` na mesma origem — a origem que serviu o app — então não há URL para configurar; `VITE_API_URL` existe só para um frontend servido em outro lugar (o passo do CORS). Uma resposta `problem+json` vira um `Error` carregando o `detail` do problem e seus `errors`; o `429` do rate limit não é JSON (um `Too Many Requests` curto, enviado como `text/html`), então o corpo só é lido como JSON quando o `Content-Type` diz que é:

**Arquivo** `projects/Campaigns/client/src/api.js`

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

`main.jsx` monta o app dentro do `ThemeProvider` do MUI — a paleta e a tipografia do Material Design, clara ou escura conforme o sistema operacional prefere — e do `BrowserRouter` do React Router, que mantém caminhos reais na barra de endereço (`/campaigns/2`, não `#/campaigns/2`): os caminhos que o fallback de histórico responde:

**Arquivo** `projects/Campaigns/client/src/main.jsx`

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

`App.jsx` é a moldura — uma app bar do Material e as três rotas do lado do cliente:

**Arquivo** `projects/Campaigns/client/src/App.jsx`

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

  <d-block-step title="Escreva as páginas">

O painel carrega a lista uma vez e deriva dela os cards de KPI. O switch em cada linha envia um `PATCH` com o novo status e recarrega os totais:

**Arquivo** `projects/Campaigns/client/src/pages/Dashboard.jsx`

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

O diálogo envia uma campanha nova — o orçamento digitado em dólares sai em centavos — e mostra a mensagem de cada campo de um problem `422` sob aquele campo (o orçamento mantém sua dica em dólares, já que o servidor conta em centavos); qualquer outra falha — um `429`, um servidor parado — mostra sua mensagem acima dos campos, como faz uma exclusão que falha na página da campanha:

**Arquivo** `projects/Campaigns/client/src/pages/CampaignForm.jsx`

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

A página da campanha lê `:id` da URL, então `/campaigns/2` pode ser aberta diretamente, recarregada ou compartilhada — o Bootgly a responde com `index.html` e este componente busca o resto. Uma campanha que não existe mostra o detail do problem `404`:

**Arquivo** `projects/Campaigns/client/src/pages/Campaign.jsx`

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

**Arquivo** `projects/Campaigns/client/src/pages/NotFound.jsx`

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

  <d-block-step title="Faça o build e abra">

Instale as dependências e faça o build — da pasta do kit, `--prefix` roda o npm em `client/`:

```bash :toolbar="true";
npm install --prefix projects/Campaigns/client
npm run build --prefix projects/Campaigns/client
```

`vite build` grava `index.html`, `favicon.svg` e `assets/` (os scripts e estilos com um hash do conteúdo no nome, e as fontes Roboto) em `projects/Campaigns/statics/`. O Bootgly lê a pasta a cada requisição, então o servidor pega o build sem reiniciar. Abra <http://localhost:8093>: crie uma campanha, pause uma, abra uma — depois recarregue a página da campanha, ou cole a URL dela em outra aba: ela abre nessa página.

As mesmas verificações de um terminal — a rota do cliente responde o app, um asset com hash fica em cache por um ano (o nome dele muda com o conteúdo), um arquivo ausente responde `404` e a API continua respondendo JSON:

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

`node_modules/` e o build são gerados — mantenha-os fora do repositório do projeto:

```bash :toolbar="true";
printf '%s\n' '/statics/' 'client/node_modules/' >> projects/Campaigns/.gitignore
```

> [!NOTE]
> O deploy são os mesmos dois comandos no servidor (ou em um job de CI), depois `php bootgly project Campaigns start`: um processo, uma porta, nenhum Node.js em tempo de execução. Faça o build de novo após cada mudança em `client/` — o servidor serve o que estiver em `statics/`. Esta API não tem login: adicione autenticação antes de expô-la. Atrás de um proxy reverso todo cliente chega do endereço do proxy e divide um só balde do rate limit — encadeie um [TrustedProxy](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#trustedproxy) com os endereços do proxy e dê ao `RateLimit` `trustForwarded: true`.

  </d-block-step>

  <d-block-step title="Desenvolva com hot reload">

Refazer o build após cada mudança é lento enquanto você desenha a interface. Mantenha o projeto Bootgly rodando — ele serve a API — e inicie o servidor de desenvolvimento do Vite em um segundo terminal:

```bash :toolbar="true";
npm run dev --prefix projects/Campaigns/client
```

Abra <http://localhost:5173>: o mesmo app, atualizado no navegador no momento em que você salva um arquivo em `client/src/`. A página vem do Vite; as chamadas `/api` dela também vão para o Vite, que as encaminha para o Bootgly na porta 8093 — o bloco `server.proxy` do `vite.config.js`. Para o navegador é tudo uma origem só, então nada mais muda: nada de CORS, nenhuma URL para configurar. Pare-o com `Ctrl+C`; `npm run build` transforma o resultado no build que o Bootgly serve.

**Quando o frontend roda em outra origem.** Um frontend que chama a API diretamente de outra origem — outra porta, outro domínio, um CDN — faz uma requisição cross-origin: o navegador pergunta à API primeiro (um preflight `OPTIONS`) e recusa a resposta a menos que a API permita aquela origem. Esse é o middleware `CORS` da assinatura. Experimente: reinicie o projeto com a origem do servidor de desenvolvimento permitida, e inicie o Vite com `VITE_API_URL` apontando para o Bootgly em vez de usar o proxy:

```bash :toolbar="true";
php bootgly project Campaigns stop
CORS_ORIGINS=http://localhost:5173,http://localhost:8093 php bootgly project Campaigns start
VITE_API_URL=http://localhost:8093 npm run dev --prefix projects/Campaigns/client
```

<http://localhost:5173> agora chama `http://localhost:8093/api/…` por conta própria. De outro terminal, o preflight que o navegador envia para um `POST`, e uma requisição de uma origem fora da lista:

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
> Liste também a **própria** origem da API — `http://localhost:8093` acima. Os navegadores enviam um cabeçalho `Origin` em todo `POST`, `PATCH` e `DELETE`, os de mesma origem incluídos, e o middleware `CORS` verifica toda requisição que traz um: com só o servidor de desenvolvimento na lista, o build que o Bootgly serve receberia `403` a cada gravação. Em produção, liste as origens exatas (`https://app.example.com`), nunca `*` para uma API que altera dados.

Pare o Vite com `Ctrl+C`, depois reinicie o projeto sem `CORS_ORIGINS` — o proxy não precisa dele.

  </d-block-step>

  <d-block-step title="Teste">

Um projeto carrega as próprias suítes. Substitua o registro gerado para que liste uma suíte `Project` com quatro testes — o contrato da assinatura, o mapeamento dos models como o ORM o lê, o build que o handler do SPA serve (rode-o depois de `npm run build`) e o JSON que os resources moldam. Nenhum precisa do servidor nem do banco:

**Arquivo** `projects/Campaigns/tests/autoboot.php`

```php :filename="projects/Campaigns/tests/autoboot.php";
<?php

use Bootgly\ACI\Tests\Suites;


return new Suites(
   directories: [
      'tests/project/',
   ]
);
```

**Arquivo** `projects/Campaigns/tests/project/autoboot.php`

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

**Arquivo** `projects/Campaigns/tests/project/1.1-signature.Test.php`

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

**Arquivo** `projects/Campaigns/tests/project/1.2-models.Test.php`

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

**Arquivo** `projects/Campaigns/tests/project/1.3-client.Test.php`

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

**Arquivo** `projects/Campaigns/tests/project/1.4-resources.Test.php`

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

A suíte `tests/example/` do scaffold não está mais listada; apague-a se quiser. Rode as suítes do projeto de dentro da pasta do projeto — o launcher está dois níveis acima, na raiz do kit:

```bash :toolbar="true";
cd projects/Campaigns && php ../../bootgly test
```

```text
[test] PASSED — 1 suites: 0 failed, 0 skipped, 1 passed
```

Pare o servidor quando terminar; o container guarda os dados (`docker stop campaigns-postgres` o pausa, `docker start campaigns-postgres` o traz de volta) — ou remova-o:

```bash :toolbar="true";
cd ../.. && php bootgly project Campaigns stop
docker rm -f campaigns-postgres
```

  </d-block-step>
</d-block-stepper>

## Próximos passos

- Login: o guia [Autenticação](/guide/authentication/overview/) adiciona login por sessão ou por token à API; o SPA envia o cookie sozinho, mesma origem.
- Gráficos: o MUI X Charts desenha as métricas diárias como uma linha — instale `@mui/x-charts` e passe a ele `campaign.metrics`.
- Números ao vivo: o recurso de resposta `SSE` (`$Response->SSE`) pode empurrar métricas novas para um painel aberto.
- Prefere Vue? A página [Publisher](/cookbook/web/publisher/overview/) constrói a mesma arquitetura com Vue, Vuetify e MySQL.

## Referência

- [Web App](/manual/Web/App/overview/) — `App`, `Configs`, `SPA` (o fallback de histórico, seus cabeçalhos de cache e opções), `Statics`.
- [Web API](/manual/Web/API/overview/) — `Routes::map()` (`only`, `except`, `middlewares`), `Problem`, a fronteira `Problems` e `Resource`.
- [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/) — conjuntos de rotas e parâmetros; [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) — `RateLimit`, `CORS`, `ETag`, `SecureHeaders`.
- [Query Builder](/manual/ADI/Databases/SQL/Builder/overview/) — `table()`, `select()`, `aggregate()`, `join()`, `group()`, `delete()` e os identificadores por enum ([Composing](/manual/ADI/Databases/SQL/Builder/Composing/overview/)).
- [Database DBAL](/guide/database-dbal/overview/) — o escopo de configuração `database`, os drivers, o recurso de resposta `Database`.
- [Driver PostgreSQL](/manual/ADI/Databases/SQL/Drivers/PostgreSQL/overview/) — protocolo nativo, placeholders `$1`, `RETURNING`, modos TLS.
- [Database ORM](/guide/database-orm/overview/) — `#[Table]`, `#[Key]`, `#[Column]`, `#[Relation]`, repositórios, `load()`, `save()`, `delete()`.
- [Database transactions](/guide/database-transactions/overview/) — `transact()`.
- [Database migrations](/guide/database-migrations/overview/) e [seeders](/guide/database-seeders/overview/) — `Migration`, `Blueprint`, `Seeder` e seus runners.
- [Validation](/guide/validation/overview/) — `Validation` e os validadores.
- [Testes](/testing/about/testing/overview/) — suítes, asserções e `bootgly test`.
