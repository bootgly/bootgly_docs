# Upgrade

`Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade` é um endpoint WebSocket para o qual uma **rota do HTTP
Server CLI** faz upgrade. Seu router, os middlewares dele e o WebSocket dividem **uma porta**: a rota
chama `$Response->upgrade($Endpoint)` e, a partir daí, a conexão fala WebSocket. Disponível desde a
v1.4.9.

As sessões que ele abre são os mesmos objetos `Session` do **WS Server CLI** dedicado — `send()`,
`close()`, salas com `join()` / `broadcast()`, ping/pong e compressão funcionam do mesmo jeito. Use o
servidor dedicado quando o WebSocket precisa de uma porta (ou de um processo) só dele; use um
`Upgrade` quando ele vive ao lado das suas rotas HTTP.

## Echo numa rota HTTP

Crie o endpoint **uma vez, no nível de topo do arquivo de rotas**, registre os handlers dele com
`on()` e capture-o na rota que faz o upgrade:

```php :filename="router/routes/Chat.routes.php";
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
use Bootgly\WPI\Nodes\WS_Server_CLI\Message;
use Bootgly\WPI\Nodes\WS_Server_CLI\Session;
use Bootgly\WPI\Nodes\WS_Server_CLI\Upgrade;

// ! Criado uma vez, quando o arquivo de rotas carrega — antes do fork dos workers
$Echo = new Upgrade(anonymous: true);
$Echo->on(Events::MessageReceived, function (Session $Session, Message $Message) {
   return "echo: {$Message->payload}";   // uma string retornada volta como uma mensagem, do tipo recebido
});

return static function (Request $Request, Response $Response, Router $Router) use ($Echo): Generator {
   yield $Router->route('/', fn (Request $Request, Response $Response) => $Response(body: 'Hello'), GET);
   yield $Router->route('/ws', fn (Request $Request, Response $Response) => $Response->upgrade($Echo), GET);
};
```

O arquivo de rotas é carregado pelo `Router::load()` (veja **HTTP Server CLI**), então o código de
topo roda uma vez, no master, antes do fork dos workers. Inicie o projeto como de costume e conecte a
partir de uma página servida pelo mesmo servidor:

```js
const ws = new WebSocket(`ws://${location.host}/ws`);
ws.onopen = () => ws.send('hello');
ws.onmessage = (e) => console.log(e.data);   // "echo: hello"
```

`anonymous: true` deixa qualquer um conectar — ok para um echo, não para dados reais: veja
[Segurança](#segurança) abaixo. Um `GET /ws` comum (sem handshake WebSocket) recebe `400`.

> [!IMPORTANT]
> Crie o endpoint no nível de topo do arquivo de rotas, nunca dentro da closure da rota. A closure
> roda em cada worker, a cada requisição: um endpoint criado ali é um novo por requisição. E quando
> nenhum endpoint é criado no nível de topo, o servidor não cria o barramento entre workers: com mais
> de um worker, os broadcasts nunca saem do worker (o log avisa uma vez por worker).

Como a resposta da rota vira o `101` — os middlewares que rodam antes, as linhas `Set-Cookie` que vão
junto, o que cancela a troca — está na página
[Response](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/).

## Handlers

`on()` registra um handler por evento e retorna o endpoint, então as chamadas encadeiam:

```php
$Chat = new Upgrade(anonymous: true);
$Chat
   ->on(Events::Connected, function (Session $Session) {
      // o handshake terminou — roda de forma síncrona, não pode suspender
   })
   ->on(Events::MessageReceived, function (Session $Session, Message $Message) {
      $Session->send($Message->payload, binary: true);   // responde em binário, não retorna nada
   })
   ->on(Events::Disconnected, function (Session $Session) {
      // o cliente (ou o servidor) fechou a sessão
   });
```

- `Connected` roda logo depois do `101`, e os frames da sessão só fluem depois que ele retorna: nunca
  espere I/O nele (uma chamada deferred ao banco ou HTTP). Um handler `Connected` que lança exceção é
  reportado, e a sessão dele é fechada com `1011`.
- `MessageReceived` recebe a `Message` remontada e descomprimida; uma `string` não vazia retornada é
  enviada de volta como uma mensagem do tipo recebido — texto para texto, binário para binário (uma
  vazia não envia nada). Para escolher o tipo, ou enviar uma mensagem vazia, chame `$Session->send()`
  e não retorne nada. Um handler que lança exceção é reportado e a
  sessão segue.
- Só esses três eventos existem num endpoint. `HandshakeRequested` (ou um segundo handler para o
  mesmo evento) lança `InvalidArgumentException`: o handshake pertence à rota, e os middlewares dela o
  autenticam.
- Um endpoint sem handler `MessageReceived` descarta toda mensagem e registra um aviso no log no
  primeiro upgrade — uma vez por worker, quantos endpoints assim ele criar.

## Salas e broadcasts entre workers

As salas funcionam como no servidor dedicado (veja **Channels**). Com mais de um worker, o servidor
HTTP monta um barramento entre workers para os endpoints dele **antes do fork**, então um broadcast
alcança os membros da sala em todos os workers:

```php
$Chat = new Upgrade(anonymous: true);
$Chat
   ->on(Events::Connected, function (Session $Session) {
      $Session->join('lobby');
   })
   ->on(Events::MessageReceived, function (Session $Session, Message $Message) {
      $Session->broadcast('lobby', $Message->payload, self: true);
   });
```

O barramento só existe para endpoints criados antes do fork — mais um motivo para criá-los no nível
de topo do arquivo de rotas. Ele é best-effort: um envelope de broadcast maior que 64 KiB alcança só os
membros do worker local (o worker registra um aviso na primeira vez), e um worker vizinho com a caixa
de entrada cheia (um que fica para trás) perde o envelope em vez de travar quem envia; cada perda é
contada em `Relay::$Instance->dropped`.

> [!WARNING]
> As salas são compartilhadas por **todos os endpoints do worker**: uma sala chamada `lobby` num
> endpoint é a mesma sala em outro. Nunca deixe os clientes escolherem nomes de sala livremente — um
> cliente de um endpoint público que entra na sala para a qual o seu endpoint privado faz broadcast
> recebe as mensagens dele. Derive os nomes de sala no servidor (da identidade, de um id validado).

## Segurança

### Mesma origem por padrão

Um navegador anexa os cookies do usuário a um handshake WebSocket mesmo quando a página de outro site
o abre (a menos que o atributo `SameSite` deles impeça). Sem checar o `Origin`, qualquer site que um usuário logado visite poderia abrir um WebSocket para o seu servidor
como esse usuário — isso é **Cross-Site WebSocket Hijacking** (CSWSH).

Por isso um endpoint aceita, por padrão, só handshakes cujo `Origin` é a própria origem do servidor:
o host e a porta do `Origin` iguais ao `Host` da requisição (sem diferenciar maiúsculas; uma porta
ausente é a padrão do scheme do `Origin`, `80` ou `443`). Um handshake **sem** `Origin` (um cliente
que não é navegador) passa; a origem opaca `null` (um frame sandboxed, uma página `file:`) e um
`Origin` repetido ou malformado são sempre recusados com `403`.

Num servidor sem TLS, o scheme do `Origin` não é comparado, então um proxy que termina o TLS na frente
funciona. Num servidor TLS, um `Origin` de mesma origem precisa ser `https://`: uma página `http://` é
recusada.

### Permitir outras origens

Páginas servidas de outras origens são permitidas com `origins:`:

```php
$Chat = new Upgrade(
   origins: ['https://app.example.com', 'https://admin.example.com:8443']
);
```

Cada entrada é uma origem serializada completa — `scheme://host[:port]`, sem path, sem barra final e
sem userinfo — escrita como o navegador a envia: o host em ASCII (um domínio internacionalizado em
punycode, `xn--…`), cada label começando e terminando com uma letra, um dígito ou um underscore, e
sem curinga (liste cada origem). Essa forma vale só para as entradas: o `Origin` que uma página envia
é comparado como chega, então um host que as entradas recusam (um label que começa ou termina com
hífen) ainda passa pela regra de mesma origem e por `['*']`. As entradas são convertidas para minúsculas e
guardadas com a porta padrão explícita (`https://app.example.com:443`), e somam-se à regra de mesma
origem. `['*']` permite toda origem exceto `null`, e precisa ser a única entrada. Uma entrada
inválida — `https://app.example.com/`, `https://*.example.com`, `https://bücher.example`, `*` junto
com outras, `null` — lança `InvalidArgumentException` quando o endpoint é criado.

> [!WARNING]
> `['*']` desliga a verificação de `Origin`: qualquer site que o usuário visite pode abrir uma sessão.
> Use-o só num endpoint cuja rota nunca autentica por cookie — nenhuma identidade, ou uma credencial
> que a própria página envia (um token). `anonymous: true` não impede que a identidade de um middleware
> de cookie chegue à sessão: numa rota que lê o cookie de sessão, qualquer site pode então abrir uma
> sessão como o usuário logado (CSWSH).

### Atrás de um proxy reverso

Quando o proxy reescreve o `Host` (para `127.0.0.1:8082`, por exemplo), o `Origin` do navegador deixa
de bater com ele e todo handshake é recusado. Liste a sua origem pública em `origins:`.

Restrinja também o header `Host`. Com DNS rebinding, o domínio de um atacante é resolvido de novo
para o endereço do seu servidor: o navegador então envia `Origin: http://attacker.example` com
`Host: attacker.example`, que batem — então só a mesma origem não basta para distinguir.
`Request::$allowedHosts` recusa com `400` toda requisição cujo `Host` não é seu, antes de qualquer
rota rodar:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;

Request::$allowedHosts = ['example.com', 'www.example.com'];
```

Veja [Request](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/) para o formato.

### Uma identidade, a menos que seja anônimo

Por padrão, um endpoint recusa com `403` um handshake que chega até ele com `$Request->identity`
ainda `null`, e registra um aviso no log na primeira vez (uma vez por worker). Autentique a rota
como qualquer outra rota, com os middlewares dela — um navegador não consegue definir um header
`Authorization` num WebSocket, então um cookie de sessão é a credencial de costume:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authenticating;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\Authentication\Session as SessionGuard;

$Signed = new Authentication(new Authenticating(new SessionGuard(key: 'identity')));

$Chat = new Upgrade();
$Chat->on(Events::MessageReceived, function (Session $Session, Message $Message) {
   return "{$Session->identity}: {$Message->payload}";
});

return static function (Request $Request, Response $Response, Router $Router) use ($Chat, $Signed): Generator {
   yield $Router->route('/chat', fn (Request $Request, Response $Response) => $Response->upgrade($Chat), GET, middlewares: [$Signed]);
};
```

Ou defina a identidade na closure da rota, a partir da sua própria verificação:

```php
yield $Router->route('/chat', function (Request $Request, Response $Response) use ($Chat) {
   $Request->identity = $Request->Session?->get('user');   // null → 403

   return $Response->upgrade($Chat);
}, GET);
```

A sessão recebe `identity`, `claims` e `tokenHeaders` da requisição. Um endpoint não tem `Guards` nem
`HandshakeRequested`: esses pertencem ao servidor dedicado (veja **Authentication**). Para um
endpoint público, crie-o com `anonymous: true`.

> [!NOTE]
> Tanto `$anonymous` quanto `$origins` carregam `#[Relaxation]` (`Bootgly\ABI\Syntax\Relaxation`).
> Quando `Rules::Relaxations` está habilitada em `bootgly.Lint.php`, passar um valor fora do padrão
> ou dinâmico (`anonymous: true`, `origins: ['*']`, `origins: $list`, …) falha `bootgly lint check`
> até o arquivo registrar uma `Exemption` de `Rules::Relaxations` com o motivo (`symbol: 'anonymous'`
> ou `symbol: 'origins'`). Passar o padrão seguro explicitamente (`anonymous: false`, `origins: []`)
> passa sem isenção. Veja o [guia do Linter](/guide/linter/overview/#relaxations).

## Limites

Cada endpoint carrega os próprios limites e handlers: dois endpoints nunca os compartilham, e nenhum
deles compartilha os do servidor dedicado. Os padrões são as constantes de `WS_Server_CLI\Configs`:

| Opção | Padrão | Efeito |
|---|---|---|
| `heartbeatInterval` | `30` (`HEARTBEAT_INTERVAL`) | Segundos entre pings enviados a um peer ocioso; `0` os desliga. |
| `idleTimeout` | `null` | Segundos de silêncio de entrada antes de fechar a sessão, quando `heartbeatInterval` é `0`; `null` o mantém desligado. Com o heartbeat ligado, um peer que responde aos pings nunca é fechado por ociosidade (um que perde um pong é). |
| `maxFrameSize` | `1048576` (`MAX_FRAME_SIZE`, 1 MiB) | Maior frame de entrada — fecha com `1009` acima disso. |
| `maxMessageSize` | `8388608` (`MAX_MESSAGE_SIZE`, 8 MiB) | Maior mensagem de entrada remontada — fecha com `1009` acima disso. |
| `maxMessageWallTime` | `60` (`MAX_MESSAGE_WALL_TIME`) | Segundos que uma mensagem de entrada inacabada pode ficar retida — fecha com `1008` acima disso. |
| `subprotocols` | `[]` | Subprotocolos suportados, em ordem de preferência. |
| `compression` | `true` | Negocia permessage-deflate (RFC 7692). |

```php
$Feed = new Upgrade(
   anonymous: true,
   heartbeatInterval: 20,
   maxFrameSize: 65536,
   maxMessageSize: 262144,
   subprotocols: ['feed.v1'],
   compression: false
);
```

Depois do upgrade, o timeout de ociosidade do servidor HTTP deixa de valer: o supervisor de
heartbeat da sessão toma o lugar dele.

### Capacidade

Cada worker admite no máximo `$Event->capacity` menos `headroom` conexões — `1000 - 32` = **968** nos
padrões no PHP 8.5 (`Select`), ou o orçamento de `RLIMIT_NOFILE` menos `headroom` (limitado por
`maxConnections`) no PHP 8.6+ ([Poll](/manual/WPI/Events/Poll/overview/)) — e as conexões HTTP e as
sessões WebSocket dele dividem esse total. O listener do worker e a
caixa de entrada do barramento entre workers tiram as suas entradas do event loop desse headroom, e
cada worker também mantém um socket por worker vizinho para o barramento. Para mais sessões, adicione
workers (ou eleve `RLIMIT_NOFILE` e `maxConnections` no PHP 8.6+).

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Server->configure(
   new HTTP_Server_CLI\Configs(host: '0.0.0.0', port: 8082, workers: 8, headroom: 64)
);
```

### Memória de entrada

Dados de entrada inacabados — uma mensagem WebSocket ainda chegando e os bodies de requisições HTTP
ainda sendo recebidos — dividem um orçamento por worker: metade de `maxWorkerPendingBytes` (64 MiB por
padrão, então 32 MiB). Quando ele enche:

- uma sessão WebSocket que precisa de mais é fechada com `1009` — depois de a sessão que retém mais
  ser fechada primeiro, quando ela retém mais do que a que pede reteria;
- um body de requisição HTTP/1.1 é recusado com `503`, e o body de um stream HTTP/2 com `413` — um
  body nunca fecha uma sessão.

Na inicialização, o servidor avisa quando uma mensagem de um endpoint (`maxMessageSize + maxFrameSize`)
não cabe nesse orçamento: aumente `maxWorkerPendingBytes` (e o `memory_limit`), ou baixe os limites do
endpoint.

## Reloads, paradas e reciclagens

Quando um worker drena — um reload, uma parada ou uma reciclagem (`maxRequests`, `maxMemory`) — toda
sessão WebSocket que ele mantém é fechada na hora com `1001 Going Away`, para que os clientes
reconectem a um worker que está servindo; o **WS Server CLI** dedicado faz o mesmo. Um upgrade que
chega enquanto o worker drena recebe `503`.

```js
ws.onclose = (e) => {
   if (e.code === 1001) setTimeout(connect, 500);   // o servidor está saindo: reconecte
};
```

## Recusas

Um handshake recusado é uma resposta HTTP normal: os middlewares da rota a veem, e a rota ainda pode
alterá-la. As verificações rodam nesta ordem:

| Status | Quando |
|---|---|
| `503` | O worker está drenando ou reciclando — ou, quando a resposta é enviada, a conexão está fechando ou o worker começou a drenar (então com `Connection: close`). |
| `400` | A requisição está num stream HTTP/2 (WebSocket sobre HTTP/2 não é suportado). |
| `400` | A requisição traz um body (`Content-Length` acima de `0`, ou `Transfer-Encoding`). |
| `400` | Não é um handshake WebSocket: não é `GET`, não é `HTTP/1.1` (HTTP/1.0 também), sem `Host`, sem `Upgrade: websocket`, sem `Connection: Upgrade`, ou um `Sec-WebSocket-Key` inválido — um `GET` comum cai aqui. |
| `426` | `Sec-WebSocket-Version` não é `13`; a resposta traz `Sec-WebSocket-Version: 13`. |
| `400` | `Connection` lista `close`. |
| `417` | A requisição traz `Expect`. |
| `403` | O `Origin` é recusado (veja [Segurança](#segurança)). |
| `403` | Sem identidade, e o endpoint não é `anonymous` (um aviso é registrado no log uma vez por worker). |

---

## Referência

### Construtor

```php
public function __construct (#[Relaxation('accepts unauthenticated WebSocket handshakes')] bool $anonymous = false, #[Relaxation('allows cross-origin browser WebSocket handshakes')] array $origins = [], int $heartbeatInterval = Configs::HEARTBEAT_INTERVAL, null|int $idleTimeout = null, int $maxFrameSize = Configs::MAX_FRAME_SIZE, int $maxMessageSize = Configs::MAX_MESSAGE_SIZE, int $maxMessageWallTime = Configs::MAX_MESSAGE_WALL_TIME, array $subprotocols = [], bool $compression = true)
```

Cria um endpoint e o registra no servidor HTTP. `$anonymous` aceita um handshake que a rota deixou
sem autenticação; `$origins` lista as páginas de outras origens permitidas além da própria origem do
servidor (`scheme://host[:port]`, ou `['*']` sozinho); os outros argumentos são os limites da sessão
e as opções de negociação da tabela de [Limites](#limites) (`Configs` é `WS_Server_CLI\Configs`).
Lança `InvalidArgumentException` quando uma entrada de `origins` não é uma origem serializada (host
em ASCII, sem curinga), é `null`, ou é `*` junto com outras entradas. Crie-o no nível de topo do arquivo de rotas, antes do fork
dos workers.

### Métodos

```php
public function on (Events $Event, Closure $Handler): self
```

Registra um handler de sessão: `Events::Connected` (`fn (Session $Session): void`, não pode
suspender), `Events::MessageReceived` (`fn (Session $Session, Message $Message): null|string`, cujo
retorno string não vazio é enviado de volta como uma mensagem do tipo recebido) ou `Events::Disconnected`
(`fn (Session $Session): void`, executado uma vez quando termina uma sessão que recebeu `Connected`, nunca antes de o
handler de `Connected` retornar — um cliente que saiu antes de o `101` poder ser escrito não recebe nenhum dos dois). Vale para as sessões que o endpoint abre daí em diante. Lança
`InvalidArgumentException` para qualquer outro evento e para um evento já registrado.

```php
public function negotiate (Request $Request, array &$fields): int
```

Chamado pelo `Response::upgrade()`, nunca pelo seu código. Decide, sem efeito na conexão, se
`$Request` pode fazer upgrade: retorna `101` com a chave de accept, o subprotocolo e as extensões em
`$fields`, ou o status da recusa (`400`, `426` com o campo `Sec-WebSocket-Version`, `417`, `403`).

```php
public function upgrade (Connection $Connection, Request $Request, #[SensitiveParameter] array $fields, #[SensitiveParameter] string $extra): void
```

Chamado pelo servidor quando a resposta `101` é enviada, nunca pelo seu código. Escreve o `101` (com
as linhas `Set-Cookie` da resposta em `$extra`), abre a `Session` com a identidade da requisição e entrega
a conexão ao framing WebSocket.

### Propriedades

```php
public private(set) bool $anonymous
```

Se um handshake que a rota deixou sem autenticação é aceito.

```php
public private(set) array $origins
```

As páginas de outras origens permitidas, em minúsculas e com a porta padrão explícita
(`https://app.example.com:443`), ou `['*']`.

```php
public private(set) int $heartbeatInterval
```

Segundos entre pings de heartbeat enviados a um peer ocioso (`0` os desliga).

```php
public private(set) null|int $idleTimeout
```

Segundos de silêncio de entrada antes de uma sessão ser fechada, quando o heartbeat está desligado
(`heartbeatInterval` `0`); `null` o mantém desligado.

```php
public private(set) int $maxFrameSize
```

Tamanho máximo, em bytes, de um único frame de entrada — fecha com `1009` acima disso.

```php
public private(set) int $maxMessageSize
```

Tamanho máximo, em bytes, de uma mensagem de entrada remontada — fecha com `1009` acima disso.

```php
public private(set) int $maxMessageWallTime
```

Segundos que uma mensagem de entrada inacabada pode ficar retida — fecha com `1008` acima disso.

```php
public private(set) array $subprotocols
```

Os subprotocolos suportados, em ordem de preferência: o primeiro que o cliente também oferece é o
escolhido.

```php
public private(set) bool $compression
```

Se o permessage-deflate (RFC 7692) é negociado.

```php
public private(set) Policy $Policy
```

Os limites e handlers que toda sessão aberta por este endpoint carrega
(`WS_Server_CLI\Session\Policy`), recriados a cada chamada de `on()`. Uma sessão o expõe como
`$Session->Policy`.
