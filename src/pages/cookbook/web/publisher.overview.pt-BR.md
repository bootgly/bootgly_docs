# Construa um Web SPA com Vue

Construa o **Publisher**, um planejador de posts para redes sociais: uma lista paginada com uma caixa de busca e uma aba por status (rascunhos, agendados, publicados) que mostra quantos posts cada uma tem, um formulário para escrever um post para um canal e escolher quando ele sai, e o mesmo formulário para editá-lo ou apagá-lo. A interface é um single-page app **Vue** construído com **Vite** e estilizado com **Vuetify**, o framework de componentes Material Design para Vue; os dados vêm de uma **API JSON** que o Bootgly serve a partir do **MySQL** — e o mesmo projeto Bootgly também serve o app compilado, em uma só porta, com o fallback de histórico que permite recarregar ou compartilhar qualquer URL do lado do cliente.

> [!TIP]
> **Este é o jeito recomendado de construir um projeto web full-stack com o Bootgly**: um single-page app (React ou Vue) para a interface, uma API JSON do Bootgly para os dados, um só projeto Bootgly servindo os dois. Os templates do lado do servidor das páginas [Guestbook](/cookbook/web/guestbook/overview/), [Shop](/cookbook/web/shop/overview/) e [Polls](/cookbook/web/polls/overview/) continuam funcionando, e servem para páginas sem um app cliente — mas um projeto full-stack novo começa aqui, ou na página do [React](/cookbook/web/campaigns/overview/).

Você vai escrever 29 arquivos curtos (cerca de uma hora) e aprender como um `Web\App` serve uma API JSON com erros problem+json, como uma migration, um seeder e um model do ORM preparam o MySQL, como o ORM pagina uma seleção filtrada e buscada com os cabeçalhos REST, como o Query Builder conta linhas por status com `GROUP BY`, como um resource da API dá forma ao JSON, como o `RateLimit` protege as escritas, como o `Web\App\SPA` serve um build do Vite com fallback de histórico, como o servidor de desenvolvimento do Vite repassa a API enquanto você programa, como o CORS deixa um frontend em outra origem chamá-la e como um projeto é testado com `bootgly test`.

```text
$ curl -s -i -X POST http://localhost:8094/api/posts -H 'Content-Type: application/json' \
     -d '{"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}' | grep -E "^HTTP|^\{"
HTTP/1.1 201 Created
{"data":{"id":6,"channel":"linkedin","caption":"Our December newsletter is out","status":"scheduled","scheduled":"2026-12-24T09:30"}}
$ curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://localhost:8094/posts/6
200 text/html; charset=UTF-8
```

<d-block-stepper>
  <d-block-step title="Instale o Bootgly e o Node.js">

Um comando instala o Bootgly no Linux (ou WSL2): ele verifica **git** e **PHP 8.4+** (com as extensões que os recursos embutidos do Bootgly usam), oferece instalar o que faltar pelo seu gerenciador de pacotes e clona o Bootgly Kit em `./bootgly.kit`. `--no-wizard` pula o wizard interativo de projetos — um passo adiante cria o projeto com um comando explícito.

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash -s -- --no-wizard
cd bootgly.kit
```

A interface é construída com **Node.js 22.12 ou mais novo** e **npm** — o Vite precisa deles (ainda aceita o 20.19, uma linha já fora de suporte); o Bootgly em si, não. Confira o que você tem:

```bash :toolbar="true";
node --version && npm --version
```

Sem Node.js, ou com um mais antigo? Instale a release LTS atual a partir de [nodejs.org](https://nodejs.org/en/download) (a página dá o comando para o seu sistema, `nvm` incluído). O Node.js só faz o build da interface: o servidor que a executa é o Bootgly.

> [!TIP]
> O instalador também pergunta se deve instalar o comando `bootgly` globalmente — qualquer resposta serve, todas as páginas aqui usam `php bootgly …`. Já tem um kit? O instalador retoma o que encontrar em `./bootgly.kit` e oferece movê-lo para a release atual — aceite, esta página assume a 1.4.10 ou mais nova — depois entre nele com `cd` e vá para o próximo passo. Todos os comandos abaixo rodam da pasta do kit como `php bootgly …` — se você instalou a CLI globalmente (`php bootgly setup`), `bootgly …` também funciona. O guia [Começando](/guide/getting-started/overview/) explica o instalador e a estrutura do kit.

  </d-block-step>

  <d-block-step title="Suba o MySQL">

A API precisa de um servidor MySQL. O mais rápido é a imagem oficial em um container — um banco `publisher` com um usuário `publisher`, senha `secret`, na porta padrão:

```bash :toolbar="true";
docker run --name publisher-mysql -e MYSQL_ROOT_PASSWORD=secret -e MYSQL_DATABASE=publisher -e MYSQL_USER=publisher -e MYSQL_PASSWORD=secret -p 127.0.0.1:3306:3306 -d mysql:8
```

O MySQL leva alguns segundos para inicializar na primeira subida. Este laço retorna assim que o servidor aceita conexões — rode-o antes de seguir, ou o projeto tentaria migrar um banco que ainda não existe. Ele fica quieto enquanto o MySQL inicializa; se continuar imprimindo erros por mais de um minuto, o container não subiu (`docker ps -a`, `docker logs publisher-mysql` — um MySQL já na porta 3306 é o motivo usual):

```bash :toolbar="true";
until docker exec -e MYSQL_PWD=secret publisher-mysql mysqladmin ping -h 127.0.0.1 -u publisher --silent; do sleep 1; done
```

> [!NOTE]
> O Docker roda só o banco (no Linux, seu usuário precisa estar no grupo `docker`, ou prefixe os dois comandos com `sudo`). Já tem um servidor MySQL? Pule o container e aponte o projeto para ele com variáveis de ambiente na hora de iniciar: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` e `DB_PASS` — a configuração de banco que você escreve daqui a pouco as lê. O driver MySQL do Bootgly é nativo: ele fala o protocolo de rede sozinho (`caching_sha2_password` incluído), então nenhuma extensão `mysqli` ou PDO é necessária.

  </d-block-step>

  <d-block-step title="Crie o projeto">

Crie um projeto **WPI** (web) chamado `Publisher` na plataforma **Web**, na porta 8094. Na primeira execução isso também configura a plataforma (o submódulo git e os exemplos embarcados — `Demo/SPA` serve um build React e um Vue lado a lado), então leva um momento:

```bash :toolbar="true";
php bootgly projects create Publisher --platform=web --interfaces=WPI --port=8094 --yes
```

O projeto nasce em `projects/Publisher/` como um repositório git próprio (o scaffold vira o primeiro commit assim que o git souber seu nome e e-mail) — `Publisher.Project.php` (a assinatura), um `router/` com um conjunto de rotas de boas-vindas, `schedule.php` e `tests/`. Você vai substituir a assinatura e o manifesto do router, adicionar um conjunto de rotas `Publisher.routes.php` (apague `Welcome.routes.php` se quiser) e colocar o app Vue em `client/`; o próximo passo cria todas as pastas de uma vez. Tudo vai dentro de `projects/Publisher/`.

  </d-block-step>

  <d-block-step title="Crie as pastas">

Todas as pastas em que os próximos passos escrevem, em um comando — daqui em diante você só cria arquivos e cola o conteúdo deles. Rode da pasta do kit (`mkdir -p` não mexe nas pastas que o scaffold já criou):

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

`client/` guarda os fontes Vue; `vite build` grava o app pronto em `statics/`, a pasta que o Bootgly serve — você nunca edita essa à mão.

  </d-block-step>

  <d-block-step title="Escreva a assinatura do projeto">

Substitua o `Publisher.Project.php` gerado. A função `boot` migra e popula o MySQL antes de o servidor bifurcar e então inicia um `Web\App` com a **pilha de API**: sem CSRF — o app envia JSON da própria origem, nunca um formulário — e `Problems` como a fronteira de erros que transforma qualquer `Problem` lançado em `application/problem+json`. Dois detalhes são do SPA: a Content-Security-Policy deixa passar os estilos que o Vuetify injeta em tempo de execução, e um middleware `CORS` só entra na pilha quando `CORS_ORIGINS` nomeia as origens de um frontend servido em outro lugar (um passo adiante o usa):

**Arquivo** `projects/Publisher/Publisher.Project.php`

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

`Modes::Daemon` desprende o servidor do seu terminal (`php bootgly project Publisher stop` o para); `-f` o mantém em primeiro plano com os logs à sua frente.

  </d-block-step>

  <d-block-step title="Configure o banco de dados">

O escopo `database` declara a conexão MySQL — lida pela função de boot para as migrations e pelo recurso de resposta `Database` a cada requisição —, cada valor vinculado a uma variável de ambiente com as credenciais do container como padrão. O nó `Secure` vincula o modo TLS: o padrão do driver, `prefer`, cifra a conexão com o certificado autoassinado do container sem verificá-lo; em um servidor real, `DB_SSLMODE=verify-full` com `DB_SSLCAFILE` a torna estrita:

**Arquivo** `projects/Publisher/configs/database/database.Config.php`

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

  <d-block-step title="Escreva a migration e o seeder">

Uma tabela. `scheduled_at` é um `TIMESTAMP` que pode ficar vazio — `nullable` — porque um rascunho ainda não tem data; no MySQL ele guarda datas de 1970 a 2038-01-19:

**Arquivo** `projects/Publisher/database/migrations/20261208000000_create_posts.php`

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

O seeder grava cinco posts nos três estados, para que a lista tenha conteúdo desde a primeira requisição. Os seeders rodam a **cada** subida — o runner não guarda um registro de seeders aplicados —, e é por isso que o `INSERT` é um `upsert()` no id (`ON DUPLICATE KEY UPDATE` no MySQL): reiniciar regrava os cinco posts de exemplo (uma edição que você tenha feito neles é desfeita) e não mexe nos que você criar, do id 6 em diante:

**Arquivo** `projects/Publisher/database/seeders/posts.php`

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

  <d-block-step title="Escreva o model">

Um model do ORM é uma classe comum com atributos: `#[Table]` nomeia a tabela, `#[Key]` a chave primária gerada e `#[Column]` mapeia uma propriedade — com o nome da coluna quando difere, como `scheduled_at` → `scheduled`. Um `TIMESTAMP` do MySQL hidrata como `DateTimeImmutable`, e `NULL` como `null`:

**Arquivo** `projects/Publisher/Models/Post.php`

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

As queries nomeiam tabelas e colunas como cases de enums com valor string — a seleção do ORM e o Query Builder aceitam os dois, e um erro de digitação vira um erro de PHP na chamada em vez de um erro de SQL em tempo de execução. Um enum para as colunas pelas quais o controller filtra, busca e ordena, um para a tabela e um para o alias da contagem, que também é a chave de cada linha do resultado:

**Arquivo** `projects/Publisher/Models/Columns.php`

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

**Arquivo** `projects/Publisher/Models/Tables.php`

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

**Arquivo** `projects/Publisher/Models/Totals.php`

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

`namespace Publisher\Models;` espelha a pasta — é assim que o Bootgly carrega suas classes.

  </d-block-step>

  <d-block-step title="Escreva o resource">

Um resource é a visão que a API tem dos dados: `Web\API\Resource` pede um método, `transform()`, e oferece `collect()` para uma lista e `paginate()` para uma página. O model é como o banco enxerga um post; o resource é o que sai do servidor — a data como `2026-12-24T09:30`, o valor que um `<input type="datetime-local">` entrega e recebe. `FORMAT` mora aqui, e o controller interpreta as datas que recebe com a mesma constante:

**Arquivo** `projects/Publisher/Resources/Detail.php`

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

  <d-block-step title="Escreva o controller">

Um controller, uma ação por endpoint e nenhum SQL escrito à mão. `list` monta uma seleção do ORM — ordenada por data, rascunhos (sem data) primeiro; restrita a um status por `filter()` quando a requisição traz `?status=`; restrita pela legenda com `match(…, Matches::Insensitive)` quando traz `?search=` — e a entrega a `$Response->Database->paginate()`, que lê `?page=` e `?limit=`, executa a página e o seu `COUNT`, define os cabeçalhos `X-Total-Count` e `Link` e retorna o envelope: `items`, `page`, `pages`, `limit`, `total`. O `paginate()` do resource dá forma aos itens e mantém o resto. Ao lado da página, o Query Builder conta os posts de cada status para a mesma busca — `select()`, `count()`, `group()` — para que cada aba mostre o seu número. Um padrão `LIKE` trata `%` e `_` como curingas, então a busca os escapa primeiro: digitar `50%` encontra "50%", não toda legenda com um 50. `create` e `update` compartilham `fill()`: ele valida com o `Validation` do core, copia o que foi enviado para o post e lança um problem `422` com as mensagens, que o formulário Vue mostra embaixo de cada campo; um post que sai sem data é recusado do mesmo jeito, assim como um campo enviado em branco (um `scheduled` vazio limpa a data, em vez disso) e uma data fora de 1970-01-02 a 2038-01-18 — um dia para dentro do que o `TIMESTAMP` do MySQL guarda, para caber em qualquer fuso horário de sessão. Toda escrita é hidratada: em uma rota, `$Response->Database->await()` devolve uma operação que falhou, e é o `hydrate()` que a lança — então uma escrita que o banco recusa nunca responde `200` nem `204`. `create` salva um post novo — no MySQL o save hidratado grava o id gerado de volta na entidade, então a resposta `201` o traz:

**Arquivo** `projects/Publisher/Controllers/Posts.php`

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

Uma instância nova do controller é construída a cada requisição; `$this->Route->Params->id` lê a rota casada ao vivo.

  </d-block-step>

  <d-block-step title="Escreva as rotas">

O manifesto do router nomeia os conjuntos de rotas ativos:

**Arquivo** `projects/Publisher/router/router.index.php`

```php :filename="projects/Publisher/router/router.index.php";
<?php

return [
   'Publisher'
];
```

O conjunto de rotas é toda a forma de um SPA no Bootgly, em três blocos e nesta ordem. **A API primeiro**: `Routes::map()` expande as cinco rotas REST sob `/api/posts` (`:id` só casa dígitos) — em duas declarações, para que as escritas levem um middleware que as leituras não levam: o `RateLimit` deixa um endereço de cliente fazer 30 escritas por minuto, contadas em memória compartilhada entre todos os workers, responde `429` com `Retry-After` além disso e informa ao cliente onde ele está em `X-RateLimit-Limit`, `X-RateLimit-Remaining` e `X-RateLimit-Reset`. **Depois uma guarda**: qualquer outro caminho `/api` responde um problem `404` — um endpoint digitado errado nunca pode receber o HTML do app, o cliente dele não conseguiria interpretá-lo. **A interface por último**: `Web\App\SPA` em `/` e em um catch-all. Ele serve um arquivo real do build (`/assets/index-….js`, `/favicon.svg`) como ele mesmo e responde a qualquer outro caminho — uma rota do lado do cliente como `/posts/2` — com `index.html`, o **fallback de histórico**: o Vue Router lê a URL e renderiza a página. Um nome com uma extensão que não está no build (`/assets/missing.js`, `/wp-login.php`) e um dotfile respondem `404`, nunca o HTML. O `ETag` deixa o navegador revalidar qualquer um deles com um `304`:

**Arquivo** `projects/Publisher/router/routes/Publisher.routes.php`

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

O `SPA` serve `statics/` por padrão; `excludes: ['api']` mantém `/api/...` fora do fallback mesmo que uma rota acima seja removida.

  </d-block-step>

  <d-block-step title="Rode a API">

Inicie o servidor da pasta do kit — a função de boot migra e popula o banco primeiro:

```bash :toolbar="true";
php bootgly project Publisher start
```

A porta 8094 já está ocupada? `PORT=8095 php bootgly project Publisher start` — a função de boot lê `PORT`; use essa porta também nos comandos abaixo e no destino do `server.proxy` de `client/vite.config.js`. MySQL em outro lugar? `DB_HOST=… DB_PORT=… php bootgly project Publisher start`. O servidor está desprendido: `php bootgly project Publisher logs -f` acompanha o log em um segundo terminal.

A API funciona antes de existir qualquer interface — liste os posts agendados, agende um, busque `our` nas legendas, um post por página, envie um inválido, peça para agendar um post que não tem data e então peça o próprio app:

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

Uma lista é o próprio envelope de paginação — `items` e as chaves da página — mais os `counts` de cada aba; um post vem em `data`. `OUR` encontrou três legendas — a busca ignora maiúsculas e minúsculas — e `Link` aponta para a próxima de três páginas. O encoder JSON escreve caracteres não ASCII como escapes `\u` (`\u2744\ufe0f` é o ❄️ do post 1); o navegador os mostra como são. A última linha é esperada: `statics/` ainda não tem build, então o fallback não tem um `index.html` com que responder. Os próximos três passos escrevem o app Vue e fazem o build dele.

  </d-block-step>

  <d-block-step title="Escreva o app Vue">

A pasta `client/` é um projeto Vite comum. O `package.json` fixa as versões de Vue, Vue Router, Vuetify, da fonte Material Design Icons e da fonte Roboto — tudo empacotado no build, nada carregado de uma CDN:

**Arquivo** `projects/Publisher/client/package.json`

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

A configuração do Vite é onde as duas metades se encontram. O `vite-plugin-vuetify` importa cada componente Vuetify que um template usa, então só esses vão para o build; `build.outDir` grava o app no `statics/` do projeto, a pasta que o `SPA` serve; `assetsInlineLimit: 0` mantém cada asset como um arquivo próprio, porque senão o Vite embutiria fontes pequenas como URLs `data:`, que a Content-Security-Policy do servidor recusa; e `server.proxy` envia as chamadas `/api` do servidor de desenvolvimento para o Bootgly (o passo "Desenvolva com hot reload"):

**Arquivo** `projects/Publisher/client/vite.config.js`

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

A página da qual o Vite parte, e o ícone do app (arquivos em `public/` são copiados para o build como estão):

**Arquivo** `projects/Publisher/client/index.html`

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

**Arquivo** `projects/Publisher/client/public/favicon.svg`

```html :filename="projects/Publisher/client/public/favicon.svg";
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#6a1b9a"/><path d="M7 6h7a3 3 0 0 1 0 6H9v6H7z" fill="#fff"/></svg>
```

O `api.js` é o único lugar que fala com o servidor. Toda chamada vai para `/api` na mesma origem — a origem que serviu o app —, então não há URL para configurar; `VITE_API_URL` existe só para um frontend servido em outro lugar (o passo do CORS). Uma resposta `problem+json` vira um `Error` com o `detail` do problem e seus `errors`; o `429` do rate limit não é JSON (um `Too Many Requests` curto, enviado como `text/html`), então o corpo só é lido como JSON quando o `Content-Type` diz que é. Um post volta desembrulhado de `data`, uma página como o seu envelope. Os canais e status que a API aceita ganham aqui seus rótulos, ícones e cores:

**Arquivo** `projects/Publisher/client/src/api.js`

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

O `main.js` cria o Vuetify — componentes Material Design, com o tema `system` seguindo o modo claro ou escuro do sistema operacional — e monta o app com o seu router:

**Arquivo** `projects/Publisher/client/src/main.js`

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

`createWebHistory()` mantém caminhos reais na barra de endereço (`/posts/2`, não `#/posts/2`): os caminhos que o fallback de histórico responde. `(\\d+)` faz de `/posts/abc` uma página "não encontrada", como `:id<int>` faz no servidor:

**Arquivo** `projects/Publisher/client/src/router.js`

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

O `App.vue` é a moldura — uma app bar Material e a página que o router escolhe:

**Arquivo** `projects/Publisher/client/src/App.vue`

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

  <d-block-step title="Escreva as views">

A lista guarda a aba, a busca e a página na URL — `/posts?status=scheduled&search=hiring&page=2` —, então um reload, o botão voltar ou um link compartilhado abrem a mesma lista. Cada mudança pede à API cinco posts daquela página (uma busca espera você parar de digitar); as abas mostram os `counts` como badges e o `v-pagination`, as `pages`:

**Arquivo** `projects/Publisher/client/src/views/Posts.vue`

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

Uma view escreve um post novo (`/posts/new`) e edita um existente (`/posts/6`): ela faz `POST` ou `PATCH` e mostra a mensagem de cada campo de um problem `422` embaixo desse campo; qualquer outra falha de um salvamento ou de uma exclusão — um `429`, um servidor parado — mostra sua mensagem acima do formulário. O campo de data aparece quando o post deixa de ser rascunho:

**Arquivo** `projects/Publisher/client/src/views/Post.vue`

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

**Arquivo** `projects/Publisher/client/src/views/NotFound.vue`

```vue :filename="projects/Publisher/client/src/views/NotFound.vue";
<template>
  <h1 class="text-h4 mb-4">Page not found</h1>
  <v-btn variant="outlined" to="/posts">Back to the posts</v-btn>
</template>
```

  </d-block-step>

  <d-block-step title="Faça o build e abra">

Instale as dependências e faça o build — da pasta do kit, `--prefix` roda o npm em `client/`:

```bash :toolbar="true";
npm install --prefix projects/Publisher/client
npm run build --prefix projects/Publisher/client
```

O `vite build` grava `index.html`, `favicon.svg` e `assets/` (os scripts e estilos com um hash do conteúdo no nome, e as fontes) em `projects/Publisher/statics/`. O Bootgly lê a pasta a cada requisição, então o servidor pega o build sem reiniciar. Abra <http://localhost:8094>: busque, troque de aba, escreva um post, agende-o, edite-o — depois recarregue uma página de edição, ou cole a URL dela em outra aba: ela abre naquele post.

As mesmas checagens de um terminal — a rota do cliente responde o app, um asset com hash fica em cache por um ano (o nome dele muda com o conteúdo), um arquivo ausente responde `404` e a API continua respondendo JSON:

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

`node_modules/` e o build são gerados — mantenha-os fora do repositório do projeto:

```bash :toolbar="true";
printf '%s\n' '/statics/' 'client/node_modules/' >> projects/Publisher/.gitignore
```

> [!NOTE]
> O deploy são os mesmos dois comandos no servidor (ou em um job de CI), depois `php bootgly project Publisher start`: um processo, uma porta, nenhum Node.js em tempo de execução. Faça o build de novo após cada mudança em `client/` — o servidor serve o que estiver em `statics/`. Esta API não tem login: adicione autenticação antes de expô-la. Atrás de um proxy reverso todo cliente chega do endereço do proxy e divide um só balde do rate limit — encadeie um [TrustedProxy](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#trustedproxy) com os endereços do proxy e dê ao `RateLimit` `trustForwarded: true`.

  </d-block-step>

  <d-block-step title="Desenvolva com hot reload">

Refazer o build a cada mudança é lento enquanto você desenha a interface. Mantenha o projeto Bootgly rodando — ele serve a API — e inicie o servidor de desenvolvimento do Vite em um segundo terminal:

```bash :toolbar="true";
npm run dev --prefix projects/Publisher/client
```

Abra <http://localhost:5173>: o mesmo app, atualizado no navegador no instante em que você salva um arquivo em `client/src/`. A página vem do Vite; as chamadas `/api` dela também vão para o Vite, que as repassa ao Bootgly na porta 8094 — o bloco `server.proxy` do `vite.config.js`. Para o navegador é tudo uma só origem, então nada mais muda: sem CORS, sem URL para configurar. Pare-o com `Ctrl+C`; `npm run build` transforma o resultado no build que o Bootgly serve.

**Quando o frontend roda em outra origem.** Um frontend que chama a API diretamente de outra origem — outra porta, outro domínio, uma CDN — faz uma requisição cross-origin: o navegador pergunta à API primeiro (um preflight `OPTIONS`) e recusa a resposta a menos que a API permita aquela origem. Esse é o middleware `CORS` da assinatura. Experimente: reinicie o projeto com a origem do servidor de desenvolvimento permitida, e inicie o Vite com `VITE_API_URL` apontando para o Bootgly em vez de usar o proxy:

```bash :toolbar="true";
php bootgly project Publisher stop
CORS_ORIGINS=http://localhost:5173,http://localhost:8094 php bootgly project Publisher start
VITE_API_URL=http://localhost:8094 npm run dev --prefix projects/Publisher/client
```

<http://localhost:5173> agora chama `http://localhost:8094/api/…` por conta própria. De outro terminal, o preflight que o navegador envia para um `PATCH`, e uma requisição de uma origem fora da lista:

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
> Liste também a origem **da própria** API — `http://localhost:8094` acima. Os navegadores enviam um cabeçalho `Origin` em todo `POST`, `PATCH` e `DELETE`, inclusive nos de mesma origem, e o middleware `CORS` confere toda requisição que traz um: com só o servidor de desenvolvimento na lista, o build que o Bootgly serve receberia `403` a cada salvamento. Em produção, liste as origens exatas (`https://app.example.com`), nunca `*` para uma API que altera dados.

Pare o Vite com `Ctrl+C` e reinicie o projeto sem `CORS_ORIGINS` — o proxy não precisa dele.

  </d-block-step>

  <d-block-step title="Teste">

Um projeto carrega as próprias suítes. Substitua o registro gerado para que liste uma suíte `Project` com quatro testes — o contrato da assinatura, o mapeamento do model como o ORM o lê, o build que o handler do SPA serve (rode-o depois do `npm run build`) e o JSON a que o resource dá forma. Nenhum precisa do servidor nem do banco:

**Arquivo** `projects/Publisher/tests/autoboot.php`

```php :filename="projects/Publisher/tests/autoboot.php";
<?php

use Bootgly\ACI\Tests\Suites;


return new Suites(
   directories: [
      'tests/project/',
   ]
);
```

**Arquivo** `projects/Publisher/tests/project/autoboot.php`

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

**Arquivo** `projects/Publisher/tests/project/1.1-signature.Test.php`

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

**Arquivo** `projects/Publisher/tests/project/1.2-models.Test.php`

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

**Arquivo** `projects/Publisher/tests/project/1.3-client.Test.php`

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

**Arquivo** `projects/Publisher/tests/project/1.4-resources.Test.php`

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

A suíte `tests/example/` do scaffold não está mais listada; apague-a se quiser. Rode as suítes do projeto de dentro da pasta do projeto — o launcher está dois níveis acima, na raiz do kit:

```bash :toolbar="true";
cd projects/Publisher && php ../../bootgly test
```

```text
[test] PASSED — 1 suites: 0 failed, 0 skipped, 1 passed
```

Pare o servidor quando terminar; o container guarda os dados (`docker stop publisher-mysql` o pausa, `docker start publisher-mysql` o traz de volta) — ou remova-o:

```bash :toolbar="true";
cd ../.. && php bootgly project Publisher stop
docker rm -f publisher-mysql
```

  </d-block-step>
</d-block-stepper>

## Próximos passos

- Login: o guia [Autenticação](/guide/authentication/overview/) adiciona login por sessão ou token à API; o SPA envia o cookie sozinho, mesma origem.
- Publique na hora certa: um [job agendado](/guide/scheduler/overview/) pode passar para `published` todo post `scheduled` cuja data já passou — um `UPDATE` pelo Builder a cada minuto.
- Um calendário: o `v-calendar` do Vuetify distribui os posts agendados por dia a partir da mesma chamada `/api/posts?status=scheduled`.
- Prefere React? A página do [Campaigns](/cookbook/web/campaigns/overview/) constrói a mesma arquitetura com React, MUI e PostgreSQL.

## Referência

- [Web App](/manual/Web/App/overview/) — `App`, `Configs`, `SPA` (o fallback de histórico, seus cabeçalhos de cache e opções), `Statics`.
- [Web API](/manual/Web/API/overview/) — `Routes::map()` (`only`, `except`, `middlewares`), `Problem`, a fronteira `Problems` e `Resource`.
- [Router](/manual/WPI/HTTP/HTTP_Server_CLI/Router/overview/) — conjuntos de rotas e parâmetros; [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) — `RateLimit`, `CORS`, `ETag`, `SecureHeaders`.
- [Query Builder](/manual/ADI/Databases/SQL/Builder/overview/) — `table()`, `select()`, `count()`, `group()`, `match()` e os identificadores em enum ([Leitura](/manual/ADI/Databases/SQL/Builder/Reading/overview/)).
- [Database DBAL](/guide/database-dbal/overview/) — o escopo de configuração `database`, os drivers, o recurso de resposta `Database`.
- [Driver MySQL](/manual/ADI/Databases/SQL/Drivers/MySQL/overview/) — protocolo nativo, placeholders `?`, ids inseridos, modos TLS.
- [Database ORM](/guide/database-orm/overview/) — `#[Table]`, `#[Key]`, `#[Column]`, repositórios, seleções; [Paginação](/manual/ADI/Databases/SQL/Repository/Pagination/overview/) — `paginate()`, seu envelope e seus cabeçalhos.
- [Database migrations](/guide/database-migrations/overview/) e [seeders](/guide/database-seeders/overview/) — `Migration`, `Blueprint`, `Seeder` e seus runners.
- [Validação](/guide/validation/overview/) — `Validation` e os validadores.
- [Testes](/testing/about/testing/overview/) — suítes, asserções e `bootgly test`.
