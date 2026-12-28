# Query dialects

The builder has one fluent API. The active dialect controls identifier quoting, placeholders
and a few SQL features.

## Choosing the dialect

The facade takes its dialect from the `driver` config key — the key that also picks the wire
driver: `pgsql` (the default), `mysql` or `sqlite`; in a project, `DB_CONNECTION` sets it (see
**[Choose a driver](/guide/database-dbal/overview/#choose-a-driver)**). Every builder the facade
starts compiles with that dialect (see
**[Entry points](/manual/ADI/Databases/SQL/Builder/overview/#entry-points)**):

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

Building the facade opens no connection, so this runs without a server. The examples below
continue this script: they use these enums, this `$Database` and the imports of the blocks before
them. Outside a builder, `Identifier::quote()` quotes for a
process-wide default dialect instead — see
**[Dynamic identifiers](/manual/ADI/Databases/SQL/Builder/Composing/overview/#dynamic-identifiers)**.

## Same builder, different SQL

`compile($Dialect)` compiles a builder for another dialect. How it replays the builder's calls, and
keeps one result per dialect class, is in
**[Compile and run](/manual/ADI/Databases/SQL/Builder/overview/#compile-and-run)**; how a compiled
`Query` embedded in a statement is written, in
**[IN subqueries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#in-subqueries)**. Here one
upsert compiles for the three:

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

The parameters are `[1, 'Ada']` on all three. How each engine treats the conflict columns is in
**[Writing rows](/manual/ADI/Databases/SQL/Builder/Writing/overview/#upsert)**.

## Differences that matter

| Feature | PostgreSQL | MySQL | SQLite |
|---------|------------|-------|--------|
| [Identifier quotes](/manual/ADI/Databases/SQL/Builder/Composing/overview/#dynamic-identifiers) | `"name"` | `` `name` `` | `"name"` |
| Placeholders | `$1`, `$2` | `?`, `?` | `?1`, `?2` |
| [`output()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#returning-output) | `RETURNING` | rejected | rejected (the `sqlite3` extension would run it twice) |
| [`upsert()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#upsert) | `ON CONFLICT` | `ON DUPLICATE KEY UPDATE` | `ON CONFLICT` |
| [`reconcile()`](/manual/ADI/Databases/SQL/Builder/Writing/overview/#choose-what-an-upsert-updates) | `ON CONFLICT`, target or `ON CONSTRAINT`, optional `DO UPDATE ... WHERE` | `ON DUPLICATE KEY UPDATE`, never target, constraint or `WHERE` | `ON CONFLICT`, target and optional `DO UPDATE ... WHERE`, never `ON CONSTRAINT` |
| [`distinct(...$Columns)`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#distinct-on-postgresql) | `SELECT DISTINCT ON (...)` | rejected | rejected |
| [`Operators::Distinct`, `NotDistinct`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filters) | `IS [NOT] DISTINCT FROM` | `NOT (a <=> b)` / `a <=> b` | `IS [NOT] DISTINCT FROM` (SQLite ≥ 3.39) |
| [`Operators::Any`, `NotAny`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#filters) | `= ANY($n)` / `NOT (col = ANY($n))` (1 array param, even for `[]`) | `IN` / `NOT IN`, or `1 = 0` / `1 = 1` for `[]` | `IN` / `NOT IN`, or `1 = 0` / `1 = 1` for `[]` |
| [`skip()` without `limit()`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#limit-and-offset) | `OFFSET $1` | `LIMIT ? OFFSET ?`, with `9223372036854775807` as the count | `LIMIT -1 OFFSET ?1` |
| [`lock()`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#row-locks) | `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE`, `FOR KEY SHARE` | `FOR UPDATE`, `FOR SHARE` | rejected |
| [`Joins::Full`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#joins) | `FULL JOIN` | rejected | `FULL JOIN` |
| [`Matches::Like`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#text-matching) | `LIKE`, case-sensitive | `LIKE`, by collation | `LIKE`, case-insensitive for ASCII |
| [`Matches::Insensitive`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#text-matching) | `ILIKE` | `LIKE` (by `_ci` collation) | `LIKE ... COLLATE NOCASE` |
| [`Matches::Contains`, `StartsWith`, `EndsWith`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#text-matching) | `LIKE ... ESCAPE '!'` | `LIKE ... ESCAPE '!'` (by collation) | `LIKE ... ESCAPE '!'` (ASCII case-insensitive unless `PRAGMA case_sensitive_like = ON`) |
| [`Matches::*Insensitive` (literal)](/manual/ADI/Databases/SQL/Builder/Reading/overview/#text-matching) | `ILIKE ... ESCAPE '!'` | `LIKE ... ESCAPE '!'` (by `_ci` collation; preserves B-Tree indexes) | `LOWER(...) LIKE LOWER(...) ESCAPE '!'` (safe even with `PRAGMA case_sensitive_like = ON`) |
| [`Matches::Text`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#text-matching) | `to_tsvector(...) @@ plainto_tsquery(...)` | `MATCH (...) AGAINST (...)` | `MATCH` |
| [`Nulls::First/Last`](/manual/ADI/Databases/SQL/Builder/Reading/overview/#grouping-having-and-order) | native `NULLS` clause | boolean sort expression | native `NULLS` clause |

A linked feature can fail at run time, or answer differently, on some engine; its link leads to the
page that explains it engine by engine.

## Capabilities

The builder uses `Capabilities` to reject unsupported features early:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Capabilities;

$Builder = $Database->table(Tables::Users);

$Builder->Dialect->check(Capabilities::Output); // false on MySQL and SQLite
$Builder->Dialect->check(Capabilities::Lock);   // false on SQLite
$Builder->Dialect->check(Capabilities::Upsert); // true on the three
```

Calling `output()` on a MySQL or SQLite builder throws `InvalidArgumentException` with
`SQL dialect does not support RETURNING output.` before broken SQL is produced — at the call, or
inside `compile($Dialect)` when a builder that used `output()` replays into one of them.

| Capability | What it covers | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- | --- |
| `Alias` | `having()` names a selected column by its alias | no | yes | no |
| `ConflictCondition` | `reconcile(..., Condition:)` (`DO UPDATE SET ... WHERE`) | yes | no | yes |
| `ConflictConstraint` | `reconcile(..., Constraint:)` (`ON CONFLICT ON CONSTRAINT`) | yes | no | no |
| `DistinctOn` | `distinct(...$Columns)` (`SELECT DISTINCT ON (...)`) | yes | no | no |
| `FullJoin` | `Joins::Full` | yes | no | yes |
| `KeyLock` | `Locks::KeyShare`, `Locks::NoKeyUpdate` | yes | no | no |
| `Lock` | `lock()` | yes | yes | no |
| `Output` | `output()` | yes | no | no |
| `Target` | `reconcile()` with the unique key it answers | yes | no | yes |
| `Untargeted` | `reconcile()` that updates on a conflict with any unique key | no | yes | yes |
| `Upsert` | `upsert()` | yes | yes | yes |

`Alias` only chooses the text: without it, `having()` repeats the column or the expression. The call
of any other throws when its capability is missing. None covers `Matches::Text`, nor the engine's
version: an SQLite older than 3.39.0 refuses a `FULL JOIN` when the statement runs.

## Dialect registry

`Bootgly\ADI\Databases\SQL\Builder\Dialects` maps a driver name to a dialect. The facade builds one
when it is constructed and fetches its `driver` from it:

```php
use Bootgly\ADI\Databases\SQL\Builder\Dialects;

$Dialects = new Dialects;

$Dialects->fetch()::class;                       // Bootgly\ADI\Databases\SQL\Builder\Dialects\PostgreSQL
$Dialects->fetch('mysqli') === $Dialects->MySQL; // true
$Dialects->fetch('sqlite3')::class;              // Bootgly\ADI\Databases\SQL\Builder\Dialects\SQLite
```

| Names | Dialect |
|-------|---------|
| `pgsql` (the default), `postgres`, `postgresql` | `PostgreSQL` |
| `mysql`, `mysqli` | `MySQL` |
| `sqlite`, `sqlite3` | `SQLite` |

- Names match exactly, in lower case. Any other — `mariadb`, `PGSQL` — throws
  `InvalidArgumentException` with `SQL builder dialect is not registered: mariadb`, which is what
  `new SQL()` throws for such a `driver`.
- The registry accepts more names than the facade runs: only `pgsql`, `mysql` and `sqlite` also
  name a wire driver (see **[Driver names](/manual/ADI/Database/Config/overview/#driver-names)**).
- Each registry holds one instance per dialect, so `fetch()` returns the same object every time.
- It has no way to add a dialect: a custom one goes to the builder directly.

## Writing a custom dialect

A dialect is a subclass of `Bootgly\ADI\Databases\SQL\Builder\Dialect`. Extend a shipped one and
override what differs — here, text search through PostgreSQL's `english` configuration, which stems
words:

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

Run it through `query()` on a PostgreSQL facade: with the bios `Databases and engines` and
`A database pioneer`, it finds both rows, where the shipped dialect finds only the second.

- **Inject it** — `new Builder($Dialect)` builds with the dialect from the start, and
  `$Builder->compile($Dialect)` replays an existing builder through it. `SQL::table()` and
  `Transaction::table()` keep the facade's dialect, since the registry cannot take a new one.
- **The hooks** — `Dialect` declares eight abstract methods — `quote()`, `mark()`, `rebase()`,
  `order()`, `slice()`, `upsert()`, `match()` and `output()` — plus `check()`, which reports every
  capability as supported until you override it. A `false` makes the call that needs the capability
throw. The others have a body you may override too: `bind()`, `contain()`, `differ()`, `express()`,
`lock()`, `paginate()` and `reconcile()`. A dialect that overrides `slice()` keeps it: the builder binds the row count and the
offset through `paginate()` only when `paginate()` is declared in the same class as `slice()` or
below it. To have them bound, override `paginate()`. The protected helpers `segment()` and
  `resolve()` quote a dotted name and build an `ON CONFLICT` clause. Each one is in the
  [Reference](#reference).
- **Keep it stateless** — `compile($Dialect)` keeps its result per dialect class, and a builder whose
  dialect has the same class compiles with its own instance. Two instances of one class with
  different settings therefore compile alike: give each variant a class of its own.

## Executing the dialects

Every dialect has a matching native wire driver, so the SQL a dialect generates runs end to end,
with the same Pool, transactions and ORM on the three engines. See
**[SQL Drivers](/manual/ADI/Databases/SQL/Drivers/overview/)** for driver selection and the
capability matrix, and **[Type mapping](/manual/ADI/Databases/SQL/Drivers/Types/overview/)** for how
each driver binds the values you pass and decodes what comes back.

## Reference

The builder's `$Dialect` property and `compile()` are in the
**[Query Builder](/manual/ADI/Databases/SQL/Builder/overview/#reference)** Reference, and
`Identifier::quote()` and `Identifier::configure()` in the
**[Composing queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#reference)** one.

### Dialects

```php
__construct ()
```
Creates the registry with one instance of each shipped dialect.

```php
fetch (string $driver = 'pgsql'): Dialect
```
Returns the dialect registered under `$driver` — see [Dialect registry](#dialect-registry) for the
names. Throws `InvalidArgumentException` with `SQL builder dialect is not registered: <name>` for
any other.

```php
public private(set) MySQL $MySQL
```
The registry's MySQL dialect, returned for `mysql` and `mysqli`.

```php
public private(set) PostgreSQL $PostgreSQL
```
The registry's PostgreSQL dialect, returned for `pgsql`, `postgres` and `postgresql`.

```php
public private(set) SQLite $SQLite
```
The registry's SQLite dialect, returned for `sqlite` and `sqlite3`.

### Dialect

`Bootgly\ADI\Databases\SQL\Builder\Dialect` is abstract; `PostgreSQL`, `MySQL` and `SQLite` in
`Bootgly\ADI\Databases\SQL\Builder\Dialects` extend it.

```php
check (Capabilities $Capability): bool
```
Whether the dialect supports `$Capability`. The base returns `true` for every case; what the shipped
ones return is in [Capabilities](#capabilities). New cases come with new releases, so a `check()` of
your own answers the ones it knows and leaves the others to `parent::check($Capability)`: a case it
answers `false` by default refuses the call that needs it.

```php
contain (string|Closure $column, array $values, array &$parameters, bool $not = false): string
```
Writes a membership predicate for `Operators::Any` / `Operators::NotAny`. The base expands non-empty
lists to `IN` / `NOT IN` and folds `[]` to `1 = 0` / `1 = 1` (calling a `$column` closure only when
rendered so bound left-hand expressions leak no parameters); `PostgreSQL` binds one array parameter
as `= ANY($n)` / `NOT (... = ANY($n))`.

```php
differ (string $column, string $right, bool $not = false): string
```
Writes a null-safe comparison for `Operators::Distinct` / `Operators::NotDistinct`:
`IS [NOT] DISTINCT FROM` in the base (`PostgreSQL`, `SQLite`), and `NOT (col <=> rhs)` /
`col <=> rhs` on `MySQL`.

```php
bind (mixed $value, array &$parameters): string
```
Appends one value to `$parameters` and returns its placeholder.

```php
express (string $SQL, array $values, array &$parameters): string
```
Writes an expression with its values bound where the text marks them with `?`, outside literals,
quoted names and comments.

```php
lock (Locks $Lock, null|Waits $Wait = null, array $tables = []): string
```
Writes the row locking clause, with no space before it, for quoted `$tables` names.

```php
paginate (null|int $limited, null|int $offset, array &$parameters): string
```
Writes the `LIMIT` and `OFFSET` clause with its numbers bound, the row count first. A row count left
in the text, as the one of PostgreSQL and SQLite is, must open the clause as ` LIMIT 10` for `Query::slice()` to replace
it. A `null` offset is
one nobody asked for; with no row count either, the builder writes no clause and does not call it. The base returns what `slice()` does.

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
Writes the conflict clause of `reconcile()`. `$updates` maps each quoted column to `null`, for the
incoming value, or to an expression as `['SQL' => …, 'values' => […]]`. `$predicate` is the text
of a partial index's predicate, `$constraint` a quoted unique constraint name (`ON CONSTRAINT`), and
`$condition` an optional `['SQL' => …, 'values' => […]]` for `DO UPDATE SET ... WHERE`.

```php
public bool $paginated { get; }
```
Whether the builder uses `paginate()` for this dialect; `false` when a subclass overrides only
`slice()`.

```php
abstract quote (string $name): string
```
Quotes an identifier, dotted names segment by segment.

```php
abstract mark (int $position): string
```
Writes the placeholder of the parameter at `$position`, counted from 1 — `$1`, `?` or `?1` in the
shipped dialects.

```php
abstract rebase (string $sql, int $offset): string
```
Renumbers the placeholders of an embedded statement by `$offset`, the count of parameters before
it, outside literals, quoted names and comments. MySQL's `?` need none, so its dialect returns the SQL
unchanged.

```php
abstract order (string $column, Orders $Order, null|Nulls $Nulls = null): string
```
Writes one `ORDER BY` item, with the `NULLS FIRST` or `NULLS LAST` placement of `$Nulls`.

```php
abstract slice (null|int $limited, int $offset): string
```
Writes the `LIMIT` and `OFFSET` text, with a leading space, or an empty string when neither is set.

```php
abstract upsert (array $assignments, array $conflicts): string
```
Writes the conflict clause of an `INSERT`, with a leading space, from the quoted assigned columns
(the keys of `$assignments`) and the quoted `$conflicts`; an empty string when `$conflicts` is
empty.

```php
abstract match (string $column, string $placeholder, Matches $Match): string
```
Writes the text predicate for `$Match` on `$column`.

```php
abstract output (string $sql, array $columns): string
```
Appends the `RETURNING` columns to a write, or returns `$sql` unchanged when `$columns` is empty.
`MySQL` throws `SQL dialect does not support RETURNING output.` for a non-empty list.

```php
protected segment (string $name, string $open, string $close, string $escape): string
```
Splits `$name` on dots and wraps each segment in `$open` and `$close`, replacing `$close` inside it
with `$escape`; a `*` segment stays bare. Throws `InvalidArgumentException` with
`SQL identifier segment cannot be empty.` for an empty segment.

```php
protected resolve (array $assignments, array $conflicts, string $source = 'EXCLUDED'): string
```
Builds `ON CONFLICT (...) DO UPDATE SET column = EXCLUDED.column, ...` — with `$source` in place of
`EXCLUDED` — for every assigned column that is not a conflict column, or
`ON CONFLICT (...) DO NOTHING` when none is left, with a leading space; an empty string when
`$conflicts` is empty. The PostgreSQL and SQLite `upsert()` return it.

### Auxiliaries

```php
static check (string $class): bool
```
Whether `$class` is one of the builder's auxiliary enums.

```php
const array ENUMS
```
The auxiliary enum classes, as listed in [Auxiliary enums](#auxiliary-enums).

### Auxiliary enums

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Each case is followed by the SQL it
compiles to, where that SQL is fixed:

| Enum | Cases |
|------|-------|
| `Aggregates` | `Average` (`AVG`), `Count` (`COUNT`, since 1.0.3), `Maximum` (`MAX`), `Minimum` (`MIN`), `Sum` (`SUM`) |
| `Capabilities` | `Alias`, `ConflictCondition`, `ConflictConstraint`, `DistinctOn`, `FullJoin`, `KeyLock`, `Lock`, `Output`, `Target`, `Untargeted`, `Upsert` — see [Capabilities](#capabilities) |
| `Joins` | `Full` (`FULL JOIN`), `Inner` (`JOIN`), `Left` (`LEFT JOIN`), `Right` (`RIGHT JOIN`) |
| `Junctions` | `And` (`AND`), `Or` (`OR`) |
| `Locks` | `KeyShare` (`FOR KEY SHARE`), `NoKeyUpdate` (`FOR NO KEY UPDATE`), `Share` (`FOR SHARE`), `Update` (`FOR UPDATE`) |
| `Matches` | `Contains`, `ContainsInsensitive`, `EndsWith`, `EndsWithInsensitive`, `Insensitive`, `Like`, `StartsWith`, `StartsWithInsensitive`, `Text` — each dialect writes its own, see [Differences that matter](#differences-that-matter) |
| `Modes` | `Delete`, `Insert`, `Select`, `Update` |
| `Nulls` | `First` (`NULLS FIRST`), `Last` (`NULLS LAST`) — MySQL writes an `IS NULL` sort instead |
| `Operators` | `Any` (`ANY`), `Between` (`BETWEEN … AND …`), `Distinct` (`IS DISTINCT FROM` / `NOT (<=>)`), `Equal` (`=`), `Greater` (`>`), `GreaterOrEqual` (`>=`), `In` (`IN (…)`), `IsFalse` (`IS FALSE`), `IsNotNull` (`IS NOT NULL`), `IsNull` (`IS NULL`), `IsTrue` (`IS TRUE`), `Less` (`<`), `LessOrEqual` (`<=`), `NotAny` (`NOT ANY`), `NotBetween` (`NOT BETWEEN … AND …`), `NotDistinct` (`IS NOT DISTINCT FROM` / `<=>`), `NotIn` (`NOT IN (…)`), `Unequal` (`<>`) |
| `Orders` | `Asc` (`ASC`), `Desc` (`DESC`) |
| `Waits` | `Never` (`NOWAIT`), `Skip` (`SKIP LOCKED`) |
