# Reading rows

Start with `$Database->table(...)`, choose columns, then add filters and shape the result.
`$Database` is the SQL facade. In an `HTTP_Server_CLI` route it is `$Response->Database`; in a
project's boot function, command or script,
`new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure())`; outside a
project, `new SQL([...])` with the connection keys — see
**[Open a database](/manual/ADI/Databases/SQL/overview/#open-a-database)**. Running a statement and
reading its outcome and errors are covered on **[SQL database](/manual/ADI/Databases/SQL/overview/)**.

## Names used on this page

Builder identifiers are string-backed enum cases, or `Identifier` objects for names known only at
runtime (see **[Dynamic identifiers](/manual/ADI/Databases/SQL/Builder/Composing/overview/#dynamic-identifiers)**).
The examples below use these enums:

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

The dialect quotes a dotted value segment by segment: `Columns::UsersId` compiles to
`"users"."id"`. Qualify a column as `table.column` when the query joins or aliases tables — a table
alias rewrites only the references that start with its table's name (see [Aliases](#aliases)).

## A first query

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

`compile()` shows the statement the builder sends, here for PostgreSQL. MySQL quotes with backticks
and writes `?` placeholders, SQLite writes `?1` (see
**[Query dialects](/manual/ADI/Databases/SQL/Builder/Dialects/overview/)**). Every value you
filter on is bound as a parameter, never written into the SQL text, and so is the offset — the text of an
`Expression` is the one exception (see [Filters](#filters)). The row count of `limit()`, always an
integer, is written in the text on PostgreSQL and SQLite and bound on MySQL. `query()` takes
the builder, or the compiled `Query`, and `await()` returns the finished operation, whose
`Result->rows` holds the rows keyed by column name
(see **[Read the outcome](/manual/ADI/Databases/SQL/overview/#read-the-outcome)**). With read
replicas configured, a `SELECT` without a [row lock](#row-locks) can run on a replica (see
**[Routing rules](/guide/database-read-replicas/overview/#routing-rules)**).

## Select and distinct

```php
$Database->table(Tables::Users);                                     // SELECT * FROM "users"
$Database->table(Tables::Users)->select();                           // SELECT * FROM "users"
$Database->table(Tables::Users)->select(Columns::Id, Columns::Name); // SELECT "id", "name" FROM "users"
$Database->table(Tables::Users)->distinct()->select(Columns::City);  // SELECT DISTINCT "city" FROM "users"
```

A builder reads by default: with no columns, it selects `*`. `distinct()` with no arguments removes
duplicate rows (`SELECT DISTINCT`).

`select()`, `project()`, `count()` and `aggregate()` append projections in call order:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Aggregates;

$Database
   ->table(Tables::Users)
   ->aggregate(Aggregates::Maximum, Columns::Id, Aliases::Total)
   ->select(Columns::Name)
   ->group(Columns::Name);
```

Compiles to:

```sql
SELECT MAX("id") AS "total", "name" FROM "users" GROUP BY "name"
```

### Distinct on (PostgreSQL) :version="v1.6.0";

Passing one or more columns or `Expression`s to `distinct()` emits PostgreSQL `SELECT DISTINCT ON (...)`
(refused on MySQL and SQLite, which lack `Capabilities::DistinctOn`):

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

Bound `Expression`s inside `distinct()` bind before `SELECT` columns and `WHERE`, and share their
placeholder numbers with matching `SELECT` and `ORDER BY` expressions on PostgreSQL. Repeated
`distinct($Column)` calls accumulate; combining bare `distinct()` with `distinct($Column)` throws
`InvalidArgumentException`.

## Filters

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Id, Operators::Between, [1, 10])
   ->filter(Columns::City, Operators::In, ['London', 'Paris'])
   ->filter(Columns::Name, Operators::IsNotNull);
```

Compiles to:

```sql
SELECT "id" FROM "users" WHERE "id" BETWEEN $1 AND $2 AND "city" IN ($3, $4) AND "name" IS NOT NULL
```

The parameters are `[1, 10, 'London', 'Paris']`. Each `filter()` adds one `WHERE` predicate,
joined to the previous one with `AND` — for `OR`, see [OR and AND](#or-and-and). The operator
decides the value:

- `Equal`, `Unequal`, `Greater`, `GreaterOrEqual`, `Less` and `LessOrEqual` bind one value.
- `Distinct` and `NotDistinct` perform null-safe inequality/equality (`IS [NOT] DISTINCT FROM` on
  PostgreSQL and SQLite; `NOT (col <=> rhs)` and `col <=> rhs` on MySQL) and accept `null`,
  scalars, `Expression`s, column references inside `join()` `ON` closures, and scalar `Builder` /
  `Query` subqueries.
- `Between` and `NotBetween` take an array of exactly two values.
- `In` and `NotIn` take a non-empty array, or a builder or compiled query that becomes a subquery
  (see **[IN subqueries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#in-subqueries)**).
- `Any` and `NotAny` take a 1D array of scalars (and `null` for `Any`; empty `[]` is allowed):
  PostgreSQL binds the whole array as a single parameter (`= ANY($n)` / `NOT (col = ANY($n))`),
  keeping one cached prepared statement across every list length; MySQL and SQLite expand non-empty
  lists to `IN` / `NOT IN` and fold `[]` to `1 = 0` / `1 = 1` with zero parameters. Under SQL
  three-valued logic, `NotAny([])` keeps `NULL` rows (`1 = 1` and `NOT (NULL = ANY('{}'))` are both
  `TRUE`), while `NotAny(['a'])` excludes `NULL` rows (`NOT (NULL = ANY('{a}'))` and `NULL NOT IN ('a')`
  are both `NULL`); `NotAny` refuses `null` inside its list just like `NotIn`.
- `IsNull`, `IsNotNull`, `IsTrue` and `IsFalse` take no value.

A value that does not fit throws `InvalidArgumentException` from `filter()` itself, before anything
compiles: `SQL BETWEEN filter requires exactly two values.`,
`SQL IN filter requires a non-empty array value.`, `SQL ANY filter requires an array value.` or
`SQL literal filters do not accept values.` So does a builder or a compiled query given to any
operator other than `In`, `NotIn`, `Distinct` and `NotDistinct`:
`SQL subquery requires Operators::In, Operators::NotIn, Operators::Distinct or Operators::NotDistinct.`
An object the driver has no mapping for given to a single-value operator fails only when the
operation runs: `await()` throws `RuntimeException` (`PostgreSQL parameter must be scalar, array or null.` on PostgreSQL). What each driver binds is in
**[Type mapping](/manual/ADI/Databases/SQL/Drivers/Types/overview/)**, and every operator and the SQL it
compiles to are in
**[Auxiliary enums](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#auxiliary-enums)**.

`NULL` is neither equal nor unequal to anything: `filter(Columns::City, Operators::Equal, null)`
matches no row, and `Operators::Unequal`, `NotIn` and `NotBetween` skip the rows whose value is
`NULL`. Test for it with `IsNull` or `IsNotNull`. A `NULL` in the list of a `NOT IN` matches no row
at all, so `NotIn` refuses an array that holds one — but it cannot see inside a subquery: select a
column that is never `NULL` there, or filter it with `IsNotNull`.

An `Expression` value is not bound: its text takes the placeholder's place, which is how one column
is compared with another. Its text reaches the database as written, so keep user input out of it
and write names the way your engine reads them — MySQL, by default, reads `"city"` as the string
`'city'`, while a lowercase name left unquoted, such as `city`, works on all three. See
**[Trusted expressions](/manual/ADI/Databases/SQL/Builder/Composing/overview/#trusted-expressions)**.

An `Expression` with no operator is a whole condition, which reaches what `filter()` has no operator
for. The values it marks with `?` are bound:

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

The builder writes it in parentheses, so an `OR` inside it stays inside. `having()` takes one too.

## OR and AND

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->or->filter(Columns::Name, Operators::Equal, 'Ada');
```

Compiles to:

```sql
SELECT "id" FROM "users" WHERE "active" IS TRUE OR "name" = $1
```

`->or` joins the predicate that follows it with `OR`, and only that one: the next predicate is
joined with `AND` again. `->and` spells out the default. Both are read-only properties that return a
proxy with five methods — `exist()`, `filter()`, `match()`, `having()` and `nest()` — so `->or->exist(...)`, `->or->match(...)` and
`->or->having(...)` work the same way. `WHERE` and `HAVING` each have a first predicate, which has
nothing to join: an `->or` before it is ignored, and `->filter(...)->or->having(...)` starts
`HAVING` without an `OR`.

The builder writes the predicates in call order without parentheses, and SQL evaluates `AND` before
`OR`:

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Active, Operators::IsTrue)
   ->filter(Columns::Name, Operators::Equal, 'Ada')
   ->or->filter(Columns::City, Operators::Equal, 'London');
```

That compiles to `WHERE "active" IS TRUE AND "name" = $1 OR "city" = $2`, which reads
`("active" IS TRUE AND "name" = $1) OR "city" = $2`: an inactive user in London passes. Group
predicates with `nest()`. Its closure receives a new builder, and what it filters becomes one
predicate in parentheses:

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

`->or->nest(...)` joins a whole group with `OR`:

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

A group holds `WHERE` predicates only: the closure may call `exist()`, `filter()`, `match()` and `nest()`.
Anything else — `having()`, `select()`, `order()`, `limit()` — makes `nest()` throw, naming the call:
`SQL group accepts only exist(), filter(), match() and nest(), not order().` For a grouped `HAVING`, pass
`having()` a whole condition. A closure that adds no predicate throws
`SQL nested filter requires at least one filter.` `compile()` calls the closure again whenever it
replays the builder for another dialect (see
**[Compile and run](/manual/ADI/Databases/SQL/Builder/overview/#compile-and-run)**), so keep it free
of side effects.

`exist()`, `filter()`, `match()`, `having()` and `nest()` end with a `Junctions $Junction = Junctions::And`
parameter. It is what `->or` and `->and` pass for you, so write the proxy form instead of passing it.

## Text matching

For user-supplied search terms, prefer the **literal** `Matches` modes — they escape `!`, `%` and
`_` with `!` automatically, wrap the bound value in `%` as requested, and emit `ESCAPE '!'` on
every engine so `%`, `_`, `!` and `\` in user input always match strictly literally:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Matches;

$Query = $Database
   ->table(Tables::Products)
   ->select(Columns::Id)
   ->match(Columns::Name, '50%_off', Matches::ContainsInsensitive)
   ->compile();
// Bound parameter: '%50!%!_off%'
```

```sql
-- PostgreSQL
SELECT "id" FROM "products" WHERE "name" ILIKE $1 ESCAPE '!'
-- MySQL
SELECT `id` FROM `products` WHERE `name` LIKE ? ESCAPE '!'
-- SQLite
SELECT "id" FROM "products" WHERE LOWER("name") LIKE LOWER(?1) ESCAPE '!'
```

Six literal modes cover substring, prefix and suffix matching in both case-sensitive and
case-insensitive forms:

| Mode | Bound pattern | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- | --- |
| `Matches::Contains` | `%{escaped}%` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by collation) | `LIKE ?1 ESCAPE '!'` (ASCII case-insensitive unless `PRAGMA case_sensitive_like = ON`) |
| `Matches::ContainsInsensitive` | `%{escaped}%` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by `_ci` collation) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |
| `Matches::StartsWith` | `{escaped}%` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by collation) | `LIKE ?1 ESCAPE '!'` |
| `Matches::StartsWithInsensitive` | `{escaped}%` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by `_ci` collation) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |
| `Matches::EndsWith` | `%{escaped}` | `LIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by collation) | `LIKE ?1 ESCAPE '!'` |
| `Matches::EndsWithInsensitive` | `%{escaped}` | `ILIKE $1 ESCAPE '!'` | `LIKE ? ESCAPE '!'` (by `_ci` collation) | `LOWER(...) LIKE LOWER(?1) ESCAPE '!'` |

`ESCAPE '!'` leaves literal `\` intact and works identically across MySQL (both with default
`sql_mode` and with `NO_BACKSLASH_ESCAPES` / `ANSI`), PostgreSQL (both with
`standard_conforming_strings = on` and `off`) and SQLite. On MySQL, `*Insensitive` literal modes
and `Matches::Insensitive` omit `LOWER()` and rely on MySQL's default `_ci` column collation so
B-Tree indexes remain usable; on `_cs` or `_bin` columns, `LIKE` stays case-sensitive unless matched
with an explicit `COLLATE` clause or lowercase expression. SQLite keeps
`LOWER(...) LIKE LOWER(...) ESCAPE '!'` for every `*Insensitive` literal mode so case-insensitivity
holds even when `PRAGMA case_sensitive_like = ON` is enabled (where SQLite ignores `COLLATE NOCASE`
on `LIKE`). Replaying the same builder across dialects (`compile($Dialect)`) never double-escapes
the value.

When you intentionally supply a raw `LIKE` pattern with wildcards (`%` for any run of characters,
`_` for a single character), use `Matches::Like` (the default) or `Matches::Insensitive`:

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

`match()` adds one text predicate to `WHERE`, joined like a `filter()`. Its value is bound like any
other and must be a string — anything else throws `SQL text match value must be a string.` For raw
pattern modes, what matches depends on the engine:

| Mode | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- |
| `Matches::Like`, the default | case-sensitive | follows the column's collation: MySQL 8's default, `utf8mb4_0900_ai_ci`, ignores case and accents | ignores case for ASCII letters only |
| `Matches::Insensitive` | ignores case as the column's collation defines it — ASCII letters only under `C` | relies on the column's `_ci` collation (preserves B-Tree indexes); stays case-sensitive on `_cs` / `_bin` columns | ignores case for ASCII letters only: `é%` does not find `Élise` |

In `Matches::Like` and `Matches::Insensitive`, `match()` binds the value verbatim, so a `%` or `_`
stays a wildcard and no `ESCAPE` clause is emitted. Reach for the six literal modes above whenever
the value comes from user input.

`Matches::Text` runs the engine's full-text search:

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

Each engine needs its own setup and reads the value its own way:

| | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- |
| Needs | nothing: any text column | a `FULLTEXT` index on the column, or the statement fails with `1191: Can't find FULLTEXT index matching the column list` | a column of an FTS5 virtual table, or the statement fails with `unable to use function MATCH in the requested context` |
| `'first database'` finds | rows that hold both words | rows that hold either word | rows that hold both words |
| Words | whole words, any case, no stemming: `database` does not find `Databases` | whole words, no stemming; stopwords such as `the`, and words shorter than three characters, find nothing | whole words, any case, no stemming |

On SQLite the value is an FTS5 query: `OR`, `NOT` and a trailing `*` are operators, and a `'`, `-`
or `:` in it fails the statement. To search user input as a phrase there, wrap it in double quotes
and double any `"` inside it.

PostgreSQL searches through its `simple` configuration, which is what leaves words unstemmed; a
dialect of your own can search through another one, as
**[Writing a custom dialect](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#writing-a-custom-dialect)**
shows.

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

`join()` adds a table and one `ON` comparison between two columns. Neither side is a value, so
nothing is bound. The operator compares the two — `Equal`, `Unequal`, `Distinct`, `NotDistinct`, `Greater`, `GreaterOrEqual`,
`Less` or `LessOrEqual` — and any other throws
`SQL join cannot compare two columns with IN: use a closure.`, with the operator's own name. The last
argument picks the join: `Joins::Inner`, the default, keeps the rows that match on both sides;
`Joins::Left` keeps every row of the base table, `Joins::Right` every row of the joined table, and
`Joins::Full` every row of both.

For more than one condition, pass a closure. It adds predicates as a `nest()` closure does, and
inside it an enum case or an `Identifier` given as a value is a column, while anything else is bound:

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

The place matters on an outer join: in `ON`, a user whose only post is a draft stays in the result
with a `NULL` title, while the same predicate in `WHERE` removes that user.

Rows are keyed by column name, so two selected columns with the same name — `users.id` and
`posts.id`, say — come back as one key holding the later column's value. Alias one of them (see
[Aliases](#aliases)).

Not every engine runs every join. PostgreSQL runs all four. SQLite runs `RIGHT JOIN` and
`FULL JOIN` from version 3.39.0 on, and an older SQLite rejects them. MySQL has no `FULL JOIN`:
`join()` throws `SQL dialect does not support FULL JOIN.` there. Check
`$Builder->Dialect->check(Capabilities::FullJoin)` in code that runs on more than one engine.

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

A table gets its alias from the second argument of `table()`, or from `alias()` on the base table or
a joined one. The alias renders `"users" AS "u"` and rewrites every reference that starts with the
table's name — `"users"."id"` becomes `"u"."id"` — in the select list, `ON`, `WHERE`, `GROUP BY`,
`HAVING`, `ORDER BY` and the aggregated columns. An unqualified column such as `Columns::Id` stays as
it is, and so does the text of an `Expression`: write the alias inside it. `alias()` can come before
or after the `join()` that adds its table — an alias for a table the builder does not have yet waits
for it.

Columns and expressions take aliases too:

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

The select list renders `AS`, and `GROUP BY` and `ORDER BY` name the alias instead of the column or
the expression. `WHERE`, `ON` and `HAVING` keep the column: SQL evaluates the first two before the
select list, and PostgreSQL's `HAVING` sees no output names. MySQL is the other way round: its
`HAVING` sees only what is selected or grouped, so there it names the alias, and
`having($Distance, Operators::Less, 10)` filters a computed column with no group. An alias given to a column that is not
in the select list names nothing, so `GROUP BY` and `ORDER BY` keep the column too. An expression
alias belongs to the SQL text and its bound values, so any `Expression` equal in both gets it.

`HAVING` works on the column under its alias:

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

## Grouping, having and order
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

That lists the cities with more than one active user, the busiest first. `group()` appends
`GROUP BY` columns. `having()` filters the groups, with the operators, values and checks of
`filter()`, and `->or->having(...)` joins a predicate with `OR`. `order()` takes a direction and a
column — or an output name, as `Aliases::Total` here — and each call appends one `ORDER BY` term.

Ordering can place `NULL` values:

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

Without `Nulls`, the engines disagree: PostgreSQL sorts `NULL` after every value in `ASC` order and
before them in `DESC` order, and MySQL and SQLite do the opposite. Pass `Nulls::First` or
`Nulls::Last` when the position matters. MySQL has no `NULLS` clause, so its dialect sorts on
`IS NULL` first.

## Counting and aggregates

Count per group with `Aggregates::Count` — here, how many posts each user has written:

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

Count the joined column, not the rows. A user with no posts still gets one row from the
`LEFT JOIN`, with every `posts` column `NULL`: `count()` compiles `COUNT(*)` and reports that
user with 1 post, while `COUNT("p"."id")` skips the `NULL` and reports 0. The aggregated
column follows table aliases like every other reference, whether the alias is registered
before or after `aggregate()`.

To filter on the count, pass `having()` an `Expression`. Its text reaches the database as written,
so spell the table alias in it:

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

The statement ends in `GROUP BY "u"."id" HAVING COUNT(p.id) > $1`.

`distinct: true` aggregates each distinct value once:

```php
$Database
   ->table(Tables::Users)
   ->aggregate(Aggregates::Count, Columns::City, Aliases::Cities, distinct: true);
```

Compiles to:

```sql
SELECT COUNT(DISTINCT "city") AS "cities" FROM "users"
```

It works with every aggregate. It is not `distinct()`, which removes duplicate result rows
(`SELECT DISTINCT`) and never enters the aggregate.

> Since 1.0.3 — before, `Aggregates` had no `Count`, `aggregate()` had no `distinct`
> argument and accepted a `*` column, and an aggregated column ignored table aliases.

## Limit and offset

```php
$Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->order(Orders::Asc, Columns::Id)
   ->limit(25)
   ->skip(50);
```

Compiles to:

```sql
SELECT "id" FROM "users" ORDER BY "id" ASC LIMIT 25 OFFSET $1
```

The parameters are `[50]`; on MySQL, which binds the row count too, `[25, 50]`.
`limit($count)` sets the row count and `skip($offset)` the offset, in
any order; `limit($count, $offset)` sets both. Order the rows before you slice them: without
`ORDER BY`, the engine returns them in any order, and pages can overlap. `limit(0)` returns no rows.
An offset you give is always written, `0` included. A negative number throws
`SQL limit and offset must be non-negative integers.` from `limit()` and
`SQL offset must be a non-negative integer.` from `skip()`.

The offset is a parameter, so every page of one size has the same SQL text and the driver prepares it
once. PostgreSQL still plans such a query on each run, since the best plan depends on the offset; one
with `limit()` alone settles on a plan after five runs. `limit(25, 0)` for the first page has the text
of the others, where `limit(25)` alone has no `OFFSET`. To take other pages of a query you compiled, without compiling it again, see
**[Reuse a compiled query](/manual/ADI/Databases/SQL/Builder/overview/#reuse-a-compiled-query)**.

Skipping without a limit is spelled differently by each dialect, and the builder handles that
for you. Only PostgreSQL's grammar accepts a standalone `OFFSET n`; MySQL and SQLite require a
row count before it, so the builder gives the one that means "no limit" there —
`9223372036854775807` on MySQL, `-1` on SQLite. Write `skip(50)` and the same query runs everywhere.

To page through entities by page number or cursor, see
**[ORM pagination](/manual/ADI/Databases/SQL/Repository/Pagination/overview/)**.

## Row locks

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

The `SELECT` compiles to `SELECT "id", "name" FROM "users" WHERE "id" = $1 FOR UPDATE`.
`Locks::Update` appends `FOR UPDATE`: until the transaction ends, other transactions can neither
change the selected rows nor lock them, so nobody changes the row between the read and the
`UPDATE`. `Locks::Share` appends `FOR SHARE`, which stops other transactions from changing the rows
but lets them take a share lock too. PostgreSQL and MySQL support both. PostgreSQL has two weaker
ones: `Locks::NoKeyUpdate` (`FOR NO KEY UPDATE`) lets other transactions insert rows that reference
the locked one, and `Locks::KeyShare` (`FOR KEY SHARE`) only stops the row from being deleted and its
key from changing. A MySQL builder refuses them:
`SQL dialect does not support FOR NO KEY UPDATE.`

- Take the lock inside a transaction, as above: outside one, each statement commits on its own, and
  its lock ends with it (see **[Transactions](/manual/ADI/Databases/SQL/Transaction/overview/)**).
  Put the statements in a `try` and end the transaction in the `catch`, as
  **[Commit or roll back](/guide/database-transactions/overview/#commit-or-roll-back)** shows.
- A locked `SELECT` always runs on the primary, even with read replicas configured.
- SQLite has no row locks: `lock()` throws `SQL dialect does not support row locks.` there. Code that
  also runs on SQLite asks the dialect first:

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

By default, the statement waits for a row another transaction holds. The second argument changes
that: `Waits::Skip` leaves the held rows out of the result, and `Waits::Never` fails the statement at
once. With `Waits::Skip`, workers that share a table each take a different row of it:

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

A row skipped is not reported, so use it for a queue and not for a listing. With a join, the third
argument names the tables to lock, and the rows of the others stay free:
`lock(Locks::Update, Tables: [Tables::Users])` compiles `FOR UPDATE OF "users"`. PostgreSQL requires
it to lock one side of an outer join.

## Reference

The builder's `table()` is in the
**[Composing queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/#reference)** Reference;
`compile()` and the `$and` and `$or` properties in the
**[Query Builder](/manual/ADI/Databases/SQL/Builder/overview/#reference)** one; and the facade's
`table()`, `query()` and `await()` in the **[SQL database](/manual/ADI/Databases/SQL/overview/#reference)**
one.

### Builder methods

```php
select (BackedEnum|Stringable ...$Columns): static
```

Switches to SELECT mode and appends the columns to the select list, after the projections already
added. A builder with no columns selects `*`.

```php
project (self|Query $Query, BackedEnum|Stringable $Alias): static
```

Switches to SELECT mode and appends a scalar subquery projection `(<query>) AS <alias>` at its exact
position relative to `select()`, `aggregate()` and `count()`. Rebase order places its parameters
before `FROM`, `JOIN` and `WHERE`. Validates `$Alias` at call time (`naming: true`) and preserves
primary routing when `$Query` locks or has side effects. Since 1.6.0.

```php
distinct (BackedEnum|Stringable ...$Columns): static
```

Switches to SELECT mode. With no arguments, emits `SELECT DISTINCT`. With one or more columns or
`Expression`s, emits PostgreSQL `SELECT DISTINCT ON (...)` (`Capabilities::DistinctOn`; refused on
MySQL and SQLite), accumulating across calls and refusing contradictory combinations with bare
`distinct()`. Since 1.6.0 for `$Columns`.

```php
exist (self|Query $Query, bool $not = false, Junctions $Junction = Junctions::And): static
```

Appends an `EXISTS (<query>)` or `NOT EXISTS (<query>)` predicate (`not: true`) to `WHERE`, rebasing
nested placeholders and preserving `Classifier` primary routing. Allowed both at top level and inside
`nest()` / `join()` closures; also reachable through `->and->exist()` / `->or->exist()`. Since 1.6.0.

```php
filter (BackedEnum|Stringable $Column, null|Operators $Operator = null, mixed $value = null, Junctions $Junction = Junctions::And): static
```

Appends one `WHERE` predicate. The value is bound, unless it is an `Expression`, and checked at once:
`Between` and `NotBetween` need an array of two values, `In` and `NotIn` a non-empty array or a
builder or compiled query, `Distinct` and `NotDistinct` accept `null`, scalars, `Expression`s,
column references in `ON` closures or a scalar `Builder`/`Query` subquery, `Any` and `NotAny` need a
1D array of scalars/`null` (`null` refused in `NotAny`), and the `Is*` operators no value — otherwise
it throws `InvalidArgumentException`. Without an operator, `$Column` must be an `Expression`, written
in parentheses as a whole condition. `$Junction` joins the predicate to the previous one, and is
ignored on the first: leave it to `->or` and `->and`.

```php
nest (Closure $Group, Junctions $Junction = Junctions::And): static
```

Calls `$Group` with a new builder of the same dialect and appends the `exist()`, `filter()`, `match()` and
`nest()` predicates the closure added as one predicate in parentheses. A closure that calls anything
else throws `SQL group accepts only exist(), filter(), match() and nest(), not order().`, with the name of the
call, and one that adds no predicate `SQL nested filter requires at least one filter.`
`compile($Dialect)` calls the closure again when it replays the builder, so keep it free of side
effects. `$Junction` joins the group to the previous predicate, and is ignored on the first: leave
it to `->or` and `->and`.

```php
match (BackedEnum|Stringable $Column, mixed $value, Matches $Match = Matches::Like, Junctions $Junction = Junctions::And): static
```

Appends one text predicate to `WHERE`, compiled by the dialect for `$Match`. For the six literal
modes (`Contains`, `ContainsInsensitive`, `StartsWith`, `StartsWithInsensitive`, `EndsWith`,
`EndsWithInsensitive`), escapes `!`, `%` and `_` with `!`, wraps with `%` and emits `ESCAPE '!'`
(leaving literal `\` intact across MySQL `NO_BACKSLASH_ESCAPES` and PostgreSQL
`standard_conforming_strings`, omitting `LOWER()` on MySQL to rely on `_ci` column collations and
preserve B-Tree indexes — `_cs`/`_bin` columns remain case-sensitive without an explicit `COLLATE`
or lowercase expression — and using `LOWER(...) LIKE LOWER(...) ESCAPE '!'` on SQLite
`*Insensitive` even with `PRAGMA case_sensitive_like = ON`); `Like`, `Insensitive` and `Text` bind
`$value` verbatim. The value must be a string; anything else throws
`SQL text match value must be a string.`

```php
join (BackedEnum|Stringable $Table, BackedEnum|Stringable|Closure $Left, null|Operators $Operator = null, null|BackedEnum|Stringable $Right = null, Joins $Join = Joins::Inner): static
```

Appends a join of `$Table` on `$Left $Operator $Right`, two identifiers and an operator that compares
them. With a closure as `$Left`, the `ON` clause is what its `exist()`, `filter()`, `match()` and
`nest()` calls add, and `$Operator` and `$Right` stay out; `compile($Dialect)` calls the closure
again when it replays the builder. Throws `SQL dialect does not support FULL JOIN.` for
`Joins::Full` when the dialect lacks `Capabilities::FullJoin`.

```php
alias (BackedEnum|Stringable $Identifier, BackedEnum|Stringable $Alias): static
```

Gives `$Identifier` an alias: a table alias for the base table or a joined table, an expression alias
for an `Expression`, and a column alias for any other name — which becomes a table alias if
`table()` or `join()` later adds a table of that name. Throws
`SQL expression alias conflicts with an existing column alias.` or
`SQL column alias conflicts with an existing expression alias.` when one SQL text would get both
kinds.

```php
aggregate (Aggregates $Aggregate, BackedEnum|Stringable $Column, null|BackedEnum|Stringable $Alias = null, bool $distinct = false): static
```

Switches to SELECT mode and appends `AVG`, `COUNT`, `MAX`, `MIN` or `SUM` over one column. The
column resolves through table aliases at compile time. `distinct: true` compiles
`FUNC(DISTINCT column)`. A bare `*` column is refused with
`SQL aggregate cannot take *: use count() for COUNT(*).` Since 1.0.3 for `Count`, `distinct`, the
alias resolution and the `*` refusal.

```php
count (null|BackedEnum|Stringable $Alias = null): static
```

Switches to SELECT mode and appends `COUNT(*)`, which counts rows — including the `NULL`-filled row
a `LEFT JOIN` produces for an unmatched parent. To count a column's non-`NULL` values, use
`aggregate(Aggregates::Count, ...)`.

```php
group (BackedEnum|Stringable ...$Columns): static
```

Appends `GROUP BY` columns. A selected column or expression that has an alias is named by it (see
[Aliases](#aliases)).

```php
having (BackedEnum|Stringable $Column, null|Operators $Operator = null, mixed $value = null, Junctions $Junction = Junctions::And): static
```

Appends one `HAVING` predicate, with the values and checks of `filter()`. An aliased column or
expression is written as itself, except on MySQL, where a selected one is named by its alias (see
[Aliases](#aliases)).

```php
order (Orders $Order, BackedEnum|Stringable $Column, null|Nulls $Nulls = null): static
```

Appends one `ORDER BY` term; a selected column or expression that has an alias is named by it (see
[Aliases](#aliases)). `$Nulls` places the `NULL` values — natively on
PostgreSQL and SQLite, through an `IS NULL` sort on MySQL. A `Nulls` case given as the column
throws `SQL order requires a column identifier.`

```php
limit (int $count, null|int $offset = null): static
```

Sets the row count, and the bound offset when you give one; without it, the offset `skip()` set
stays. A negative value throws `SQL limit and offset must be non-negative integers.`

```php
skip (int $offset): static
```

Sets the bound offset only; `0` is written too. Without a `limit()`, PostgreSQL writes `OFFSET`
alone, and MySQL and SQLite add the row count they read as "no limit". A negative value throws
`SQL offset must be a non-negative integer.`

```php
lock (Locks $Lock, null|Waits $Wait = null, array $Tables = []): static
```

Appends the row lock of `$Lock` to a `SELECT` and keeps the statement on the primary. `$Wait` says
what to do with a row another transaction holds — wait for it when `null` — and `$Tables` limits the
lock to those tables. A second call replaces the first. Throws
`SQL dialect does not support row locks.` when the dialect lacks `Capabilities::Lock`, and
`SQL dialect does not support FOR NO KEY UPDATE.` or `… FOR KEY SHARE.` when it lacks
`Capabilities::KeyLock`.

### Enums on this page

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Every case of every builder enum, and
the SQL it compiles to, is in
**[Auxiliary enums](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#auxiliary-enums)**.

| Enum | Cases used here |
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
