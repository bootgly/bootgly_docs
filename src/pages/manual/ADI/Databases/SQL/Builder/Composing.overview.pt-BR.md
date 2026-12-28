# Compondo queries

Use esta página quando a query precisa de mais do que um `SELECT` plano: identificadores tipados e
dinâmicos, expressões confiáveis, subqueries, tabelas derivadas e CTEs.

Os exemplos usam um `$Database` aberto como em
**[O ciclo](/manual/ADI/Databases/SQL/Builder/overview/#o-ciclo)**, estes enums e uma tabela
`users` em que Ada (id `1`) está ativa e Grace (id `2`) não. O SQL mostrado é o do PostgreSQL:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;

enum Tables: string { case Users = 'users'; }
enum Columns: string
{
   case Id = 'id';
   case Name = 'name';
   case Active = 'active';
   case Created = 'created';
   case Updated = 'updated';
}
enum Aliases: string { case Current = 'current'; case U = 'u'; }
```

## Identificadores dinâmicos

Todo nome que o builder recebe — uma tabela, uma coluna, um alias, o nome de uma CTE — é um case de
enum backed por string ou um objeto `Stringable`, nunca uma `string` simples. Cases de enum são para
os nomes que sua aplicação conhece. Envolva com `Identifier` um nome que só existe em runtime, como
um lido da configuração:

```php
use Bootgly\ADI\Databases\SQL\Builder\Identifier;

$Query = $Database
   ->table(new Identifier('public.users'))
   ->select(new Identifier('users.*'))
   ->compile();
```

PostgreSQL:

```sql
SELECT "users".* FROM "public"."users"
```

O dialeto divide um nome em cada ponto e faz quote de cada segmento, dobrando o caractere de aspas
dentro dele, então um nome lido em runtime não consegue escapar das aspas — e um ponto nunca pode
fazer parte de um segmento:

| Nome | PostgreSQL e SQLite | MySQL |
| --- | --- | --- |
| `Columns::Id` (valor `'id'`) | `"id"` | `` `id` `` |
| `new Identifier('users.id')` | `"users"."id"` | `` `users`.`id` `` |
| `new Identifier('users.*')` | `"users".*` | `` `users`.* `` |
| `new Identifier('*')` | `*` | `*` |
| `new Identifier('na"me')` | `"na""me"` | `` `na"me` `` |

Um segmento `*` fica sem aspas. Um case de enum também pode guardar um nome qualificado —
`case UsersId = 'users.id'` — que é a forma que os aliases de tabela reescrevem (veja
**[Lendo linhas](/manual/ADI/Databases/SQL/Builder/Reading/overview/)**).

Um nome que o builder não consegue colocar entre aspas lança uma `InvalidArgumentException`:

| Nome | Mensagem | Lançada por |
| --- | --- | --- |
| `new Identifier('')` | `SQL identifier cannot be empty.` | O construtor |
| `new Identifier('public.')`, `new Identifier('a..b')` | `SQL identifier segment cannot be empty.` | A chamada que o recebe |
| Um case de enum backed por int, ou um case backed por string cujo valor é `''` | `SQL enum identifiers must be non-empty strings.` | A chamada que o recebe |
| Um `Stringable` cuja string é `''` | `SQL object identifiers must render to non-empty strings.` | A chamada que o recebe |

Uma `string` simples nem chega até ali: a checagem de tipos do PHP a recusa com um `TypeError`.

Aspas impedem injeção, não acesso. Um nome vindo de uma requisição pode nomear qualquer tabela ou
coluna que o papel do banco consegue ler — `password_hash`, por exemplo —, então confira-o contra os
nomes que você permite antes de usá-lo: `Columns::tryFrom($input)` retorna o case de um nome
permitido e `null` para qualquer outro, então ele confere o nome e o tipa ao mesmo tempo.

Os builders fazem quote dos nomes com o próprio dialeto. Para fazer quote de um nome para um SQL
que você mesmo escreve, chame `Identifier::quote()` com o dialeto. Sem um, ele usa um padrão do
processo: PostgreSQL, até que o `Identifier::configure()` defina outro, e de novo depois de um
`configure()` sem argumento.

```php
use Bootgly\ADI\Databases\SQL\Builder\Dialects\MySQL;

Identifier::quote(Columns::Name, new MySQL); // `name`
Identifier::quote(Columns::Name);            // "name"

Identifier::configure(new MySQL);
Identifier::quote(Columns::Name);            // `name`

Identifier::configure();
```

## Expressões confiáveis

`Expression` é a saída para SQL raw. O builder escreve o texto dela onde você a coloca — nunca entre
aspas, nunca reescrito para o dialeto:

```php
use Bootgly\ADI\Databases\SQL\Builder\Expression;

$Now = new Expression('NOW()');
$LowerName = new Expression('LOWER("name")');

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, $Now)
   ->alias($Now, Aliases::Current)
   ->filter($LowerName, Operators::Equal, 'ada')
   ->filter(Columns::Updated, Operators::Greater, new Expression('"created"'))
   ->compile();
```

PostgreSQL:

```sql
SELECT "id", NOW() AS "current" FROM "users" WHERE LOWER("name") = $1 AND "updated" > "created"
```

O `$Query->parameters` é `['ada']`: um texto sem valores não adiciona parâmetro. Uma `Expression` é
aceita:

- onde quer que vá um nome — uma coluna selecionada, a coluna de `filter()`, `having()`, `group()`,
  `order()` ou `aggregate()`, o alvo de `alias()`;
- sozinha em `filter()` ou `having()`, como uma condição inteira — veja
  **[Filtros](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filtros)**;
- como valor de `filter()` ou `having()`, e como cada valor de um array de `In` ou de um par de
  `Between`: o texto dela toma o lugar do placeholder, que é como você compara duas colunas, como
  acima;
- como valor de `set()`: `set(Columns::Name, new Expression('LOWER("name")'))` compila
  `"name" = LOWER("name")` (veja **[Escrevendo linhas](/manual/ADI/Databases/SQL/Builder/Writing/overview/)**).

O `match()` é a exceção: o valor dele precisa ser uma string, e uma `Expression` ali lança
`SQL text match value must be a string.`

Escreva o texto para o seu engine, já que o builder não o traduz: `NOW()` não existe no SQLite, e
o MySQL, por padrão, lê `"created"` como a string `'created'`, não como uma coluna (ele
escreve `` `created` ``). Nunca monte o texto a partir de entrada do usuário: dê os valores separados,
como abaixo. Um texto vazio lança `SQL expression cannot be empty.`

### Vincule os valores de uma expressão :version="v1.6.0";

O segundo argumento de `Expression` é uma lista de valores, e cada `?` no texto recebe o próximo:

```php
$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::Equal, true)
   ->filter(new Expression('LENGTH(name) BETWEEN ? AND ?', [3, 20]))
   ->compile();

$Query->parameters; // [true, 3, 20]
```

PostgreSQL:

```sql
SELECT "id" FROM "users" WHERE "active" = $1 AND (LENGTH(name) BETWEEN $2 AND $3)
```

Você escreve `?` em toda engine, e o dialeto escreve o placeholder dele, numerado junto com o resto da
instrução.

- Um `?` dentro de um literal de string, de um nome entre aspas ou de um comentário é texto. Em uma
  expressão sem valores, todo `?` é.
- Os operadores do PostgreSQL com `?`, como os de `jsonb`, são escritos `??` quando a expressão tem
  valores: `new Expression('tags ?? ?', ['php'])` compila `tags ? $1`. MySQL e SQLite não têm um
  operador assim e recusam o `??`.
- A quantidade de `?` e de valores precisa bater; senão o `compile()` lança. Um valor é um escalar,
  `null` ou um `DateTimeInterface` — vinculado como qualquer outro parâmetro, então valem as regras de
  cada driver em **[Mapeamento de tipos](/manual/ADI/Databases/SQL/Drivers/Types/overview/)**.
- Duas expressões com o mesmo texto e os mesmos valores são a mesma expressão. É assim que uma que você
  seleciona, agrupa, filtra no `having()` e ordena continua uma só para o PostgreSQL, que vê os mesmos
  números de placeholder nos quatro lugares, e é assim que um alias a encontra. Em `WHERE`, `ON`,
  `set()` e `output()` os valores são vinculados de novo.
- No MySQL, dê um `alias()` a uma expressão com valores que você seleciona e também agrupa ou ordena.
  Os placeholders dela não têm número, então o servidor não sabe que dois deles são iguais: sem o alias
  ele responde o erro 1055 para o `GROUP BY`, e o 3065 para o `ORDER BY` de um `distinct()`.
- As marcas são achadas pelas regras padrão de cada engine para literais: `standard_conforming_strings`
  ligado no PostgreSQL, e nem `NO_BACKSLASH_ESCAPES` nem `ANSI_QUOTES` no `sql_mode` do MySQL. Com outra
  configuração, deixe barras invertidas fora dos literais de uma expressão com valores.
- Onde o texto deixa o tipo de um placeholder em aberto, dê um a ele: o PostgreSQL faz falhar
  `SELECT ?` com `could not determine data type of parameter $1`, e aceita `?::text`.
- Uma expressão com valores é para o builder. Um cast para `string`, ou um lugar no
  **[builder de schema](/manual/ADI/Databases/SQL/Schema/overview/)**, que só escreve texto, lança
  `SQL expression with bound values cannot be rendered as text.`

Uma `Expression` que você seleciona e em que aplica `alias()` é escrita como o alias dela em
`GROUP BY` e `ORDER BY`, e como ela mesma em `WHERE` e, menos no MySQL, em `HAVING` — veja
**[Aliases](/manual/ADI/Databases/SQL/Builder/Reading/overview/#aliases)**.

## Filtros aninhados

Agrupar predicados entre parênteses com `nest()`, e ligar um grupo com `OR` por `->or->nest()`, faz
parte de filtrar: os dois estão em
**[OR e AND](/manual/ADI/Databases/SQL/Builder/Reading/overview/#or-e-and)**. A closure roda de novo
sempre que o `compile()` reexecuta o builder para outro dialeto, então mantenha-a sem efeitos
colaterais (veja **[Compile e execute](/manual/ADI/Databases/SQL/Builder/overview/#compile-e-execute)**).

## Subqueries em IN

O `Operators::In` aceita um builder ou uma `Query` compilada no lugar de um array de valores, em
`filter()` e em `having()`:

```php
$Subquery = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Name, Operators::Equal, 'Ada');

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::Equal, true)
   ->filter(Columns::Id, Operators::In, $Subquery)
   ->compile();
```

PostgreSQL:

```sql
SELECT "id" FROM "users" WHERE "active" = $1 AND "id" IN (SELECT "id" FROM "users" WHERE "name" = $2)
```

MySQL:

```sql
SELECT `id` FROM `users` WHERE `active` = ? AND `id` IN (SELECT `id` FROM `users` WHERE `name` = ?)
```

SQLite:

```sql
SELECT "id" FROM "users" WHERE "active" = ?1 AND "id" IN (SELECT "id" FROM "users" WHERE "name" = ?2)
```

Os parâmetros da subquery entram onde a subquery aparece, então `$Query->parameters` segue os
placeholders na ordem do texto SQL — aqui `[true, 'Ada']`. Os placeholders numerados do PostgreSQL
e do SQLite são renumerados para casar; o MySQL usa placeholders anônimos `?`.

Toda instrução embutida em outra — uma subquery em `IN`, uma [tabela derivada](#tabelas-derivadas)
ou uma [CTE](#common-table-expressions) — segue as mesmas regras:

- Um builder é compilado com o dialeto do builder externo, então passe o builder quando puder.
- Uma `Query` compilada entra como está escrita, exceto que os placeholders dela no estilo do
  dialeto externo — `$n` no PostgreSQL, `?n` no SQLite — são renumerados depois dos parâmetros
  anteriores a ela. Numere-os a partir de 1 (`$1`, `?1`), como o `compile()` faz.
- Nada confere o dialeto de uma `Query` compilada: uma compilada por `new Builder` (PostgreSQL) dentro
  de uma instrução MySQL falha no servidor com um erro de sintaxe, então compile-a com o dialeto do
  builder externo, como o `$Database->table()` faz. Texto que só parece um placeholder — um `$1`
  dentro de um literal de string, de um nome entre aspas ou de um comentário — fica como está.
- Um builder embutido continua vivo: uma mudança feita depois que o builder externo compilou alcança o
  próximo `compile()` ou `query()` dele. Uma `Query` compilada não muda.

`Operators::In`, `Operators::NotIn`, `Operators::Distinct` e `Operators::NotDistinct` aceitam um
builder ou uma `Query` compilada no lugar de um array ou escalar, em `filter()` e em `having()`.
Qualquer outro operador, uma lista e o `set()` lançam na chamada, como
**[Filtros](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filtros)** descreve. Para predicados
`EXISTS`, use [`exist()`](#subqueries-exists), e para subqueries escalares na lista do `SELECT`,
use [`project()`](#projeções-de-subquery-escalar).

## Subqueries EXISTS :version="v1.6.0";

O `exist()` embute um builder ou `Query` compilada como predicado `EXISTS (...)` ou
`NOT EXISTS (...)` no nível superior do `WHERE`, dentro de `nest()`, em closures de `join()` `ON`,
ou encadeado com `->or` / `->and`:

```php
$HasPost = $Database
   ->table(new Identifier('posts'))
   ->select(new Expression('1'))
   ->filter(new Identifier('posts.user_id'), Operators::Equal, new Expression('"users"."id"'))
   ->filter(new Identifier('posts.status'), Operators::Equal, 'live');

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::Equal, true)
   ->exist($HasPost)
   ->compile();
```

PostgreSQL:

```sql
SELECT "id" FROM "users" WHERE "active" = $1 AND EXISTS (SELECT 1 FROM "posts" WHERE "posts"."user_id" = "users"."id" AND "posts"."status" = $2)
```

Passe `not: true` para `NOT EXISTS (...)`. Os placeholders são renumerados na ordem do texto SQL,
builders embutidos vivos invalidam o cache de compilação ao mutar, objetos `Query` com `$Followers`
são recusados, e subqueries que travam ou têm efeitos roteiam a query externa para o primário.

## Projeções de subquery escalar :version="v1.6.0";

O `project()` adiciona uma subquery escalar com alias obrigatório na posição exata na lista do
`SELECT` em relação a `select()`, `aggregate()` e `count()` (mantendo `select($Query)` recusado):

```php
$LivePosts = $Database
   ->table(new Identifier('posts'))
   ->count()
   ->filter(new Identifier('posts.user_id'), Operators::Equal, new Expression('"users"."id"'))
   ->filter(new Identifier('posts.status'), Operators::Equal, 'live');

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->project($LivePosts, new Identifier('live_posts'))
   ->filter(Columns::Active, Operators::Equal, true)
   ->compile();
```

PostgreSQL:

```sql
SELECT "id", (SELECT COUNT(*) FROM "posts" WHERE "posts"."user_id" = "users"."id" AND "posts"."status" = $1) AS "live_posts" FROM "users" WHERE "active" = $2
```

Os parâmetros dentro de `project()` são renumerados antes de `FROM`, `JOIN` e `WHERE` na ordem
estrita do SQL (`['live', true]` acima). `$Alias` é validado na chamada (`naming: true`), e o
roteamento de leitura/escrita propaga a partir da subquery embutida.

## Tabelas derivadas

Um builder ou uma `Query` compilada passados ao `table()` com um alias viram a fonte do `FROM`:

```php
$Source = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Active, Operators::Equal, true);

$Query = $Database
   ->table($Source, Aliases::U)
   ->select(new Identifier('u.id'))
   ->filter(new Identifier('u.name'), Operators::Equal, 'Ada')
   ->compile();
```

PostgreSQL:

```sql
SELECT "u"."id" FROM (SELECT "id", "name" FROM "users" WHERE "active" = $1) AS "u" WHERE "u"."name" = $2
```

Refira-se às colunas da fonte pelo alias, como `new Identifier('u.id')` ou um case de enum como
`case UId = 'u.id'`. O alias é obrigatório: sem ele, o `table()` lança
`SQL derived table requires an alias.` Uma tabela derivada só vale para um `SELECT`; com
`insert()`, `update()`, `delete()` ou `upsert()`, o `compile()` lança
`SQL derived tables are only valid for SELECT.`

## Common table expressions

O `define()` adiciona uma instrução nomeada a uma cláusula `WITH` antes da principal. Ele é um
método do builder — a fachada `SQL` não tem um — então encadeie-o depois de `table()`:

```php
$Recent = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Active, Operators::Equal, true);

$Query = $Database
   ->table(new Identifier('recent'))
   ->define(new Identifier('recent'), $Recent)
   ->select(Columns::Id)
   ->filter(Columns::Name, Operators::Equal, 'Ada')
   ->compile();
```

PostgreSQL:

```sql
WITH "recent" AS (SELECT "id", "name" FROM "users" WHERE "active" = $1) SELECT "id" FROM "recent" WHERE "name" = $2
```

A cláusula `WITH` é compilada primeiro onde quer que você chame `define()`, então os parâmetros da
CTE vêm primeiro: `[true, 'Ada']`. Cada `define()` adiciona uma CTE, na ordem das chamadas. Ela
aceita um builder ou uma `Query` compilada, embutidos como [Subqueries em IN](#subqueries-em-in)
descreve: numere os placeholders da própria `Query` a partir de 1, onde quer que a CTE dela fique.

Uma CTE recursiva se refere a si mesma, o que um builder não consegue expressar, então passe o corpo
dela como uma `Query` escrita para o seu engine e defina `recursive: true`:

```php
use Bootgly\ADI\Databases\SQL\Builder\Query;

$Numbers = new Query('SELECT 1 AS n UNION ALL SELECT n + 1 FROM "numbers" WHERE n < $1', [3]);

$Query = $Database
   ->table(new Identifier('numbers'))
   ->define(new Identifier('numbers'), $Numbers, recursive: true)
   ->select(new Identifier('n'))
   ->compile();
```

PostgreSQL:

```sql
WITH RECURSIVE "numbers" AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM "numbers" WHERE n < $1) SELECT "n" FROM "numbers"
```

Ela retorna três linhas, com `n` em `1`, `2` e `3`. Uma CTE recursiva torna a cláusula inteira
`WITH RECURSIVE`. No MySQL o corpo é escrito com `?` e crases, no SQLite com `?1`.

A cláusula `WITH` vai antes da instrução em todo modo. O MySQL só a aceita antes de `SELECT`,
`UPDATE` e `DELETE`: uma CTE em um `insert()` é um erro de sintaxe ali.

Uma CTE que escreve — um `INSERT`, `UPDATE` ou `DELETE` dentro do `WITH`, que o PostgreSQL permite —
torna a instrução uma escrita: com réplicas de leitura configuradas, um `SELECT` sobre ela roda no
primário e abre a janela de read-after-write. O builder sabe
qual builder no `define()` escreve, e procura essas palavras no texto de uma `Query` compilada, onde uma
coluna chamada `update` tem o mesmo efeito. O `reading` de uma `Query` embutida não é lido: só o texto
dela decide.

## Referência

O `nest()` e os outros verbos de filtro estão na Referência de
**[Lendo linhas](/manual/ADI/Databases/SQL/Builder/Reading/overview/#referência)**.

### Identifier

`Bootgly\ADI\Databases\SQL\Builder\Identifier` implementa `Stringable`.

```php
__construct (string $name)
```

Envolve um nome de tabela, coluna ou alias que só existe em runtime. Lança
`InvalidArgumentException` com `SQL identifier cannot be empty.` para `''`; os segmentos são
conferidos quando o nome recebe aspas.

```php
public private(set) string $name
```

O nome como foi dado, sem aspas. O `__toString()` o retorna.

```php
static quote (BackedEnum|Stringable $Identifier, null|Dialect $Dialect = null): string
```

Coloca entre aspas um case de enum ou um `Stringable` com `$Dialect`, segmento por segmento, ou com
o padrão do processo quando `$Dialect` é `null` — PostgreSQL, a menos que o `configure()` tenha
definido outro. Os builders passam o próprio dialeto. Lança os erros de identificador listados em
[Identificadores dinâmicos](#identificadores-dinâmicos).

```php
static configure (null|Dialect $Dialect = null): void
```

Define o dialeto que o `quote()` usa quando não recebe nenhum. Sem argumento, volta o padrão para
PostgreSQL. Os builders não o leem.

### Expression

`Bootgly\ADI\Databases\SQL\Builder\Expression` implementa `Stringable`.

```php
__construct (string $sql, array $values = [])
```

Envolve um fragmento SQL confiável, que o builder escreve como está, e os valores que as marcas `?`
dele vinculam. Lança `InvalidArgumentException` com `SQL expression cannot be empty.` para `''`, e
`SQL expression values must be scalar, null or DateTimeInterface.` para qualquer outro valor.

```php
public private(set) string $SQL
```

O fragmento. O `__toString()` o retorna, e lança quando a expressão tem valores.

```php
public private(set) array $values
```

Os valores, na ordem das marcas deles.

### Builder

```php
table (BackedEnum|Stringable|self|Query $Table, null|BackedEnum|Stringable $Alias = null): static
```

Define a tabela, ou uma fonte `SELECT` derivada: outro builder ou uma `Query` compilada, que exige
`$Alias`. Sem ele, lança `InvalidArgumentException` com `SQL derived table requires an alias.`

```php
define (BackedEnum|Stringable $Name, self|Query $Query, bool $recursive = false): static
```

Adiciona uma CTE chamada `$Name` antes da instrução principal. Um builder é compilado com o dialeto
deste builder; uma `Query` entra como está escrita, com os placeholders renumerados (veja
[Subqueries em IN](#subqueries-em-in)). `recursive: true` em qualquer CTE emite `WITH RECURSIVE`.

### Enums desta página

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Todo case de todo enum do builder, e o
SQL para o qual ele compila, está em
**[Enums auxiliares](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#enums-auxiliares)**.

| Enum | Cases usados aqui |
| --- | --- |
| `Operators` | `Between`, `Distinct`, `Equal`, `Greater`, `In`, `NotDistinct`, `NotIn` |
