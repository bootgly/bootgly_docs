# Banco SQL

`Bootgly\ADI\Databases\SQL` é a fachada pela qual uma aplicação conversa com um banco SQL —
PostgreSQL, MySQL/MariaDB ou SQLite. O `query()` dela transforma SQL raw, um Query Builder ou uma
query compilada em uma `Operation` SQL pendente no pool de conexões da fachada, e envia leituras
para réplicas de leitura quando você as configura; o `await()` conduz uma operação até o fim. A
fachada também abre o Query Builder (`table()`), o Schema Builder (`structure()`), transações
(`begin()`) e repositórios do ORM (`map()`).

As chaves de conexão e os padrões delas estão em
**[Configuração do banco](/manual/ADI/Database/Config/overview/)**, e o que o pool faz com uma
operação — esperas, prazos, cancelamento, retirada, saúde das réplicas — está em
**[Pool de conexões](/manual/ADI/Database/Pool/overview/)**.

## Abra um banco

Onde o código roda decide como ele abre o banco:

- **Em uma rota `HTTP_Server_CLI`**, não crie um. Use `$Response->Database`, o response resource
  que o projeto registra com `Database::provide()` (veja
  **[Registrar para rotas HTTP](/guide/database-dbal/overview/#registrar-para-rotas-http)**): ele
  envolve um `SQL` por worker e aguarda pela resposta em vez de bloquear o worker — veja
  **[Aguardar trabalho de banco](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#aguardar-trabalho-de-banco)**.
- **Em um projeto** — a função de boot dele, um comando, ou um script rodando dentro dele —, crie-o a
  partir do escopo de config `database` do projeto, como no primeiro bloco abaixo.
- **Fora de um projeto**, passe a conexão como array, como no segundo.

```php
use Bootgly\ADI\Databases\SQL;
use Bootgly\API\Environment\Configs\DatabaseConfig;

$Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());
```

O `configure()` retorna um `SQL\Config` pronto. A linha precisa desse escopo: veja
**[Usar em um script ou comando](/guide/database-dbal/overview/#usar-em-um-script-ou-comando)**
para saber com o que ela falha quando o escopo não existe, e como carregar você mesmo um diretório
de configs.

```php
use Bootgly\ADI\Databases\SQL;

$Database = new SQL([
   'driver' => 'pgsql',
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => 'secret',
]);
```

Toda chave é opcional, e a chave que você omite assume o padrão — o de um PostgreSQL local, seja
qual for o `driver`, então um `new SQL` sem argumentos conecta em `127.0.0.1:5432` como `postgres`
(veja **[Chaves e padrões](/manual/ADI/Database/Config/overview/#chaves-e-padrões)**). Criar a
fachada valida a config e não abre nada: a primeira operação abre a conexão. Cada fachada tem os
próprios pools — um para o primário, um por réplica de leitura —, então crie uma por processo e
reaproveite-a.

## Chaves de config

O `SQL` lê todas as chaves de **[Configuração do banco](/manual/ADI/Database/Config/overview/#chaves-e-padrões)**
mais as seis abaixo: `statements`, `routing.sticky`, `migrations`, `datetime` e `parameters`, que
`Bootgly\ADI\Databases\SQL\Config` adiciona, e `replicas`, que o `Config` base lê, mas só o `SQL`
abre — o `SQL\Config` dá a cada réplica o `statements` e os `parameters` dela.

| Chave | Padrão | O que define |
|---|---|---|
| `statements` | `256` | Quantos prepared statements cada conexão guarda em cache |
| `routing.sticky` | `5.0` | Por quantos segundos as leituras de um escopo ficam no primário depois que ele escreve |
| `migrations` | `'_bootgly_migrations'` | A tabela onde o runner de migrations registra as migrations aplicadas |
| `datetime` | `false` | Só MySQL: compila colunas portáteis `Types::Timestamp` como `DATETIME` em vez de `TIMESTAMP` (`Types::Timestamptz` mantém `TIMESTAMP`; o padrão muda para `true` na v2.0.0) |
| `parameters` | `[]` | Os parâmetros de sessão enviados na abertura da conexão — só PostgreSQL ([Parâmetros de sessão](#parâmetros-de-sessão)) |
| `replicas` | `[]` | As réplicas de leitura, cada uma aberta como um pool próprio |

```php
use Bootgly\ADI\Databases\SQL\Config;

$Config = new Config([
   // ... connection keys
   'statements' => 64,
   'routing' => ['sticky' => 2.0],
   'migrations' => 'schema_history',
   'replicas' => [
      ['host' => '10.0.0.21'],
      ['host' => '10.0.0.22', 'statements' => 16],
   ],
]);

$Config->statements;                // 64
$Config->routing;                   // ['sticky' => 2.0]
$Config->replicas[0]['statements']; // 64
$Config->replicas[1]['statements']; // 16
```

O `new SQL($Config)` o aceita como está — um array passado ao `new SQL()` vira esta mesma classe —
e abre um pool por réplica, em `$Database->ReplicaPools`.

- `statements` é convertido para inteiro com piso em `0`, que desliga o cache: cada statement passa
  a ser preparado para a própria operação e fechado assim que ela termina. Passado o limite, o
  statement usado há mais tempo é descartado (veja Prepared statements nas páginas dos drivers
  **[PostgreSQL](/manual/ADI/Databases/SQL/Drivers/PostgreSQL/overview/#prepared-statements)** e
  **[MySQL](/manual/ADI/Databases/SQL/Drivers/MySQL/overview/#prepared-statements)**).
- `routing.sticky` é em segundos, convertido para float com piso em `0.0`, que desliga a janela:
  uma leitura então vai para uma réplica mesmo logo depois de uma escrita. Só importa com
  `replicas` — veja [Escopo de read-after-write](#escopo-de-read-after-write).
- `migrations` tem os espaços das pontas removidos, e um valor vazio assume o padrão. O adaptador de
  config do projeto não tem nó para ela, então o `bootgly project <name> migrate` sempre registra em
  `_bootgly_migrations` (veja
  **[Como o escopo vira uma conexão](/guide/database-dbal/overview/#como-o-escopo-vira-uma-conexão)**):
  defina-a numa config em array, ou passe um nome de tabela ao `Runner` de migrations (veja
  **[Migrations](/manual/ADI/Databases/SQL/Schema/Migrations/overview/)**).
- `datetime` só é lida pelo dialeto de schema do MySQL (`structure()` e migrations): quando `true`,
  colunas portáteis `Types::Timestamp` compilam para `DATETIME` (`1000`–`9999`, sem fuso como o
  `TIMESTAMP` do PostgreSQL) em vez de `TIMESTAMP` (`1970`–`2038`), enquanto `Types::Timestamptz`
  mantém `TIMESTAMP` (veja
  **[Timestamps além de 2038 no MySQL](/manual/ADI/Databases/SQL/Schema/Dialects/overview/#timestamps-além-de-2038-no-mysql)**).
  Aceita um booleano ou um escalar booleano (`1`/`0`, `'true'`/`'false'`, `'yes'`/`'no'`,
  `'on'`/`'off'`, `Casters::Boolean` estrito); `null` assume o padrão (`false` na 1.x, mudando para
  `true` na v2.0.0), e qualquer outro valor lança `InvalidArgumentException` com
  ``Database `datetime` must be a boolean.`` Só no primário — réplicas nunca compilam DDL.
- `replicas` é uma lista de endpoints, e uma entrada sem um `host` não vazio é descartada. Uma
  chave que a entrada omite vem do primário — `statements` também, a menos que a entrada defina o
  próprio —, e as flags de TLS dela seguem as regras de
  **[TLS](/manual/ADI/Database/Config/overview/#tls)**.
  **[Configurar réplicas](/guide/database-read-replicas/overview/#configurar-réplicas)** mostra
  como declará-las numa config de projeto.

Como nas chaves de conexão, uma string não numérica conta como `0` — o que desliga `statements` e
`routing.sticky` — e um valor que não é escalar (exceto `datetime` e `parameters`, que lançam
exceção em tipos inválidos), ou um `routing` que não é array, assume o padrão.
Na fachada, `$Database->SQLConfig` é este `SQL\Config`, e `$Database->Config` é o mesmo objeto,
tipado como o `Config` base.

### Parâmetros de sessão

`parameters` define parâmetros de execução do PostgreSQL para toda sessão que os pools abrem. O
driver os envia na mensagem de startup, então eles já valem antes da primeira query, e um `RESET`
volta para eles em vez de voltar para os padrões do servidor:

```php
use Bootgly\ADI\Databases\SQL;

$Database = new SQL([
   // ... connection keys
   'parameters' => [
      'search_path' => 'app, public',
      'statement_timeout' => 5000,
      'application_name' => 'billing',
   ],
]);

$Operation = $Database->await($Database->query('SHOW search_path'));
$Operation->Result->cell; // 'app, public'
```

O mapa é verificado quando a config é montada, e uma entrada que falha numa verificação lança
`InvalidArgumentException` nomeando a chave:

- Um nome é um identificador de parâmetro de execução: letras, dígitos, `_` e `.`, começando por
  letra ou `_`. Nomes customizados como `myapp.tenant` valem. O PostgreSQL lê nomes sem diferenciar
  maiúsculas de minúsculas, então dois nomes que só diferem na caixa são recusados:
  ``Database parameter `SEARCH_PATH` is given twice (as `search_path`): parameter names are case-insensitive.``
- Um valor é uma string, enviada como escrita (inclusive vazia), ou um inteiro, enviado em decimal:
  `5000` é guardado e enviado como `'5000'`. Floats e booleanos são recusados, porque não têm uma
  única forma em texto: escreva `'0.5'` ou `'on'`. Um byte NUL num valor também é recusado.
- `user`, `database`, `options` e `replication` são reservados: os dois primeiros vêm de
  `username` e `database`, e os outros dois mudariam o que a sessão é. Nomes que começam com
  `_pq_.` são extensões de protocolo, não parâmetros. Essas verificações ignoram a caixa.
- O driver fixa três configurações em toda mensagem de startup (`PINNED_PARAMETERS`):
  `client_encoding` `UTF8`, `DateStyle` `ISO` e `standard_conforming_strings` `on`, o encoding, o
  texto de data e a citação de literais que ele lê e escreve. Uma configuração de startup vence a do
  servidor, a do banco e a do papel (role). `parameters` não pode nomeá-las (`FIXED_PARAMETERS`), em
  nenhuma caixa:
  ``Database parameter `DateStyle` cannot be set: the driver fixes DateStyle to ISO, the date and time text its decoder reads.``
- Os outros formatos ficam com o servidor, e `parameters` pode defini-los: o `bytea` decodifica de
  qualquer formato de `bytea_output`, `hex` ou `escape`; um intervalo volta como o texto do
  servidor, no `IntervalStyle` da sessão (`1 day 02:00:00` por padrão, `P1DT2H` com `iso_8601`).
- Os floats decodificam do texto do servidor e voltam exatos no PostgreSQL 12 em diante, a menos que
  o servidor, um banco ou um papel (role) baixe o `extra_float_digits` para 0 ou menos, o que os
  arredonda. Nesse caso, defina `'extra_float_digits' => 3` em `parameters` numa conexão direta (um
  pooler pode recusar um nome de startup que não rastreia), ou defina-o no papel, como em
  `ALTER ROLE app SET extra_float_digits = 3`. O `3` também os mantém exatos num servidor mais
  antigo, cujo padrão arredonda um `float8` para 15 dígitos. `parameters` só admite o
  `extra_float_digits` como `1`, `2` ou `3`, escrito como string ou inteiro, e recusa qualquer outro
  valor:
  ``Database parameter `extra_float_digits` must be 1, 2 or 3: floats decode from the server's text, and 0 or less rounds them.``
- Atrás de um pooler de conexões, um parâmetro que o pooler não rastreia pode recusar a conexão. Os
  nomes fixados são os que o PgBouncer rastreia por padrão, então ele aceita a mensagem de startup
  como está; um nome seu, como `search_path`, faz um PgBouncer padrão fechar a conexão com
  `unsupported startup parameter`. A partir do PgBouncer 1.20, a configuração
  `track_extra_parameters` mantém um valor por cliente, mas só para um parâmetro que o servidor
  reporta ao cliente (ParameterStatus), como o `search_path` em servidores recentes, não o
  `statement_timeout`. A configuração `ignore_startup_parameters` aceita o nome e descarta o valor
  em silêncio, então um `statement_timeout` usado como proteção não é aplicado. Para um valor que o
  servidor não reporta, rode `SET` depois de conectar, ou defina-o no papel (role) ou no banco, como
  em `ALTER ROLE app SET statement_timeout = 5000`.
- `application_name` é `Bootgly`, a menos que o mapa nomeie um; é o nome que o `pg_stat_activity`
  mostra para a sessão.
- Quais nomes e valores o servidor aceita é decisão do servidor: um nome desconhecido faz a primeira
  operação falhar com o erro do servidor, como em
  `unrecognized configuration parameter "no_such_setting"`.
- Uma réplica herda o mapa do primário nome a nome: uma entrada dela substitui a do primário com o
  mesmo nome, em qualquer caixa, e o resto é acrescentado. Uma réplica não consegue remover um nome
  herdado; dê a ele o valor de que a réplica precisa.
- A mensagem de startup inteira precisa caber nos 10000 bytes do PostgreSQL (`STARTUP_LIMIT`),
  contada com o `username` e o `database` do endpoint, as configurações fixadas e o
  `application_name` padrão; uma mais longa é recusada nomeando o tamanho:
  ``Database startup message is 10001 bytes, over PostgreSQL's 10000-byte limit: shorten `parameters`, `username` or `database`.``
- MySQL e SQLite não têm parâmetros de startup. Um mapa não vazio num endpoint cujo `driver` não é
  `pgsql`, primário ou réplica (mapa herdado incluído), é recusado quando a config é montada, antes
  de qualquer conexão abrir:
  ``Database `parameters` are PostgreSQL only: the mysql driver has no startup session parameters, so set the session after connecting instead.``
  Um `driver` que não é nenhum nome de driver embutido, como o alias `postgres` numa réplica que
  herda o mapa do primário, é nomeado como tal:
  ``Database `parameters` need the pgsql driver: `postgres` is not a built-in driver name (pgsql, mysql or sqlite): session parameters reach only the built-in pgsql driver (replica 10.0.0.21).``
  Um mapa vazio equivale a nenhum.
- Numa config de projeto, defina-os com nós `Parameters`: veja
  **[Como o escopo vira uma conexão](/guide/database-dbal/overview/#como-o-escopo-vira-uma-conexão)**.

```php
use Bootgly\ADI\Databases\SQL\Config;

$Config = new Config([
   // ... connection keys
   'parameters' => ['search_path' => 'app'],
   'replicas' => [
      ['host' => '10.0.0.21'],
      ['host' => '10.0.0.22', 'parameters' => ['default_transaction_read_only' => 'on']],
   ],
]);

$Config->replicas[0]['parameters']; // ['search_path' => 'app']
$Config->replicas[1]['parameters']; // ['search_path' => 'app', 'default_transaction_read_only' => 'on']
```

## Execute uma query

O `query()` aceita SQL raw com os parâmetros dele, um Query Builder, ou uma `Query` compilada. Com
uma tabela `users` que tem as linhas `(1, 'Ada')` e `(2, 'Grace')`:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\ADI\Databases\SQL\Builder\Query;

enum Tables: string { case Users = 'users'; }
enum Columns: string { case Id = 'id'; case Name = 'name'; }

$Raw = $Database->query('SELECT id, name FROM users WHERE id = $1', [1]);

$Built = $Database->query(
   $Database->table(Tables::Users)
      ->select(Columns::Id, Columns::Name)
      ->filter(Columns::Id, Operators::Equal, 1)
);

$Compiled = $Database->query(new Query('SELECT id, name FROM users WHERE id = $1', [1], reading: true));

$Database->await($Raw)->Result->row;      // ['id' => 1, 'name' => 'Ada']
$Database->await($Built)->Result->row;    // ['id' => 1, 'name' => 'Ada']
$Database->await($Compiled)->Result->row; // ['id' => 1, 'name' => 'Ada']
```

Cada forma retorna na hora uma `Operation` SQL (`Bootgly\ADI\Databases\SQL\Operation`). Ela já está
atribuída a um pool, mas nada é enviado até ela ser avançada; o `await()` a avança até o fim e a
retorna. O SQLite é a exceção: uma operação que consegue a conexão roda dentro de `query()`. Os
placeholders seguem o driver — `$1` no PostgreSQL, `?` no MySQL, `?1` ou `:name` no SQLite (veja
**[Parâmetros](/manual/ADI/Databases/SQL/Drivers/SQLite/overview/#parâmetros)**) — e um builder
escreve os certos. Um builder ou uma `Query` carregam os próprios parâmetros, então o segundo
argumento é ignorado para eles.

A forma também decide onde uma operação pode rodar quando há réplicas configuradas. Uma string raw
é classificada pela palavra-chave inicial e um builder pelo que ele compila (veja
**[Regras de roteamento](/guide/database-read-replicas/overview/#regras-de-roteamento)**); uma
`Query` compilada diz isso com `reading`, cujo padrão, `false`, a mantém no primário e a conta como
escrita. Sem réplicas, toda operação vai para o pool primário. O terceiro argumento, `$Scope`, é
tratado em [Escopo de read-after-write](#escopo-de-read-after-write).

### O que lança e o que falha

O `query()` só lança quando não consegue montar a instrução ou encontrar um driver para ela, e aí
não retorna nada:

- uma instrução vazia ou só com espaços lança `InvalidArgumentException` com `SQL cannot be empty.`;
- um builder que não compila lança a própria `InvalidArgumentException` — um `delete()` sem
  `filter()`, por exemplo, lança `SQL update/delete requires at least one filter.`;
- um `driver` sob o qual nenhum driver SQL está registrado lança
  `Database driver is not registered: postgres.` (veja
  **[Nomes de driver](/manual/ADI/Database/Config/overview/#nomes-de-driver)**).

Tudo o que o banco, a rede ou o pool respondem faz a operação falhar: o `query()` a retorna, e a
falha cai no `error` dela.

## Leia o resultado

```php
use RuntimeException;

$Select = $Database->await($Database->query('SELECT id, name FROM users ORDER BY id'));

$Select->SQL;             // SELECT id, name FROM users ORDER BY id
$Select->Result->columns; // ['id', 'name']
$Select->Result->rows;    // [['id' => 1, 'name' => 'Ada'], ['id' => 2, 'name' => 'Grace']]
$Select->Result->cell;    // 1

$Update = $Database->await($Database->query('UPDATE users SET name = $1 WHERE id = $2', ['Grace Hopper', 2]));

$Update->parameters;       // ['Grace Hopper', 2]
$Update->Result->status;   // UPDATE 1
$Update->Result->affected; // 1

$Insert = $Database->query('INSERT INTO users (id, name) VALUES ($1, $2)', [1, 'Ada']);

try {
   $Database->await($Insert);
}
catch (RuntimeException $Exception) {
   $Exception->getMessage(); // duplicate key value violates unique constraint "users_pkey"
   $Insert->code;            // 23505
   $Insert->Result;          // null
}
```

Uma operação resolvida tem um `Result`: as `rows`, indexadas pelo nome da coluna, com as views
`row` (a primeira linha), `cell` (o primeiro valor dela), `count` e `empty`; as `columns`; a tag
de comando em `status`; a contagem `affected` de linhas afetadas; e `inserted`, o id que um
`INSERT` gerou no MySQL e no SQLite. Os drivers preenchem `status`, `affected` e `inserted` de
formas um pouco diferentes — veja **[Resultado](/manual/ADI/Database/overview/#resultado)**. A
própria operação guarda a instrução que rodou, em `SQL`, e os `parameters` dela.

Uma operação que falhou não tem `Result`. O `error` dela guarda a mensagem, e o `code` o código de
falha do driver — SQLSTATE do PostgreSQL, errno do MySQL, extended result code do SQLite — como
string, ou `null` quando a falha não traz nenhum, como num prazo vencido ou numa recusa do pool. O
`await()` lança uma `RuntimeException` cuja mensagem é o `error`, e a operação mantém os dois.
Decida pelo `code`, não pela mensagem:

| Driver | `error` para uma chave duplicada | `code` |
| --- | --- | --- |
| PostgreSQL | `duplicate key value violates unique constraint "users_pkey"` | `23505` |
| MySQL | `1062: Duplicate entry '1' for key 'users.PRIMARY'` | `1062` |
| SQLite | `Unable to execute statement: UNIQUE constraint failed: users.id` | `1555` para uma chave primária, `2067` para uma coluna `UNIQUE` |

Uma operação SQL também tem `rows`, `columns`, `status` e `affected` próprios. Eles são as cópias
de trabalho do driver, preenchidas enquanto ele lê, então leia-os só quando o `error` for `null`:
um statement do PostgreSQL que falha no meio deixa ali as linhas que chegaram antes do erro, enquanto
o `Result` dele continua `null`. Todos os campos estão listados em
**[Operação](/manual/ADI/Database/overview/#operação)**.

## Conduza operações

O `await()`, o `advance()` e o `cancel()` da fachada trabalham pelo pool dono da operação
(`$Operation->Pool`): o pool primário, ou o de uma réplica, para uma leitura roteada para ela.

### Aguarde uma operação

O `await()` é o `Pool::wait()` desse pool: ele avança a operação até ela terminar, dormindo no
socket dela, e a retorna — ou lança uma `RuntimeException` com o `$Operation->error` quando ela
falha (veja **[Aguarde de forma síncrona](/manual/ADI/Database/Pool/overview/#aguarde-de-forma-síncrona)**).
Ele bloqueia o processo e conduz só a operação que recebe: uma operação em outra conexão não é
avançada enquanto isso. Aguardar várias operações uma depois da outra, portanto, as roda uma depois
da outra, e uma operação estacionada em `pending` que você aguarda antes das que seguram as conexões
é recusada com `Database pool has no capacity for the operation.` Aguarde as operações na ordem em
que você as criou.

### Rode operações lado a lado

Duas instruções que levam 0,3 segundo cada, no PostgreSQL — no MySQL, escreva `SLEEP(0.3)` onde
elas chamam `pg_sleep(0.3)`:

```php
$Report = $Database->query('SELECT pg_sleep(0.3), 1 AS report');
$Audit = $Database->query('SELECT pg_sleep(0.3), 2 AS audit');

while ($Report->finished === false || $Audit->finished === false) {
   $Database->advance($Report);
   $Database->advance($Audit);
   usleep(1000);
}

$Report->error;               // null
$Audit->Result->row['audit']; // 2
```

O `advance()` move uma operação até onde o socket dela permite — conexão, TLS, autenticação,
escrita, leitura — e retorna sem esperar. Um laço sobre várias operações, portanto, as roda ao
mesmo tempo: as duas instruções acima rodam em duas conexões ao mesmo tempo, e o laço termina
depois de uns 0,3 segundo, onde `await($Report)` seguido de `await($Audit)` leva uns 0,6. O
`advance()` não lança para uma operação que falhou, então confira o `error` de cada uma quando o
laço terminar; ele faz falhar, sim, uma operação cujo prazo passou (veja
**[Defina um prazo](/manual/ADI/Database/Pool/overview/#defina-um-prazo)**). Como ele nunca espera,
faça uma pausa entre as passadas em vez de girar em vão.

### Cancele ou retire

O `cancel()` pede ao servidor que pare um statement em execução — `CancelRequest` no PostgreSQL,
`KILL QUERY` no MySQL — e é advisory: a operação ainda resolve, falha ou expira por conta própria.
O pedido só sai para o statement que a sessão dela está executando. Uma operação que ainda não
chegou ao servidor — recém-criada, estacionada em `pending`, esperando atrás da de outro chamador
para ser escrita, ou ainda conectando — falha localmente na hora, em vez disso, e nada é enviado;
uma que já terminou mantém o resultado. Uma que o servidor tem mas ainda não está rodando — em
pipeline atrás de outro batch no PostgreSQL, ou ainda sendo escrita — fica como está: o `cancelled`
continua `false`, e ela roda até o fim, então aguarde-a como qualquer outra.
O `withdraw()` herdado abandona operações localmente, quando quem as chamou para de esperar, e não
envia nada. Os dois estão descritos em
**[Cancele um statement em execução](/manual/ADI/Database/Pool/overview/#cancele-um-statement-em-execução)**
e **[Operações retiradas](/manual/ADI/Database/Pool/overview/#operações-retiradas)**.

## Pontos de entrada

```php
use Bootgly\ADI\Databases\SQL\Transaction;

$Builder = $Database->table(Tables::Users);
$Schema = $Database->structure();

$Transaction = $Database->begin();
$Database->await($Transaction->Operation);
$Database->await($Transaction->query('UPDATE users SET name = $1 WHERE id = $2', ['Ada', 1]));
$Database->await($Transaction->commit());

$renamed = $Database->transact(function (Transaction $Transaction): int {
   $Rename = $Transaction->query('UPDATE users SET name = $1 WHERE id = $2', ['Ada', 1]);

   return $Transaction->await($Rename)->affected;
});
```

- O `table()` inicia um Query Builder sobre uma tabela — ou sobre uma fonte derivada, um builder ou
  uma query compilada, com um alias — compilado com o dialeto da fachada; passe-o ao `query()`.
  Veja **[Query Builder](/manual/ADI/Databases/SQL/Builder/overview/)**.
- O `structure()` retorna o Schema Builder da fachada, criado na primeira chamada e reaproveitado
  depois — veja **[Schema Builder](/manual/ADI/Databases/SQL/Schema/overview/)**.
- O `begin()` inicia uma transação em uma conexão do pool primário. O `BEGIN` dela é atribuído na
  hora, como `$Transaction->Operation`: aguarde-o antes da primeira instrução. Commit, rollback,
  savepoints e recusas estão em **[Transações](/manual/ADI/Databases/SQL/Transaction/overview/)**.
- O `transact()` roda uma closure dentro de uma transação e bloqueia até ela terminar: aguarda o
  `BEGIN`, passa a `Transaction` para a closure, faz o commit e devolve o resultado da closure, ou
  faz o rollback e relança o que a closure lançou. É a forma para comandos, jobs e scripts — as
  receitas estão em **[Transações de banco](/guide/database-transactions/overview/)** — e as rotas
  usam o `$Response->Database->transact()`, que não bloqueia o worker.

### Repositórios

```php
use Bootgly\ADI\Databases\SQL\Model\Column;
use Bootgly\ADI\Databases\SQL\Model\Key;
use Bootgly\ADI\Databases\SQL\Model\Table;

#[Table('users')]
class User
{
   #[Key]
   public null|int $id = null;

   #[Column]
   public string $name = '';
}

$Users = $Database->map(User::class, Awaiting: $Database);

$User = $Users->hydrate($Database->await($Users->find(1)))->entity;
$User->name; // Ada
```

O `map()` retorna um repositório do ORM para uma classe de entidade. O repositório compõe
operações — `find()`, `fetch()`, `save()`, `delete()` — que você aguarda e depois entrega ao
`hydrate()`, que transforma as linhas delas em entidades (veja
**[ORM Repository](/manual/ADI/Databases/SQL/Repository/overview/)**). A metadata da entidade é
compilada uma vez por fachada. Os dois argumentos opcionais são:

- `$Scope` — o escopo de read-after-write das operações do repositório, como no `query()`;
- `$Awaiting` — a ponte de await. O `SQL` implementa `Awaiting`, então com `Awaiting: $Database` a
  hidratação carrega as relações que uma seleção nomeia, e as `lazy: true`, aguardando pela
  fachada. Sem ponte, uma relação nomeada volta como uma operação para você aguardar, e hidratar
  uma entidade com uma relação `lazy: true` que a seleção não carrega lança
  `ORM lazy loading requires an await bridge.` (veja
  **[ORM Repository Relations](/manual/ADI/Databases/SQL/Repository/Relations/overview/)**).

O `$Transaction->map()` usa a transação como ponte por padrão, e o `$Response->Database->map()`, o
resource, com o escopo da requisição.

## Escopo de read-after-write

Com réplicas configuradas, o `query()` envia cada leitura para a próxima réplica saudável e cada
escrita para o primário. Uma réplica pode ficar atrás do primário, então, depois de uma escrita, as
leituras do mesmo **escopo** ficam no primário por `routing.sticky` segundos (`5.0` por padrão).
Abaixo, um segundo banco faz o papel da réplica, então cada leitura mostra qual pool a respondeu:

```php
use stdClass;

use Bootgly\ADI\Databases\SQL;

$Database = new SQL([
   'driver' => 'pgsql',
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => 'secret',
   'replicas' => [
      ['host' => '127.0.0.1', 'database' => 'app_replica'],
   ],
]);

$Where = 'SELECT current_database()';

$Database->await($Database->query($Where))->Result->cell; // app_replica

$Database->await($Database->query('UPDATE users SET name = $1 WHERE id = $2', ['Ada', 1]));
$Database->await($Database->query($Where))->Result->cell; // app

$Job = new stdClass;
$Database->await($Database->query($Where, [], $Job))->Result->cell; // app_replica

$Database->touch($Job);
$Database->await($Database->query($Where, [], $Job))->Result->cell; // app
```

- O escopo é qualquer objeto. Por padrão é o `Fiber` atual — fora de um Fiber, a própria fachada —,
  então num script uma escrita mantém todas as leituras seguintes daquela fachada no primário
  durante a janela. Passe um objeto seu como terceiro argumento do `query()` para manter trabalhos
  sem relação separados: `$Job` não tinha escrito, então a leitura dele ainda foi para a réplica.
- O `touch()` marca um escopo como tendo acabado de escrever — o escopo padrão quando você não passa
  nenhum. Use-o para uma escrita que a fachada não viu, como uma feita por outro processo ou por
  outra instância de `SQL`: as leituras desse escopo então ficam no primário durante a janela.
- Uma escrita por `$Transaction->query()` também marca o escopo dela (veja
  **[Transações](/manual/ADI/Databases/SQL/Transaction/overview/)**), e em rotas `HTTP_Server_CLI`
  o `$Response->Database` dá a cada requisição um escopo próprio.
- O `transact()` marca o escopo padrão quando o `COMMIT` mais externo dele dá certo, então a
  janela conta a partir do commit, e não da escrita feita dentro dele. Um `transact()` que fez
  rollback, e um aninhado que só liberou o savepoint dele, não marcam nada.
- Uma leitura que falha numa réplica é repetida uma vez no primário, e uma réplica que continua
  falhando ao conectar é pulada por um tempo — veja
  **[Saúde das réplicas](/manual/ADI/Database/Pool/overview/#saúde-das-réplicas)**.
- `routing.sticky` `0` desliga a janela. A janela é só de tempo, não uma espera para a réplica
  alcançar o primário:
  **[Escopo de read-after-write](/guide/database-read-replicas/overview/#escopo-de-read-after-write)**
  trata das leituras que precisam de frescor estrito.

## Eventos

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ADI\Databases\SQL\Events;

Emitter::$Instance->listen(Events::Failed, function (Emission $Emission): void {
   [$Operation] = $Emission->payload;

   error_log("SQL failed ({$Operation->code}): {$Operation->error} in {$Operation->SQL}");
});
```

`Bootgly\ADI\Databases\SQL\Events` anuncia o que acontece com conexões e operações SQL:

| Evento | Quando | Payload |
| --- | --- | --- |
| `Connected` | Uma conexão terminou de autenticar (PostgreSQL, MySQL), ou o SQLite abriu o banco dele | `Connection` |
| `Executed` | Uma operação resolveu — toda instrução, incluindo o `BEGIN`, o `COMMIT` e os savepoints de uma transação | `Operation` |
| `Slow` | Uma operação resolveu pelo menos `Operation::$slow` segundos depois de ser criada | `Operation`, `$elapsed` (float, segundos) |
| `Failed` | Uma operação falhou — uma vez por tentativa: falhar de novo só substitui o `error` e o `code` dela. Uma leitura que falha numa réplica é repetida no primário, que então anuncia `Executed` ou um segundo `Failed` | `Operation` |

- `Failed` cobre toda falha: os erros do servidor, que trazem um `code`, e os do próprio framework
  — um prazo vencido, uma recusa do pool, uma retirada, uma recusa de transação como
  `SQL transaction operation is still active.` —, cujo `code` é `null`. O store de segurança
  `Users` do Bootgly também o anuncia para uma atualização de hash de senha que não foi gravada: essa
  operação resolveu, então o `error` dela é `null`.
- Uma leitura que falha numa réplica anuncia `Failed`, e é repetida uma vez no primário (veja
  [Escopo de read-after-write](#escopo-de-read-after-write)), que anuncia de novo: `Executed` —
  quem chamou vê um sucesso — ou `Failed` uma segunda vez para a mesma operação. Uma leitura
  cancelada ou retirada não é repetida. Quando o primeiro `Failed` é ouvido, a repetição pode já ter começado,
  então ele leva uma cópia: a operação como a tentativa que falhou a deixou, com o `error` dela. Para
  contar cada operação uma vez, ignore o `Failed` de uma repetição: ali `$Operation->retriable` é `true`.
  Essa contagem perde um caso: quando várias leituras dividem uma conexão da réplica, uma chamada feita
  para uma delas pode encontrar outra que falhou. Essa outra só é repetida se o próprio chamador a
  avançar de novo, como faz o `await()` do banco; um chamador que para quando a operação termina fica
  com o erro da réplica.
- `Slow` fica desligado até você definir o estático `Operation::$slow`
  (`Bootgly\ADI\Databases\SQL\Operation`), em segundos; em `0.0`, o padrão, a verificação não custa
  nada. Defina-o no boot, antes do primeiro `query()`: uma operação criada enquanto ele valia `0.0`
  não tem horário de início, então uma que resolve depois que você o define, por enquanto, anuncia
  `Slow` com o tempo decorrido contado a partir da época Unix. Ele vem depois do `Executed`, só
  para uma operação que resolveu, e o tempo decorrido conta a partir do `query()`, então inclui
  qualquer espera por uma conexão livre — veja
  **[Capture queries lentas](/guide/events/overview/#capture-queries-lentas)**.
- `Connected` dispara uma vez por conexão, incluindo as das réplicas; o `$Connection->Config` nomeia
  o endpoint.
- Esses eventos implementam `Bootgly\ABI\Events\Emitter\Observing`: o barramento de eventos isola
  cada listener, então um que lança é reportado por `Throwables::notify()` e nunca alcança a
  operação, o pool ou o listener seguinte. Um listener roda quando a chamada que encerrou a operação —
  `query()`, `advance()`, `await()`, `cancel()` — está para retornar, e esse chamador espera por ele,
  então mantenha-o curto. Os eventos de transação — `Begin`, `Commit`, `Rollback` — mantêm, em
  vez disso, o contrato de direção (veja
  **[ADI — Banco SQL](/guide/events/overview/#adi--banco-sql)**).
- Um listener pode consultar o mesmo banco, para gravar uma linha de auditoria, por exemplo: num pool
  ocupado, a consulta dele pode dividir uma conexão com outros chamadores, e cada um ainda recebe a
  própria resposta. Proteja-o contra reentrada, já que essa consulta anuncia os próprios eventos. Um
  `await()` ali segura o chamador acima e os eventos ainda por anunciar e, com o pool cheio, pode
  falhar com `Database pool has no capacity for the operation.` Enquanto o pool tem
  espaço para uma conexão nova, a consulta de um listener não recebe uma que ainda responde a uma
  instrução retirada. Com o pool cheio, o `await()` bloqueante é recusado na hora com esse erro, e uma
  espera que devolve o controle — a do recurso de banco de uma resposta — aguarda a vez atrás dessa
  instrução.
- `Connected` é a exceção a esse momento: ele roda na hora, quando a conexão nova está pronta e antes
  da primeira instrução dela. Prepare a sessão ali pelo driver dela:
  `$Protocol = $Connection->Protocol; $Protocol->advance($Protocol->query('SET …'));` envia a
  instrução à frente de todas as outras, sem nada a esperar. Para ler a resposta, espere por essa
  operação como por qualquer outra: `$Database->await($Protocol->query('SET …'))` lança quando o
  servidor a recusa, e a conexão ainda serve ao chamador dela. Nenhum outro chamador recebe a conexão
  antes de o listener retornar, então ele também pode esperar por qualquer outra coisa. Se a operação
  para a qual a conexão foi aberta for retirada ou cancelada enquanto isso, a conexão é fechada: uma
  instrução que o listener ainda espera falha com `Database connection was closed before it was ready.`,
  e o próximo chamador recebe uma conexão nova, preparada de novo pelo listener. Com o pool cheio, uma
  espera que devolve o controle pode levar até um segundo por ela, e o `await()` ou o `transact()`
  bloqueante é recusado na hora enquanto isso (veja
  [Vagas retidas](/manual/ADI/Database/Pool/overview/#vagas-retidas)).
- Um listener de `Connected` que consulta pelo pool — `$Database->query()` — pede outra conexão, que
  também roda o listener: proteja-o contra reentrada. Sem espaço para uma, o `await()` é recusado na
  hora, e uma espera que devolve o controle segura o chamador até uma conexão ficar livre ou o tempo se
  esgotar, que num pool de uma conexão é sempre o segundo caso.
- Uma instrução retirada anuncia `Failed` uma vez, quando é retirada. A resposta que o servidor ainda
  envia para ela é drenada sem evento.
- Cada processo worker tem o próprio `Emitter` e o próprio `Operation::$slow`: um listener
  registrado, ou um limite definido, em um processo não alcança os outros (veja
  **[Eventos](/guide/events/overview/)**).

## Erros

| Mensagem | Lançada por | Causa |
| --- | --- | --- |
| `SQL builder dialect is not registered: mariadb` | `new SQL()` | O `driver` não é um nome de driver SQL nem um alias de dialeto conhecido |
| `SQL cannot be empty.` | `query()` | A instrução está vazia ou só tem espaços |
| `SQL update/delete requires at least one filter.` | `query()` | Um builder que não compila — aqui, um `delete()` sem `filter()` |
| `Database driver is not registered: postgres.` | `query()`, `begin()` | Nenhum driver SQL está registrado sob o `driver` |
| `SQL derived table requires an alias.` | `table()` | Um builder ou uma query compilada passados como fonte sem um `$Alias` |
| `ORM entity requires one Table attribute: Note` | `map()` | A classe da entidade não tem o attribute `#[Table]` |
| `Class "App\Missing" does not exist` | `map()` | A classe da entidade não existe — a `ReflectionException` do PHP |
| `duplicate key value violates unique constraint "users_pkey"` | `await()` | O erro do servidor, guardado no `error` da operação |
| `Database operation timed out after 30 seconds.` | `await()` | O `timeout` da operação passou |
| `Database pool has no capacity for the operation.` | `await()` | A operação aguardada ainda está estacionada em `pending` |
| `SQL transaction is not active.` | `transact()` | A closure encerrou o nível superior por conta própria, ou um `transact()` aninhado foi chamado depois que a transação inteira já tinha sido encerrada |
| `SQL transaction operation is still active.` | `transact()` | A closure retornou com uma instrução ainda em andamento |

O `new SQL()`, o `query()`, o `table()`, o `begin()` e o `map()` lançam uma
`InvalidArgumentException` — exceto o `map()` para uma classe que não existe, que lança uma
`ReflectionException`; o `await()` lança uma `RuntimeException` com o `error` da operação que
falhou, e o `transact()` faz o mesmo para o `BEGIN` e o `COMMIT` dele — além de relançar o que a
closure lançou. Os erros das próprias chaves de conexão estão em
**[Configuração do banco](/manual/ADI/Database/Config/overview/#erros)**, os do pool em
**[Pool de conexões](/manual/ADI/Database/Pool/overview/#erros)**, e as falhas de conexão em
**[Falhas](/manual/ADI/Database/overview/#falhas)**.

## Referência

### SQL :updated="v1.7.0";

`Bootgly\ADI\Databases\SQL` estende `Bootgly\ADI\Database` e implementa `Awaiting` (`await()`) e
`Querying` (`query()` e `pipelining`), os contratos sobre os quais os repositórios rodam. Os
herdados `Config`, `Pool`, `Pools`, `Connection` e `drivers` estão na Referência do
**[Núcleo do DBAL](/manual/ADI/Database/overview/#database)**.

```php
__construct (array|Config $config = [])
```

Cria a fachada a partir de um array nativo do ADI ou de um `SQL\Config` — um array vira um
`SQL\Config` —, depois o dialeto do `driver`, o pool primário e um pool por réplica. Lança
`InvalidArgumentException` para um `driver` sem dialeto e para os erros da própria config. Não abre
nenhuma conexão.

```php
query (string|Builder|Query $query, array $parameters = [], null|object $Scope = null): Operation
```

Cria uma operação SQL a partir de SQL raw e `$parameters`, de um Query Builder ou de uma `Query`
compilada — esses dois carregam os próprios parâmetros — e a atribui a um pool: o primário, ou, para
uma leitura com réplicas configuradas, a próxima réplica saudável (o primário quando nenhuma está)
a menos que `$Scope` tenha escrito dentro da janela `routing.sticky`. Uma escrita marca `$Scope`,
por padrão o Fiber atual, senão a fachada. Nada é enviado até a operação ser avançada, exceto no
SQLite. Lança `InvalidArgumentException` para uma instrução vazia, um builder que não compila ou um
driver que não está registrado; qualquer outra falha faz a operação falhar.

```php
await (Operation $Operation): Operation
```

Avança a operação pelo pool dono dela até ela terminar, e a retorna. Lança uma `RuntimeException`
com o `$Operation->error` quando ela falha, e recusa uma operação estacionada em `pending`.
Bloqueia o processo; veja
**[Aguarde de forma síncrona](/manual/ADI/Database/Pool/overview/#aguarde-de-forma-síncrona)**.

```php
advance (Operation $Operation): Operation
```

Move a operação pelo pool dono dela até onde o socket dela permite — conexão, TLS, autenticação,
escrita, leitura — e a retorna, sem esperar. Não lança para uma operação que falhou: leia o `error`
dela.

```php
cancel (Operation $Operation): Operation
```

Pede ao servidor, pelo pool dono da operação, que a pare, e a retorna; a operação ainda resolve,
falha ou expira por conta própria. O pedido só sai para o statement que a sessão dela está
executando: uma operação que ainda não chegou ao servidor falha localmente na hora, e uma que o
servidor tem mas ainda não está rodando é devolvida intocada e roda até o fim (veja
[Cancele ou retire](#cancele-ou-retire)). Veja
**[Cancele um statement em execução](/manual/ADI/Database/Pool/overview/#cancele-um-statement-em-execução)**.

```php
touch (null|object $Scope = null): void
```

Marca `$Scope` — por padrão o Fiber atual, senão a fachada — como tendo escrito agora, então as
leituras dele ficam no primário por `routing.sticky` segundos.

```php
table (BackedEnum|Stringable|Builder|Query $Table, null|BackedEnum|Stringable $Alias = null): Builder
```

Inicia um Query Builder com o dialeto da fachada, sobre uma tabela ou sobre uma fonte derivada — um
builder ou uma query compilada, que precisa de um `$Alias`; sem ele, lança
`InvalidArgumentException`.

```php
structure (): Schema
```

Retorna o Schema Builder da fachada, criado na primeira chamada.

```php
pin (bool $dedicated = true): Closure
```

Retorna uma closure runner de consulta fixada em uma única conexão ao primário
`Closure(string $SQL, array $parameters = []): array{rows: array, affected: int}`, pronta para
componentes em banco de camadas inferiores como [`ABI\Resources\Cache`](/guide/cache/overview/#driver-database)
(`driver: 'database'`), [`ACI\Locks`](/guide/locks/overview/) e
[`ACI\Queues`](/guide/queues/overview/) sem fazer camadas inferiores dependerem de `ADI`. Com
`$dedicated = true` (padrão) em bancos de rede ou SQLite em arquivo, cria uma fachada `SQL`
primária isolada (`replicas: []`, `pool: ['min' => 0, 'max' => 1]`) para que advisory locks de
sessão, operações CAS de cache e reivindicações de fila nunca alcancem réplicas de leitura nem
disputem conexão com outras consultas; em SQLite `:memory:` ou quando `$dedicated = false`,
reutiliza a fachada atual. Seguro em fork: quando invocado em um PID filho após `pcntl_fork()`,
estaciona automaticamente a fachada `SQL` herdada (impedindo que o GC do filho feche o socket do
pai) e abre uma nova conexão primária para o processo filho (exceto SQLite `:memory:` / vazio,
que permanece local ao processo). Lança `RuntimeException` com a mensagem de erro do servidor (e
o código numérico quando disponível) se
uma consulta falhar.

```php
begin (): Transaction
```

Inicia uma transação no pool primário. O `BEGIN` dela é atribuído na hora, em
`$Transaction->Operation`. Lança `InvalidArgumentException` quando nenhum driver SQL está
registrado sob o `driver`.

```php
transact (Closure $Work): mixed
```

Roda `$Work($Transaction)` dentro de uma transação e bloqueia até ela terminar. Aguarda o `BEGIN`,
faz o commit de todos os níveis que a closure deixou abertos e devolve o resultado da closure.
Qualquer throwable desfaz a transação — nível a nível, caindo para o `abort()` quando um nível não
pode ser desfeito — e é relançado; um `BEGIN` ou um `COMMIT` que falha é lançado como
`RuntimeException` com o `error` da operação. Em qualquer saída, a transação terminou e a conexão
dela voltou para o pool, ou foi derrubada quando o teardown precisou passar por cima de uma
operação que já estava no servidor. Uma chamada feita dentro da closure, no mesmo contexto — a
mesma Fiber, ou fora de qualquer uma — se aninha na transação aberta como um savepoint e recebe a
mesma `Transaction`; uma chamada de outro contexto abre a própria. Um nível aninhado que não pode ser
desfeito nem liberado encerra a transação inteira. Depois do `COMMIT` mais externo,
ele marca o escopo padrão de read-after-write. Dentro de uma Fiber, bloqueia o worker durante a
transação inteira.

```php
map (string $Entity, null|object $Scope = null, null|Awaiting $Awaiting = null): Repository
```

Cria um repositório do ORM para a classe `$Entity`, rodando as operações dele pela fachada.
`$Scope` é o escopo de read-after-write dessas operações; `$Awaiting` é a ponte de await de que
relações eager e lazy precisam, nenhuma por padrão. Lança `InvalidArgumentException` quando a classe
não tem um mapeamento válido, e `ReflectionException` quando ela não existe.

```php
withdraw (Operation ...$Operations): void
```

Herdado de `Database`: retira operações localmente, sem enviar nada ao servidor. Veja a Referência
do **[Núcleo do DBAL](/manual/ADI/Database/overview/#database)**.

```php
public Config $SQLConfig
```

O `SQL\Config` da fachada — o mesmo objeto que `$Config`, tipado com as chaves SQL. Configure pelo
construtor; **[Propriedades](/manual/ADI/Database/Config/overview/#propriedades)** diz o que uma
atribuição posterior alcança.

```php
public private(set) Dialect $Dialect
```

O dialeto do Query Builder para o `driver`, compartilhado por `table()`, `structure()`, `map()` e as
transações da fachada.

```php
public private(set) Models $Models
```

O cache da metadata de entidades compilada, compartilhado pelos repositórios da fachada e das
transações dela.

```php
public protected(set) bool $pipelining = true
```

`true`: a fachada aceita uma nova operação enquanto outras estão pendentes. Uma `Transaction`
informa `false`, e os repositórios o leem para decidir se a contagem total de uma página pode sair
junto com a página.

```php
public array $ReplicaPools
```

Um `Pool` por entrada de `replicas`, em ordem (`array<int,Pool>`). Leia a saúde de uma réplica por
ele — `healthy`, `failures` (veja
**[Saúde das réplicas](/manual/ADI/Database/Pool/overview/#saúde-das-réplicas)**) —, mas não o
escreva: o construtor o monta.

### Configuração SQL

`Bootgly\ADI\Databases\SQL\Config` estende `Bootgly\ADI\Database\Config` com as chaves SQL; o que
ela herda está na Referência de
**[Configuração do banco](/manual/ADI/Database/Config/overview/#referência)**.

```php
__construct (array $config = [])
```

Monta a config de conexão, depois lê `migrations`, `statements`, `routing`, `datetime` e
`parameters`, dá a cada réplica o `statements` e os `parameters` dela, e reduz a uma conexão o pool
de um banco SQLite `:memory:` ou de nome vazio — primário ou réplica. Lança
`InvalidArgumentException` para um `datetime` que não é booleano, para um mapa `parameters`, do
primário ou de uma réplica, que falha nas verificações de
[Parâmetros de sessão](#parâmetros-de-sessão), inclusive um mapa num driver que não é `pgsql` e
uma mensagem de startup acima de `STARTUP_LIMIT`, e para um byte NUL em `username` ou `database`,
que todo driver SQL enquadra como string terminada em NUL.

```php
public const string DEFAULT_MIGRATIONS = '_bootgly_migrations';
```

O padrão de `migrations`.

```php
public const int DEFAULT_STATEMENTS = 256;
```

O padrão de `statements`.

```php
public const float DEFAULT_ROUTING_STICKY = 5.0;
```

O padrão de `routing.sticky`, em segundos.

```php
public const bool DEFAULT_DATETIME = false;
```

O padrão de `datetime`: `false` (`TIMESTAMP`) durante a 1.x, mudando para `true` (`DATETIME`) na
v2.0.0.

```php
public const array RESERVED_PARAMETERS = [
   'database',
   'options',
   'replication',
   'user',
];
```

Os nomes que `parameters` recusa, em qualquer caixa: a mensagem de startup envia `user` e `database`
a partir da config de conexão, e `options` e `replication` mudariam o que a sessão é.

```php
public const array PINNED_PARAMETERS = [
   'client_encoding' => 'UTF8',
   'DateStyle' => 'ISO',
   'standard_conforming_strings' => 'on',
];
```

As configurações que o driver PostgreSQL envia em toda mensagem de startup, nesta ordem: o
encoding, o texto de data e a citação de literais que ele lê e escreve. Cada uma é um nome que o
PgBouncer rastreia por padrão.

```php
public const array FIXED_PARAMETERS = [
   'client_encoding' => 'the encoding every value is read and written in',
   'DateStyle' => 'the date and time text its decoder reads',
   'standard_conforming_strings' => 'the literal quoting its Schema writes',
];
```

Os nomes que `parameters` recusa, em qualquer caixa, cada um com o motivo que a recusa dá: todo
nome fixado. O `extra_float_digits` não está entre eles: `parameters` o admite com o valor `1`, `2`
ou `3` e recusa qualquer outro, já que 0 ou menos arredonda o texto dos floats.

```php
public const int STARTUP_LIMIT = 10000;
```

A maior mensagem de startup do PostgreSQL, em bytes depois da palavra de tamanho de 4 bytes: o
`MAX_STARTUP_PACKET_LENGTH` do servidor. O servidor descarta uma mensagem maior sem responder, então
a config recusa um endpoint cuja mensagem passaria dele.

```php
public string $migrations
```

A tabela que registra as migrations aplicadas.

```php
public int $statements
```

O tamanho do cache de prepared statements de cada conexão; `0` desliga o cache.

```php
public array $routing
```

`array{sticky: float}`: a janela de read-after-write, em segundos; `0.0` a desliga.

```php
public private(set) bool $datetime
```

Se o dialeto de schema do MySQL compila `Types::Timestamp` como `DATETIME` (`true`) em vez de
`TIMESTAMP` (`false`); `Types::Timestamptz` continua `TIMESTAMP`. Somente leitura depois da
construção.

```php
public private(set) array $parameters
```

`array<string, string>`: os parâmetros de sessão enviados na abertura da conexão, na ordem e na
grafia em que foram dados, com um valor inteiro já na forma decimal. Somente leitura: só o
construtor o define, então toda entrada passou pelas verificações de
[Parâmetros de sessão](#parâmetros-de-sessão).
