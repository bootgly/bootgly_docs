# MCP via HTTP

`Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\MCP` coloca um **[servidor MCP](/manual/API/RPC/MCP/overview/)**
em uma rota do servidor HTTP, falando o transporte **Streamable HTTP** do Model Context Protocol:
o cliente faz `POST` de mensagens JSON-RPC, recebe JSON (ou um event stream) de volta, mantém uma
sessão pelo header `Mcp-Session-Id`, pode ficar escutando um stream via `GET` e encerra a sessão
com `DELETE` — ou, com a revisão stateless `2026-07-28` ligada, envia cada request sem sessão. Sessões, regras de headers, negociação do `Accept` e a verificação do `Origin` ficam
por conta do transporte; o seu código só escreve as tools.

## Servir MCP numa rota

Monte o núcleo do servidor com as suas tools, envolva-o no transporte e roteie `GET`, `POST` e
`DELETE` de um path para ele:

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

O núcleo e o transporte são criados uma vez por worker e atendem todos os clientes dele. Aponte um
cliente MCP para `http://localhost:8080/mcp` (Streamable HTTP) e ele já consegue listar e chamar
`forecast`.

A classe se chama `MCP`, assim como o núcleo do servidor. Importe o namespace do núcleo em vez da
classe — `use Bootgly\API\RPC;` e `new RPC\MCP(…)` — e os dois nomes ficam livres de aliases.

## Uma sessão, passo a passo

`initialize` abre a sessão: a resposta traz um `Mcp-Session-Id` novo, que o cliente envia em
todos os requests seguintes.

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

Em seguida o cliente confirma que está pronto — uma notificação, então a resposta é
`202 Accepted` sem corpo — e passa a trabalhar com as tools:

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

Por fim, ele encerra a sessão:

```bash
curl -i -X DELETE http://localhost:8080/mcp -H 'Mcp-Session-Id: 4f0c5b8e2d7a91c3e6b0a4d2f8c1e937'
# HTTP/1.1 204 No Content
```

## Sessões

- O id tem 128 bits aleatórios (32 caracteres hexadecimais minúsculos) e só é emitido por um
  `initialize` bem-sucedido. Um id que o cliente envie no `initialize` é ignorado — nunca adotado.
- Todo outro request precisa carregá-lo: sem ele, a resposta é `400`; com um id malformado,
  desconhecido, encerrado, expirado ou aberto por outro principal (veja abaixo), `404`. Um
  cliente que recebe `404` recomeça com `initialize`.
- `MCP-Protocol-Version`, quando o cliente o envia, precisa ser igual à revisão acordada no
  `initialize`; qualquer outro valor é `400`. Um cliente que não o envia (revisão `2025-03-26`)
  é atendido.
- Uma sessão expira depois de `TTL` segundos sem request (`3600` por padrão); cada request a
  renova, e um stream de escuta aberto conta como um: enquanto ele está aberto a sessão não
  expira. Com os streams `GET` habilitados (`streams` acima de `0`), cada renovação concede pelo
  menos 15 segundos — o lease de um stream —, por menor que seja o `TTL`. Até o primeiro request
  depois do `initialize` a sessão é provisória e dura `TTL` segundos, no máximo 60, então sessões
  que um cliente abre e nunca usa saem do armazenamento em um minuto.

As sessões ficam num **[Cache](/guide/cache/overview/)** da ABI. Por padrão é um segmento de
memória compartilhada de 1 MiB só delas no host (o driver `shared`, segmento derivado de
`Bootgly\ABI\Context::identify()` — com fallback para `BOOTGLY_WORKING_DIR` / `__DIR__` — e do
UID efetivo, com chaves prefixadas via `Context::qualify('mcp:')` para que projetos montados usem
`<scope>:mcp:`) — nunca o segmento que outros caches, como o RateLimit, compartilham, e nunca
compartilhado entre projetos irmãos ou usuários de runtime distintos —, então uma sessão aberta
num worker é retomada em qualquer outro worker do mesmo host e projeto. O segmento interno de
controle de varredura (`Stamps`) também é isolado pelo contexto do projeto e pelo UID efetivo
(além do driver, segmento e prefixo do store de sessões). Quando os workers estão espalhados por
vários hosts, dê ao transporte um Cache que todos eles alcancem:

```php
use Bootgly\ABI\Resources\Cache;

$MCP = new MCP(
   $Server,
   Cache: new Cache(['driver' => 'redis', 'host' => '10.0.0.5', 'prefix' => 'mcp:']),
   TTL: 900
);
```

O segmento de memória compartilhada tem tamanho fixo (1 MiB, cerca de 5.000 sessões), e
`initialize` é o único request que dispensa sessão. Quando o armazenamento não comporta mais
uma sessão, o `initialize` é respondido com `503`. Varrer as sessões expiradas de um
armazenamento cheio visita todas as sessões, então um armazenamento é varrido por um worker de cada vez, no máximo uma vez a cada 4 a 5 segundos, e
o `initialize` volta a ser atendido assim que uma varredura libera espaço. Os streams abertos
ficam dentro dos registros de sessão e nunca acrescentam uma entrada ao armazenamento. Um cliente que continua enviando `initialize`
sem usá-los consegue manter o armazenamento cheio, e as sessões novas recusadas, enquanto
continuar: num endpoint aberto a clientes não confiáveis, coloque um guard de autenticação e um
**[RateLimit](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)** na frente da rota. Um
cliente com direito a 60 requests por minuto mantém no máximo cerca de 60 sessões que nunca usa,
então cerca de 60 clientes assim lotam o armazenamento. Uma sessão usada vive o `TTL` inteiro,
então dimensione o `TTL` pelo tempo que seus clientes realmente ficam ociosos. Para mais
sessões, dê ao transporte um Cache Redis, ou um `shared` injetado com um `size` maior. Um segmento mantém o tamanho com que foi
criado até ser removido (`ipcrm`) ou o host reiniciar.

## Sem sessão: a revisão stateless

A revisão `2026-07-28` do MCP não tem `initialize` nem sessão: todo request informa a sua revisão
e as capacidades do cliente em `params._meta`, e espelha alguns campos do corpo em headers. Ligue-a
no núcleo do servidor — `stateless: true`, veja
**[A revisão stateless](/manual/API/RPC/MCP/overview/)** — e a mesma rota atende os dois tipos de
cliente:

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

Um cliente stateless descobre o servidor e chama tools com `POST`s simples — sem session id para
guardar:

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

**Qual cliente é qual.** Um `POST` segue o caminho sem sessão quando o corpo informa a revisão
(`params._meta` contém `io.modelcontextprotocol/protocolVersion`), ou quando não traz
`Mcp-Session-Id` e o seu `MCP-Protocol-Version` não é uma revisão com sessão (`RPC\MCP::VERSIONS`).
Todo o resto — `initialize`, um request com sessão — é um request com sessão, respondido
exatamente como antes. Com `stateless` desligado (o padrão), a rota responde como sempre
respondeu: um request stateless sem sessão é recusado com `400` pela falta do `Mcp-Session-Id`,
e um cliente que fala as duas revisões volta para o `initialize`.

**Os headers precisam bater com o corpo.** Antes de a chamada chegar às suas closures:

- `MCP-Protocol-Version` é obrigatório, igual à revisão do corpo e uma das de
  `RPC\MCP::STATELESS`;
- `Mcp-Method` é obrigatório e igual a `method`;
- `Mcp-Name` é obrigatório em `tools/call` e `prompts/get` (igual a `params.name`) e em
  `resources/read` (igual a `params.uri`). Um valor que não é ASCII simples vem como
  `=?base64?…?=` (exatamente nessa caixa) e é decodificado antes. Nos outros métodos ele não é
  comparado;
- cada um dos três vem uma vez só, os valores são comparados diferenciando maiúsculas de
  minúsculas, e um valor com caracteres que um header não pode carregar é recusado.

Uma notificação (uma mensagem `notifications/*` sem `id`) não precisa de nenhum desses headers,
mas um que ela envie precisa bater com o corpo do mesmo jeito, e o `_meta` dela ainda precisa
nomear uma revisão stateless. Ela é respondida com `202`. Qualquer outra mensagem sem `id` é
recusada (`400`, `-32600`) e nunca chega às suas closures.

**Sem sessão.** No caminho sem sessão nenhuma sessão é aberta, retomada ou renovada, e nenhum
`Mcp-Session-Id` é devolvido. Um que o cliente envie mesmo assim — inclusive uma sessão viva dele
— é ignorado e removido do request que as suas closures recebem: um cliente com sessão que envia
um header stateless com um corpo moderno é atendido sem sessão, e a sessão dele fica como estava. Origin, `Accept`, o limite do corpo, a identidade de
quem chama (cada request é autenticado por si) e a chamada deferred são os mesmos dos clientes com
sessão. `GET` e `DELETE` atendem só clientes com sessão.

**Códigos de status.** As recusas carregam o `id` do request e um código de erro do MCP; o status
da resposta segue o erro dela:

| Status | Quando |
|---|---|
| `200` | Um resultado, ou qualquer outro erro — `-32602` para um resource desconhecido, um argumento de tool inválido |
| `202` | Uma notificação |
| `400` | `-32020` um header ausente, repetido, malformado ou diferente do corpo · `-32022` uma revisão que o servidor não fala (`data.supported`, `data.requested`) · `-32021` levantado pela sua closure (`MCP::MISSING_CAPABILITY`) · `-32602` sem revisão ou sem capacidades no `_meta` · `-32600` um corpo que não é um request só (um batch), ou um request sem `id` que não é uma notificação · `-32700` um corpo que não é JSON |
| `404` | `-32601` um método desconhecido, ou um que a revisão removeu (`ping`, `resources/subscribe`…) |

```bash
curl -i http://localhost:8080/mcp \
   -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
   -H 'MCP-Protocol-Version: 2099-01-01' -H 'Mcp-Method: tools/list' \
   -d '{"jsonrpc":"2.0","id":3,"method":"tools/list"}'
# HTTP/1.1 400 Bad Request
# …
# {"jsonrpc":"2.0","id":3,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"supported":["2026-07-28"],"requested":"2099-01-01"}}}
```

Uma resposta que não é `200` é sempre `application/json`; um `200` — um resultado, ou um erro
como um resource desconhecido — segue o `Accept` do cliente.

**Tools com `x-mcp-header`.** Uma tool cujo `inputSchema` pede aos clientes que espelhem um
argumento num header `Mcp-Param-{Name}` não é suportada nesta versão: o núcleo a deixa de fora de
um `tools/list` stateless e responde a uma chamada stateless dela como a uma tool desconhecida, e
o transporte nunca lê headers `Mcp-Param-*`. Clientes com sessão continuam vendo e chamando a tool.

**Cancelamento.** Um cliente que fecha a conexão antes de a chamada começar — enquanto um
middleware na frente da rota ainda espera, por exemplo — nunca tem a chamada executada. Uma
chamada em execução que aguarda I/O (uma consulta ao banco, uma requisição HTTP) é abandonada nesse
ponto de espera: por padrão na 1.x (`deferredEviction: false`), a Fiber nunca é retomada e só os
blocos `finally` dela rodam; com `Response\Configs(deferredEviction: true)`, a espera lança
`Response\Eviction` para que limpezas em `finally` aguardem de forma assíncrona sem prender o
worker (qualquer `catch (Throwable)` numa tool precisa relançar `Eviction`). Como `Eviction`
implementa `Bootgly\ACI\Events\Abandonment`, o despachante JSON-RPC a deixa passar direto sem
capturá-la como `-32603` nem chamar o `Reporter` — assim, num batch (`2025-03-26` ou `2024-11-05`),
as chamadas restantes que ainda não começaram nunca rodam. Uma chamada que nunca aguarda não pode
ser parada (o PHP não consegue interromper uma closure em execução) e termina o trabalho dela. Nos
dois casos, nada é escrito depois que o cliente saiu.

**Extensões e Agent Skills.** Os métodos das
**[extensões do protocolo](/manual/API/RPC/MCP/overview/#extensões-do-protocolo)** do servidor — a
**[Agent Skills](/manual/API/RPC/MCP/overview/#servir-agent-skills)** pronta incluída — seguem o
mesmo caminho sem sessão, com as mesmas regras de headers: o `Mcp-Name` só é comparado em
`tools/call`, `prompts/get` e `resources/read` (então ler `skill://…` envia a URI nele), e não é
comparado no método próprio de uma extensão — o `taskId` de um cliente Tasks passa como está. Um
`-32021` lançado por uma extensão é um `400`, um método de extensão desconhecido um `404`, e uma
skill que o `Authorizer` nega é um `200` com o erro de skill desconhecida, como uma ausente. O
contexto que o `Authorizer` recebe é o `Request`.

## Quem está chamando

Coloque um guard de autenticação na frente da rota. O transporte vincula cada sessão ao
principal que a abriu — `$Request->identity`, do jeito que o guard o expôs —, então um session id
sozinho não pode ser reaproveitado por outro usuário: um request para essa sessão vindo de
qualquer outra pessoa é `404`.

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Guard = new Authentication(new Authenticating(
   new Bearer(Resolver: fn (string $token): null|string => Tokens::find($token)?->user)
));

yield $Router->route('/mcp', new MCP($Server), [GET, POST, DELETE], middlewares: [$Guard]);
```

O principal é comparado por fingerprint (SHA-256): uma `API\Security\Identity` pelo seu `id`, uma
identity string ou inteira pelo seu valor — um inteiro e a string dos seus dígitos são dois
principais: o usuário `7` não retoma a sessão do usuário `"7"` — e a ausência de identity (`null`)
como o principal anônimo. Uma linha de usuário também se vincula pelo seu `id` — um array com a
chave `id`, ou um objeto com uma propriedade pública `id`: um `id` string não vazio se vincula como
uma `Identity` com esse id se vincularia (a linha e a `Identity` retomam a sessão uma da outra; a
string pura não), e um `id` inteiro como esse inteiro, então `['id' => 7]` e `['id' => '7']`
continuam sendo dois principais. Qualquer outra identity — um array ou objeto sem um `id` assim
(ausente, vazio, um float, um bool, uma propriedade privada ou mágica), uma string vazia, uma
`Identity` com `id` vazio, um float ou um bool — é um erro de configuração: o request é respondido
com `500` antes de uma sessão abrir.

Cada chamada chega às suas closures com o **`Request`** como contexto — o último argumento do
`Lister`, do `Caller` e dos demais —, então uma tool consegue ler quem está chamando:

```php
use Bootgly\API\Security\Identity;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

$Server = new RPC\MCP(
   name: 'Orders',
   version: '1.0.0',
   Lister: fn (Request $Request): array => $Request->identity instanceof Identity
      && $Request->identity->check('orders:write') ? [/* … */] : [],
   Caller: function (string $name, array $arguments, Request $Request): array {
      // ? Verifique quem está chamando de novo a cada chamada
      // …
   }
);
```

A chamada roda como **[trabalho deferred](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)**:
uma tool pode aguardar I/O assíncrono — um pool de banco de dados, um cliente HTTP — sem bloquear
o worker. O `Request` que ela recebe é o snapshot desse trabalho. Alcançado dentro de um deferral
que já está rodando — atrás de um middleware que fez defer, ou a partir de trabalho deferred —, o
transporte roda o seu trabalho ali mesmo, sobre o snapshot desse deferral, em vez de fazer defer de
novo (a menos que tenha um `timeout` próprio — veja **[Limites](#limites)**).

Para que um cliente de navegador (ou o MCP Inspector) consiga ler os headers de sessão e de
challenge, adicione o middleware `CORS` expondo `Mcp-Session-Id`, como em
**[Protegendo um endpoint MCP](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)**.

### Autenticar com um token guardado no banco de dados

Um guard que precisa esperar por I/O — um token consultado no banco de dados — roda no **modo
deferred** do `Authentication` (`deferred: true`): o middleware faz defer do request uma vez e roda
os seus guards dentro desse deferral, sobre o **snapshot do `Request`**, então a query suspende o
deferral em vez de bloquear o worker.

```php
use const Bootgly\WPI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Bearer;

$Authentication = new Authentication(new Authenticating(
   new Bearer(
      Resolver: function (string $token, Request $Request): mixed {
         // ! Dentro do deferral, WPI->Response é a Response deferred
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

Um request sem token recebe o challenge `401` na hora, sem defer; um token desconhecido (`null`)
recebe o `401` com `error="invalid_token"` de dentro do deferral — ambos com `resource_metadata`
quando `metadata` está definido. A identity que o guard resolve é definida no snapshot, e o
transporte roda dentro do mesmo deferral sobre esse snapshot (com um `timeout` próprio, num
deferral aninhado sobre uma cópia dele — veja **[Limites](#limites)**), então a sessão se vincula a ela em
`POST`, `GET` e `DELETE` igualmente: o token de outro usuário nessa sessão é `404`. A consulta é
limitada pelo `timeout` do modo (5 segundos por padrão): passado esse tempo, o request é respondido
com `503`. Veja **[Guards que esperam por I/O](/manual/WPI/HTTP/HTTP_Server_CLI/Authentication/overview/)**
na página de Authentication.

O documento de metadados que você serve na URL de `metadata` DEVE trazer `resource` igual à URL do
MCP desta rota (`"resource": "https://mcp.example.com/mcp"`, ao lado de `authorization_servers`):
clientes MCP conferem esse valor e recusam um documento que nomeia outro recurso. Servido em
`https://mcp.example.com/.well-known/oauth-protected-resource`, ele fica assim:

```json
{
   "resource": "https://mcp.example.com/mcp",
   "authorization_servers": ["https://auth.example.com"]
}
```

Para chamar outro servidor MCP a partir da sua aplicação, veja o
**[Cliente MCP via HTTP](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)**.

#### Sem o middleware

O modo é o jeito de autenticar com um guard que espera. As variantes abaixo são de mais baixo
nível — para um handler que resolve a identity ele mesmo. Duas regras as mantêm corretas:

- **Defina a identity no snapshot, nunca no `$Request` vivo.** O `$Request` do middleware é o
  Request da conexão; o deferral já capturou o snapshot dele, então uma identity definida depois
  no vivo nunca chega ao transporte — a sessão se vincularia ao principal anônimo, e qualquer
  cliente poderia conduzi-la.
- **Responda na `$Response` que você recebe.** Dentro de um deferral, uma nova `Response` que o
  handler retorne não é adotada (o cliente recebe um `200` vazio). O `Router\MCP` responde na que
  recebe.

Para chamar um guard você mesmo, `authenticate()` define a identity no snapshot e `challenge()`
escreve o `401` na Response deferred:

```php
return $Response->defer(function (Response $Response, Request $Snapshot) use ($Bearer, $next): void {
   if ($Bearer->authenticate($Snapshot)) {
      $next($Snapshot, $Response);

      return;
   }

   $Bearer->challenge($Response);
});
```

O handler também pode fazer isso: ele faz defer, resolve a identity, define-a no snapshot e invoca
o transporte de dentro — o transporte roda nesse deferral (ou, com um `timeout` próprio, num
aninhado):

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

Dentro de uma tool, `WPI->Response` é a Response deferred em que a chamada roda — com seus
resources (`Database`, `KV`, …) — e `WPI->Response->Request` é o mesmo snapshot que a tool recebe
como contexto, então `WPI->Response->Request->identity` é quem está chamando.

## Limites

Dois limites vêm desligados por padrão: um orçamento para o trabalho de cada `POST` e um teto para
as sessões vivas de cada chamador.

```php
$MCP = new MCP($Server, timeout: 10, sessions: 5);
```

### Um orçamento para cada `POST`

`timeout` é quantos segundos o trabalho de um `POST` pode ficar estacionado — aguardando um pool de
banco de dados, um cliente HTTP, um `wait()` —, contados no relógio a partir da sua primeira
suspensão: o tempo gasto computando antes dela não conta, o tempo entre duas esperas conta, e um
trabalho que nunca suspende nunca é interrompido. Passado o
orçamento, a chamada é respondida `200` com o erro JSON-RPC `-32001`, o orçamento em `data.timeout`:

```json
{"jsonrpc":"2.0","id":7,"error":{"code":-32001,"message":"Request timed out","data":{"timeout":10}}}
```

A tool recebe um `Response\Timeout` no seu ponto de espera. Sem ser capturado, o núcleo do servidor
o responde como uma chamada que estourou o tempo — nunca como `-32603 Internal error`, que fica para
uma tool que quebra — e o entrega ao seu `Reporter`; o servidor registra um aviso em log (`MCP call
timed out after 10s.`, com o método e o caminho, nunca a query string). `0` (o padrão) mantém o orçamento do servidor inteiro,
`Response\Configs(deferredTimeout:)`, que por sua vez é `0` — sem teto — a menos que você o defina.

- O orçamento se rearma a cada estouro, contado a partir dele (o primeiro, a partir da primeira
  espera do trabalho), e as mensagens de um batch o compartilham até ele estourar: uma mensagem ainda
  estacionada nesse momento é respondida `-32001`, e um trabalho que captura o `Timeout` e estaciona
  de novo é interrompido de novo. Um batch de `n` chamadas estacionadas pode, portanto, levar até `n`
  orçamentos. Só uma sessão da revisão `2025-03-26` ou `2024-11-05`
  pode enviar um batch (a revisão `2025-06-18` os removeu: um batch numa sessão posterior é
  respondido `400` com `-32600`); dê ao núcleo do servidor `batch: 0` (`new RPC\MCP(..., batch: 0)`)
  para recusar batches nessas também.
- Ele não é o `timeout` do modo deferring do `Authentication`: aquele limita a consulta da cadeia de
  guards e responde `503`; este limita a chamada.

**Atrás de um middleware que fez defer.** Com `timeout` em `0`, um transporte alcançado dentro de um
deferral em andamento — atrás de `Authentication(deferred: true)`, ou a partir de um handler que fez
defer — roda o seu trabalho ali mesmo, sob o orçamento desse deferral. Com um `timeout` acima de `0`,
ele entrega o trabalho a um deferral aninhado, limitado pelo seu próprio orçamento:

- O trabalho roda sobre uma segunda cópia do request — incluindo a identity que o guard definiu —,
  contada na memória de corpos de request do worker como a primeira. Quando o worker não consegue
  comportá-la, a chamada é respondida `503` antes de começar.
- O deferral externo termina na entrega: código depois de `$next` num middleware que não implementa
  **[`Sealing`](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/)**, ou depois da chamada ao
  transporte num handler, não chega mais à resposta — os headers que ele define são descartados.
  Middlewares que implementam `Sealing` (como o `Authentication`, que reaplica os cookies que os
  seus guards definem) continuam valendo.
- Um handler retorna a `Response` que recebeu: o transporte responde nela.

### Um teto para as sessões de cada chamador

`sessions` limita as sessões vivas que um principal autenticado pode manter. Um `initialize` além do
teto encerra a sessão mais antiga desse principal — o próximo request dela recebe `404`, e o seu
stream de escuta aberto fecha no próximo tick — e a sessão nova é servida. Principais não
compartilham um teto; o principal anônimo (sem identity) nunca é limitado.

- Os ids das sessões vivas de cada principal limitado ficam, do mais antigo ao mais novo, numa
  entrada do armazenamento de sessões, escrita de forma atômica (compare-and-swap) para que
  `initialize`s concorrentes entre workers fiquem dentro do teto. A entrada vive tanto quanto as
  sessões que lista, custa cerca de 190 + 44 × (`sessions` − 1) bytes do armazenamento por
  principal limitado e é reescrita a cada renovação.
- Sessões que expiraram ou foram encerradas com `DELETE` saem da entrada e não contam.
- Um armazenamento que não consegue escrever a entrada responde o `initialize` com `503`, e a sessão
  nova não é mantida; um `initialize` recusado pode já ter encerrado a sessão mais antiga do
  principal.
- O teto conta as sessões abertas enquanto ele está ligado: sessões abertas antes dele vivem até o
  fim do seu `TTL`. Ele vale por armazenamento e por tempo de vida de sessão — o `TTL`, ou
  `max(TTL, 15)` com os streams `GET` habilitados: rotas que compartilham um Cache (e o seu prefixo)
  e esse tempo de vida compartilham o teto de cada principal (vale o `sessions` da rota que abre a
  sessão), enquanto uma rota com outro tempo de vida mantém um teto próprio — e responde `404` a uma
  sessão limitada aberta na outra, para que a sessão nunca sobreviva à entrada que a conta.

## Respostas: JSON ou stream

Um `POST` precisa ser `Content-Type: application/json` (senão, `415`) e caber em `body` bytes
(`1048576` por padrão; senão, `413`). O formato da resposta segue o `Accept` do cliente:

| `Accept` | Resposta |
|---|---|
| `application/json` (ou `*/*`, ou sem `Accept`) | `200`, `Content-Type: application/json` |
| `text/event-stream` | `200`, um evento `message` com a resposta, e então o stream termina |
| ambos | o que o cliente preferir (`q`); em caso de empate, o primeiro listado |
| nenhum dos dois | `406` |

Um corpo só com notificações é respondido com `202 Accepted`, sem corpo. Em HTTP/1.0 a resposta
não pode ser enviada como stream: ela é JSON quando o cliente aceita JSON, e `406` caso
contrário.

## O stream de escuta

Um `GET` com `Accept: text/event-stream` e o session id abre o stream de escuta da sessão: um
`text/event-stream` que fica aberto, mantido vivo por comentários de heartbeat. O núcleo do
servidor não envia mensagens iniciadas pelo servidor, então hoje o stream não carrega mais nada;
ele fecha quando o cliente sai ou em cerca de cinco segundos depois que a sessão termina.

Uma sessão pode manter até `streams` streams abertos ao mesmo tempo (`1` por padrão), contados
entre todos os workers; um a mais é `409 Conflict`. Cada vaga é mantida num lease de 15
segundos que o stream aberto renova, então um stream cortado sem fechar (um worker morto, o
servidor reiniciado, um cliente que sumiu) libera a vaga em até 15 segundos. As vagas ficam no registro da sessão, então um armazenamento
cheio demais para comportar mais uma vaga é varrido do mesmo jeito, e responde o `GET` com `503`
enquanto nenhuma varredura libera espaço. Com `streams: 0`, o
endpoint fica só JSON e responde `GET` com `405`; um `GET` em HTTP/1.0 é `505`, pois essa versão
não mantém um stream aberto.

## Navegadores e DNS rebinding

Uma página web maliciosa pode fazer o navegador de quem a visita enviar requests a um servidor na
máquina ou na rede dessa pessoa — por exemplo, fazendo o rebinding do próprio nome de domínio para
`127.0.0.1`. Navegadores sempre enviam um header `Origin` nesses requests `POST` e `DELETE`, então
o transporte o verifica em todo request:

- um `Origin` que está em `origins` é atendido;
- qualquer outro `Origin` — inclusive `null` e o próprio `Host` do servidor — é recusado com `403`;
- um request sem `Origin` é atendido: ele vem de um cliente que não é navegador (uma IDE, uma CLI,
  um SDK), e um `GET` ainda precisa de um session id.

`origins` é uma allowlist explícita de origins serializados, `scheme://host[:port]`; ela nunca é
derivada do request, porque o `Origin` de uma página de rebinding bate com o `Host` que ela mira.
Deixe-a vazia quando nenhum navegador deve chamar o endpoint:

```php
$MCP = new MCP($Server, origins: ['https://app.example.com', 'http://localhost:6274']);
```

Para um servidor usado só por clientes locais, faça também o bind em `127.0.0.1` em vez de
`0.0.0.0` e liste os nomes a que ele responde em
**[`Request::$allowedHosts`](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/)**.

## Recusas

Toda recusa de um request com sessão carrega um erro JSON-RPC sem `id`, com código `-32000` e uma
mensagem que diz o motivo (o caminho sem sessão responde com códigos de erro do MCP — veja
**[Sem sessão](#sem-sessão-a-revisão-stateless)**):

```json
{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Bad Request: Mcp-Session-Id header is required"}}
```

| Status | Quando |
|---|---|
| `400` | Sem `Mcp-Session-Id` depois do `initialize`; `MCP-Protocol-Version` diferente da revisão acordada; um batch numa sessão da revisão `2025-06-18` em diante (`-32600`) |
| `403` | Um `Origin` fora de `origins` |
| `404` | Uma sessão malformada, desconhecida, encerrada ou expirada — ou de outro principal, uma encerrada pelo teto `sessions`, ou uma sessão limitada aberta numa rota de outro tempo de vida de sessão |
| `405` | Um método que não seja `GET`, `POST`, `DELETE`; `GET` com `streams: 0` (o `Allow` lista os métodos) |
| `406` | Um `Accept` que exclui os dois formatos de resposta (`POST`) ou o event stream (`GET`); um `POST` em HTTP/1.0 que só aceita stream |
| `409` | Um stream de escuta a mais do que `streams` |
| `413` | Um corpo maior que `body` |
| `415` | Um corpo de `POST` que não é `application/json` |
| `503` | O armazenamento de sessões não comporta uma sessão nova ou a entrada `sessions` do seu principal (`initialize`), ou uma nova vaga de stream (`GET`); o worker não comporta a cópia do request de um deferral aninhado (`timeout` atrás de um middleware que fez defer) |

## Referência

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

Cria o transporte para um núcleo de servidor. `$origins` são os origins de navegador autorizados
a chamar (`scheme://host[:port]`, normalizados em minúsculas e sem barra final); `$Cache` é o
armazenamento de sessões (por padrão, um Cache `shared` num segmento de 1 MiB só dele derivado de
`Context::identify()` e do UID efetivo, com chaves prefixadas via `Context::qualify('mcp:')`; o
segmento interno de controle de varredura é isolado pelo mesmo contexto do projeto e UID efetivo); `$TTL`, os segundos que uma sessão sobrevive sem request (um stream de
escuta aberto conta como um; cada renovação concede pelo menos 15 com os streams `GET` habilitados;
uma sessão ainda não retomada dura no máximo 60); `$body`, o maior corpo de request em
bytes; `$streams`, quantos streams de escuta uma sessão pode manter abertos (`0` desabilita o
`GET`); `$timeout`, os segundos que o trabalho de um `POST` pode ficar estacionado antes de ser
respondido `-32001` (`0` mantém o orçamento do servidor inteiro; acima de `0`, dentro de um deferral
em andamento, o trabalho é entregue a um aninhado); `$sessions`, as sessões vivas que um principal
autenticado pode manter (`0`: sem teto). Lança `InvalidArgumentException` para um origin com path,
wildcard ou sem scheme, para `$TTL` ou `$body` abaixo de `1`, para `$TTL` acima de `Cache::HORIZON` menos 5 segundos (cerca de 68 anos: o índice de sessões sobrevive a uma sessão por esses 5 segundos), para `$streams` ou `$sessions`
negativos e para um `$timeout` negativo ou não finito.

```php
public function __invoke (Request $Request, Response $Response): Response
```

Responde a um request ao endpoint — o transporte é o próprio handler da rota. `POST` passa a
mensagem pelo núcleo do servidor como trabalho deferred — sem sessão quando o `stateless` do
núcleo está ligado e o request informa a revisão stateless; `GET` abre o stream de escuta;
`DELETE` encerra a sessão.

```php
public private(set) RPC\MCP $Server;
```

O núcleo de servidor que este endpoint aciona.

```php
public private(set) array $origins;
```

Os origins de navegador autorizados, normalizados.

```php
public private(set) int $TTL;
```

Segundos que uma sessão sobrevive sem request — um stream de escuta aberto conta como um; cada
renovação concede pelo menos 15 com os streams `GET` habilitados.

```php
public private(set) int $body;
```

O maior corpo de request aceito, em bytes.

```php
public private(set) int $streams;
```

Streams de escuta que uma sessão pode manter abertos ao mesmo tempo.

```php
public private(set) int|float $timeout;
```

Segundos que o trabalho de um `POST` pode ficar estacionado antes de ser respondido `-32001`; `0`
mantém o orçamento do servidor inteiro.

```php
public private(set) int $sessions;
```

Sessões vivas que um principal autenticado pode manter; `0` significa sem teto.

```php
public const int TRANSPORT_ERROR = -32000;
```

O código de erro JSON-RPC de toda recusa do transporte a um request com sessão.
