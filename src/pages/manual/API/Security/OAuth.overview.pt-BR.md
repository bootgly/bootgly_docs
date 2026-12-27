# Cliente OAuth 2.1

`Bootgly\API\Security\OAuth` é o cliente OAuth 2.1 independente de transporte do Bootgly para
fluxos de autorização de API e **[MCP](/manual/API/RPC/MCP_Client/overview/)**. Ele cobre
descoberta de recurso protegido e de servidor de autorização (RFC 9728 e RFC 8414), registro
dinâmico de cliente (RFC 7591), authorization code com PKCE `S256` obrigatório (RFC 7636),
indicadores de recurso (RFC 8707), verificação do `iss` no callback (RFC 9207), refresh de token
e step-up em `403 insufficient_scope`.

Duas fronteiras arquiteturais nunca se misturam:

- **Independente de transporte (`API` nunca importa `WPI`).** Descoberta, registro e trocas de
  token passam por `Bootgly\API\Security\OAuth\Remote`, onde a sua aplicação injeta o próprio
  fetcher HTTP (como no `JWT\Remote`) ou usa o fallback nativo endurecido.
- **Nenhuma persistência pelo cliente.** Os tokens emitidos saem por um contrato
  `Bootgly\API\Security\OAuth\Store` que pertence à aplicação (mantidos sob `#[Secret]`), nunca
  gravados em disco ou em globais pelo cliente.

## Conectar a um servidor MCP protegido por OAuth

Plugue `$OAuth->bind()` diretamente no **[hook de token](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#o-hook-de-token)**
do **`MCP_Client_CLI`**. Na primeira chamada sem token, o servidor MCP responde `401` com o
desafio `WWW-Authenticate`; descubra, registre, autorize e troque o código, e chame de novo:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\API\RPC\MCP_Client\Failure as MCPFailure;
use Bootgly\API\RPC\MCP_Client\Failure\Kinds as MCPKinds;
use Bootgly\API\Security\OAuth;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

$endpoint = 'https://engine.example.com/mcp';
$redirect = 'https://app.example.com/oauth/callback';

// $Store implementa Bootgly\API\Security\OAuth\Store (isolado por organização/usuário)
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

   // 1. Descobre metadados do recurso (RFC 9728) + do servidor de autorização (RFC 8414)
   $Metadata = $OAuth->discover($endpoint, Challenge: $Failure->challenge);

   // 2. Registra dinamicamente (RFC 7591) quando não há credenciais pré-provisionadas
   $Client = $OAuth->register($Metadata, redirects: [$redirect], name: 'App');

   // 3. Monta a URL de autorização com PKCE S256 + RFC 8707 e redireciona o usuário
   $Authorization = $OAuth->authorize(
      Metadata: $Metadata,
      Client: $Client,
      redirect: $redirect,
      resource: $endpoint,
      scopes: $Metadata->Resource->scopes
   );

   // Guarde $Metadata, $Client e $Authorization na sessão do usuário e redirecione para $Authorization->URI
}
```

Quando o usuário volta para `$redirect`, valide o callback (`state` e `iss` da RFC 9207) e troque
o código de autorização por um `Grant` vinculado ao recurso (salvo automaticamente no `$Store`):

```php
// No handler de /oauth/callback:
// Passe a query string bruta ($Request->query) ou a URL completa do callback para rejeitar parâmetros duplicados
$Grant = $OAuth->exchange($Metadata, $Client, $Authorization, $Request->query);

// Daqui em diante, passe $Metadata e $Client para bind() para refresh proativo automático:
$MCP = new MCP_Client(
   new MCP_Client_CLI($endpoint, Token: $OAuth->bind($endpoint, $Metadata, $Client)),
   name: 'App',
   version: '1.0.0'
);
$result = $MCP->call('render', ['scene' => 42]);
```

Passar a query string bruta (`$Request->query`) ou a URL completa do callback em vez de um array de
`parse_str()` (`$Request->queries`) preserva a rejeição estrita de parâmetros duplicados (enquanto
eventuais parâmetros estáticos da URI de redirect são verificados em URLs completas, query strings
brutas e arrays, e URLs completas verificam também origem e caminho do redirect).

## Descoberta a partir de um `401`

`$OAuth->discover()` executa a descoberta de Protected Resource Metadata (RFC 9728) seguida pela
de Authorization Server Metadata (RFC 8414):

```php
$Metadata = $OAuth->discover(
   resource: 'https://engine.example.com/mcp',
   Challenge: $Failure->challenge
);

$Metadata->Resource->servers;       // URIs de issuer validadas em authorization_servers
$Metadata->Server->authorization;   // authorization_endpoint verificado
$Metadata->Server->token;           // token_endpoint verificado
$Metadata->Server->registration;    // registration_endpoint opcional
```

- **Ordem RFC 9728:** tenta primeiro a URL `resource_metadata` do header `WWW-Authenticate`,
  depois `/.well-known/oauth-protected-resource<path>[?<query>]` e por fim a raiz
  `/.well-known/oauth-protected-resource`. O campo `resource` do documento é conferido contra a
  URL requisitada pela RFC 9728 §3.3 (no fallback de raiz, a origem exata também é aceita). Um
  documento que responde HTTP `200` com um objeto JSON e falha na validação **aborta a descoberta
  imediatamente** — sem cair para outra URL.
- **Ordem RFC 8414:** tenta `/.well-known/oauth-authorization-server<path>` e depois os fallbacks
  de OIDC Discovery. Todo documento precisa cumprir duas regras inegociáveis:
  1. **Igualdade exata de `issuer`** (RFC 8414 §3.3) com o identificador esperado.
  2. **PKCE `S256` obrigatório:** `code_challenge_methods_supported` DEVE estar presente e DEVE
     conter `'S256'`. Qualquer servidor que omita o campo ou anuncie apenas `'plain'` é recusado.

Você também pode executar cada etapa isoladamente com `$OAuth->probe()` (apenas RFC 9728) e
`$OAuth->describe()` (apenas RFC 8414), ou escolher um issuer específico em recursos com múltiplos
servidores via `$OAuth->discover($endpoint, $challenge, issuer: 'https://auth.example.com')`.

## Registro dinâmico de cliente (RFC 7591)

Quando o servidor de autorização anuncia um `registration_endpoint`, registre o cliente sob demanda:

```php
// Cliente público (negocia 'none' quando suportado, senão 'client_secret_basic' / 'client_secret_post')
$Client = $OAuth->register(
   Metadata: $Metadata,
   redirects: ['https://app.example.com/oauth/callback'],
   name: 'Meu App'
);

// Ou peça explicitamente um cliente confidencial
$Confidential = $OAuth->register(
   Metadata: $Metadata,
   redirects: ['https://app.example.com/oauth/callback'],
   name: 'Meu App',
   authentication: 'client_secret_basic'
);
```

Clientes pré-provisionados pulam o registro e instanciam `new Bootgly\API\Security\OAuth\Client(...)`
diretamente. URIs de redirecionamento devem ser `https://` ou HTTP em loopback RFC 8252
(`http://127.0.0.1[:port]` / `http://[::1][:port]`).

## Authorization code, PKCE `S256` e `iss` da RFC 9207

`$OAuth->authorize()` gera um par PKCE `S256` de 256 bits por CSPRNG (`OAuth\PKCE`) e um `state`
de 256 bits por CSPRNG, vincula o parâmetro `resource` canônico da RFC 8707 na URL de autorização
e devolve um snapshot `OAuth\Authorization`.

`$OAuth->exchange()` valida o callback antes de tocar o token endpoint:

- Comparação em tempo constante (`hash_equals()`) de `state` (aplicada até em callbacks de `error`).
- Rejeição de parâmetros duplicados ao ler uma URL ou query string bruta de callback.
- **Verificação do `iss` (RFC 9207):** obrigatória sempre que o servidor anunciou
  `authorization_response_iss_parameter_supported: true`, e conferida por igualdade exata sempre
  que `iss` aparecer no callback.
- A troca de token envia `code_verifier`, `redirect_uri`, `resource` (RFC 8707) e a autenticação
  do cliente (`none`, `client_secret_basic` com codificação RFC 6749 §2.3.1 ou
  `client_secret_post`) com **redirects desabilitados**, exigindo `token_type` igual a `Bearer`.

## Refresh de token e leeway proativo

O cliente nunca assume que um refresh token foi emitido (`$Grant->refresh` pode ser `null`), nem
que o servidor rotaciona o refresh token em toda renovação:

- Quando `refresh_token` vem na resposta do refresh, o cliente rotaciona para o novo valor.
- Quando `refresh_token` é omitido, o cliente **preserva** o refresh token anterior.
- Quando o servidor responde `invalid_grant`, o cliente remove o grant expirado via
  `$Store->forget()` e lança `OAuth\Failure` (`Kinds::Token`).

```php
$Refreshed = $OAuth->refresh($Metadata, $Client, $Grant);
```

Ao passar `$Metadata` e `$Client` para `$OAuth->provide()` ou `$OAuth->bind()`, grants que expiram
dentro da janela `$OAuth->leeway` (padrão `30` segundos, lidos em `$OAuth->Clock`) são renovados
proativamente antes que o recurso protegido receba um token expirado.

## Step-up de autorização em `403 insufficient_scope`

Quando um recurso protegido responde `403` com `WWW-Authenticate: Bearer error="insufficient_scope",
scope="..."`, monte um pedido de step-up que mescla os escopos já concedidos com os novos escopos
exigidos e gera PKCE `S256` e `state` novos:

```php
if ($Failure->kind === MCPKinds::Authentication && $Failure->status === 403) {
   $StepUp = $OAuth->upgrade(
      Challenge: (string) $Failure->challenge,
      Metadata: $Metadata,
      Client: $Client,
      redirect: $redirect,
      resource: $endpoint
   );

   // Redirecione o user-agent para $StepUp->URI e chame $OAuth->exchange() no callback
}
```

## Contrato de store e isolamento de recurso RFC 8707

A sua aplicação é dona da persistência implementando `Bootgly\API\Security\OAuth\Store`:

```php
use Bootgly\API\Security\OAuth\Grant;
use Bootgly\API\Security\OAuth\Store;

final class OrganizationTokenStore implements Store
{
   public function load (string $resource): null|Grant
   {
      // Leia a linha cifrada de ($this->organizationId, $resource) e hidrate new Grant(...)
   }

   public function save (Grant $Grant): void
   {
      // Cifre $Grant->access e $Grant->refresh e faça upsert por ($this->organizationId, $Grant->resource)
   }

   public function forget (string $resource): void
   {
      // Remova a linha de ($this->organizationId, $resource)
   }
}
```

Para testes e comandos CLI efêmeros, o Bootgly fornece `Bootgly\API\Security\OAuth\Stores\Memory`
(apenas em memória do processo, nunca toca disco).

**Isolamento entre recursos (RFC 8707):** cada `Grant` é vinculado à URI canônica do recurso
protegido (esquema e host em minúsculas, porta padrão normalizada, sem fragmento, caminho sensível
a maiúsculas). `$OAuth->provide()` e `$OAuth->bind()` conferem `$Grant->match($resource)` mesmo
depois de carregar da sua store — um token emitido para `https://a.example/mcp` **nunca** é
enviado para `https://b.example/mcp`, `https://a.example:8443/mcp` ou `https://a.example/other`.

**Redação de segredos:** `Grant`, `Client`, `Authorization`, `PKCE`, `Remote\Request`,
`Remote\Response`, `Remote`, `Stores\Memory` e `OAuth` usam `Redactable` + `#[Secret]` e marcam
parâmetros sensíveis com `#[SensitiveParameter]`. Access tokens, refresh tokens, client secrets,
verifiers PKCE, `state`, códigos de autorização e userinfo de URLs ficam fora de `var_dump()`,
`print_r()`, `Dumper` e backtraces de exceções.

## Fetcher HTTP customizado e proteção SSRF

Injete um `Fetcher` customizado (`fn (Request): Response`) quando rodar dentro de um worker de
servidor assíncrono (por exemplo via `HTTP_Client_CLI` dentro de `defer()`) ou em testes:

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
      // Respeite $Request->follow (sempre false em POST, requisições com corpo e requisições com Authorization, Proxy-Authorization ou Cookie)
      // Sinalize recusas de política SSRF/destino/porta com refusal: true para abortar a descoberta na hora:
      if ($blockedByPolicy) {
         throw new Failure(Kinds::Network, 'Destination refused by SSRF policy.', refusal: true);
      }

      return new Response($status, $body, $headers);
   }
);
```

Quando um `Fetcher` injetado lança `Failure` com `refusal: true`, ou qualquer `Throwable` (incluindo
uma `Failure` com `refusal: false`) que envolva uma `Failure(refusal: true)` na cadeia `getPrevious()`
(até profundidade 16), `OAuth\Remote` marca `$Remote->refused = true` e `probe()`, `describe()` e
`discover()` abortam imediatamente sem tentar nenhuma das URLs well-known restantes. Uma `Failure`
com `refusal: false` (o padrão) ou qualquer outro `Throwable` que não seja `Abandonment` e não
envolva recusa continua sendo tratada como erro transitório de rede, preservando o fallback normal
entre candidatas (enquanto um `Abandonment` se propaga intocado).

Sem `Fetcher`, `OAuth\Remote` usa o fallback nativo endurecido:

- **Resolução DNS única por salto:** resolve cada salto uma vez via `Bootgly\ABI\IO\Resolver` e
  disca diretamente esses literais IP com `Host` e `peer_name` TLS explícitos (barrando DNS
  rebinding).
- **Proteção contra SSRF:** classifica endereços por
  [`Bootgly\ABI\IO\Resolver::classify()`](/manual/ABI/IO/Resolver/overview/) (`Scopes::Public`),
  recusando destinos não públicos (loopback, redes privadas, link-local, CGNAT, faixas reservadas,
  multicast, SIIT e NAT64 embutindo IPv4 não público) em **todos** os saltos por padrão
  (`private: false`). Com `private: true`, origens internas/loopback passam a ser aceitas, mas
  qualquer redirect de um endereço público para um não público continua recusado.
- **Redirects e limites estritos:** nunca segue redirects em `POST`, requisições com corpo nem
  requisições com `Authorization`, `Proxy-Authorization` ou `Cookie`; recusa downgrade
  `HTTPS → HTTP` (inclusive com `insecure: true` para recursos/issuers `https://`) e userinfo em
  redirects; preserva a marca de origem pública em `probe()` (`resource_metadata`), `discover()`,
  `register()`, `exchange()` e `refresh()` com `private: true` (recusando resoluções DNS mistas
  público + não público); aplica o limite de tamanho `$size` (padrão 1 MiB) e a validação de
  esquema/userinfo/fragmento tanto no fallback nativo quanto no fetcher customizado.

## Erros e limites

Toda falha operacional lança `Bootgly\API\Security\OAuth\Failure` (`extends RuntimeException`) com
`$kind` (`OAuth\Failure\Kinds`: `Network`, `Discovery`, `Registration`, `Authorization`, `Token`,
`Resource`, `Scope`, `Storage`), status HTTP `$status` e `$error` / `$description` OAuth
sanitizados (userinfo de URLs redigido e caracteres de controle escapados).

O que este cliente deixa de fora de propósito:

- **Sem OpenID Connect (ID tokens, `userinfo`, "Entrar com X").** A camada OIDC entra sobre este
  cliente em uma versão posterior.
- **Sem PKCE `plain` nem tokens fora de `Bearer`.** Apenas `S256` e `Bearer` são aceitos.
- **Sem persistência embutida.** A aplicação é dona da cifra e da guarda dos tokens via `OAuth\Store`.

## Referência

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

Cria um cliente OAuth 2.1. Passe `$Remote` ou `$Fetcher` (não ambos). `$Clock` é o relógio
injetável para expiração e refresh proativo; `$leeway` (padrão `30` s) é a janela de renovação
proativa; `$insecure` libera endpoints `http://` apenas para desenvolvimento/testes locais (`null`
adota `$Remote->insecure` ou `false`); `$private` libera destinos IP não públicos nos saltos
iniciais do fallback nativo (`null` adota `$Remote->private` ou `false`).

```php
$OAuth->discover (string $resource, null|Challenge|string $Challenge = null, null|string $issuer = null): Metadata
```

Executa a descoberta RFC 9728 (a partir do `resource_metadata` de `$Challenge` e depois das URIs
well-known) seguida da descoberta RFC 8414 do servidor de autorização. Se `$issuer` for informado,
ele precisa constar em `authorization_servers` do recurso.

```php
$OAuth->probe (string $resource, null|Challenge|string $Challenge = null): Metadata\Resource
```

Executa apenas a descoberta RFC 9728 de Protected Resource Metadata e aplica a validação §3.3 de
`resource`.

```php
$OAuth->describe (string $issuer): Metadata\Server
```

Executa a descoberta RFC 8414 de Authorization Server Metadata (com fallback OIDC Discovery em
404/não-200) e aplica igualdade exata de `issuer` (§3.3) e PKCE `S256` obrigatório.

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

Realiza o registro dinâmico RFC 7591 em `$Server->registration`. Negocia
`token_endpoint_auth_method` (`none`, `client_secret_basic`, `client_secret_post`) quando
`$authentication` for `null`.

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

Monta uma requisição authorization-code com PKCE `S256` + `resource` RFC 8707 e devolve o snapshot
`Authorization` (gerando `PKCE` e `state` por CSPRNG quando omitidos).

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

Interpreta um desafio `403 insufficient_scope`, mescla os escopos já concedidos para `$resource`
com os novos escopos exigidos e devolve uma nova `Authorization` com PKCE `S256` e `state` novos.

```php
$OAuth->validate (Authorization $Authorization, array|string $callback): string
```

Valida `state` (`hash_equals`), `iss` (RFC 9207), `error` OAuth, origem/caminho do redirect (para
URLs completas) e ausência de parâmetros duplicados, devolvendo o código de autorização verificado.

```php
$OAuth->exchange (
   Metadata|Server $Metadata,
   Client $Client,
   Authorization $Authorization,
   array|string $callback
): Grant
```

Valida `$callback`, troca o código de autorização com `code_verifier` PKCE e `resource` RFC 8707,
valida `token_type` (`Bearer`), persiste no `$Store` quando configurado e devolve o `Grant`
vinculado.

```php
$OAuth->refresh (
   Metadata|Server $Metadata,
   Client $Client,
   Grant $Grant,
   null|array $scopes = null
): Grant
```

Renova `$Grant` com `resource` RFC 8707, preservando `$Grant->refresh` quando o servidor não o
rotaciona, salvando o grant atualizado no `$Store` e removendo-o via `$Store->forget()` em caso de
`invalid_grant`.

```php
$OAuth->provide (
   string $resource,
   null|Metadata|Server $Metadata = null,
   null|Client $Client = null,
   bool $force = false
): null|string
```

Carrega o grant do `$resource` canônico no `$Store`, confere o vínculo RFC 8707, renova
proativamente dentro de `$leeway` (ou quando `$force` é `true`) e devolve o access token Bearer ou
`null`.

```php
$OAuth->bind (
   string $resource,
   null|Metadata|Server $Metadata = null,
   null|Client $Client = null
): Closure
```

Devolve o hook `fn (): null|string` vinculado ao `$resource` canônico, pronto para o parâmetro
`Token:` de `Bootgly\WPI\Nodes\MCP_Client_CLI`.

### Entidades de apoio

- `OAuth\Challenge` — `Challenge::parse (string|array $header): null|self`; propriedades
  `$metadata`, `$scopes`, `$error`, `$description`, `$realm`, `$parameters`, `$insufficient`.
- `OAuth\Client` — `$id`, `$secret` (`#[Secret]`), `$authentication`, `$redirects`, `$name`,
  `$issued`, `$expires`, `$registrationToken` (`#[Secret]`), `$registrationURI` (`#[Secret(URI: true)]`), `$confidential`.
- `OAuth\Authorization` — `$URI` (`#[Secret]`), `$state` (`#[Secret]`), `$verifier` (`#[Secret]`),
  `$challenge`, `$method`, `$redirect`, `$resource`, `$issuer`, `$issuerRequired`, `$scopes`.
- `OAuth\Grant` — `$access` (`#[Secret]`), `$refresh` (`#[Secret]`), `$type`, `$resource`,
  `$issuer`, `$scopes`, `$issued`, `$expires`, `$refreshable`; métodos `check (int $now, int $leeway = 0): bool`,
  `match (string $resource, bool $insecure = false): bool`, `cover (string ...$scopes): bool`.
- `OAuth\Metadata` (`$Resource`, `$Server`), `OAuth\Metadata\Resource`, `OAuth\Metadata\Server` (`$public`).
- `OAuth\PKCE` — `PKCE::generate (int $bytes = 32): self`, `PKCE::derive (string $verifier): string`,
  `PKCE::verify (string $verifier, string $challenge): bool`.
- `OAuth\Remote` (`send (Request $Request, bool $publicOnly = false): Response`, `check (string $URI): bool`),
  `OAuth\Remote\Request`, `OAuth\Remote\Response` (`read (string $name): null|string`).
- `OAuth\Store` (`load`, `save`, `forget`) e `OAuth\Stores\Memory` (`load`, `save`, `forget`, `clear`).
- `OAuth\Failure` (`$kind`, `$status`, `$error`, `$description`, `$refusal` — parâmetro opcional
  final `bool $refusal = false` no construtor; `true` sinaliza uma recusa de política que aborta
  a descoberta imediatamente) e `OAuth\Failure\Kinds`.
