# Dialetos de query

O builder tem uma API fluente única. O dialeto ativo controla quote de identificadores,
placeholders e alguns recursos SQL.

## Escolhendo o dialeto

A fachada pega o dialeto da chave de config `driver` — a chave que também escolhe o wire driver:
`pgsql` (o padrão), `mysql` ou `sqlite`; em um projeto, quem a define é `DB_CONNECTION` (veja
**[Escolher um driver](/guide/database-dbal/overview/#escolher-um-driver)**). Todo builder que a
fachada inicia compila com esse dialeto (veja
**[Pontos de entrada](/manual/ADI/Databases/SQL/Builder/overview/#pontos-de-entrada)**):

```php
use Bootgly\ADI\Databases\SQL;

enum Tables: string { case Users = 'users'; }
enum Columns: string { case Id = 'id'; case Name = 'name'; case Bio = 'bio'; }

$Database = new SQL([
   'driver' => 'mysql',
   'host' => '127.0.0.1',
   'port' => 3306,
   'database' => 'app',
   'username' => 'app',
   'password' => 'secret',
]);

$Database->Dialect::class; // Bootgly\ADI\Databases\SQL\Builder\Dialects\MySQL
```

Montar a fachada não abre conexão, então isto roda sem servidor. Os exemplos abaixo continuam este
script: usam estes enums, este `$Database` e os imports dos blocos anteriores. Fora de um builder,
o `Identifier::quote()` faz quote por um dialeto
padrão do processo — veja
**[Identificadores dinâmicos](/manual/ADI/Databases/SQL/Builder/Composing/overview/#identificadores-dinâmicos)**.

## Mesmo builder, SQL diferente

`compile($Dialect)` compila um builder para outro dialeto. Como ele reexecuta as chamadas do
builder, e guarda um resultado por classe de dialeto, está em
**[Compile e execute](/manual/ADI/Databases/SQL/Builder/overview/#compile-e-execute)**; como uma
`Query` compilada embutida em uma instrução é escrita, em
**[Subqueries em IN](/manual/ADI/Databases/SQL/Builder/Composing/overview/#subqueries-em-in)**. Aqui
um upsert compila para os três:

```php
use Bootgly\ADI\Databases\SQL\Builder\Dialects\MySQL;
use Bootgly\ADI\Databases\SQL\Builder\Dialects\PostgreSQL;
use Bootgly\ADI\Databases\SQL\Builder\Dialects\SQLite;

$Builder = $Database
   ->table(Tables::Users)
   ->insert()
   ->set(Columns::Id, 1)
   ->set(Columns::Name, 'Ada')
   ->upsert(Columns::Id);

$Builder->compile(new PostgreSQL);
$Builder->compile(new MySQL);
$Builder->compile(new SQLite);
```

PostgreSQL:

```sql
INSERT INTO "users" ("id", "name") VALUES ($1, $2) ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name"
```

MySQL:

```sql
INSERT INTO `users` (`id`, `name`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `name` = VALUES(`name`)
```

SQLite:

```sql
INSERT INTO "users" ("id", "name") VALUES (?1, ?2) ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name"
```

Os parâmetros são `[1, 'Ada']` nos três. Como cada engine trata as colunas de conflito está em
**[Escrevendo linhas](/manual/ADI/Databases/SQL/Builder/Writing/overview/#upsert)**.

## Diferenças que importam

| Recurso | PostgreSQL | MySQL | SQLite |
|---------|------------|-------|--------|
| [Quote de identificador](/manual/ADI/Databases/SQL/Builder/Composing/overview/#identificadores-dinâmicos) | `"name"` | `` `name` `` | `"name"` |
| Placeholders | `$1`, `$2` | `?`, `?` | `?1`, `?2` |
| [`output()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#retornar-output) | `RETURNING` | rejeitado | rejeitado (a extensão `sqlite3` executaria 2 vezes) |
| [`upsert()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#upsert) | `ON CONFLICT` | `ON DUPLICATE KEY UPDATE` | `ON CONFLICT` |
| [`reconcile()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#escolha-o-que-um-upsert-atualiza) | `ON CONFLICT`, alvo ou `ON CONSTRAINT`, `DO UPDATE ... WHERE` opcional | `ON DUPLICATE KEY UPDATE`, nunca alvo, constraint ou `WHERE` | `ON CONFLICT`, alvo e `DO UPDATE ... WHERE` opcional, nunca `ON CONSTRAINT` |
| [`distinct(...$Columns)`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#distinct-on-postgresql) | `SELECT DISTINCT ON (...)` | rejeitado | rejeitado |
| [`Operators::Distinct`, `NotDistinct`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filtros) | `IS [NOT] DISTINCT FROM` | `NOT (a <=> b)` / `a <=> b` | `IS [NOT] DISTINCT FROM` (SQLite ≥ 3.39) |
| [`Operators::Any`, `NotAny`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filtros) | `= ANY($n)` / `NOT (col = ANY($n))` (1 parâmetro array, mesmo para `[]`) | `IN` / `NOT IN`, ou `1 = 0` / `1 = 1` para `[]` | `IN` / `NOT IN`, ou `1 = 0` / `1 = 1` para `[]` |
| [`skip()` sem `limit()`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#limit-e-offset) | `OFFSET $1` | `LIMIT ? OFFSET ?`, com `9223372036854775807` como contagem | `LIMIT -1 OFFSET ?1` |
| [`lock()`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#locks-de-linha) | `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE`, `FOR KEY SHARE` | `FOR UPDATE`, `FOR SHARE` | rejeitado |
| [`Joins::Full`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#joins) | `FULL JOIN` | rejeitado | `FULL JOIN` |
| [`Matches::Like`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#busca-textual) | `LIKE`, sensível a maiúsculas | `LIKE`, pela collation | `LIKE`, insensível a maiúsculas em ASCII |
| [`Matches::Insensitive`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#busca-textual) | `ILIKE` | `LIKE` (pela collation `_ci`) | `LIKE ... COLLATE NOCASE` |
| [`Matches::Contains`, `StartsWith`, `EndsWith`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#busca-textual) | `LIKE ... ESCAPE '!'` | `LIKE ... ESCAPE '!'` (pela collation) | `LIKE ... ESCAPE '!'` (insensível em ASCII salvo com `PRAGMA case_sensitive_like = ON`) |
| [`Matches::*Insensitive` (literais)](/manual/ADI/Databases/SQL/Builder/Reading/overview/#busca-textual) | `ILIKE ... ESCAPE '!'` | `LIKE ... ESCAPE '!'` (pela collation `_ci`; preserva índices B-Tree) | `LOWER(...) LIKE LOWER(...) ESCAPE '!'` (seguro mesmo com `PRAGMA case_sensitive_like = ON`) |
| [`Matches::Text`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#busca-textual) | `to_tsvector(...) @@ plainto_tsquery(...)` | `MATCH (...) AGAINST (...)` | `MATCH` |
| [`Nulls::First/Last`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#agrupamento-having-e-order) | cláusula `NULLS` nativa | expressão booleana de ordenação | cláusula `NULLS` nativa |

Um recurso com link pode falhar em tempo de execução, ou responder diferente, em alguma engine; o
link leva à página que o explica engine por engine.

## Capabilities

O builder usa `Capabilities` para rejeitar recursos sem suporte cedo:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Capabilities;

$Builder = $Database->table(Tables::Users);

$Builder->Dialect->check(Capabilities::Output); // false on MySQL and SQLite
$Builder->Dialect->check(Capabilities::Lock);   // false on SQLite
$Builder->Dialect->check(Capabilities::Upsert); // true on the three
```

Chamar `output()` em um builder MySQL ou SQLite lança `InvalidArgumentException` com
`SQL dialect does not support RETURNING output.` antes de produzir SQL quebrado — na chamada, ou
dentro de `compile($Dialect)` quando um builder que usou `output()` é reexecutado em um deles.

| Capability | O que cobre | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- | --- |
| `Alias` | o `having()` cita uma coluna selecionada pelo alias | não | sim | não |
| `ConflictCondition` | `reconcile(..., Condition:)` (`DO UPDATE SET ... WHERE`) | sim | não | sim |
| `ConflictConstraint` | `reconcile(..., Constraint:)` (`ON CONFLICT ON CONSTRAINT`) | sim | não | não |
| `DistinctOn` | `distinct(...$Columns)` (`SELECT DISTINCT ON (...)`) | sim | não | não |
| `FullJoin` | `Joins::Full` | sim | não | sim |
| `KeyLock` | `Locks::KeyShare`, `Locks::NoKeyUpdate` | sim | não | não |
| `Lock` | `lock()` | sim | sim | não |
| `Output` | `output()` | sim | não | não |
| `Target` | `reconcile()` com a chave única a que responde | sim | não | sim |
| `Untargeted` | `reconcile()` que atualiza em um conflito com qualquer chave única | não | sim | sim |
| `Upsert` | `upsert()` | sim | sim | sim |

`Alias` só escolhe o texto: sem ela, o `having()` repete a coluna ou a expressão. A chamada de
qualquer outra lança quando a capability falta. Nenhuma cobre `Matches::Text`, nem a versão da
engine: um SQLite anterior à 3.39.0 recusa um `FULL JOIN` quando a instrução roda.

## Registro de dialetos

`Bootgly\ADI\Databases\SQL\Builder\Dialects` mapeia um nome de driver para um dialeto. A fachada
cria um quando é construída e busca nele o seu `driver`:

```php
use Bootgly\ADI\Databases\SQL\Builder\Dialects;

$Dialects = new Dialects;

$Dialects->fetch()::class;                       // Bootgly\ADI\Databases\SQL\Builder\Dialects\PostgreSQL
$Dialects->fetch('mysqli') === $Dialects->MySQL; // true
$Dialects->fetch('sqlite3')::class;              // Bootgly\ADI\Databases\SQL\Builder\Dialects\SQLite
```

| Nomes | Dialeto |
|-------|---------|
| `pgsql` (o padrão), `postgres`, `postgresql` | `PostgreSQL` |
| `mysql`, `mysqli` | `MySQL` |
| `sqlite`, `sqlite3` | `SQLite` |

- Os nomes casam exatamente, em minúsculas. Qualquer outro — `mariadb`, `PGSQL` — lança
  `InvalidArgumentException` com `SQL builder dialect is not registered: mariadb`, que é o que
  `new SQL()` lança para um `driver` assim.
- O registro aceita mais nomes do que a fachada roda: só `pgsql`, `mysql` e `sqlite` também nomeiam
  um wire driver (veja **[Nomes de driver](/manual/ADI/Database/Config/overview/#nomes-de-driver)**).
- Cada registro guarda uma instância por dialeto, então `fetch()` retorna o mesmo objeto toda vez.
- Ele não tem como receber um dialeto novo: um dialeto próprio vai direto para o builder.

## Escrevendo um dialeto próprio

Um dialeto é uma subclasse de `Bootgly\ADI\Databases\SQL\Builder\Dialect`. Estenda um dos que vêm
com o framework e sobrescreva o que muda — aqui, busca textual pela configuração `english` do
PostgreSQL, que reduz palavras ao radical:

```php
use Bootgly\ADI\Databases\SQL\Builder;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Matches;

class English extends PostgreSQL
{
   public function match (string $column, string $placeholder, Matches $Match): string
   {
      if ($Match === Matches::Text) {
         return "to_tsvector('english', {$column}) @@ plainto_tsquery('english', {$placeholder})";
      }

      return parent::match($column, $placeholder, $Match);
   }
}

$Search = (new Builder(new English))
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->match(Columns::Bio, 'database', Matches::Text);

$Search->compile()->SQL; // SELECT "id" FROM "users" WHERE to_tsvector('english', "bio") @@ plainto_tsquery('english', $1)
```

Rode-o com `query()` em uma fachada PostgreSQL: com as bios `Databases and engines` e
`A database pioneer`, ele encontra as duas linhas, onde o dialeto que vem com o framework encontra
só a segunda.

- **Injete-o** — `new Builder($Dialect)` monta com o dialeto desde o início, e
  `$Builder->compile($Dialect)` reexecuta um builder existente por ele. `SQL::table()` e
  `Transaction::table()` mantêm o dialeto da fachada, já que o registro não recebe um novo.
- **Os hooks** — `Dialect` declara oito métodos abstratos — `quote()`, `mark()`, `rebase()`,
  `order()`, `slice()`, `upsert()`, `match()` e `output()` — mais `check()`, que informa toda
  capability como suportada até você sobrescrevê-lo. Um `false` faz a chamada que precisa da capability
  lançar. Os outros têm um corpo que você também pode sobrescrever: `bind()`, `contain()`, `differ()`,
  `express()`, `lock()`, `paginate()` e `reconcile()`. Um dialeto que sobrescreve o `slice()` o mantém: o builder vincula a
  contagem de linhas e o offset pelo `paginate()` só quando o `paginate()` é declarado na mesma classe
  que o `slice()` ou abaixo dela. Para tê-los vinculados, sobrescreva o `paginate()`. Os helpers protegidos `segment()` e
  `resolve()` fazem o quote de um nome com pontos e montam uma cláusula `ON CONFLICT`. Cada um está
  na [Referência](#referência).
- **Mantenha-o sem estado** — `compile($Dialect)` guarda o resultado por classe de dialeto, e um
  builder cujo dialeto tem a mesma classe compila com a própria instância. Duas instâncias de uma
  classe com configurações diferentes compilam igual: dê a cada variante uma classe própria.

## Executando os dialetos

Todo dialeto tem um wire driver nativo correspondente, então o SQL que um dialeto gera executa de
ponta a ponta, com o mesmo Pool, transações e ORM nas três engines. Veja
**[Drivers SQL](/manual/ADI/Databases/SQL/Drivers/overview/)** para seleção de driver e a matriz de
capacidades, e **[Mapeamento de tipos](/manual/ADI/Databases/SQL/Drivers/Types/overview/)** para como cada
driver vincula os valores que você passa e decodifica o que volta.

## Referência

A propriedade `$Dialect` do builder e o `compile()` estão na Referência de
**[Query Builder](/manual/ADI/Databases/SQL/Builder/overview/#referência)**, e o
`Identifier::quote()` e o `Identifier::configure()` na de
**[Compondo queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#referência)**.

### Dialects

```php
__construct ()
```
Cria o registro com uma instância de cada dialeto que vem com o framework.

```php
fetch (string $driver = 'pgsql'): Dialect
```
Retorna o dialeto registrado sob `$driver` — veja [Registro de dialetos](#registro-de-dialetos) para
os nomes. Lança `InvalidArgumentException` com `SQL builder dialect is not registered: <name>` para
qualquer outro.

```php
public private(set) MySQL $MySQL
```
O dialeto MySQL do registro, retornado para `mysql` e `mysqli`.

```php
public private(set) PostgreSQL $PostgreSQL
```
O dialeto PostgreSQL do registro, retornado para `pgsql`, `postgres` e `postgresql`.

```php
public private(set) SQLite $SQLite
```
O dialeto SQLite do registro, retornado para `sqlite` e `sqlite3`.

### Dialect

`Bootgly\ADI\Databases\SQL\Builder\Dialect` é abstrata; `PostgreSQL`, `MySQL` e `SQLite` em
`Bootgly\ADI\Databases\SQL\Builder\Dialects` a estendem.

```php
check (Capabilities $Capability): bool
```
Se o dialeto suporta `$Capability`. A base retorna `true` para todo case; o que os dialetos que vêm
com o framework retornam está em [Capabilities](#capabilities). Versões novas trazem cases novos, então
um `check()` seu responde os que conhece e deixa os outros para o `parent::check($Capability)`: um case
a que ele responde `false` por padrão recusa a chamada que precisa dele.

```php
contain (string|Closure $column, array $values, array &$parameters, bool $not = false): string
```
Escreve um predicado de pertinência para `Operators::Any` / `Operators::NotAny`. A base expande
listas não vazias para `IN` / `NOT IN` e dobra `[]` para `1 = 0` / `1 = 1` (chamando uma closure
`$column` só quando renderizada para que expressões vinculadas à esquerda não vazem parâmetros); o
`PostgreSQL` vincula um único parâmetro array como `= ANY($n)` / `NOT (... = ANY($n))`.

```php
differ (string $column, string $right, bool $not = false): string
```
Escreve uma comparação null-safe para `Operators::Distinct` / `Operators::NotDistinct`:
`IS [NOT] DISTINCT FROM` na base (`PostgreSQL`, `SQLite`) e `NOT (col <=> rhs)` / `col <=> rhs` no
`MySQL`.

```php
bind (mixed $value, array &$parameters): string
```
Acrescenta um valor a `$parameters` e retorna o placeholder dele.

```php
express (string $SQL, array $values, array &$parameters): string
```
Escreve uma expressão com os valores vinculados onde o texto os marca com `?`, fora de literais, nomes
entre aspas e comentários.

```php
lock (Locks $Lock, null|Waits $Wait = null, array $tables = []): string
```
Escreve a cláusula de lock de linha, sem espaço na frente, para nomes `$tables` com quote.

```php
paginate (null|int $limited, null|int $offset, array &$parameters): string
```
Escreve a cláusula de `LIMIT` e `OFFSET` com os números vinculados, a contagem de linhas primeiro. Uma
contagem deixada no texto, como a do PostgreSQL e a do SQLite, precisa abrir a cláusula como ` LIMIT 10` para o
`Query::slice()` trocá-la. Um offset `null` é um que ninguém pediu;
sem quantidade de linhas também, o builder não escreve cláusula nenhuma e não o chama. A base retorna o que o `slice()` escreve.

```php
reconcile (
   array $assignments,
   array $targets,
   array $updates,
   null|string $predicate,
   array &$parameters,
   null|string $constraint = null,
   null|array $condition = null
): string
```
Escreve a cláusula de conflito do `reconcile()`. `$updates` mapeia cada coluna com quote para `null`,
o valor que chega, ou para uma expressão como `['SQL' => …, 'values' => […]]`. `$predicate` é o
texto do predicado de um índice parcial, `$constraint` um nome de constraint única com quote
(`ON CONSTRAINT`), e `$condition` um `['SQL' => …, 'values' => […]]` opcional para
`DO UPDATE SET ... WHERE`.

```php
public bool $paginated { get; }
```
Se o builder usa o `paginate()` para este dialeto; `false` quando uma subclasse sobrescreve só o
`slice()`.

```php
abstract quote (string $name): string
```
Faz o quote de um identificador, nomes com pontos segmento por segmento.

```php
abstract mark (int $position): string
```
Escreve o placeholder do parâmetro na posição `$position`, contada a partir de 1 — `$1`, `?` ou
`?1` nos dialetos que vêm com o framework.

```php
abstract rebase (string $sql, int $offset): string
```
Renumera os placeholders de uma instrução embutida por `$offset`, a quantidade de parâmetros antes
dela, fora de literais, nomes entre aspas e comentários. Os `?` do MySQL não precisam disso, então o
dialeto dele retorna o SQL sem mudança.

```php
abstract order (string $column, Orders $Order, null|Nulls $Nulls = null): string
```
Escreve um item de `ORDER BY`, com a posição `NULLS FIRST` ou `NULLS LAST` de `$Nulls`.

```php
abstract slice (null|int $limited, int $offset): string
```
Escreve o texto de `LIMIT` e `OFFSET`, com um espaço na frente, ou uma string vazia quando nenhum
dos dois está definido.

```php
abstract upsert (array $assignments, array $conflicts): string
```
Escreve a cláusula de conflito de um `INSERT`, com um espaço na frente, a partir das colunas
atribuídas com quote (as chaves de `$assignments`) e das `$conflicts` com quote; uma string vazia
quando `$conflicts` está vazio.

```php
abstract match (string $column, string $placeholder, Matches $Match): string
```
Escreve o predicado de texto para `$Match` em `$column`.

```php
abstract output (string $sql, array $columns): string
```
Acrescenta as colunas de `RETURNING` a uma escrita, ou retorna `$sql` sem mudança quando `$columns`
está vazio. O `MySQL` lança `SQL dialect does not support RETURNING output.` para uma lista não
vazia.

```php
protected segment (string $name, string $open, string $close, string $escape): string
```
Divide `$name` nos pontos e envolve cada segmento em `$open` e `$close`, trocando `$close` dentro
dele por `$escape`; um segmento `*` fica sem quote. Lança `InvalidArgumentException` com
`SQL identifier segment cannot be empty.` para um segmento vazio.

```php
protected resolve (array $assignments, array $conflicts, string $source = 'EXCLUDED'): string
```
Monta `ON CONFLICT (...) DO UPDATE SET column = EXCLUDED.column, ...` — com `$source` no lugar de
`EXCLUDED` — para toda coluna atribuída que não é coluna de conflito, ou
`ON CONFLICT (...) DO NOTHING` quando não sobra nenhuma, com um espaço na frente; uma string vazia
quando `$conflicts` está vazio. O `upsert()` do PostgreSQL e do SQLite o retorna.

### Auxiliaries

```php
static check (string $class): bool
```
Se `$class` é um dos enums auxiliares do builder.

```php
const array ENUMS
```
As classes de enum auxiliares, como listadas em [Enums auxiliares](#enums-auxiliares).

### Enums auxiliares

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Cada case vem seguido do SQL para o
qual compila, quando esse SQL é fixo:

| Enum | Cases |
|------|-------|
| `Aggregates` | `Average` (`AVG`), `Count` (`COUNT`, desde a 1.0.3), `Maximum` (`MAX`), `Minimum` (`MIN`), `Sum` (`SUM`) |
| `Capabilities` | `Alias`, `ConflictCondition`, `ConflictConstraint`, `DistinctOn`, `FullJoin`, `KeyLock`, `Lock`, `Output`, `Target`, `Untargeted`, `Upsert` — veja [Capabilities](#capabilities) |
| `Joins` | `Full` (`FULL JOIN`), `Inner` (`JOIN`), `Left` (`LEFT JOIN`), `Right` (`RIGHT JOIN`) |
| `Junctions` | `And` (`AND`), `Or` (`OR`) |
| `Locks` | `KeyShare` (`FOR KEY SHARE`), `NoKeyUpdate` (`FOR NO KEY UPDATE`), `Share` (`FOR SHARE`), `Update` (`FOR UPDATE`) |
| `Matches` | `Contains`, `ContainsInsensitive`, `EndsWith`, `EndsWithInsensitive`, `Insensitive`, `Like`, `StartsWith`, `StartsWithInsensitive`, `Text` — cada dialeto escreve o seu, veja [Diferenças que importam](#diferenças-que-importam) |
| `Modes` | `Delete`, `Insert`, `Select`, `Update` |
| `Nulls` | `First` (`NULLS FIRST`), `Last` (`NULLS LAST`) — o MySQL escreve uma ordenação por `IS NULL` no lugar |
| `Operators` | `Any` (`ANY`), `Between` (`BETWEEN … AND …`), `Distinct` (`IS DISTINCT FROM` / `NOT (<=>)`), `Equal` (`=`), `Greater` (`>`), `GreaterOrEqual` (`>=`), `In` (`IN (…)`), `IsFalse` (`IS FALSE`), `IsNotNull` (`IS NOT NULL`), `IsNull` (`IS NULL`), `IsTrue` (`IS TRUE`), `Less` (`<`), `LessOrEqual` (`<=`), `NotAny` (`NOT ANY`), `NotBetween` (`NOT BETWEEN … AND …`), `NotDistinct` (`IS NOT DISTINCT FROM` / `<=>`), `NotIn` (`NOT IN (…)`), `Unequal` (`<>`) |
| `Orders` | `Asc` (`ASC`), `Desc` (`DESC`) |
| `Waits` | `Never` (`NOWAIT`), `Skip` (`SKIP LOCKED`) |
