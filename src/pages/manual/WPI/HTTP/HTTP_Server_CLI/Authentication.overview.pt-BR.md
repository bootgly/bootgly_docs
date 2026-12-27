# HTTP Server CLI — Authentication

A autenticação HTTP do Bootgly é dividida em camadas pequenas:

- **Credenciais do Request** fazem o parse de headers Basic `Authorization` sem confiar neles.
- **Metadados de token do Request** expõem transporte Bearer como `$Request->token`.
- **Guards de autenticação** verificam credenciais e emitem challenges conscientes do protocolo.
- **O middleware `Authentication`** executa um ou mais guards em rotas protegidas.

Mecanismos suportados no HTTP Server CLI:

| Mecanismo | Caso de uso | Transporte |
| --- | --- | --- |
| Basic | Compatibilidade, desenvolvimento, endpoints simples protegidos | `Authorization: Basic ...` |
| Bearer | Tokens opacos de API e access tokens | `Authorization: Bearer <token>` |
| JWT | Tokens compactos assinados e verificados pelo Bootgly | `Authorization: Bearer <jwt>` |
| Session | Fluxos de browser baseados em `$Request->Session` | Cookie de sessão |

> Digest authentication intencionalmente não faz parte desta primeira implementação.

## Credenciais do Request

`$Request->authenticate()` faz o parse de credenciais Basic no header HTTP `Authorization` e retorna um objeto de credenciais ou `null`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Authentications\Basic;

$Credentials = $Request->authenticate();

if ($Credentials instanceof Basic) {
   $username = $Credentials->username;
   $password = $Credentials->password;
}
```

O parser não verifica credenciais. A verificação pertence aos guards e resolvers da aplicação. Tokens Bearer e JWT ficam em `Router\Middlewares`: leia `$Request->token` ou use os guards Bearer/JWT.

O request também expõe metadados lazy de autenticação:

```php
$Request->username; // username do Basic
$Request->password; // password do Basic
$Request->token;    // token Bearer
```

## Challenges do Response

Use `$Response->authenticate()` para retornar um challenge Basic `401 Unauthorized`. Challenges Bearer são emitidos pelos guards Bearer/JWT para manter as definições dentro de `Router\Middlewares`.

### Challenge Basic

```php
use Bootgly\WPI\Modules\HTTP\Server\Response\Authentication\Basic;

return $Response->authenticate(new Basic(
   realm: 'Bootgly Protected Area'
));
```

Emite:

```http
WWW-Authenticate: Basic realm="Bootgly Protected Area"
```

O realm é escrito como quoted-string da RFC 9110: `"` e `\` são escapados com uma barra invertida, então `realm: 'Team "Ops"'` vira `realm="Team \"Ops\""`. Uma tabulação horizontal é enviada como está; o guard `Basic` recusa um realm com qualquer outro caractere de controle (CR, LF, NUL, DEL…) com `InvalidArgumentException` ao ser configurado. Chamar `$Response->authenticate()` diretamente não verifica o realm: mantenha caracteres de controle fora dele — um realm com NUL ou DEL deixa o `401` sem o header `WWW-Authenticate`.

### Challenge Bearer

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Bearer = new Bearer(
   Resolver: fn (string $token): bool => $token === 'demo-bearer-token',
   realm: 'Bootgly API',
   error: 'invalid_token',
   description: 'The access token is missing or invalid.',
   URI: 'https://docs.bootgly.com/manual/WPI/HTTP/HTTP_Server_CLI/Authentication',
   scope: 'demo:read',
   metadata: 'https://api.example.com/.well-known/oauth-protected-resource'
);
```

Quando a requisição enviou um token Bearer que o guard recusou, o challenge traz os atributos de erro da RFC 6750:

```http
WWW-Authenticate: Bearer realm="Bootgly API", error="invalid_token", error_description="The access token is missing or invalid.", error_uri="https://docs.bootgly.com/manual/WPI/HTTP/HTTP_Server_CLI/Authentication", scope="demo:read", resource_metadata="https://api.example.com/.well-known/oauth-protected-resource"
```

Quando a requisição não enviou token Bearer algum — sem header `Authorization`, com um vazio, ou com outro esquema como `Basic` — o cliente ainda não foi avisado de que precisa de um token, então o challenge não traz informação de erro (RFC 6750 §3.1): `error`, `error_description` e `error_uri` ficam de fora; `realm`, `scope` e `resource_metadata` permanecem.

```http
WWW-Authenticate: Bearer realm="Bootgly API", scope="demo:read", resource_metadata="https://api.example.com/.well-known/oauth-protected-resource"
```

`metadata` é a URL de metadados do recurso protegido (RFC 9728). Ela é enviada como `resource_metadata="…"` depois dos outros atributos, para que clientes OAuth (entre eles clientes MCP) descubram qual servidor de autorização emite tokens para este recurso. Deixe-a vazia (o padrão) para omiti-la. Atributos vazios são sempre omitidos.

O Bootgly envia a URL; o documento atrás dela é você quem serve. Ele DEVE trazer `resource` — o
identificador do recurso, a URL que os seus clientes chamam (para um endpoint MCP, a URL do MCP) —
ao lado dos servidores de autorização: os clientes conferem esse valor e recusam um documento que
nomeia outro recurso (RFC 9728 §3.3).

```json
{
   "resource": "https://mcp.example.com/mcp",
   "authorization_servers": ["https://auth.example.com"]
}
```

Nomeie a URL exata que seus clientes chamam: um cliente que achou o documento pelo
`resource_metadata` compara o `resource` com a URL que ele requisitou (RFC 9728 §3.3). Sirva um
documento por URL protegida, em `/.well-known/oauth-protected-resource` mais o caminho dela — o de
cima em `/.well-known/oauth-protected-resource/mcp`. Alguns clientes MCP (o do Bootgly entre eles)
também aceitam a origem num documento servido na raiz; um cliente estrito não.

Todo valor de atributo é escrito como quoted-string da RFC 9110: `"` e `\` são escapados com uma barra invertida, então `realm: 'Team "Ops" \ API'` vira `realm="Team \"Ops\" \\ API"`. Um valor com caractere de controle (CR, LF, NUL, HTAB, DEL…) nunca pode ser citado com segurança, então o construtor do `Bearer` (e do `JWT`) o recusa com `InvalidArgumentException` — um challenge mal configurado falha no boot, nunca durante a requisição.

Os atributos da RFC 6750 são mais estreitos que uma quoted-string, e o construtor impõe seus conjuntos de caracteres (RFC 6750 §3), nomeando o parâmetro na mensagem da exceção:

| Argumento | Atributo | Caracteres permitidos |
|---|---|---|
| `error` | `error` | ASCII imprimível e espaço, sem `"` e `\` (`%x20-21 / %x23-5B / %x5D-7E`) |
| `description` | `error_description` | os mesmos de `error` |
| `URI` | `error_uri` | uma URI-reference de ASCII imprimível sem espaço, `"` e `\` (`%x21 / %x23-5B / %x5D-7E`) |
| `scope` | `scope` | scope-tokens (ASCII imprimível sem espaço, `"` e `\`) separados por um espaço |

Assim, `description: 'The "token" expired'` ou `scope: 'files:read  files:write'` (dois espaços) lançam `InvalidArgumentException`, enquanto `realm` e `metadata` mantêm a regra de quoted-string acima (aspas, barras invertidas e bytes `0x80`–`0xFF` permitidos). Valores vazios são omitidos, nunca recusados.

## Middleware Authentication

O middleware recebe um objeto de estratégia `Authenticating`. A estratégia guarda os guards na ordem de avaliação.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
```

Quando qualquer guard autentica com sucesso, o handler da rota executa. Quando todos falham, o middleware usa o primeiro guard para montar o response de challenge.

`Authentication` exige pelo menos um guard. Criá-lo com uma estratégia `Authenticating` vazia lança `InvalidArgumentException`, evitando que rotas protegidas falhem fechadas silenciosamente por má configuração.

Callbacks customizados de fallback podem renderizar body ou headers extras para requests negados, mas o middleware normaliza o response retornado para `401 Unauthorized` antes e depois do callback. Isso evita respostas `200 OK` acidentais em falhas de autenticação. Fallbacks que redirecionam são a exceção: um resultado de callback que já é um redirect (status 3xx + header `Location`) é devolvido intocado, permitindo que fluxos browser/sessão enviem visitantes para a página de login com um `303` real.

```php
$Auth = new Authentication(
   Authenticating: $Bearer,
   Fallback: function (Request $Request, Response $Response): Response {
      return $Response(body: 'Custom unauthorized body');
   }
);
```

Guards de autenticação expõem metadados por propriedades declaradas em `Request`: `$Request->identity` para o principal autenticado e `$Request->claims` para claims verificados de tokens. Doubles de Request também devem declarar essas propriedades, ou usar `stdClass` em testes leves.

## Notas de hardening

- Combine rotas Basic e Bearer com `RateLimit` para reduzir tentativas de brute force.
- Callbacks de resolver devem comparar segredos com `hash_equals()` ao verificar passwords, tokens de API ou segredos compartilhados.
- Coloque proteção CSRF antes de rotas autenticadas de browser que alteram estado; rotas de token/API que não usam cookies podem ser isentas pela política da rota.
- JWT é transportado como token Bearer e compartilha o hook `$Request->token` com credenciais Bearer opacas.
- Um resolver recebe a própria credencial: marque esse parâmetro com `#[SensitiveParameter]` (`use SensitiveParameter;`), como em `function (#[SensitiveParameter] string $token, Request $Request): bool`, para que um stack trace lançado dentro dele — e a página de debug de desenvolvimento — não mostre o token. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

## Guard Bearer token

Use o guard Bearer para tokens opacos de API. O resolver recebe o token e o `Request`.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Bearer = new Authenticating(
   new Bearer(function (string $token, Request $Request): bool {
      return $token === 'demo-bearer-token';
   })
);

yield $Router->route('/auth/bearer', function (Request $Request, Response $Response) {
   return $Response->JSON->send([
      'authorized' => true,
      'guard' => 'Bearer',
   ]);
}, GET, middlewares: [new Authentication($Bearer)]);
```

Teste:

```bash :toolbar="true";
curl -H 'Authorization: Bearer demo-bearer-token' http://localhost:8082/auth/bearer
```

Um resolver pode retornar:

- `false` ou `null` para negar.
- `true` para expor o token como `$Request->identity`.
- qualquer valor customizado para expor esse valor como `$Request->identity`.

## Guard JWT

O Bootgly inclui um signer/verifier JWT nativo em `Bootgly\API\Security\JWT`. JWT não é um schema HTTP separado; ele usa transporte Bearer. Crie o objeto JWT uma vez no boot da aplicação e compartilhe entre requests em vez de reconstruir o key set por request.

```php
use Bootgly\API\Security\JWT;
use Bootgly\API\Security\JWT\Policies;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\JWT as JWTGuard;

$Token = new JWT('bootgly-demo-authentication-secret');

yield $Router->route('/auth/jwt/issue', function (Request $Request, Response $Response) use ($Token) {
   $token = $Token->sign([
      'sub' => 'demo-user',
      'scope' => 'demo:read',
      'exp' => time() + 3600,
   ]);

   return $Response->JSON->send([
      'token' => $token,
      'authorization' => "Bearer {$token}",
   ]);
}, GET);

$Policies = new Policies(
   issuers: 'https://issuer.bootgly.dev',
   audiences: 'api://bootgly-demo',
   subject: true
);
$JWT = new Authenticating(new JWTGuard($Token, $Policies));

yield $Router->route('/auth/jwt', function (Request $Request, Response $Response) {
   return $Response->JSON->send([
      'authorized' => true,
      'guard' => 'JWT',
   ]);
}, GET, middlewares: [new Authentication($JWT)]);
```

A assinatura JWT lança `RuntimeException` quando claims ou headers não podem ser codificados como JSON. A verificação JWT rejeita tokens malformados, algoritmos não suportados, valores `typ` não suportados, assinaturas inválidas, `exp` expirado, `nbf` futuro e `iat` futuro. O segredo HS256 precisa ter no mínimo 32 bytes. `Policies` pode exigir `iss` exato, `aud` compatível, `sub` não vazio e `jti` não vazio. O guard ainda retorna apenas um desafio Bearer genérico `invalid_token` para o cliente (ou, quando nenhum token foi enviado, o desafio sem código de erro).

O padrão de `JWT->leeway` é `0`, então a verificação de claims temporais é estrita. Defina um valor pequeno, como `5` segundos, quando seus servidores puderem ter pequeno desvio de relógio.

Para testes determinísticos, use `JWT->freeze($timestamp)` e depois `JWT->resume()` para voltar ao relógio real.

Quando o claim `sub` existe, o guard expõe `Bootgly\API\Security\Identity` como `$Request->identity`. Ele sempre expõe claims verificados como `$Request->claims` e headers protegidos verificados como `$Request->tokenHeaders`. Um claim JWT `scope` separado por espaços ou um claim `scp` em string/array é normalizado em `Identity->scopes`, então `$Request->identity->check('demo:read')` funciona para usuários JWT. Quando ambos existem, `scope` tem precedência sobre `scp`.

### RS256, JWKS e rotação de chaves

Use `Bootgly\API\Security\JWT\Key` para ids de chave explícitos e `Bootgly\API\Security\JWT\KeysJWKS` para documentos JWKS locais:

```php
use Bootgly\API\Security\JWT;
use Bootgly\API\Security\JWT\Key;
use Bootgly\API\Security\JWT\KeysJWKS;

$Signer = new JWT($privatePem, 'RS256');
$Signer->select(new Key($privatePem, 'RS256', 'current'));

$Verifier = new JWT($publicPem, 'RS256');
$Verifier->trust(KeysJWKS::parse($jwks, 'RS256'));
```

`KeysJWKS::parse()` mantém toda chave RS256 suportada e pula irmãs não suportadas — chaves de criptografia, outros algoritmos — como pede a RFC 7517, então um IdP que publica um documento misto nunca envenena a verificação; um documento com zero chaves suportadas continua falhando alto.

Sempre defina `kid` ao rotacionar chaves JWT. Um key set sem `kid` é intencionalmente single-slot para tokens compatíveis antigos; adicionar uma segunda chave default falha explicitamente em vez de fazer o verifier adivinhar.

Para issuers OAuth/OIDC externos, use `Bootgly\API\Security\JWT\Remote` com o `jwks_uri` do provedor:

```php
use Bootgly\API\Security\JWT;
use Bootgly\API\Security\JWT\Policies;
use Bootgly\API\Security\JWT\Remote;
use Bootgly\API\Security\JWT\Vault;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\JWT as JWTGuard;

$Remote = new Remote('https://issuer.example/.well-known/jwks.json');
$Remote->TTL = 900; // a propriedade pública é maiúscula; o argumento continua ttl:
$Remote->cache(new Vault);
$Verifier = new JWT($Remote, 'RS256');

$Policies = new Policies(
   issuers: 'https://issuer.example',
   audiences: 'api://bootgly-demo',
   subject: true
);

$JWT = new Authenticating(new JWTGuard($Verifier, $Policies));
```

`Remote` mantém um `KeySet` por processo e pode usar `Vault` para compartilhar registros JWKS versionados entre workers. A propriedade pública mutável `$TTL` (maiúscula) é o limite definido pelo operador, de `0` a `31.536.000` segundos; o argumento nomeado do construtor continua `ttl:`. A construção e atribuições posteriores a `$TTL` rejeitam valores negativos ou maiores sem substituir a última configuração válida. A antiga propriedade minúscula `$ttl` não é mais pública.

Redirects são seguidos um hop por vez, e todo destino precisa continuar em HTTPS, exceto quando `insecure: true` foi selecionado explicitamente para testes ou ambiente local controlado. Referências URI de `Location` são resolvidas conforme a RFC 3986 pelo resolvedor compartilhado [`URI`](/manual/ABI/Data/URI/overview/): segmentos de ponto são removidos sem colapsar barras consecutivas significativas, fragmentos nunca são enviados no alvo da requisição, e um destino que não é uma URI absoluta com host (`g:h`, `https:keys`) encerra a busca. Somente a resposta final fornece o status aceito e os headers de cache. Sua validade efetiva é o menor `Cache-Control: max-age`, reduzido por `Age` e limitado por `$TTL`; `no-store`, `no-cache` e `max-age=0` tornam a resposta obsoleta na hora e impedem a escrita no cache compartilhado (o piso abaixo ainda a retém em memória). Leitores compartilhados herdam a expiração absoluta do escritor, em vez de iniciar um novo TTL. `Remote` atualiza diante de um `kid` desconhecido e falha fechado em erros de busca, destinos de redirect inválidos, resposta final não-2xx, JSON inválido ou JWKS inválido. OIDC Discovery, `ETag`/`Last-Modified` e backoff exponencial continuam como camadas futuras.

**Destinos de redirect.** A busca nativa resolve cada hop uma única vez e conecta nos endereços resolvidos, na ordem do resolvedor: um endereço que recebe a requisição encerra o hop, e um recusado, inalcançável ou com TLS falho passa a vez ao próximo dentro do que resta do `timeout` do hop — o nome do hop continua sendo o header `Host` e o nome contra o qual o certificado TLS é verificado —, então uma segunda resposta DNS não consegue desviar a requisição. Depois que um hop foi respondido por um endereço público, um hop seguinte que resolve para qualquer endereço não público (classificado por [`Bootgly\ABI\IO\Resolver::classify()`](/manual/ABI/IO/Resolver/overview/) como diferente de `Scopes::Public` — loopback, privado, link-local, compartilhado/CGNAT, reservado, multicast, o prefixo NAT64 de uso local; um endereço IPv4 mapeado em IPv6, ou um no prefixo NAT64 bem conhecido `64:ff9b::/96`, é julgado como o IPv4 que carrega — um prefixo NAT64 específico de rede não é reconhecido) é recusado antes de qualquer requisição: a busca falha com `Failures::Network` e `$Remote->message` nomeia a recusa. A `$URI` configurada nunca é recusada, então um IdP de intranet num endereço privado continua funcionando, e seus redirects para outros endereços privados são seguidos; quando ela responde por um endereço público, seus redirects continuam públicos. Sem a extensão `sockets`, os endereços IPv6 de um hop vêm do DNS (o arquivo hosts não é lido para eles) depois dos IPv4, uma consulta a mais fora do `timeout` — instale a `ext-sockets` para resolver como o próprio PHP. Um `$Fetcher` customizado é dono do próprio transporte e não passa por essa checagem. Desde a 1.0.10.

**Um piso de origem.** A chave é resolvida antes de a assinatura ser checada, então sem um piso todo token — inclusive os forjados — faria um `Remote` obsoleto buscar o JWKS, travando o worker enquanto espera. Cada processo worker limita a frequência com que consulta a origem, independentemente dos headers de cache do IdP:

- um conjunto de chaves que a origem confirmou é **retido** — servido — por uma janela: o `cooldown` (padrão `60` segundos), ou o `$TTL` quando ele é positivo e menor. Ele é retido mesmo quando o IdP responde `no-store`, `no-cache` ou `max-age=0`, e mesmo com `ttl: 0` (que, portanto, retém pelo `cooldown` inteiro); esse conjunto continua nunca entrando no `Vault` compartilhado;
- uma busca que falhou é **repetida** — a mesma falha, falhando fechado — por um `cooldown`, então um erro transitório do IdP custa até um `cooldown` de rejeições naquele worker; passada a retenção, um conjunto expirado nunca é servido enquanto o IdP falha, e uma chamada feita enquanto uma busca está em andamento falha com `Network`;
- um `kid` desconhecido continua disparando uma atualização imediata — no máximo uma por `cooldown` por worker, e uma para a frota inteira enquanto o conjunto está fresco e compartilhado por um `Vault` — então uma chave que o IdP adiciona é aceita na hora no worker que atualiza, a menos que outro `kid` desconhecido já tenha gasto essa atualização; atrás de um `Vault`, os outros workers pegam uma rotação cacheável quando o próprio conjunto expira. Uma chave que o IdP remove é rejeitada depois que a validade do conjunto e a retenção tiverem passado;
- um resolvedor fixado em `RS256` recusa um token com outro `alg` sem buscar.

`refresh()` nunca passa pelo piso. Construa o `Remote` uma vez — no escopo do arquivo de rotas, como acima — nunca por requisição: o piso vive na instância. `cooldown: 0` o desliga e faz um IdP com `no-store` custar uma busca por verificação — deixe isso para testes.

O piso corre no `$tick` monotônico do [`Clock`](/manual/ABI/Clock/overview/) do resolvedor, e o frescor de um conjunto no seu `$time` de parede — o Clock do sistema, a menos que um seja passado como `Clock:`. Um teste percorre um `cooldown` inteiro sem dormir: `new Remote($URI, $Fetcher, cooldown: 60, Clock: $Clock)` com um `Bootgly\ACI\Tests\Doubles\Fake\Clock`, e então `$Clock->advance(60)`. O `timeout` de rede de um hop sempre corre no relógio do sistema.

`Vault` guarda seus registros no facade `Cache` do Bootgly. Por padrão usa o driver `file` (compartilhado entre workers no mesmo filesystem); passando um `Cache` com driver Redis, o JWKS, o estado de refresh tokens e as revogações são compartilhados entre hosts — e então é obrigatório um segredo HMAC compartilhado (≥ 32 bytes), para que todos os hosts consigam verificar os registros. Sem ele, cada host assinaria com um segredo próprio e leria os registros dos outros como miss (uma revogação não os alcançaria): um backend injetado que não seja `file`, `memory` ou `shared` sem `secret:` lança na construção. Ao migrar um deploy que rodava com segredo derivado, passe o conteúdo do arquivo `{path}{prefix}.secret` dele para manter os registros existentes:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\API\Security\JWT\Vault;

$Vault = new Vault(
   new Cache(['driver' => 'redis', 'host' => 'redis.internal']),
   secret: getenv('JWT_VAULT_SECRET')
);
```

Cada registro carrega um envelope HMAC-SHA256, então uma entrada alterada no backend de armazenamento falha na verificação e é lida como miss.

Para o `Remote`, o store compartilhado é uma otimização, nunca uma dependência: quando ele lança — um Redis fora do ar ou travado — uma leitura conta como miss e o worker consulta a origem sob o seu próprio piso, uma gravação que falha mantém o conjunto que a origem deu ao worker, e a reivindicação de frota do refresh por `kid` desconhecido volta ao `cooldown` do próprio worker, como sem um `Vault`. A verificação continua devolvendo um veredito `Verification` em vez de lançar. O worker então deixa o store de lado por um `cooldown`, de modo que um Redis travado lhe custa um timeout por janela, não um por request; `$Remote->outage` diz por que o store falhou por último (a classe e a mensagem da exceção, com as credenciais de URL redigidas) e volta a ficar vazio quando ele responde. Desde a 1.4.8.

`Vault::lock()` continua local ao host. A segurança na frota vem da ordem das gravações de `Tokens` em volta do `take()` atômico do store, num ÚNICO store linearizável — um único primário Redis, sem leitura em réplica, `noeviction`; um store `file` num diretório que vários hosts montam não é um store de frota. Mantenha os relógios dos hosts sincronizados (dentro de 60 segundos). Cada rotação deixa um tombstone que vive cerca de um tempo de vida do refresh, e com `noeviction` um store cheio recusa toda gravação em todos os hosts — limite a taxa do endpoint de refresh por subject e dimensione o `maxmemory` para as sessões ativas mais os refreshes que um tempo de vida acumula.

### Resolvers de chave customizados

`KeySet`, `KeysJWKS` e `Remote` são os resolvers que acompanham o framework, mas o slot que `trust()` preenche é uma interface — `Bootgly\API\Security\JWT\KeyResolver`. Implemente-a quando as chaves vivem em algum lugar que o Bootgly não tem como conhecer: sua própria tabela `jwt_keys`, um KMS, um HSM, um registro de chaves por tenant.

O contrato tem dois métodos. `resolve()` é chamado uma vez por verificação, depois de o header ser decodificado e seu `alg` aceito, e **antes** de a assinatura ser checada: ele recebe o `kid` do header protegido (`null` quando o token não carrega nenhum) e o algoritmo do token, e retorna a única `Key` autorizada a verificar aquele token — ou `null` para recusar. `fail()` só é consultado depois de um `null`, e seu caso de `Failures` vira a falha da `Verification`; retornar `null` ali significa "sem detalhe", e quem chamou vê o genérico `Failures::Key`.

```php
namespace Demo\Blog\Security;

use function is_array;
use function is_string;

use Bootgly\ADI\Databases\SQL;
use Bootgly\ADI\Databases\SQL\Builder\Auxiliaries\Operators;
use Bootgly\ADI\Databases\SQL\Builder\Identifier;
use Bootgly\API\Security\JWT;
use Bootgly\API\Security\JWT\Failures;
use Bootgly\API\Security\JWT\Key;
use Bootgly\API\Security\JWT\KeyResolver;

class Keys implements KeyResolver
{
   // * Data
   private SQL $Database;
   /**
    * Chaves já lidas da tabela, por `kid`.
    *
    * @var array<string,Key>
    */
   private array $Keys = [];

   // * Metadata
   private null|Failures $failure = null;


   public function __construct (SQL $Database)
   {
      $this->Database = $Database;
   }

   public function resolve (null|string $id, string $algorithm): null|Key
   {
      // ! Um resultado por chamada: limpa a falha da verificação anterior
      $this->failure = null;

      // ? Rotação exige um `kid` explícito — nunca adivinhe uma chave
      if ($id === null) {
         $this->failure = Failures::Key;
         return null;
      }

      $Key = $this->Keys[$id] ?? null;

      if ($Key === null) {
         $Builder = $this->Database
            ->table(new Identifier('jwt_keys'))
            ->select(new Identifier('algorithm'), new Identifier('material'))
            ->filter(new Identifier('kid'), Operators::Equal, $id)
            ->filter(new Identifier('retired'), Operators::Equal, 0)
            ->limit(1);

         $row = $this->Database->query($Builder)->rows[0] ?? null;
         if (is_array($row) === false || is_string($row['material'] ?? null) === false) {
            $this->failure = Failures::Key;
            return null;
         }

         $Key = new Key($row['material'], (string) $row['algorithm'], $id);
         $this->Keys[$id] = $Key;
      }

      // ? O `alg` do token tem de ser aquele para o qual esta chave foi cadastrada
      if ($Key->algorithm !== $algorithm) {
         $this->failure = Failures::Algorithm;
         return null;
      }

      return $Key;
   }

   public function fail (): null|Failures
   {
      return $this->failure;
   }
}

$Verifier = new JWT($currentSecret, 'HS256');
$Verifier->trust(new Keys($Database));
```

A rotação vira uma linha: insira a nova chave com um `kid` novo, assine com ela, e marque `retired = 1` na linha antiga assim que nenhum token vivo ainda a carregue. Tokens assinados por uma chave aposentada param de resolver, e `inspect()` responde `Failures::Key` — o resolver nunca recai para "a única chave que ele tem", que é exatamente o que torna a rotação segura.

Três regras que o exemplo segue, e o seu também deve seguir:

- **Nunca ignore `$algorithm`.** Retornar uma chave cadastrada para outro algoritmo é como ataques de confusão de algoritmo acontecem. O `KeySet` recusa do mesmo jeito.
- **Recuse um `$id` `null`, a menos que você realmente tenha uma chave legada de slot único.** Adivinhar entre candidatas é o modo de falha que o `KeySet` foi desenhado para evitar — ele retorna `null` sempre que um token sem `kid` casa com mais de uma chave.
- **Zere a falha no topo de `resolve()`.** `fail()` é lido logo depois de um resolve `null`, então um caso velho de uma verificação anterior rotularia esta errado. O `Remote` limpa o dele a cada resolve bem-sucedido pelo mesmo motivo.

Faça cache das chaves resolvidas dentro do resolver, como acima: `resolve()` roda em toda requisição verificada, e um round trip de banco por requisição é custo de hot path. Mantenha o cache local ao processo a menos que o material já esteja protegido — o `Vault` existe para o caso compartilhado.

### Refresh tokens e uso de `jti`

Para apps fullstack first-party, mantenha access tokens curtos e rotacione refresh tokens opacos com `Bootgly\API\Security\JWT\Tokens`:

```php
use Bootgly\API\Security\JWT\Replay;
use Bootgly\API\Security\JWT\Token;
use Bootgly\API\Security\JWT\Tokens;
use Bootgly\API\Security\JWT\Usage;
use Bootgly\API\Security\JWT\Vault;

$Vault = new Vault;
$Tokens = new Tokens($Vault);

$Issued = $Tokens->mint('user-42', 60 * 60 * 24 * 30, [
   'role' => 'admin',
]);

$Rotated = $Tokens->rotate($Issued->refresh, 60 * 60 * 24 * 30);
if ($Rotated instanceof Replay) {
   // incidente: registrar subject/family e forçar logout dos siblings
}
elseif ($Rotated instanceof Token) {
   // emitir o novo refresh token para o cliente
}
```

`Tokens` guarda o estado de refresh por hash do token, consome o refresh antigo na rotação, mantém um tombstone com `subject`/claims para auditoria e retorna `Replay` quando um refresh já consumido é reutilizado. Replay revoga a família inteira — até o token mais novo dela expirar — e deve ser tratado como incidente.

`rotate()` tem quatro resultados: o `Token` sucessor; um `Replay`; `null` para um token desconhecido ou expirado, ou de uma família revogada; ou uma `RuntimeException` quando o store recusa uma gravação — o token apresentado então continua válido para um retry, a menos que o store já o tenha consumido. Duas rotações concorrentes de um mesmo token, num host ou em dois hosts que compartilham o store, resultam em no máximo um `Token`: o outro chamador recebe um `Replay` ou `null` e a família é revogada, então um cliente não deve enviar dois refreshes ao mesmo tempo. Um logout (`revoke()`) que disputa com um refresh retorna `true` e não deixa sucessor vivo.

Use `Usage` quando os valores `jti` de access tokens precisam de revogação persistente ou proteção single-use contra replay:

```php
$Usage = new Usage($Vault);
$Verifier->track($Usage);

$Usage->block('access-token-jti', 300);

$SingleUse = new Usage($Vault, single: true);
$Verifier->track($SingleUse);

$OptionalJTI = new Usage($Vault, required: false);
```

`Usage` roda apenas depois de assinatura, claims temporais e `Policies` opcionais passarem. Por padrão ele exige claim `jti`; use `required: false` apenas quando tokens sem identificador devem passar sem revogação persistente. O modo single-use exige claim `exp` para que o marcador `jti` visto expire automaticamente.

## Guard Basic

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Basic as BasicGuard;

$Basic = new Authenticating(
   new BasicGuard(function (string $username, string $password, Request $Request): bool {
      return $username === 'demo' && $password === 'secret';
   })
);

yield $Router->route('/auth/basic', function (Request $Request, Response $Response) {
   return $Response->JSON->send([
      'authorized' => true,
      'guard' => 'Basic',
   ]);
}, GET, middlewares: [new Authentication($Basic)]);
```

Teste:

```bash :toolbar="true";
curl -u demo:secret http://localhost:8082/auth/basic
```

## Guard Session

Use o guard Session quando o estado de autenticação vive em `$Request->Session`. Ele verifica uma chave de sessão e expõe o valor armazenado como `$Request->identity`.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;

$Session = new Authenticating(new SessionGuard(key: 'identity'));

yield $Router->route('/account', function ($Request, $Response) {
   return $Response->JSON->send([
      'authorized' => true,
   ]);
}, GET, middlewares: [new Authentication($Session)]);
```

Falhas de Session retornam um `401 Unauthorized` genérico sem header `WWW-Authenticate`.

## Guard Remember

Use o guard Remember para reviver sessões a partir de um cookie persistente de dispositivo confiável (remember-me). Ele valida e rotaciona o token pelo store `Bootgly\API\Security\Tokens\Trust`, regenera o id de sessão (defesa contra fixation), instala a identity na sessão e reemite o cookie rotacionado.

```php
use Bootgly\API\Security\Tokens\Trust;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Remember;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;

$Trust = new Trust($Response->Database->Database);
$Auth = new Authentication(new Authenticating(
   new SessionGuard,          // a checagem barata de sessão vence
   new Remember($Trust)       // revival por cookie só quando a sessão falha
));
```

O guard é o dono do cookie remember: fluxos de login chamam `emit()` após `Trust->issue()` e fluxos de logout chamam `forget()`. A política do cookie é do framework, via estáticas (`Remember::$name`, `$lifetime`, `$secure`, `$httpOnly`, `$sameSite`) — defaults endurecidos que o php.ini não consegue rebaixar.

`Trust` mantém somente o digest do validator imediatamente anterior durante uma
janela de tolerância privada e fixa de cinco segundos. Quando uma duplicata
ainda em andamento apresenta esse validator exato dentro da janela, o guard
recusa sem autenticar, limpar o cookie nem revogar dispositivos. Um replay
depois da janela, ou qualquer validator errado não relacionado para uma série
conhecida, é a assinatura de cookie roubado: o store revoga todos os
dispositivos do usuário e o guard limpa o cookie somente depois que a revogação
tem sucesso. Se ela falhar, `rotate()` retorna `null`, em vez de fabricar um
incidente de roubo.

`Tokens->revoke()` e `Trust->revoke()` retornam `null|int`: `0` significa que o
statement teve sucesso sem encontrar uma linha, enquanto `null` significa uma
falha de banco registrada. Callers que prometem logout em todo lugar ou
invalidação de credenciais precisam tratar `null` como falha de infraestrutura.

A tabela `tokens` dos tokens de ação precisa impor
`UNIQUE (user_id, purpose)`. `mint()` usa um único upsert atômico, portanto dois
callers concorrentes podem ambos receber um token enquanto somente o valor
vencedor permanece válido. Aplique a migration
`20260822000200_unique_tokens_user_purpose` do scaffold Auth antes de fazer
deploy desse código. Pause os writers de action tokens durante a transição não
transacional de deduplicação/índice no MySQL. Para rollback, restaure e drene
primeiro o código antigo; só então, quando nenhum worker novo restar, remova
opcionalmente o índice unique.

A tabela `trusts` subjacente precisa das colunas nullable `previous VARCHAR(64)`
e `rotated BIGINT`; aplique
as duas migrations aditivas antes do deploy e reinicie ou drene todos os
workers como uma única coorte.

Veredictos de credencial, token de ação e dispositivo confiável são sempre
lidos do banco primário, mesmo com réplicas configuradas. Stores apoiados em
`Transaction` usam `SELECT ... FOR UPDATE` no MySQL/PostgreSQL; no PostgreSQL,
Repeatable Read pode falhar fechado com SQLSTATE `40001` e exige rollback mais
uma repetição da transação inteira. O SQLite usa uma barreira de writer de zero
linhas e pode falhar fechado com `database is locked` para um snapshot
obsoleto. Os locks duram até commit/rollback, transações read-only falham
fechadas e essas transações devem permanecer curtas. As assinaturas dos
construtores não mudam; os retornos de revogação são nullable como descrito
acima. Veja o
**[guia de Authentication](/guide/authentication/overview/)** para o scaffold
completo de sessão/cookie e a sequência de upgrade.

## Múltiplos guards

Você pode compor guards em ordem:

```php
$API = new Authenticating(new JWTGuard($Token));
$API->add(new Bearer(function (string $token, Request $Request): bool {
   return $token === 'legacy-api-token';
}));

yield $Router->route('/api/private', $Handler, GET, middlewares: [new Authentication($API)]);
```

Neste exemplo, o Bootgly tenta JWT primeiro e depois o Bearer opaco. Se ambos falharem, o guard JWT define o challenge porque é o primeiro guard.

## Guards que esperam por I/O

Por padrão um guard roda de forma síncrona: o seu `Resolver` não pode esperar por um banco de dados
sem bloquear o worker. Quando a consulta precisa esperar — um token guardado no banco de dados, uma
linha de remember-me —, ligue o **modo deferred** com `deferred: true`:

```php
use const Bootgly\WPI;

$Bearer = new Bearer(function (string $token, Request $Request): mixed {
   // ! Dentro do deferral, WPI->Response é a Response deferred
   $WPI = WPI;

   return $WPI->Response->Database
      ->fetch('SELECT user_id FROM access_tokens WHERE token = ?', [$token])
      ->cell;
});

yield $Router->route('/api/orders', $Handler, GET, middlewares: [
   new Authentication(new Authenticating($Bearer), deferred: true)
]);
```

O que o modo faz com cada request:

- **Sem credenciais** — nenhum guard reconhece credenciais no request (`Guard::detect()`, uma
  checagem de header ou cookie sem I/O): o challenge (ou o `Fallback`) é respondido na hora, sem
  defer e sem capturar o request.
- **Com credenciais** — o request sofre defer uma vez; os guards e depois o seu handler rodam
  dentro desse deferral, sobre o snapshot do `Request` dele. A query de um guard suspende o
  deferral; o worker atende outros requests enquanto isso. O handler recebe o snapshot, com a
  identity que o guard expôs, os seus campos e headers.
- **Uma credencial recusada** — o challenge do guard (`401`, ou o `Fallback`) é escrito na Response
  deferred.

A cadeia de guards é limitada por `timeout` (segundos, padrão `5`; `0` desliga o limite): passado
esse tempo, o request é respondido com `503`, mesmo quando um guard captura a interrupção e retorna.
O handler não é limitado por ele — pode esperar o quanto o seu próprio trabalho permitir.

Dentro do deferral, **responda na `$Response` que você recebe**. Um handler (ou um `Fallback`) que
retorna outra `Response` é recusado: o request é respondido com o challenge `401` do primeiro guard
e o modo registra um warning uma vez. Um `Fallback` que redireciona (3xx + `Location`) continua sendo
devolvido como está quando responde a um request sem credenciais fora de um deferral — esse request
nunca sofre defer.

Os cookies que um guard emite enquanto autentica — o cookie de remember rotacionado e o novo cookie
de sessão de um revival do `Remember` — chegam ao cliente em toda resposta desse request, um `500`
ou um `503` inclusive, então um token rotacionado nunca se perde por causa de um erro.

Um `Authentication` no modo alcançado dentro de um deferral que outro `Authentication` no modo abriu
— um global empilhado com um de rota — roda os seus guards ali mesmo, sobre o mesmo snapshot. Atrás
de qualquer outro middleware que fez defer, ele faz defer de novo: os seus guards rodam sobre um
segundo snapshot do request.

Os guards nativos respondem `detect()` a partir do head do request. Um **guard customizado** deve
implementá-lo também; o padrão responde `true` ("pode trazer credenciais"), então um request sem
credenciais ainda sofre defer antes de ser recusado:

```php
public function detect (object $Request): bool
{
   return $Request->Header->get('X-Api-Key') !== null;
}
```

Um request com uma credencial falsa ainda sofre defer: o que ele custa é um snapshot, cobrado do
orçamento de bodies do worker, por no máximo `timeout`. Sob esse orçamento, um request cujo snapshot
não cabe é respondido com `503`.

Um listener de `Session\Events::Regenerate` atrás de um modo com um guard `Remember` não deve
esperar por I/O: um limite que expira durante essa espera responde `503` depois que a linha de
remember foi rotacionada mas antes que o seu cookie fosse emitido, e passado o período de tolerância
da rotação (5 segundos) o cookie antigo do cliente é lido como roubo.

## Protegendo um endpoint MCP

Um servidor MCP exposto via Streamable HTTP é um recurso protegido OAuth: uma chamada sem autenticação deve responder `401` com um challenge que aponta para os metadados do recurso, um token sem scope suficiente deve responder `403 insufficient_scope`, e clientes de navegador precisam conseguir ler os headers de sessão e de challenge. Os três middlewares cobrem isso juntos:

```php
use Bootgly\API\Security\Identity;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorizing;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorization;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authorization\Scope;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\CORS;

$Bearer = new Bearer(
   Resolver: function (string $token): null|Identity {
      // Look the access token up in your token store.
      return $token === 'demo-mcp-token'
         ? new Identity(id: 'mcp-client', scopes: ['mcp:read'])
         : null;
   },
   realm: 'mcp',
   metadata: 'https://mcp.example.com/.well-known/oauth-protected-resource'
);

yield $Router->route('/mcp', $Handler, [GET, POST, DELETE, OPTIONS], middlewares: [
   new CORS(
      origins: ['https://app.example.com'],
      headers: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
      expose: ['Mcp-Session-Id', 'WWW-Authenticate']
   ),
   new Authentication(new Authenticating($Bearer)),
   new Authorization(new Authorizing(
      new Scope('mcp:tools', Bearer: $Bearer)
   )),
]);
```

O que cada requisição recebe:

- Sem token → `401 Unauthorized` com `WWW-Authenticate: Bearer realm="mcp", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"` — o cliente lê a URL de metadados e busca um token.
- Com token desconhecido → `401 Unauthorized` com `WWW-Authenticate: Bearer realm="mcp", error="invalid_token", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"`.
- Um token cuja identidade não tem `mcp:tools` → `403 Forbidden` com `WWW-Authenticate: Bearer realm="mcp", error="insufficient_scope", scope="mcp:tools", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"`, para que o cliente peça um token com esse scope.
- Um preflight (`OPTIONS`) de `https://app.example.com` → `204` do `CORS`, antes de Authentication executar.

Mantenha o `CORS` primeiro: assim as respostas `401`/`403` ainda carregam `Access-Control-Allow-Origin` e `Access-Control-Expose-Headers: Mcp-Session-Id, WWW-Authenticate`, que é o que permite ao JavaScript do navegador ler o challenge. Uma requisição de uma origem fora da allowlist recebe `403` do `CORS` sem nenhum dos dois headers.

O guard `JWT` é um `Bearer`, então aceita o mesmo argumento `metadata:` e pode ser passado ao `Scope` do mesmo jeito. Veja a página [Authorization](/manual/WPI/HTTP/HTTP_Server_CLI/Authorization/overview/) para o gate `Scope` e a página [Middlewares](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/) para o `CORS`.

Quando a busca do token precisa esperar por I/O — um token guardado no banco de dados —, use o modo deferred, `new Authentication(new Authenticating($Bearer), deferred: true)` (veja *Guards que esperam por I/O* acima): o transporte roda dentro do mesmo deferral, sobre o snapshot que o guard autenticou — ou, com um `timeout` próprio, num deferral aninhado sobre uma cópia dele. Veja **[Autenticar com um token guardado no banco de dados](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/)** na página do MCP.

## Projeto demo

O repositório inclui exemplos funcionais em `projects/Demo/HTTP_Server_CLI`:

- `router/routes/Authentication.routes.php`

Adicione `'Authentication'` em `router/router.index.php`, inicie o servidor demo e abra `GET /auth` para ver comandos executáveis das rotas Bearer, JWT e Basic.

Para os fluxos de sessão/cookie (registro, verificação de e-mail, login + remember-me, redefinição de senha), veja o demo exportável **Auth** em `bootgly-web/projects/Demo/Auth` e o **[guia de Authentication](/guide/authentication/overview/)**.

## Referência

### Bootgly\API\Security\JWT\KeyResolver

```php
public function resolve (null|string $id, string $algorithm): null|Key
```

Retorna a única `Key` autorizada a verificar um token, ou `null` para recusá-lo. O `JWT::inspect()` o chama uma vez por verificação — depois de o header protegido ser decodificado e seu `alg` e `typ` aceitos, e antes de a assinatura ser checada — então a chave devolvida é a chave com que a assinatura é então verificada. `$id` é o `kid` do header, já validado como string, ou `null` quando o token não carrega nenhum; `$algorithm` é o `alg` do token. O resolver é dono da checagem de algoritmo: uma chave cadastrada para outro algoritmo tem de ser recusada, não devolvida. Um `null` encerra a verificação imediatamente — a assinatura nunca é checada e nenhuma claim é lida.

```php
public function fail (): null|Failures
```

Retorna o motivo pelo qual o último `resolve()` recusou, ou `null` quando o resolver não guarda estado de falha. Ele é consultado **apenas** depois de `resolve()` retornar `null`, e o resultado é usado como `fail() ?? Failures::Key`, então `null` degrada para a mensagem genérica "JWT key could not be resolved.". Qualquer caso de `Failures` é aceito — `Network`, `Status` e `JWKS` são os que o `Remote` reporta para um fetch de JWKS que falhou — e o caso escolhido chega a quem chamou como `Verification->failure`, com `Verification->message` preenchido a partir da descrição que o framework dá a ele. Zere a falha guardada no início de `resolve()` para que uma verificação nunca leia o motivo da anterior. Failures são diagnósticos internos: os guards HTTP continuam respondendo ao cliente com um erro Bearer genérico.

### Bootgly\API\Security\JWT\Remote

```php
public function __construct (string $URI, null|callable $Fetcher = null, null|string $algorithm = 'RS256', int $ttl = 3600, int $cooldown = 60, int $size = 1048576, bool $insecure = false)
```

Cria um resolvedor para o JWKS em `$URI` (HTTPS, ou HTTP apenas com `insecure: true`). `$Fetcher` substitui o GET HTTPS nativo e devolve a string do corpo ou um `Remote\Response`. `$algorithm` fixa o resolvedor em `RS256` (`null` aceita qualquer chave suportada). `$ttl` limita a validade de um conjunto buscado; `$cooldown` define o piso de origem; `$size` limita o corpo da resposta em bytes. Com a busca nativa, cada hop é conectado pelos endereços resolvidos e um hop para um endereço não público depois de um público falha com `Network` (veja *Destinos de redirect*). Lança `InvalidArgumentException` para uma `$URI` vazia ou não-HTTPS, um algoritmo não suportado, um `$ttl` ou `$cooldown` fora de `0`–`31.536.000`, ou um `$size` menor que `1`.

```php
public int $TTL
```

O teto definido pelo operador para a validade de um conjunto buscado e para sua vida no cache compartilhado, em segundos (`0`–`31.536.000`). Headers de cache só podem encurtá-lo; um valor positivo menor que o `cooldown` também encurta por quanto tempo um conjunto confirmado pela origem fica retido (`0` ainda retém por um `cooldown`). Uma atribuição inválida lança exceção e mantém o último valor válido.

```php
public int $cooldown
```

O piso de origem, em segundos (`0`–`31.536.000`, padrão `60`): uma busca que falhou é repetida por um `cooldown`, e um conjunto confirmado pela origem é retido por um — ou pelo `$TTL`, quando ele é positivo e menor. Ele também espaça a atualização diante de um `kid` desconhecido. `0` desliga as duas coisas. Um novo valor vale a partir da próxima busca na origem; uma atribuição inválida lança exceção e mantém o último valor válido.

```php
public function fetch (): KeySet|Failures
```

Devolve o conjunto de chaves enquanto ele está fresco ou retido, lê um registro vivo do `Vault` compartilhado, ou consulta a origem — a menos que a origem ainda esteja pausada depois de uma busca que falhou (um `cooldown`) ou de uma tentativa em andamento, caso em que a última falha (ou `Network`) é devolvida de novo.

```php
public function refresh (): KeySet|Failures
```

Consulta a origem agora, ignorando a validade e o piso de origem.

### Bootgly\API\Security\JWT\Tokens

```php
public function rotate (string $refresh, int $ttl): null|Replay|Token
```

Consome `$refresh` e retorna o sucessor, válido por `$ttl` segundos. Retorna um `Replay` quando o token já foi consumido — a família é então revogada até o token mais novo dela expirar — e `null` quando o token é desconhecido, expirou (também quando expira durante esta rotação, dentro da diferença de relógio tolerada entre hosts) ou é de uma família revogada — nesse caso ele não é consumido, a menos que uma revogação chegue durante a rotação; então um retry é um `Replay`. De rotações concorrentes de um mesmo token, em um host ou numa frota que compartilha o store, no máximo uma recebe um `Token`; as outras recebem um `Replay` ou `null`, com a família revogada. Lança `InvalidArgumentException` para um `$ttl` abaixo de `1`, e `RuntimeException` quando o store recusa uma gravação ou o evict (`'JWT refresh token could not be consumed.'`): o token apresentado continua válido para um retry, a menos que o store já o tenha consumido.

```php
public function revoke (string $refresh): bool
```

Revoga a família de `$refresh` — um token ativo ou já consumido — até o token mais novo dela expirar. Retorna `false` só para um token desconhecido ou expirado; um logout que disputa com uma rotação do mesmo token retorna `true` e não deixa sucessor vivo. Lança `RuntimeException` quando o store recusa uma gravação: um retry com o mesmo token completa a revogação.

### Bootgly\API\Security\JWT\Vault

```php
public function __construct (null|string|\Bootgly\ABI\Resources\Cache $storage = null, string $prefix = 'jwt_', null|string $secret = null)
```

Cria o store de JWT num diretório (o driver `file`) ou num `Cache` pronto cujo driver é atômico. Quando `$storage` é `null`, o diretório usa `Context::locate('security/jwt')` por padrão (`projects/<Name>/storage/security/jwt/` quando um projeto está montado — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente — ou `storage/security/jwt/` fora de projeto); quando `$prefix` fica no padrão `'jwt_'`, ele é qualificado via `Context::qualify('jwt_')` (`<scope>:jwt_` quando montado) para que projetos compartilhando um backend Redis nunca colidam. `$secret` (≥ 32 bytes) assina cada registro; sem ele, cada host deriva o seu em `{path}{prefix}.secret` — permitido só para os drivers locais ao host `file`, `memory` e `shared`. Lança `InvalidArgumentException` para um prefixo vazio ou com separador de diretório, um segredo curto, um driver não atômico (APCu), ou um backend injetado que outros hosts alcançam (`redis`, um driver customizado) sem segredo.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication

```php
public function __construct (Authenticating $Authenticating, null|Closure $Fallback = null, bool $deferred = false, int|float $timeout = 5)
```

Cria o middleware sobre uma estratégia ordenada de guards. `$Fallback` recebe `(Request $Request, Response $Response)` e renderiza um request negado; o seu resultado é normalizado para `401`, a menos que seja um redirect (3xx + `Location`). `$deferred` liga o modo deferred; `$timeout` limita a sua cadeia de guards, em segundos (`0` desliga o limite). Lança `InvalidArgumentException` para um `Authenticating` sem guards, e para um `$timeout` negativo, `NAN` ou infinito.

```php
public private(set) bool $deferred
```

Se os guards rodam dentro de um deferral do request (o modo deferred) em vez de rodar de forma síncrona.

```php
public private(set) int|float $timeout
```

O limite do modo deferred sobre a sua cadeia de guards, em segundos: passado esse tempo, o request é respondido com `503`. `0` o desliga. O handler nunca é limitado por ele.

```php
public function process (object $Request, object $Response, Closure $next): object
```

Roda os guards em ordem e `$next` quando um autentica, ou a negação (o `Fallback`, senão o challenge do primeiro guard). No modo deferred, um request que nenhum guard reconhece em `detect()` é negado na hora; qualquer outro sofre defer uma vez, com os guards e `$next` rodando sobre o snapshot do deferral, e a Response deferred é devolvida.

```php
public function seal (Request $Request, Response $Response): void
```

Chamado pelo servidor na resposta que um deferral produz: enfileira em `$Response` os valores de `Set-Cookie` que a cadeia de guards do modo deferred emitiu para este request e que ela ainda não carrega — uma resposta de erro é uma Response nova. Idempotente; não faz nada para um request que o modo não autenticou. Uma subclasse que o sobrescreve chama `parent::seal()`.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating\Guard

```php
public function detect (object $Request): bool
```

Diz, só a partir do head do request — sem I/O, sem chamar o resolver —, se o request pode trazer credenciais para este guard. O modo deferred do `Authentication` responde a um request que nenhum guard reconhece com o challenge na hora. O padrão devolve `true`; `Bearer` e `JWT` checam um token Bearer, `Basic` credenciais Basic bem-formadas, `Session` uma identity em uma sessão carregada (ou um cookie de sessão não vazio resolvido por `Request\Session::resolve()` — `PHPSID_<hash8>` por padrão quando um projeto está montado, preservando sobrescritas explícitas de `Session::$name` e `'PHPSID'` fora de projeto — quando a sessão ainda não foi carregada) e `Remember` um cookie de remember. Um guard customizado que já declara um método chamado `detect` precisa dar a ele esta assinatura e este significado.

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer

```php
public function __construct (Closure $Resolver, string $realm = 'Protected area', string $error = 'invalid_token', string $description = '', string $URI = '', string $scope = '', string $metadata = '')
```

Cria um guard Bearer opaco. `$Resolver` recebe `(string $token, Request $Request)` e retorna `false`/`null` para negar, `true` para expor o token como `$Request->identity`, ou qualquer outro valor para expor esse valor. Os demais argumentos preenchem o challenge `401`: `realm`, `error`, `error_description`, `error_uri`, `scope` e, por último, `resource_metadata`; valores vazios são omitidos. No servidor HTTP, uma requisição sem token Bearer recebe o mesmo challenge sem `error`, `error_description` e `error_uri` (RFC 6750 §3.1); um guard de handshake do [servidor WebSocket](/manual/WPI/WS/WS_Server_CLI/overview/) dedicado (`WS_Server_CLI`) ainda envia o challenge com erro. Uma rota que [faz o upgrade da sua conexão para WebSocket](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) é autenticada pelos seus próprios middlewares, como qualquer rota, e por isso recebe o challenge do servidor HTTP. Todo valor é escrito como quoted-string da RFC 9110; um valor com caractere de controle lança `InvalidArgumentException`, assim como um `error`, `description`, `URI` ou `scope` fora do seu conjunto de caracteres da RFC 6750 §3 (veja a tabela acima). O guard `JWT` recebe os mesmos argumentos de challenge depois de `$Token` e `$Policies`.

```php
public private(set) string $metadata
```

A URL de metadados do recurso protegido (RFC 9728) enviada como `resource_metadata="…"` tanto no challenge `401` quanto no challenge `403` escrito por `forbid()`. Vazia (o padrão) a omite. O documento que a aplicação serve nessa URL DEVE trazer `resource` — o identificador do recurso — ou os clientes o recusam.

```php
public function forbid (object $Response, array $scopes): object
```

Escreve `403 Forbidden` e `WWW-Authenticate: Bearer realm="…", error="insufficient_scope", scope="…"` (RFC 6750 §3.1) em `$Response`, seguido de `resource_metadata="…"` quando `metadata` está definido. `$scopes` são os scopes que o recurso exige, enviados separados por espaço; os próprios `error`, `description`, `URI` e `scope` do guard não são usados aqui. Uma lista vazia omite o atributo `scope`. O gate `Scope` o chama quando recebe um `Bearer:`. Lança `InvalidArgumentException` quando um scope não é um scope-token da RFC 6750 (ASCII imprimível sem espaço, `"` e `\`; vazio também é recusado).

### Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating\Challenge

```php
public static function quote (string $value): string
```

Retorna `$value` como quoted-string da RFC 9110: entre aspas duplas, com `\` e `"` escapados por uma barra invertida; bytes `0x80`–`0xFF` passam inalterados. Lança `InvalidArgumentException` quando o valor contém caractere de controle (qualquer byte `0x00`–`0x1F`, HTAB incluído, ou `0x7F`). Os guards o usam em todo atributo de challenge.

```php
public static function announce (object $Response, string $challenge, int $code = 401): object
```

Escreve `$challenge` como header `WWW-Authenticate` e marca a resposta com `$code`: `401` (o padrão) para credencial ausente ou inválida, `403` para uma válida sem scope. Uma resposta sem objeto `Header`, mas invocável, é chamada como `$Response($code, ['WWW-Authenticate' => $challenge], 'Unauthorized'|'Forbidden')`. Lança `InvalidArgumentException` quando `$code` não é `401` nem `403`, antes de escrever qualquer coisa.

```php
public static function mark (object $Response, int $code = 401): object
```

Marca `$Response` com o status `$code` — pelo método `code()` ou pela propriedade `code` — e a retorna. `$code` é `401` (o padrão) para credencial ausente ou inválida, ou `403` para um challenge `insufficient_scope` (RFC 6750 §3.1). Lança `InvalidArgumentException` para qualquer outro status.

```php
public static function reject (object $Response, int $code = 401): object
```

Produz a resposta de falha simples, sem challenge: uma `$Response` invocável é chamada como `$Response($code, [], 'Unauthorized'|'Forbidden')`, qualquer outra é marcada como em `mark()`. `$code` é `401` (o padrão) ou `403`; qualquer outro status lança `InvalidArgumentException`.
