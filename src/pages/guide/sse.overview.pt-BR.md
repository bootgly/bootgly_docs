# Server-Sent Events (SSE)

O Bootgly transmite push ao vivo do servidor para navegadores sobre HTTP puro com o
resource de resposta `SSE` — o protocolo `text/event-stream` consumido nativamente pelo
`EventSource`. Sem handshake WebSocket, sem biblioteca no cliente: uma resposta de longa
duração, eventos sempre que o servidor tiver algo a dizer, reconexão automática do
cliente com resume.

Funciona em HTTP/1.1 (stream chunked em uma conexão dedicada) e HTTP/2 (stream
sustentado — a conexão continua servindo outras requisições) com a mesma API.

## Abra um stream

Pegue o resource `SSE` da Response dentro de qualquer handler de rota, configure e chame
`open()`. O head sai imediatamente; a conexão fica aberta para push:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\SSE;

$Router->route('/events', function (Request $Request, Response $Response): Response {
   $SSE = $Response->SSE;
   $SSE->heartbeat = 15;   // comment keep-alive após 15s de silêncio
   $SSE->retry = 3000;     // atraso de reconexão do cliente (ms)

   $SSE->open(
      Tick: static function (SSE $SSE): void {
         $SSE->send(data: ['time' => date('H:i:s')], event: 'tick');
      },
      interval: 1           // executa o Tick a cada segundo
   );

   return $Response;
}, GET);
```

A closure `Tick` é acionada pela event loop do servidor — uma chamada a cada `interval`
segundos até o stream terminar. O intervalo pode ser uma fração de segundo, para um contador
ao vivo ou uma barra de progresso que anda várias vezes por segundo:

```php
$SSE->open(
   Tick: static function (SSE $SSE): void {
      $SSE->send(data: ['at' => microtime(true)], event: 'tick');
   },
   interval: 0.1            // executa o Tick a cada 100 ms
);
```

O `Tick` roda em uma grade fixa, qualquer que seja o `heartbeat`: a cada `interval`, começando
um intervalo depois do `open()`. A primeira execução pode atrasar até 1/16 do intervalo, nunca
adiantar — os streams de um worker com o mesmo intervalo são alinhados em 16 instantes
compartilhados por intervalo, de modo que mil deles acordam a event loop no máximo 16 vezes por
intervalo, e não mil. Se o worker ficou ocupado por
mais tempo que o intervalo, o `Tick` roda uma vez quando a loop volta — nunca é repetido para
compensar. Mantenha a closure curta: ela roda na event loop do
worker, entre dois despachos de I/O.

Você também pode enviar eventos diretamente depois do
`open()` (ou de onde mantiver o handle `$SSE`) — `send()` escreve direto para o cliente:

```php
$SSE->open();
$SSE->send('deploy started', event: 'status', id: '1');
$SSE->send(['progress' => 42], event: 'status', id: '2');
$SSE->close();
```

Dados não-string são codificados em JSON automaticamente. Strings multilinha viram uma
linha `data:` por linha, exatamente como a spec espera.

## Consuma com EventSource

O lado do navegador são três linhas — reconexão, `Last-Event-ID` e backoff de retry já
vêm embutidos no `EventSource`:

```js
const source = new EventSource('/events');

source.addEventListener('tick', (event) => {
   console.log(JSON.parse(event.data));
});
```

Ou observe o stream raw com curl:

```bash :toolbar="true";
curl -N http://localhost:8082/events
```

```text
retry: 3000

event: tick
data: {"time":"14:07:31"}

: ← comment keep-alive após 15s de silêncio
```

Para consumir um stream SSE em PHP (outro serviço, uma deferral de worker ou um cliente MCP), combine o streaming `on(Request\Events::Receive, ...)` do [`HTTP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#consumindo-server-sent-events) com o decodificador incremental WHATWG `Bootgly\WPI\Modules\HTTP\Client\SSE`.

## Resume com Last-Event-ID

Quando a conexão cai, o `EventSource` reconecta automaticamente e reenvia o último id de
evento visto no header `Last-Event-ID`. O resource o expõe como `$SSE->last` — use para
retomar o stream em vez de começar do zero:

```php
$Router->route('/events', function (Request $Request, Response $Response): Response {
   $SSE = $Response->SSE;

   $count = (int) $SSE->last;   // '' na primeira conexão

   $SSE->open(
      Tick: static function (SSE $SSE) use (&$count): void {
         $count++;
         $SSE->send(data: "message #{$count}", id: (string) $count);
      },
      interval: 2
   );

   return $Response;
}, GET);
```

Defina `id:` em todo evento do qual você possa querer retomar — o framework só transporta
o header; o que "retomar" significa (um offset, um cursor de banco, uma posição de fila)
é decisão da sua aplicação.

## Reaja a desconexões

Passe um hook `Close` ao `open()` — ele roda exatamente uma vez quando o stream termina,
por qualquer caminho: um `close()` gracioso, o cliente indo embora ou a conexão caindo:

```php
$SSE->open(
   Tick: static function (SSE $SSE): void {
      $SSE->send(['tick' => time()]);
   },
   interval: 1,
   Close: static function (SSE $SSE): void {
      // remova do seu registry userland, libere recursos...
   }
);
```

Uma escrita que falha derruba o stream imediatamente; um peer silencioso é detectado pelo
supervisor dentro de uma cadência (poucos segundos). O heartbeat keep-alive (`heartbeat`,
default 15s) impede que intermediários — nginx, load balancers — ceifem um stream ocioso;
use `0` para desativar.

Tanto `Tick` quanto `Close` rodam com `WPI->Request` vinculado à **própria requisição**
capturada do stream (e restaurado no `finally`), mesmo enquanto outras conexões sobrescrevem
a requisição ambiente do worker. `WPI->Response` fica isolado do singleton reutilizável de
resposta do worker, evitando vazamento de headers ou body entre streams concorrentes.

## Push de outros pontos do worker

O `send()` não fica confinado ao `Tick` — guarde o handle e faça push quando algo
acontecer (o handler de outra requisição, um timer, um consumer de fila no mesmo worker):

```php
// um registry userland de streams abertos (por worker)
$Streams = [];

$Router->route('/events', function (Request $Request, Response $Response) use (&$Streams): Response {
   $SSE = $Response->SSE;
   $Streams[] = $SSE->open(Close: static function (SSE $SSE) use (&$Streams): void {
      $Streams = array_filter($Streams, static fn (SSE $Open): bool => $Open !== $SSE);
   });

   return $Response;
}, GET);

$Router->route('/notify', function (Request $Request, Response $Response) use (&$Streams): Response {
   foreach ($Streams as $SSE) {
      $SSE->send($Request->input, event: 'notice');
   }

   return $Response->send('delivered to ' . count($Streams) . ' stream(s)');
}, POST);
```

Fan-out entre workers (broadcast para streams mantidos por outros processos worker) ainda
não vem embutido — escale leituras com um worker por porta de streams, ou faça relay pelo
seu próprio pub/sub por enquanto.

## Transmita dentro de `defer()` :version="v1.6.0";

Quando seus eventos vêm de uma fonte assíncrona — um stream de LLM/API upstream, um cursor
de banco ou `$Response->sleep()` — use `$Response->SSE->stream()` dentro de
`$Response->defer()`. Ao contrário de `open()` (que encerra o handler da rota e usa um
buffer não bloqueante de aceitar-ou-recusar), `stream()` escreve o head `text/event-stream`
**sem** finalizar a Fiber deferida, permitindo que `$Work($SSE)` aguarde qualquer resource
async enquanto `$SSE->send()` aplica backpressure automático:

```php
use Bootgly\WPI\Modules\HTTP\Client\SSE as ClientSSE;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\SSE;

$Router->route('/ai/chat', function (Request $Request, Response $Response): Response {
   return $Response->defer(static function (Response $Response): void {
      $Response->SSE->heartbeat = 15; // comment keep-alive enquanto o upstream silencia

      $Response->SSE->stream(static function (SSE $SSE) use ($Response): void {
         $Parser = new ClientSSE;

         // 'Upstream' é um resource HTTP registrado em Response\Configs(Resources:)
         $Response->Upstream
            ->on(
               RequestEvents::Receive,
               static function (string $chunk) use ($Parser, $SSE): null|false {
                  foreach ($Parser->feed($chunk) as $Event) {
                     // Estaciona a Fiber acima de $watermark pausando também a leitura do upstream
                     if ($SSE->send($Event->data, event: $Event->event, id: $Event->id) === false) {
                        return false;
                     }
                  }

                  return null;
               }
            )
            ->request(method: 'GET', URI: '/v1/stream');
      }, idleTimeout: 30, watermark: 65_536);
   });
}, GET);
```

- **Backpressure ponta a ponta.** Quando um cliente lento para de ler e a saída pendente
  atinge `watermark` (padrão `65_536` bytes), `$SSE->send()` estaciona a Fiber. Como o
  callback `Request\Events::Receive` do upstream roda na mesma Fiber, o cliente HTTP embarcado pausa a leitura do
  socket upstream até o cliente drenar — mantendo a memória por stream limitada.
- **Limites dedicados.** O `deferredTimeout` pré-head para no instante em que `stream()`
  comita o head da resposta; relays longos passam a ser regidos por `maxWriteWallTime`
  (teto de stall) e pelo `idleTimeout` opcional do produtor. Comments de heartbeat são
  pulados sob backpressure e nunca reiniciam o `idleTimeout`.
- **Cabeçalho único e teardown limpo.** Retornar de `$Work` fecha o stream graciosamente
  (`0\r\n\r\n` em HTTP/1.1, `END_STREAM` em HTTP/2). Se uma exceção escapar depois que o
  head foi ao fio, nenhuma segunda linha de status ou página `500` é emitida: HTTP/2 envia
  `RST_STREAM` e HTTP/1.1 fecha sem o chunk terminal para o cliente detectar truncamento.

## O que a v1 não faz

- **Broadcast entre workers** — push apenas no mesmo worker (veja acima).
- **Armazenamento de replay de eventos** — o `Last-Event-ID` é exposto; persistência é
  userland.
- **Compressão em streams** — os frames de evento saem sem compressão.
- **Pós-processamento por middleware** — o head está no fio quando `open()` retorna;
  defina CORS ou headers customizados na Response *antes* de chamar `open()`.

## Reference

```php
public function open (null|Closure $Tick = null, int|float $interval = 1, null|Closure $Close = null): self
```

Abre o event stream: escreve o head `text/event-stream` (preservando headers já definidos
na Response), marca a Response como deferred e instala o supervisor. `$Tick` roda a cada
`$interval` segundos; `$Close` roda exatamente uma vez no teardown. Idempotente: uma
segunda chamada retorna o mesmo resource sem alterações. Em requisições HTTP/1.0 recusa com
`505` (respostas interim/streams sem tamanho são HTTP/1.1+).

`$interval` aceita uma fração de segundo (`0.1` são 100 ms) até um milissegundo — a
resolução dos [timers recorrentes](/guide/timers/overview/) da event loop. Um intervalo zero, negativo
ou não finito significa um segundo; um maior do que a loop consegue agendar
(`Select::HORIZON`, cerca de 31 anos) nunca vence, então o stream abre e segue aberto sem o
seu `Tick`. Em uma event loop customizada sem timers recorrentes o
`Tick` divide com o supervisor o `Timer` de segundos inteiros: um intervalo fracionário é
arredondado **para cima** até o próximo segundo (`0.1` → 1 s, `1.5` → 2 s) e o `Tick` roda na
primeira execução do supervisor depois que o intervalo passou desde a anterior. Uma classe que
sobrescreve `open()` precisa alargar o parâmetro `$interval` para `int|float`.

```php
public function stream (Closure $Work, null|int|float $idleTimeout = null, int $watermark = 65_536): self
```

Comita o head `text/event-stream` dentro de uma Fiber `Response::defer()` viva (preservando
headers existentes e mesclando `Cache-Control` com `no-cache`) sem encerrar a geração, e
executa `$Work($this)` nessa mesma Fiber. `$SSE->send()` e `$SSE->ping()` estacionam a
Fiber quando a saída pendente alcança `$watermark` bytes. `$idleTimeout` (segundos, `null`
ou `0` = desativado) aborta o stream com `Response\Timeout` quando `$Work` fica em silêncio
de escrita sem estar sob backpressure; comments de `heartbeat` não o reiniciam. Fecha
automaticamente em retorno normal e aborta em exceções não tratadas. Recusa com `505` em
HTTP/1.0, lança `LogicException` fora de um deferral vivo ou após o head ser comitado, e
lança `Decoders\Bodies\Refusal` (`503`) antes de alterar headers quando o teto
`Response\Configs(maxStreams:)` ou a margem de `memory_limit` do worker é atingida.

```php
public function send (mixed $data, null|string $event = null, null|string $id = null): bool
```

Envia um evento. `$data` não-string é codificado em JSON; dados multilinha viram uma
linha `data:` por linha. `$event` nomeia o tipo do evento (`addEventListener` no
cliente); `$id` define o `Last-Event-ID` do cliente. Retorna `false` depois que o stream
foi fechado ou o transporte se foi.

```php
public function ping (string $comment = ''): bool
```

Envia uma linha de comment (`: <comment>`) — invisível ao `EventSource`, apenas mantém a
conexão aquecida. O supervisor a chama automaticamente conforme a config `heartbeat`.

```php
public function close (): void
```

Encerra o stream graciosamente: a conexão HTTP/1.1 envia seu chunk terminal e fecha; o
stream HTTP/2 termina com `END_STREAM` enquanto a conexão continua servindo outros
streams. Dispara o hook `Close`.

```php
public function disconnect (): void
```

Apenas teardown — nenhuma escrita no fio. Invocado automaticamente em qualquer caminho de
fechamento da conexão; idempotente. Prefira `close()` para um encerramento gracioso.

### Propriedades de configuração

```php
public int $heartbeat = 15;
```

Segundos de silêncio de escrita antes de um comment keep-alive sair. `0` desativa o
heartbeat.

```php
public int $retry = 0;
```

Atraso de reconexão do cliente em milissegundos, enviado uma vez logo após o `open()`
como um campo `retry:`. `0` omite (navegadores usam então o próprio default, ~3s).

```php
public private(set) string $last;
```

O header `Last-Event-ID` da requisição — o ponto de resume do cliente; string vazia na
primeira conexão.

```php
public private(set) bool $opened;
public private(set) bool $closed;
```

Estado do stream, legível a qualquer momento.
