# MCP over HTTP

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\MCP` puts an **[MCP server](/manual/API/RPC/MCP/overview/)**
on one route of the HTTP server, speaking the Model Context Protocol's **Streamable HTTP**
transport: the client posts JSON-RPC messages, gets JSON (or an event stream) back, keeps a
session through the `Mcp-Session-Id` header, may listen on a `GET` stream and ends the session
with `DELETE` — or, with the stateless revision `2026-07-28` turned on, posts each request
without a session. Sessions, header rules, `Accept` negotiation and the `Origin` check are
handled for you; your code only writes the tools.

## Serve MCP on a route

Build the server core with your tools, wrap it in the transport, and route `GET`, `POST` and
`DELETE` of one path to it:

```php
use Bootgly\API\RPC;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\MCP;

return static function (Request $Request, Response $Response, Router $Router): Generator
{
   $Server = new RPC\MCP(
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
      Caller: fn (string $name, array $arguments): array => [
         'content' => [['type' => 'text', 'text' => "Sunny in {$arguments['city']}, 24 °C."]],
         'isError' => false
      ]
   );

   yield $Router->route('/mcp', new MCP($Server), [GET, POST, DELETE]);
};
```

The core and the transport are built once per worker and serve every client of it. Point an
MCP client at `http://localhost:8080/mcp` (Streamable HTTP) and it can list and call
`forecast`.

The class is named `MCP`, like the server core. Import the core's namespace instead of its
class — `use Bootgly\API\RPC;` and `new RPC\MCP(…)` — and both names stay free of aliases.

## A session, step by step

`initialize` opens the session: the answer carries a fresh `Mcp-Session-Id`, which the client
sends on every later request.

```bash
curl -i http://localhost:8080/mcp \
   -H 'Content-Type: application/json' \
   -H 'Accept: application/json, text/event-stream' \
   -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
# HTTP/1.1 200 OK
# Mcp-Session-Id: 4f0c5b8e2d7a91c3e6b0a4d2f8c1e937
# Content-Type: application/json
# …
# {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"}}}
```

Then the client confirms it is ready — a notification, so the answer is `202 Accepted` with no
body — and works with the tools:

```bash
curl -i http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'Mcp-Session-Id: 4f0c5b8e2d7a91c3e6b0a4d2f8c1e937' -H 'MCP-Protocol-Version: 2025-06-18' \
   -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
# HTTP/1.1 202 Accepted

curl http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'Mcp-Session-Id: 4f0c5b8e2d7a91c3e6b0a4d2f8c1e937' -H 'MCP-Protocol-Version: 2025-06-18' \
   -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"forecast","arguments":{"city":"Lisbon"}}}'
# {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false}}
```

Finally it ends the session:

```bash
curl -i -X DELETE http://localhost:8080/mcp -H 'Mcp-Session-Id: 4f0c5b8e2d7a91c3e6b0a4d2f8c1e937'
# HTTP/1.1 204 No Content
```

## Sessions

- The id is 128 random bits (32 lowercase hex characters), issued only by a successful
  `initialize`. An id the client sends on `initialize` is ignored — never adopted.
- Every other request must carry it: without it the answer is `400`; with an id that is
  malformed, unknown, ended, expired or opened by another principal (see below), `404`. A
  client that gets `404` starts over with `initialize`.
- `MCP-Protocol-Version`, when the client sends it, must equal the revision agreed at
  `initialize`; any other value is `400`. A client that does not send it (revision
  `2025-03-26`) is served.
- A session expires after `TTL` seconds without a request (`3600` by default); each request
  renews it, and an open listening stream counts as one: while it is open the session does not
  expire. While `GET` streams are enabled (`streams` above `0`), each renewal grants at least
  15 seconds — a stream's lease — however short the `TTL`. Until its first request after
  `initialize` a session is provisional and lasts `TTL` seconds, 60 at most, so sessions a
  client opens and never uses leave the store within a minute.

Sessions live in an ABI **[Cache](/guide/cache/overview/)**. By default it is a 1 MiB
shared-memory segment of their own on the host (the `shared` driver, segment derived from
`Bootgly\ABI\Context::identify()` — falling back to `BOOTGLY_WORKING_DIR` / `__DIR__` — and the
effective UID, keys prefixed with `Context::qualify('mcp:')` so mounted projects get `<scope>:mcp:`) —
never the segment other caches such as RateLimit share, and never shared across sibling projects or
runtime users — so a session opened on one worker is resumed on any other worker of the same host
and project. The internal sweep-throttle segment (`Stamps`) is also keyed by project context and
effective UID (plus the session store's driver, segment, and prefix). When the workers span several
hosts, give the transport a Cache they all reach:

```php
use Bootgly\ABI\Resources\Cache;

$MCP = new MCP(
   $Server,
   Cache: new Cache(['driver' => 'redis', 'host' => '10.0.0.5', 'prefix' => 'mcp:']),
   TTL: 900
);
```

The shared-memory segment has a fixed size (1 MiB, about 5,000 sessions), and `initialize` is
the one request that needs no session. A store that cannot hold one more session answers
`initialize` with `503`. Sweeping expired sessions out of a full store visits every session, so a store is swept by one worker at a
time, at most once every 4 to 5 seconds, and `initialize` is served again once a sweep frees
room. Open streams are kept inside the session records and never add an entry to the store. A client that
keeps sending unused `initialize` calls can keep the store full, and new sessions refused, for
as long as it keeps going: on an endpoint open to untrusted clients, put an authentication guard
and a **[RateLimit](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)** in front of the
route. A client allowed 60 requests a minute holds at most about 60 sessions it never uses, so
about 60 such clients fill the store. A session that is used lives for the whole `TTL`, so size
`TTL` to how long your clients really stay idle. For more sessions, give the transport a Redis
Cache, or an injected `shared` one with a larger `size`. A segment keeps the size it was created with until it is removed (`ipcrm`) or
the host reboots.

## Without a session: the stateless revision

The MCP revision `2026-07-28` has no `initialize` and no session: every request names its
revision and the client's capabilities in `params._meta`, and mirrors a few body fields in
headers. Turn it on in the server core — `stateless: true`, see
**[The stateless revision](/manual/API/RPC/MCP/overview/)** — and the same route serves both kinds
of client:

```php
$Server = new RPC\MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [/* … */],
   Caller: fn (string $name, array $arguments): array => [/* … */],
   stateless: true
);

yield $Router->route('/mcp', new MCP($Server), [GET, POST, DELETE]);
```

A stateless client discovers the server and calls tools with plain `POST`s — no session id to
keep:

```bash
curl http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: server/discover' \
   -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
# {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{"listChanged":false}},"ttlMs":0,"cacheScope":"private","_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

curl http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: tools/call' -H 'Mcp-Name: forecast' \
   -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"forecast","arguments":{"city":"Lisbon"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
# {"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}
```

**Which client is which.** A `POST` takes the sessionless path when its body names the revision
(`params._meta` holds `io.modelcontextprotocol/protocolVersion`), or when it carries no
`Mcp-Session-Id` and its `MCP-Protocol-Version` is not a session revision (`RPC\MCP::VERSIONS`).
Everything else — `initialize`, a request with a session — is a session request, answered exactly
as before. With `stateless` off (the default), the route answers as it always did: a stateless
request without a session is refused `400` for its missing `Mcp-Session-Id`, so a client that
speaks both revisions falls back to `initialize`.

**The headers must agree with the body.** Before the call reaches your closures:

- `MCP-Protocol-Version` is required, equal to the body's revision and one of
  `RPC\MCP::STATELESS`;
- `Mcp-Method` is required and equal to `method`;
- `Mcp-Name` is required for `tools/call` and `prompts/get` (equal to `params.name`) and for
  `resources/read` (equal to `params.uri`). A value that is not plain ASCII comes as
  `=?base64?…?=` (that exact case) and is decoded first. On any other method it is not
  compared;
- each of the three is sent once, values are compared case-sensitively, and a value with
  characters a header may not carry is refused.

A notification (a `notifications/*` message without an `id`) needs none of these headers, but one it
sends must agree with its body the same way, and its `_meta` must still name a stateless revision.
It is answered `202`. Any other message without an `id` is refused (`400`, `-32600`) and never
reaches your closures.

**No session.** On the sessionless path no session is opened, resumed or renewed, and no
`Mcp-Session-Id` is sent back. One the client sends anyway — a live session of its own included —
is ignored and removed from the request your closures receive: a session client that sends a
stateless header with a modern body is served sessionless, and its session stays as it was. Origin, `Accept`, the body bound, the caller's
identity (each request is authenticated on its own) and the deferred call are the same as for
session clients. `GET` and `DELETE` serve session clients only.

**Status codes.** Refusals carry the request's `id` and an MCP error code; the answer's status
follows its error:

| Status | When |
|---|---|
| `200` | A result, or any other error — `-32602` for an unknown resource, an invalid tool argument |
| `202` | A notification |
| `400` | `-32020` a header missing, repeated, malformed or different from the body · `-32022` a revision the server does not speak (`data.supported`, `data.requested`) · `-32021` raised by your closure (`MCP::MISSING_CAPABILITY`) · `-32602` no revision or capabilities in `_meta` · `-32600` a body that is not one request (a batch), or a request without an `id` that is not a notification · `-32700` a body that is not JSON |
| `404` | `-32601` an unknown method, or one the revision removed (`ping`, `resources/subscribe`…) |

```bash
curl -i http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'MCP-Protocol-Version: 2099-01-01' -H 'Mcp-Method: tools/list' \
   -d '{"jsonrpc":"2.0","id":3,"method":"tools/list"}'
# HTTP/1.1 400 Bad Request
# …
# {"jsonrpc":"2.0","id":3,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"supported":["2026-07-28"],"requested":"2099-01-01"}}}
```

An answer that is not `200` is always `application/json`; a `200` — a result, or an error such as
an unknown resource — follows the client's `Accept`.

**Tools with `x-mcp-header`.** A tool whose `inputSchema` asks clients to mirror an argument in an
`Mcp-Param-{Name}` header is not supported in this version: the core leaves it out of a stateless
`tools/list` and answers a stateless call of it as an unknown tool, and the transport never reads
`Mcp-Param-*` headers. Session clients still see and call it.

**Cancellation.** A client that closes the connection before its call starts — while a
middleware in front of the route still waits, say — never has the call run. A running call that
awaits I/O (a database query, an HTTP request) is abandoned at that await: by default in 1.x
(`deferredEviction: false`), the Fiber never resumes and only its `finally` blocks run; with
`Response\Configs(deferredEviction: true)`, the await throws `Response\Eviction` so `finally`
cleanups can await asynchronously without holding the worker (any `catch (Throwable)` in a tool
must rethrow `Eviction`). Because `Eviction` implements `Bootgly\ACI\Events\Abandonment`, the
JSON-RPC dispatcher lets it pass through without catching it as `-32603` or calling `Reporter` —
so in a batch (`2025-03-26` or `2024-11-05`), remaining calls that had not started never run. A
call that never awaits cannot be stopped (PHP cannot interrupt a running closure) and finishes its
work. Either way, nothing is written after the client left.

**Extensions and Agent Skills.** The methods of the server's
**[protocol extensions](/manual/API/RPC/MCP/overview/#protocol-extensions)** — the ready-made
**[Agent Skills](/manual/API/RPC/MCP/overview/#serve-agent-skills)** included — take the same
sessionless path, under the same header rules: `Mcp-Name` is compared only on `tools/call`,
`prompts/get` and `resources/read` (so reading `skill://…` sends the URI there), and is not
compared on an extension's own method — a Tasks client's `taskId` passes as it is. A `-32021`
raised by an extension is a `400`, an unknown extension method a `404`, and a skill the
`Authorizer` denies is a `200` with the unknown-skill error, like a missing one. The context the
`Authorizer` receives is the `Request`.

## Who is calling

Put an authentication guard in front of the route. The transport binds each session to the
principal that opened it — `$Request->identity`, as the guard exposed it — so a session id
alone cannot be replayed by another user: a request for that session from anyone else is
`404`.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Guard = new Authentication(new Authenticating(
   new Bearer(Resolver: fn (string $token): null|string => Tokens::find($token)?->user)
));

yield $Router->route('/mcp', new MCP($Server), [GET, POST, DELETE], middlewares: [$Guard]);
```

The principal is compared by fingerprint (SHA-256): an `API\Security\Identity` by its `id`, a
string or integer identity by its value — an integer and the string of its digits are two
principals: the user `7` cannot resume the session of the user `"7"` — and no identity (`null`) as
the anonymous principal.
A user row binds by its `id` too — an array with an `id` key, or an object with a public `id`
property: a non-empty string `id` binds as an `Identity` with that id would (the row and the
`Identity` resume each other's session; the bare string does not), and an integer `id` as that
integer, so `['id' => 7]` and `['id' => '7']` stay two principals. Any other identity — an array
or object without such an `id` (none, empty, a float, a bool, a private or magic property), an
empty string, an `Identity` with an empty `id`, a float or a bool — is a wiring error: the
request is answered `500` before a session opens.

Each call reaches your closures with the **`Request`** as its context — the last argument of
the `Lister`, the `Caller` and the others — so a tool can read who is calling:

```php
use Bootgly\API\Security\Identity;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

$Server = new RPC\MCP(
   name: 'Orders',
   version: '1.0.0',
   Lister: fn (Request $Request): array => $Request->identity instanceof Identity
      && $Request->identity->check('orders:write') ? [/* … */] : [],
   Caller: function (string $name, array $arguments, Request $Request): array {
      // ? Check the caller again on every call
      // …
   }
);
```

The call runs as **[deferred work](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)**: a tool
may await asynchronous I/O — a database pool, an HTTP client — without blocking the worker.
The `Request` it receives is that work's snapshot. Reached inside a deferral that is already
running — behind a middleware that deferred, or from deferred work — the transport runs its
work right there, on that deferral's snapshot, instead of deferring again (unless it has a
`timeout` of its own — see **[Bounds](#bounds)**).

To let a browser client (or the MCP Inspector) read the session and challenge headers, add the
`CORS` middleware with `Mcp-Session-Id` exposed, as in
**[Protecting an MCP endpoint](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)**.

### Authenticate with a token stored in a database

A guard that must wait for I/O — a token looked up in a database — runs in the **deferring
mode** of `Authentication` (`deferred: true`): the middleware defers the request once and runs
its guards inside that deferral, on its **`Request` snapshot**, so the query suspends the
deferral instead of blocking the worker.

```php
use const Bootgly\WPI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Authentication = new Authentication(new Authenticating(
   new Bearer(
      Resolver: function (string $token, Request $Request): mixed {
         // ! Inside the deferral, WPI->Response is the deferred Response
         $WPI = WPI;

         return $WPI->Response->Database
            ->fetch('SELECT user_id FROM access_tokens WHERE token = ?', [$token])
            ->cell;
      },
      metadata: 'https://mcp.example.com/.well-known/oauth-protected-resource'
   )
), deferred: true);

yield $Router->route('/mcp', new MCP($Server), [GET, POST, DELETE], middlewares: [$Authentication]);
```

A request with no token gets the `401` challenge at once, without deferring; an unknown token
(`null`) gets the `401` with `error="invalid_token"` from inside the deferral — both with
`resource_metadata` when `metadata` is set. The identity the guard resolves is set on the
snapshot, and the transport runs inside the same deferral on that snapshot (with a `timeout` of
its own, in a nested deferral on a copy of it — see **[Bounds](#bounds)**), so the session binds
to it on `POST`, `GET` and `DELETE` alike: another user's token on that session is `404`. The
lookup is bounded by the mode's `timeout` (5 seconds by default): past it, the request is
answered `503`. See **[Guards that wait for I/O](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)**
on the Authentication page.

The metadata document you serve at the `metadata` URL MUST carry `resource` equal to this
route's MCP URL (`"resource": "https://mcp.example.com/mcp"`, beside `authorization_servers`):
MCP clients check it and refuse a document that names another resource. Served at
`https://mcp.example.com/.well-known/oauth-protected-resource`, it reads:

```json
{
   "resource": "https://mcp.example.com/mcp",
   "authorization_servers": ["https://auth.example.com"]
}
```

To call another MCP server from your application, see the
**[MCP client over HTTP](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)**.

#### Without the middleware

The mode is the way to authenticate with a guard that waits. The variants below are lower
level — for a handler that resolves the identity itself. Two rules keep them correct:

- **Set the identity on the snapshot, never on the live `$Request`.** The middleware's `$Request`
  is the per-connection Request; the deferral already captured its snapshot, so an identity set
  on the live one afterwards never reaches the transport — the session would bind to the
  anonymous principal, and any client could drive it.
- **Answer on the `$Response` you receive.** Inside a deferral, a new `Response` the handler
  returns is not adopted (the client gets an empty `200`). `Router\MCP` answers on the one it
  receives.

To call a guard yourself, `authenticate()` sets the identity on the snapshot and `challenge()`
writes the `401` onto the deferred Response:

```php
return $Response->defer(function (Response $Response, Request $Snapshot) use ($Bearer, $next): void {
   if ($Bearer->authenticate($Snapshot)) {
      $next($Snapshot, $Response);

      return;
   }

   $Bearer->challenge($Response);
});
```

The handler can do it too: it defers, resolves the identity, sets it on the snapshot and invokes
the transport from inside — the transport runs in that deferral (or, with a `timeout` of its own,
in a nested one):

```php
$Transport = new MCP($Server);

yield $Router->route('/mcp', function (Request $Request, Response $Response) use ($Transport): Response {
   return $Response->defer(function (Response $Response, Request $Snapshot) use ($Transport): void {
      $Snapshot->identity = $Response->Database
         ->fetch('SELECT user_id FROM api_keys WHERE key = ?', [(string) $Snapshot->Header->get('X-Api-Key')])
         ->cell;
      if ($Snapshot->identity === null) {
         $Response(code: 401);

         return;
      }

      $Transport($Snapshot, $Response);
   });
}, [GET, POST, DELETE]);
```

Inside a tool, `WPI->Response` is the deferred Response the call runs on — its resources
(`Database`, `KV`, …) included — and `WPI->Response->Request` is the same snapshot the tool gets
as its context, so `WPI->Response->Request->identity` is the caller.

## Bounds

Two bounds are off by default: a budget for the work of each `POST`, and a cap on the live
sessions of each caller.

```php
$MCP = new MCP($Server, timeout: 10, sessions: 5);
```

### A budget for each `POST`

`timeout` is the number of seconds the work of one `POST` may stay parked — awaiting a database
pool, an HTTP client, a `wait()` — counted on the clock from its first suspension: time spent
computing before it is not counted, time spent between two waits is, and work that never suspends
is never interrupted. Past the budget the call is answered
`200` with the JSON-RPC error `-32001`, the budget in `data.timeout`:

```json
{"jsonrpc":"2.0","id":7,"error":{"code":-32001,"message":"Request timed out","data":{"timeout":10}}}
```

The tool receives a `Response\Timeout` at its wait point. Left uncaught, the server core answers it
as a timed-out call — never as `-32603 Internal error`, which stays for a tool that crashes — and
hands it to its `Reporter`; the server logs a warning (`MCP call timed out after 10s.`, with the
method and the path, never the query string). `0` (the default) keeps the server-wide budget,
`Response\Configs(deferredTimeout:)`, which is itself `0` — unbounded — unless you set it.

- The budget re-arms on every expiry, counted from that expiry (the first from the work's first
  wait), and the messages of a batch share it until it expires: a message still parked then is
  answered `-32001`, and work that catches the `Timeout` and parks again is interrupted again. A
  batch of `n` parked calls can therefore take up to `n` budgets. Only a session of revision `2025-03-26` or `2024-11-05`
  may send a batch (revision `2025-06-18` removed them: a batch on a later session is answered
  `400` with `-32600`); give the server core `batch: 0` (`new RPC\MCP(..., batch: 0)`) to refuse
  batches on those too.
- It is not the `timeout` of `Authentication`'s deferring mode: that one bounds the guard chain's
  lookup and answers `503`; this one bounds the call.

**Behind a middleware that deferred.** With `timeout` at `0`, a transport reached inside a running
deferral — behind `Authentication(deferred: true)`, or from a handler that deferred — runs its
work right there, under that deferral's budget. With a `timeout` above `0` it hands the work off
to a nested deferral bounded by its own budget instead:

- The work runs on a second copy of the request — the identity the guard set included — counted
  against the worker's request-body memory like the first. When the worker cannot hold it, the
  call is answered `503` before it starts.
- The outer deferral ends at the handoff: code after `$next` in a middleware that does not
  implement **[`Sealing`](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)**, or after the
  transport call in a handler, no longer reaches the answer — headers it sets are dropped.
  Middlewares that implement `Sealing` (such as `Authentication`, which re-applies the cookies its
  guards set) still apply.
- A handler returns the `Response` it received: the transport answers on it.

### A cap on each caller's sessions

`sessions` caps the live sessions one authenticated principal may hold. An `initialize` past the
cap ends that principal's oldest session — its next request gets `404`, and its open listening
stream closes at its next tick — and the new session is served. Principals do not share a cap;
the anonymous principal (no identity) is never capped.

- Each capped principal's live session ids are kept, oldest first, in an entry of the session
  store, written atomically (compare-and-swap) so that concurrent `initialize` calls across
  workers stay within the cap. The entry lives as long as the sessions it lists, costs about
  190 + 44 × (`sessions` − 1) bytes of the store per capped principal and is rewritten on every
  renewal.
- Sessions that expired or were ended with `DELETE` leave the entry and do not count.
- A store that cannot write the entry answers `initialize` with `503`, and the new session is not
  kept; a refused `initialize` may already have ended the principal's oldest session.
- The cap counts the sessions opened while it is on: sessions opened before it live out their
  `TTL`. It is kept per store and session lifetime — the `TTL`, or `max(TTL, 15)` while `GET`
  streams are enabled: routes that share a Cache (and its prefix) and that lifetime share each
  principal's cap (the `sessions` of the route that opens the session applies), while a route
  with another lifetime keeps a cap of its own — and answers a capped session opened on the other
  one with `404`, so the session never outlives the entry that counts it.

## Answers: JSON or a stream

A `POST` must be `Content-Type: application/json` (`415` otherwise) and fit in `body` bytes
(`1048576` by default; `413` otherwise). The answer form follows the client's `Accept`:

| `Accept` | Answer |
|---|---|
| `application/json` (or `*/*`, or no `Accept`) | `200`, `Content-Type: application/json` |
| `text/event-stream` | `200`, one `message` event carrying the answer, then the stream ends |
| both | the one the client prefers (`q`), the first listed on a tie |
| neither | `406` |

A body of notifications only is answered `202 Accepted` with no body. Over HTTP/1.0 an answer
cannot be streamed: it is JSON when the client accepts JSON, and `406` otherwise.

## The listening stream

`GET` with `Accept: text/event-stream` and the session id opens the session's listening stream:
a `text/event-stream` that stays open, kept alive by heartbeat comments. The server core sends
no server-initiated messages, so the stream carries nothing else today; it closes when the
client leaves or within about five seconds after the session ends.

One session may hold `streams` streams open at once (`1` by default), counted across workers; one
more is `409 Conflict`. A slot is held on a 15-second lease that the open stream renews, so a
stream cut off without closing (a worker killed, the server restarted, a client gone silent)
frees its slot within 15 seconds. The slots live in the session record, so a store too full to
hold one more slot is swept the same way, and answers `GET` with `503` while no sweep frees room. With `streams: 0` the endpoint is JSON-only and answers `GET`
with `405`; a `GET` over HTTP/1.0 is `505`, since that version cannot hold a stream open.

## Browsers and DNS rebinding

A malicious web page can make a visitor's browser send requests to a server on their machine or
network — by rebinding its own domain name to `127.0.0.1`, for instance. Browsers always send an
`Origin` header on those `POST` and `DELETE` requests, so the transport checks it on every
request:

- an `Origin` that is in `origins` is served;
- any other `Origin` — including `null` and the server's own `Host` — is refused with `403`;
- a request with no `Origin` is served: it comes from a non-browser client (an IDE, a CLI, an
  SDK), and a `GET` still needs a session id.

`origins` is an explicit allowlist of serialized origins, `scheme://host[:port]`; it is never
derived from the request, because a rebinding page's `Origin` matches the `Host` it targets.
Leave it empty when no browser should call the endpoint:

```php
$MCP = new MCP($Server, origins: ['https://app.example.com', 'http://localhost:6274']);
```

For a server that only local clients use, also bind it to `127.0.0.1` instead of `0.0.0.0`, and
list the names it answers to in
**[`Request::$allowedHosts`](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/)**.

## Refusals

Every refusal of a session request carries a JSON-RPC error without an `id`, with code `-32000`
and a message that names the reason (the sessionless path answers with MCP error codes — see
**[Without a session](#without-a-session-the-stateless-revision)**):

```json
{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Bad Request: Mcp-Session-Id header is required"}}
```

| Status | When |
|---|---|
| `400` | No `Mcp-Session-Id` after `initialize`; `MCP-Protocol-Version` other than the agreed revision; a batch on a session of revision `2025-06-18` or later (`-32600`) |
| `403` | An `Origin` outside `origins` |
| `404` | A malformed, unknown, ended or expired session — or another principal's, one ended by the `sessions` cap, or a capped session opened on a route of another session lifetime |
| `405` | A method other than `GET`, `POST`, `DELETE`; `GET` with `streams: 0` (`Allow` lists the methods) |
| `406` | An `Accept` that excludes both answer forms (`POST`) or the event stream (`GET`); a `POST` over HTTP/1.0 that accepts only a stream |
| `409` | One more listening stream than `streams` |
| `413` | A body larger than `body` |
| `415` | A `POST` body that is not `application/json` |
| `503` | The session store cannot hold a new session or its principal's `sessions` entry (`initialize`), or a new stream slot (`GET`); the worker cannot hold the request copy of a nested deferral (`timeout` behind a middleware that deferred) |

## Reference

```php
public function __construct (
   RPC\MCP $Server,
   array $origins = [],
   null|Cache $Cache = null,
   int $TTL = 3600,
   int $body = 1_048_576,
   int $streams = 1,
   int|float $timeout = 0,
   int $sessions = 0
)
```

Creates the transport for one server core. `$origins` are the browser origins allowed to call
(`scheme://host[:port]`, normalized to lowercase without a trailing slash); `$Cache` is the
session store (by default a `shared` Cache on a 1 MiB segment of its own derived from
`Context::identify()` and effective UID, keys prefixed with `Context::qualify('mcp:')`; the internal
sweep-throttle segment is isolated by the same project context and effective UID);
`$TTL` the seconds a session survives without a request (an open listening stream counts as one;
each renewal grants at least 15 while `GET` streams are enabled; a session not resumed yet lasts
at most 60); `$body` the largest request body in bytes;
`$streams` the listening streams one session may hold open (`0` disables `GET`); `$timeout` the
seconds a `POST`'s work may stay parked before it is answered `-32001` (`0` keeps the server-wide
budget; above `0`, inside a running deferral, the work hands off to a nested one); `$sessions` the
live sessions one authenticated principal may hold (`0`: no cap). Throws
`InvalidArgumentException` for an origin with a path, a wildcard or no scheme, for a `$TTL` or
`$body` below `1`, for a `$TTL` above `Cache::HORIZON` minus 5 seconds (about 68 years: the session index outlives a session by those 5 seconds), for a negative `$streams` or `$sessions`, and for a `$timeout` that is negative
or not finite.

```php
public function __invoke (Request $Request, Response $Response): Response
```

Answers one request to the endpoint — the transport is the route handler itself. `POST` runs the
message through the server core as deferred work — without a session when the core's
`stateless` is on and the request names the stateless revision; `GET` opens the listening
stream; `DELETE` ends the session.

```php
public private(set) RPC\MCP $Server;
```

The server core this endpoint drives.

```php
public private(set) array $origins;
```

The allowed browser origins, normalized.

```php
public private(set) int $TTL;
```

Seconds a session survives without a request — an open listening stream counts as one; each
renewal grants at least 15 while `GET` streams are enabled.

```php
public private(set) int $body;
```

The largest request body accepted, in bytes.

```php
public private(set) int $streams;
```

Listening streams one session may hold open at once.

```php
public private(set) int|float $timeout;
```

Seconds a `POST`'s work may stay parked before it is answered `-32001`; `0` keeps the server-wide
budget.

```php
public private(set) int $sessions;
```

Live sessions one authenticated principal may hold; `0` means no cap.

```php
public const int TRANSPORT_ERROR = -32000;
```

The JSON-RPC error code of every transport refusal of a session request.
