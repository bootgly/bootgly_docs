# Query Builder

O Query Builder é como você lê e escreve linhas sem concatenar strings SQL. Ele monta
instruções DML — `SELECT`, `INSERT`, `UPDATE` e `DELETE` — a partir de nomes tipados e valores
vinculados, e as escreve no dialeto do seu banco: PostgreSQL, MySQL ou SQLite.

> Chegou agora? Siga primeiro o guia **[Consultas de banco](/guide/database-queries/overview/)**.
> Esta página explica o objeto builder: de onde ele vem, como compila e roda, seus modos e seus
> erros.

## O ciclo

Com uma tabela `users` em que Ada (id `1`) está ativa e Grace (id `2`) não — todo exemplo desta
página continua este script, com os imports, os enums e o `$Database` dele:

```php
use Bootgly\ADI\Databases\SQL;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\API\Environment\Configs\DatabaseConfig;

enum Tables: string { case Users = 'users'; }
enum Columns: string { case Id = 'id'; case Name = 'name'; case Active = 'active'; }

$Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());

$Builder = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Active, Operators::Equal, true);

$Query = $Builder->compile();
```

`$Query` é uma `Bootgly\ADI\Databases\SQL\Builder\Query`. No PostgreSQL — o engine de todo
comentário SQL desta página — ela guarda:

```php
$Query->SQL;        // SELECT "id", "name" FROM "users" WHERE "active" = $1
$Query->parameters; // [true]
$Query->reading;    // true
```

Para executar, passe o builder ou a query compilada para o banco e aguarde a operação:

```php
$Operation = $Database->query($Builder);
$Database->await($Operation);

$Operation->Result->rows; // [['id' => 1, 'name' => 'Ada']]
```

O `query()` e o `await()` pertencem à fachada SQL: o que aceitam, o que lançam e o que uma operação
terminada guarda estão em **[Execute uma query](/manual/ADI/Databases/SQL/overview/#execute-uma-query)**
e **[Leia o resultado](/manual/ADI/Databases/SQL/overview/#leia-o-resultado)**.

> **Abrindo o banco.** A linha do `DatabaseConfig` monta a fachada a partir do escopo de config
> `database` do projeto, então roda na função de boot de um projeto, em um comando ou em um script
> dentro do projeto. Em uma rota `HTTP_Server_CLI`, use no lugar o resource por worker
> **[`$Response->Database`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/)**, e fora
> de um projeto passe a conexão como array — veja
> **[Abra um banco](/manual/ADI/Databases/SQL/overview/#abra-um-banco)**.

## Pontos de entrada

Um builder compila com um dialeto, que decide as aspas, os placeholders e o SQL de alguns
recursos. Onde você inicia o builder decide qual dialeto ele recebe. `Tables` é o enum de
[O ciclo](#o-ciclo):

```php
use Bootgly\ADI\Databases\SQL\Builder;

$Database->table(Tables::Users)->Dialect === $Database->Dialect;   // true
(new Builder($Database->Dialect))->Dialect === $Database->Dialect; // true
(new Builder)->Dialect::class; // Bootgly\ADI\Databases\SQL\Builder\Dialects\PostgreSQL
```

- **`$Database->table()`** inicia um builder com o dialeto da fachada, `$Database->Dialect`, que a
  chave `driver` escolheu quando a fachada foi montada — veja
  **[Escolhendo o dialeto](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#escolhendo-o-dialeto)**.
  Este é o início comum.
- **`$Transaction->table()`** inicia um com o mesmo dialeto, para uma instrução que você roda com
  `$Transaction->query()` na conexão da transação — veja
  **[Executar instruções](/manual/ADI/Databases/SQL/Transaction/overview/#executar-instruções)**.
- **`$Response->Database->table()`** faz o mesmo em uma rota `HTTP_Server_CLI`, pelo resource por
  worker.
- **`new Builder($Dialect)`** inicia um builder sem fachada, para código que não tem uma à mão ou
  que compila para outro engine. Sem argumento ele compila PostgreSQL, qualquer que seja o seu
  banco, então passe `$Database->Dialect`.

O `table()` recebe um nome de tabela e um alias opcional. Um builder ou uma query compilada
passados no lugar do nome formam uma tabela derivada, que exige o alias — veja
**[Tabelas derivadas](/manual/ADI/Databases/SQL/Builder/Composing/overview/#tabelas-derivadas)**.

## Nomes são tipados

Identificadores do builder não são strings raw: a checagem de tipos do PHP recusa uma `string`
simples onde vai um nome. Use um enum backed por string para os nomes que sua aplicação conhece,
`Identifier` para um nome que só existe em runtime, e `Expression` para um fragmento SQL confiável
escrito como está:

```php
use Bootgly\ADI\Databases\SQL\Builder\Expression;
use Bootgly\ADI\Databases\SQL\Builder\Identifier;

$Query = $Database
   ->table(new Identifier('public.users'))
   ->select(Columns::Id, new Expression('NOW()'))
   ->compile();

$Query->SQL; // SELECT "id", NOW() FROM "public"."users"
```

O dialeto faz quote de um `Identifier`, segmento por segmento; ele nunca faz quote de uma
`Expression`, e vincula só os valores que você dá separados do texto dela. Valores são o contrário:
o que você passa como valor para `filter()`, `having()`, `match()` ou `set()`, e o offset de
`skip()` e `limit()`, são enviados como parâmetros. As regras de identificador, e onde uma
`Expression` é aceita, estão em
**[Compondo queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/)**.

## Compile e execute

Toda chamada fluente altera o builder e retorna o mesmo objeto, então um encadeamento e instruções
separadas sobre uma variável montam a mesma query. O `compile()` transforma o builder em uma
`Query`:

- `SQL` — a instrução, escrita no dialeto do builder;
- `parameters` — os valores vinculados, na ordem dos seus placeholders no texto, então os valores
  de uma subquery ficam onde a subquery fica;
- `reading` — `true` para um `SELECT` que só lê, as instruções que o `query()` pode enviar a uma
  réplica de leitura: não uma com `lock()`, com uma CTE que escreve, com uma subquery que trava ou
  com uma `Expression` que trava (veja
  **[Regras de roteamento](/guide/database-read-replicas/overview/#regras-de-roteamento)**).

O `compile()` é memorizado: ele retorna o mesmo objeto `Query` até a próxima chamada fluente — a
menos que outro builder esteja embutido neste, que é compilado de novo toda vez. O
`query()` e o `Transaction::query()` compilam o builder que você passa, por essa memória, e a
operação guarda a instrução compilada, então uma mudança posterior no builder não alcança uma
operação já criada. Cada `query()` de um mesmo builder cria uma nova operação que roda a mesma
instrução.

```php
use Bootgly\ADI\Databases\SQL\Builder\Dialects\MySQL;
use Bootgly\ADI\Databases\SQL\Builder\Dialects\SQLite;

$Builder = $Database
   ->table(Tables::Users)
   ->select(Columns::Id)
   ->filter(Columns::Name, Operators::Equal, 'Ada');

$Query = $Builder->compile();
$Query === $Builder->compile();     // true

$Builder->compile(new MySQL)->SQL;  // SELECT `id` FROM `users` WHERE `name` = ?
$Builder->compile(new SQLite)->SQL; // SELECT "id" FROM "users" WHERE "name" = ?1

$Builder->filter(Columns::Active, Operators::IsTrue);

$Builder->compile()->SQL; // SELECT "id" FROM "users" WHERE "name" = $1 AND "active" IS TRUE
$Query->SQL;              // SELECT "id" FROM "users" WHERE "name" = $1
```

O `compile($Dialect)` com um dialeto de outra classe reexecuta toda chamada que o builder gravou
em um novo builder desse dialeto, o compila e guarda o resultado por classe de dialeto até a
próxima chamada fluente; um dialeto da mesma classe do builder compila como o `compile()`. A
reexecução roda de novo cada closure de `nest()`, então mantenha essas closures sem efeitos
colaterais. Uma chamada que o outro dialeto recusa lança a partir do `compile()` — um `output()`
reexecutado no MySQL ou no SQLite, por exemplo (veja [Erros](#erros)).

Um builder embutido em outro — uma subquery, uma tabela derivada, uma CTE — continua vivo: refine-o
depois que o builder externo compilou, e o próximo `compile()` ou `query()` do externo escreve a
instrução refinada. Uma `Query` compilada no lugar dele nunca muda.

### Reaproveite um builder

Como um builder é mutável, duas instruções iniciadas a partir de uma variável compartilham toda
chamada feita nela. Para compartilhar uma forma, monte cada instrução a partir de uma função:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Orders;

$Active = fn (): Builder => $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->filter(Columns::Active, Operators::IsTrue);

$Ada = $Active()->filter(Columns::Name, Operators::Equal, 'Ada');
$Latest = $Active()->order(Orders::Desc, Columns::Id)->limit(10);

$Ada->compile()->SQL;    // SELECT "id", "name" FROM "users" WHERE "active" IS TRUE AND "name" = $1
$Latest->compile()->SQL; // SELECT "id", "name" FROM "users" WHERE "active" IS TRUE ORDER BY "id" DESC LIMIT 10
```

### Reaproveite uma query compilada :version="v1.6.0";

O offset é um parâmetro, então toda página de uma lista é um só texto SQL, que o driver prepara uma
vez. O `Query::slice()` retorna uma cópia de uma query compilada com outro offset, outra quantidade de
linhas ou os dois, e não compila nada:

```php
$Page = $Database
   ->table(Tables::Users)
   ->select(Columns::Id, Columns::Name)
   ->order(Orders::Asc, Columns::Id)
   ->limit(10, 0)
   ->compile();

$Page->SQL;        // SELECT "id", "name" FROM "users" ORDER BY "id" ASC LIMIT 10 OFFSET $1
$Page->parameters; // [0]

$Third = $Page->slice(offset: 20);

$Third->SQL === $Page->SQL; // true
$Third->parameters;         // [20]
```

Dê à primeira página o offset dela, inclusive `0`: uma query compilada sem offset não tem lugar para
ele, e o `slice(offset: 20)` sobre ela lança.

A quantidade de linhas também é um parâmetro no MySQL. O PostgreSQL e o SQLite a têm no texto: sem o
número, o plano que o PostgreSQL guarda para uma instrução que roda muito pode ler um índice inteiro
para retornar poucas linhas, e o SQLite compila a instrução de novo a cada execução. Ali,
`slice(count: 50)` escreve `LIMIT 50` na cópia, que é outro texto a preparar. Ele precisa de um
`limit()` em todo dialeto: uma query compilada só com `skip()` aceita apenas outro offset.

## Modos

Um builder está em um de quatro modos e compila a instrução do seu modo. O modo é
`$Builder->Mode`, um case de `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Modes`, e vale a
última chamada que define um:

| Modo | Definido por | Compila | Montado a partir de |
| --- | --- | --- | --- |
| `Modes::Select` (o padrão) | `select()`, `project()`, `distinct()`, `count()`, `aggregate()` | `SELECT` | colunas, projeções de subquery escalar, joins, filtros, `group()`, `having()`, `order()`, `limit()`, `skip()`, `lock()` |
| `Modes::Insert` | `insert()`, `upsert()`, `reconcile()` | `INSERT` | valores de `set()`, o tratamento de conflito de `upsert()` ou `reconcile()`, `output()` |
| `Modes::Update` | `update()` | `UPDATE` | valores de `set()`, filtros, `output()` |
| `Modes::Delete` | `delete()` | `DELETE` | filtros, `output()` |

O `set()` não define modo. Um builder que você esquece de trocar com `insert()` ou `update()`
continua um `SELECT` — marcado como `reading`, então com réplicas configuradas o `query()` pode
até enviá-lo a uma:

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Modes;

$Builder = $Database->table(Tables::Users)->set(Columns::Name, 'Ada');

$Builder->Mode === Modes::Select; // true
$Builder->compile()->SQL;         // SELECT * FROM "users"

$Builder->insert();

$Builder->Mode === Modes::Insert; // true
$Builder->compile()->SQL;         // INSERT INTO "users" ("name") VALUES ($1)
```

Uma chamada de outro modo mantém tudo o que foi gravado antes dela. `insert()->set(...)->count()`
compila `SELECT COUNT(*) FROM "users"`, e deixa os valores de fora. Um `UPDATE` ou um `DELETE` nunca
deixa uma cláusula de fora: `join()`, `group()`, `having()`, `order()`, `limit()`, `skip()` ou
`lock()` em um deles faz o `compile()` lançar, já que sem ela a instrução mudaria mais linhas do que
o encadeamento diz. Uma CTE de `define()` vai antes da instrução em todo modo.

## Erros

Todo erro que o builder levanta é uma `InvalidArgumentException`, levantada antes de qualquer
coisa ser enviada. Uma chamada lança para uma entrada que consegue checar sozinha; o `compile()`
lança para uma instrução incompleta como um todo. O `query()` e o `Transaction::query()` compilam o
builder que você passa, então os erros de compilação aparecem ali:

```php
use InvalidArgumentException;

try {
   $Database->query($Database->table(Tables::Users)->delete());
}
catch (InvalidArgumentException $Exception) {
   $Exception->getMessage(); // SQL update/delete requires at least one filter.
}
```

A guarda de filtro não tem chave, e um filtro escrito para casar com toda linha só esconderia a
intenção. Para mudar ou remover toda linha de propósito, envie a instrução como SQL raw, que o
builder nunca confere: `$Database->query('DELETE FROM users')`.

Lançados pelo `compile()`:

| Mensagem | Causa |
| --- | --- |
| `SQL builder requires a table.` | Nenhuma chamada a `table()` — só um builder criado com `new Builder` pode não ter uma |
| `SQL derived tables are only valid for SELECT.` | Uma tabela derivada com `insert()`, `update()`, `delete()` ou `upsert()` |
| `SQL insert/update requires at least one set value.` | `insert()`, `upsert()` ou `update()` sem `set()` |
| `SQL update/delete requires at least one filter.` | `update()` ou `delete()` sem `exist()`, `filter()`, `match()` ou `nest()` |
| `SQL insert set columns must have the same value count.` | Chamadas de `set()` com quantidades diferentes de valores, feitas antes de o `upsert()` trocar o builder para `INSERT`; depois de `insert()`, o `set()` a lança na hora |
| `SQL insert/update/delete table cannot be an expression with bound values.` | `table()` com uma `Expression` assim, em uma instrução que escreve |
| `SQL update/delete does not take limit().` | Uma cláusula de leitura em um `update()` ou um `delete()`; a mensagem a nomeia: `join()`, `group()`, `having()`, `order()`, `limit()`, `skip()` ou `lock()` |
| `SQL expression marks 1 value(s) with ?, 2 given.` | Uma `Expression` cujas marcas `?` e valores não batem em número |
| `SQL expression marks have no number: write ? instead of ?1.` | Uma marca numerada em uma `Expression` com valores |
| `SQL dialect reads every bare ? as a placeholder: ?? cannot write one.` | `??` em uma `Expression` com valores, no MySQL ou no SQLite |
| `SQL placeholders could not be rewritten.` | O motor de expressões regulares do PHP falhou ao numerar os placeholders de uma instrução embutida ou de uma `Expression` — não esperado na prática |
| `SQL subquery cannot carry follow-up statements.` | Uma `Query` embutida (em `table()`, `define()`, `project()`, `exist()` ou `filter()`) carrega `$Followers` não vazio |

O `compile($Dialect)` também reexecuta toda chamada por esse dialeto, então uma chamada que ele
recusa lança a partir do `compile()` com a mensagem da própria chamada.

Lançados pela chamada:

| Mensagem | Lançada por | Causa |
| --- | --- | --- |
| `SQL derived table requires an alias.` | `table()` | Um builder ou uma query compilada como fonte, sem `$Alias` |
| `SQL update set values must be singular.` | `set()`, `update()` | Vários valores para uma coluna no modo UPDATE — vários valores são para um `insert()` de várias linhas |
| `SQL insert set columns must have the same value count.` | `set()`, `insert()` | Colunas com quantidades diferentes de valores no modo INSERT |
| `SQL expression alias conflicts with an existing column alias.` | `alias()` | Uma `Expression` cujo texto já tem um alias de coluna |
| `SQL column alias conflicts with an existing expression alias.` | `alias()` | Uma coluna cujo nome com aspas já tem um alias de `Expression` |
| `SQL aggregate cannot take *: use count() for COUNT(*).` | `aggregate()` | `*` como coluna |
| `SQL filter requires an operator: only an Expression can be a whole condition.` | `filter()`, `having()` | Uma coluna sem operador |
| `SQL whole condition takes no value: bind it in the Expression.` | `filter()`, `having()` | Um valor com uma `Expression` e nenhum operador |
| `SQL ANY filter requires an array value.` | `filter()`, `having()` | `Operators::Any` ou `NotAny` com valor que não é array; a mensagem nomeia o operador |
| `SQL ANY filter accepts only scalar or null elements.` | `filter()`, `having()` | Um array aninhado, objeto ou resource dentro de uma lista `Operators::Any` ou `NotAny`; a mensagem nomeia o operador |
| `SQL NOT ANY filter cannot hold null: no row would ever match.` | `filter()`, `having()` | Um `null` dentro do array de `Operators::NotAny` |
| `SQL BETWEEN filter requires exactly two values.` | `filter()`, `having()` | `Operators::Between` ou `NotBetween` sem um array de dois valores; a mensagem nomeia o operador |
| `SQL IN filter requires a non-empty array value.` | `filter()`, `having()` | `Operators::In` ou `NotIn` sem um array não vazio nem um builder ou query compilada; a mensagem nomeia o operador |
| `SQL NOT IN filter cannot hold null: no row would ever match.` | `filter()`, `having()` | Um `null` no array de `Operators::NotIn` |
| `SQL subquery requires Operators::In, Operators::NotIn, Operators::Distinct or Operators::NotDistinct.` | `filter()`, `having()` | Um builder ou uma query compilada como valor de outro operador |
| `SQL IN filter cannot hold a subquery in its list.` | `filter()`, `having()` | Um builder ou uma query compilada dentro de um array; a mensagem nomeia o operador |
| `SQL set value cannot be a subquery.` | `set()` | Um builder ou uma query compilada como valor |
| `SQL literal filters do not accept values.` | `filter()`, `having()` | Um valor com `Operators::IsNull`, `IsNotNull`, `IsTrue` ou `IsFalse` |
| `SQL nested filter requires at least one filter.` | `nest()`, `join()` | A closure não adicionou `exist()`, `filter()`, `match()` nem `nest()` |
| `SQL group accepts only exist(), filter(), match() and nest(), not order().` | `nest()`, `join()` | A closure chamou outra coisa; a mensagem a nomeia |
| `SQL dialect does not support DISTINCT ON.` | `distinct()` | Passar colunas ou expressões ao `distinct()` em um builder MySQL ou SQLite |
| `SQL select already uses DISTINCT; cannot combine with DISTINCT ON.` | `distinct()` | Chamar `distinct($Coluna)` depois de `distinct()` sem argumentos (ou o inverso) |
| `SQL dialect does not support FULL JOIN.` | `join()` | `Joins::Full` em um builder MySQL |
| `SQL join cannot compare two columns with IN: use a closure.` | `join()` | Um operador que não compara duas colunas; a mensagem o nomeia |
| `SQL join requires an operator and a right side, or a closure.` | `join()` | Uma coluna sem o operador ou sem a outra coluna |
| `SQL join group takes no operator and no right side.` | `join()` | Uma closure com um operador ou uma coluna depois dela |
| `SQL text match value must be a string.` | `match()` | Um valor que não é `string` — uma `Expression` inclusive |
| `SQL order requires a column identifier.` | `order()` | Um case de `Nulls` como coluna: `order(Orders::Asc, Nulls::Last)` em vez de `order(Orders::Asc, $Column, Nulls::Last)` |
| `SQL limit and offset must be non-negative integers.` | `limit()`, `Query::slice()` | Uma quantidade ou um offset negativos |
| `SQL query was compiled with no bound offset: call skip() on the builder, zero included.` | `Query::slice()` | Um offset para uma query compilada sem um; `SQL query was compiled with no row count: call limit() on the builder.` é a de uma quantidade de linhas |
| `SQL offset must be a non-negative integer.` | `skip()` | Um offset negativo |
| `SQL dialect does not support RETURNING output.` | `output()` | Um builder MySQL ou SQLite |
| `SQL dialect does not support upsert handling.` | `upsert()` | Um dialeto cujo `check(Capabilities::Upsert)` é `false` — nenhum dos três que vêm com o framework |
| `SQL upsert requires at least one conflict column.` | `upsert()` | Nenhuma coluna |
| `SQL dialect has no conflict target: pass null to answer any unique key.` | `reconcile()` | `$Targets` em um builder MySQL |
| `SQL dialect requires a conflict target to update.` | `reconcile()` | Atualizações sem `$Targets` nem `$Constraint` em um builder PostgreSQL |
| `SQL conflict target cannot be empty: pass null to answer any unique key.` | `reconcile()` | `[]` como `$Targets` |
| `SQL conflict constraint cannot be combined with conflict targets or a target predicate.` | `reconcile()` | `$Constraint` combinado com `$Targets` ou `$Predicate` |
| `SQL dialect does not support ON CONFLICT ON CONSTRAINT.` | `reconcile()` | `$Constraint` em um builder MySQL ou SQLite |
| `SQL conflict predicate requires a conflict target.` | `reconcile()` | `$Predicate` sem `$Targets` |
| `SQL conflict predicate cannot have bound values: write them in its text.` | `reconcile()` | Um `$Predicate` com valores |
| `SQL dialect does not support DO UPDATE WHERE conditions.` | `reconcile()` | `$Condition` em um builder MySQL |
| `SQL conflict update condition requires at least one column update.` | `reconcile()` | `$Condition` com `$Updates` vazio (`DO NOTHING`) |
| `SQL insert already has upsert() handling.` | `reconcile()` | Os dois em um builder; `upsert()` depois de `reconcile()` lança o espelho dela |
| `SQL dialect does not support row locks.` | `lock()` | Um builder SQLite |
| `SQL dialect does not support FOR NO KEY UPDATE.` | `lock()` | `Locks::NoKeyUpdate` ou `Locks::KeyShare` em um builder MySQL; a mensagem o nomeia |
| `SQL identifier cannot be empty.` | `new Identifier()` | Um nome vazio |
| `SQL identifier segment cannot be empty.` | A chamada que recebe o nome | Um nome pontilhado com uma parte vazia, como `'public.'` ou `'a..b'` |
| `SQL enum identifiers must be non-empty strings.` | A chamada que recebe o case | Um case de enum backed por int, ou um case backed por string cujo valor é `''` |
| `SQL object identifiers must render to non-empty strings.` | A chamada que recebe o objeto | Um `Stringable` cuja string é `''` |
| `SQL identifier cannot be a compiled query.` | A chamada que recebe o nome | Uma `Query` onde vai uma coluna ou uma tabela |
| `SQL identifier cannot hold a NUL byte.` | A chamada que recebe o nome | Um nome ou uma `Expression` com um byte NUL |
| `SQL name cannot be an expression with bound values.` | `set()`, `alias()`, `project()`, `upsert()`, `reconcile()`, `define()`, `lock()` | Uma `Expression` com valores onde só cabe um nome |
| `SQL expression cannot be empty.` | `new Expression()` | Um fragmento vazio |
| `SQL expression values must be scalar, null or DateTimeInterface.` | `new Expression()` | Um valor que nenhum driver vincula |
| `SQL expression with bound values cannot be rendered as text.` | Um cast para `string` | Uma `Expression` com valores, fora do builder |
| `SQL builder dialect is not registered: mariadb` | `new SQL()`, `Dialects::fetch()` | Um `driver` sem dialeto |

Uma `string` simples, ou um case de enum sem valores, onde vai um nome falha na própria checagem de
tipos do PHP com um `TypeError`.

## Referência

Os métodos da fachada SQL que iniciam e executam um builder — `table()`, `query()`, `begin()` —
estão na Referência de **[Banco SQL](/manual/ADI/Databases/SQL/overview/#referência)**. Os verbos
fluentes do builder estão nas Referências de
**[Lendo linhas](/manual/ADI/Databases/SQL/Builder/Reading/overview/)**,
**[Escrevendo linhas](/manual/ADI/Databases/SQL/Builder/Writing/overview/)** e
**[Compondo queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/)**.

### Builder

```php
__construct (Dialect $Dialect = new PostgreSQL)
```

Cria um builder vazio que compila com `$Dialect` — PostgreSQL quando omitido. O `SQL::table()` e o
`Transaction::table()` o chamam com o dialeto da fachada, e depois chamam `table()`.

```php
compile (null|Dialect $Dialect = null): Query
```

Compila o builder em uma `Query`: a instrução no dialeto do builder, os parâmetros na ordem dos
placeholders e o flag `reading`. O resultado fica memorizado até a próxima chamada fluente. Um
`$Dialect` de outra classe reexecuta as chamadas gravadas por ele, memorizado por classe de
dialeto. Lança `InvalidArgumentException` para os erros de compilação de [Erros](#erros) e, ao
reexecutar, para uma chamada que o dialeto de destino recusa.

```php
public private(set) Dialect $Dialect
```

O dialeto com que o builder compila, definido pelo construtor. Leia-o para ramificar pelo que o
engine suporta: `$Builder->Dialect->check(Capabilities::Output)` diz se o `output()` é aceito
(veja **[Dialetos de query](/manual/ADI/Databases/SQL/Builder/Dialects/overview/)**).

```php
public private(set) Modes $Mode = Modes::Select
```

O modo para o qual o `compile()` monta a instrução — veja [Modos](#modos).

```php
public private(set) null|string $table = null
```

A tabela que o `table()` definiu, com as aspas do dialeto do builder — `"users"` no PostgreSQL —,
ou `null` para uma tabela derivada e antes do `table()`.

```php
public private(set) null|string $sourceAlias = null
```

O alias com aspas de uma tabela derivada — o `$Alias` que o `table()` recebeu junto com um builder
ou uma query compilada —, ou `null`.

```php
public private(set) bool $distinct = false
```

Se o `distinct()` foi chamado, de modo que a instrução começa com `SELECT DISTINCT` ou `SELECT DISTINCT ON (...)`.

```php
public private(set) array $columns = []
```

A lista do select na ordem das chamadas, como texto com aspas: as colunas do `select()`, os espaços de subquery escalar do `project()`, e as expressões que o `count()` e o `aggregate()` escreveram, com o alias passado a eles. O `alias()` e os aliases de tabela são aplicados quando o builder compila.

```php
public private(set) array $joins = []
```

Uma entrada por `join()`: os nomes `table`, `left` e `right` dele, com aspas, o `operator` dele (um
case de `Operators`), o `join` dele (um case de `Joins`) e os `filters` dele. Um join com closure tem
os predicados em `filters`, o operador `null` e os nomes vazios.

```php
public private(set) array $groups = []
```

As colunas do `GROUP BY`, com aspas, na ordem das chamadas.

```php
public private(set) array $orders = []
```

Uma entrada por `order()`: a `column` dele, com aspas, o `order` dele (um case de `Orders`) e o
`nulls` dele (um case de `Nulls` ou `null`).

```php
public private(set) null|int $limited = null
```

A quantidade de linhas que o `limit()` definiu, ou `null` sem um.

```php
public private(set) int $offset = 0
```

O offset que a última chamada a `limit($count, $offset)` ou `skip()` definiu; `0` quando nenhuma
definiu.

```php
public private(set) null|Locks $Lock = null
```

O case de `Locks` que o `lock()` definiu, ou `null`. Um builder com um compila uma `Query` cujo
`reading` é `false`.

```php
public private(set) null|Waits $Wait = null
```

O case de `Waits` que o último `lock()` recebeu, ou `null`.

```php
public private(set) array $assignments = []
```

Os valores que cada `set()` atribuiu, indexados pela coluna compilada — o identificador entre
aspas do dialeto, ou o SQL raw de uma `Expression` — com um valor por linha. Somente leitura fora
do builder; o Runner de seeders o lê para mover sequências de identidade no PostgreSQL.

```php
public Conjunction $and
```

Retorna uma nova `Bootgly\ADI\Databases\SQL\Builder\Conjunction` cujos `exist()`, `filter()`, `nest()`,
`match()` e `having()` adicionam o próximo predicado unido com `AND`, e retornam o builder. Ler a
propriedade não altera nada.

```php
public Conjunction $or
```

O mesmo com `OR`: `->filter($A)->or->filter($B)` compila `A OR B`. A junção vale só para o
predicado adicionado por ela. No primeiro predicado do `WHERE` ou do `HAVING` não há o que unir, e
ela é descartada.

### Query

```php
__construct (
   string $sql,
   array $parameters = [],
   bool $reading = false,
   null|int $limit = null,
   null|int $offset = null,
   null|int $place = null,
   array $raws = [],
   array $Followers = []
)
```

Uma instrução compilada: o `compile()` monta uma, e você pode montar uma em volta de SQL raw para o
`query()`. `$parameters` são os valores vinculados, na ordem dos placeholders. `$reading` decide o
roteamento para **[réplicas de leitura](/guide/database-read-replicas/overview/)** e só importa
quando há réplicas configuradas: `true` deixa o `query()` enviar a instrução para uma réplica,
enquanto o padrão `false` a mantém no primário e a conta como escrita para o read-after-write.
`$limit` e `$offset` são as posições em `$parameters`, a partir de `0`, da quantidade de linhas e do
offset que o `slice()` pode trocar; `$place` é a posição em `$sql` de uma quantidade de linhas escrita
no texto, e `$raws` os textos dentro de `$sql` que ainda podem tornar falso um `true`: os raw que um
builder embute. Passe `Followers:` por nome para carregar instruções de continuação que devem rodar
depois desta em ordem (por exemplo, instruções `CREATE INDEX` emitidas junto de `CREATE TABLE` pelo
`Schema::create()` no PostgreSQL e no SQLite); followers aninhados são achatados, e qualquer follower
de escrita fixa `$reading` em `false`.

```php
slice (null|int $count = null, null|int $offset = null): static
```

Retorna uma cópia com outra quantidade de linhas, outro offset ou os dois. O texto SQL é o mesmo, a não
ser com outra quantidade de linhas no PostgreSQL e no SQLite. O que você omite fica. Lança `InvalidArgumentException` para um número negativo, e para um número com que a
instrução não foi compilada — veja
[Reaproveite uma query compilada](#reaproveite-uma-query-compilada).

```php
public private(set) string $SQL
```

O texto da instrução. O `__toString()` o retorna para uma instrução única, e lança
`InvalidArgumentException` quando `$Followers` não está vazio (percorra `$Query->split()` para que
instruções de continuação nunca sejam perdidas em silêncio).

```php
public private(set) array $parameters
```

Os valores vinculados, na ordem dos seus placeholders.

```php
public bool $reading
```

Se a instrução só lê: um `SELECT` que não trava nem escreve. As expressões e as queries que um builder
embute são classificadas na primeira vez em que você o lê, e não ao compilar; o `query()` o lê para
rotear a instrução, e só com réplicas configuradas.

```php
public private(set) array $Followers = []
```

Instruções `Query` de continuação para rodar em ordem depois desta. Os runners de migrations e
seeders as expandem e executam automaticamente; `$Database->query()`, `$Transaction->query()` e
subqueries embutidas recusam uma `Query` com followers (`InvalidArgumentException`) para que
instruções de continuação nunca sejam descartadas em silêncio.

```php
split (): array
```

Retorna cada instrução carregada por esta `Query` como uma lista plana de objetos `Query` de
instrução única, na ordem de execução, cada um com `$Followers` vazio. Fora de uma migration ou
seeder, percorra `$Query->split()` e passe cada instrução ao `$Database->query()` — envolva o
laço em `$Database->transact()` no PostgreSQL ou no SQLite para que uma instrução de continuação
que falhe desfaça a instrução principal.

### Enums desta página

Namespace `Bootgly\ADI\Databases\SQL\Builder\Auxiliaries`. Todo case de todo enum do builder, e o
SQL para o qual ele compila, está em
**[Enums auxiliares](/manual/ADI/Databases/SQL/Builder/Dialects/overview/#enums-auxiliares)**.

| Enum | Cases usados aqui |
| --- | --- |
| `Capabilities` | `ConflictCondition`, `ConflictConstraint`, `DistinctOn`, `Output`, `Upsert` |
| `Joins` | `Full` |
| `Locks` | `KeyShare`, `NoKeyUpdate` |
| `Modes` | `Delete`, `Insert`, `Select`, `Update` |
| `Nulls` | `Last` |
| `Operators` | `Any`, `Between`, `Distinct`, `Equal`, `In`, `IsFalse`, `IsNotNull`, `IsNull`, `IsTrue`, `NotAny`, `NotBetween`, `NotDistinct`, `NotIn` |
| `Orders` | `Asc`, `Desc` |

Próximo: **[Lendo linhas](/manual/ADI/Databases/SQL/Builder/Reading/overview/)**,
**[Escrevendo linhas](/manual/ADI/Databases/SQL/Builder/Writing/overview/)**,
**[Compondo queries](/manual/ADI/Databases/SQL/Builder/Composing/overview/)** e
**[Dialetos de query](/manual/ADI/Databases/SQL/Builder/Dialects/overview/)**.
