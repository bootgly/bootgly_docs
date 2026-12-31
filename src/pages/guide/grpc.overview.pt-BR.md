# gRPC

O Bootgly traz uma pilha gRPC nativa em PHP puro atravessando toda a sua arquitetura — sem
`protoc`, sem `ext-grpc`, sem `ext-protobuf` e sem pacotes Composer:

- **`ABI\Data\Protobuf` e `ABI\Data\Protobuf\Proto`** — codec binário proto3, parser de schemas
  `.proto` e gerador determinístico de código PHP (mensagens, enums, descritores de serviço e
  clientes tipados).
- **`API\RPC\GRPC`** — códigos de status gRPC independentes de transporte, metadata ASCII e
  `-bin`, `grpc-timeout`, enquadramento LPM de 5 bytes com gzip limitado, descritores de serviço
  e `grpc.health.v1.Health`.
- **`WPI\Nodes\HTTP_Server_CLI\Router\GRPC`** — handler de servidor gRPC sobre HTTP/2 suportando
  os 4 tipos de chamada (Unary com via rápida sem Fiber, ServerStream, ClientStream, BidiStream),
  coexistindo com rotas REST em `Protocols::Auto` ou rodando em listener dedicado
  `Protocols::HTTP2`.
- **`WPI\Nodes\RPC_Client_CLI`** — cliente gRPC HTTP/2 multiplexado sobre TLS ALPN (`h2`) ou
  texto claro com prior knowledge (`h2c`), utilizável de forma standalone em CLI/workers ou
  dentro de `HTTP_Server_CLI::defer()`.

## Defina um schema .proto e gere código PHP

Escreva um schema `proto3` padrão — por exemplo `proto/greeter.proto`:

```protobuf
syntax = "proto3";

package greeter.v1;

option php_namespace = "App\\GRPC\\Greeter";

enum Tone {
   TONE_UNSPECIFIED = 0;
   TONE_FRIENDLY = 1;
   TONE_FORMAL = 2;
}

message HelloRequest {
   string name = 1;
   Tone tone = 2;
   optional string locale = 3;
}

message HelloReply {
   string message = 1;
   uint64 sequence = 2;
}

service Greeter {
   rpc SayHello (HelloRequest) returns (HelloReply);
   rpc StreamReplies (HelloRequest) returns (stream HelloReply);
   rpc CollectHellos (stream HelloRequest) returns (HelloReply);
   rpc Chat (stream HelloRequest) returns (stream HelloReply);
}
```

> [!TIP]
> Dentro de um literal string `.proto`, escape barras invertidas como `\\` (ex.:
> `option php_namespace = "App\\GRPC\\Greeter";`). Você também pode sobrescrever o namespace via
> `--namespace=<Ns>` na CLI ou pelo argumento `$namespace` de `Proto::compile()` /
> `Proto::generate()`.

### Pela CLI (`bootgly project <Name> proto`)

Em qualquer projeto Bootgly registrado, valide e gere os arquivos PHP diretamente pela CLI
(quando o projeto possui um único arquivo `proto/*.proto`, o caminho de entrada pode ser
omitido):

```bash
php bootgly project App proto check
php bootgly project App proto generate
php bootgly project App proto generate --dry-run
php bootgly project App proto generate --check      # verificação de drift em CI (exit 1 se divergir)
```

Quando `--out` é omitido, a saída sem flags permanece sempre dentro de `projects/App/Proto/`:
schemas com `option php_namespace = "App\\Proto";` são rebatidos diretamente em
`projects/App/Proto/...` para autoload imediato, pacotes externos vão para
`projects/App/Proto/<Pacote>/...`, e namespaces mistos ou fora de `App\Proto` falham de forma
segura (passe `--namespace=App\\Proto` ou um `--out=<dir>` explícito). Arquivos PHP escritos à
mão sem o cabeçalho do compilador nunca são sobrescritos. Passe `--out=<dir>` (confinado ao
diretório do projeto), `--include=<dir>` repetível e `--namespace=<Ns>` para customizar o layout.
Veja **[Projetos](/manual/Bootgly/essential/projects/overview/#project-proto)** para todas as
opções.

### Programaticamente (`ABI\Data\Protobuf\Proto`)

Você também pode validar schemas e gerar arquivos PHP limpos no `bootgly lint check` e no PHPStan
Level 9 diretamente em PHP com `Bootgly\ABI\Data\Protobuf\Proto`:

```php
<?php

use Bootgly\ABI\Data\Protobuf\Proto;

$source = file_get_contents(__DIR__ . '/proto/greeter.proto');

// Resolve imports (callback $Load opcional) e gera arquivos PHP determinísticos
$files = Proto::compile(
   source: $source,
   name: 'greeter.proto',
   Load: static fn (string $import): string => file_get_contents(__DIR__ . "/proto/{$import}"),
   namespace: 'App\\GRPC\\Greeter',
);

foreach ($files as $relativePath => $phpCode) {
   $target = __DIR__ . "/src/{$relativePath}";
   @mkdir(dirname($target), 0775, true);
   file_put_contents($target, $phpCode);
}
```

`Proto::compile()` retorna arquivos PHP determinísticos de propriedade da aplicação
(`array<string,string>`), sem dependências externas e sem I/O de filesystem em `ABI`:

```text
App/GRPC/Greeter/
├── Tone.php                      # enum com backing int (prefixo comum TONE_ removido)
├── HelloRequest.php              # Message com atributos #[Field]
├── HelloReply.php                # Message com #[Field] (uint64 -> int|string)
├── Greeter.php                   # Descritor Service (Greeter::serve(...) + constantes de path)
├── GreeterClient.php             # Cliente tipado com property hooks lazy do PHP 8.5
└── GreeterClient/
    ├── SayHello.php              # Handle Unary: call() e open()
    ├── StreamReplies.php         # Handle ServerStream: open()
    ├── CollectHellos.php         # Handle ClientStream: open()
    └── Chat.php                  # Handle BidiStream: open()
```

Para validar o schema sem gerar código, chame `Proto::parse($source, 'greeter.proto')` ou
`Proto::resolve('greeter.proto', $Load)` — ambos lançam `Bootgly\ABI\Data\Protobuf\Proto\Fault`
com arquivo, linha, coluna e classificação estruturada `Fault\Kinds` em erros de sintaxe, proto2,
imports ou símbolos.

## Mensagens Protobuf escritas à mão (sem .proto)

A geração de código é opcional. Qualquer classe que estenda `Bootgly\ABI\Data\Protobuf\Message`
com atributos `#[Field]`, `#[Map]` e `#[OneOf]` codifica e decodifica diretamente via
`Protobuf::encode()` e `Protobuf::decode()`:

```php
use Bootgly\ABI\Data\Protobuf;
use Bootgly\ABI\Data\Protobuf\Field;
use Bootgly\ABI\Data\Protobuf\Field\Types;
use Bootgly\ABI\Data\Protobuf\Map;
use Bootgly\ABI\Data\Protobuf\Message;
use Bootgly\ABI\Data\Protobuf\OneOf;

final class Envelope extends Message
{
   #[Field(1, Types::Uint64)]
   public int|string $id = 0; // int nativo até PHP_INT_MAX; string decimal até 2^64 - 1

   #[Field(2, Types::String, optional: true)]
   public null|string $label = null;

   /** @var array<string,string> */
   #[Map(3, Types::String, Types::String)]
   public array $attributes = [];

   #[Field(4, Types::String)]
   #[OneOf('payload')]
   public null|string $text = null;

   #[Field(5, Types::Bytes)]
   #[OneOf('payload')]
   public null|string $binary = null;
}

$Envelope = new Envelope;
$Envelope->id = '18446744073709551615'; // 64 bits sem sinal em PHP puro (sem ext-bcmath / ext-gmp)
$Envelope->attributes = ['env' => 'prod'];
$Envelope->text = 'ready';

$bytes = Protobuf::encode($Envelope);
$Decoded = Protobuf::decode($bytes, Envelope::class);
```

Veja o **[manual de Protobuf](/manual/ABI/Data/Protobuf/overview/)** para regras de presença
proto3, enums abertos vs. estritos, preservação de campos desconhecidos e limites de recursos.

## Sirva endpoints gRPC (Router\GRPC)

Monte um ou mais descritores `API\RPC\GRPC\Service` — seja pelo helper gerado
`Greeter::serve(...)` ou manualmente via `(new Service(...))->bind(...)` —, entregue-os ao
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC` e produza suas rotas no `HTTP_Server_CLI`:

```php
<?php

use App\GRPC\Greeter\Greeter;
use App\GRPC\Greeter\HelloReply;
use App\GRPC\Greeter\HelloRequest;
use Bootgly\API\RPC\GRPC\Codes;
use Bootgly\API\RPC\GRPC\Health;
use Bootgly\API\RPC\GRPC\Health\CheckResponse\Statuses;
use Bootgly\API\RPC\GRPC\Status;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Context;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Reader;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Writer;

$Service = Greeter::serve(
   // 1. Unary — handler de 1 argumento aciona a via rápida sem Fiber ($fastUnary)
   SayHello: static function (HelloRequest $Request): HelloReply {
      if ($Request->name === '') {
         throw new Status(Codes::InvalidArgument, 'name must not be empty');
      }

      $Reply = new HelloReply;
      $Reply->message = "Hello, {$Request->name}!";
      $Reply->sequence = 1;

      return $Reply;
   },

   // 2. ServerStream — emite 0..N mensagens com backpressure via Writer
   StreamReplies: static function (HelloRequest $Request, Writer $Writer, Context $Context): void {
      $Context->Headers->set('x-worker-mode', 'stream');

      for ($i = 1; $i <= 3; $i++) {
         $Reply = new HelloReply;
         $Reply->message = "Hello #{$i}, {$Request->name}!";
         $Reply->sequence = $i;

         if ($Writer->send($Reply) === false) {
            return; // cliente cancelou ou fechou o stream
         }
      }

      $Context->Trailers->set('x-emitted', '3');
   },

   // 3. ClientStream — lê mensagens até EOF limpo (null) via Reader
   CollectHellos: static function (Reader $Reader, Context $Context): HelloReply {
      $names = [];
      while (($Item = $Reader->receive()) !== null) {
         $names[] = $Item->name;
      }

      $Reply = new HelloReply;
      $Reply->message = 'Hello, ' . implode(', ', $names) . '!';
      $Reply->sequence = count($names);

      return $Reply;
   },

   // 4. BidiStream — intercala Reader::receive() e Writer::send() ao vivo
   Chat: static function (Reader $Reader, Writer $Writer, Context $Context): void {
      $sequence = 0;
      while (($Item = $Reader->receive()) !== null) {
         $Reply = new HelloReply;
         $Reply->message = "Echo: {$Item->name}";
         $Reply->sequence = ++$sequence;

         if ($Writer->send($Reply) === false) {
            return;
         }
      }
   },
);

$Health = new Health(Statuses::Serving);
$Health->set(Greeter::NAME, Statuses::Serving);

$GRPC = (new GRPC($Service))->monitor($Health);

return static function (Request $Request, Response $Response, Router $Router) use ($GRPC) {
   // Registra cada RPC com o modo ideal (stream: false em Unary/ServerStream,
   // stream: true em ClientStream/BidiStream) + fallback /:service/:method UNIMPLEMENTED
   foreach ($GRPC->export() as $entry) {
      yield $Router->route(...$entry);
   }

   // Rotas HTTP/REST comuns coexistem no mesmo HTTP_Server_CLI!
   yield $Router->route('/healthz', static fn (Request $Req, Response $Res) => $Res->JSON->send(['ok' => true]), GET);
};
```

### Assinaturas de handler por tipo de chamada

| Tipo de chamada | Assinatura mínima | Com `Context` por chamada |
|---|---|---|
| `Calls::Unary` | `fn (TReq $Req): TRes` (via rápida sem Fiber `$fastUnary`) | `fn (TReq $Req, Context $Ctx): TRes` |
| `Calls::ServerStream` | `fn (TReq $Req, Writer $Writer): void` | `fn (TReq $Req, Writer $Writer, Context $Ctx): void` |
| `Calls::ServerStream` (push) | `fn (TReq $Req, Closure $Emit): Closure` (retorna closure de unsubscribe; usado por `Health/Watch`) | — |
| `Calls::ClientStream` | `fn (Reader $Reader): TRes` | `fn (Reader $Reader, Context $Ctx): TRes` |
| `Calls::BidiStream` | `fn (Reader $Reader, Writer $Writer): void` | `fn (Reader $Reader, Writer $Writer, Context $Ctx): void` |

### Modos de montagem e protocolos de listener

- **Coexistência com REST HTTP/1.1 e HTTP/2 (`Protocols::Auto`, padrão):** Sirva rotas HTTP
  comuns e endpoints gRPC na mesma porta (`h2c` prior knowledge em texto claro ou TLS ALPN `h2`).
  Uma requisição HTTP/1.1 em rota gRPC recebe `426 Upgrade Required` (`Upgrade: h2c`), métodos
  diferentes de `POST` recebem `405 Method Not Allowed` e media types fora de `application/grpc`
  recebem `415 Unsupported Media Type`.
- **Listener HTTP/2 dedicado (`Protocols::HTTP2`):** Passe `protocols: Protocols::HTTP2` em
  `HTTP_Server_CLI\Configs` (ou em um `Configs\Listener` secundário) para dedicar uma porta
  exclusiva ao HTTP/2 (usando `Bootgly\WPI\Modules\HTTP\Protocols`):

```php
use Bootgly\WPI\Modules\HTTP\Protocols;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;

$Server->configure(new Configs(
   host: '0.0.0.0',
   port: 50051,
   workers: 4,
   protocols: Protocols::HTTP2, // ou Protocols::Auto para coexistir com HTTP/1.1
));
```

- **Montagem unária mais rápida vs. catch-all único:** Prefira `$GRPC->export()` (ou rotas
  estáticas com `stream: false`) para que RPCs unários de 1 argumento sem compressão rodem na
  via rápida sem Fiber `$fastUnary` com trailers `grpc-status: 0` pré-codificados. Um catch-all
  único `yield $Router->route('/:service/:method', $GRPC, [POST], stream: true);` funciona para
  todos os tipos de chamada, mas cria uma Fiber deferida inclusive em chamadas unárias.

### Metadata, deadlines, cancelamento e gzip por mensagem

Dentro de qualquer handler que receba `Context $Context`:

- **Metadata de entrada:** Leia headers ASCII decodificados e bytes crus `-bin` em
  `$Context->Metadata` (`$Context->Metadata->get('x-tenant')`,
  `$Context->Metadata->get('x-trace-bin')`).
- **Metadata inicial e trailers de saída:** Popule `$Context->Headers` (enviado com o frame
  `HEADERS` inicial) e `$Context->Trailers` (mesclado com `grpc-status` e `grpc-message`).
- **Deadlines e cancelamento:** `grpc-timeout` de entrada arma um timer monotônico independente
  (`$Context->deadline`, `$Context->remaining`, `$Context->expired`). `RST_STREAM` ou
  desconexão do cliente marca `$Context->cancelled` (`$Context->Cancellation`) e encerra handlers
  de streaming de forma limpa (executando `finally` e o unsubscribe de `Watch`).
- **Compressão gzip por mensagem:** Defina `compress: true` em `new GRPC(...)`, alterne
  `$Context->compress = true` ou passe `compress: true`/`false` em
  `$Writer->send($Msg, compress: ...)` quando o cliente anunciar `grpc-accept-encoding: gzip` e
  `ext-zlib` estiver carregada. Depois que o cabeçalho da resposta é enviado sem
  `grpc-encoding: gzip`, os frames seguintes daquele stream permanecem sem compressão conforme a
  especificação gRPC sobre HTTP/2.
- **Health Checking (`Check` e `Watch`):** `$GRPC->monitor($Health)` registra
  `/grpc.health.v1.Health/Check` e `/grpc.health.v1.Health/Watch` com limite `maxReceiveSize` de
  `4 KiB`. `Watch` descarta campos desconhecidos capturados antes de inscrever e usa uma ponte
  push por estacionamento/despertar de Fiber orientada a eventos com teto de 1.024 mensagens em
  fila (`Codes::ResourceExhausted`) e cancelamento automático de inscrição em desconexão ou
  timeout. Streams de `Watch` compartilham os slots de `Response::$maxStreams` do worker — em
  listeners públicos, proteja o serviço de health com autenticação ou um listener privado.

## Chame serviços gRPC (RPC_Client_CLI)

`Bootgly\WPI\Nodes\RPC_Client_CLI` fala HTTP/2 estrito (`https://` via TLS ALPN `h2`, `http://`
via `h2c` prior knowledge — nunca fazendo downgrade silencioso para HTTP/1.1) e multiplexa
streams concorrentes sobre uma única conexão por padrão (`maxConnections: 1`).

### Usando o cliente tipado gerado

Envolva `RPC_Client_CLI` com o `<Service>Client` gerado e acesse cada RPC pelo seu property hook
lazy:

```php
use App\GRPC\Greeter\GreeterClient;
use App\GRPC\Greeter\HelloRequest;
use Bootgly\API\RPC\GRPC\Metadata;
use Bootgly\API\RPC\GRPC\Status;
use Bootgly\WPI\Nodes\RPC_Client_CLI;

$RPC = new RPC_Client_CLI(
   URL: 'https://grpc.example.com:443', // ou 'http://127.0.0.1:50051' para h2c em texto claro
   Token: static fn (): string => $bearerToken,
   timeout: 10,
);
$Greeter = new GreeterClient($RPC);

// 1. Chamada Unary (via rápida em buffer quando não há streams abertos)
$Req = new HelloRequest;
$Req->name = 'Ada';

$Meta = (new Metadata)
   ->set('x-tenant', 'acme')
   ->set('x-trace-bin', "\x01\x02\x03");

$Reply = $Greeter->SayHello->call($Req, Metadata: $Meta, timeout: 5);
$Reply->Message->message;          // 'Hello, Ada!'
$Reply->Headers->get('x-region');  // metadata inicial da resposta
$Reply->Trailers->get('x-cost');   // trailers da resposta

// 2. Chamada Server-streaming
$Stream = $Greeter->StreamReplies->open($Req);
while (($Item = $Stream->receive()) !== null) {
   echo $Item->message, "\n";
}

// 3. Chamada Client-streaming
$Upload = $Greeter->CollectHellos->open();
foreach (['Ada', 'Grace', 'Linus'] as $name) {
   $Item = new HelloRequest;
   $Item->name = $name;
   $Upload->send($Item);
}
$Summary = $Upload->wait(); // fecha metade de saída (finish()) e lê Reply único

// 4. Chamada bidirecional
$Chat = $Greeter->Chat->open();
$Ping = new HelloRequest;
$Ping->name = 'Ada';
$Chat->send($Ping);
$Pong = $Chat->receive();
$Chat->finish();
while ($Chat->receive() !== null) {
   // drena mensagens restantes
}

$Greeter->close();
```

### Cliente direto e multiplexação concorrente

Você pode chamar qualquer serviço gRPC diretamente em `RPC_Client_CLI` sem stub gerado e
multiplexar vários streams em paralelo na mesma conexão HTTP/2 com deadlines e cancelamento
isolados por chamada (`$Stream->cancel()` envia `RST_STREAM(CANCEL)` somente para aquele stream):

```php
use Bootgly\API\RPC\GRPC\Codes;
use Bootgly\API\RPC\GRPC\Status;
use Bootgly\WPI\Nodes\RPC_Client_CLI;

$Client = new RPC_Client_CLI('http://127.0.0.1:50051', maxConnections: 1);

// Abre dois streams concorrentes na mesma conexão HTTP/2
$Fast = $Client->open('/greeter.v1.Greeter/SayHello', HelloReply::class, $Req1, timeout: 5);
$Slow = $Client->open('/greeter.v1.Greeter/StreamReplies', HelloReply::class, $Req2, timeout: 0.5);

$Slow->cancel(); // cancela APENAS $Slow; $Fast conclui normalmente

try {
   $Reply = $Fast->wait();
}
catch (Status $Status) {
   if ($Status->Code === Codes::DeadlineExceeded) {
      // tratar timeout
   }
}
finally {
   $Client->close();
}
```

### Chamando gRPC dentro de HTTP_Server_CLI::defer()

Dentro de uma rota HTTP deferida, **sempre passe `Response: $Response`** para `RPC_Client_CLI`
para que ele adote o event loop do worker em vez de rodar um loop embarcado bloqueante (omitir
`Response:` dentro de um `defer()` ativo lança `LogicException` fail-closed):

```php
use App\GRPC\Greeter\GreeterClient;
use App\GRPC\Greeter\HelloRequest;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\RPC_Client_CLI;

$Router->route('/greet/:name', static function (Request $Request, Response $Response): Response {
   $name = (string) $Request->Params->name;

   return $Response->defer(static function (Response $Response) use ($name): void {
      $RPC = new RPC_Client_CLI(
         URL: 'http://127.0.0.1:50051',
         Response: $Response,
      );
      $Greeter = new GreeterClient($RPC);

      try {
         $Req = new HelloRequest;
         $Req->name = $name;
         $Reply = $Greeter->SayHello->call($Req, timeout: 3);

         $Response->JSON->send([
            'message' => $Reply->Message->message,
            'sequence' => $Reply->Message->sequence,
         ]);
      }
      finally {
         $Greeter->close();
      }
   });
}, GET);
```

Quando o cliente desconecta da requisição HTTP externa, o cancelamento do deferral cancela
automaticamente os streams gRPC ativos e limpa seus timers de deadline.

## Referência

### Router\GRPC

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC` (handler invocável do servidor). Propriedades
`public private(set)`: `int $maxReceiveSize`, `int $maxSendSize`, `int $watermark`,
`bool $compress`, `null|int $wallTimeout`, `null|int $idleTimeout`, `array $Services`,
`array $Methods`.

```php
public function __construct (Service|array $Services = [], int $maxReceiveSize = Wire::DEFAULT_MAX_SIZE, int $maxSendSize = Wire::DEFAULT_MAX_SIZE, int $watermark = 65_536, bool $compress = false, null|int $wallTimeout = null, null|int $idleTimeout = null)
```

Constrói um handler de rota gRPC com descritor(es) `Service` iniciais opcionais, tetos de tamanho
de mensagem (`4 MiB`), marca d'água de backpressure (`64 KiB`), opt-in padrão de gzip e timeouts
de corpo em streaming (`0` desabilita wall/idle timeout em `ClientStream`/`BidiStream`, nunca em
chamadas de requisição única `Unary`/`ServerStream`).

```php
public function register (Service ...$Services): static
```

Valida atomicamente e registra um ou mais descritores `Service`, pré-calculando dispatch `O(1)`
por caminho, aridade de `Context`, tuplas sem Fiber `$fastUnary` e pontes push de inscrição.
Lança `InvalidArgumentException` em nomes de serviço ou caminhos duplicados.

```php
public function monitor (Health $Health): static
```

Registra o serviço padrão `grpc.health.v1.Health` (`Check` e `Watch` por push) apoiado por
`$Health`.

```php
public function export (bool $fallback = true): Generator
```

Gera entradas de rota (`['route' => ..., 'handler' => $this, 'methods' => ['POST'], 'stream' => bool]`)
prontas para `$Router->route(...$entry)`. Emite `stream: false` para `Unary` e `ServerStream`
(preservando a via rápida sem Fiber) e `stream: true` para `ClientStream` e `BidiStream`,
seguidas por um catch-all `/:service/:method` para `UNIMPLEMENTED` quando `$fallback` é `true`.

```php
public function __invoke (Request $Request, Response $Response): Response
```

Despacha uma requisição HTTP/2 `POST` com content type `application/grpc` para o handler
vinculado, respondendo `426` em HTTP/1.x, `405` fora de `POST`, `415` fora de `application/grpc`
ou status canônico gRPC (Trailers-Only ou trailers finais).

### Router\GRPC\Context

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Context` (`use Redactable`). Propriedades
`public private(set)`: `Request $Request`, `Metadata $Metadata` (entrada), `null|int $deadline`,
`null|Cancellation $Cancellation`, `Metadata $Headers` (saída inicial), `Metadata $Trailers`
(saída final). Propriedade pública gravável: `bool $compress`. Propriedades virtuais públicas:
`bool $expired`, `bool $cancelled`, `null|int $remaining`.

```php
public function __construct (Request $Request, null|Metadata $Metadata = null, null|int $deadline = null, null|Cancellation $Cancellation = null, bool $compress = false)
```

```php
public static function extract (Request $Request): Metadata
```

Decodifica metadata de aplicação gRPC de entrada (ASCII e `-bin`) de `$Request`, filtrando
headers HTTP de transporte, pseudo-headers e headers de protocolo `grpc-*`. Lança
`Status(Codes::InvalidArgument)` em metadata malformado.

### Router\GRPC\Reader

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Reader` (`use Redactable`, `@template TMessage of Message`).
Propriedades públicas readonly: `string $request`, `int $maxSize`, `null|string $encoding`.
Propriedades `public private(set)`: `bool $ended`, `int $received`.

```php
public function receive (): null|Message
```

Lê e decodifica a próxima mensagem do cliente, verificando deadline e cancelamento em cada
leitura. Retorna `null` em `END_STREAM` limpo; lança `Status` (`DeadlineExceeded`, `Cancelled`,
`ResourceExhausted`, `Unimplemented`, `Internal`) em falhas, mantendo falhas terminais fixas.

```php
public function close (): void
```

Libera bytes em buffer e reservas do orçamento `Shares::Inbound` do worker (idempotente).

### Router\GRPC\Writer

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Writer` (`@template TMessage of Message`).
Propriedades públicas readonly: `string $response`, `int $maxSize`, `int $watermark`,
`bool $gzipAccepted`. Propriedades `public private(set)`: `bool $opened`, `bool $closed`,
`int $sent`.

```php
public function send (Message $Message, null|bool $compress = null): bool
```

Codifica, empacota e escreve uma mensagem de resposta, abrindo os `HEADERS` HTTP/2 de forma lazy
na primeira mensagem emitida para que erros anteriores saiam como Trailers-Only. Retorna `false`
se o stream fechou ou foi cancelado; lança `Status` em tipo incompatível, deadline expirado ou
estouro de tamanho. Também invocável via `__invoke()`.

### RPC_Client_CLI

`Bootgly\WPI\Nodes\RPC_Client_CLI` (`use Redactable`). Propriedades `public private(set)`:
`string $URL` (redigida via `URI::redact()`), `int|float $timeout`, `int|float $connectTimeout`,
`int $maxReceiveSize`, `int $maxSendSize`, `bool $compress`, `bool $resolveLiterals`,
`int $maxConnections`.

```php
public function __construct (string $URL, null|Closure $Token = null, int|float $timeout = 30, int|float $connectTimeout = 30, int $maxReceiveSize = Wire::DEFAULT_MAX_SIZE, int $maxSendSize = Wire::DEFAULT_MAX_SIZE, bool $compress = false, null|array $secure = null, null|Guard $Guard = null, null|Closure $Resolution = null, null|Response $Response = null, bool $resolveLiterals = false, int $maxConnections = 1)
```

Cria um cliente gRPC HTTP/2 estrito (`https://` ALPN `h2` ou `http://` `h2c`). Passe
`Response: $Response` dentro de `HTTP_Server_CLI::defer()` para adotar o reactor do worker.
`$Token` (`fn (): null|string`) injeta `authorization: Bearer <token>` uma vez por RPC salvo se o
chamador já tiver definido `authorization` em `Metadata`. `$Guard` e `$Resolution` aplicam
políticas de SSRF e DNS de saída.

```php
public function call (string $method, Message $Request, string $response, null|Metadata $Metadata = null, null|int|float $timeout = null, null|bool $compress = null): Reply
```

Executa um RPC unário na via rápida em buffer quando não há streams abertos (ou multiplexa junto
a streams abertos). `$timeout` sobrescreve o padrão em segundos (`0` = ilimitado). Lança `Status`
em qualquer resultado não-OK.

```php
public function open (string $method, string $response, null|Message $Request = null, null|Metadata $Metadata = null, null|int|float $timeout = null, null|bool $compress = null): Stream
```

Abre um `Stream<T>` multiplexado para qualquer cardinalidade (passe `$Request` para
Unary/ServerStream; omita/`null` para ClientStream/BidiStream).

```php
public function close (): void
```

Cancela todos os streams ativos, limpa seus timers de deadline e fecha as conexões HTTP/2
subjacentes.

### RPC_Client_CLI\Reply

`Bootgly\WPI\Nodes\RPC_Client_CLI\Reply` (`use Redactable`, `@template T of Message`).
Propriedades públicas readonly: `Message $Message` (`#[Secret]`), `Status $Status`,
`Metadata $Headers`, `Metadata $Trailers`.

```php
public function __construct (Message $Message, Status $Status, null|Metadata $Headers = null, null|Metadata $Trailers = null)
```

### RPC_Client_CLI\Stream

`Bootgly\WPI\Nodes\RPC_Client_CLI\Stream` (`use Redactable`, `@template T of Message`).
Propriedades públicas readonly: `string $response`, `int $maxReceiveSize`, `int $maxSendSize`,
`bool $compress`, `null|int $deadline`, `bool $streaming`. Propriedades `public private(set)`:
`Metadata $Headers`, `Metadata $Trailers`, `null|Status $Status`, `bool $completed`,
`bool $cancelled`, `bool $finished`.

```php
public function send (Message $Message, null|bool $compress = null): static
```

Codifica e grava uma mensagem em `ClientStream` ou `BidiStream` com backpressure de saída (marca
d'água de 256 KiB). Lança `LogicException` em chamadas unárias/server-streaming ou após
`finish()`, e `Status` em erros precoces do servidor, deadline expirado ou cancelamento.

```php
public function finish (): static
```

Fecha a metade de envio do stream do cliente (`END_STREAM`). Idempotente.

```php
public function receive (): null|Message
```

Recebe e decodifica a próxima mensagem do servidor com backpressure de janela HTTP/2 por stream.
Retorna `null` em EOF limpo `OK`; lança `Status` em status não-OK, truncamento, deadline expirado
ou cancelamento.

```php
public function wait (): Reply
```

Terminador conveniente para handles Unary e ClientStream: chama `finish()` se necessário, lê a
mensagem única de resposta, verifica EOF limpo e retorna `Reply<T>`.

```php
public function cancel (): bool
```

Cancela apenas este stream via `RST_STREAM(CANCEL)` sem afetar streams irmãos na mesma conexão
HTTP/2. Retorna `true` se ativo e cancelado, `false` se já encerrado.

## Próximas referências

- **[Manual de Protobuf](/manual/ABI/Data/Protobuf/overview/)** — atributos, semântica de wire, `Unsigned`, `Failure` e API programática `Proto`.
- **[Manual de gRPC core](/manual/API/RPC/GRPC/overview/)** — `Calls`, `Codes`, `Status`, `Metadata`, `Timeout`, `Wire`, `Service` e `Health`.
- **[HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/)** — transporte nativo `h2`/`h2c`, multiplexação e controle de fluxo.
