# gRPC

`Bootgly\API\RPC\GRPC` é o núcleo de protocolo gRPC independente de transporte do Bootgly. Ele
implementa a especificação gRPC sobre HTTP/2 em PHP puro — códigos de status e percent-encoding
de `grpc-message`, metadata ASCII e `-bin`, durações `grpc-timeout`, enquadramento
Length-Prefixed-Message (LPM) de 5 bytes com compressão gzip limitada, descritores de
serviço/método e o protocolo oficial `grpc.health.v1.Health` (`Check` e `Watch`).

Ele não abre sockets e não conhece `WPI`: tanto o handler de rota do servidor
(`WPI\Nodes\HTTP_Server_CLI\Router\GRPC`) quanto o cliente multiplexado
(`WPI\Nodes\RPC_Client_CLI`) são construídos sobre essas primitivas. Para receitas ponta a ponta
de servidor, cliente e geração de código `.proto`, veja o **[guia de gRPC](/guide/grpc/overview/)**.

## Descreva um serviço e vincule métodos RPC

Um `Service` mapeia um nome de serviço Protobuf separado por pontos (`package.ServiceName`) para
seus métodos RPC e pré-calcula rotas HTTP/2 `:path` exatas (`/{service}/{method}`) para dispatch
em `O(1)`:

```php
use Bootgly\API\RPC\GRPC\Calls;
use Bootgly\API\RPC\GRPC\Service;

$Service = (new Service('greeter.v1.Greeter'))
   ->bind(
      name: 'SayHello',
      Call: Calls::Unary,
      request: HelloRequest::class,
      response: HelloReply::class,
      Handler: static function (HelloRequest $Request): HelloReply {
         $Reply = new HelloReply;
         $Reply->message = "Hello, {$Request->name}!";

         return $Reply;
      },
   )
   ->bind(
      name: 'StreamReplies',
      Call: Calls::ServerStream,
      request: HelloRequest::class,
      response: HelloReply::class,
      Handler: static function (HelloRequest $Request, $Writer): void {
         // emitir múltiplas mensagens HelloReply
      },
      maxReceiveSize: 1_048_576,
      maxSendSize: 2_097_152,
   );

$Method = $Service->match('/greeter.v1.Greeter/SayHello'); // busca O(1) por :path
$Method = $Service->resolve('SayHello');                   // busca O(1) por nome do método
```

Cada `Method` valida o identificador Protobuf (`[A-Za-z_][A-Za-z0-9_]*`), verifica se `request` e
`response` são subclasses concretas de `ABI\Data\Protobuf\Message` e aceita tetos opcionais
`$maxReceiveSize` e `$maxSendSize` por método.

## Trabalhe com códigos de status e trailers

`Status` estende `RuntimeException`, então handlers reportam erros RPC planejados lançando-a,
enquanto transportes serializam e leem trailers gRPC via `export()` e `Status::import()`:

```php
use Bootgly\API\RPC\GRPC\Codes;
use Bootgly\API\RPC\GRPC\Metadata;
use Bootgly\API\RPC\GRPC\Status;

$Trailers = (new Metadata)
   ->set('x-request-id', 'req-7f3a')
   ->set('x-debug-bin', "\x01\x02\xFF");

$Error = new Status(Codes::InvalidArgument, 'Invalid user ID: 100% failed', $Trailers);

$wireTrailers = $Error->export();
// [
//    'grpc-status' => '3',
//    'grpc-message' => 'Invalid user ID: 100%25 failed',
//    'x-request-id' => 'req-7f3a',
//    'x-debug-bin' => 'AQL/',
// ]

$Parsed = Status::import($wireTrailers);
$Parsed->Code;                         // Codes::InvalidArgument
$Parsed->detail;                       // 'Invalid user ID: 100% failed'
$Parsed->Trailers->get('x-debug-bin'); // "\x01\x02\xFF"
```

- `Status::encode()` aplica percent-encoding em bytes de controle (`0x00`–`0x1F`), `%`, bytes
  UTF-8 não-ASCII (`0x7F`–`0xFF`) e espaços ASCII no início/fim (`%20`, garantindo conformidade
  com a RFC 9113 §8.2.1). `Status::decode()` decodifica escapes `%XX` válidos sem alterar `+`
  literal nem lançar exceção em sequências `%` malformadas.
- Quando `grpc-status` está ausente (por exemplo, um proxy upstream retornou HTTP `503`),
  `Status::import($headers, httpStatus: 503)` recorre a `Codes::map($httpStatus)` conforme a
  tabela oficial HTTP-para-gRPC (`400` → `Internal`, `401` → `Unauthenticated`, `403` →
  `PermissionDenied`, `404` → `Unimplemented`, `429`/`502`/`503`/`504` → `Unavailable`, todos os
  demais inclusive `200` → `Unknown`).

## Codifique e decodifique metadata ASCII e binário

`Metadata` guarda headers e trailers HTTP/2 customizados com múltiplos valores, validação estrita
da gramática gRPC e redação de segredos (`use Redactable` + `#[Secret]` na tabela interna):

```php
use Bootgly\API\RPC\GRPC\Metadata;

$Metadata = (new Metadata)
   ->add('x-trace', 'span-1')
   ->add('x-trace', 'span-2')
   ->set('x-token-bin', "\xDE\xAD\xBE\xEF");

$Metadata->get('x-trace');       // 'span-1'
$Metadata->all('x-trace');       // ['span-1', 'span-2']
$Metadata->export();             // ['x-trace' => ['span-1', 'span-2'], 'x-token-bin' => '3q2+7w']

$Decoded = Metadata::import(['x-token-bin' => '3q2+7w==']); // aceita base64 com ou sem padding
$Decoded->get('x-token-bin');    // "\xDE\xAD\xBE\xEF"
```

- As chaves devem casar com `[0-9a-z_.-]+`, nunca começar com `:`, e metadata de aplicação recusa
  chaves reservadas `grpc-*` (passe `reserved: true` em `Metadata::import()` apenas ao fazer
  parse de protocolo).
- Valores ASCII aceitam US-ASCII imprimível (`0x20`–`0x7E`) sem espaços no início ou no fim.
- Entradas binárias (`-bin`) guardam bytes crus em memória, emitem base64 RFC 4648 canônico sem
  padding no `export()` e aceitam base64 com padding, sem padding ou concatenado por vírgula por
  proxies no `import()`, rejeitando bits finais não canônicos e caracteres inválidos.

## Interprete e formate grpc-timeout

`Timeout` converte entre o header `grpc-timeout` (`1..8` dígitos + unidade `H`, `M`, `S`, `m`,
`u`, `n`) e nanossegundos inteiros sem deriva de ponto flutuante:

```php
use Bootgly\API\RPC\GRPC\Timeout;

Timeout::parse('500m');          // 500_000_000 (ns)
Timeout::parse('2S');            // 2_000_000_000 (ns)
Timeout::parse('99999999H');     // PHP_INT_MAX (saturado, sem overflow)
Timeout::parse('-5S');           // null (gramática inválida)

Timeout::format(1_500_000_000);  // '1500000u' (unidade mais fina <= 8 dígitos, arredondada para cima)
Timeout::format(0);              // '0n'
```

## Enquadre mensagens com Wire

`Wire` codifica e decodifica frames gRPC Length-Prefixed-Message de 5 bytes
(`1 byte flag de compressão || 4 bytes uint32be tamanho || payload`). Frames sem compressão não
exigem nenhuma extensão PHP; a compressão `gzip` opcional usa fatias incrementais de
`inflate_init()`/`inflate_add()` com tetos rígidos de bytes de saída, membros concatenados
(máximo `16`) e sobrecarga de descompressão para barrar bombas de descompressão:

```php
use Bootgly\API\RPC\GRPC\Wire;

// Pack / unpack unário em buffer
$frame = Wire::pack($protobufBytes, compressed: false, maxSize: Wire::DEFAULT_MAX_SIZE);
$decoded = Wire::unpack($frame, maxSize: Wire::DEFAULT_MAX_SIZE);

// Extração incremental em stream com cursor O(N) amortizado
$buffer = $frame1 . $frame2;
$offset = 0;
while (($payload = Wire::extract($buffer, encoding: 'gzip', offset: $offset)) !== null) {
   // processar $payload
}
```

## Protocolo de Health Checking (grpc.health.v1.Health)

`Health` acompanha os `Statuses` por serviço (`''` = saúde geral do servidor) e notifica watchers
ativos nas transições. `GRPC::serve($Health)` o transforma em um `Service` padrão expondo `Check`
(unário) e `Watch` (server-streaming por push):

```php
use Bootgly\API\RPC\GRPC;
use Bootgly\API\RPC\GRPC\Health;
use Bootgly\API\RPC\GRPC\Health\CheckResponse\Statuses;

$Health = new Health(Statuses::Serving);
$Health->set('greeter.v1.Greeter', Statuses::Serving);

$HealthService = GRPC::serve($Health); // /grpc.health.v1.Health/Check e /Watch

// Mais tarde, durante o drain:
$Health->set('greeter.v1.Greeter', Statuses::NotServing);
```

- `Check` retorna `CheckResponse` com o status atual do serviço, ou lança
  `Status(Codes::NotFound)` quando o serviço não está registrado.
- `Watch` emite imediatamente o status atual (ou `Statuses::ServiceUnknown` se não registrado) e
  envia atualizações a cada transição, retornando uma `Closure` de cancelamento de inscrição.

## Referência

### GRPC

`Bootgly\API\RPC\GRPC` reúne constantes do protocolo e constrói descritores de serviços padrão.

| Constante | Valor | Significado |
|---|---|---|
| `GRPC::CONTENT_TYPE` | `'application/grpc'` | Media type base gRPC sobre HTTP/2. |
| `GRPC::DEFAULT_MAX_SIZE` | `4_194_304` | Tamanho máximo padrão de payload de mensagem (4 MiB). |
| `GRPC::HEALTH_SERVICE` | `'grpc.health.v1.Health'` | Nome oficial do serviço gRPC Health Checking. |

```php
public static function serve (Health $Health): Service
```

Constrói um descritor `Service` para `grpc.health.v1.Health` vinculando `Check` (`Calls::Unary`)
e `Watch` (`Calls::ServerStream`, seguindo o contrato de inscrição
`(CheckRequest, Closure $Emit): Closure`).

### Calls

```php
enum Calls: string
```

Cardinalidades RPC canônicas: `Unary` (`'unary'`), `ServerStream` (`'server_stream'`),
`ClientStream` (`'client_stream'`), `BidiStream` (`'bidi_stream'`).

### Codes

```php
enum Codes: int
```

Todos os 17 códigos de status gRPC canônicos: `Ok` (`0`), `Cancelled` (`1`), `Unknown` (`2`),
`InvalidArgument` (`3`), `DeadlineExceeded` (`4`), `NotFound` (`5`), `AlreadyExists` (`6`),
`PermissionDenied` (`7`), `ResourceExhausted` (`8`), `FailedPrecondition` (`9`), `Aborted`
(`10`), `OutOfRange` (`11`), `Unimplemented` (`12`), `Internal` (`13`), `Unavailable` (`14`),
`DataLoss` (`15`), `Unauthenticated` (`16`).

```php
public static function parse (string $raw): null|self
```

Interpreta estritamente `'0'`..`'16'` em um caso de `Codes`; rejeita espaços, sinais, zeros à
esquerda e valores fora da faixa retornando `null`.

```php
public static function map (int $httpStatus): self
```

Mapeia um código HTTP para o código gRPC de fallback oficial quando `grpc-status` está ausente
(`400` → `Internal`, `401` → `Unauthenticated`, `403` → `PermissionDenied`, `404` →
`Unimplemented`, `429`/`502`/`503`/`504` → `Unavailable`, demais → `Unknown`).

### Status

`Bootgly\API\RPC\GRPC\Status` estende `RuntimeException`. Propriedades públicas readonly:
`Codes $Code`, `string $detail`, `Metadata $Trailers`.

```php
public function __construct (Codes $Code = Codes::Ok, string $detail = '', null|Metadata $Trailers = null, null|Throwable $Previous = null)
```

Cria um resultado/exceção de status gRPC (`getCode()` é `$Code->value`, `getMessage()` é
`$detail` ou `$Code->name` quando `$detail` está vazio).

```php
public static function encode (string $message): string
```

Aplica percent-encoding a `$message` para o header HTTP/2 `grpc-message`, escapando controles,
`%`, bytes não-ASCII e espaços ASCII nas bordas (`%20`).

```php
public static function decode (string $encoded): string
```

Decodifica um valor `grpc-message` da wire, preservando `+` literal e sequências `%` malformadas
sem lançar exceção.

```php
public function export (): array
```

Exporta os trailers de wire (`grpc-status`, `grpc-message` opcional e trailing metadata
customizado; headers de status sempre prevalecem sobre chaves de metadata).

```php
public static function import (array $trailers, int $httpStatus = 200): self
```

Converte trailers de wire (ou headers Trailers-Only / de proxy) em `Status`, recorrendo a
`Codes::map($httpStatus)` quando `grpc-status` está ausente. Marcado com `#[SensitiveParameter]`.

### Metadata

`Bootgly\API\RPC\GRPC\Metadata` (`use Redactable`). Propriedades virtuais públicas: `int $count`,
`bool $empty`.

```php
public function __construct (array $entries = [])
```

Cria um contêiner a partir de entradas `key => string` ou `key => list<string>`. Lança
`InvalidArgumentException` em chaves ou valores inválidos. Marcado com `#[SensitiveParameter]`.

```php
public function add (string $key, string $value): static
```

Anexa um valor ASCII decodificado ou bytes `-bin` crus sob `$key`.

```php
public function set (string $key, string $value): static
```

Substitui todos os valores de `$key` por um único valor decodificado.

```php
public function get (string $key): null|string
```

Retorna o primeiro valor decodificado de `$key`, ou `null` se ausente.

```php
public function all (null|string $key = null): array
```

Retorna todos os valores decodificados de `$key`, ou o mapa completo
`array<string,array<int,string>>` quando `$key` é `null`.

```php
public function delete (string $key): static
```

Remove todos os valores armazenados sob `$key`.

```php
public function export (): array
```

Exporta headers prontos para a wire, codificando valores `-bin` em base64 RFC 4648 sem padding.
Chaves de valor único exportam como `string`; chaves multivaloradas exportam como
`array<int,string>`.

```php
public static function import (array $headers, bool $reserved = false): self
```

Converte headers de wire em uma instância `Metadata` validada, decodificando valores base64 `-bin`
com padding, sem padding ou unidos por vírgula. Passe `$reserved = true` para permitir chaves
`grpc-*`.

### Timeout

`Bootgly\API\RPC\GRPC\Timeout`. Constante: `Timeout::MAX_VALUE = 99_999_999`.

```php
public static function parse (string $header): null|int
```

Converte uma string `grpc-timeout` (`1..8` dígitos + `H`/`M`/`S`/`m`/`u`/`n`) em nanossegundos,
saturando em `PHP_INT_MAX` em caso de overflow ou retornando `null` em gramática inválida.

```php
public static function format (int $nanoseconds): string
```

Formata nanossegundos na string `grpc-timeout` mais fina de até 8 dígitos com divisão teto para
nunca encurtar prazos (`<= 0` retorna `'0n'`).

### Wire

`Bootgly\API\RPC\GRPC\Wire`. Constantes: `DEFAULT_MAX_SIZE` (`4_194_304`), `HEADER_SIZE` (`5`),
`CONTENT_TYPE` (`'application/grpc'`), `ENCODING_IDENTITY` (`'identity'`), `ENCODING_GZIP`
(`'gzip'`).

```php
public static function pack (string $payload, bool $compressed = false, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null): string
```

Empacota um payload serializado em um frame LPM de 5 bytes, aplicando `$maxSize` tanto no tamanho
descomprimido quanto no comprimido. Lança `InvalidArgumentException` em `$maxSize` negativo e
`Status` (`ResourceExhausted`, `Unimplemented`, `Internal`) em violações de limite ou codec.

```php
public static function unpack (string $frame, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null): string
```

Desempacota um frame LPM completo e descomprime payloads gzip limitados quando `flag === 1`.
Lança `Status` em truncamento, flag inválida, estouro de tamanho ou compressão não
suportada/corrompida.

```php
public static function extract (string &$buffer, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null, null|int &$offset = null): null|string
```

Extrai incrementalmente um frame LPM completo de `$buffer`, retornando `null` quando incompleto e
falhando rápido em flag inválida ou tamanho declarado acima do limite. Passe `$offset = 0` para
leitura por cursor em `O(N)` amortizado sem fatiar a string a cada frame.

```php
public static function accept (string $contentType): bool
```

Retorna `true` quando `$contentType` é `application/grpc` ou `application/grpc+<subtype>`
(insensível a maiúsculas/minúsculas, parâmetros `; ...` opcionais).

### Method

`Bootgly\API\RPC\GRPC\Method`. Propriedades públicas readonly: `string $name`, `Calls $Call`,
`string $request`, `string $response`, `Closure $Handler`, `null|int $maxReceiveSize`,
`null|int $maxSendSize`.

```php
public function __construct (string $name, Calls $Call, string $request, string $response, Closure $Handler, null|int $maxReceiveSize = null, null|int $maxSendSize = null)
```

Constrói um descritor imutável de método RPC, validando `$name`, subclasses concretas de
`Message` e limites de tamanho não negativos.

### Service

`Bootgly\API\RPC\GRPC\Service`. Propriedade pública readonly `$name`; propriedades públicas
`private(set)` `$Methods` e `$Routes`.

```php
public function __construct (string $name)
```

Cria um descritor de serviço para um nome Protobuf separado por pontos válido.

```php
public function add (Method $Method): static
```

Registra um `Method` e pré-calcula sua rota `/{$this->name}/{$Method->name}`. Lança
`InvalidArgumentException` em nomes de método duplicados.

```php
public function bind (string $name, Calls $Call, string $request, string $response, Closure $Handler, null|int $maxReceiveSize = null, null|int $maxSendSize = null): static
```

Constrói e registra um `Method` de forma fluente neste serviço.

```php
public function resolve (string $method): null|Method
```

Busca um método pelo nome não qualificado.

```php
public function match (string $path): null|Method
```

Busca um método em `O(1)` pelo `:path` HTTP/2 completo (`/{service}/{method}`).

### Health

`Bootgly\API\RPC\GRPC\Health` acompanhada das mensagens Protobuf `Health\CheckRequest`
(`public string $service = ''`), `Health\CheckResponse`
(`public Statuses $status = Statuses::Unknown`) e do enum `Health\CheckResponse\Statuses`
(`Unknown = 0`, `Serving = 1`, `NotServing = 2`, `ServiceUnknown = 3`).

```php
public function __construct (null|Statuses $Overall = Statuses::Serving)
```

Cria um registro de saúde, opcionalmente definindo a saúde geral do servidor (`''`). Rejeita
`Statuses::ServiceUnknown` com `InvalidArgumentException`.

```php
public function set (string $service, Statuses $Status): static
```

Define o status de `$service` (`''` para saúde geral do servidor) e notifica watchers quando o
status muda. Rejeita `Statuses::ServiceUnknown`.

```php
public function clear (string $service): static
```

Remove `$service` do registro e notifica seus watchers com `Statuses::ServiceUnknown`.

```php
public function query (string $service): null|Statuses
```

Retorna o status atual de `$service`, ou `null` quando não registrado.

```php
public function subscribe (string $service, Closure $Listener): int
```

Inscreve `Closure(Statuses): void` para futuras transições de `$service` e retorna um ID numérico
de assinante.

```php
public function unsubscribe (int $id): void
```

Remove um watcher pelo ID de assinante (idempotente).

```php
public function snapshot (): array
```

Retorna um snapshot por valor (`array<string,Statuses>`) de todos os status de serviços
registrados.

## Próximas referências

- **[Guia de gRPC](/guide/grpc/overview/)** — geração `.proto`, servidor `Router\GRPC` e cliente multiplexado `RPC_Client_CLI`.
- **[Protobuf](/manual/ABI/Data/Protobuf/overview/)** — codec binário proto3 em PHP puro e compilador de schemas.
- **[JSON-RPC](/manual/API/RPC/JSON/overview/)** — dispatcher JSON-RPC 2.0 independente de transporte na mesma camada.
