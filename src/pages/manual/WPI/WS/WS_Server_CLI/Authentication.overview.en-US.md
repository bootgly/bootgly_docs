# Authentication

The WebSocket upgrade is a regular HTTP `GET`, so the HTTP Server CLI's authentication **guards**
work on it unchanged. Pass guards to `configure(new WS_Server_CLI\Configs(Guards: [...]))`; the
handshake runs them before sending `101`, and if **every** guard denies, the connection is rejected
with `401` and never upgrades. The first guard to pass wins.

> [!IMPORTANT]
> `Guards` and `Events::HandshakeRequested` belong to the dedicated `WS_Server_CLI`. A WebSocket that an
> `HTTP_Server_CLI` route opens with `$Response->upgrade()` is authenticated by the **route's
> middlewares**, like any other route — see [On an HTTP route](#on-an-http-route) below and the
> [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) page.

## Guard a handshake with a Bearer token

A guard reads the upgrade request (the `Authorization` header, cookies, …) and returns `true` to
admit the connection. `Guard::extract()` pulls a `Bearer` token out of the request for you:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating\Guard;

$TokenGuard = new class extends Guard {
   public function authenticate (object $Request): bool
   {
      if ($this->extract($Request) !== 'secret') {   // Authorization: Bearer secret
         return false;
      }

      $this->expose($Request, 'identity', 'user-42');
      $this->expose($Request, 'claims', ['role' => 'admin']);

      return true;
   }
   public function challenge (object $Response): object
   {
      return $this->announce($Response, $this->format('Bearer', ['realm' => 'WS']));
   }
};

$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, Guards: [$TokenGuard])
);
```

> [!NOTE]
> `configure()` takes **Configs** value objects, **named arguments only** — a positional
> `new WS_Server_CLI\Configs('0.0.0.0', 8083, 1)` raises a `TypeError`. See the **WS Server CLI** page
> for the full contract.

A client without a valid token gets `HTTP/1.1 401 Unauthorized` at the handshake; a valid one gets
`HTTP/1.1 101 Switching Protocols` and the socket upgrades.

## Guard a handshake with Basic credentials

The same handshake adapter parses `Authorization: Basic …`, so the built-in `Basic` guard works
unchanged — resolve the username/password to an identity (or `false` to deny):

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Basic;

$BasicGuard = new Basic(
   Resolver: function (string $user, string $pass): mixed {
      return ($user === 'alice' && $pass === 'secret') ? 'alice' : false;
   },
   realm: 'WS'
);

$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, Guards: [$BasicGuard])
);
```

## Read the identity and claims

Whatever a guard exposes with `Guard::expose()` is copied to the `Session` after a successful
handshake — `identity`, `claims` and `tokenHeaders` — so your handlers know who is connected:

```php
->on(Events::Connected, function ($Session) {
   $Session->identity;   // e.g. 'user-42' (or null)
   $Session->claims;     // e.g. ['role' => 'admin'] (or null)
})
```

## Challenge on denial

When every guard denies, the `401` carries a `WWW-Authenticate` header built from the first guard
whose `challenge()` announces one (Bearer/JWT/custom schemes via `announce()` + `format()`). This
lets a client learn the expected scheme/realm. `Basic` has no application-readable WebSocket retry
path, so it falls back to a plain `401`.

## Allowed origins (Origin allowlist)

Since v1.5.0, pass `origins:` to `WS_Server_CLI\Configs` to enforce an `Origin` allowlist directly on the dedicated server — the built-in defense against Cross-Site WebSocket Hijacking (CSWSH):

```php
$WS->configure(
   new WS_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8083,
      workers: 1,
      Guards: [$CookieGuard],
      origins: ['https://app.example.com', 'https://admin.example.com:8443']
   )
);
```

Handshake checks run in strict order: **protocol validation (`400`/`426`) → `origins` allowlist (`403`) → `Guards` (`401`) → `Events::HandshakeRequested` (`403`)**:

- When `origins` is non-empty, a browser upgrade whose `Origin` is not listed (or is empty, `null`, malformed, or repeated across multiple `Origin` headers) is refused immediately with `HTTP/1.1 403 Forbidden` (`Connection: close`) **before any guard runs**.
- A client that sends **no** `Origin` header (non-browser CLI or service client) is admitted by the allowlist and proceeds to your guards.
- Each entry must be an exact serialized origin (`scheme://host[:port]`, ASCII host, no wildcards `*`, no `null`, no path/query/fragment/trailing slash/userinfo); entries are lowercased and default `http`/`https` ports are made explicit (`:80`, `:443`). Invalid entries throw `InvalidArgumentException` at construction.
- When `Guards` is non-empty and `origins` is empty (`[]`), the server logs a warning once at startup.

> [!IMPORTANT]
> **Upgrading to v1.5.0:** `origins` defaults to `[]` because a dedicated `WS_Server_CLI` listens on its own port and is cross-origin by construction. Every **cookie-authenticated** or **network-trusted** endpoint should list its page origins in `origins:`.

## Custom upgrade gate (`HandshakeRequested`)

Beyond `origins` and guards, `Events::HandshakeRequested` runs an arbitrary predicate on the upgrade request and **rejects with `403` when it returns false**:

```php
$WS->on(Events::HandshakeRequested, function ($Request) {
   // Require browser clients to send an Origin (allowlist already ran before guards)
   return $Request->Header->get('Origin') !== null;
});
```

The predicate receives the same `Handshake\Request` adapter as guards (headers, token, Basic parser),
runs after `origins` and guards, and a `false` return ends the upgrade with `HTTP/1.1 403 Forbidden`.
Prefer `WS_Server_CLI\Configs(origins: [...])` for standard browser `Origin` allowlists (it runs
before guards and normalizes default ports/case); use `HandshakeRequested` for custom post-auth
admission rules, per-IP rate limits, or rejecting non-browser clients that omit `Origin`.

## On an HTTP route

Since v1.4.9, an `HTTP_Server_CLI` route can switch its connection to WebSocket with
`$Response->upgrade()` (see [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)). That
handshake is a request of the route, so the route's middlewares authenticate it — the same
`Authentication` middleware and guards as any route (Session, Bearer, JWT, Basic…; see the HTTP
Server CLI [Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) page). A browser
sends its cookies with the handshake, so a session guard authenticates it with no extra step:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
use Bootgly\WPI\Nodes\WS_Server_CLI\Message;
use Bootgly\WPI\Nodes\WS_Server_CLI\Session;
use Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade;

// ! Built once, at the top level of the route file
$Chat = new Upgrade();   // not anonymous: the route must authenticate the handshake
$Chat->on(Events::MessageReceived, fn (Session $Session, Message $Message): string => "{$Session->identity}: {$Message->payload}");

$Signed = new Authentication(new Authenticating(new SessionGuard(key: 'identity')));

return static function (Request $Request, Response $Response, Router $Router) use ($Chat, $Signed): Generator
{
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Chat), GET, middlewares: [$Signed]);
};
```

A denied handshake gets the middleware's answer (here `401`) and never upgrades. An authenticated one
upgrades, and the identity the middleware set — `$Request->identity`, with its `claims` and
`tokenHeaders` — is copied to the `Session`, as a guard's is on the dedicated server. A route closure
may also set `$Request->identity` itself before calling `upgrade()`.

What differs from the dedicated server:

- An endpoint built without `anonymous: true` refuses with `403` a handshake that reaches it with
  `$Request->identity` still `null` — a route left without middlewares fails closed.
- The endpoint checks the `Origin` itself: same-origin by default, plus the pages listed in `origins:` (the dedicated server keeps `origins:` empty by default because it listens on its own port).
  There is no `HandshakeRequested` to write.
- `Upgrade::on()` accepts `Connected`, `MessageReceived` and `Disconnected` only: registering
  `Events::HandshakeRequested` on an endpoint throws an `InvalidArgumentException`.

## Reference

### The handshake request adapter

Each guard receives a `Handshake\Request` adapter exposing the upgrade request three ways, so the
HTTP guard contract works without change:

```php
$Request->Header->get('Authorization');   // case-insensitive header bag
$Request->headers['authorization'];         // lowercased header map
$Request->token;                            // pre-resolved Bearer token slot ('' by default)
$Request->authenticate();                   // parses `Authorization: Basic …` -> Basic credentials
```

For cookie or custom-header schemes, read `$Request->Header->get('<name>')` inside `authenticate()`.

> Guards run at handshake time, before any `Session` exists — session-backed guards are not
> supported (such a guard simply denies). See the HTTP Server CLI **Authentication** page for the
> full guard contract.
