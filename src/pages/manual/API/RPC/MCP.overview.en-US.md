# MCP server

`Bootgly\API\RPC\MCP` is the core of a Model Context Protocol server: it answers what an AI
client asks — `initialize`, `ping`, the tools and, when you give them, resources and prompts —
over the **[JSON-RPC](/manual/API/RPC/JSON/overview/)** dispatcher. Your application supplies
closures that list and run its tools; the class handles the protocol around them. Like the
dispatcher, it takes a raw payload and returns the JSON to send, so the transport is yours — and
what belongs to one call, such as the client's session or identity, goes in as that call's
context and reaches each of your closures as its last argument. It speaks the session revisions
(`initialize` first) and, when you turn it on, the stateless revision `2026-07-28` beside them.

## A server with one tool

Give the server a name, a version, a `Lister` that returns the tools and a `Caller` that runs
one:

```php
use Bootgly\API\RPC\JSON;
use Bootgly\API\RPC\JSON\Fault;
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [
      [
         'name' => 'forecast',
         'description' => "Tomorrow's forecast for a city.",
         'inputSchema' => [
            'type' => 'object',
            'properties' => ['city' => ['type' => 'string']],
            'required' => ['city']
         ]
      ]
   ],
   Caller: function (string $name, array $arguments): array {
      // ? An unknown tool is a protocol error
      if ($name !== 'forecast') {
         throw new Fault(JSON::INVALID_PARAMS, "Unknown tool: {$name}");
      }

      $city = $arguments['city'] ?? null;

      // ? A failing call is a tool result the model can read
      if (is_string($city) === false || $city === '') {
         return [
            'content' => [['type' => 'text', 'text' => 'Tell me which city.']],
            'isError' => true
         ];
      }

      return [
         'content' => [['type' => 'text', 'text' => "Sunny in {$city}, 24 °C."]],
         'isError' => false
      ];
   },
   instructions: 'Call forecast for any weather question.'
);
```

A client opens the conversation with `initialize`. The server answers the protocol revision it
will speak, its capabilities, its `serverInfo` and, when given, the `instructions` for the
client's model:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "Client", "version": "1.0"}}}');
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"},"instructions":"Call forecast for any weather question."}}

var_dump($MCP->handle('{"jsonrpc": "2.0", "method": "notifications/initialized"}'));
// NULL
```

Then it lists the tools and calls them:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/list"}');
// {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"forecast","description":"Tomorrow's forecast for a city.","inputSchema":{"type":"object","properties":{"city":{"type":"string"}},"required":["city"]}}]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Lisbon"}}}');
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "forecast", "arguments": {}}}');
// {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"Tell me which city."}],"isError":true}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "radar"}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Unknown tool: radar"}}
```

`tools/list` wraps what the `Lister` returns as `tools`; `tools/call` sends what the `Caller`
returns as the result, unchanged. Keep the two kinds of failure apart:

- A tool that ran and failed — bad arguments, an API that is down — returns a result with
  `isError: true`. The model reads it and can try again.
- A call the server cannot route — an unknown tool — throws a `JSON\Fault`, which becomes a
  JSON-RPC error.

`tools/call` itself refuses a call without a string `name` or with `arguments` that are not an
object, with `-32602 Invalid params`. Missing `arguments` reach the `Caller` as `[]`.

## Protocol revisions

`MCP::VERSIONS` holds the session revisions the server negotiates at `initialize`, newest first
(the stateless revision has its own list, `MCP::STATELESS` — see below). A client that asks for one
of them gets it; any other request — an unknown revision, or none — gets the newest.
`MCP::negotiate()` makes that choice, and `initialize` uses it:

```php
use Bootgly\API\RPC\MCP;

echo MCP::negotiate('2025-03-26'); // 2025-03-26
echo MCP::negotiate('2099-01-01'); // 2025-11-25
echo MCP::negotiate(null);         // 2025-11-25

print_r(MCP::VERSIONS);
// Array
// (
//     [0] => 2025-11-25
//     [1] => 2025-06-18
//     [2] => 2025-03-26
//     [3] => 2024-11-05
// )
```

## The stateless revision

The revision `2026-07-28` drops `initialize` and sessions: every request carries its revision and
the client's capabilities in `params._meta`, and a client learns about the server through
`server/discover`. It is opt-in — pass `stateless: true` and the server speaks it beside the
session revisions, on the same instance:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [
      ['name' => 'forecast', 'description' => "Tomorrow's forecast for a city.", 'inputSchema' => ['type' => 'object', 'properties' => ['city' => ['type' => 'string']]]]
   ],
   Caller: fn (string $name, array $arguments): array => [
      'content' => [['type' => 'text', 'text' => "Sunny in {$arguments['city']}, 24 °C."]],
      'isError' => false
   ],
   instructions: 'Call forecast for any weather question.',
   stateless: true,
   TTL: 60_000
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{"listChanged":false}},"instructions":"Call forecast for any weather question.","ttlMs":60000,"cacheScope":"private","_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Lisbon"}, "_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Porto"}}}');
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Sunny in Porto, 24 °C."}],"isError":false}}
```

Each request picks its era. `initialize` is always a session request, whatever it carries; a
request whose `params._meta` holds `io.modelcontextprotocol/protocolVersion` is stateless; any other
request is a session request and is answered exactly as before. With the switch off (the default)
every request is a session request and `server/discover` answers `-32601 Method not found` — so a
client that speaks both revisions probes, gets that error and falls back to `initialize`. Over
**[stdio](/manual/CLI/MCP/overview/)** this works as it is; the
**[Streamable HTTP route](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/)** reads the same switch
and serves stateless clients without a session, checking their headers against the body.

`server/discover` lists `MCP::STATELESS` as `supportedVersions` — never the session revisions,
which need `initialize` — with the same capabilities `initialize` declares and the
`instructions`. A stateless request is checked before any of your closures runs:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/list", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2099-01-01", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":4,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"supported":["2026-07-28"],"requested":"2099-01-01"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/list", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28"}}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Invalid params: _meta io.modelcontextprotocol/clientCapabilities (object) is required"}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 6, "method": "ping", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":6,"error":{"code":-32601,"message":"Method not found"}}
```

- A revision that is not a string, or client capabilities that are missing or not an object:
  `-32602 Invalid params`. A revision outside `MCP::STATELESS` — a session revision included:
  `-32022` (`MCP::UNSUPPORTED_VERSION`) with the supported and the requested revisions.
- `ping`, `notifications/initialized`, `resources/subscribe`, `logging/setLevel`,
  `subscriptions/listen` and `completion/complete` answer `-32601`: the core sends no
  server-initiated messages and declares no subscription.
- A batch that carries a stateless request is refused whole with one Invalid Request: the
  revision has no batches.

### What turning it on changes

Session clients see nothing new. For a stateless request:

- **The `Initializer` is never called.** There is no `initialize`, so a closure must not depend
  on what the `Initializer` stored in a session — the
  **[revision example](#store-the-revision-in-the-session)** below is for session clients only.
- **Every result is an object with its `resultType`.** The server adds `resultType: "complete"`
  unless your result carries one (`complete`, `input_required`), and adds its
  `io.modelcontextprotocol/serverInfo` to the result's `_meta` unless you set it — your other
  `_meta` keys stay. An object is taken exactly as `json_encode()` writes it (one it cannot
  encode, such as a cycle, is an internal error); an empty result (`[]`, `null`, an
  empty `stdClass`) becomes `{"resultType":"complete", …}`. A list, a scalar, another
  `resultType` or a `_meta` that is not an object is an internal error, handed to the Reporter.
- **Cache hints.** `server/discover`, `tools/list`, `resources/list`,
  `resources/templates/list`, `resources/read` and `prompts/list` carry `ttlMs` (the `TTL`
  argument, in milliseconds, `0` by default: stale at once) and `cacheScope` (the `scope`
  argument, `private` by default). A `public` result may be shared by caches across
  authorization contexts — use it only for answers that are the same for every caller. A negative
  `TTL` or another scope throws `InvalidArgumentException`.
- **An unknown resource is `-32602`.** A `JSON\Fault(MCP::RESOURCE_NOT_FOUND, …)` raised by your
  `Reader` is answered `-32602 Invalid params`, with its message and data; session requests keep
  `-32002`.
- **Tools annotated with `x-mcp-header` are not supported.** On Streamable HTTP such a tool
  needs its arguments mirrored in `Mcp-Param-{Name}` headers, which this release does not
  validate. A stateless `tools/list` leaves out every tool whose `inputSchema` uses the key
  `x-mcp-header` anywhere, handing each to the Reporter by name, and a stateless `tools/call` of
  one answers `-32602 Unknown tool` without reaching the `Caller`. For that check, every
  stateless `tools/call` asks the `Lister` for the tools first. Session requests list and call
  them as before.

### The request metadata in your closures

A closure that needs the request's `_meta` — the client's name, its capabilities — declares one
more parameter after its usual ones, untyped or typed to take an array (`array`, `mixed`,
`null|array`). On a stateless request it receives the `_meta` there; on a session request it is
called exactly as before, so give that parameter a default:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: function (string $name, array $arguments, mixed $context, array $meta = []): array {
      $client = $meta['io.modelcontextprotocol/clientInfo']['name'] ?? 'a session client';

      return ['content' => [['type' => 'text', 'text' => "Hello, {$client}."]], 'isError' => false];
   },
   stateless: true
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "hello", "_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": {"name": "Desktop", "version": "2.0"}}}}');
// {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","content":[{"type":"text","text":"Hello, Desktop."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "hello"}}');
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Hello, a session client."}],"isError":false}}
```

Only a closure that declares exactly that one extra parameter receives it: one that stops at
`$context` (or before it) keeps its arguments, one whose extra parameter is typed otherwise keeps
its default, and a variadic closure or a first-class callable of a PHP function (`array_values(...)`)
never receives it. The server reads each closure's parameters once, when it is built.

## Sessions and identity: the context

The server keeps no per-client state: what belongs to one client — its session, its identity —
is the transport's, and travels with each call as its context, the second argument of
`handle()`. Every closure you give receives it as its last argument: `Lister($context)`,
`Caller($name, $arguments, $context)`, `Initializer($revision, $params, $context)`, and so on
(see the **[Reference](#reference)**). A closure that does not need it leaves that parameter out.

### Store the revision in the session

This applies to session clients only: a stateless request has no `initialize`, so the
`Initializer` never runs for it.

The revision agreed at `initialize` is the transport's to keep. Pass an `Initializer` —
`fn (string $revision, array $params, mixed $context): void`. It is told the revision answered
at `initialize` and the client's params, with the call's context — so it stores them into the
session it receives:

```php
use Bootgly\API\RPC\MCP;

// ! The transport's sessions, by `Mcp-Session-Id`
$Sessions = [
   'c0ffee' => new ArrayObject(),
   'decaf' => new ArrayObject()
];

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments, ArrayObject $Session): array => [
      'content' => [['type' => 'text', 'text' => "Speaking {$Session['revision']} with {$Session['client']}."]],
      'isError' => false
   ],
   Initializer: function (string $revision, array $params, ArrayObject $Session): void {
      $Session['revision'] = $revision;
      $Session['client'] = $params['clientInfo']['name'] ?? 'unknown';
   }
);

// @ The transport, for each message: find its session and pass it as the context
echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26", "clientInfo": {"name": "Inspector", "version": "1.0"}}}', $Sessions['c0ffee']);
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "clientInfo": {"name": "Desktop", "version": "2.0"}}}', $Sessions['decaf']);
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "status"}}', $Sessions['c0ffee']);
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Speaking 2025-03-26 with Inspector."}],"isError":false}}

print_r($Sessions['c0ffee']->getArrayCopy());
// Array
// (
//     [revision] => 2025-03-26
//     [client] => Inspector
// )
```

The session must be an object (here an `ArrayObject`) for the `Initializer` to write into it: a
PHP array passed as the context is a copy. Later messages of that session can then be checked
against the stored revision — for example the `MCP-Protocol-Version` header that Streamable HTTP
clients send on the requests after `initialize`, from revision `2025-06-18` on.

Do not select the session through shared state instead — a variable the closures capture by
reference, or a property set before each `handle()`. One server instance serves every client of
a worker, and their requests interleave: while one call waits on I/O inside a Fiber, another
request can run and overwrite that shared value, and the first call then writes into, or reads
from, the other client's session. The context of a call cannot change under it.

### Authorize by identity

The identity works the same way. Pass the authenticated principal as the context, and let the
`Lister` show, and the `Caller` run, only what that caller may use:

```php
use Bootgly\API\RPC\MCP;
use Bootgly\API\Security\Identity;

$MCP = new MCP(
   name: 'Orders',
   version: '1.0.0',
   Lister: fn (Identity $Identity): array => $Identity->check('orders:write') === false ? [] : [
      ['name' => 'cancel', 'description' => 'Cancel an order.', 'inputSchema' => ['type' => 'object', 'properties' => ['order' => ['type' => 'integer']]]]
   ],
   Caller: function (string $name, array $arguments, Identity $Identity): array {
      // ? Listing a tool is not enough: check the caller again on every call
      if ($Identity->check('orders:write') === false) {
         return ['content' => [['type' => 'text', 'text' => 'Not allowed.']], 'isError' => true];
      }

      return ['content' => [['type' => 'text', 'text' => "Order {$arguments['order']} cancelled by {$Identity->id}."]], 'isError' => false];
   }
);

$Ada = new Identity('ada', scopes: ['orders:write']);
$Bob = new Identity('bob');

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}', $Bob);
// {"jsonrpc":"2.0","id":1,"result":{"tools":[]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "cancel", "arguments": {"order": 42}}}', $Bob);
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Not allowed."}],"isError":true}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "cancel", "arguments": {"order": 42}}}', $Ada);
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Order 42 cancelled by ada."}],"isError":false}}
```

When the closures need both, pass one object that holds the session and the identity. Over HTTP,
the route hands `$Request->identity` — the principal an authentication guard exposed — or such
an object to `handle()`, as the
**[HTTP recipe](/manual/API/RPC/JSON/overview/#serve-it-over-http)** of the JSON-RPC page does.

## Resources and prompts

Resources and prompts are optional. Each pair turns on only when both of its closures are given:

- `Resources` (the list) **and** `Reader` (read one) add `resources/list`,
  `resources/templates/list` and `resources/read`, and the `resources` capability. `Templates`,
  the resource templates, is optional: without it, `resources/templates/list` answers an empty
  list.
- `Prompts` (the list) **and** `Prompter` (build one) add `prompts/list` and `prompts/get`, and
  the `prompts` capability.

Give only one closure of a pair and its methods stay out: the client gets `Method not found`.

```php
use Bootgly\API\RPC\JSON;
use Bootgly\API\RPC\JSON\Fault;
use Bootgly\API\RPC\MCP;

$notes = [
   'notes://welcome' => 'Welcome to the team!',
   'notes://deploy' => 'Deploys run on Fridays.'
];

$MCP = new MCP(
   name: 'Notes',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => throw new Fault(JSON::INVALID_PARAMS, "Unknown tool: {$name}"),
   Resources: fn (): array => [
      ['uri' => 'notes://welcome', 'name' => 'welcome', 'mimeType' => 'text/plain'],
      ['uri' => 'notes://deploy', 'name' => 'deploy', 'mimeType' => 'text/plain']
   ],
   Templates: fn (): array => [
      ['uriTemplate' => 'notes://{slug}', 'name' => 'note', 'mimeType' => 'text/plain']
   ],
   Reader: function (string $URI) use ($notes): array {
      // ?
      if (isSet($notes[$URI]) === false) {
         throw new Fault(MCP::RESOURCE_NOT_FOUND, 'Resource not found', ['uri' => $URI]);
      }

      return [
         ['uri' => $URI, 'mimeType' => 'text/plain', 'text' => $notes[$URI]]
      ];
   },
   Prompts: fn (): array => [
      [
         'name' => 'summarize',
         'description' => 'Summarize one note.',
         'arguments' => [['name' => 'slug', 'required' => true]]
      ]
   ],
   Prompter: function (string $name, array $arguments): array {
      // ?
      if ($name !== 'summarize' || is_string($arguments['slug'] ?? null) === false) {
         throw new Fault(JSON::INVALID_PARAMS, "Unknown prompt or missing slug: {$name}");
      }

      return [
         'description' => 'Summarize one note.',
         'messages' => [
            [
               'role' => 'user',
               'content' => ['type' => 'text', 'text' => "Summarize the note notes://{$arguments['slug']}."]
            ]
         ]
      ];
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25"}}');
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":false},"resources":{"listChanged":false,"subscribe":false},"prompts":{"listChanged":false}},"serverInfo":{"name":"Notes","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "resources/read", "params": {"uri": "notes://deploy"}}');
// {"jsonrpc":"2.0","id":4,"result":{"contents":[{"uri":"notes://deploy","mimeType":"text/plain","text":"Deploys run on Fridays."}]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": {"uri": "notes://missing"}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32002,"message":"Resource not found","data":{"uri":"notes://missing"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 7, "method": "prompts/get", "params": {"name": "summarize", "arguments": {"slug": "deploy"}}}');
// {"jsonrpc":"2.0","id":7,"result":{"description":"Summarize one note.","messages":[{"role":"user","content":{"type":"text","text":"Summarize the note notes://deploy."}}]}}
```

The server wraps the lists — `resources`, `resourceTemplates`, `prompts` — and the `Reader`'s
answer as `contents`; the `Prompter` returns the whole `prompts/get` result (`description`,
`messages`). For an unknown URI, raise `MCP::RESOURCE_NOT_FOUND`; for an unknown prompt or
missing arguments, `JSON::INVALID_PARAMS`. `resources/read` itself refuses a missing or empty
`uri`, and `prompts/get` a missing `name` or `arguments` that are not an object, with
`-32602 Invalid params`.

## Empty results

An empty MCP result is a JSON object on the wire. When a protocol method or one of your closures
returns exactly `[]` or `null` as the whole result, the server sends `{}`. Only those two values
change: any other result — `0`, `false`, a string, a non-empty list — is sent as it is:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): mixed => match ($name) {
      'count' => 0,
      'cities' => ['Lisbon', 'Porto'],
      default => []
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "ping"}');
// {"jsonrpc":"2.0","id":1,"result":{}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "anything"}}');
// {"jsonrpc":"2.0","id":2,"result":{}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/list"}');
// {"jsonrpc":"2.0","id":3,"result":{"tools":[]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "count"}}');
// {"jsonrpc":"2.0","id":4,"result":0}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "cities"}}');
// {"jsonrpc":"2.0","id":5,"result":["Lisbon","Porto"]}
```

A `tools/call` result should still be the object MCP defines (`content`, `isError`): the server
does not fix a result that is not one. The rule covers the whole result only. A nested empty array still encodes as `[]`, so a tool
without arguments declares its schema's `properties` as a `stdClass`:

```php
'inputSchema' => ['type' => 'object', 'properties' => new stdClass]
// "inputSchema":{"type":"object","properties":{}}
```

## Internal errors and batches

The server builds its `JSON` dispatcher with your `Reporter` and `batch`, so they work as on the
**[JSON-RPC](/manual/API/RPC/JSON/overview/)** page: an unexpected `Throwable` in a closure becomes
`-32603 Internal error` for the client and reaches the Reporter for your logs, with the call's
context — `fn (Throwable $Throwable, array $request, mixed $context): void`.

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => throw new RuntimeException('upstream API key rejected'),
   Reporter: function (Throwable $Throwable, array $request, mixed $context): void {
      $session = $context['session'] ?? '-';

      error_log("MCP {$request['method']} [{$session}]: {$Throwable->getMessage()}");
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "forecast"}}', ['session' => 'c0ffee']);
// logged:  MCP tools/call [c0ffee]: upstream API key rejected
// {"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"Internal error"}}
```

The Reporter must not throw: an exception it raises is dropped, so the response still goes out.

Batches are accepted up to `batch` requests (100 by default). The MCP revision `2025-03-26`
allows JSON-RPC batches and later revisions removed them; `batch: 0` refuses every batch.
`initialize` is never accepted inside a batch: a batch that carries it is refused whole, before
any method runs, with a single Invalid Request:

```php
echo $MCP->handle('[
   {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}},
   {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
]');
// {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}
```

`notifications/initialized` and `notifications/cancelled` are accepted and answer nothing.

## Transports

Bootgly ships the two MCP transports around this core, so an application only writes its
closures:

- **Streamable HTTP** — `Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\MCP`, a route handler:
  `$Router->route('/mcp', new MCP($Server), [GET, POST, DELETE])`. It issues and checks
  `Mcp-Session-Id` (sessions shared across workers, bound to the authenticated principal),
  checks `MCP-Protocol-Version` and `Origin`, answers JSON or an event stream after `Accept`,
  and serves the `GET` listening stream and `DELETE` — and, with `stateless: true`, stateless
  clients without a session. Each call's context is the `Request`.
  See **[MCP over HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/)**.
- **stdio** — `Bootgly\CLI\MCP`, for a server an MCP client launches as a child process:
  one message per line on stdin, one answer per line on stdout, everything else on stderr.
  See **[MCP over stdio](/manual/CLI/MCP/overview/)**.

## What stays outside

The class is the protocol core only. The application, or the transport around it, owns:

- **The transport.** Streamable HTTP or stdio: reading messages, writing answers, and the
  transport's own rules (session ids, `Origin` checks, streams) — the
  **[transports](#transports)** above do it. `handle()` returns `null` when nothing is owed —
  an HTTP transport answers `202`, stdio writes nothing.
- **Sessions.** The server keeps no per-client state; pass the transport's session as the
  context, and let the `Initializer` store the revision into it (session revisions only).
- **Authentication and authorization.** Check who is calling before the payload reaches
  `handle()`, pass that identity as the context, and decide inside the `Lister` and the `Caller`
  which tools that caller may see and run.

Because it keeps no per-client state, one instance can serve every client of a worker.

## Reference

### MCP

```php
public function __construct (
   string $name,
   string $version,
   Closure $Lister,
   Closure $Caller,
   null|string $instructions = null,
   null|Closure $Resources = null,
   null|Closure $Templates = null,
   null|Closure $Reader = null,
   null|Closure $Prompts = null,
   null|Closure $Prompter = null,
   null|Closure $Initializer = null,
   null|Closure $Reporter = null,
   int $batch = 100,
   bool $stateless = false,
   int $TTL = 0,
   string $scope = 'private'
)
```

Creates the server and its `JSON` dispatcher. `$name` and `$version` are sent as `serverInfo`;
`$instructions`, when given, as `instructions`. The closures — each receives the call's
`$context` as its last argument, and may leave it out:

| Closure | Shape | Answers |
|---|---|---|
| `Lister` | `fn (mixed $context): array` | The tools, each `['name' => …, 'description' => …, 'inputSchema' => …]`; sent as `tools`. |
| `Caller` | `fn (string $name, array $arguments, mixed $context): mixed` | The `tools/call` result (`content`, `isError`). |
| `Resources` | `fn (mixed $context): array` | The resources (`uri`, `name`, …); sent as `resources`. Needs `Reader`. |
| `Templates` | `fn (mixed $context): array` | The resource templates (`uriTemplate`, …); sent as `resourceTemplates`. |
| `Reader` | `fn (string $URI, mixed $context): array` | The contents of one resource; sent as `contents`. Needs `Resources`. |
| `Prompts` | `fn (mixed $context): array` | The prompts (`name`, `arguments`, …); sent as `prompts`. Needs `Prompter`. |
| `Prompter` | `fn (string $name, array $arguments, mixed $context): mixed` | The `prompts/get` result (`messages`, …). Needs `Prompts`. |
| `Initializer` | `fn (string $revision, array $params, mixed $context): void` | Told the agreed revision and the client's params at `initialize`, to store in the session it receives. |

`$Reporter` and `$batch` are passed to the `JSON` dispatcher unchanged — the Reporter is called
as `fn (Throwable $Throwable, array $request, mixed $context): void` and must not throw; a
negative `$batch` throws `InvalidArgumentException`. `$stateless` turns on the stateless revision
(`MCP::STATELESS`); `$TTL` (milliseconds) and `$scope` (`private` or `public`) are the
`ttlMs`/`cacheScope` of its cacheable results — a negative `$TTL` or another scope throws
`InvalidArgumentException`. On a stateless request, a closure that declares one more parameter
after its shape (untyped, `array`, `mixed`, `null|array`) receives the request's `_meta` there.

```php
public function handle (string $payload, mixed $context = null): null|string
```

Answers a raw MCP payload (JSON-RPC 2.0). `$context` is what belongs to this call — the client's
session, its identity — and is handed to every application closure and to the Reporter; nothing
of it is stored. Returns the JSON response, or `null` when only notifications came in. A result
of `[]` or `null` is sent as `{}`; a batch that carries `initialize` answers a single Invalid
Request and runs no method. With `stateless` on, a request whose `params._meta` holds
`io.modelcontextprotocol/protocolVersion` is answered statelessly — checked, normalized, and
refused inside a batch.

```php
public static function negotiate (mixed $requested): string
```

Returns the revision to speak for the `protocolVersion` a client sent: the same one when it is
in `MCP::VERSIONS`, the newest otherwise.

```php
public const array VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
```

The session revisions this server speaks (opened with `initialize`), newest first.

```php
public const array STATELESS = ['2026-07-28'];
```

The stateless revisions this server speaks when `stateless` is on, newest first — what
`server/discover` lists as `supportedVersions` and `-32022` as `supported`.

```php
public const int RESOURCE_NOT_FOUND = -32002;
```

MCP's error code for an unknown resource URI, for the `Reader` to raise in a `JSON\Fault`. A
stateless request gets it as `-32602`.

```php
public const int HEADER_MISMATCH = -32020;
```

MCP's error code for an HTTP header that disagrees with the request body.

```php
public const int MISSING_CAPABILITY = -32021;
```

MCP's error code for a request that needs a client capability the client did not declare in its
`_meta` — raise it in a `JSON\Fault` with `['requiredCapabilities' => […]]` as data.

```php
public const int UNSUPPORTED_VERSION = -32022;
```

MCP's error code for a stateless revision this server does not speak; the server raises it
itself, with `supported` and `requested` as data.

```php
public private(set) string $name;
```

The server name, sent as `serverInfo.name`.

```php
public private(set) string $version;
```

The server version, sent as `serverInfo.version`.

```php
public private(set) null|string $instructions;
```

The instructions sent at `initialize` and `server/discover`, or `null` when none were given.

```php
public private(set) bool $stateless;
```

Whether the stateless revision is served beside the session ones.

```php
public private(set) int $TTL;
```

The `ttlMs` of the stateless cacheable results, in milliseconds.

```php
public private(set) string $scope;
```

The `cacheScope` of the stateless cacheable results: `private` or `public`.

```php
public private(set) JSON $JSON;
```

The JSON-RPC dispatcher the protocol methods are registered on, for introspection — for example,
`$MCP->JSON->batch` is the batch limit. Answer payloads through `$MCP->handle()`, never
`$MCP->JSON->handle()`: only the former refuses what MCP forbids, such as `initialize` inside a
batch.

### Methods answered

| Method | Present | Result |
|---|---|---|
| `server/discover` | `stateless` on; stateless requests only | `supportedVersions`, `capabilities`, `instructions` |
| `initialize` | always; session requests only | `protocolVersion`, `capabilities`, `serverInfo`, `instructions` |
| `notifications/initialized` | always; session requests only | nothing (notification) |
| `notifications/cancelled` | always | nothing (notification) |
| `ping` | always; session requests only | `{}` |
| `tools/list` | always | `tools` |
| `tools/call` | always | the `Caller`'s result |
| `resources/list` | `Resources` and `Reader` | `resources` |
| `resources/templates/list` | `Resources` and `Reader` | `resourceTemplates` |
| `resources/read` | `Resources` and `Reader` | `contents` |
| `prompts/list` | `Prompts` and `Prompter` | `prompts` |
| `prompts/get` | `Prompts` and `Prompter` | the `Prompter`'s result |

A stateless request gets each result with its `resultType` and the server in `_meta`, and the
cacheable ones with `ttlMs` and `cacheScope`.
