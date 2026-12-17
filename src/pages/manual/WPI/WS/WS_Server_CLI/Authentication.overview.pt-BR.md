# Authentication

O upgrade WebSocket é um `GET` HTTP comum, então os **guards** de autenticação do HTTP Server CLI
funcionam nele sem alteração. Passe os guards para `configure(new WS_Server_CLI\Configs(Guards: [...]))`;
o handshake os executa antes de enviar `101`, e se **todos** os guards negarem, a conexão é rejeitada
com `401` e nunca faz upgrade. O primeiro guard que passar vence.

> [!IMPORTANT]
> Os `Guards` e o `Events::HandshakeRequested` pertencem ao `WS_Server_CLI` dedicado. Um WebSocket que
> uma rota do `HTTP_Server_CLI` abre com `$Response->upgrade()` é autenticado pelos **middlewares da
> rota**, como qualquer outra rota — veja [Em uma rota HTTP](#em-uma-rota-http) abaixo e a página
> [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/).

## Proteger um handshake com token Bearer

Um guard lê a requisição de upgrade (o header `Authorization`, cookies, …) e retorna `true` para
admitir a conexão. O `Guard::extract()` extrai um token `Bearer` da requisição para você:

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
> `configure()` recebe value objects **Configs**, **apenas named arguments** — um
> `new WS_Server_CLI\Configs('0.0.0.0', 8083, 1)` posicional levanta um `TypeError`. Veja a página
> **WS Server CLI** para o contrato completo.

Um cliente sem token válido recebe `HTTP/1.1 401 Unauthorized` no handshake; um válido recebe
`HTTP/1.1 101 Switching Protocols` e o socket faz upgrade.

## Proteger um handshake com credenciais Basic

O mesmo adaptador de handshake faz o parse de `Authorization: Basic …`, então o guard `Basic`
embutido funciona sem alteração — resolva o usuário/senha para uma identidade (ou `false` para
negar):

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

## Ler a identidade e as claims

Tudo o que um guard expõe com `Guard::expose()` é copiado para a `Session` após um handshake bem-
sucedido — `identity`, `claims` e `tokenHeaders` — então seus handlers sabem quem está conectado:

```php
->on(Events::Connected, function ($Session) {
   $Session->identity;   // ex.: 'user-42' (ou null)
   $Session->claims;     // ex.: ['role' => 'admin'] (ou null)
})
```

## Desafio na negação

Quando todos os guards negam, o `401` carrega um header `WWW-Authenticate` construído a partir do
primeiro guard cujo `challenge()` anuncia um (esquemas Bearer/JWT/customizado via `announce()` +
`format()`). Isso permite ao cliente descobrir o esquema/realm esperado. O `Basic` não tem um
caminho de retry legível pela aplicação no WebSocket, então recai para um `401` simples.

## Origens permitidas (allowlist de Origin)

Desde a v1.5.0, passe `origins:` para `WS_Server_CLI\Configs` para impor uma allowlist de `Origin` diretamente no servidor dedicado — a defesa embutida contra Cross-Site WebSocket Hijacking (CSWSH):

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

As verificações do handshake rodam em ordem estrita: **validação do protocolo (`400`/`426`) → allowlist `origins` (`403`) → `Guards` (`401`) → `Events::HandshakeRequested` (`403`)**:

- Quando `origins` não está vazia, um upgrade de navegador cujo `Origin` não esteja listado (ou esteja vazio, seja `null`, malformado ou repetido em múltiplos headers `Origin`) é recusado de imediato com `HTTP/1.1 403 Forbidden` (`Connection: close`) **antes de qualquer guard rodar**.
- Um cliente que **não** envia header `Origin` (cliente CLI ou serviço que não é navegador) é admitido pela allowlist e segue para os seus guards.
- Cada entrada deve ser uma origem serializada exata (`scheme://host[:port]`, host em ASCII, sem curingas `*`, sem `null`, sem path/query/fragment/barra final/userinfo); as entradas são convertidas para minúsculas e as portas padrão de `http`/`https` ficam explícitas (`:80`, `:443`). Entradas inválidas lançam `InvalidArgumentException` na construção.
- Quando `Guards` não está vazia e `origins` está vazia (`[]`), o servidor registra um aviso uma vez na inicialização.

> [!IMPORTANT]
> **Atualizando para a v1.5.0:** `origins` tem padrão `[]` porque um `WS_Server_CLI` dedicado escuta em porta própria e é cross-origin por construção. Todo endpoint **autenticado por cookie** ou **confiado por posição de rede** deve listar as origens das suas páginas em `origins:`.

## Portão de upgrade customizado (`HandshakeRequested`)

Além de `origins` e dos guards, `Events::HandshakeRequested` roda um predicado arbitrário sobre a requisição de upgrade e **rejeita com `403` quando retorna false**:

```php
$WS->on(Events::HandshakeRequested, function ($Request) {
   // Exige que clientes de navegador enviem Origin (a allowlist já rodou antes dos guards)
   return $Request->Header->get('Origin') !== null;
});
```

O predicado recebe o mesmo adaptador `Handshake\Request` dos guards (headers, token, parser Basic),
roda após `origins` e os guards, e um retorno `false` encerra o upgrade com `HTTP/1.1 403 Forbidden`.
Prefira `WS_Server_CLI\Configs(origins: [...])` para allowlists padrão de `Origin` de navegador (roda
antes dos guards e normaliza portas padrão e caixa); use `HandshakeRequested` para regras customizadas
pós-autenticação, rate limit por IP ou para recusar clientes sem header `Origin`.

## Em uma rota HTTP

Desde a v1.4.9, uma rota do `HTTP_Server_CLI` pode passar a sua conexão para WebSocket com
`$Response->upgrade()` (veja [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)). Esse
handshake é uma requisição da rota, então os middlewares da rota o autenticam — o mesmo middleware
`Authentication` e os mesmos guards de qualquer rota (Session, Bearer, JWT, Basic…; veja a página
[Authentication](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/) do HTTP Server CLI). O
navegador envia os seus cookies junto com o handshake, então um guard de sessão o autentica sem nenhum
passo extra:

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

// ! Criado uma vez, no nível superior do arquivo de rotas
$Chat = new Upgrade();   // não anônimo: a rota precisa autenticar o handshake
$Chat->on(Events::MessageReceived, fn (Session $Session, Message $Message): string => "{$Session->identity}: {$Message->payload}");

$Signed = new Authentication(new Authenticating(new SessionGuard(key: 'identity')));

return static function (Request $Request, Response $Response, Router $Router) use ($Chat, $Signed): Generator
{
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Chat), GET, middlewares: [$Signed]);
};
```

Um handshake negado recebe a resposta do middleware (aqui, `401`) e nunca faz upgrade. Um autenticado
faz upgrade, e a identidade que o middleware definiu — `$Request->identity`, com as suas `claims` e
`tokenHeaders` — é copiada para a `Session`, como a de um guard no servidor dedicado. O closure da rota
também pode definir `$Request->identity` ele mesmo antes de chamar `upgrade()`.

O que muda em relação ao servidor dedicado:

- Um endpoint criado sem `anonymous: true` recusa com `403` um handshake que chega até ele com
  `$Request->identity` ainda `null` — uma rota deixada sem middlewares falha fechada.
- O endpoint checa o `Origin` sozinho: same-origin por padrão, mais as páginas listadas em `origins:` (o servidor dedicado mantém `origins:` vazia por padrão por escutar em porta própria).
  Não há `HandshakeRequested` para escrever.
- O `Upgrade::on()` aceita apenas `Connected`, `MessageReceived` e `Disconnected`: registrar
  `Events::HandshakeRequested` em um endpoint lança `InvalidArgumentException`.

## Referência

### O adaptador de requisição do handshake

Cada guard recebe um adaptador `Handshake\Request` que expõe a requisição de upgrade de três formas,
para que o contrato de guard do HTTP funcione sem alteração:

```php
$Request->Header->get('Authorization');   // bag de headers case-insensitive
$Request->headers['authorization'];         // mapa de headers em minúsculas
$Request->token;                            // slot pré-resolvido do token Bearer ('' por padrão)
$Request->authenticate();                   // faz parse de `Authorization: Basic …` -> credenciais Basic
```

Para esquemas de cookie ou header customizado, leia `$Request->Header->get('<nome>')` dentro de
`authenticate()`.

> Os guards rodam no handshake, antes de qualquer `Session` existir — guards baseados em sessão não
> são suportados (tal guard simplesmente nega). Veja a página **Authentication** do HTTP Server CLI
> para o contrato completo dos guards.
