# Lendo linhas

Comece com `$Database->table(...)`, escolha colunas e então adicione filtros e dê forma ao
resultado. `$Database` é a fachada SQL. Em uma rota `HTTP_Server_CLI`, ela é o
`$Response->Database`; na função de boot, em um comando ou em um script de um projeto,
`new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure())`; fora de um
projeto, `new SQL([...])` com as chaves de conexão — veja
**[Abra um banco](/manual/ADI/Databases/SQL/overview/#abra-um-banco)**. A execução de uma instrução,
o resultado e os erros dela estão em **[Banco SQL](/manual/ADI/Databases/SQL/overview/)**.

## Nomes usados nesta página

Identificadores do builder são cases de enums com valor string, ou objetos `Identifier` para nomes
conhecidos só em runtime (veja **[Identificadores dinâmicos](/manual/ADI/Databases/SQL/Builder/Composing/overview/#identificadores-dinâmicos)**).
Os exemplos abaixo usam estes enums:

```php
enum Tables: string
{
   case Posts = 'posts';
   case Users = 'users';
}

enum Columns: string
{
   case Active = 'active';
   case Bio = 'bio';
   case City = 'city';
   case Id = 'id';
   case Name = 'name';
   case PostsId = 'posts.id';
   case PostsTitle = 'posts.title';
   case PostsUser = 'posts.user_id';
   case UsersId = 'users.id';
   case UsersName = 'users.name';
}

enum Aliases: string
{
   case Cities = 'cities';
   case Initial = 'initial';
   case P = 'p';
   case Posts = 'posts';
   case Total = 'total';
   case Town = 'town';
   case U = 'u';
}
```

O dialeto faz quote de um valor pontilhado segmento por segmento: `Columns::UsersId` compila para
`"users"."id"`. Qualifique uma coluna como `tabela.coluna` quando a query faz join de tabelas ou dá
alias a elas — um alias de tabela reescreve só as referências que começam pelo nome da tabela dele
(veja [Aliases](#aliases)).

## Uma primeira query

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Orders;

$Builder = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Active, Operators::Equal, true)
   ->order(Orders::Asc, Columns::Name)
   ->limit(10, 5);

$Query = $Builder->compile();
$Query->SQL;        // SELECT "id", "name" FROM "users" WHERE "active" = $1 ORDER BY "name" ASC LIMIT 10 OFFSET $2
$Query->parameters; // [true, 5]

$rows = $Database->await($Database->query($Builder))->Result->rows;
```

O `compile()` mostra a instrução que o builder envia, aqui para PostgreSQL. O MySQL faz quote com
crases e escreve placeholders `?`, e o SQLite escreve `?1` (veja
**[Dialetos de query](/manual/ADI/Databases/SQL/Builder/Dialects/overview/)**). Todo valor pelo qual
você filtra vira um parâmetro, nunca entra no texto SQL, e o offset também — o texto de uma `Expression`
é a única exceção (veja [Filtros](#filtros)). A quantidade de linhas do `limit()`, sempre um inteiro,
entra no texto no PostgreSQL e no SQLite e é vinculada no MySQL. O `query()` aceita
o builder, ou a `Query` compilada, e o `await()` retorna a operação terminada, cujo `Result->rows`
guarda as linhas indexadas pelo nome da coluna (veja
**[Leia o resultado](/manual/ADI/Databases/SQL/overview/#leia-o-resultado)**). Com réplicas de
leitura configuradas, um `SELECT` sem [lock de linha](#locks-de-linha) pode rodar em uma réplica
(veja **[Regras de roteamento](/guide/database-read-replicas/overview/#regras-de-roteamento)**).

## Select e distinct

```php
$Database->table(Tables::Users);                                     // SELECT * FROM "users"
$Database->table(Tables::Users)->select();                           // SELECT * FROM "users"
$Database->table(Tables::Users)->select(Columns::Id, Columns::Name); // SELECT "id", "name" FROM "users"
$Database->table(Tables::Users)->distinct()->select(Columns::City);  // SELECT DISTINCT "city" FROM "users"
```

Um builder lê por padrão: sem colunas, ele seleciona `*`. O `distinct()` sem argumentos remove
linhas duplicadas (`SELECT DISTINCT`).

`select()`, `project()`, `count()` e `aggregate()` adicionam projeções na ordem das chamadas:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Aggregates;

$Database
   ->table(Tables::Users)
   ->aggregate(Aggregates::Maximum, Columns::Id, Aliases::Total)
   ->select(Columns::Name)
   ->group(Columns::Name);
```

Compila para:

```sql
SELECT MAX("id") AS "total", "name" FROM "users" GROUP BY "name"
```

### Distinct on (PostgreSQL) :version="v1.6.0";

Passar uma ou mais colunas ou `Expression`s ao `distinct()` emite `SELECT DISTINCT ON (...)` no
PostgreSQL (recusado no MySQL e no SQLite, que não têm `Capabilities::DistinctOn`):

```php
use Bootgly\ADI\Databases\SQL\Builder\Expression;

$Locale = new Expression("lower(replace(coalesce(city, ''), '_', '-'))");

$Query = $Database
   ->table(Tables::Users)
   ->distinct($Locale)
   ->select(Columns::Id, $Locale)
   ->order(Orders::Asc, $Locale)
   ->order(Orders::Desc, Columns::Id)
   ->compile();
```

```sql
SELECT DISTINCT ON (lower(replace(coalesce(city, ''), '_', '-'))) "id", lower(replace(coalesce(city, ''), '_', '-')) FROM "users" ORDER BY lower(replace(coalesce(city, ''), '_', '-')) ASC, "id" DESC
```

`Expression`s com valores vinculados dentro de `distinct()` fazem bind antes das colunas do `SELECT`
e do `WHERE`, e compartilham os números de placeholder com expressões idênticas no `SELECT` e no
`ORDER BY` no PostgreSQL. Chamadas repetidas a `distinct($Coluna)` acumulam; combinar `distinct()`
sem argumentos com `distinct($Coluna)` lança `InvalidArgumentException`.

## Filtros

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Id, Operators::Between, [1, 10])
   ->filter(Columns::City, Operators::In, ['London', 'Paris'])
   ->filter(Columns::Name, Operators::IsNotNull);
```

Compila para:

```sql
SELECT "id" FROM "users" WHERE "id" BETWEEN $1 AND $2 AND "city" IN ($3, $4) AND "name" IS NOT NULL
```

Os parâmetros são `[1, 10, 'London', 'Paris']`. Cada `filter()` adiciona um predicado ao `WHERE`,
ligado ao anterior com `AND` — para `OR`, veja [OR e AND](#or-e-and). O operador decide o valor:

- `Equal`, `Unequal`, `Greater`, `GreaterOrEqual`, `Less` e `LessOrEqual` fazem bind de um valor.
- `Distinct` e `NotDistinct` fazem comparação null-safe (`IS [NOT] DISTINCT FROM` no PostgreSQL e no
  SQLite; `NOT (col <=> rhs)` e `col <=> rhs` no MySQL) e aceitam `null`, escalares, `Expression`s,
  referências de coluna em closures de `join()` `ON` e subqueries escalares `Builder` / `Query`.
- `Between` e `NotBetween` recebem um array de exatamente dois valores.
- `In` e `NotIn` recebem um array não vazio, ou um builder ou query compilada, que vira uma subquery
  (veja **[Subqueries em IN](/manual/ADI/Databases/SQL/Builder/Composing/overview/#subqueries-em-in)**).
- `Any` e `NotAny` recebem um array 1D de escalares (e `null` em `Any`; `[]` vazio é permitido): o
  PostgreSQL vincula o array inteiro como um único parâmetro (`= ANY($n)` / `NOT (col = ANY($n))`),
  mantendo um só prepared statement em cache para qualquer tamanho de lista; MySQL e SQLite expandem
  listas não vazias para `IN` / `NOT IN` e dobram `[]` para `1 = 0` / `1 = 1` com zero parâmetros.
  Sob a lógica SQL de três valores, `NotAny([])` mantém linhas `NULL` (`1 = 1` e
  `NOT (NULL = ANY('{}'))` avaliam para `TRUE`), enquanto `NotAny(['a'])` exclui linhas `NULL`
  (`NOT (NULL = ANY('{a}'))` e `NULL NOT IN ('a')` avaliam para `NULL`); `NotAny` recusa `null` na
  lista exatamente como `NotIn`.
- `IsNull`, `IsNotNull`, `IsTrue` e `IsFalse` não recebem valor.

Um valor que não serve lança `InvalidArgumentException` no próprio `filter()`, antes de qualquer
compilação: `SQL BETWEEN filter requires exactly two values.`,
`SQL IN filter requires a non-empty array value.`, `SQL ANY filter requires an array value.` ou
`SQL literal filters do not accept values.` Um builder ou uma query compilada passados a qualquer
operador além de `In`, `NotIn`, `Distinct` e `NotDistinct` também:
`SQL subquery requires Operators::In, Operators::NotIn, Operators::Distinct or Operators::NotDistinct.`
Um objeto para o qual o driver não tem mapeamento passado a um operador de valor único só falha
quando a operação roda: o `await()` lança `RuntimeException` (`PostgreSQL parameter must be scalar, array or null.` no PostgreSQL). O
que cada driver vincula está em
**[Mapeamento de tipos](/manual/ADI/Databases/SQL/Drivers/Types/overview/)**, e todos os operadores e o SQL
para o qual compilam estão em
**[Enums auxiliares](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#enums-auxiliares)**.

`NULL` não é igual nem diferente de nada: `filter(Columns::City, Operators::Equal, null)` não
encontra nenhuma linha, e `Operators::Unequal`, `NotIn` e `NotBetween` pulam as linhas cujo valor é
`NULL`. Teste-o com `IsNull` ou `IsNotNull`. Um `NULL` na lista de um `NOT IN` não encontra linha
nenhuma, então o `NotIn` recusa um array que tem um — mas ele não enxerga dentro de uma subquery:
selecione nela uma coluna que nunca é `NULL`, ou filtre-a com `IsNotNull`.

Um valor `Expression` não recebe bind: o texto dele ocupa o lugar do placeholder, e é assim que se
compara uma coluna com outra. O texto chega ao banco como foi escrito, então mantenha entrada de
usuário fora dele e escreva os nomes do jeito que a sua engine os lê — o MySQL, por padrão, lê
`"city"` como a string `'city'`, enquanto um nome em minúsculas sem quote, como `city`, funciona nas
três. Veja
**[Expressões confiáveis](/manual/ADI/Databases/SQL/Builder/Composing/overview/#expressões-confiáveis)**.

Uma `Expression` sem operador é uma condição inteira, que alcança o que o `filter()` não tem operador
para dizer. Os valores que ela marca com `?` recebem bind:

```php
use Bootgly\ADI\Databases\SQL\Builder\Expression;

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->filter(new Expression('LENGTH(name) > ? OR LENGTH(city) > ?', [20, 30]))
   ->compile();

$Query->parameters; // [20, 30]
```

```sql
SELECT "id" FROM "users" WHERE "active" IS TRUE AND (LENGTH(name) > $1 OR LENGTH(city) > $2)
```

O builder a escreve entre parênteses, então um `OR` dentro dela fica dentro. O `having()` também
aceita uma.

## OR e AND

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->or->filter(Columns::Name, Operators::Equal, 'Ada');
```

Compila para:

```sql
SELECT "id" FROM "users" WHERE "active" IS TRUE OR "name" = $1
```

O `->or` liga com `OR` o predicado que vem depois dele, e só esse: o próximo predicado volta a ser
ligado com `AND`. O `->and` escreve o padrão por extenso. Os dois são propriedades somente leitura
que retornam um proxy com cinco métodos — `exist()`, `filter()`, `match()`, `having()` e `nest()` —, então
`->or->exist(...)`, `->or->match(...)` e `->or->having(...)` funcionam do mesmo jeito. O `WHERE` e o `HAVING` têm cada
um o seu primeiro predicado, que não tem nada a que se ligar: um `->or` antes dele é ignorado, e
`->filter(...)->or->having(...)` começa o `HAVING` sem `OR`.

O builder escreve os predicados na ordem das chamadas, sem parênteses, e o SQL avalia `AND` antes
de `OR`:

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->filter(Columns::Name, Operators::Equal, 'Ada')
   ->or->filter(Columns::City, Operators::Equal, 'London');
```

Isso compila para `WHERE "active" IS TRUE AND "name" = $1 OR "city" = $2`, que se lê
`("active" IS TRUE AND "name" = $1) OR "city" = $2`: um usuário inativo em London passa. Agrupe
predicados com `nest()`. O closure dele recebe um builder novo, e o que ele filtra vira um único
predicado entre parênteses:

```php
use Bootgly\ADI\Databases\SQL\Builder;

$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->nest(function (Builder $Group): void {
      $Group
         ->filter(Columns::Name, Operators::Equal, 'Ada')
         ->or->filter(Columns::City, Operators::Equal, 'London');
   });
```

```sql
SELECT "id" FROM "users" WHERE "active" IS TRUE AND ("name" = $1 OR "city" = $2)
```

O `->or->nest(...)` liga um grupo inteiro com `OR`:

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Name, Operators::Equal, 'Ada')
   ->or->nest(function (Builder $Group): void {
      $Group
         ->filter(Columns::Active, Operators::IsTrue)
         ->filter(Columns::City, Operators::Equal, 'London');
   });
```

```sql
SELECT "id" FROM "users" WHERE "name" = $1 OR ("active" IS TRUE AND "city" = $2)
```

Um grupo guarda só predicados do `WHERE`: o closure pode chamar `exist()`, `filter()`, `match()` e `nest()`.
Qualquer outra coisa — `having()`, `select()`, `order()`, `limit()` — faz o `nest()` lançar, com o
nome da chamada: `SQL group accepts only exist(), filter(), match() and nest(), not order().` Para um `HAVING`
agrupado, passe uma condição inteira ao `having()`. Um closure que não adiciona nenhum predicado lança
`SQL nested filter requires at least one filter.` O `compile()`
chama o closure de novo sempre que reexecuta o builder para outro dialeto (veja
**[Compile e execute](/manual/ADI/Databases/SQL/Builder/overview/#compile-e-execute)**), então
mantenha-o sem efeitos colaterais.

`exist()`, `filter()`, `match()`, `having()` e `nest()` terminam com um parâmetro
`Junctions $Junction = Junctions::And`. É ele que `->or` e `->and` passam por você, então escreva a
forma com o proxy em vez de passá-lo.

## Busca textual

Para termos digitados pelo usuário, prefira os modos **literais** de `Matches` — eles escapam `!`,
`%` e `_` com `!` automaticamente, envolvem o valor vinculado com `%` conforme o modo e emitem
`ESCAPE '!'` em todas as engines para que `%`, `_`, `!` e `\` na entrada do usuário casem sempre
de forma estritamente literal:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Matches;

$Query = $Database
   ->table(Tables::Products)
   ->select(Columns::Id)
   ->match(Columns::Name, '50%_off', Matches::ContainsInsensitive)
   ->compile();
// Parâmetro vinculado: '%50!%!_off%'
```

```sql
-- PostgreSQL
SELECT "id" FROM "products" WHERE "name" ILIKE $1 ESCAPE '!'
-- MySQL
SELECT `id` FROM `products` WHERE `name` LIKE ? ESCAPE '!'
-- SQLite
SELECT "id" FROM "products" WHERE LOWER("name") LIKE LOWER(?1) ESCAPE '!'
```

Seis modos literais cobrem busca por substring, prefixo e sufixo nas formas sensível e insensível
a maiúsculas:

| Modo | Padrão vinculado | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- | --- |
| `Matches::Contains` | `%{escaped}%` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation) | `LIKE ?1 ESCAPE '!'` (insensível em ASCII salvo com `PRAGMA case_sensitive_like = ON`) |
| `Matches::ContainsInsensitive` | `%{escaped}%` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation `_ci`) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |
| `Matches::StartsWith` | `{escaped}%` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation) | `LIKE ?1 ESCAPE '!'` |
| `Matches::StartsWithInsensitive` | `{escaped}%` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation `_ci`) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |
| `Matches::EndsWith` | `%{escaped}` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation) | `LIKE ?1 ESCAPE '!'` |
| `Matches::EndsWithInsensitive` | `%{escaped}` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (pela collation `_ci`) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |

`ESCAPE '!'` preserva `\` literal e funciona de forma idêntica no MySQL (tanto com `sql_mode`
padrão quanto com `NO_BACKSLASH_ESCAPES` / `ANSI`), no PostgreSQL (tanto com
`standard_conforming_strings = on` quanto `off`) e no SQLite. No MySQL, os modos literais
`*Insensitive` e `Matches::Insensitive` omitem `LOWER()` e dependem da collation padrão `_ci` da
coluna para que índices B-Tree continuem utilizáveis; em colunas `_cs` ou `_bin`, o `LIKE` permanece
sensível a maiúsculas, a menos que seja usado um `COLLATE` explícito ou uma expressão em minúsculas.
O SQLite mantém `LOWER(...) LIKE LOWER(...) ESCAPE '!'` em todos os modos literais `*Insensitive`
para preservar a insensibilidade a maiúsculas mesmo quando `PRAGMA case_sensitive_like = ON` está
ativo (cenário em que o SQLite ignora `COLLATE NOCASE` em `LIKE`). Recompilar o mesmo builder em
outro dialeto (`compile($Dialect)`) nunca escapa o valor duas vezes.

Quando você quiser passar intencionalmente um padrão `LIKE` cru com curingas (`%` para qualquer
sequência de caracteres, `_` para um único caractere), use `Matches::Like` (o padrão) ou
`Matches::Insensitive`:

```php
$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->match(Columns::Name, 'ada%', Matches::Insensitive)
   ->compile();
```

```sql
-- PostgreSQL
SELECT "id" FROM "users" WHERE "name" ILIKE $1
-- MySQL
SELECT `id` FROM `users` WHERE `name` LIKE ?
-- SQLite
SELECT "id" FROM "users" WHERE "name" LIKE ?1 COLLATE NOCASE
```

O `match()` adiciona um predicado textual ao `WHERE`, ligado como um `filter()`. O valor dele recebe
bind como qualquer outro e precisa ser string — qualquer outra coisa lança
`SQL text match value must be a string.` Nos modos de padrão cru, o que casa depende da engine:

| Modo | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- |
| `Matches::Like`, o padrão | diferencia maiúsculas | segue a collation da coluna: o padrão do MySQL 8, `utf8mb4_0900_ai_ci`, ignora maiúsculas e acentos | ignora maiúsculas só em letras ASCII |
| `Matches::Insensitive` | ignora maiúsculas como a collation da coluna as define — só letras ASCII sob `C` | depende da collation `_ci` da coluna (preserva índices B-Tree); segue sensível a maiúsculas em colunas `_cs` / `_bin` | ignora maiúsculas só em letras ASCII: `é%` não encontra `Élise` |

Em `Matches::Like` e `Matches::Insensitive`, o `match()` vincula o valor como veio, então `%` e `_`
continuam sendo curingas e nenhuma cláusula `ESCAPE` é emitida. Use os seis modos literais acima
sempre que o valor vier de entrada do usuário.

O `Matches::Text` roda a busca full-text da engine:

```php
$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->match(Columns::Bio, 'first database', Matches::Text)
   ->compile();
```

```sql
-- PostgreSQL
SELECT "id" FROM "users" WHERE to_tsvector('simple', "bio") @@ plainto_tsquery('simple', $1)
-- MySQL
SELECT `id` FROM `users` WHERE MATCH (`bio`) AGAINST (? IN NATURAL LANGUAGE MODE)
-- SQLite
SELECT "id" FROM "users" WHERE "bio" MATCH ?1
```

Cada engine precisa do próprio preparo e lê o valor do seu jeito:

| | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- |
| Precisa de | nada: qualquer coluna de texto | um índice `FULLTEXT` na coluna, senão a instrução falha com `1191: Can't find FULLTEXT index matching the column list` | uma coluna de uma tabela virtual FTS5, senão a instrução falha com `unable to use function MATCH in the requested context` |
| `'first database'` encontra | linhas com as duas palavras | linhas com qualquer uma das palavras | linhas com as duas palavras |
| Palavras | palavras inteiras, sem diferenciar maiúsculas, sem stemming: `database` não encontra `Databases` | palavras inteiras, sem stemming; stopwords como `the`, e palavras com menos de três caracteres, não encontram nada | palavras inteiras, sem diferenciar maiúsculas, sem stemming |

No SQLite o valor é uma query FTS5: `OR`, `NOT` e um `*` no fim são operadores, e um `'`, `-` ou `:`
nele faz a instrução falhar. Para buscar entrada de usuário como uma frase lá, envolva-a em aspas
duplas e duplique cada `"` dentro dela.

O PostgreSQL busca pela configuração `simple`, que é o que deixa as palavras sem stemming; um
dialeto próprio pode buscar por outra, como mostra
**[Escrevendo um dialeto próprio](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#escrevendo-um-dialeto-próprio)**.

## Joins

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Joins;

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::UsersName, Columns::PostsTitle)
   ->join(Tables::Posts, Columns::PostsUser, Operators::Equal, Columns::UsersId, Joins::Left)
   ->compile();
```

```sql
SELECT "users"."name", "posts"."title" FROM "users" LEFT JOIN "posts" ON "posts"."user_id" = "users"."id"
```

O `join()` adiciona uma tabela e uma comparação `ON` entre duas colunas. Nenhum dos lados é um
valor, então nada recebe bind. O operador compara as duas — `Equal`, `Unequal`, `Distinct`, `NotDistinct`, `Greater`,
`GreaterOrEqual`, `Less` ou `LessOrEqual` — e qualquer outro lança
`SQL join cannot compare two columns with IN: use a closure.`, com o nome do operador. O último
argumento escolhe o join: `Joins::Inner`, o padrão, mantém as linhas com correspondência dos dois
lados; `Joins::Left` mantém todas as linhas da tabela base, `Joins::Right` todas as da tabela do
join, e `Joins::Full` todas as das duas tabelas.

Para mais de uma condição, passe um closure. Ele adiciona predicados como o closure do `nest()`, e
dentro dele um case de enum ou um `Identifier` passado como valor é uma coluna, enquanto qualquer
outra coisa recebe bind:

```php
$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::UsersName, Columns::PostsTitle)
   ->join(Tables::Posts, function (Builder $On): void {
      $On
         ->filter(Columns::PostsUser, Operators::Equal, Columns::UsersId)
         ->filter(Columns::PostsTitle, Operators::Unequal, 'Draft');
   }, Join: Joins::Left)
   ->compile();

$Query->parameters; // ['Draft']
```

```sql
SELECT "users"."name", "posts"."title" FROM "users" LEFT JOIN "posts" ON "posts"."user_id" = "users"."id" AND "posts"."title" <> $1
```

O lugar importa em um outer join: no `ON`, um usuário cujo único post é um rascunho continua no
resultado com título `NULL`, enquanto o mesmo predicado no `WHERE` remove esse usuário.

As linhas são indexadas pelo nome da coluna, então duas colunas selecionadas com o mesmo nome —
`users.id` e `posts.id`, por exemplo — voltam como uma chave só, com o valor da coluna que vem
depois. Dê alias a uma delas (veja [Aliases](#aliases)).

Nem toda engine roda todo join. O PostgreSQL roda os quatro. O SQLite roda `RIGHT JOIN` e
`FULL JOIN` a partir da versão 3.39.0, e um SQLite mais antigo os rejeita. O MySQL não tem
`FULL JOIN`: o `join()` lança `SQL dialect does not support FULL JOIN.` lá. Confira
`$Builder->Dialect->check(Capabilities::FullJoin)` em código que roda em mais de uma engine.

## Aliases

```php
$Query = $Database
   ->table(Tables::Users, Aliases::U)
   ->select(Columns::UsersName, Columns::PostsTitle)
   ->join(Tables::Posts, Columns::PostsUser, Operators::Equal, Columns::UsersId)
   ->alias(Tables::Posts, Aliases::P)
   ->filter(Columns::UsersId, Operators::Equal, 1)
   ->order(Orders::Asc, Columns::PostsTitle)
   ->compile();
```

```sql
SELECT "u"."name", "p"."title" FROM "users" AS "u" JOIN "posts" AS "p" ON "p"."user_id" = "u"."id" WHERE "u"."id" = $1 ORDER BY "p"."title" ASC
```

Uma tabela recebe o alias do segundo argumento de `table()`, ou de um `alias()` sobre a tabela base
ou uma tabela do join. O alias renderiza `"users" AS "u"` e reescreve toda referência que começa
pelo nome da tabela — `"users"."id"` vira `"u"."id"` — na lista do select, no `ON`, no `WHERE`, no
`GROUP BY`, no `HAVING`, no `ORDER BY` e nas colunas agregadas. Uma coluna não qualificada, como
`Columns::Id`, fica como está, e o texto de uma `Expression` também: escreva o alias dentro dele. O
`alias()` pode vir antes ou depois do `join()` que adiciona a tabela dele — um alias para uma tabela
que o builder ainda não tem espera por ela.

Colunas e expressões também recebem aliases:

```php
use Bootgly\ADI\Databases\SQL\Builder\Expression;

$Initial = new Expression('UPPER(SUBSTR(name, 1, 1))');

$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::City, $Initial)
   ->alias(Columns::City, Aliases::Town)
   ->alias($Initial, Aliases::Initial)
   ->group(Columns::City, $Initial)
   ->order(Orders::Asc, Columns::City)
   ->compile();
```

```sql
SELECT "city" AS "town", UPPER(SUBSTR(name, 1, 1)) AS "initial" FROM "users" GROUP BY "town", "initial" ORDER BY "town" ASC
```

A lista do select renderiza `AS`, e `GROUP BY` e `ORDER BY` citam o alias no lugar da coluna ou da
expressão. `WHERE`, `ON` e `HAVING` mantêm a coluna: o SQL avalia os dois primeiros antes da lista do
select, e o `HAVING` do PostgreSQL não enxerga nomes de saída. No MySQL é o contrário: o `HAVING`
dele só enxerga o que foi selecionado ou agrupado, então ali ele cita o alias, e
`having($Distance, Operators::Less, 10)` filtra uma coluna calculada sem nenhum grupo. Um alias dado a uma coluna que não
está na lista do select não nomeia nada, então `GROUP BY` e `ORDER BY` também mantêm a coluna. Um
alias de expressão pertence ao texto SQL e aos valores vinculados dela, então qualquer `Expression`
igual nos dois o recebe.

O `HAVING` funciona sobre a coluna por trás do alias:

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::City)
   ->alias(Columns::City, Aliases::Town)
   ->group(Columns::City)
   ->having(Columns::City, Operators::IsNotNull);
```

```sql
SELECT "city" AS "town" FROM "users" GROUP BY "town" HAVING "city" IS NOT NULL
```

## Agrupamento, having e order
```php
$Query = $Database
   ->table(Tables::Users)
   ->select(Columns::City)
   ->count(Aliases::Total)
   ->filter(Columns::Active, Operators::IsTrue)
   ->group(Columns::City)
   ->having(new Expression('COUNT(*)'), Operators::Greater, 1)
   ->order(Orders::Desc, Aliases::Total)
   ->compile();
```

```sql
SELECT "city", COUNT(*) AS "total" FROM "users" WHERE "active" IS TRUE GROUP BY "city" HAVING COUNT(*) > $1 ORDER BY "total" DESC
```

Isso lista as cidades com mais de um usuário ativo, as mais cheias primeiro. O `group()` adiciona
colunas ao `GROUP BY`. O `having()` filtra os grupos, com os operadores, valores e verificações do
`filter()`, e o `->or->having(...)` liga um predicado com `OR`. O `order()` recebe uma direção e uma
coluna — ou um nome de saída, como `Aliases::Total` aqui —, e cada chamada adiciona um termo ao
`ORDER BY`.

A ordenação pode posicionar os valores `NULL`:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Nulls;

$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->order(Orders::Asc, Columns::City, Nulls::Last)
   ->order(Orders::Asc, Columns::Name);
```

```sql
-- PostgreSQL, SQLite
SELECT "id" FROM "users" ORDER BY "city" ASC NULLS LAST, "name" ASC
-- MySQL
SELECT `id` FROM `users` ORDER BY `city` IS NULL ASC, `city` ASC, `name` ASC
```

Sem `Nulls`, as engines discordam: o PostgreSQL ordena `NULL` depois de todos os valores na ordem
`ASC` e antes deles na ordem `DESC`, e MySQL e SQLite fazem o contrário. Passe `Nulls::First` ou
`Nulls::Last` quando a posição importa. O MySQL não tem a cláusula `NULLS`, então o dialeto dele
ordena primeiro por `IS NULL`.

## Contagem e agregações

Conte por grupo com `Aggregates::Count` — aqui, quantos posts cada usuário escreveu:

```php
$Query = $Database
   ->table(Tables::Users)
   ->alias(Tables::Users, Aliases::U)
   ->select(Columns::UsersId)
   ->aggregate(Aggregates::Count, Columns::PostsId, Aliases::Posts)
   ->join(Tables::Posts, Columns::PostsUser, Operators::Equal, Columns::UsersId, Joins::Left)
   ->alias(Tables::Posts, Aliases::P)
   ->group(Columns::UsersId)
   ->compile();
```

PostgreSQL:

```sql
SELECT "u"."id", COUNT("p"."id") AS "posts" FROM "users" AS "u" LEFT JOIN "posts" AS "p" ON "p"."user_id" = "u"."id" GROUP BY "u"."id"
```

Conte a coluna da junção, não as linhas. Um usuário sem posts ainda recebe uma linha do
`LEFT JOIN`, com todas as colunas de `posts` em `NULL`: `count()` compila `COUNT(*)` e
mostra esse usuário com 1 post, enquanto `COUNT("p"."id")` ignora o `NULL` e mostra 0. A
coluna agregada segue os aliases de tabela como qualquer outra referência, com o alias
registrado antes ou depois de `aggregate()`.

Para filtrar pela contagem, passe uma `Expression` ao `having()`. O texto dela chega ao banco como
foi escrito, então escreva o alias da tabela nele:

```php
$Query = $Database
   ->table(Tables::Users)
   ->alias(Tables::Users, Aliases::U)
   ->select(Columns::UsersId)
   ->aggregate(Aggregates::Count, Columns::PostsId, Aliases::Posts)
   ->join(Tables::Posts, Columns::PostsUser, Operators::Equal, Columns::UsersId, Joins::Left)
   ->alias(Tables::Posts, Aliases::P)
   ->group(Columns::UsersId)
   ->having(new Expression('COUNT(p.id)'), Operators::Greater, 1)
   ->compile();
```

A instrução termina em `GROUP BY "u"."id" HAVING COUNT(p.id) > $1`.

`distinct: true` agrega cada valor distinto uma vez:

```php
$Database
   ->table(Tables::Users)
   ->aggregate(Aggregates::Count, Columns::City, Aliases::Cities, distinct: true);
```

Compila para:

```sql
SELECT COUNT(DISTINCT "city") AS "cities" FROM "users"
```

Funciona com qualquer agregação. Não é o `distinct()`, que remove linhas duplicadas do
resultado (`SELECT DISTINCT`) e nunca entra na agregação.

> Desde a 1.0.3 — antes, `Aggregates` não tinha `Count`, `aggregate()` não tinha o argumento
> `distinct` e aceitava uma coluna `*`, e a coluna agregada ignorava os aliases de tabela.

## Limit e offset

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->order(Orders::Asc, Columns::Id)
   ->limit(25)
   ->skip(50);
```

Compila para:

```sql
SELECT "id" FROM "users" ORDER BY "id" ASC LIMIT 25 OFFSET $1
```

Os parâmetros são `[50]`; no MySQL, que vincula também a contagem de linhas, `[25, 50]`.
`limit($count)` define a contagem de linhas e `skip($offset)` o offset,
em qualquer ordem; `limit($count, $offset)` define os dois. Ordene as linhas antes de fatiá-las: sem
`ORDER BY`, a engine as retorna em qualquer ordem, e as páginas podem se sobrepor. `limit(0)` não
retorna nenhuma linha. Um offset que você dá é sempre escrito, inclusive `0`. Um número negativo
lança `SQL limit and offset must be non-negative integers.` no `limit()` e
`SQL offset must be a non-negative integer.` no `skip()`.

O offset é um parâmetro, então toda página de um mesmo tamanho tem o mesmo texto SQL e o driver o
prepara uma vez. O PostgreSQL ainda planeja essa query a cada execução, já que o melhor plano depende
do offset; uma só com `limit()` fixa um plano depois de cinco execuções. `limit(25, 0)` na primeira
página tem o texto das outras, enquanto `limit(25)` sozinho não tem `OFFSET`. Para pegar outras páginas de uma query que você compilou, sem compilá-la de novo, veja
**[Reaproveite uma query compilada](/manual/ADI/Databases/SQL/Builder/overview/#reaproveite-uma-query-compilada)**.

Pular sem limite se escreve de um jeito em cada dialeto, e o builder resolve isso para você.
Só a gramática do PostgreSQL aceita um `OFFSET n` sozinho; MySQL e SQLite exigem uma contagem
de linhas antes dele, então o builder dá a que significa "sem limite" ali —
`9223372036854775807` no MySQL, `-1` no SQLite. Escreva `skip(50)` e a mesma query roda em qualquer
lugar.

Para paginar entidades por número de página ou cursor, veja
**[Paginação ORM](/manual/ADI/Databases/SQL/Repository/Pagination/overview/)**.

## Locks de linha

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Locks;

$Transaction = $Database->begin();
$Database->await($Transaction->Operation);

$row = $Database->await($Transaction->query(
   $Transaction
      ->table(Tables::Users)
      ->select(Columns::Id, Columns::Name)
      ->filter(Columns::Id, Operators::Equal, 1)
      ->lock(Locks::Update)
))->Result->row;

$Database->await($Transaction->query(
   $Transaction
      ->table(Tables::Users)
      ->update()
      ->set(Columns::Name, "{$row['name']} Lovelace")
      ->filter(Columns::Id, Operators::Equal, 1)
));

$Database->await($Transaction->commit());
```

O `SELECT` compila para `SELECT "id", "name" FROM "users" WHERE "id" = $1 FOR UPDATE`.
`Locks::Update` adiciona `FOR UPDATE`: até a transação terminar, outras transações não podem nem
alterar as linhas selecionadas nem travá-las, então ninguém altera a linha entre a leitura e o
`UPDATE`. `Locks::Share` adiciona `FOR SHARE`, que impede outras transações de alterar as linhas,
mas as deixa obter um lock compartilhado também. PostgreSQL e MySQL suportam os dois. O PostgreSQL
tem dois mais fracos: `Locks::NoKeyUpdate` (`FOR NO KEY UPDATE`) deixa outras transações inserirem
linhas que referenciam a linha travada, e `Locks::KeyShare` (`FOR KEY SHARE`) só impede que a linha
seja apagada e que a chave dela mude. Um builder MySQL os recusa:
`SQL dialect does not support FOR NO KEY UPDATE.`

- Pegue o lock dentro de uma transação, como acima: fora dela, cada instrução faz commit sozinha, e
  o lock termina com ela (veja **[Transações](/manual/ADI/Databases/SQL/Transaction/overview/)**).
  Coloque as instruções em um `try` e encerre a transação no `catch`, como
  **[Commit ou rollback](/guide/database-transactions/overview/#commit-ou-rollback)** mostra.
- Um `SELECT` com lock sempre roda no primário, mesmo com réplicas de leitura configuradas.
- O SQLite não tem locks de linha: o `lock()` lança `SQL dialect does not support row locks.` lá.
  Código que também roda no SQLite pergunta antes ao dialeto:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Capabilities;

$Builder = $Transaction
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Id, Operators::Equal, 1);

if ($Builder->Dialect->check(Capabilities::Lock)) {
   $Builder->lock(Locks::Update);
}
```

Por padrão, a instrução espera por uma linha que outra transação segura. O segundo argumento muda
isso: `Waits::Skip` deixa essas linhas fora do resultado, e `Waits::Never` faz a instrução falhar
na hora. Com `Waits::Skip`, workers que dividem uma tabela pegam cada um uma linha diferente dela:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Waits;

$Next = $Transaction
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsFalse)
   ->order(Orders::Asc, Columns::Id)
   ->limit(1)
   ->lock(Locks::Update, Waits::Skip);
```

```sql
SELECT "id" FROM "users" WHERE "active" IS FALSE ORDER BY "id" ASC LIMIT 1 FOR UPDATE SKIP LOCKED
```

Uma linha pulada não é informada, então use isso para uma fila e não para uma listagem. Com um join,
o terceiro argumento nomeia as tabelas a travar, e as linhas das outras ficam livres:
`lock(Locks::Update, Tables: [Tables::Users])` compila `FOR UPDATE OF "users"`. O PostgreSQL o exige
para travar um lado de um outer join.

## Referência

O `table()` do builder está na Referência de
**[Compondo queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#referência)**; o
`compile()` e as propriedades `$and` e `$or`, na do
**[Query Builder](/manual/ADI/Databases/SQL/Builder/overview/#referência)**; e o `table()`, o
`query()` e o `await()` da fachada, na do **[Banco SQL](/manual/ADI/Databases/SQL/overview/#referência)**.

### Métodos do builder

```php
select (BackedEnum|Stringable ...$Columns): static
```

Muda para o modo SELECT e adiciona as colunas à lista do select, depois das projeções já
adicionadas. Um builder sem colunas seleciona `*`.

```php
project (self|Query $Query, BackedEnum|Stringable $Alias): static
```

Muda para o modo SELECT e adiciona uma projeção de subquery escalar `(<query>) AS <alias>` na
posição exata em relação a `select()`, `aggregate()` e `count()`. A renumeração posiciona os
parâmetros dela antes de `FROM`, `JOIN` e `WHERE`. Valida `$Alias` na chamada (`naming: true`) e
preserva o roteamento para o primário quando `$Query` trava ou tem efeitos colaterais. Desde a 1.6.0.

```php
distinct (BackedEnum|Stringable ...$Columns): static
```

Muda para o modo SELECT. Sem argumentos, emite `SELECT DISTINCT`. Com uma ou mais colunas ou
`Expression`s, emite `SELECT DISTINCT ON (...)` no PostgreSQL (`Capabilities::DistinctOn`; recusado
no MySQL e no SQLite), acumulando entre chamadas e recusando combinações contraditórias com
`distinct()` sem argumentos. Desde a 1.6.0 para `$Columns`.

```php
exist (self|Query $Query, bool $not = false, Junctions $Junction = Junctions::And): static
```

Adiciona um predicado `EXISTS (<query>)` ou `NOT EXISTS (<query>)` (`not: true`) ao `WHERE`,
renumerando placeholders aninhados e preservando o roteamento para o primário no `Classifier`.
Aceito no nível superior e dentro de closures de `nest()` / `join()`; também acessível por
`->and->exist()` / `->or->exist()`. Desde a 1.6.0.

```php
filter (BackedEnum|Stringable $Column, null|Operators $Operator = null, mixed $value = null, Junctions $Junction = Junctions::And): static
```

Adiciona um predicado ao `WHERE`. O valor recebe bind, a menos que seja uma `Expression`, e é
verificado na hora: `Between` e `NotBetween` precisam de um array de dois valores, `In` e `NotIn` de
um array não vazio ou de um builder ou query compilada, `Distinct` e `NotDistinct` aceitam `null`,
escalares, `Expression`s, referências de coluna em closures de `ON` ou uma subquery escalar
`Builder`/`Query`, `Any` e `NotAny` precisam de um array 1D de escalares/`null` (`null` recusado em
`NotAny`), e os operadores `Is*` de nenhum valor — senão lança `InvalidArgumentException`. Sem
operador, `$Column` precisa ser uma `Expression`, escrita entre parênteses como uma condição inteira.
`$Junction` liga o predicado ao anterior e é ignorado no primeiro: deixe-o com `->or` e `->and`.

```php
nest (Closure $Group, Junctions $Junction = Junctions::And): static
```

Chama `$Group` com um builder novo do mesmo dialeto e adiciona os predicados de `exist()`, `filter()`,
`match()` e `nest()` que o closure criou como um único predicado entre parênteses. Um closure que
chama qualquer outra coisa lança `SQL group accepts only exist(), filter(), match() and nest(), not order().`,
com o nome da chamada, e um que não adiciona predicado lança
`SQL nested filter requires at least one filter.` O `compile($Dialect)` chama o closure de novo
quando reexecuta o builder, então mantenha-o sem efeitos colaterais. `$Junction` liga o grupo ao
predicado anterior e é ignorado no primeiro: deixe-o com `->or` e `->and`.

```php
match (BackedEnum|Stringable $Column, mixed $value, Matches $Match = Matches::Like, Junctions $Junction = Junctions::And): static
```

Adiciona um predicado textual ao `WHERE`, compilado pelo dialeto conforme `$Match`. Nos seis modos
literais (`Contains`, `ContainsInsensitive`, `StartsWith`, `StartsWithInsensitive`, `EndsWith`,
`EndsWithInsensitive`), escapa `!`, `%` e `_` com `!`, envolve com `%` e emite `ESCAPE '!'`
(preservando `\` literal em `NO_BACKSLASH_ESCAPES` no MySQL e `standard_conforming_strings` no
PostgreSQL, omitindo `LOWER()` no MySQL para depender de collations `_ci` e preservar índices B-Tree
— colunas `_cs`/`_bin` continuam sensíveis a maiúsculas sem `COLLATE` explícito ou expressão em
minúsculas — e usando `LOWER(...) LIKE LOWER(...) ESCAPE '!'` no SQLite `*Insensitive` mesmo com
`PRAGMA case_sensitive_like = ON`); `Like`, `Insensitive` e `Text` vinculam `$value` literalmente.
O valor precisa ser string; qualquer outra coisa lança `SQL text match value must be a string.`

```php
join (BackedEnum|Stringable $Table, BackedEnum|Stringable|Closure $Left, null|Operators $Operator = null, null|BackedEnum|Stringable $Right = null, Joins $Join = Joins::Inner): static
```

Adiciona um join de `$Table` em `$Left $Operator $Right`, dois identificadores e um operador que os
compara. Com um closure em `$Left`, a cláusula `ON` é o que as chamadas dele a `exist()`,
`filter()`, `match()` e `nest()` adicionam, e `$Operator` e `$Right` ficam de fora; o
`compile($Dialect)` chama o closure de novo quando reexecuta o builder. Lança
`SQL dialect does not support FULL JOIN.` para `Joins::Full` quando o dialeto não tem
`Capabilities::FullJoin`.

```php
alias (BackedEnum|Stringable $Identifier, BackedEnum|Stringable $Alias): static
```

Dá um alias a `$Identifier`: um alias de tabela para a tabela base ou uma tabela do join, um alias
de expressão para uma `Expression`, e um alias de coluna para qualquer outro nome — que vira alias
de tabela se `table()` ou `join()` adicionar depois uma tabela com esse nome. Lança
`SQL expression alias conflicts with an existing column alias.` ou
`SQL column alias conflicts with an existing expression alias.` quando um mesmo texto SQL receberia
os dois tipos.

```php
aggregate (Aggregates $Aggregate, BackedEnum|Stringable $Column, null|BackedEnum|Stringable $Alias = null, bool $distinct = false): static
```

Muda para o modo SELECT e adiciona `AVG`, `COUNT`, `MAX`, `MIN` ou `SUM` sobre uma coluna. A
coluna é resolvida pelos aliases de tabela na compilação. `distinct: true` compila
`FUNC(DISTINCT coluna)`. Uma coluna `*` pura é recusada com
`SQL aggregate cannot take *: use count() for COUNT(*).` Desde a 1.0.3 para `Count`, `distinct`, a
resolução de aliases e a recusa do `*`.

```php
count (null|BackedEnum|Stringable $Alias = null): static
```

Muda para o modo SELECT e adiciona `COUNT(*)`, que conta linhas — inclusive a linha preenchida com
`NULL` que um `LEFT JOIN` produz para um pai sem correspondência. Para contar os valores não `NULL`
de uma coluna, use `aggregate(Aggregates::Count, ...)`.

```php
group (BackedEnum|Stringable ...$Columns): static
```

Adiciona colunas ao `GROUP BY`. Uma coluna ou expressão selecionada que tem alias é citada por ele
(veja [Aliases](#aliases)).

```php
having (BackedEnum|Stringable $Column, null|Operators $Operator = null, mixed $value = null, Junctions $Junction = Junctions::And): static
```

Adiciona um predicado ao `HAVING`, com os valores e verificações do `filter()`. Uma coluna ou
expressão com alias é escrita como ela mesma, menos no MySQL, onde uma selecionada é citada pelo alias
(veja [Aliases](#aliases)).

```php
order (Orders $Order, BackedEnum|Stringable $Column, null|Nulls $Nulls = null): static
```

Adiciona um termo ao `ORDER BY`; uma coluna ou expressão selecionada que tem alias é citada por ele
(veja [Aliases](#aliases)). `$Nulls` posiciona os valores `NULL` — de
forma nativa no PostgreSQL e no SQLite, por uma ordenação por `IS NULL` no MySQL. Um case de `Nulls`
passado como coluna lança `SQL order requires a column identifier.`

```php
limit (int $count, null|int $offset = null): static
```

Define a contagem de linhas, e o offset, com bind, quando você dá um; sem ele, fica o offset que o
`skip()` definiu. Um valor negativo lança `SQL limit and offset must be non-negative integers.`

```php
skip (int $offset): static
```

Define só o offset, com bind; `0` também é escrito. Sem um `limit()`, o PostgreSQL escreve o `OFFSET`
sozinho, e o MySQL e o SQLite acrescentam a contagem de linhas que leem como "sem limite". Um valor negativo lança
`SQL offset must be a non-negative integer.`

```php
lock (Locks $Lock, null|Waits $Wait = null, array $Tables = []): static
```

Adiciona o lock de linha de `$Lock` a um `SELECT` e mantém a instrução no primário. `$Wait` diz o que
fazer com uma linha que outra transação segura — esperar por ela quando `null` — e `$Tables` limita o
lock a essas tabelas. Uma segunda chamada substitui a primeira. Lança
`SQL dialect does not support row locks.` quando o dialeto não tem `Capabilities::Lock`, e
`SQL dialect does not support FOR NO KEY UPDATE.` ou `… FOR KEY SHARE.` quando não tem
`Capabilities::KeyLock`.

### Enums desta página

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Todo case de todo enum do builder, e o
SQL para o qual ele compila, está em
**[Enums auxiliares](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#enums-auxiliares)**.

| Enum | Cases usados aqui |
| --- | --- |
| `Aggregates` | `Count`, `Maximum` |
| `Capabilities` | `DistinctOn`, `FullJoin`, `KeyLock`, `Lock` |
| `Joins` | `Full`, `Inner`, `Left`, `Right` |
| `Junctions` | `And`, `Or` |
| `Locks` | `KeyShare`, `NoKeyUpdate`, `Share`, `Update` |
| `Matches` | `Contains`, `ContainsInsensitive`, `EndsWith`, `EndsWithInsensitive`, `Insensitive`, `Like`, `StartsWith`, `StartsWithInsensitive`, `Text` |
| `Nulls` | `First`, `Last` |
| `Operators` | `Any`, `Between`, `Distinct`, `Equal`, `Greater`, `GreaterOrEqual`, `In`, `IsFalse`, `IsNotNull`, `IsNull`, `IsTrue`, `Less`, `LessOrEqual`, `NotAny`, `NotBetween`, `NotDistinct`, `NotIn`, `Unequal` |
| `Orders` | `Asc`, `Desc` |
| `Waits` | `Never`, `Skip` |
