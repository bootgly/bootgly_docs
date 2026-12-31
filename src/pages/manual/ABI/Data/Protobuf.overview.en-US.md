# Protobuf

`Bootgly\ABI\Data\Protobuf` is Bootgly's pure-PHP Protocol Buffers (proto3) wire-format codec and
`.proto` schema compiler. Define messages with PHP attributes (`#[Field]`, `#[Map]`, `#[OneOf]`)
or generate them from `.proto` files via `ABI\Data\Protobuf\Proto::compile()`, then encode and
decode deterministic binary wire payloads with zero Composer dependencies and zero optional PHP
extensions (`ext-bcmath`, `ext-gmp`, and `ext-mbstring` are not required).

## Define a proto3 message and encode/decode bytes

Extend `Bootgly\ABI\Data\Protobuf\Message` and annotate public writable instance properties:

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
$User->id = '18446744073709551615'; // 2^64 - 1 without ext-bcmath or ext-gmp
$User->name = 'Ada';
$User->role = Role::Admin;
$User->nickname = '';               // explicit optional: serialized even though empty
$User->tags = ['core', 'grpc'];
$User->counters = ['logins' => 42];
$User->email = 'ada@example.com';

$wire = Protobuf::encode($User);
$Decoded = Protobuf::decode($wire, User::class);
```

Reflection runs once per message class inside `Schema::compile()` and is cached statically with
precomputed wire tags, 1-byte fast tag lookup tables (`#1..#15`), and ascending field-number
order for fast steady-state serialization.

## Proto3 presence semantics

- **Implicit-presence singular fields** omit wire bytes when equal to their proto3 zero default
  (`0`, `+0.0`, `''`, `false`, enum value `0`, or `'0'` for `uint64`/`fixed64`). IEEE-754 `-0.0`
  carries a non-zero sign bit and **is** serialized, matching official `google.golang.org/protobuf`
  semantics.
- **Explicit `optional` fields, `#[OneOf]` members, and singular submessages (`Types::Message`)**
  must be nullable and default to `null`. `null` means unset (omitted on the wire), while any
  non-null value — including `0`, `0.0`, `''`, `false`, or an empty submessage — is actively
  serialized.
- **Mutually exclusive `#[OneOf]` groups:** Setting more than one non-null property in the same
  `#[OneOf]` group fails `encode()` with `Failure(Kinds::InvalidValue)`. On `decode()`, a later
  occurrence clears earlier siblings back to `null`, while consecutive occurrences of the same
  submessage field merge.

## Pure-PHP 64-bit unsigned integers (uint64 and fixed64)

PHP integers are signed 64-bit (`0..9223372036854775807`). `Unsigned` represents the full
64-bit unsigned domain (`0..18446744073709551615`) in `O(1)` native integer arithmetic with no
`ext-bcmath` or `ext-gmp`:

- Values in `0..PHP_INT_MAX` (`0..9223372036854775807`) stay native PHP `int`.
- Values in `9223372036854775808..18446744073709551615` (`2^63..2^64 - 1`) use canonical unsigned
  ASCII decimal strings (no leading zeros, signs, or whitespace).
- Properties annotated with `Types::Uint64` or `Types::Fixed64` must accept `int|string`.

```php
use Bootgly\ABI\Data\Protobuf\Unsigned;

$bits = Unsigned::encode('18446744073709551615'); // -1 (raw 64-bit two's-complement bits)
Unsigned::decode($bits);                          // '18446744073709551615'
Unsigned::compare(10, '9223372036854775808');     // -1
```

## Repeated fields, maps, open enums, and unknown fields

- **Packed and unpacked repeated fields:** Packable repeated scalars default to `packed: true`
  (set `packed: false` to emit unpacked records). Decoding always accepts packed, unpacked, and
  interleaved chunks.
- **Deterministic maps:** `#[Map]` supports all 12 proto3 legal key types (`Int32`, `Int64`,
  `Uint32`, `Uint64`, `Sint32`, `Sint64`, `Fixed32`, `Fixed64`, `Sfixed32`, `Sfixed64`, `Bool` as
  PHP array keys `0`/`1`, and `String`). `encode()` emits fields in ascending field-number order
  and sorts map entries canonically by key — matching Go's
  `proto.MarshalOptions{Deterministic: true}` byte for byte.
- **Open vs. strict enums:** Bind an int-backed enum via `#[Field(..., Types::Enum, class: Role::class)]`:
  - `public int|Role $role = Role::Unspecified;` is **open** (proto3 default) and preserves
    unknown wire integers as raw `int`.
  - `public Role $role = Role::Unspecified;` is **strict** and fails closed with
    `Failure(Kinds::InvalidValue)` on unknown wire integers.
  - Omitting `class:` decodes raw `int` values.
- **Lossless unknown-field round-trip:** Undeclared wire fields and declared fields received with
  an unexpected wire type are captured in wire order inside `Message::$Unknowns`
  (`array<int,Unknown>`) and re-emitted verbatim at the end of `Protobuf::encode()`.

## Hostile-input defense and resource budgets

Every schema, encoding, or decoding error throws `Bootgly\ABI\Data\Protobuf\Failure` with a
machine-readable `Failure\Kinds` case:

```php
use Bootgly\ABI\Data\Protobuf;
use Bootgly\ABI\Data\Protobuf\Failure;
use Bootgly\ABI\Data\Protobuf\Failure\Kinds;

try {
   $User = Protobuf::decode(
      bytes: $wire,
      class: User::class,
      maxSize: 65_536,     // default: 4 MiB
      maxDepth: 16,        // default: 64 (also catches cyclic object graphs on encode)
      maxElements: 10_000, // default: 100_000 (neutralizes packed bool bombs)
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

- Enforces strict UTF-8 validation on `string` fields during both encode and decode.
- Caps varints at 10 bytes / 64 unsigned bits (rejecting a 10th byte `> 0x01`).
- Validates length prefixes before allocating buffers and refuses proto2 groups (wire types
  `3`/`4`) and invalid wire types (`6`/`7`).

## Programmatic .proto parser, resolver, and codegen (Proto)

`Bootgly\ABI\Data\Protobuf\Proto` parses proto3 schemas, resolves transitive imports via a
caller-provided `Closure(string): string` (zero filesystem I/O in `ABI`), and emits
deterministic, `bootgly lint check`-clean, PHPStan Level 9-clean PHP files (messages, enums,
gRPC `Service` descriptors, and typed `RPC_Client_CLI` stubs). For project workspaces, run
`php bootgly project <Name> proto generate` or `php bootgly project <Name> proto check` (see
**[Projects](/manual/Bootgly/essential/projects/overview/#project-proto)**), or invoke `Proto`
directly from PHP:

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

See the **[gRPC guide](/guide/grpc/overview/#define-a-proto-schema-and-generate-php-code)** for an
end-to-end example wiring generated `Service` descriptors and `RPC_Client_CLI` stubs into a live
server and client.

## Reference

### Protobuf

`Bootgly\ABI\Data\Protobuf` facade delegating directly to `Wire`. Constants:
`MAX_SIZE = 4_194_304`, `MAX_DEPTH = 64`, `MAX_ELEMENTS = 100_000`.

```php
public static function encode (Message $Message, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH): string
```

Serializes `$Message` deterministically in ascending field-number order with canonically sorted
map keys. Throws `Failure` on schema/value violations, UTF-8 errors, cycles, or exceeded bounds.
Marked `#[SensitiveParameter]`.

```php
public static function decode (string $bytes, string $class, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH, int $maxElements = self::MAX_ELEMENTS): Message
```

Decodes `$bytes` into concrete `Message` subclass `$class`, enforcing size, nesting depth, and
total decoded-element budgets. Throws `Failure` on malformed input or exceeded limits. Marked
`#[SensitiveParameter]`.

### Message and Message\Unknown

`Bootgly\ABI\Data\Protobuf\Message` (abstract base class) declares:

```php
public array $Unknowns = [];
```

Captures unknown wire fields (and known field numbers arriving with an unexpected wire type) as
`array<int,Unknown>` in wire order for lossless re-encoding.

`Bootgly\ABI\Data\Protobuf\Message\Unknown` carries `public private(set)` properties
`int $number`, `int $wire` (`0`, `1`, `2`, or `5`), and `int|string $value`:

```php
public function __construct (int $number, int $wire, int|string $value)
```

Validates the field number (`1..536870911`), wire type, and value shape (`int` for varint `0`,
8-byte `string` for `1`, `string` for `2`, 4-byte `string` for `5`).

### Field and Field\Types

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\Field`. Constants:
`MAX_NUMBER = 536_870_911`, `RESERVED_MIN = 19_000`, `RESERVED_MAX = 19_999`. Public
`private(set)` properties: `$number`, `$Type`, `$repeated`, `$optional`, `$class`, `$packed`.

```php
public function __construct (int $number, Types $Type, bool $repeated = false, bool $optional = false, null|string $class = null, bool $packed = true)
```

Declares a proto3 field. Throws `Failure(Kinds::InvalidSchema)` on out-of-range/reserved numbers
or when both `$repeated` and `$optional` are `true`.

`Bootgly\ABI\Data\Protobuf\Field\Types` (`enum Types: string`) defines all 17 proto3 field types:
`Double`, `Float`, `Int64`, `Uint64`, `Int32`, `Fixed64`, `Fixed32`, `Bool`, `String`, `Bytes`,
`Uint32`, `Enum`, `Sfixed32`, `Sfixed64`, `Sint32`, `Sint64`, `Message`.

```php
public function identify (): int
```

Returns the proto3 wire type (`0` varint, `1` 64-bit, `2` length-delimited, `5` 32-bit).

```php
public function pack (): bool
```

Returns `true` for packable repeated types (all numeric scalars, `Bool`, `Enum`) and `false` for
`String`, `Bytes`, and `Message`.

```php
public function index (): bool
```

Returns `true` when the type is a valid proto3 `map` key (integral types, `Bool`, `String`).

### Map and OneOf

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\Map`. Public `private(set)`
properties: `int $number`, `Types $Key`, `Types $Value`, `null|string $class`.

```php
public function __construct (int $number, Types $Key, Types $Value, null|string $class = null)
```

Declares a proto3 `map<K, V>` property (must accept `array` and default to `[]`). Throws
`Failure(Kinds::InvalidSchema)` when `$Key->index()` is `false` or `$number` is out of range.

`#[Attribute(Attribute::TARGET_PROPERTY)]` `Bootgly\ABI\Data\Protobuf\OneOf`. Public
`private(set)` property: `string $group`.

```php
public function __construct (string $group)
```

Groups mutually exclusive nullable `#[Field]` properties into one proto3 `oneof`. Throws
`Failure(Kinds::InvalidSchema)` when `$group` is empty.

### Schema and Wire (`@internal`)

`Bootgly\ABI\Data\Protobuf\Schema` and `Bootgly\ABI\Data\Protobuf\Wire` are `@internal` engine
classes backing the public `Protobuf` facade (`Protobuf::encode()` / `Protobuf::decode()`).

`Bootgly\ABI\Data\Protobuf\Schema` caches compiled reflection descriptors statically per message
class (public `private(set)` properties `$class`, `$Entries`, `$Groups`, `$simple`,
`$scalarUpperBound`, `$FastTags`, `$RunTags`, `$PackTags`):

```php
public static function compile (string $class): self
```

Inspects `$class` once, validates all proto3 schema invariants (zero-required-arg constructor,
writable public properties, defaults, types, enum int32 bounds, non-duplicate field numbers), and
returns the cached `Schema`.

`Bootgly\ABI\Data\Protobuf\Wire` exposes the low-level codec behind `Protobuf` (`MAX_SIZE`,
`MAX_DEPTH`, `MAX_ELEMENTS`):

```php
public static function encode (Message $Message, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH): string
```

```php
public static function decode (string $bytes, string $class, int $maxSize = self::MAX_SIZE, int $maxDepth = self::MAX_DEPTH, int $maxElements = self::MAX_ELEMENTS): Message
```

Encodes and decodes messages directly using the compiled `Schema` hot cache.

### Unsigned

`Bootgly\ABI\Data\Protobuf\Unsigned`. Constant: `Unsigned::MAX = '18446744073709551615'`.

```php
public static function decode (int $bits): int|string
```

Converts a raw 64-bit two's-complement bit pattern to native `int` (`0..PHP_INT_MAX`) or a
canonical unsigned decimal string (`2^63..2^64 - 1`).

```php
public static function encode (int|string $value): int
```

Converts a non-negative `int` or canonical unsigned decimal string to its raw 64-bit bit pattern.
Throws `Failure` (`Kinds::IntegerOverflow` or `Kinds::InvalidValue`) on negative values, leading
zeros, signs, whitespace, or values `> 2^64 - 1`.

```php
public static function compare (int|string $left, int|string $right): int
```

Compares two unsigned 64-bit `int|string` values numerically (`-1`, `0`, or `1`).

### Failure and Failure\Kinds

`Bootgly\ABI\Data\Protobuf\Failure` extends `RuntimeException` with `public private(set) Kinds $Kind`.

```php
public function __construct (Kinds $Kind, string $message, int $code = 0, null|Throwable $Previous = null)
```

`Failure\Kinds` (`enum Kinds: string`) cases: `Truncated`, `OverlongVarint`,
`InvalidFieldNumber`, `UnsupportedWireType`, `WireTypeMismatch`, `InvalidUTF8`,
`IntegerOverflow`, `InvalidValue`, `SizeExceeded`, `DepthExceeded`, `ElementsExceeded`,
`InvalidSchema`, `InvalidLength`, `InvalidPacked`.

### Proto and Proto\Fault

`Bootgly\ABI\Data\Protobuf\Proto` constants: `MAX_BYTES = 1_048_576`, `MAX_DEPTH = 64`,
`MAX_IMPORTS = 128`, `MAX_TOKENS = 262_143`.

```php
public static function parse (string $source, string $name = 'schema.proto', int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxTokens = self::MAX_TOKENS): Document
```

Parses one proto3 source string into an immutable `Proto\AST\Document`. Rejects `proto2` and
editions with `Proto\Fault(Kinds::UnsupportedProto2)`.

```php
public static function resolve (string $entry, Closure $Load, int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxImports = self::MAX_IMPORTS, int $maxTokens = self::MAX_TOKENS): array
```

Loads, parses, resolves symbols, and validates `$entry` plus all transitive imports via
`$Load(string $relativePath): string`, returning `array<string,Document>` in topological order
(dependencies first, entry last).

```php
public static function generate (array $Documents, null|string $namespace = null): array
```

Generates deterministic, lint-clean PHP files (`array<string,string>` mapping safe relative
`.php` paths to source code) for messages, enums, gRPC `Service` descriptors, and typed
`<Service>Client` stubs. Namespace precedence: `$namespace` override → `option php_namespace` →
PascalCase `package` → global.

```php
public static function compile (string $source, string $name = 'schema.proto', null|Closure $Load = null, null|string $namespace = null, int $maxBytes = self::MAX_BYTES, int $maxDepth = self::MAX_DEPTH, int $maxImports = self::MAX_IMPORTS, int $maxTokens = self::MAX_TOKENS): array
```

One-call convenience pipeline running `resolve()` and `generate()` over an in-memory `$source`
string and optional `$Load` callback.

`Bootgly\ABI\Data\Protobuf\Proto\Fault` extends `RuntimeException` with public readonly
properties `Fault\Kinds $Kind`, `string $source`, `int $sourceLine`, `int $column`,
`string $detail`. `Fault\Kinds` cases: `Syntax`, `UnsupportedProto2`, `SizeExceeded`,
`DepthExceeded`, `LimitExceeded`, `ImportLimit`, `ImportNotFound`, `CircularImport`,
`PathEscape`, `DuplicateSymbol`, `UnresolvedType`, `InvalidField`, `InvalidEnum`,
`InvalidOption`, `InvalidIdentifier`, `InvalidCodegen`.

## Next references

- **[gRPC guide](/guide/grpc/overview/)** — `.proto` code generation (`Proto`), gRPC server routing, and multiplexed HTTP/2 client.
- **[gRPC core manual](/manual/API/RPC/GRPC/overview/)** — transport-independent status, metadata, wire framing, and health checking.
- **[JSON manual](/manual/ABI/Data/JSON/overview/)** — RFC 8785 canonical JSON and RFC 7396 Merge Patch in `ABI\Data`.
