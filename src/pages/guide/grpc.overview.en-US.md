# gRPC

Bootgly ships a native, pure-PHP gRPC stack across its full architecture — zero `protoc`, zero
`ext-grpc`, zero `ext-protobuf`, and zero Composer packages:

- **`ABI\Data\Protobuf` & `ABI\Data\Protobuf\Proto`** — proto3 binary wire codec, `.proto` schema
  parser, and deterministic PHP code generator (messages, enums, service descriptors, and typed
  clients).
- **`API\RPC\GRPC`** — transport-independent gRPC status codes, ASCII & `-bin` metadata,
  `grpc-timeout`, 5-byte LPM framing with bounded gzip, service descriptors, and
  `grpc.health.v1.Health`.
- **`WPI\Nodes\HTTP_Server_CLI\Router\GRPC`** — HTTP/2 gRPC server handler supporting all 4 call
  types (Unary with a zero-Fiber fast lane, ServerStream, ClientStream, BidiStream), coexisting
  with REST routes on `Protocols::Auto` or running on a dedicated `Protocols::HTTP2` listener.
- **`WPI\Nodes\RPC_Client_CLI`** — multiplexed HTTP/2 gRPC client over TLS ALPN (`h2`) or
  cleartext prior knowledge (`h2c`), usable standalone from CLI/workers or inside
  `HTTP_Server_CLI::defer()`.

## Define a .proto schema and generate PHP code

Write a standard `proto3` schema — for example `proto/greeter.proto`:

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
> Inside a `.proto` string literal, escape backslashes as `\\` (e.g.
> `option php_namespace = "App\\GRPC\\Greeter";`). You can also override the namespace via
> `--namespace=<Ns>` on the CLI or the `$namespace` argument of `Proto::compile()` /
> `Proto::generate()`.

### From the CLI (`bootgly project <Name> proto`)

For any registered Bootgly project, validate and generate PHP files directly from the CLI (when
the project holds a single `proto/*.proto` file, the entry argument can be omitted):

```bash
php bootgly project App proto check
php bootgly project App proto generate
php bootgly project App proto generate --dry-run
php bootgly project App proto generate --check      # CI drift check (exit 1 on diff/missing)
```

When `--out` is omitted, zero-flag output always stays inside `projects/App/Proto/`: schemas
declaring `option php_namespace = "App\\Proto";` rebase directly into `projects/App/Proto/...`
so they autoload immediately, foreign packages write under `projects/App/Proto/<Package>/...`,
and mixed or non-`Proto` project namespaces fail closed (pass `--namespace=App\\Proto` or an
explicit `--out=<dir>`). Existing hand-written PHP files without Bootgly's compiler banner are
never overwritten. Pass `--out=<dir>` (jailed inside the project directory), repeatable
`--include=<dir>`, and `--namespace=<Ns>` when customizing layout. See
**[Projects](/manual/Bootgly/essential/projects/overview/#project-proto)** for all options.

### Programmatically (`ABI\Data\Protobuf\Proto`)

You can also validate schemas and generate `bootgly lint check`-clean, PHPStan Level 9-clean PHP
files directly from PHP with `Bootgly\ABI\Data\Protobuf\Proto`:

```php
<?php

use Bootgly\ABI\Data\Protobuf\Proto;

$source = file_get_contents(__DIR__ . '/proto/greeter.proto');

// Resolve imports (optional $Load callback) and generate deterministic PHP source files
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

`Proto::compile()` returns deterministic, user-owned PHP files (`array<string,string>`) with no
third-party dependencies and no filesystem I/O inside `ABI`:

```text
App/GRPC/Greeter/
├── Tone.php                      # int-backed enum (common TONE_ prefix stripped)
├── HelloRequest.php              # Message with #[Field] attributes
├── HelloReply.php                # Message with #[Field] (uint64 -> int|string)
├── Greeter.php                   # Service descriptor (Greeter::serve(...) + path constants)
├── GreeterClient.php             # Typed client with lazy PHP 8.5 property hooks
└── GreeterClient/
    ├── SayHello.php              # Unary handle: call() and open()
    ├── StreamReplies.php         # ServerStream handle: open()
    ├── CollectHellos.php         # ClientStream handle: open()
    └── Chat.php                  # BidiStream handle: open()
```

For parse-only validation without code generation, call `Proto::parse($source, 'greeter.proto')`
or `Proto::resolve('greeter.proto', $Load)` — both throw `Bootgly\ABI\Data\Protobuf\Proto\Fault`
with source file, line, column, and structured `Fault\Kinds` on syntax, proto2, import, or symbol
errors.

## Hand-written Protobuf messages (without .proto)

Code generation is optional. Any class extending `Bootgly\ABI\Data\Protobuf\Message` with
`#[Field]`, `#[Map]`, and `#[OneOf]` attributes encodes and decodes directly through
`Protobuf::encode()` and `Protobuf::decode()`:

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
   public int|string $id = 0; // native int up to PHP_INT_MAX; decimal string up to 2^64 - 1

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
$Envelope->id = '18446744073709551615'; // pure-PHP 64-bit unsigned (no ext-bcmath / ext-gmp)
$Envelope->attributes = ['env' => 'prod'];
$Envelope->text = 'ready';

$bytes = Protobuf::encode($Envelope);
$Decoded = Protobuf::decode($bytes, Envelope::class);
```

See the **[Protobuf manual](/manual/ABI/Data/Protobuf/overview/)** for proto3 presence rules,
open vs. strict enums, unknown-field round-trip, and resource limits.

## Serve gRPC endpoints (Router\GRPC)

Build one or more `API\RPC\GRPC\Service` descriptors — either with the generated
`Greeter::serve(...)` helper or manually via `(new Service(...))->bind(...)` — attach them to
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC`, and yield its routes into `HTTP_Server_CLI`:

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
   // 1. Unary — 1-arg handler hits the zero-Fiber buffered fast lane ($fastUnary)
   SayHello: static function (HelloRequest $Request): HelloReply {
      if ($Request->name === '') {
         throw new Status(Codes::InvalidArgument, 'name must not be empty');
      }

      $Reply = new HelloReply;
      $Reply->message = "Hello, {$Request->name}!";
      $Reply->sequence = 1;

      return $Reply;
   },

   // 2. ServerStream — emit 0..N messages with backpressure via Writer
   StreamReplies: static function (HelloRequest $Request, Writer $Writer, Context $Context): void {
      $Context->Headers->set('x-worker-mode', 'stream');

      for ($i = 1; $i <= 3; $i++) {
         $Reply = new HelloReply;
         $Reply->message = "Hello #{$i}, {$Request->name}!";
         $Reply->sequence = $i;

         if ($Writer->send($Reply) === false) {
            return; // client cancelled or closed stream
         }
      }

      $Context->Trailers->set('x-emitted', '3');
   },

   // 3. ClientStream — pull messages until clean EOF (null) via Reader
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

   // 4. BidiStream — interleave Reader::receive() and Writer::send() live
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
   // Mount every RPC with optimal buffering (stream: false on Unary/ServerStream,
   // stream: true on ClientStream/BidiStream) plus /:service/:method UNIMPLEMENTED fallback
   foreach ($GRPC->export() as $entry) {
      yield $Router->route(...$entry);
   }

   // Regular HTTP/REST routes coexist cleanly on the same HTTP_Server_CLI!
   yield $Router->route('/healthz', static fn (Request $Req, Response $Res) => $Res->JSON->send(['ok' => true]), GET);
};
```

### Handler signatures by call type

| Call type | Minimal signature | With per-call `Context` |
|---|---|---|
| `Calls::Unary` | `fn (TReq $Req): TRes` (zero-Fiber `$fastUnary` fast lane) | `fn (TReq $Req, Context $Ctx): TRes` |
| `Calls::ServerStream` | `fn (TReq $Req, Writer $Writer): void` | `fn (TReq $Req, Writer $Writer, Context $Ctx): void` |
| `Calls::ServerStream` (push) | `fn (TReq $Req, Closure $Emit): Closure` (returns unsubscribe closure; used by `Health/Watch`) | — |
| `Calls::ClientStream` | `fn (Reader $Reader): TRes` | `fn (Reader $Reader, Context $Ctx): TRes` |
| `Calls::BidiStream` | `fn (Reader $Reader, Writer $Writer): void` | `fn (Reader $Reader, Writer $Writer, Context $Ctx): void` |

### Mounting modes and listener protocols

- **Coexisting with HTTP/1.1 & HTTP/2 REST (`Protocols::Auto`, default):** Serve regular HTTP
  routes and gRPC endpoints on the same port (`h2c` prior knowledge on cleartext or TLS ALPN
  `h2`). An HTTP/1.1 request hitting a gRPC route automatically receives `426 Upgrade Required`
  (`Upgrade: h2c`), a non-`POST` request receives `405 Method Not Allowed`, and a non-gRPC media
  type receives `415 Unsupported Media Type`.
- **Dedicated HTTP/2 listener (`Protocols::HTTP2`):** Pass `protocols: Protocols::HTTP2` in
  `HTTP_Server_CLI\Configs` (or a secondary `Configs\Listener`) to serve an HTTP/2-only gRPC
  port (using `Bootgly\WPI\Modules\HTTP\Protocols`):

```php
use Bootgly\WPI\Modules\HTTP\Protocols;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;

$Server->configure(new Configs(
   host: '0.0.0.0',
   port: 50051,
   workers: 4,
   protocols: Protocols::HTTP2, // or Protocols::Auto to coexist with HTTP/1.1
));
```

- **Fastest unary route mounting vs. single-line catch-all:** Prefer `$GRPC->export()` (or exact
  buffered static routes with `stream: false`) so 1-argument uncompressed unary RPCs run on the
  zero-Fiber `$fastUnary` fast path with pre-encoded `grpc-status: 0` trailers. A single
  catch-all `yield $Router->route('/:service/:method', $GRPC, [POST], stream: true);` works for
  every call type, but spawns a deferred Fiber on every unary call too.

### Metadata, deadlines, cancellation, and per-message gzip

Inside any handler accepting `Context $Context`:

- **Inbound metadata:** Read decoded ASCII and raw `-bin` headers from `$Context->Metadata`
  (`$Context->Metadata->get('x-tenant')`, `$Context->Metadata->get('x-trace-bin')`).
- **Outbound initial & trailing metadata:** Populate `$Context->Headers` (emitted with HTTP/2
  response `HEADERS`) and `$Context->Trailers` (merged with `grpc-status` and `grpc-message`).
- **Deadlines & cancellation:** Incoming `grpc-timeout` arms an independent monotonic timer
  (`$Context->deadline`, `$Context->remaining`, `$Context->expired`). Client `RST_STREAM` or
  disconnect flips `$Context->cancelled` (`$Context->Cancellation`) and tears down streaming
  handlers cleanly (running `finally` / `Watch` unsubscribe hooks).
- **Per-message gzip compression:** Set `compress: true` on `new GRPC(...)`, toggle
  `$Context->compress = true`, or pass `compress: true`/`false` to `$Writer->send($Msg, compress: ...)`
  when the client advertised `grpc-accept-encoding: gzip` and `ext-zlib` is loaded. Note that
  once the response head is committed without `grpc-encoding: gzip`, later frames on that stream
  remain uncompressed per the gRPC over HTTP/2 spec.
- **Health Checking (`Check` and `Watch`):** `$GRPC->monitor($Health)` registers
  `/grpc.health.v1.Health/Check` and `/grpc.health.v1.Health/Watch` with a `4 KiB`
  `maxReceiveSize` cap. `Watch` drops captured unknown fields before subscribing and uses an
  event-driven Fiber park/wake push bridge with a 1,024-message overflow guard
  (`Codes::ResourceExhausted`) and automatic unsubscription on disconnect or timeout. Note that
  `Watch` streams share the worker's `Response::$maxStreams` slots, so mount health behind auth
  or on a private listener when exposed to untrusted clients.

## Call gRPC services (RPC_Client_CLI)

`Bootgly\WPI\Nodes\RPC_Client_CLI` speaks strict HTTP/2 (`https://` via TLS ALPN `h2`, `http://`
via `h2c` prior knowledge — never silently downgrading to HTTP/1.1) and multiplexes concurrent
streams over a single connection by default (`maxConnections: 1`).

### Using the generated typed client

Wrap `RPC_Client_CLI` with the generated `<Service>Client` and access each RPC through its lazy
property hook:

```php
use App\GRPC\Greeter\GreeterClient;
use App\GRPC\Greeter\HelloRequest;
use Bootgly\API\RPC\GRPC\Metadata;
use Bootgly\API\RPC\GRPC\Status;
use Bootgly\WPI\Nodes\RPC_Client_CLI;

$RPC = new RPC_Client_CLI(
   URL: 'https://grpc.example.com:443', // or 'http://127.0.0.1:50051' for cleartext h2c
   Token: static fn (): string => $bearerToken,
   timeout: 10,
);
$Greeter = new GreeterClient($RPC);

// 1. Unary call (buffered fast lane when no streams are open)
$Req = new HelloRequest;
$Req->name = 'Ada';

$Meta = (new Metadata)
   ->set('x-tenant', 'acme')
   ->set('x-trace-bin', "\x01\x02\x03");

$Reply = $Greeter->SayHello->call($Req, Metadata: $Meta, timeout: 5);
$Reply->Message->message;          // 'Hello, Ada!'
$Reply->Headers->get('x-region');  // initial response metadata
$Reply->Trailers->get('x-cost');   // trailing response metadata

// 2. Server-streaming call
$Stream = $Greeter->StreamReplies->open($Req);
while (($Item = $Stream->receive()) !== null) {
   echo $Item->message, "\n";
}

// 3. Client-streaming call
$Upload = $Greeter->CollectHellos->open();
foreach (['Ada', 'Grace', 'Linus'] as $name) {
   $Item = new HelloRequest;
   $Item->name = $name;
   $Upload->send($Item);
}
$Summary = $Upload->wait(); // half-closes (finish()) and reads single Reply

// 4. Bidirectional streaming call
$Chat = $Greeter->Chat->open();
$Ping = new HelloRequest;
$Ping->name = 'Ada';
$Chat->send($Ping);
$Pong = $Chat->receive();
$Chat->finish();
while ($Chat->receive() !== null) {
   // drain remaining messages
}

$Greeter->close();
```

### Direct untyped client & concurrent multiplexing

You can call any gRPC service directly on `RPC_Client_CLI` without a generated client stub, and
multiplex several streams concurrently over one HTTP/2 connection with isolated per-call
deadlines and cancellation (`$Stream->cancel()` sends `RST_STREAM(CANCEL)` for that stream only):

```php
use Bootgly\API\RPC\GRPC\Codes;
use Bootgly\API\RPC\GRPC\Status;
use Bootgly\WPI\Nodes\RPC_Client_CLI;

$Client = new RPC_Client_CLI('http://127.0.0.1:50051', maxConnections: 1);

// Open two concurrent streams on the same HTTP/2 connection
$Fast = $Client->open('/greeter.v1.Greeter/SayHello', HelloReply::class, $Req1, timeout: 5);
$Slow = $Client->open('/greeter.v1.Greeter/StreamReplies', HelloReply::class, $Req2, timeout: 0.5);

$Slow->cancel(); // cancels ONLY $Slow; $Fast completes normally

try {
   $Reply = $Fast->wait();
}
catch (Status $Status) {
   if ($Status->Code === Codes::DeadlineExceeded) {
      // handle timeout
   }
}
finally {
   $Client->close();
}
```

### Calling gRPC from inside HTTP_Server_CLI::defer()

Inside a deferred HTTP route, **always pass `Response: $Response`** to `RPC_Client_CLI` so it
adopts the worker's event loop instead of running a blocking embedded loop (omitting `Response:`
inside a live deferral throws `LogicException` fail-closed):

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

When the client disconnects from the outer HTTP request, deferral cancellation automatically
cancels active gRPC streams and clears their deadline timers.

## Reference

### Router\GRPC

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC` (invokable server handler). Public `private(set)`
properties: `int $maxReceiveSize`, `int $maxSendSize`, `int $watermark`, `bool $compress`,
`null|int $wallTimeout`, `null|int $idleTimeout`, `array $Services`, `array $Methods`.

```php
public function __construct (Service|array $Services = [], int $maxReceiveSize = Wire::DEFAULT_MAX_SIZE, int $maxSendSize = Wire::DEFAULT_MAX_SIZE, int $watermark = 65_536, bool $compress = false, null|int $wallTimeout = null, null|int $idleTimeout = null)
```

Builds a gRPC route handler with optional initial `Service` descriptor(s), default message size
caps (`4 MiB`), backpressure watermark (`64 KiB`), default gzip opt-in, and inbound streaming
body timeouts (`0` disables wall/idle timeout on `ClientStream`/`BidiStream`, never on
single-request `Unary`/`ServerStream`).

```php
public function register (Service ...$Services): static
```

Atomically validates and registers one or more `Service` descriptors, precomputing `O(1)` path
dispatch, context-parameter arities, zero-Fiber `$fastUnary` tuples, and push-subscription
bridges. Throws `InvalidArgumentException` on colliding service names or method paths.

```php
public function monitor (Health $Health): static
```

Registers the standard `grpc.health.v1.Health` service (`Check` and push `Watch`) backed by
`$Health`.

```php
public function export (bool $fallback = true): Generator
```

Yields route entries (`['route' => ..., 'handler' => $this, 'methods' => ['POST'], 'stream' => bool]`)
ready to splat into `$Router->route(...$entry)`. Emits `stream: false` for `Unary` and
`ServerStream` (preserving the zero-Fiber buffered fast lane) and `stream: true` for
`ClientStream` and `BidiStream`, followed by a `/:service/:method` `UNIMPLEMENTED` catch-all when
`$fallback` is `true`.

```php
public function __invoke (Request $Request, Response $Response): Response
```

Dispatches an incoming HTTP/2 `POST` request with `application/grpc` content type to its bound
method handler, returning `426` on HTTP/1.x, `405` on non-`POST`, `415` on non-gRPC media type,
or canonical gRPC Trailers-Only / trailing status responses.

### Router\GRPC\Context

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Context` (`use Redactable`). Public `private(set)`
properties: `Request $Request`, `Metadata $Metadata` (inbound), `null|int $deadline`,
`null|Cancellation $Cancellation`, `Metadata $Headers` (outbound initial), `Metadata $Trailers`
(outbound trailing). Public writable property: `bool $compress`. Public virtual properties:
`bool $expired`, `bool $cancelled`, `null|int $remaining`.

```php
public function __construct (Request $Request, null|Metadata $Metadata = null, null|int $deadline = null, null|Cancellation $Cancellation = null, bool $compress = false)
```

```php
public static function extract (Request $Request): Metadata
```

Decodes inbound application gRPC metadata (ASCII and `-bin`) from `$Request`, filtering HTTP
transport, pseudo-headers, and `grpc-*` protocol headers. Throws `Status(Codes::InvalidArgument)`
on malformed metadata.

### Router\GRPC\Reader

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Reader` (`use Redactable`, `@template TMessage of Message`).
Public readonly properties: `string $request`, `int $maxSize`, `null|string $encoding`. Public
`private(set)` properties: `bool $ended`, `int $received`.

```php
public function receive (): null|Message
```

Reads and decodes the next client message, checking deadline and cancellation around every pull.
Returns `null` on clean `END_STREAM`; throws `Status` (`DeadlineExceeded`, `Cancelled`,
`ResourceExhausted`, `Unimplemented`, `Internal`) on errors and keeps terminal failures sticky.

```php
public function close (): void
```

Releases buffered inbound bytes and worker `Shares::Inbound` budget reservations (idempotent).

### Router\GRPC\Writer

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\GRPC\Writer` (`@template TMessage of Message`). Public
readonly properties: `string $response`, `int $maxSize`, `int $watermark`, `bool $gzipAccepted`.
Public `private(set)` properties: `bool $opened`, `bool $closed`, `int $sent`.

```php
public function send (Message $Message, null|bool $compress = null): bool
```

Encodes, packs, and writes one response message, lazily committing HTTP/2 response `HEADERS` on
the first emitted message so pre-send errors remain Trailers-Only. Returns `false` if the stream
was closed or cancelled; throws `Status` on type mismatch, deadline expiry, or size overflow.
Also invokable via `__invoke()`.

### RPC_Client_CLI

`Bootgly\WPI\Nodes\RPC_Client_CLI` (`use Redactable`). Public `private(set)` properties:
`string $URL` (redacted via `URI::redact()`), `int|float $timeout`, `int|float $connectTimeout`,
`int $maxReceiveSize`, `int $maxSendSize`, `bool $compress`, `bool $resolveLiterals`,
`int $maxConnections`.

```php
public function __construct (string $URL, null|Closure $Token = null, int|float $timeout = 30, int|float $connectTimeout = 30, int $maxReceiveSize = Wire::DEFAULT_MAX_SIZE, int $maxSendSize = Wire::DEFAULT_MAX_SIZE, bool $compress = false, null|array $secure = null, null|Guard $Guard = null, null|Closure $Resolution = null, null|Response $Response = null, bool $resolveLiterals = false, int $maxConnections = 1)
```

Creates a strict HTTP/2 gRPC client (`https://` ALPN `h2` or `http://` `h2c`). Pass
`Response: $Response` when inside `HTTP_Server_CLI::defer()` to adopt the worker reactor.
`$Token` (`fn (): null|string`) injects `authorization: Bearer <token>` once per RPC unless the
caller already set `authorization` in `Metadata`. `$Guard` and `$Resolution` enforce outbound
SSRF / DNS policies.

```php
public function call (string $method, Message $Request, string $response, null|Metadata $Metadata = null, null|int|float $timeout = null, null|bool $compress = null): Reply
```

Executes a unary RPC on the zero-closure buffered fast lane when no streams are open (or
multiplexes alongside open streams). `$timeout` overrides the default in seconds (`0` =
unbounded). Throws `Status` on any non-OK outcome.

```php
public function open (string $method, string $response, null|Message $Request = null, null|Metadata $Metadata = null, null|int|float $timeout = null, null|bool $compress = null): Stream
```

Opens a multiplexed `Stream<T>` for any call cardinality (pass `$Request` for Unary/ServerStream;
omit/`null` for ClientStream/BidiStream).

```php
public function close (): void
```

Cancels all active streams, clears their deadline timers, and closes underlying HTTP/2
connections.

### RPC_Client_CLI\Reply

`Bootgly\WPI\Nodes\RPC_Client_CLI\Reply` (`use Redactable`, `@template T of Message`). Public
readonly properties: `Message $Message` (`#[Secret]`), `Status $Status`, `Metadata $Headers`,
`Metadata $Trailers`.

```php
public function __construct (Message $Message, Status $Status, null|Metadata $Headers = null, null|Metadata $Trailers = null)
```

### RPC_Client_CLI\Stream

`Bootgly\WPI\Nodes\RPC_Client_CLI\Stream` (`use Redactable`, `@template T of Message`). Public
readonly properties: `string $response`, `int $maxReceiveSize`, `int $maxSendSize`,
`bool $compress`, `null|int $deadline`, `bool $streaming`. Public `private(set)` properties:
`Metadata $Headers`, `Metadata $Trailers`, `null|Status $Status`, `bool $completed`,
`bool $cancelled`, `bool $finished`.

```php
public function send (Message $Message, null|bool $compress = null): static
```

Encodes and writes one message on a `ClientStream` or `BidiStream` with outbound backpressure
(256 KiB watermark). Throws `LogicException` on unary/server-streaming calls or after `finish()`,
and `Status` on early server errors, deadline expiry, or cancellation.

```php
public function finish (): static
```

Half-closes the outbound client request stream (`END_STREAM`). Idempotent.

```php
public function receive (): null|Message
```

Receives and decodes the next server message with per-stream HTTP/2 window backpressure. Returns
`null` on clean `OK` EOF; throws `Status` on any non-OK status, truncation, deadline expiry, or
cancellation.

```php
public function wait (): Reply
```

Convenience terminator for Unary and ClientStream handles: calls `finish()` if needed, reads the
single response message, verifies clean EOF, and returns `Reply<T>`.

```php
public function cancel (): bool
```

Cancels only this stream via `RST_STREAM(CANCEL)` without disturbing sibling streams on the same
HTTP/2 connection. Returns `true` if active and cancelled, `false` if already settled.

## Next references

- **[Protobuf manual](/manual/ABI/Data/Protobuf/overview/)** — attributes, wire semantics, `Unsigned`, `Failure`, and programmatic `Proto` API.
- **[gRPC core manual](/manual/API/RPC/GRPC/overview/)** — `Calls`, `Codes`, `Status`, `Metadata`, `Timeout`, `Wire`, `Service`, and `Health`.
- **[HTTP/2](/manual/WPI/HTTP/HTTP_Server_CLI/HTTP2/overview/)** — native `h2`/`h2c` transport, multiplexing, and flow control.
