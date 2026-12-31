# Protobuf

`Bootgly\ABI\Data\Protobuf` é o codec binário Protocol Buffers (proto3) e compilador `.proto` em
PHP puro do Bootgly. Defina mensagens com atributos PHP (`#[Field]`, `#[Map]`, `#[OneOf]`) ou
gere-as a partir de arquivos `.proto` via `ABI\Data\Protobuf\Proto::compile()`, e então codifique
e decodifique payloads binários determinísticos com zero dependências Composer e zero extensões
opcionais do PHP (`ext-bcmath`, `ext-gmp` e `ext-mbstring` não são necessárias).

## Defina uma mensagem proto3 e codifique/decodifique bytes

Estenda `Bootgly\ABI\Data\Protobuf\Message` e anote propriedades públicas graváveis de instância:

```php
use Bootgly\ABI\Data\Protobuf;
use Bootgly\ABI\Data\Protobuf\Field;
use Bootgly\ABI\Data\Protobuf\Field\Types;
use Bootgly\ABI\Data\Protobuf\Map;
use Bootgly\ABI\Data\Protobuf\Message;
use Bootgly\ABI\Data\Protobuf\OneOf;

enum Role: int
{
   case Unspecified = 0;
   case Member = 1;
   case Admin = 2;
}

final class User extends Message
{
   #[Field(1, Types::Uint64)]
   public int|string $id = 0;

   #[Field(2, Types::String)]
   public string $name = '';

   #[Field(3, Types::Enum, class: Role::class)]
   public int|Role $role = Role::Unspecified;

   #[Field(4, Types::String, optional: true)]
   public null|string $nickname = null;

   /** @var array<int,string> */
   #[Field(5, Types::String, repeated: true)]
   public array $tags = [];

   /** @var array<string,int> */
   #[Map(6, Types::String, Types::Int64)]
   public array $counters = [];

   #[Field(7, Types::String)]
   #[OneOf('contact')]
   public null|string $email = null;

   #[Field(8, Types::String)]
   #[OneOf('contact')]
   public null|string $phone = null;
}

$User = new User;
$User->id = '18446744073709551615'; // 2^64 - 1 sem ext-bcmath ou ext-gmp
$User->name = 'Ada';
$User->role = Role::Admin;
$User->nickname = '';               // optional explícito: serializado mesmo vazio
$User->tags = ['core', 'grpc'];
$User->counters = ['logins' => 42];
$User->email = 'ada@example.com';

$wire = Protobuf::encode($User);
$Decoded = Protobuf::decode($wire, User::class);
```

A reflexão executa uma única vez por classe dentro de `Schema::compile()` e fica em cache
estático com tags binárias pré-calculadas, tabelas rápidas de 1 byte (`#1..#15`) e ordem
crescente de número de campo para alta vazão em regime contínuo.

## Semântica de presença proto3

- **Campos singulares de presença implícita** omitem bytes na wire quando iguais ao valor padrão
  proto3 (`0`, `+0.0`, `''`, `false`, enum `0` ou `'0'` em `uint64`/`fixed64`). O valor IEEE-754
  `-0.0` carrega um bit de sinal não zero e **é** serializado, mantendo compatibilidade com
  `google.golang.org/protobuf`.
- **Campos `optional` explícitos, membros `#[OneOf]` e submensagens singulares (`Types::Message`)**
  precisam ser anuláveis e ter padrão `null`. `null` indica ausente (omitido na wire), enquanto
  qualquer valor não nulo — inclusive `0`, `0.0`, `''`, `false` ou uma submensagem vazia — é
  ativamente serializado.
- **Grupos `#[OneOf]` mutuamente exclusivos:** Preencher mais de uma propriedade não nula no
  mesmo grupo `#[OneOf]` falha em `encode()` com `Failure(Kinds::InvalidValue)`. Em `decode()`,
  uma ocorrência posterior limpa os irmãos anteriores para `null`, enquanto ocorrências
  consecutivas do mesmo campo de submensagem fazem merge.

## Inteiros sem sinal de 64 bits em PHP puro (uint64 e fixed64)

Inteiros em PHP são de 64 bits com sinal (`0..9223372036854775807`). `Unsigned` cobre todo o
domínio sem sinal de 64 bits (`0..18446744073709551615`) em aritmética inteira nativa `O(1)`,
sem `ext-bcmath` nem `ext-gmp`:

- Valores em `0..PHP_INT_MAX` (`0..9223372036854775807`) permanecem `int` nativo.
- Valores em `9223372036854775808..18446744073709551615` (`2^63..2^64 - 1`) usam strings decimais
  ASCII canônicas sem sinal (sem zeros à esquerda, sinais ou espaços).
- Propriedades anotadas com `Types::Uint64` ou `Types::Fixed64` devem aceitar `int|string`.

```php
use Bootgly\ABI\Data\Protobuf\Unsigned;

$bits = Unsigned::encode('18446744073709551615'); // -1 (bits crus em complemento de dois de 64 bits)
Unsigned::decode($bits);                          // '18446744073709551615'
Unsigned::compare(10, '9223372036854775808');     // -1
```

## Campos repetidos, mapas, enums abertos e campos desconhecidos

- **Campos repetidos empacotados e desempacotados:** Escalares empacotáveis usam `packed: true`
  por padrão (passe `packed: false` para emitir registros desempacotados). A decodificação sempre
  aceita blocos empacotados, desempacotados e intercalados.
- **Mapas determinísticos:** `#[Map]` suporta todos os 12 tipos legais de chave do proto3
  (`Int32`, `Int64`, `Uint32`, `Uint64`, `Sint32`, `Sint64`, `Fixed32`, `Fixed64`, `Sfixed32`,
  `Sfixed64`, `Bool` como chaves PHP `0`/`1`, e `String`). `encode()` emite campos em ordem
  crescente de número e ordena chaves de mapa de forma canônica — paridade byte a byte com
  `proto.MarshalOptions{Deterministic: true}` do Go.
- **Enums abertos vs. estritos:** Vincule um enum com backing `int` via
  `#[Field(..., Types::Enum, class: Role::class)]`:
  - `public int|Role $role = Role::Unspecified;` é **aberto** (padrão proto3) e preserva inteiros
    desconhecidos da wire como `int` puro.
  - `public Role $role = Role::Unspecified;` é **estrito** e falha fechado com
    `Failure(Kinds::InvalidValue)` em inteiros desconhecidos da wire.
  - Omitir `class:` decodifica valores `int` puros.
- **Preservação sem perdas de campos desconhecidos:** Campos não declarados e campos declarados
  recebidos com wire type inesperado são capturados na ordem da wire em `Message::$Unknowns`
  (`array<int,Unknown>`) e reemitidos literalmente ao final de `Protobuf::encode()`.

## Proteção contra entradas hostis e limites de recursos

Toda falha de schema, codificação ou decodificação lança `Bootgly\ABI\Data\Protobuf\Failure` com
uma classificação estruturada `Failure\Kinds`:

```php
use Bootgly\ABI\Data\Protobuf;
use Bootgly\ABI\Data\Protobuf\Failure;
use Bootgly\ABI\Data\Protobuf\Failure\Kinds;

try {
   $User = Protobuf::decode(
      bytes: $wire,
      class: User::class,
      maxSize: 65_536,     // padrão: 4 MiB
      maxDepth: 16,        // padrão: 64 (também captura grafos cíclicos no encode)
      maxElements: 10_000, // padrão: 100_000 (neutraliza bombas de bool empacotados)
   );
}
catch (Failure $Failure) {
   match ($Failure->Kind) {
      Kinds::SizeExceeded,
      Kinds::DepthExceeded,
      Kinds::ElementsExceeded => handleLimit($Failure),
      default => handleMalformed($Failure),
   };
}
```

- Validação estrita de UTF-8 em campos `string` tanto no encode quanto no decode.
- Limite de varints em 10 bytes / 64 bits sem sinal (rejeitando o 10º byte `> 0x01`).
- Validação de prefixos de tamanho antes de alocar buffers e recusa de grupos proto2 (wire types
  `3`/`4`) e wire types inválidos (`6`/`7`).

## Parser, resolvedor e gerador programático .proto (Proto)

`Bootgly\ABI\Data\Protobuf\Proto` faz parse de schemas proto3, resolve imports transitivos via
uma `Closure(string): string` fornecida pelo chamador (zero I/O de filesystem em `ABI`) e emite
arquivos PHP determinísticos, limpos no `bootgly lint check` e no PHPStan Level 9 (mensagens,
enums, descritores `Service` gRPC e stubs `RPC_Client_CLI` tipados). Em projetos Bootgly, use
`php bootgly project <Name> proto generate` ou `php bootgly project <Name> proto check` (veja
**[Projetos](/manual/Bootgly/essential/projects/overview/#project-proto)**), ou chame `Proto`
diretamente em PHP:

```php
use Bootgly\ABI\Data\Protobuf\Proto;

$source = <<<'PROTO'
syntax = "proto3";
package greeter.v1;

message HelloRequest {
   string name = 1;
}
message HelloReply {
   string message = 1;
}
service Greeter {
   rpc SayHello (HelloRequest) returns (HelloReply);
}
PROTO;

$files = Proto::compile(
   source: $source,
   name: 'greeter.proto',
   Load: static fn (string $import): string => $imports[$import] ?? throw new RuntimeException($import),
   namespace: 'App\\GRPC\\Greeter',
);
// ['App/GRPC/Greeter/Greeter.php' => '<?php ...', 'App/GRPC/Greeter/GreeterClient.php' => ...]
```

Veja o **[guia de gRPC](/guide/grpc/overview/#defina-um-schema-proto-e-gere-código-php)** para um
exemplo completo conectando os descritores `Service` e os stubs `RPC_Client_CLI` gerados em um
servidor e cliente reais.

## Referência

### Protobuf

Fachada `Bootgly\ABI\Data\Protobuf` que delega diretamente para `Wire`. Constantes:
`MAX_SIZE = 4_194_304`, `MAX_DEPTH = 64`, `MAX_ELEMENTS = 100_000`.

```php
public static function encode (Message $Message, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH): string
```

Serializa `$Message` de forma determinística em ordem crescente de número de campo e chaves de
mapa ordenadas canonicamente. Lança `Failure` em violações de schema/valor, UTF-8 inválido,
ciclos ou limites excedidos. Marcado com `#[SensitiveParameter]`.

```php
public static function decode (string $bytes, string $class, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH, int $maxElements = self::MAX_ELEMENTS): Message
```

Decodifica `$bytes` na subclasse concreta `Message` `$class`, aplicando limites de tamanho,
profundidade e contagem total de elementos decodificados. Lança `Failure` em entrada malformada
ou limites excedidos. Marcado com `#[SensitiveParameter]`.

### Message e Message\Unknown

`Bootgly\ABI\Data\Protobuf\Message` (classe base abstrata) declara:

```php
public array $Unknowns = [];
```

Captura campos desconhecidos (e números de campo conhecidos recebidos com wire type inesperado)
como `array<int,Unknown>` na ordem da wire para re-codificação sem perdas.

`Bootgly\ABI\Data\Protobuf\Message\Unknown` expõe propriedades `public private(set)`
`int $number`, `int $wire` (`0`, `1`, `2` ou `5`) e `int|string $value`:

```php
public function __construct (int $number, int $wire, int|string $value)
```

Valida o número do campo (`1..536870911`), o wire type e o formato do valor (`int` para varint
`0`, `string` de 8 bytes para `1`, `string` para `2`, `string` de 4 bytes para `5`).

### Field e Field\Types

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\Field`. Constantes:
`MAX_NUMBER = 536_870_911`, `RESERVED_MIN = 19_000`, `RESERVED_MAX = 19_999`. Propriedades
`public private(set)`: `$number`, `$Type`, `$repeated`, `$optional`, `$class`, `$packed`.

```php
public function __construct (int $number, Types $Type, bool $repeated = false, bool $optional = false, null|string $class = null, bool $packed = true)
```

Declara um campo proto3. Lança `Failure(Kinds::InvalidSchema)` em números fora da faixa ou
reservados, ou quando `$repeated` e `$optional` são ambos `true`.

`Bootgly\ABI\Data\Protobuf\Field\Types` (`enum Types: string`) define todos os 17 tipos proto3:
`Double`, `Float`, `Int64`, `Uint64`, `Int32`, `Fixed64`, `Fixed32`, `Bool`, `String`, `Bytes`,
`Uint32`, `Enum`, `Sfixed32`, `Sfixed64`, `Sint32`, `Sint64`, `Message`.

```php
public function identify (): int
```

Retorna o wire type proto3 (`0` varint, `1` 64 bits, `2` delimitado por tamanho, `5` 32 bits).

```php
public function pack (): bool
```

Retorna `true` para tipos repetidos empacotáveis (todos os escalares numéricos, `Bool`, `Enum`) e
`false` para `String`, `Bytes` e `Message`.

```php
public function index (): bool
```

Retorna `true` quando o tipo é uma chave válida de `map` proto3 (inteiros, `Bool`, `String`).

### Map e OneOf

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\Map`. Propriedades
`public private(set)`: `int $number`, `Types $Key`, `Types $Value`, `null|string $class`.

```php
public function __construct (int $number, Types $Key, Types $Value, null|string $class = null)
```

Declara uma propriedade proto3 `map<K, V>` (deve aceitar `array` e ter padrão `[]`). Lança
`Failure(Kinds::InvalidSchema)` quando `$Key->index()` é `false` ou `$number` está fora da faixa.

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\OneOf`. Propriedade
`public private(set)`: `string $group`.

```php
public function __construct (string $group)
```

Agrupa propriedades `#[Field]` anuláveis mutuamente exclusivas em um `oneof` proto3. Lança
`Failure(Kinds::InvalidSchema)` quando `$group` é vazio.

### Schema e Wire (`@internal`)

`Bootgly\ABI\Data\Protobuf\Schema` e `Bootgly\ABI\Data\Protobuf\Wire` são classes internas
(`@internal`) que sustentam a fachada pública `Protobuf` (`Protobuf::encode()` /
`Protobuf::decode()`).

`Bootgly\ABI\Data\Protobuf\Schema` mantém cache estático dos descritores compilados por classe de
mensagem (propriedades `public private(set)`: `$class`, `$Entries`, `$Groups`, `$simple`,
`$scalarUpperBound`, `$FastTags`, `$RunTags`, `$PackTags`):

```php
public static function compile (string $class): self
```

Inspeciona `$class` uma única vez, valida todas as invariantes proto3 (construtor sem argumentos
obrigatórios, propriedades públicas graváveis, padrões, tipos, faixa int32 de enums, ausência de
números duplicados) e retorna o `Schema` em cache.

`Bootgly\ABI\Data\Protobuf\Wire` expõe o codec de baixo nível por trás de `Protobuf` (`MAX_SIZE`,
`MAX_DEPTH`, `MAX_ELEMENTS`):

```php
public static function encode (Message $Message, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH): string
```

```php
public static function decode (string $bytes, string $class, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH, int $maxElements = self::MAX_ELEMENTS): Message
```

Codifica e decodifica mensagens diretamente usando o cache quente de `Schema`.

### Unsigned

`Bootgly\ABI\Data\Protobuf\Unsigned`. Constante: `Unsigned::MAX = '18446744073709551615'`.

```php
public static function decode (int $bits): int|string
```

Converte bits crus de 64 bits em complemento de dois para `int` nativo (`0..PHP_INT_MAX`) ou
string decimal canônica sem sinal (`2^63..2^64 - 1`).

```php
public static function encode (int|string $value): int
```

Converte um `int` não negativo ou string decimal canônica sem sinal para seus bits crus de 64
bits. Lança `Failure` (`Kinds::IntegerOverflow` ou `Kinds::InvalidValue`) em negativos, zeros à
esquerda, sinais, espaços ou valores `> 2^64 - 1`.

```php
public static function compare (int|string $left, int|string $right): int
```

Compara numericamente dois valores de 64 bits sem sinal `int|string` (`-1`, `0` ou `1`).

### Failure e Failure\Kinds

`Bootgly\ABI\Data\Protobuf\Failure` estende `RuntimeException` com `public private(set) Kinds $Kind`.

```php
public function __construct (Kinds $Kind, string $message, int $code = 0, null|Throwable $Previous = null)
```

Casos de `Failure\Kinds` (`enum Kinds: string`): `Truncated`, `OverlongVarint`,
`InvalidFieldNumber`, `UnsupportedWireType`, `WireTypeMismatch`, `InvalidUTF8`,
`IntegerOverflow`, `InvalidValue`, `SizeExceeded`, `DepthExceeded`, `ElementsExceeded`,
`InvalidSchema`, `InvalidLength`, `InvalidPacked`.

### Proto e Proto\Fault

Constantes de `Bootgly\ABI\Data\Protobuf\Proto`: `MAX_BYTES = 1_048_576`, `MAX_DEPTH = 64`,
`MAX_IMPORTS = 128`, `MAX_TOKENS = 262_143`.

```php
public static function parse (string $source, string $name = 'schema.proto', int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxTokens = self::MAX_TOKENS): Document
```

Faz parse de uma string proto3 em um `Proto\AST\Document` imutável. Recusa `proto2` e editions
com `Proto\Fault(Kinds::UnsupportedProto2)`.

```php
public static function resolve (string $entry, Closure $Load, int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxImports = self::MAX_IMPORTS, int $maxTokens = self::MAX_TOKENS): array
```

Carrega, faz parse, resolve símbolos e valida `$entry` e todos os seus imports transitivos via
`$Load(string $relativePath): string`, retornando `array<string,Document>` em ordem topológica
(dependências primeiro, entrada por último).

```php
public static function generate (array $Documents, null|string $namespace = null): array
```

Gera arquivos PHP determinísticos e conformes ao linter (`array<string,string>` mapeando caminhos
`.php` relativos seguros para código-fonte) para mensagens, enums, descritores `Service` gRPC e
stubs `<Service>Client` tipados. Precedência de namespace: `$namespace` →
`option php_namespace` → `package` em PascalCase → global.

```php
public static function compile (string $source, string $name = 'schema.proto', null|Closure $Load = null, null|string $namespace = null, int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxImports = self::MAX_IMPORTS, int $maxTokens = self::MAX_TOKENS): array
```

Pipeline de conveniência em uma chamada executando `resolve()` e `generate()` sobre uma string
`$source` em memória e um callback `$Load` opcional.

`Bootgly\ABI\Data\Protobuf\Proto\Fault` estende `RuntimeException` com propriedades públicas
readonly `Fault\Kinds $Kind`, `string $source`, `int $sourceLine`, `int $column`,
`string $detail`. Casos de `Fault\Kinds`: `Syntax`, `UnsupportedProto2`, `SizeExceeded`,
`DepthExceeded`, `LimitExceeded`, `ImportLimit`, `ImportNotFound`, `CircularImport`,
`PathEscape`, `DuplicateSymbol`, `UnresolvedType`, `InvalidField`, `InvalidEnum`,
`InvalidOption`, `InvalidIdentifier`, `InvalidCodegen`.

## Próximas referências

- **[Guia de gRPC](/guide/grpc/overview/)** — geração de código `.proto` (`Proto`), roteamento de servidor gRPC e cliente HTTP/2 multiplexado.
- **[Manual de gRPC core](/manual/API/RPC/GRPC/overview/)** — status, metadata, enquadramento wire e health checking independentes de transporte.
- **[Manual de JSON](/manual/ABI/Data/JSON/overview/)** — JSON canônico RFC 8785 e Merge Patch RFC 7396 em `ABI\Data`.
