# gRPC

`Bootgly\API\RPC\GRPC` is Bootgly's transport-independent gRPC protocol core. It implements the
gRPC over HTTP/2 wire specification in pure PHP — status codes and `grpc-message`
percent-encoding, ASCII and `-bin` metadata, `grpc-timeout` durations, 5-byte
Length-Prefixed-Message (LPM) framing with bounded gzip compression, service/method descriptors,
and the official `grpc.health.v1.Health` protocol (`Check` and `Watch`).

It opens no sockets and knows nothing about `WPI`: the server route handler
(`WPI\Nodes\HTTP_Server_CLI\Router\GRPC`) and multiplexed client (`WPI\Nodes\RPC_Client_CLI`)
both build on these primitives. For end-to-end server, client, and `.proto` codegen recipes, see
the **[gRPC guide](/guide/grpc/overview/)**.

## Describe a service and bind RPC methods

A `Service` maps one dot-separated Protobuf service name (`package.ServiceName`) to its RPC
methods and precomputes exact HTTP/2 `:path` routes (`/{service}/{method}`) for `O(1)` dispatch:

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
         // emit multiple HelloReply messages
      },
      maxReceiveSize: 1_048_576,
      maxSendSize: 2_097_152,
   );

$Method = $Service->match('/greeter.v1.Greeter/SayHello'); // O(1) lookup by :path
$Method = $Service->resolve('SayHello');                   // O(1) lookup by method name
```

Each `Method` validates its Protobuf identifier (`[A-Za-z_][A-Za-z0-9_]*`), verifies that both
`request` and `response` are concrete subclasses of `ABI\Data\Protobuf\Message`, and accepts
optional per-method `$maxReceiveSize` and `$maxSendSize` caps.

## Work with status codes and trailers

`Status` extends `RuntimeException`, so handlers report designed RPC errors by throwing it, while
transports serialize and parse gRPC trailers through `export()` and `Status::import()`:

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
$Parsed->Code;                      // Codes::InvalidArgument
$Parsed->detail;                    // 'Invalid user ID: 100% failed'
$Parsed->Trailers->get('x-debug-bin'); // "\x01\x02\xFF"
```

- `Status::encode()` percent-encodes control bytes (`0x00`–`0x1F`), `%`, non-ASCII UTF-8 bytes
  (`0x7F`–`0xFF`), and leading/trailing ASCII spaces (`%20`, ensuring RFC 9113 §8.2.1
  header-value validity). `Status::decode()` decodes valid `%XX` escapes without altering literal
  `+` or throwing on malformed `%` sequences.
- When `grpc-status` is missing (for instance, an upstream proxy returned HTTP `503`),
  `Status::import($headers, httpStatus: 503)` falls back to `Codes::map($httpStatus)` per the
  official HTTP-to-gRPC table (`400` → `Internal`, `401` → `Unauthenticated`, `403` →
  `PermissionDenied`, `404` → `Unimplemented`, `429`/`502`/`503`/`504` → `Unavailable`, all
  others including `200` → `Unknown`).

## Encode and decode ASCII and binary metadata

`Metadata` holds multi-value custom HTTP/2 headers and trailers with strict gRPC grammar
validation and secret redaction (`use Redactable` + `#[Secret]` on its internal entry table):

```php
use Bootgly\API\RPC\GRPC\Metadata;

$Metadata = (new Metadata)
   ->add('x-trace', 'span-1')
   ->add('x-trace', 'span-2')
   ->set('x-token-bin', "\xDE\xAD\xBE\xEF");

$Metadata->get('x-trace');       // 'span-1'
$Metadata->all('x-trace');       // ['span-1', 'span-2']
$Metadata->export();             // ['x-trace' => ['span-1', 'span-2'], 'x-token-bin' => '3q2+7w']

$Decoded = Metadata::import(['x-token-bin' => '3q2+7w==']); // accepts padded & unpadded base64
$Decoded->get('x-token-bin');    // "\xDE\xAD\xBE\xEF"
```

- Keys must match `[0-9a-z_.-]+`, never start with `:`, and application metadata refuses reserved
  `grpc-*` keys (pass `reserved: true` to `Metadata::import()` only for protocol parsing).
- ASCII values allow printable US-ASCII (`0x20`–`0x7E`) with no leading or trailing spaces.
- Binary (`-bin`) entries store raw bytes in memory, emit canonical unpadded RFC 4648 base64 on
  `export()`, and accept padded, unpadded, or proxy comma-joined base64 on `import()` while
  rejecting non-canonical trailing bits and invalid characters.

## Parse and format grpc-timeout

`Timeout` converts between the `grpc-timeout` wire header (`1..8` digits + unit `H`, `M`, `S`,
`m`, `u`, `n`) and integer nanoseconds without floating-point drift:

```php
use Bootgly\API\RPC\GRPC\Timeout;

Timeout::parse('500m');          // 500_000_000 (ns)
Timeout::parse('2S');            // 2_000_000_000 (ns)
Timeout::parse('99999999H');     // PHP_INT_MAX (saturated, never wraps)
Timeout::parse('-5S');           // null (invalid grammar)

Timeout::format(1_500_000_000);  // '1500000u' (finest <= 8-digit unit, rounded up)
Timeout::format(0);              // '0n'
```

## Frame messages with Wire

`Wire` encodes and decodes 5-byte gRPC Length-Prefixed-Message frames
(`1-byte compressed flag || 4-byte uint32be length || payload`). Uncompressed frames need zero
PHP extensions; optional `gzip` compression uses incremental `inflate_init()`/`inflate_add()`
slices with strict output-byte, concatenated-member (`16` max), and inflation-overhead budgets to
block decompression bombs:

```php
use Bootgly\API\RPC\GRPC\Wire;

// Buffered unary pack / unpack
$frame = Wire::pack($protobufBytes, compressed: false, maxSize: Wire::DEFAULT_MAX_SIZE);
$decoded = Wire::unpack($frame, maxSize: Wire::DEFAULT_MAX_SIZE);

// Streaming incremental extraction with amortized O(N) cursor
$buffer = $frame1 . $frame2;
$offset = 0;
while (($payload = Wire::extract($buffer, encoding: 'gzip', offset: $offset)) !== null) {
   // process $payload
}
```

## Health Checking Protocol (grpc.health.v1.Health)

`Health` tracks per-service `Statuses` (`''` = overall server health) and notifies active
watchers on transitions. `GRPC::serve($Health)` turns it into a standard `Service` exposing both
`Check` (unary) and `Watch` (server-streaming push):

```php
use Bootgly\API\RPC\GRPC;
use Bootgly\API\RPC\GRPC\Health;
use Bootgly\API\RPC\GRPC\Health\CheckResponse\Statuses;

$Health = new Health(Statuses::Serving);
$Health->set('greeter.v1.Greeter', Statuses::Serving);

$HealthService = GRPC::serve($Health); // /grpc.health.v1.Health/Check & /Watch

// Later, during drain:
$Health->set('greeter.v1.Greeter', Statuses::NotServing);
```

- `Check` returns `CheckResponse` with the service's current status, or throws
  `Status(Codes::NotFound)` when the service is unregistered.
- `Watch` immediately emits the current status (or `Statuses::ServiceUnknown` when unregistered)
  and pushes updates on every transition, returning an unsubscribe `Closure`.

## Reference

### GRPC

`Bootgly\API\RPC\GRPC` holds protocol constants and builds standard service descriptors.

| Constant | Value | Meaning |
|---|---|---|
| `GRPC::CONTENT_TYPE` | `'application/grpc'` | Base gRPC HTTP/2 media type. |
| `GRPC::DEFAULT_MAX_SIZE` | `4_194_304` | Default maximum message payload size (4 MiB). |
| `GRPC::HEALTH_SERVICE` | `'grpc.health.v1.Health'` | Official gRPC Health Checking service name. |

```php
public static function serve (Health $Health): Service
```

Builds a `Service` descriptor for `grpc.health.v1.Health` binding `Check` (`Calls::Unary`) and
`Watch` (`Calls::ServerStream`, using the `(CheckRequest, Closure $Emit): Closure` subscription
contract).

### Calls

```php
enum Calls: string
```

Canonical RPC cardinalities: `Unary` (`'unary'`), `ServerStream` (`'server_stream'`),
`ClientStream` (`'client_stream'`), `BidiStream` (`'bidi_stream'`).

### Codes

```php
enum Codes: int
```

All 17 canonical gRPC status codes: `Ok` (`0`), `Cancelled` (`1`), `Unknown` (`2`),
`InvalidArgument` (`3`), `DeadlineExceeded` (`4`), `NotFound` (`5`), `AlreadyExists` (`6`),
`PermissionDenied` (`7`), `ResourceExhausted` (`8`), `FailedPrecondition` (`9`), `Aborted`
(`10`), `OutOfRange` (`11`), `Unimplemented` (`12`), `Internal` (`13`), `Unavailable` (`14`),
`DataLoss` (`15`), `Unauthenticated` (`16`).

```php
public static function parse (string $raw): null|self
```

Strictly parses `'0'`..`'16'` into a `Codes` case; rejects whitespace, signs, leading zeros, and
out-of-range values with `null`.

```php
public static function map (int $httpStatus): self
```

Maps an HTTP status code to its official gRPC fallback code when `grpc-status` is absent (`400` →
`Internal`, `401` → `Unauthenticated`, `403` → `PermissionDenied`, `404` → `Unimplemented`,
`429`/`502`/`503`/`504` → `Unavailable`, others → `Unknown`).

### Status

`Bootgly\API\RPC\GRPC\Status` extends `RuntimeException`. Public readonly properties:
`Codes $Code`, `string $detail`, `Metadata $Trailers`.

```php
public function __construct (Codes $Code = Codes::Ok, string $detail = '', null|Metadata $Trailers = null, null|Throwable $Previous = null)
```

Creates a gRPC status outcome/exception (`getCode()` equals `$Code->value`, `getMessage()` equals
`$detail` or `$Code->name` when `$detail` is empty).

```php
public static function encode (string $message): string
```

Percent-encodes `$message` for the `grpc-message` HTTP/2 header, escaping controls, `%`,
non-ASCII bytes, and outer ASCII spaces (`%20`).

```php
public static function decode (string $encoded): string
```

Decodes a wire `grpc-message` value, preserving literal `+` and malformed `%` sequences without
throwing.

```php
public function export (): array
```

Exports wire trailers (`grpc-status`, optional `grpc-message`, and custom trailing metadata;
status headers always win over metadata keys).

```php
public static function import (array $trailers, int $httpStatus = 200): self
```

Parses wire trailers (or Trailers-Only / proxy headers) into a `Status`, falling back to
`Codes::map($httpStatus)` when `grpc-status` is absent. Marked `#[SensitiveParameter]`.

### Metadata

`Bootgly\API\RPC\GRPC\Metadata` (`use Redactable`). Public virtual properties: `int $count`,
`bool $empty`.

```php
public function __construct (array $entries = [])
```

Creates a container from `key => string` or `key => list<string>` entries. Throws
`InvalidArgumentException` on invalid keys or values. Marked `#[SensitiveParameter]`.

```php
public function add (string $key, string $value): static
```

Appends a decoded ASCII or raw `-bin` value under `$key`.

```php
public function set (string $key, string $value): static
```

Replaces all values for `$key` with one decoded value.

```php
public function get (string $key): null|string
```

Returns the first decoded value for `$key`, or `null` when absent.

```php
public function all (null|string $key = null): array
```

Returns all decoded values for `$key`, or the complete `array<string,array<int,string>>` map when
`$key` is `null`.

```php
public function delete (string $key): static
```

Removes all values stored under `$key`.

```php
public function export (): array
```

Exports wire-ready headers, encoding `-bin` values as unpadded RFC 4648 base64. Single-value keys
export as `string`; multi-value keys export as `array<int,string>`.

```php
public static function import (array $headers, bool $reserved = false): self
```

Parses wire headers into a validated `Metadata` instance, decoding padded, unpadded, and
comma-joined `-bin` base64 values. Set `$reserved = true` to permit `grpc-*` wire keys.

### Timeout

`Bootgly\API\RPC\GRPC\Timeout`. Constant: `Timeout::MAX_VALUE = 99_999_999`.

```php
public static function parse (string $header): null|int
```

Parses a `grpc-timeout` wire string (`1..8` digits + `H`/`M`/`S`/`m`/`u`/`n`) into nanoseconds,
saturating at `PHP_INT_MAX` on overflow or returning `null` on invalid grammar.

```php
public static function format (int $nanoseconds): string
```

Formats nanoseconds into the finest valid `<= 8`-digit `grpc-timeout` string using ceiling
division so deadlines are never rounded down (`<= 0` returns `'0n'`).

### Wire

`Bootgly\API\RPC\GRPC\Wire`. Constants: `DEFAULT_MAX_SIZE` (`4_194_304`), `HEADER_SIZE` (`5`),
`CONTENT_TYPE` (`'application/grpc'`), `ENCODING_IDENTITY` (`'identity'`), `ENCODING_GZIP`
(`'gzip'`).

```php
public static function pack (string $payload, bool $compressed = false, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null): string
```

Packs a serialized payload into a 5-byte LPM frame, enforcing `$maxSize` on both uncompressed and
compressed sizes. Throws `InvalidArgumentException` on negative `$maxSize` and `Status`
(`ResourceExhausted`, `Unimplemented`, `Internal`) on limit or codec failures.

```php
public static function unpack (string $frame, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null): string
```

Unpacks one complete LPM frame and inflates bounded gzip payloads when `flag === 1`. Throws
`Status` on truncation, invalid flag, size overflow, or unsupported/corrupt compression.

```php
public static function extract (string &$buffer, int $maxSize = self::DEFAULT_MAX_SIZE, null|string $encoding = null, null|int &$offset = null): null|string
```

Incrementally extracts one complete LPM frame from `$buffer`, returning `null` when incomplete
and failing fast on invalid flags or declared oversize. Pass an initialized `$offset = 0` for
amortized `O(N)` cursor draining without per-frame string slicing.

```php
public static function accept (string $contentType): bool
```

Returns `true` when `$contentType` is `application/grpc` or `application/grpc+<subtype>`
(case-insensitive, optional `; ...` parameters).

### Method

`Bootgly\API\RPC\GRPC\Method`. Public readonly properties: `string $name`, `Calls $Call`,
`string $request`, `string $response`, `Closure $Handler`, `null|int $maxReceiveSize`,
`null|int $maxSendSize`.

```php
public function __construct (string $name, Calls $Call, string $request, string $response, Closure $Handler, null|int $maxReceiveSize = null, null|int $maxSendSize = null)
```

Builds an immutable RPC method descriptor, validating `$name`, concrete `Message` subclasses, and
non-negative size caps.

### Service

`Bootgly\API\RPC\GRPC\Service`. Public readonly `$name`; public `private(set)` `$Methods` and
`$Routes`.

```php
public function __construct (string $name)
```

Creates a service descriptor for a valid dot-separated Protobuf service name.

```php
public function add (Method $Method): static
```

Registers a `Method` and precomputes its `/{$this->name}/{$Method->name}` route. Throws
`InvalidArgumentException` on duplicate method names.

```php
public function bind (string $name, Calls $Call, string $request, string $response, Closure $Handler, null|int $maxReceiveSize = null, null|int $maxSendSize = null): static
```

Constructs and registers a `Method` fluently on this service.

```php
public function resolve (string $method): null|Method
```

Looks up a method by unqualified name.

```php
public function match (string $path): null|Method
```

Looks up a method in `O(1)` by full HTTP/2 `:path` (`/{service}/{method}`).

### Health

`Bootgly\API\RPC\GRPC\Health` plus Protobuf messages `Health\CheckRequest` (`public string $service = ''`),
`Health\CheckResponse` (`public Statuses $status = Statuses::Unknown`), and enum
`Health\CheckResponse\Statuses` (`Unknown = 0`, `Serving = 1`, `NotServing = 2`,
`ServiceUnknown = 3`).

```php
public function __construct (null|Statuses $Overall = Statuses::Serving)
```

Creates a health registry, optionally seeding overall server health (`''`). Rejects
`Statuses::ServiceUnknown` with `InvalidArgumentException`.

```php
public function set (string $service, Statuses $Status): static
```

Sets the status of `$service` (`''` for overall server health) and notifies watchers when the
status changes. Rejects `Statuses::ServiceUnknown`.

```php
public function clear (string $service): static
```

Removes `$service` from the registry and notifies its watchers with `Statuses::ServiceUnknown`.

```php
public function query (string $service): null|Statuses
```

Returns the current status for `$service`, or `null` when unregistered.

```php
public function subscribe (string $service, Closure $Listener): int
```

Subscribes `Closure(Statuses): void` to future transitions for `$service` and returns a numeric
subscriber ID.

```php
public function unsubscribe (int $id): void
```

Removes a watcher by subscriber ID (idempotent).

```php
public function snapshot (): array
```

Returns a value snapshot (`array<string,Statuses>`) of all registered service statuses.

## Next references

- **[gRPC guide](/guide/grpc/overview/)** — `.proto` codegen, `Router\GRPC` server, and `RPC_Client_CLI` multiplexed client.
- **[Protobuf](/manual/ABI/Data/Protobuf/overview/)** — pure-PHP proto3 wire codec and schema compiler.
- **[JSON-RPC](/manual/API/RPC/JSON/overview/)** — transport-independent JSON-RPC 2.0 dispatcher in the same layer.
