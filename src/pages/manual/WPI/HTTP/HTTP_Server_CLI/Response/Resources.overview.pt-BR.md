# Response Resources

`Response Resources` são o ponto canônico de extensão para helpers de resposta no
`HTTP_Server_CLI`. Eles mantêm o fluxo da rota no objeto `Response` enquanto movem
formatação de body, renderização de views ou pontes async para resources nomeados.

Resources built-in ficam disponíveis de forma lazy em toda resposta:

- `$Response->JSON` - envia JSON pelo sender normal da resposta.
- `$Response->JSONP` - envia JSONP pelo sender normal da resposta.
- `$Response->Plaintext` - envia texto puro e define o media type `text/plain`.
- `$Response->Pre` - formata saída de debug em HTML preformatado.
- `$Response->SSE` - abre um `text/event-stream` e envia eventos; suporta tanto `open()`
  guiado por timer quanto `stream()` dentro de Fiber deferida. Veja o [guia de SSE](/guide/sse/overview/).
- `$Response->Stream` - transmite payloads chunked ou JSON delimitado por nova linha
  (`application/x-ndjson`) dentro de `Response::defer()` com backpressure e trailers opcionais.
- `$Response->View` - renderiza views do projeto; `$layout` e `$shared` (`share()`) persistem no worker entre requisições e são propagados de forma lazy para forks de `Response::defer()` (tanto para `'View'` quanto para qualquer resource `View` com nome customizado).

Resources de projeto são registrados uma vez — por um `Response\Configs` entregue ao
`HTTP_Server_CLI->configure()` — e depois acessados pelo nome dentro da rota, por exemplo `$Response->Database` (SQL async),
`$Response->KV` (key-value Redis async), `$Response->Upstream` (uma chamada HTTP de saída
pelo client nativo embarcado no reactor do worker) ou `$Response->S3` (objetos no bucket de um
disco S3 do storage, por esse mesmo client).

## Usar resources built-in :updated="v1.7.0";

```php
return $Response->JSON->send([
   'status' => 'ok',
]);
```

```php
return $Response->Plaintext->send('Hello, World!');
```

```php
return $Response->View->render('welcome', [
   'title' => 'Welcome Page',
]);
```

> **Plaintext** define o media type da resposta através de `Response->Header->type` (o
> Content-Type padrão) em vez de escrever um campo de header `Content-Type`. A resposta mantém
> o fast path de fields vazios do `build()` e o cache do raw da wire, então uma rota de texto
> puro constante serializa seus headers uma vez e os reutiliza — sem array de header por
> requisição, sem regex de validação. Um `Content-Type` explícito definido via `Header->set()`
> ainda prevalece quando presente.

> **Nomes de view** são restritos a `[A-Za-z0-9_/-]` — um segmento `..` ou `.`, uma `/` inicial ou um byte nulo são rejeitados com `403`. Use um nome simples (opcionalmente com `/` para subdiretórios), sem o sufixo `.template.php`.

## Respostas em stream (`$Response->Stream`) :version="v1.6.0";

Use `$Response->Stream` dentro de `$Response->defer()` para enviar corpos chunked ou feeds
NDJSON de forma incremental sobre HTTP/1.1 (`Transfer-Encoding: chunked`) e HTTP/2 (frames
`DATA` + `HEADERS` finais opcionais) enquanto aguarda I/O upstream na mesma Fiber.

### Transmita chunks brutos com trailers

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

$Router->route('/export', function (Request $Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Stream = $Response->Stream->open(
         type: 'text/plain; charset=utf-8',
         headers: ['Trailer' => 'X-Row-Count'],
         idleTimeout: 30,
      );

      // Respostas HEAD comitam os headers e fecham imediatamente
      if ($Stream->closed) {
         return;
      }

      $rows = 0;
      foreach (['alpha', 'beta', 'gamma'] as $row) {
         if ($Stream->write("{$row}\n") === false) {
            return;
         }
         $rows++;
         $Response->sleep(0.05);
      }

      $Stream->close(['x-row-count' => (string) $rows]);
   });
}, [GET, HEAD]);
```

### Transmita NDJSON (`emit()`)

`emit()` codifica cada registro em JSON de uma única linha terminada em `\n` (removendo
`JSON_PRETTY_PRINT` e `JSON_PARTIAL_OUTPUT_ON_ERROR`) e abre automaticamente o stream como
`application/x-ndjson` (`Stream::NDJSON`) no primeiro registro — codificando *antes* de
abrir para que uma `JsonException` no registro 1 ainda falhe antes de comitar `200 OK`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Stream;

$Router->route('/feed', function ($Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Stream = $Response->Stream->open(Stream::NDJSON);
      if ($Stream->closed) {
         return;
      }

      $Stream->emit(['id' => 1, 'status' => 'started']);
      $Response->sleep(0.1);
      $Stream->emit(['id' => 2, 'status' => 'done']);
      // Retornar sem chamar close() fecha o stream automaticamente uma vez
   });
}, GET);
```

- **Garantia de cabeçalho único.** Depois que `open()` (ou o primeiro `emit()`) comita o
  head, chamar `$Response->send()`, `$Response->code()`, `$Response->defer()`,
  `$Response->View->render()`, `$Response->Stream->open()` ou `$Response->SSE->stream()`
  lança `LogicException`. Se uma exceção escapar no meio do stream, o servidor aborta de
  forma limpa (`RST_STREAM` em HTTP/2, fechamento sem `0\r\n\r\n` em HTTP/1.1) e nunca
  anexa uma resposta `500` dentro do corpo.
- **Backpressure e fechamento sob pressão.** `write()` e `emit()` estacionam a Fiber em
  `$watermark` bytes até o peer drenar. Sob alta utilização de conexões do worker com
  `SO_MEMINFO` ativo no kernel, streams chunked HTTP/1.1 anunciam `Connection: close` no
  head e encerram após o chunk final sem despachar requisições pipelined atrás deles.

### Referência de `Stream`

```php
public const string NDJSON = 'application/x-ndjson';
```

Media type canônico usado por `emit()` ao abrir automaticamente uma resposta sem `Content-Type`.

```php
public function open (
   null|string $type = null,
   null|int $code = null,
   array $headers = [],
   null|int|float $idleTimeout = null,
   int $watermark = 65_536
): static
```

Comita o head de resposta em stream dentro de uma Fiber `Response::defer()` viva sem
encerrar a geração. `$type` `null` preserva um `Content-Type` já definido ou adota
`application/octet-stream`; valores vazios, só com espaços ou com caracteres de controle
lançam `InvalidArgumentException`. `$code` `null` preserva `$Response->code` (o status deve
ser `>= 200`, excluindo `204` e `304`). Lança `LogicException` fora de um deferral vivo ou
após o head comitado, e `Decoders\Bodies\Refusal` (`503`) antes de alterar headers quando o
teto de streams do worker (`Response\Configs(maxStreams:)`) ou a margem de `memory_limit` é
atingida.

```php
public function write (string $chunk): bool
```

Escreve um chunk bruto, estacionando a Fiber deferida quando a saída pendente alcança
`$watermark`. Retorna `false` após fechamento, abort ou stall; lança `LogicException` antes
de `open()` ou fora da Fiber dona do stream.

```php
public function emit (mixed $record, int $flags = 0): bool
```

Codifica `$record` em JSON como uma linha NDJSON (`JSON_THROW_ON_ERROR` sempre aplicado;
`JSON_PRETTY_PRINT` e `JSON_PARTIAL_OUTPUT_ON_ERROR` limpos), abrindo automaticamente com
`Stream::NDJSON` quando necessário, e escreve com backpressure.

```php
public function close (array $trailers = []): void
```

Fecha o stream graciosamente, emitindo trailers opcionais validados pela RFC (`END_STREAM`
em HTTP/2 ou bloco de trailers chunked em HTTP/1.1). Idempotente após o fechamento.

```php
public function abort (Errors $Error = Errors::Cancel): void
```

Aborta um stream aberto sem enviar terminador limpo (`RST_STREAM($Error)` em HTTP/2, onde
`$Error` é `Bootgly\WPI\Modules\HTTP2\Errors`; fechamento TCP sem `0\r\n\r\n` em HTTP/1.1).

```php
public private(set) bool $opened;
public private(set) bool $closed;
public private(set) int $written;
```

Estado ao vivo do stream (`$closed` reflete desconexões de transporte e idle timeouts
imediatamente) e total acumulado de bytes de payload escritos.

## Registrar resources de projeto

Registre resources customizados pelo campo `Resources` do `Response\Configs`. Cada factory é um
`Closure(object): Response\Resource` que recebe o contexto da resposta atual e retorna uma
instância de `Response\Resource` — criada de forma lazy na primeira leitura do resource pelo nome.

O nome de um resource não pode colidir com uma propriedade publicamente legível do response (`Request`, `Header`, `Body`, `Resources`, `code`, …): a propriedade venceria toda leitura, então `define()`, `load()` e `mount()` recusam esse nome com uma `InvalidArgumentException` no momento do registro. Nomes de propriedades privadas ou protegidas, e das configurações estáticas do response, continuam livres.

`Database` e `KV` trazem uma factory estática `provide()` que encapsula esse setup: ela lê um
escopo de config do diretório `configs/` do projeto, constrói um banco por worker — com o pool de
conexões que esse escopo dimensiona — e o encapsula. Passe o caminho do diretório `configs/` do
projeto, com a `/` final, e registre cada resource em uma única linha:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database as DatabaseResource;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\KV as KVResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Database' => DatabaseResource::provide(__DIR__ . '/configs/'),
         'KV' => KVResource::provide(__DIR__ . '/configs/'),
      ]
   )
);
```

`Database::provide()` lê o escopo `database` (`configs/database/database.Config.php` e os arquivos
`.env` locais), constrói um banco `SQL` por worker — o pool dele guarda até `DB_POOL_MAX` conexões,
`8` quando o escopo não faz bind de `Pool->Max` — e o encapsula. O resource é criado de
forma lazy na primeira leitura de `$Response->Database` pela rota, então é nessa leitura que a
factory lança. Um contexto que não é um `Response` lança
`Database response resource expects a Response context.` Toda outra recusa é uma única
`RuntimeException`,
`Enable DB_ENABLED=true in the database config scope and set DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASS as needed.`,
seja qual for a causa: um nó `Enabled` que não contém o booleano `true` (`DB_ENABLED=false`, nenhum
nó `Enabled` ou um vinculado sem `cast: Types::Boolean`, que deixa um `true` do ambiente como
string) ou um escopo que não carregou (por exemplo, sem `database.Config.php`, com um arquivo que
declara outro escopo, com uma chave de `.env` fora da lista que `provide()` aceita ou com um caminho
`configs` sem a `/` final). Erros
lançados enquanto o escopo carrega mantêm a própria exceção: um valor que um `cast:` não consegue
interpretar (um `DB_ENABLED=` vazio lança `Invalid boolean config value.`) ou uma chave
`required: true` ausente. A lista de chaves aceitas, e de onde `DB_SERVER_PUBLIC_KEY` pode vir em
vez de um arquivo `.env`, estão em
**[Chaves que um `.env` pode definir](/guide/database-dbal/overview/#chaves-que-um-env-pode-definir)**.

A factory propaga a validação de `DatabaseConfig`. O driver selecionado por `DB_CONNECTION` precisa
ter seu bloco canônico (`Connections->PostgreSQL`, `Connections->MySQL` ou
`Connections->SQLite`) no escopo. Se ele estiver ausente, o primeiro acesso lança uma
`InvalidArgumentException`, como
`Database config is missing the selected connection scope: Connections->SQLite.` Nenhum endpoint
com defaults da ADI ou instância `SQL` pooled é criado.

Uma factory é só um closure, então quando você precisa de controle total sobre a construção pode
montar e encapsular o resource você mesmo em vez de chamar `provide()`:

```php
use Bootgly\ADI\Databases\SQL;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\Database as DatabaseResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Database' => static function (object $Context): DatabaseResource {
            if ($Context instanceof Response === false) {
               throw new RuntimeException('Database response resource expects a Response context.');
            }

            static $Database = null;

            if ($Database instanceof SQL === false) {
               $Database = new SQL(['driver' => 'pgsql', 'host' => '127.0.0.1']);
            }

            return new DatabaseResource($Database);
         },
      ]
   )
);
```

## Aguardar trabalho de banco

`Database` é um response resource async. Ele adapta `Readiness` do DBAL para
`$Response->wait()` para que rotas aguardem SQL dentro de `defer()`. Prefira Query Builder
para queries da aplicação; use SQL raw só quando o builder não for o encaixe certo.

```php
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

enum Tables: string { case Users = 'users'; }
enum Columns: string { case Id = 'id'; case Name = 'name'; case Active = 'active'; }

return $Response->defer(function (Response $Response): void {
   $Database = $Response->Database;
   $Query = $Database
      ->table(Tables::Users)
      ->select(Columns::Id, Columns::Name)
      ->filter(Columns::Active, Operators::Equal, true);

   $Result = $Database->fetch($Query);

   $Response->JSON->send([
      'status' => 'ok',
      'rows' => $Result->rows,
   ]);
});
```

Uma espera que não volta não deixa a conexão presa. Quando o selector a recusa
(`Fiber I/O resource failed selector admission.` — veja `headroom` em
[Limites de conexão](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#limites-de-conexão)), um timeout do
`defer()` a interrompe, ou o cliente desconecta e o Fiber da requisição é destruído, as operações
que ela aguardava são retiradas localmente — veja `withdraw()` em
[Operações retiradas](/manual/ADI/Database/Pool/overview/#operações-retiradas) — e o pool retoma a vaga delas em vez de deixar a
conexão ocupada para sempre. Um statement que o servidor já recebeu mantém a sessão: a conexão
volta para o pool e a próxima operação nela drena o resto dessa resposta, então uma rajada de
desconexões de clientes não trava o pool pelo timeout dos statements. Só quando uma sessão com
trabalho no servidor precisa ser derrubada — um batch escrito pela metade, ou um statement retirado
na conexão reservada de uma transação — a vaga dele continua contada até o deadline do próprio
statement. A recusa ou o `Timeout` continua chegando ao seu handler — a menos que a própria
retirada falhe: a exceção dela propaga no lugar, com a original encadeada no fim da cadeia de
`getPrevious()` dela.

Como essa sessão é mantida, ela é **resetada** antes de ser entregue de novo. A retirada a marca
(`taint`), e a liberação que a devolve ao pool — quando nenhuma outra requisição ainda lê nela —
escreve `SELECT pg_advisory_unlock_all(); UNLISTEN *` (PostgreSQL) ou `DO RELEASE_ALL_LOCKS()`
(MySQL) atrás do que a sessão ainda deve, então advisory locks de sessão, locks `GET_LOCK` e
registros `LISTEN` que um statement retirado pegou não sobrevivem ao cliente que desconectou. Se o
reset não consegue ser escrito, a sessão é derrubada. O reset também encerra o que uma requisição
que ainda compartilhava a sessão pegou no escopo de sessão fora de uma transação, então pegue esses
locks dentro de `transact()`, cuja conexão é reservada. Variáveis de sessão **não** são resetadas:
`SET` / `SET SESSION` continua na sessão do pool entregue às requisições seguintes, então prefira
`SET LOCAL` ou restaure o valor explicitamente. Uma operação enfileirada atrás de um statement
retirado espera por ele; se expirar, o que ela já enviou ainda pode rodar no servidor, então o
resultado dela é desconhecido.

## Aguardar fora do defer() :version="v1.6.0";

`Database` e `KV` aguardam em dois modos, e o lugar onde o código roda escolhe um deles.

**Assíncrono** — dentro do trabalho que o `defer()` iniciou, na `Response` que esse trabalho recebe. O
Fiber fica estacionado no socket e o worker atende outras requisições até a resposta chegar:

```php
return $Response->defer(function (Response $Response): void {
   $users = $Response->Database->fetch('SELECT name FROM users')->rows;

   $Response->JSON->send($users);
});
```

**Síncrono** — em qualquer outro lugar: uma rota que aguarda sem `defer()`, uma `Response` capturada de
fora do trabalho, um trabalho que já passou a conexão para o SSE ou para um `defer()` aninhado. As
mesmas chamadas retornam os mesmos resultados. O worker dorme no socket até a resposta chegar, e não
atende nenhuma outra requisição enquanto isso:

```php
$users = $Response->Database->fetch('SELECT name FROM users')->rows;

return $Response->JSON->send($users);
```

No modo síncrono uma operação falha na hora com
`Database pool has no capacity for the operation.` quando todas as conexões do pool estão reservadas
por outras requisições, pelas transações delas por exemplo: elas só continuam depois que esta rota
retorna, então nenhuma seria liberada durante a espera. Um `transact()` precisa de uma conexão só dele,
então ali ele também falha quando todas as conexões estão apenas em uso, por um statement comum de outra
requisição. Uma vaga que o pool segura por um statement retirado volta no prazo desse statement, e é
aguardada.

### Depois que o cliente saiu

O que acontece quando um cliente desconecta enquanto `Database` ou `KV` aguarda depende de o despejo
(`Eviction`) estar habilitado (`Response\Configs(deferredEviction: true)` ou `defer(..., evict: true)`):

**Padrão na 1.x (`deferredEviction: false`).** A Fiber do trabalho é destruída: nenhum `catch` roda,
só os blocos `finally` pendentes (veja
[Quando o cliente vai embora](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#quando-o-cliente-vai-embora)).
O que um bloco desses aguarda por `Database` ou `KV` roda no modo síncrono — uma linha de auditoria,
por exemplo:

```php
return $Response->defer(function (Response $Response): void {
   $done = false;

   try {
      $report = $Response->Database->fetch('SELECT build_report() AS report')->rows;
      $done = true;
      $Response->JSON->send($report);
   }
   finally {
      if ($done === false) {
         $Response->Database->fetch('INSERT INTO audits (event) VALUES ($1)', ['not delivered']);
      }
   }
});
```

- A operação que o trabalho aguardava é retirada. Um statement já enviado ainda pode rodar no servidor,
  então o resultado dele é desconhecido.
- O worker não atende nenhuma outra requisição durante essa espera síncrona, então mantenha-a curta. O pool
  pode emprestar ao bloco a própria sessão que ainda responde o statement retirado: a espera então inclui
  o resto dele.
- Quando o cliente saiu durante um statement do `transact()` (ou durante uma pausa dentro dele), essa
  transação só pode ser desfeita: o `commit()` é recusado mesmo que o trabalho capture um erro da própria
  limpeza. Um statement pedido a ela enquanto o que ficou em voo ainda está ativo falha na hora com
  `SQL transaction operation is still active.`; grave a linha de auditoria fora do `transact()`. Um laço
  que tenta de novo termina: depois de 1.000 dessas recusas, cada nova espera um milissegundo pelo
  statement em voo, e o laço segue quando esse statement acaba.

**Eviction opt-in (`deferredEviction: true` / `evict: true`).** A espera estacionada de `Database`,
`KV`, `HTTP` ou `S3` lança uma única `Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction`
(`extends Error`) em vez de destruir a Fiber na hora, e dá aos blocos `finally` `Evictions::$grace`
(10 segundos por padrão) para concluir as esperas de forma **assíncrona** enquanto o worker continua
atendendo outras requisições:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Eviction;

return $Response->defer(function (Response $Response): void {
   $done = false;

   try {
      $report = $Response->Database->fetch('SELECT build_report() AS report')->rows;
      $done = true;
      $Response->JSON->send($report);
   }
   catch (Eviction $Eviction) {
      // Sempre relance Eviction antes de qualquer catch (Throwable) amplo
      throw $Eviction;
   }
   finally {
      if ($done === false) {
         // Aguarda assincronamente na janela de graça — outros clientes seguem atendidos
         $Response->Database->fetch('INSERT INTO audits (event) VALUES ($1)', ['not delivered']);
      }
   }
}, evict: true);
```

- **Laços de retry param na hora.** Como `Eviction` estende `Error`, um laço de retry com
  `catch (RuntimeException)` em volta de `transact()` encerra imediatamente — inclusive quando o
  cliente sai enquanto o `ROLLBACK` de uma tentativa falha está em voo (`Eviction::getPrevious()`
  preserva a falha original, e o adotante conclui o rollback).
- **Listeners que aguardam.** Se um listener de `Executed`, `Failed` ou `Connected` está aguardando
  na Fiber do trabalho quando o cliente sai, o listener termina primeiro e a `Eviction` adiada é
  entregue antes que a próxima operação de resource comece (na entrada de `transact()` antes do
  `BEGIN`, em `query()`, `await()`, `drain()`, ou antes que `HTTP` / `S3` despache I/O de saída),
  além do próximo `Response::wait()` ou `Response::sleep()`.
- **HTTP e S3 em `finally`.** Diferente do modo padrão, `HTTP` e `S3` continuam utilizáveis de forma
  assíncrona dentro do `finally` durante a janela de graça.

## Métodos do Database

```php
provide (string $configs): Closure
```

Factory estática. Lê o escopo `database` do diretório `configs/` do projeto informado e retorna um
`Closure(object): Database` lazy para `Response\Configs(Resources:)`. Constrói um banco `SQL` por worker,
cujo pool guarda até `DB_POOL_MAX` conexões, `8` quando o escopo não define nenhum. O
closure lança `RuntimeException` quando o contexto não é um `Response`, e a `RuntimeException`
`Enable DB_ENABLED=true…` quando o escopo não carrega ou o `Enabled` dele não é o booleano `true`
(veja [Registrar resources de projeto](#registrar-resources-de-projeto)); erros de configuração
(`DatabaseConfig`, um `cast:` que falhou, uma chave `required: true` ausente) se propagam
inalterados.

```php
table (BackedEnum|Stringable|Builder|Query $Table, null|BackedEnum|Stringable $Alias = null): Builder
```

Inicia um SQL query builder para uma tabela pelo banco encapsulado.

```php
query (string|Builder|Query $query, array $parameters = [], null|object $Scope = null): Operation
```

Cria uma operação SQL, aguarda até finalizar e retorna a `Operation`. Use quando você quer
inspecionar `error`, `Result`, estado do pool ou detalhes de protocolo.

```php
fetch (string|Builder|Query $query, array $parameters = [], null|object $Scope = null): Result
```

Cria uma operação SQL, aguarda até finalizar e retorna `Result`. Se a operação falhar, lança
`RuntimeException`.

```php
await (Operation $Operation): Operation
drain (array $Operations): array
```

Aguarda uma operação ou um grupo de operações criadas em outro lugar, por exemplo pela
instância `SQL` encapsulada. Fora do `defer()` a espera é síncrona (veja
[Aguardar fora do `defer()`](#aguardar-fora-do-defer)).

```php
transact (callable $work): mixed
```

Inicia uma transação SQL, aguarda `BEGIN`, executa o callback, faz commit no sucesso e
rollback quando o callback lança exceção.

Ele encerra a transação, não um nível dela. O callback pode aninhar com
`$Transaction->begin()` e deixar o nível aninhado aberto; o `transact()` então segue fazendo
commit — ou rollback — até não sobrar nada aberto, de modo que a transação externa sempre é
finalizada e a conexão fixada sempre volta para o pool. Um único teardown teria liberado só o
savepoint mais interno, deixando a transação aberta numa conexão que ninguém devolve.

O callback recebe `($Transaction, $Database)`, e **esse segundo argumento é este resource
falando pela transação**: enquanto o callback executa, `query()`, `fetch()`, `map()` e
`paginate()` rodam todos dentro da transação, na conexão que ela fixou.

```php
$Response->Database->transact(function ($Transaction, $Database) {
   $Database->query('INSERT INTO orders (total) VALUES ($1)', [99]);

   // Reads the row above: same transaction, same connection.
   return $Database->fetch('SELECT sum(total) AS due FROM orders')->rows;
});
```

Esse roteamento é o que mantém a unidade de trabalho inteira. Despachar para o pool pediria uma
conexão *diferente*: com capacidade sobrando a query rodaria fora da transação — sem enxergar
nenhuma escrita dela e sem ser coberta pelo rollback dela — e com um pool de uma conexão só ela
ficaria esperando pela conexão que o próprio chamador está segurando.

Um `transact()` dentro de outro `transact()` é um nível aninhado da mesma transação, aberto como
savepoint. Ele é liberado quando o callback interno retorna, então as escritas dele continuam
sendo da transação externa para commitar ou reverter — uma unidade interna que retornou com
sucesso ainda é descartada se a externa falhar.

Uma transação é uma superfície **serial**: ela carrega uma operação por vez. Emita a próxima
query depois de aguardar a anterior, e reserve o `drain()` para grupos criados no pool.

Se a Fiber da requisição é destruída ou recebe uma `Response\Eviction` no meio da transação — o
cliente foi embora, ou a requisição foi despejada — o `transact()` mais externo nunca commita uma
unidade de trabalho pela metade (mesmo que o callback tenha capturado um erro da própria limpeza) e
entrega a transação a um adotante, um Fiber destacado agendado no reactor do worker
do mesmo jeito que as respostas deferred. O adotante conduz até o fim o que a requisição deixou em
voo na conexão fixada — o `BEGIN`, um statement, um savepoint ou o `COMMIT` final, com os
resultados descartados — e então, se a transação ainda estiver aberta, executa o `ROLLBACK` de nível
superior do `Transaction::abort()` na mesma sessão. A sessão sobrevive e mantém a vaga, e a reserva
da conexão só é liberada quando esse teardown responde, então a conexão nunca é emprestada com a
transação aberta — e a liberação que encerra a reserva é a que escreve o reset de sessão descrito
acima, já que a adoção marca a sessão para ele. O mesmo vale quando a Fiber é destruída ou despejada
durante o `COMMIT` final ou durante o rollback de um trabalho que falhou (no modo opt-in o rollback
lança `Eviction` com a falha original em `getPrevious()` para que laços de retry parem na hora), e
quando o próprio unwinding do trabalho lança enquanto ela é destruída. A adoção é limitada pelo
deadline de cada operação: uma expirada falha, o que a encerra — o pool derruba essa sessão e o
servidor desfaz o que ela ainda segurava.

Quando nada pode adotar a transação — sem reactor de worker (uso síncrono), um `BEGIN` que nunca
chegou ao servidor, ou um adotante ou uma espera de readiness que o reactor recusa — vale o
comportamento anterior: o que a requisição deixou em voo é retirado, depois o `ROLLBACK` do
`Transaction::abort()` é retirado antes de chegar ao wire, a sessão é cortada, o servidor faz
rollback e a reserva da conexão é liberada.

Uma espera que volta com erro dentro do trabalho — uma recusa do selector, um timeout do `defer()` —
não é adotada: ela retira o statement dela, o que corta a sessão reservada, e o erro dela chega ao
trabalho como em qualquer outro lugar.

O `COMMIT` final carrega um risco próprio. Quando a espera por ele não volta por causa de um timeout
do `defer()` ou de uma recusa do selector, esse `COMMIT` é retirado e a sessão dele é cortada como
qualquer outro teardown. Um `COMMIT` que nunca chegou ao servidor termina num rollback feito pelo
servidor, mas um que já chegou pode ter sido commitado. O `transact()` só informa que falhou (o
`Timeout` ou a recusa chega ao seu handler), então não repita a unidade de trabalho às cegas:
verifique se as escritas dela foram gravadas, ou torne-a idempotente. Um Fiber destruído enquanto o
`COMMIT` espera é adotado: o `COMMIT` é conduzido até a resposta dele na própria sessão, e ninguém
lê se ele commitou — um cliente que repete a requisição depois de desconectar também deve tornar a
unidade de trabalho idempotente.

## Registrar o resource KV

`KV` adapta o banco key-value async ao scheduler da resposta do mesmo jeito que `Database` adapta
SQL. Ele encapsula a fachada `KV` de **[Banco KV](/manual/ADI/Databases/KV/overview/)** (Redis):
comandos, respostas e limites são os da fachada, enquanto o resource estaciona o Fiber da resposta
onde o `await()` da própria fachada bloquearia o worker. Registre-o uma vez, pelo nome:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\KV as KVResource;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'KV' => KVResource::provide(__DIR__ . '/configs/'),
      ]
   )
);
```

`KV::provide()` lê o escopo `kv` e constrói um banco `KV` por worker. O pool dele guarda até
`KV_POOL_MAX` conexões: `1` no escopo abaixo, então os comandos de toda requisição que o worker
atende fazem pipeline em uma conexão, e `8` quando o escopo não faz bind de `Pool->Max`. Um comando
pega uma conexão ociosa, ou abre uma enquanto o pool está abaixo desse tamanho, e só entra no
pipeline atrás dos comandos de uma conexão ocupada quando o pool está cheio.

Declare o escopo `kv` em `configs/kv/kv.Config.php`. Cada nó faz bind de uma chave de env com um
default, então a conexão fica configurável pelo ambiente sem tocar no código:

```php
use Bootgly\ADI\Database\Config as ADIConfig;
use Bootgly\API\Environment\Configs\Config;
use Bootgly\API\Environment\Configs\Config\Types;

return new Config(scope: 'kv')
   ->Enabled->bind(key: 'KV_ENABLED', default: true, cast: Types::Boolean)
   ->Driver->bind(key: 'KV_DRIVER', default: 'redis')
   ->Host->bind(key: 'KV_HOST', default: '127.0.0.1')
   ->Port->bind(key: 'KV_PORT', default: 6379, cast: Types::Integer)
   ->Database->bind(key: 'KV_DATABASE', default: '0')
   ->Password->bind(key: 'KV_PASS', default: '')
   ->Timeout->bind(key: 'KV_TIMEOUT', default: 30.0, cast: Types::Float)
   ->Secure
      ->Mode->bind(key: 'KV_SSLMODE', default: ADIConfig::SECURE_DISABLE)
      ->Verify->bind(key: 'KV_SSLVERIFY', default: null, cast: Types::Boolean)
      ->Peer->bind(key: 'KV_SSLPEER', default: null)
      ->CAFile->bind(key: 'KV_SSLCAFILE', default: null)
      ->up()
   ->Pool
      ->Min->bind(key: 'KV_POOL_MIN', default: 0, cast: Types::Integer)
      ->Max->bind(key: 'KV_POOL_MAX', default: 1, cast: Types::Integer);
```

`KV::provide()` aplica allow-list a todas as chaves mostradas acima, e um nó que você deixa de fora
assume os padrões do banco — porta `5432` e `prefer` entre eles (veja
**[Configure a partir do escopo kv](/manual/ADI/Databases/KV/overview/#configure-a-partir-do-escopo-kv)**).
Para um deployment Redis remoto, defina `KV_SSLMODE=verify-full` — ele verifica a cadeia do
certificado e o nome do peer por si só; `KV_SSLVERIFY=true` é como `prefer`/`require` entram na
verificação — e forneça `KV_SSLPEER`/`KV_SSLCAFILE` ao usar uma CA interna (um `KV_SSLCAFILE` sob
`prefer` ou `require` sem `KV_SSLVERIFY=true` é recusado na config; sob `disable`, o padrão deste
exemplo, ele é ignorado e a conexão fica em plaintext, então defina o `KV_SSLMODE` junto). Modos
strict (`require`, `verify-ca`, `verify-full`) concluem TLS antes que `AUTH`, `SELECT` ou um comando
da aplicação seja criado no wire. `prefer` tenta TLS primeiro e só reconecta em plaintext quando o
peer o recusa **explicitamente** (reseta ou fecha a conexão durante o handshake TLS, ou responde
bytes que não são TLS) — nunca por falha de certificado com a verificação ligada, e nunca por
silêncio: um peer que não respondeu dentro do budget de handshake (1 s, ou metade de `KV_TIMEOUT`
quando ela é menor) falha o comando nomeando `disable`, porque um Redis plaintext nunca responde a
um ClientHello e não se distingue de um servidor TLS apenas atrasado. O budget é só do `prefer` — os
modos strict esperam o ServerHello até `KV_TIMEOUT`. Um Redis plaintext é, portanto, declarado com
`KV_SSLMODE=disable` — o padrão desta config — em vez de descoberto, e não paga budget de handshake
algum. Com `KV_SSLCAFILE` ausente, vale o trust store padrão do OpenSSL (`openssl.cafile`,
`SSL_CERT_FILE`/`SSL_CERT_DIR`), então defina-o sempre que a CA for privada. Mantenha `KV_PASS` no
ambiente do processo ou em secret de runtime, nunca em `.env` commitado.

O `KV::provide()` em si não lê nada: ele retorna a factory, e o resource é criado de forma lazy na
primeira leitura de `$Response->KV` pela rota, então é nessa leitura que a factory lança. Um
contexto que não é um `Response` lança `KV response resource expects a Response context.` Toda
outra recusa é uma única `RuntimeException`,
`Enable KV_ENABLED=true in the kv config scope and set KV_HOST and KV_PORT as needed.`, seja qual for
a causa: um nó `Enabled` que não contém o booleano `true` (`KV_ENABLED=false`, nenhum nó `Enabled`
ou um vinculado sem `cast: Types::Boolean`, que deixa um `true` lido do ambiente ou de um arquivo
`.env` como string) ou um escopo que não carregou (por exemplo, sem `kv.Config.php`, com um arquivo
que declara outro escopo, com uma chave de `.env` fora da lista acima ou com um caminho `configs`
sem a `/` final). A verificação roda de novo a cada requisição até passar, então um escopo
desabilitado falha cada requisição que lê `$Response->KV`. Erros lançados enquanto o escopo carrega
ou é convertido mantêm a própria exceção: uma `InvalidArgumentException` para um valor que um
`cast:` não consegue interpretar (um `KV_ENABLED=` vazio lança `Invalid boolean config value.`) ou
um driver não suportado (`KV_DRIVER=memcached` lança `Unsupported KV driver: memcached.`), e uma
`RuntimeException` para uma chave `required: true` ausente
(`Required config value is missing: KV_HOST`).

## Aguardar trabalho key-value

`KV` estaciona o Fiber da resposta na prontidão (readiness) da conexão Redis em vez de bloquear
o loop do worker. O caminho mais simples é `fetch()`, que emite um comando, aguarda e retorna a
resposta (lançando `RuntimeException` quando o comando falha):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $KV = $Response->KV;

   $KV->fetch('SET', ['bootgly:demo', 'async-kv']);

   $Response->JSON->send([
      'status' => 'ok',
      'value' => $KV->fetch('GET', ['bootgly:demo']),
   ]);
});
```

Cada `fetch()` é um round-trip completo. Para sobrepor vários comandos, emita-os com `command()`
— numa conexão pronta ele escreve o comando na hora e retorna, então os comandos seguintes se
sobrepõem a ele — e faça `drain()` do grupo numa passagem só:

```php
return $Response->defer(function (Response $Response): void {
   $KV = $Response->KV;
   $Operations = [];

   for ($i = 0; $i < 8; $i++) {
      $Operations[] = $KV->command('GET', ['bootgly:demo']);
   }

   $values = [];
   foreach ($KV->drain($Operations) as $Operation) {
      $values[] = $Operation->error ?? $Operation->response;
   }

   $Response->JSON->send([
      'status' => 'ok',
      'values' => $values,
   ]);
});
```

Contra um Redis local, 8 leituras com `drain()` levaram cerca de um terço do tempo de 8 `fetch()`
sequenciais, porque os round-trips se sobrepõem em vez de rodar um de cada vez.

Dentro do `defer()` essas esperas são assíncronas: o worker atende outras requisições durante um
`BLPOP` de 1 segundo. No caminho síncrono da rota, `fetch()`, `await()` e `drain()` retornam as mesmas
respostas, e o worker não atende nenhuma outra requisição durante esse segundo. Veja
[Aguardar fora do `defer()`](#aguardar-fora-do-defer).

Um comando que falha faz o `fetch()` lançar uma `RuntimeException` com o `error` dele, seja qual
for a causa: uma resposta de erro do Redis (`ERR value is not an integer or out of range`), o
deadline dele (`Database operation timed out after 30 seconds.` — o `KV_TIMEOUT` limita cada
comando), um transporte perdido ou uma retirada. `command()`, `await()` e `drain()` não lançam
exceção por um comando que falhou: leia `$Operation->error`, como o loop acima faz. Uma resposta de
erro falha só o próprio comando; a conexão, e os comandos em pipeline com ele, seguem em frente.

Num transporte perdido o driver sempre derruba a sessão, seja qual for o tamanho do pool. Uma conexão
que o Redis fechou enquanto estava idle — o `timeout` dele, um restart — é
[substituída antes de ser emprestada](/manual/ADI/Database/Pool/overview/#sessões-que-o-servidor-encerrou).
Um fechamento pelo peer com comandos nela — um restart, um failover, um proxy que corta —
falha o comando em voo e todos os comandos em pipeline atrás dele naquela conexão com
`Redis socket closed.` — ou `Redis socket write failed.` quando uma escrita percebe o fechamento
antes —, falha um comando ainda não escrito com
`Redis connection was torn down before the command was sent.`, e tira a conexão do pool; o próximo
comando abre uma nova. A falha é,
portanto, transitória: os comandos em voo quando o transporte morreu são perdidos e precisam ser
refeitos pelo chamador, mas o KV do worker continua funcionando.

Comandos não ficam presos a uma conexão: comandos consecutivos de uma requisição podem rodar em
conexões diferentes do pool, e numa conexão única toda requisição do worker faz pipeline atrás das
outras. Um comando bloqueante (`BLPOP`, `XREAD BLOCK`, `WAIT`) segura todo comando enfileirado atrás
dele até retornar — três `BLPOP` de 1 segundo levaram 3 s numa conexão, 1 s com `Pool->Max` sem
bind. Um comando que muda a conexão dele alcança quem a compartilha: o `GET` de outra requisição
enviado entre o seu `MULTI` e o seu `EXEC` responde `QUEUED` e roda dentro da sua transação, e com
mais conexões o seu `EXEC` pode cair numa que nunca viu o `MULTI` (`ERR EXEC without MULTI`); um
`SELECT` troca o banco dos comandos atrás dele; um `SUBSCRIBE` deixa a conexão inscrita — no RESP2,
o padrão, ela passa a recusar comandos comuns, então na conexão única do exemplo todo `GET` ou `SET`
seguinte do worker falha — e um em vários canais entrega as confirmações extras dele aos comandos
atrás dele como respostas. Nunca envie `SUBSCRIBE`, `PSUBSCRIBE`, `SSUBSCRIBE` nem `MONITOR` pelo
resource. Faça uma atualização atômica de vários passos como um único script `EVAL`, e veja
**[Banco KV](/manual/ADI/Databases/KV/overview/)** para os limites da fachada.

## Retirada e limpeza do KV

Quando uma espera de `fetch()`, `await()` ou `drain()` não volta — recusada pelo selector,
interrompida por um timeout do `defer()` ou encerrada pela desconexão do cliente — ela retira o que
aguardava. Numa exceção só os comandos aguardados saem, e a exceção continua chegando ao seu
handler, que pode capturá-la e seguir usando os outros (se a própria retirada falhar, a exceção dela
propaga no lugar, com a original no fim da cadeia de `getPrevious()` dela). Quando o Fiber da
requisição é destruído enquanto estacionado numa dessas esperas, todo comando não terminado que ele
emitiu por este resource também é retirado.

Antes de retirar, o resource dá a cada comando que já aguarda a resposta uma leitura não
bloqueante: um cuja resposta já chegou termina nela, com essa resposta, e sua conexão continua de
pé. Os demais falham com `Database operation was withdrawn: its caller stopped waiting.` e liberam
sua vaga no pool. Um comando retirado que já está no fio fecha a sessão dele, a menos que um
comando que não está sendo retirado ainda leia naquela conexão, e um que ainda está sendo escrito
ou discado sempre a fecha: a conexão não é devolvida aberta, e o próximo comando a disca de novo
(mais TLS, `AUTH` e `SELECT` quando configurados). Um comando retirado enquanto ainda esperava uma
conexão nunca foi enviado e nunca roda; um já enviado pode ter rodado no servidor, embora falhe
como retirado.

Comandos que ninguém aguarda também são cobertos. Quando um job deferred termina, a resposta limpa
os resources do próprio job e os mantém montados — `Resources::release()` chama `clean()` em toda
instância que o job construiu a partir de uma definição registrada, este resource incluído — então
um stream que o job abriu, como o SSE, continua alcançável pela resposta. O `clean()` deste resource
trata do mesmo jeito todo comando não terminado emitido por ele: um que você nunca aguardou, um
deixado para trás por uma exceção não capturada, um emitido por um Fiber destruído enquanto
estacionado em outra espera (uma query de banco, por exemplo), ou um emitido fora de qualquer Fiber.
Aguarde todo comando de cujo efeito você depende.

Aguarde um comando pelo resource que o emitiu. Entregar a `Operation` a outro job deferred — um
`defer()` aninhado, por exemplo — e aguardá-la lá não é suportado: quando o job que a emitiu
termina, o resource dele retira o comando mesmo enquanto esse outro job ainda o aguarda, e, a menos
que a resposta dele já tenha chegado, o comando falha como retirado em vez de entregá-la.

O mesmo vale para o handler síncrono e o `defer()` dele. `$Response->KV` no handler e
`$Response->KV` dentro do `defer()` são instâncias diferentes: o deferral roda num clone da
resposta, que constrói a sua própria. A instância do handler fica na resposta do worker até a
próxima requisição do worker resetá-la, e esse reset retira um comando emitido antes do `defer()`
que ainda não tem resposta, mesmo enquanto o deferral o aguarda. A próxima requisição pode vir de
qualquer cliente, então isso falha sob carga e passa com um único cliente em desenvolvimento. Emita
o comando dentro do deferral:

```php
// ❌ issued by the handler's instance, awaited by the deferral's
$Operation = $Response->KV->command('SET', ['bootgly:demo', 'async-kv']);

return $Response->defer(function (Response $Response) use ($Operation): void {
   $Response->KV->await($Operation);
});
```

```php
// ✅ issued and awaited inside the deferral
return $Response->defer(function (Response $Response): void {
   $Response->KV->fetch('SET', ['bootgly:demo', 'async-kv']);
});
```

Só instâncias apoiadas numa definição, como a que o `KV::provide()` registra, são limpas por job.
Uma instância que você mesmo monta — `$Response->mount()`, que chama `Resources::set()`, sem
definição registrada — é carregada para todo clone da resposta e compartilhada entre contextos,
então não é limpa quando um job termina: seus comandos não terminados só são retirados por uma
espera que não volta, ou quando a própria instância é destruída.

## Métodos do KV

```php
provide (string $configs): Closure
```

Factory estática. Não lê nada por si: retorna um `Closure(object): KV` lazy para
`Response\Configs(Resources:)`, que constrói um banco `KV` por worker a partir do escopo `kv` do
diretório `configs/` do projeto informado — um caminho que termina com `/` — com um pool de até
`KV_POOL_MAX` conexões, `8` quando o escopo não define nenhum, e um resource novo em volta dele para
cada resposta. O closure lança `RuntimeException` quando o contexto não é um `Response`, e a
`RuntimeException` `Enable KV_ENABLED=true…` quando o escopo não carrega ou o `Enabled` dele não é o
booleano `true` (veja [Registrar o resource KV](#registrar-o-resource-kv)); erros lançados enquanto
o escopo carrega ou é convertido (um `cast:` que falhou, um `KV_DRIVER` não suportado, uma chave
`required: true` ausente) se propagam inalterados.

```php
command (string $command, array $arguments = []): Operation
```

Cria um comando e o avança uma vez, sem aguardá-lo. Numa conexão pronta — uma ociosa ou, com o pool
cheio, uma ocupada em que ele entra em pipeline — isso escreve o comando na hora. Um que abre a
própria conexão é escrito quando é avançado de novo; um estacionado em `pending` — nenhuma conexão
pode recebê-lo, como num pool cheio cujas conexões ainda estão todas sendo abertas — é escrito
quando algo o avança: a liberação que o promove, ou o await dele. Emita vários e passe-os para
`drain()` para sobrepor os round-trips.

```php
fetch (string $command, array $arguments = []): mixed
```

Cria um comando, aguarda e retorna a resposta decodificada dele. Lança `RuntimeException` com o
`error` do comando quando ele falha, seja qual for a causa: uma resposta de erro do Redis, o timeout
dele, um transporte perdido ou uma retirada.

```php
await (Operation $Operation): Operation
```

Estaciona o Fiber da resposta na prontidão da operação até ela terminar, e a retorna; fora do
`defer()`, a espera é síncrona (veja [Aguardar fora do `defer()`](#aguardar-fora-do-defer)). Um comando
que falhou não lança exceção: leia `$Operation->error`. Lança `RuntimeException`
(`KV response resource is not bound.`) quando a instância nunca foi anexada a uma resposta e
precisa esperar.

```php
drain (array $Operations): array
```

Aguarda um grupo de operações e o retorna, com as chaves mantidas, quando todas terminaram. Cada
passagem avança toda operação não terminada e então re-escaneia o grupo inteiro — respostas em
pipeline chegam em ordem, então avançar um comando posterior pode terminar os anteriores — e
estaciona na prontidão da primeira ainda não terminada. Como o `await()`, não lança exceção por um
comando que falhou, e lança `KV response resource is not bound.` quando a instância nunca foi
anexada a uma resposta e precisa esperar.

```php
__construct (KVDatabase $KV)
```

Encapsula uma fachada `Bootgly\ADI\Databases\KV` (importada como `KVDatabase`). O `provide()` o
chama. Uma instância que você mesmo constrói só consegue esperar depois de anexada a uma resposta —
retornada por uma factory de `Response\Configs(Resources:)` ou montada com `$Response->mount()`
(veja [Retirada e limpeza do KV](#retirada-e-limpeza-do-kv) para a diferença entre as duas).

```php
public KVDatabase $KV
```

A fachada encapsulada — com o `provide()`, a única por worker que toda resposta compartilha. É o
caminho para o pool (`$Response->KV->KV->Pool`) e para o que o resource não expõe. Não chame o
`await()` dela numa rota: ele bloqueia o worker até a resposta chegar.

```php
schedule (Closure $Wait): static
```

Faz o bind da bridge de espera da resposta. O framework o chama quando o resource é anexado a uma
resposta.

```php
clean (): void
```

Devolve os comandos que esta instância emitiu e deixou sem terminar: um cuja resposta já chegou é
terminado por uma leitura não bloqueante, os demais são retirados. A resposta o chama quando um job
deferred termina, e a instância quando é destruída.

## Registrar o resource HTTP

`HTTP` é a perna de saída da mesma ideia. Ele encapsula um `HTTP_Client_CLI` nativo embarcado no
reactor do worker, então uma rota pode chamar outro serviço de dentro do `defer()` enquanto o
worker continua atendendo suas outras conexões. Registre-o uma vez, pelo nome:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\HTTP;

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'Upstream' => static fn (object $Context): HTTP => new HTTP(
            host: 'api.example.com',
            secure: [],
         ),
      ]
   )
);
```

`secure: []` liga o TLS com os defaults: o `peer_name` é preenchido a partir do `host` para a
verificação de hostname, e `h2,http/1.1` é oferecido via ALPN. A porta segue o esquema — `null`
significa `80`, ou `443` quando `secure` está definido — então passe-a só quando o upstream
escuta em outro lugar:

```php
'Upstream' => static fn (object $Context): HTTP => new HTTP(
   host: '127.0.0.1',
   port: 8080,
),
```

`secure` é um array de opções de stream context, então verificar o certificado do upstream contra
um bundle de CA específico é uma chave:

```php
'Secure' => static fn (object $Context): HTTP => new HTTP(
   host: 'internal.example.com',
   secure: ['cafile' => __DIR__ . '/certificates/ca.pem'],
),
```

`pool` limita quantas conexões um deferral pode manter ao mesmo tempo. O default é
`['min' => 0, 'max' => 1]` — uma única conexão — então aumente o `max` quando um deferral dispara
pernas concorrentes sobre HTTP/1.1:

```php
'Mirror' => static fn (object $Context): HTTP => new HTTP(
   host: '127.0.0.1',
   port: 8080,
   pool: ['min' => 0, 'max' => 2],
),
```

Toda resposta do upstream é limitada a 16 MiB por padrão — uma única resposta do upstream (ou de
qualquer destino de redirect para onde ele te mande) não consegue passar desse teto. Uma resposta acima do
teto chega ao seu handler como `code` `0` com `status` `'Response Too Large'`. Defina
`maxResponseBytes` para dimensioná-lo ao upstream em que você confia:

```php
'Reports' => static fn (object $Context): HTTP => new HTTP(
   host: 'reports.example.com',
   secure: [],
   maxResponseBytes: 64 * 1024 * 1024,
),
```

A factory roda de forma lazy no worker, na primeira vez que um deferral lê o nome — e roda de
novo no próximo deferral. Cada um recebe portanto sua própria instância de `HTTP`, com seu próprio
client embarcado novinho, adotado pelo reactor do worker; nunca um protótipo compartilhado cujo
pool, registro de conexões e hooks vazariam entre deferrals. Construir um `HTTP` fora do reactor
do servidor lança `RuntimeException`:
`HTTP response resource requires the HTTP server reactor — construct it from a Response\Configs(Resources:) factory.`

## Chamar um upstream por HTTP

Dentro do `defer()` a chamada é uma linha. O `request()` estaciona o Fiber deferido até o upstream
responder e então retorna o `Request\Response` do client — `code`, `status`, `headers` e `body`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream->request(method: 'GET', URI: '/users/1');

   $Response->JSON->send([
      'code' => $Upstream->code,
      'body' => $Upstream->body,
   ]);
});
```

Para sobrepor várias pernas, abra um batch antes. Em modo batch o `request()` enfileira e retorna
imediatamente, e os objetos `Response` que ele devolveu são preenchidos depois, pelo `drain()`:

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;

   $Upstream->batch();
   $Profile = $Upstream->request(method: 'GET', URI: '/profile');
   $Orders = $Upstream->request(method: 'GET', URI: '/orders');
   $Upstream->drain();

   $Response->JSON->send([
      'profile' => $Profile->body,
      'orders' => $Orders->body,
   ]);
});
```

Dois resources são dois clients embarcados no mesmo reactor adotado, então os batches deles se
intercalam: cada `drain()` resolve apenas as pernas emitidas pelo seu próprio client, na ordem em
que você drenar.

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;
   $Mirror = $Response->Mirror;

   $Upstream->batch();
   $A = $Upstream->request(method: 'GET', URI: '/delay');
   $B = $Upstream->request(method: 'GET', URI: '/fast');
   $Mirror->batch();
   $C = $Mirror->request(method: 'GET', URI: '/fast');

   $Mirror->drain();
   $Upstream->drain();

   $Response->JSON->send([
      'codes' => [$A->code, $B->code, $C->code],
   ]);
});
```

Falhas não lançam exceção — elas chegam como um `Response` concluído com `code` `0` e um `status`
nomeado: `Timeout`, `Cancelled`, `Connection Failed`, `Connection Lost`, `Connection Closed`,
`Truncated Response`, `Response Too Large`, `Response Header Fields Too Large`,
`Invalid Response`, `Redirect Failed`, `Redirect Refused`, `Too Many Redirects`, `Insecure Redirect` ou `Invalid Chunked Encoding`. Uma rota que lê só o `code` já trata todas elas como "sem resposta";
leia o `status` quando o motivo importar.

Você também pode fazer streaming de respostas e requisições upstream dentro de `defer()` usando `on(Request\Events::Receive|Send, ..., null|string $key)` / `forget()`, passando um `Generator` diretamente em `$body` e configurando `idleTimeout:` no construtor (ou `$Upstream->Client->idleTimeout`) — os callbacks rodam estritamente na Fiber deferida chamadora, nunca dentro de um callback do reactor (veja [Streaming de Bodies, Trailers e Cancelamento por Chamada](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#streaming-de-bodies-trailers-e-cancelamento-por-chamada)). Para fazer outra chamada HTTP de saída de dentro de um callback de streaming, use um segundo resource `HTTP` registrado — reentrar no mesmo resource lança `LogicException` antes do despacho. Use `cancel($Upstream)` para cancelar uma chamada ativa sem afetar pernas irmãs em batch.

Redirects ficam no upstream. O client do resource já vem preso ao esquema, ao host e à porta com
que você o construiu: um redirect para a mesma origem é seguido, e um salto para qualquer outro
lugar faz a perna falhar com `code` `0` e status `Redirect Refused` antes de qualquer coisa ser
enviada para lá — um upstream não consegue ricochetear as requisições do worker, com suas chaves de
API e bodies, para um serviço que o worker alcança. Quando um upstream redireciona legitimamente
para outro lugar — uma CDN, um host de arquivos —, troque a política na factory:

```php
'Upstream' => static function (object $Context): HTTP {
   $HTTP = new HTTP(host: 'api.example.com', secure: []);
   // ! One more trusted destination, over TLS only
   $HTTP->Client->Redirection = static fn (string $host, int $port, bool $secure): bool =>
      $secure && ($host === 'api.example.com' || $host === 'files.example.com');

   return $HTTP;
},
```

`$HTTP->Client->Redirection = null` segue qualquer alvo http(s). De todo modo, um salto para outra
origem leva só os `crossOriginHeaders` do client — nunca `Authorization`, cookies ou chaves de API
(veja [Tratamento de Redirects](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#tratamento-de-redirects)). Dentro de
`batch()` o pino recusa os mesmos saltos; um salto para a mesma origem que precisa de outra conexão
volta como o 3xx final, já que um batch nunca redisca.

Toda perna do exchange estaciona o Fiber deferido em vez de girar um event loop privado: a espera
pela resposta, o lookup do nome do upstream (pelo
[`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/)), a discagem que abre a conexão e o handshake
TLS. O worker continua atendendo suas outras conexões o tempo todo, e um nameserver lento ou um
upstream inalcançável não custa a ele nada além de uma consulta e do socket em discagem. O cliente
disca os endereços do nome um de cada vez e continua verificando o TLS contra o nome — veja
[Discando um nome](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#discando-um-nome). Os dois deadlines se
dividem de acordo: o `connectTimeout` sozinho limita o lookup, a discagem **e** o handshake,
enquanto o `timeout` arma apenas a janela de resposta, depois que a conexão está de pé. `connectTimeout: 0` significa nenhum deadline de conexão — um peer que aceita o TCP
mas nunca negocia mantém o Fiber e o socket dele estacionados até a geração do próprio deferral
ser cancelada.

## Posse e ciclo de vida do HTTP

O primeiro `on()`, `forget()`, `request()`, `cancel()`, `batch()` ou `drain()` reivindica o contexto deferido em execução — o
Fiber criado pelo `$Response->defer()` — e o resource é daquele contexto até o deferral encerrar.
Todos os outros casos são recusados com `LogicException`, antes de tocar no client: sem discagem,
sem fila, sem timer.

- Fora do `defer()`, ou num Fiber que não é um contexto deferido vivo — sem token de geração, ou
  com um que já encerrou, como depois de repassar para SSE ou para um `defer()` aninhado:
  `HTTP response resource must be used inside a live deferred context — call it from defer(), before handing off to SSE or a nested defer().`
- Enquanto outro contexto deferido é o dono:
  `HTTP response resource is owned by another deferred context.`
- Quando o attach do resource foi recusado porque um contexto ainda era dono dele — uma instância
  carregada e puxada entre contextos:
  `HTTP response resource was attached to another response while owned — a carried instance cannot serve interleaved deferred contexts; register it as a Response\Configs(Resources:) factory instead.`

A liberação roda quando a geração do deferral encerra, e toda forma de encerrar a executa: a
conclusão normal e o peer indo embora no meio da espera. No modo padrão (`deferredEviction: false`),
o cancelamento destrói a Fiber sem retomá-la; o resource libera o client na hora — o `abort()`
abandona toda requisição enfileirada, em voo ou em retry e fecha todas as conexões, incluindo as
keep-alive do pool, e o `unpark()` aposenta um episódio de drain estacionado cujo Fiber não vai
retomar. Com eviction opt-in (`deferredEviction: true` / `evict: true`), o `Eviction` aborta
qualquer chamada em voo no client antes de desenrolar para que o `finally` encontre o client limpo
e possa reivindicar o `HTTP` novamente na geração de graça; a liberação roda então quando essa
geração de graça termina ou vence. A consequência é deliberada: **nenhuma conexão com o upstream é
reutilizada entre deferrals**. Cada deferral disca do zero, e paga uma discagem estacionada por
isso.

O `Client` é a superfície de knobs, não um caminho de requisição. Todo knob que o construtor não
cobre é definido nele, antes da primeira chamada:

```php
return $Response->defer(function (Response $Response): void {
   $Upstream = $Response->Upstream;
   $Upstream->Client->retryOn = [429, 503];

   $Reply = $Upstream->request(method: 'GET', URI: '/quota');

   $Response->JSON->send(['code' => $Reply->code]);
});
```

Nunca envie pelo `Client`: só `on()`, `forget()`, `request()`, `cancel()`, `batch()` e `drain()` reivindicam o contexto deferido, e
só essa reivindicação libera o client quando o deferral encerra.

Uma instância também pode ser carregada à mão — `$Response->mount(new HTTP(host: 'api.example.com', secure: []))`,
sem definição registrada. Isso funciona sequencialmente, mas o mesmo objeto passa então a ser
re-anexado por todo clone de `Response` (o `defer()` forka os resources do clone em que trabalha),
e uma bridge de espera só é aceita enquanto nenhum contexto é dono do resource — então um segundo
contexto, intercalado, é recusado na primeira reivindicação dele. Prefira a factory: um resource
com definição é reconstruído a cada deferral e nunca atravessa contextos.

## Métodos do HTTP

```php
__construct (string $host, null|int $port = null, null|array $secure = null, null|array $pool = null, int|float $timeout = 30, int|float $connectTimeout = 30, int $maxRedirects = 10, int $maxRetries = 0, null|bool $enableHTTP2 = null, null|int $maxResponseBytes = null, int|float $idleTimeout = 0, null|Guard $Guard = null)
```

Constrói o resource e o `HTTP_Client_CLI` novo que ele embarca no reactor do worker. `$host` é o
host do upstream; `$port` tem default `80`, ou `443` quando `secure` está definido; `$secure`
carrega opções de stream context TLS (`[]` liga o TLS com os defaults); `$pool` limita o pool de
conexões dentro de um deferral (`['min' => N, 'max' => N]`); `$timeout` é o timeout de resposta em
segundos (`0` = sem timeout); `$connectTimeout` é o timeout de conexão por tentativa de discagem e
sozinho limita o lookup do nome, a discagem **e** o handshake TLS (`0` = sem timeout); `$maxRedirects` limita o
seguimento de redirects, que fica dentro da origem do upstream (`0` = desabilitado); `$maxRetries` limita as retentativas em falha de
conexão/timeout (`0` = desabilitado); `$enableHTTP2` escolhe a negociação HTTP/2 (`null` = ALPN
quando secure; `true` = também h2c; `false` = nunca); `$maxResponseBytes` limita os bytes raw de
cada resposta do upstream (`null` = o default do client, 16 MiB; `0` = ilimitado); `$idleTimeout` limita o silêncio do peer em segundos (`0` = desabilitado); e `$Guard` anexa uma política opcional `HTTP_Client_CLI\Guard` de SSRF de saída e veto por salto ao client embarcado (mantendo `pin()` ativo a menos que `$Client->Redirection` seja substituído). Lança `RuntimeException` quando construído
fora do reactor do servidor HTTP.

```php
on (Event & BackedEnum $Event, Closure $Callback, null|string $key = null): static
```

Registra um callback de streaming `HTTP_Client_CLI\Request\Events::Receive` ou `Request\Events::Send`
(one-shot quando `$key` é `null`, reutilizável sob uma `$key` não vazia) no client embarcado.
Lança `LogicException` quando chamado fora de um contexto deferido vivo, de forma reentrante de
dentro de um callback de streaming, ou enquanto outro contexto é dono deste resource.

```php
forget (null|(Event & BackedEnum) $Event = null, null|string $key = null): static
```

Remove callbacks de streaming `Request\Events` registrados: quando `$key` é `null`, limpa apenas os
handlers one-shot pendentes (todos quando `$Event` é `null`, ou apenas aquele `$Event` one-shot);
passe `key: $key` para remover handlers com chave (todos os eventos sob `$key`, ou um `$Event` sob
`$key`). Lança `LogicException` quando chamado fora de um contexto deferido vivo, de forma reentrante
de dentro de um callback de streaming, ou enquanto outro contexto é dono deste resource.

```php
request (string $method = 'GET', string $URI = '/', array $headers = [], mixed $body = null, null|string $key = null): Response
```

Envia uma requisição HTTP pelo client embarcado e retorna a resposta do upstream (o
`Request\Response` do client). Fora do `batch()` o Fiber deferido estaciona até a resposta
completar; dentro dele, o `Response` retornado é preenchido depois, pelo `drain()`. Passar um
`Generator` em `$body` faz streaming do corpo da requisição; registrar `Request\Events::Receive` /
`Send` via `on()` (one-shot ou pareado via `$key`) faz streaming na Fiber deferida
(`$Response->Body->raw` fica `''`). Lança `LogicException` quando chamado fora de um contexto
deferido vivo, reentrando de um callback de streaming ou `Generator`, ou enquanto outro contexto é
dono deste resource.

```php
cancel (Response $Response): bool
```

Cancela uma única chamada upstream ativa sem afetar chamadas irmãs (`RST_STREAM(CANCEL)` no HTTP/2
mantendo a conexão e sua janela de conexão intactas; fecha apenas a conexão dela no HTTP/1.1).
Retorna `true` quando a chamada estava ativa e foi cancelada, ou `false` se já concluiu ou é
desconhecida. Lança `LogicException` quando chamado fora de um contexto deferido vivo, ou enquanto
outro é dono deste resource.

```php
batch (): static
```

Entra em modo batch: as chamadas seguintes de `request()` são despachadas concorrentemente e
resolvidas juntas pelo `drain()`. Lança `LogicException` quando chamado fora de um contexto
deferido vivo, ou enquanto outro é dono deste resource.

```php
drain (): static
```

Estaciona o Fiber deferido até toda requisição do batch completar. Lança `LogicException` quando
chamado fora de um contexto deferido vivo, ou enquanto outro é dono deste resource.

```php
schedule (Closure $Wait): static
```

Faz o bind da bridge de espera da resposta. O framework a chama quando o resource é anexado a uma
resposta; uma instância carregada é re-anexada por todo clone de `Response`, então uma bridge só é
aceita enquanto nenhum contexto deferido é dono do resource — o contexto recusado é avisado na
primeira reivindicação dele.

```php
public private(set) HTTP_Client_CLI $Client
```

O client embarcado — apenas superfície de knobs. Todo knob que o construtor não cobre é definido
aqui: `retryOn`, `retryDelay`, `retryMaxDelay`, `retryTimeout`, `retryJitter`,
`allowInsecureRedirect`, `Redirection` (preso à origem do upstream por padrão),
`crossOriginHeaders`, `enableHTTP2` e a família do `timeout`. Nunca envie por ele.

## Registrar o resource S3

`S3` grava objetos no bucket de um disco S3 do [Storage](/guide/storage/overview/) de dentro de um request
deferido. Ele fala com o mesmo bucket, sob o mesmo prefixo e com as mesmas assinaturas do driver
`s3` bloqueante daquele disco, mas envia seus requests por um `HTTP_Client_CLI` embarcado no
reactor do worker: enquanto o store responde, o Fiber deferido estaciona e o worker continua
servindo suas outras conexões. Registre-o uma vez, a partir da definição do disco:

```php
use Bootgly\ABI\Resources\Storage;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\S3;

$Storage = new Storage([
   'disks' => [
      'uploads' => [
         'driver' => 's3',
         'bucket' => 'assets',
         'region' => 'us-east-1',
         'key'    => '…',
         'secret' => '…',
      ],
   ],
]);

$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(
      Resources: [
         'S3' => S3::provide($Storage, 'uploads'),
      ]
   )
);
```

`provide()` lê a definição do disco uma vez, no registro — um disco não configurado, que não é
`s3` ou que não pode ser construído lança `InvalidArgumentException` ali, não no primeiro request.
A factory que ele devolve guarda só o compositor de requests do disco, nunca o array de opções com
as credenciais, e constrói um `S3` novo para cada deferral. O nome de disco `''` é o disco default
da camada.

Os defaults dimensionam um worker; passe os ajustes ao `provide()` para mudá-los:

```php
'S3' => S3::provide($Storage, 'uploads', part: 16 * 1024 * 1024, budget: 64 * 1024 * 1024, concurrency: 4),
```

O resource não é montado por padrão: um projeto define seus discos em código, então registra o
resource junto deles.

## Gravar objetos a partir de um handler

Dentro de `defer()` cada chamada é uma linha, e cada uma estaciona o Fiber deferido até o store
responder:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

return $Response->defer(function (Response $Response) use ($bytes): void {
   $saved = $Response->S3->write('avatars/1.png', $bytes, ['type' => 'image/png']);

   $Response->JSON->send([
      'saved' => $saved,
      'code' => $Response->S3->Failure?->code,
   ]);
});
```

`write()` recebe uma string ou um stream legível, e as opções `type` e `meta` do driver. `read()`
devolve o objeto — ou uma janela dele, com um offset e um tamanho — como string; `check()` diz se
ele existe; `inspect()` lê o tamanho, a data de modificação, o Content-Type gravado, o ETag e os
metadados `x-amz-meta-*`; `delete()` o remove:

```php
return $Response->defer(function (Response $Response): void {
   $S3 = $Response->S3;

   $head = $S3->read('reports/2026.csv', 0, 1024);   // os primeiros 1024 bytes
   $exists = $S3->check('reports/2025.csv');
   $object = $S3->inspect('reports/2025.csv');      // ['size' => …, 'type' => …, 'etag' => …, …] ou false
   $removed = $S3->delete('reports/draft.csv');

   $Response->JSON->send(['head' => $head, 'exists' => $exists, 'type' => $object['type'] ?? null, 'removed' => $removed]);
});
```

Uma escrita maior que uma `part` vai como Multipart Upload: suas partes viajam até `concurrency`
por vez, e as próximas saem quando aquele grupo respondeu. O handle `$Uploads` é o do driver —
`create()`, `sign()`, `put()`, `list()`, `complete()`, `abort()` — para um upload que um navegador
envia em partes:

```php
return $Response->defer(function (Response $Response): void {
   $Uploads = $Response->S3->Uploads;

   $id = $Uploads->create('videos/source.mp4', ['type' => 'video/mp4']);
   $URL = $id !== false ? $Uploads->sign('videos/source.mp4', $id, 1, 900) : false;

   $Response->JSON->send(['id' => $id, 'part1' => $URL]);
});
```

Toda chamada falha como a do driver: `false`, o motivo em `$error` e a falha como dado em
`$Failure` — o status HTTP, o código do store e o tipo (`Refusal`, `Transport`, `Protocol`) —
para a rota decidir sem interpretar palavras. Uma chamada que dá certo limpa os dois.

## Limites e ciclo de vida do S3

**O orçamento em voo.** `budget` são os bytes de corpo de request que todos os resources `S3` de um
worker podem ter entregue aos seus clients ao mesmo tempo. Uma escrita reserva o que envia antes
de ler um byte — uma escrita multipart reserva seu grupo de partes e o mantém até a última parte ser respondida,
depois só o corpo da conclusão enquanto o store junta as partes —, então
uma escrita que não cabe é recusada no início, pelo nome, e nunca truncada nem enviada pela metade.
Uma escrita grande nunca toma a última parte do orçamento (nos padrões, uma escrita mantém três
partes de 8 MiB), então uma escrita de uma parte ou menos sempre encontra espaço enquanto só
escritas grandes correm — uma stream também, cujo tamanho só aparece conforme é lida: a primeira
parte dela pode tomar essa última parte, e ela é recusada antes de enviar um byte se uma segunda
parte vier; uma segunda escrita grande que tomaria essa última parte é recusada. Com um orçamento
abaixo de duas partes, uma escrita toma tudo:

```text
S3 write /big.bin: the worker's in-flight budget (33554432 bytes) cannot take one more part
```

O orçamento conta corpos de request; `read()` bufferiza a resposta inteira, limitada por
`maxResponseBytes` (16 MiB por padrão) — além disso a leitura falha como `Protocol`.

**Prazos.** `connectTimeout` limita o lookup do endpoint, a discagem e o handshake TLS, e `timeout` limita um request do
seu envio até o último byte da resposta — uma parte de 8 MiB num link lento precisa de um `timeout`
que cubra o upload dela. Os dois precisam ser maiores que `0`: um store que nunca responde nunca
estaciona um request para sempre. A conclusão de um Multipart Upload espera pelo menos 120 s, já
que o store junta todas as partes antes de responder; quando a resposta dela se perde — ou é um
`NoSuchUpload`, o que recebe o replay de uma conclusão que o store já tratou — o resource pergunta ao
store: um upload ainda listado falha a escrita (e é abortado); senão, um objeto na chave cujo ETag é
o que as partes formam (e, no `write()`, do tamanho e dos headers escritos; no
`Uploads->complete()`, dos headers que o `Uploads->create()` enviou, quando o upload foi criado por
um resource do mesmo disco no worker — os últimos 256 desses uploads ficam lembrados; para qualquer
outro upload, cujos headers não se conhecem, nenhum objeto é um sucesso) é um sucesso, e qualquer
outro caso falha com o desfecho desconhecido — o objeto na chave fica como está, e um upload que o
store não quis listar é abortado mesmo assim, o que deixa intacto um objeto já concluído. Um store
cujos ETags de parte não são MD5 (SSE-KMS, SSE-C, alguns stores compatíveis com S3) nunca mostra
correspondência: as conclusões perdidas dele terminam com o desfecho desconhecido.

**Uma escrita que termina antes.** Uma fonte stream precisa bloquear: uma leitura vazia antes do
fim (um socket não bloqueante ainda sem dados) falha a escrita como `source stream read error` —
nunca um objeto truncado. Uma parte ou uma conclusão que falha aborta o upload antes de `write()`
retornar. Um `Timeout` de deferral ou `Response\Eviction` opt-in lançado numa escrita em espera aborta o
upload antes de o throw sair da escrita (sob `Eviction`, `write()` aborta a requisição interrompida
no client, reivindica a geração de graça via `own()` e aborta o upload multipart antes de relançar
`Eviction`) — e `$Failure` diz então o que o throw deixou do objeto, para um handler que o captura:
`null` só quando o objeto está gravado. O orçamento da escrita, e os corpos das partes que ela
segurava, são devolvidos na hora. Um throw durante a conclusão — ou durante o abort que segue uma
conclusão julgada não feita —, quando o store pode já ter formado o objeto, pergunta ao store mais
uma vez (`HeadObject`, com os limites do abort): o objeto que essas partes formam, com o tamanho e
os headers escritos, na chave quer dizer que ele está gravado — o `503` só cortou a resposta do
store; senão a falha diz que nada foi gravado (o store abortou o upload e não mostra tal objeto) ou
que o desfecho é desconhecido (o store não o abortou, ou não mostra o objeto). Um throw antes da
conclusão — também enquanto a chamada aborta uploads deixados abertos — quer dizer que nada foi
gravado; um throw durante um `PUT` único deixa o desfecho desconhecido. Uma `LogicException`
lançada antes de a chamada rodar (o resource é de outro contexto deferido, ou chamado fora de um)
deixa `$Failure` como estava. Um abort espera no máximo 3 s para conectar e 3 s pela resposta; um
upload que ele não conseguiu abortar — como um deixado aberto quando a Fiber é destruída
imediatamente (modo padrão ou teto de memória cheio) ou quando `Evictions::$grace` vence durante o
abort, com o orçamento devolvido na hora — fica para o próximo deferral que usar um resource do
mesmo disco naquele worker, que aborta no máximo dois deles antes da própria chamada. Um cujo abort falha de novo fica para os próximos,
três tentativas no total — o abort da própria escrita conta; um cujo abort o store recusa de vez
(`AccessDenied`, `InvalidAccessKeyId`, `NoSuchBucket`, `SignatureDoesNotMatch`) é esquecido na hora,
enquanto uma recusa que pode passar (`RequestTimeTooSkewed`, um throttle) é tentada de novo. Configure também uma regra de lifecycle
`AbortIncompleteMultipartUpload` no bucket: um worker que para perde o que lembrava.

**Posse.** Como no `HTTP`, a primeira chamada toma o contexto deferido em execução e todo outro
caso é recusado com `LogicException` — fora de `defer()`:
`S3 response resource must be used inside a live deferred context — call it from defer(), before handing off to SSE or a nested defer().`
— ou enquanto outro contexto o possui. O client embarcado é privado: seus requests pendentes levam
os headers assinados, e um dump do resource não mostra eles, o secret nem um token de sessão.

**Nomes.** O host do endpoint é resolvido quando uma conexão abre, pelo
[`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/): o lookup faz park como o resto da discagem, e
o `Host` assinado continua sendo o nome do endpoint.

## Métodos do S3

```php
static provide (Storage $Storage, string $disk = '', int $part = 8388608, int $budget = 33554432, int $concurrency = 4, int|float $timeout = 30, int|float $connectTimeout = 10, int $maxResponseBytes = 16777216): Closure
```

Devolve a factory a registrar em `Response\Configs(Resources:)`. `$disk` nomeia um disco `s3` da
camada (`''` = o disco default dela); os ajustes são os do construtor. Lança
`InvalidArgumentException` quando o disco não está configurado, não é um disco S3, ou um ajuste
está fora da faixa.

```php
__construct (Writer $Writer, int $part = 8388608, int $budget = 33554432, int $concurrency = 4, int|float $timeout = 30, int|float $connectTimeout = 10, int $maxResponseBytes = 16777216)
```

Constrói o resource sobre o compositor de requests do disco (`Storage\Drivers\S3\Writer`) e
embarca o client dele no reactor do worker. `$part` é o tamanho de cada parte de um Multipart
Upload (5 MiB a 5 GiB, no máximo `$budget`); `$budget` é o orçamento em voo do worker, em bytes;
`$concurrency` é quantas partes de uma escrita viajam juntas (no mínimo `1`, e nunca a última parte
do orçamento); `$timeout` e
`$connectTimeout` são em segundos (maiores que `0`); `$maxResponseBytes` limita a resposta que
`read()` bufferiza, cabeçalho incluído. Lança `InvalidArgumentException` para um limite fora da
faixa e `RuntimeException` fora do reactor do servidor HTTP.

```php
write (string $path, mixed $source, array $options = []): bool
```

Envia um objeto a partir de uma string ou de um stream legível — um `PUT`, ou um Multipart Upload
quando é maior que uma parte. Um stream precisa bloquear: uma leitura vazia antes do fim falha a
escrita. `$options` recebe `type` (Content-Type) e `meta` (um mapa
`x-amz-meta-*`). Lança `LogicException` fora de um contexto deferido vivo.

```php
read (string $path, int $offset = 0, null|int $length = null): string|false
```

Baixa um objeto, ou a janela de `$length` bytes a partir de `$offset`, bufferizado inteiro; `false`
quando ele não existe, passa de `maxResponseBytes`, ou a resposta não é aquele objeto ou aquela
janela. Lança `LogicException` fora de um contexto deferido vivo.

```php
check (string $path): bool
```

Se um objeto existe. `false` tanto quando não existe — nenhuma falha é registrada — quanto quando o
store não soube dizer, com a falha em `$Failure`; na AWS, credenciais sem `s3:ListBucket` recebem
um `403` para uma chave que não existe, que mantém a sua falha. Lança `LogicException` fora de um
contexto deferido vivo.

```php
inspect (string $path): array|false
```

Os metadados de um objeto, como o `inspect()` do driver S3 os lê: `['size' => int, 'modified' =>
int, 'type' => string, 'etag' => string, 'meta' => array]` — o tamanho em bytes, a
data de modificação Unix (`0` sem uma data HTTP), o Content-Type gravado, o ETag como enviado (com
aspas) e o mapa `x-amz-meta-*` pelo nome sem o prefixo (um nome de dígitos é chave inteira); um
header que o store não enviou vale `''` ou `[]`. `false` com a falha em `$Failure` — um `404` quando
o objeto não existe (um `403` na AWS sem `s3:ListBucket`), uma falha `Protocol` quando a resposta
não declara um `Content-Length` válido. Lança `LogicException` fora de um contexto deferido vivo.

```php
delete (string $path): bool
```

Apaga um objeto; uma chave que já não existe é sucesso. Lança `LogicException` fora de um contexto
deferido vivo.

```php
schedule (Closure $Wait): static
```

Liga a ponte de espera da resposta; o framework a chama quando o resource é anexado a uma resposta.

```php
public private(set) Uploads $Uploads
```

O handle de Multipart Upload do disco, com os métodos e as recusas do driver; toda chamada exceto
`sign()` (que não envia nada) estaciona o Fiber deferido.

```php
public private(set) null|Failure $Failure
```

A falha da última chamada — o primeiro request que falhou nela — ou `null` depois de um sucesso.

```php
public private(set) string $error
```

O motivo da última falha, em palavras; `''` depois de um sucesso.

## Resources mantidos além do job deferred

Dentro do `defer()`, a `$Response` que o seu trabalho recebe é um clone privado da resposta do
worker, e os resources que você lê dela — `$Response->JSON`, `$Response->Database`, um resource de
projeto — são construídos para esse clone. Quando o job termina, o clone é liberado assim que nada
mais o segura.

Se o seu código mantém o próprio clone, nada muda: os resources alcançados por ele continuam
respondendo nele exatamente como antes. A troca (exchange) dele acabou, então envios tardios caem
nele e nunca são escritos, e um `defer()` ou um head de SSE nele é recusado.

Se o seu código mantém só um resource, ou o registro `Resources`, e não o clone, toda chamada feita
depois que o clone se foi ainda termina, e toda `Response` com que uma delas responde — o `send()`
de um formatador, uma espera — é uma **substituta desacoplada** (detached stand-in):

- uma nova a cada chamada — nada que uma chamada escreve (body, headers, status) alcança outra;
- deferred e sem requisição nem conexão, então nunca é escrita em lugar nenhum — um handler ou uma
  rota que a retorna deixa a requisição dele sem resposta, como faz qualquer `Response` deferred que
  nenhum job responde;
- nunca adotada como a `Response` do worker, que mantém seus resources configurados e os presets do
  Header;
- um middleware `Recovering` que a retorna recusa (decline) — a próxima fronteira para fora, ou a
  resposta de erro do próprio servidor, responde no lugar (veja
  [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)).

Uma chamada tardia nunca lança exceção, então o erro é silencioso. Leia os resources da `$Response`
que o trabalho recebe, toda vez:

```php
// ❌ kept across requests: from the second request on, its send never reaches the request
//    being answered, which goes out as an empty 200
static $JSON = null;

return $Response->defer(function (Response $Response) use (&$JSON): void {
   $JSON ??= $Response->JSON;

   $JSON->send(['status' => 'ok']);
});
```

```php
// ✅ read from the Response the work receives
return $Response->defer(function (Response $Response): void {
   $Response->JSON->send(['status' => 'ok']);
});
```

## Fronteira

Resources não substituem `Response`. Mantenha status codes, headers e entrega de body na
`Response`, e use resources apenas para capacidades focadas de resposta.

`Database`, `KV`, `HTTP` e `S3` são as pontes async desse conjunto: elas estacionam o Fiber deferido
na prontidão (readiness), e o worker atende outras requisições enquanto isso. No caminho síncrono da
rota, `Database` e `KV` aguardam de forma síncrona (veja
[Aguardar fora do `defer()`](#aguardar-fora-do-defer)), e `HTTP` e `S3` lançam exceção.
