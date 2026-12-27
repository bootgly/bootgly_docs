# OAuth 2.1 client

`Bootgly\API\Security\OAuth` is Bootgly's transport-independent OAuth 2.1 client for API and
**[MCP](/manual/API/RPC/MCP_Client/overview/)** authorization flows. It handles protected-resource
and authorization-server discovery (RFC 9728 and RFC 8414), dynamic client registration (RFC 7591),
authorization code with mandatory PKCE `S256` (RFC 7636), resource indicators (RFC 8707), issuer
callback verification (RFC 9207), token refresh, and step-up authorization on
`403 insufficient_scope`.

Two architectural boundaries never blur:

- **Transport-independent (`API` never imports `WPI`).** Discovery, registration and token fetches
  go through `Bootgly\API\Security\OAuth\Remote`, where your application can inject its own HTTP
  fetcher (just like `JWT\Remote`) or rely on the hardened native fallback.
- **No persistence by the client.** Issued tokens leave through an application-owned
  `Bootgly\API\Security\OAuth\Store` contract (held under `#[Secret]`), never written to disk or
  globals by the client.

## Connect an OAuth-protected MCP server

Plug `$OAuth->bind()` directly into **`MCP_Client_CLI`'s**
**[token hook](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#the-token-hook)**. On the first call
without a token, the MCP server answers `401` with a `WWW-Authenticate` challenge; discover,
register, authorize and exchange, then call again:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\API\RPC\MCP_Client\Failure as MCPFailure;
use Bootgly\API\RPC\MCP_Client\Failure\Kinds as MCPKinds;
use Bootgly\API\Security\OAuth;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

$endpoint = 'https://engine.example.com/mcp';
$redirect = 'https://app.example.com/oauth/callback';

// $Store implements Bootgly\API\Security\OAuth\Store (scoped to your org/user)
$OAuth = new OAuth(Store: $Store);

$MCP = new MCP_Client(
   new MCP_Client_CLI($endpoint, Token: $OAuth->bind($endpoint)),
   name: 'App',
   version: '1.0.0'
);

try {
   $result = $MCP->call('render', ['scene' => 42]);
}
catch (MCPFailure $Failure) {
   if ($Failure->kind !== MCPKinds::Authentication || $Failure->status !== 401) {
      throw $Failure;
   }

   // 1. Discover RFC 9728 resource metadata + RFC 8414 server metadata
   $Metadata = $OAuth->discover($endpoint, Challenge: $Failure->challenge);

   // 2. Register dynamically (RFC 7591) when you do not have pre-provisioned credentials
   $Client = $OAuth->register($Metadata, redirects: [$redirect], name: 'App');

   // 3. Build the PKCE S256 + RFC 8707 authorization URL and send the user there
   $Authorization = $OAuth->authorize(
      Metadata: $Metadata,
      Client: $Client,
      redirect: $redirect,
      resource: $endpoint,
      scopes: $Metadata->Resource->scopes
   );

   // Persist $Metadata, $Client and $Authorization in your user session, then redirect to $Authorization->URI
}
```

When the user returns to `$redirect`, verify the callback (`state` and RFC 9207 `iss`) and exchange
the authorization code for a resource-bound `Grant` (automatically saved to `$Store`):

```php
// In your /oauth/callback handler:
// Pass the raw query string ($Request->query) or full callback URL so duplicate query parameters are rejected
$Grant = $OAuth->exchange($Metadata, $Client, $Authorization, $Request->query);

// From now on, pass $Metadata and $Client to bind() so expiring tokens refresh automatically:
$MCP = new MCP_Client(
   new MCP_Client_CLI($endpoint, Token: $OAuth->bind($endpoint, $Metadata, $Client)),
   name: 'App',
   version: '1.0.0'
);
$result = $MCP->call('render', ['scene' => 42]);
```

Passing the raw query string (`$Request->query`) or the full callback URL instead of a `parse_str()`
array (`$Request->queries`) preserves strict duplicate-parameter rejection (while static redirect
query parameters are enforced across full URLs, raw query strings and arrays, and full callback URLs
also verify the redirect origin and path).

## Discovery from a `401` challenge

`$OAuth->discover()` runs RFC 9728 Protected Resource Metadata discovery followed by RFC 8414
Authorization Server Metadata discovery:

```php
$Metadata = $OAuth->discover(
   resource: 'https://engine.example.com/mcp',
   Challenge: $Failure->challenge
);

$Metadata->Resource->servers;       // validated authorization_servers issuer URIs
$Metadata->Server->authorization;   // verified authorization_endpoint
$Metadata->Server->token;           // verified token_endpoint
$Metadata->Server->registration;    // optional registration_endpoint
```

- **RFC 9728 order:** tries the `WWW-Authenticate` `resource_metadata` URL first, then
  `/.well-known/oauth-protected-resource<path>[?<query>]`, then the root
  `/.well-known/oauth-protected-resource`. Every document's `resource` is checked against the
  requested URL per RFC 9728 §3.3 (on the root fallback, the exact origin is accepted too). A
  document that answers HTTP `200` with a JSON object and fails validation **aborts discovery
  immediately** — it never falls through to another URL.
- **RFC 8414 order:** tries `/.well-known/oauth-authorization-server<path>`, then OIDC Discovery
  fallback URLs. Every document must satisfy two non-negotiable rules:
  1. **Exact `issuer` match** (RFC 8414 §3.3) against the expected issuer identifier.
  2. **Mandatory PKCE `S256`:** `code_challenge_methods_supported` MUST be present and MUST
     include `'S256'`. Any server omitting it or advertising only `'plain'` is refused.

You can also run each step independently with `$OAuth->probe()` (RFC 9728 only) and
`$OAuth->describe()` (RFC 8414 only), or pick a specific issuer from a multi-server resource with
`$OAuth->discover($endpoint, $challenge, issuer: 'https://auth.example.com')`.

## Dynamic client registration (RFC 7591)

When the authorization server advertises a `registration_endpoint`, register a client on demand:

```php
// Public client (negotiates 'none' when supported, else 'client_secret_basic' / 'client_secret_post')
$Client = $OAuth->register(
   Metadata: $Metadata,
   redirects: ['https://app.example.com/oauth/callback'],
   name: 'My App'
);

// Or request a confidential client explicitly
$Confidential = $OAuth->register(
   Metadata: $Metadata,
   redirects: ['https://app.example.com/oauth/callback'],
   name: 'My App',
   authentication: 'client_secret_basic'
);
```

Pre-provisioned clients skip registration and build `new Bootgly\API\Security\OAuth\Client(...)`
directly. Redirect URIs must be `https://` or RFC 8252 loopback HTTP (`http://127.0.0.1[:port]` /
`http://[::1][:port]`).

## Authorization code, PKCE `S256` and RFC 9207 `iss`

`$OAuth->authorize()` generates a fresh 256-bit CSPRNG PKCE `S256` pair (`OAuth\PKCE`) and a
256-bit CSPRNG `state`, binds the canonical RFC 8707 `resource` parameter into the authorization
URL, and returns an `OAuth\Authorization` snapshot.

`$OAuth->exchange()` validates the callback before touching the token endpoint:

- Constant-time `hash_equals()` check on `state` (enforced even on `error` callbacks).
- Duplicate query-parameter rejection when parsing a raw callback URL or query string.
- **RFC 9207 `iss` verification:** required whenever the server advertised
  `authorization_response_iss_parameter_supported: true`, and strictly checked for exact issuer
  equality whenever `iss` appears in the callback.
- Token exchange sends `code_verifier`, `redirect_uri`, `resource` (RFC 8707) and client
  authentication (`none`, `client_secret_basic` with RFC 6749 §2.3.1 encoding, or
  `client_secret_post`) with **redirects disabled**, and requires `token_type` to be `Bearer`.

## Token refresh and proactive leeway

Refresh tokens are never assumed to be issued (`$Grant->refresh` may be `null`), and a refresh
response is never assumed to rotate the refresh token:

- When `refresh_token` is present in the refresh response, the client rotates to the new one.
- When `refresh_token` is omitted, the client **preserves** the existing refresh token.
- When the server answers `invalid_grant`, the client evicts the stale grant via
  `$Store->forget()` and throws `OAuth\Failure` (`Kinds::Token`).

```php
$Refreshed = $OAuth->refresh($Metadata, $Client, $Grant);
```

When you pass `$Metadata` and `$Client` to `$OAuth->provide()` or `$OAuth->bind()`, grants
expiring within `$OAuth->leeway` seconds (default `30`, read against `$OAuth->Clock`) are
refreshed proactively before the protected resource sees an expired token.

## Step-up authorization on `403 insufficient_scope`

When a protected resource answers `403` with `WWW-Authenticate: Bearer error="insufficient_scope",
scope="..."`, build a step-up authorization request that merges the currently granted scopes with
the newly required ones and generates fresh PKCE `S256` and `state`:

```php
if ($Failure->kind === MCPKinds::Authentication && $Failure->status === 403) {
   $StepUp = $OAuth->upgrade(
      Challenge: (string) $Failure->challenge,
      Metadata: $Metadata,
      Client: $Client,
      redirect: $redirect,
      resource: $endpoint
   );

   // Redirect the user-agent to $StepUp->URI, then call $OAuth->exchange() on callback
}
```

## Token store contract and RFC 8707 resource isolation

Your application owns persistence by implementing `Bootgly\API\Security\OAuth\Store`:

```php
use Bootgly\API\Security\OAuth\Grant;
use Bootgly\API\Security\OAuth\Store;

final class OrganizationTokenStore implements Store
{
   public function load (string $resource): null|Grant
   {
      // Read encrypted row for ($this->organizationId, $resource), hydrate new Grant(...)
   }

   public function save (Grant $Grant): void
   {
      // Encrypt $Grant->access and $Grant->refresh, upsert keyed by ($this->organizationId, $Grant->resource)
   }

   public function forget (string $resource): void
   {
      // Delete stored row for ($this->organizationId, $resource)
   }
}
```

For tests and ephemeral CLI scripts, Bootgly ships `Bootgly\API\Security\OAuth\Stores\Memory`
(process-local only, never touches disk).

**Cross-resource isolation (RFC 8707):** every `Grant` is bound to its canonical protected resource
URI (lowercased scheme/host, default port normalized, no fragment, case-sensitive path).
`$OAuth->provide()` and `$OAuth->bind()` re-verify `$Grant->match($resource)` even after loading
from your store — a token issued for `https://a.example/mcp` is **never** sent to
`https://b.example/mcp`, `https://a.example:8443/mcp`, or `https://a.example/other`.

**Secret redaction:** `Grant`, `Client`, `Authorization`, `PKCE`, `Remote\Request`,
`Remote\Response`, `Remote`, `Stores\Memory` and `OAuth` all use `Redactable` + `#[Secret]` and
mark secret parameters `#[SensitiveParameter]`. Access tokens, refresh tokens, client secrets,
PKCE verifiers, `state`, authorization codes and URL userinfo stay out of `var_dump()`,
`print_r()`, `Dumper` and exception backtraces.

## Custom HTTP fetcher and SSRF safety

Inject a custom `Fetcher` (`fn (Request): Response`) when running inside an async server worker
(for example over `HTTP_Client_CLI` inside `defer()`) or in tests:

```php
use Bootgly\API\Security\OAuth;
use Bootgly\API\Security\OAuth\Failure;
use Bootgly\API\Security\OAuth\Failure\Kinds;
use Bootgly\API\Security\OAuth\Remote\Request;
use Bootgly\API\Security\OAuth\Remote\Response;

$OAuth = new OAuth(
   Store: $Store,
   Fetcher: static function (Request $Request): Response {
      // Execute $Request->method, $Request->URI, $Request->headers, $Request->body
      // Observe $Request->follow (always false on POST, body-carrying requests, and requests with Authorization, Proxy-Authorization or Cookie)
      // Signal SSRF / destination / port policy refusals with refusal: true so discovery aborts immediately:
      if ($blockedByPolicy) {
         throw new Failure(Kinds::Network, 'Destination refused by SSRF policy.', refusal: true);
      }

      return new Response($status, $body, $headers);
   }
);
```

When an injected `Fetcher` throws a `Failure` with `refusal: true`, or any `Throwable` (including
a `Failure` with `refusal: false`) wrapping a `Failure(refusal: true)` in its `getPrevious()` chain
(up to depth 16), `OAuth\Remote` sets `$Remote->refused = true` and `probe()`, `describe()` and
`discover()` abort immediately without trying any remaining fallback well-known URLs. A `Failure`
with `refusal: false` (the default) or any other non-`Abandonment` `Throwable` without a wrapped
refusal stays a transient network error and preserves normal candidate fallthrough (while an
`Abandonment` propagates untouched).

When no `Fetcher` is given, `OAuth\Remote` uses its hardened native fallback:

- **DNS resolve once:** resolves each hop once through `Bootgly\ABI\IO\Resolver` and dials those
  IP literals directly with explicit `Host` and TLS `peer_name` (defeating DNS rebinding).
- **SSRF protection:** classifies addresses through
  [`Bootgly\ABI\IO\Resolver::classify()`](/manual/ABI/IO/Resolver/overview/) (`Scopes::Public`),
  refusing non-public destinations (loopback, private, link-local, CGNAT, reserved, multicast,
  SIIT, NAT64-embedded non-public) on **every** hop by default (`private: false`). Passing
  `private: true` allows intranet/loopback origins while still refusing any public → non-public
  redirect hop.
- **Strict redirects and bounds:** never follows redirects on `POST`, body-carrying requests, or
  requests carrying `Authorization`, `Proxy-Authorization` or `Cookie`; refuses HTTPS → HTTP
  downgrades (including under `insecure: true` for `https://` resources/issuers) and redirect
  userinfo; preserves public-origin taint across `probe()` `resource_metadata`, `discover()`,
  `register()`, `exchange()` and `refresh()` under `private: true` (refusing mixed public +
  non-public DNS sets); enforces response `$size` (default 1 MiB) and URI scheme/userinfo/fragment
  checks on both native and custom fetchers.

## Errors and limits

Every operational failure raises `Bootgly\API\Security\OAuth\Failure` (`extends RuntimeException`)
with `$kind` (`OAuth\Failure\Kinds`: `Network`, `Discovery`, `Registration`, `Authorization`,
`Token`, `Resource`, `Scope`, `Storage`), HTTP `$status`, and sanitized OAuth `$error` /
`$description` (URL userinfo redacted, control characters escaped).

What this client intentionally leaves out:

- **No OpenID Connect (ID tokens, `userinfo`, "Sign in with X").** The OIDC layer builds on top
  of this client in a later release.
- **No `plain` PKCE or non-`Bearer` tokens.** Only `S256` and `Bearer` are accepted.
- **No built-in persistence.** Applications own token encryption and storage through `OAuth\Store`.

## Reference

### OAuth

```php
new OAuth (
   null|Store $Store = null,
   null|Remote $Remote = null,
   null|callable $Fetcher = null,
   null|Clock $Clock = null,
   int $leeway = 30,
   null|bool $insecure = null,
   null|bool $private = null
)
```

Creates an OAuth 2.1 client. Pass either `$Remote` or `$Fetcher` (not both). `$Clock` is the
injectable wall clock for grant expiry and proactive refresh; `$leeway` (default `30` s) is the
proactive refresh window; `$insecure` opts into `http://` endpoints for local development/tests
only (`null` adopts `$Remote->insecure` or `false`); `$private` opts into non-public IP
destinations on initial hops of the native fetcher (`null` adopts `$Remote->private` or `false`).

```php
$OAuth->discover (string $resource, null|Challenge|string $Challenge = null, null|string $issuer = null): Metadata
```

Runs RFC 9728 Protected Resource Metadata discovery (from `$Challenge`'s `resource_metadata` then
well-known URIs) followed by RFC 8414 Authorization Server Metadata discovery. If `$issuer` is
given, it must appear in the resource's `authorization_servers`.

```php
$OAuth->probe (string $resource, null|Challenge|string $Challenge = null): Metadata\Resource
```

Runs RFC 9728 Protected Resource Metadata discovery only and enforces §3.3 `resource` validation.

```php
$OAuth->describe (string $issuer): Metadata\Server
```

Runs RFC 8414 Authorization Server Metadata discovery (with OIDC Discovery fallback on 404/non-200)
and enforces §3.3 exact `issuer` matching and mandatory PKCE `S256`.

```php
$OAuth->register (
   Metadata|Server $Metadata,
   array $redirects,
   null|string $name = null,
   null|string $authentication = null,
   array $scopes = [],
   array $extra = []
): Client
```

Performs RFC 7591 Dynamic Client Registration at `$Server->registration`. Negotiates
`token_endpoint_auth_method` (`none`, `client_secret_basic`, `client_secret_post`) when
`$authentication` is `null`.

```php
$OAuth->authorize (
   Metadata|Server $Metadata,
   Client $Client,
   string $redirect,
   string $resource,
   array $scopes = [],
   null|PKCE $PKCE = null,
   null|string $state = null
): Authorization
```

Builds a PKCE `S256` + RFC 8707 `resource` authorization-code request and returns the in-flight
`Authorization` snapshot (with CSPRNG `PKCE` and `state` generated automatically when omitted).

```php
$OAuth->upgrade (
   Challenge|string $Challenge,
   Metadata|Server $Metadata,
   Client $Client,
   string $redirect,
   string $resource,
   null|Grant $Grant = null,
   array $scopes = []
): Authorization
```

Parses a `403 insufficient_scope` `WWW-Authenticate` challenge, merges existing granted scopes for
`$resource` with the newly required scopes, and builds a fresh PKCE `S256` `Authorization` request.

```php
$OAuth->validate (Authorization $Authorization, array|string $callback): string
```

Verifies callback CSRF `state` (`hash_equals`), RFC 9207 `iss`, OAuth `error`, redirect origin/path
(for full callback URLs) and duplicate-parameter absence, returning the verified authorization code.

```php
$OAuth->exchange (
   Metadata|Server $Metadata,
   Client $Client,
   Authorization $Authorization,
   array|string $callback
): Grant
```

Validates `$callback`, exchanges the authorization code with PKCE `code_verifier` and RFC 8707
`resource`, validates `token_type` (`Bearer`), persists to `$Store` when configured, and returns
the bound `Grant`.

```php
$OAuth->refresh (
   Metadata|Server $Metadata,
   Client $Client,
   Grant $Grant,
   null|array $scopes = null
): Grant
```

Refreshes `$Grant` with RFC 8707 `resource`, preserving `$Grant->refresh` when the server does not
rotate it, persisting the updated grant to `$Store`, and evicting the stored grant via
`$Store->forget()` on `invalid_grant`.

```php
$OAuth->provide (
   string $resource,
   null|Metadata|Server $Metadata = null,
   null|Client $Client = null,
   bool $force = false
): null|string
```

Loads the grant for canonical `$resource` from `$Store`, verifies RFC 8707 resource binding,
refreshes proactively when within `$leeway` (or when `$force` is `true`), and returns the Bearer
access token or `null`.

```php
$OAuth->bind (
   string $resource,
   null|Metadata|Server $Metadata = null,
   null|Client $Client = null
): Closure
```

Returns a `fn (): null|string` token hook bound to canonical `$resource`, directly compatible with
`Bootgly\WPI\Nodes\MCP_Client_CLI`'s `Token:` parameter.

### Supporting entities

- `OAuth\Challenge` — `Challenge::parse (string|array $header): null|self`; properties `$metadata`,
  `$scopes`, `$error`, `$description`, `$realm`, `$parameters`, `$insufficient`.
- `OAuth\Client` — `$id`, `$secret` (`#[Secret]`), `$authentication`, `$redirects`, `$name`,
  `$issued`, `$expires`, `$registrationToken` (`#[Secret]`), `$registrationURI` (`#[Secret(URI: true)]`), `$confidential`.
- `OAuth\Authorization` — `$URI` (`#[Secret]`), `$state` (`#[Secret]`), `$verifier` (`#[Secret]`),
  `$challenge`, `$method`, `$redirect`, `$resource`, `$issuer`, `$issuerRequired`, `$scopes`.
- `OAuth\Grant` — `$access` (`#[Secret]`), `$refresh` (`#[Secret]`), `$type`, `$resource`,
  `$issuer`, `$scopes`, `$issued`, `$expires`, `$refreshable`; methods `check (int $now, int $leeway = 0): bool`,
  `match (string $resource, bool $insecure = false): bool`, `cover (string ...$scopes): bool`.
- `OAuth\Metadata` (`$Resource`, `$Server`), `OAuth\Metadata\Resource`, `OAuth\Metadata\Server` (`$public`).
- `OAuth\PKCE` — `PKCE::generate (int $bytes = 32): self`, `PKCE::derive (string $verifier): string`,
  `PKCE::verify (string $verifier, string $challenge): bool`.
- `OAuth\Remote` (`send (Request $Request, bool $publicOnly = false): Response`, `check (string $URI): bool`),
  `OAuth\Remote\Request`, `OAuth\Remote\Response` (`read (string $name): null|string`).
- `OAuth\Store` (`load`, `save`, `forget`) and `OAuth\Stores\Memory` (`load`, `save`, `forget`, `clear`).
- `OAuth\Failure` (`$kind`, `$status`, `$error`, `$description`, `$refusal` — trailing optional
  `bool $refusal = false` constructor argument; `true` marks a policy refusal that aborts
  discovery immediately) and `OAuth\Failure\Kinds`.
