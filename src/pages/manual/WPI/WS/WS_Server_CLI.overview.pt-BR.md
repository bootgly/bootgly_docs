# WS Server CLI

`Bootgly\WPI\Nodes\WS_Server_CLI` é um servidor WebSocket nativo e sem dependências. Ele roda sobre
o mesmo transporte orientado a eventos e multi-worker do HTTP Server CLI (framing RFC 6455, loop
`stream_select`, escrita com backpressure) — então uma aplicação realtime é um punhado de callbacks
`on()`, não um novo runtime.

Ele fala RFC 6455 (handshake, mensagens texto/binárias, fragmentação, ping/pong) e RFC 7692
(compressão `permessage-deflate`), com salas para broadcasting e uma etapa opcional de autenticação
no handshake. Os recursos mais profundos têm suas próprias páginas: **Channels**, **Compressão** e
**Authentication**.

> [!NOTE]
> O `broadcast()` faz fan-out **entre workers**: cada worker `SO_REUSEPORT` mantém seu próprio
> conjunto de conexões, e um relay de datagramas por worker (criado antes do fork) republica o frame
> para os workers vizinhos, então todo membro recebe a mensagem independente de qual worker tem a
> conexão — sem precisar de load balancer sticky.
> Envelopes entre workers têm cap de 64 KiB por frame: um broadcast maior ainda chega a todos os
> membros do worker local, mas os workers vizinhos são pulados — cada um contado em
> `Relay::$Instance->dropped`, e o worker registra um aviso na primeira vez.

## Servidor dedicado ou uma rota HTTP?

O Bootgly serve WebSocket de duas formas, sobre o mesmo motor (framing, compressão, heartbeat, salas):

- **O `WS_Server_CLI` dedicado** (esta página) — porta própria, workers próprios, servidor próprio.
  Escolha-o para um serviço realtime independente: escalado, recarregado e parado por conta própria.
- **Um upgrade em uma rota do `HTTP_Server_CLI`** — desde a v1.4.9, uma rota responde
  `$Response->upgrade($Endpoint)` com um endpoint [`WS_Server_CLI\Upgrade`](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/),
  e a conexão passa a falar WebSocket na própria porta do servidor HTTP. Escolha-o quando o WebSocket
  faz parte de uma aplicação web: uma porta para as páginas, a API e o `/ws`, com os mesmos middlewares
  e sessões na frente de todos eles.

| | `WS_Server_CLI` dedicado | Upgrade em uma rota do `HTTP_Server_CLI` |
| --- | --- | --- |
| Porta | A própria | A do servidor HTTP, compartilhada com as rotas |
| Autenticação do handshake | `Guards` e `Events::HandshakeRequested` (veja **Authentication**) | Os middlewares da rota |
| Checagem de `Origin` | Allowlist opcional via `Configs(origins: [...])` (desde a v1.5.0), checada antes dos guards; vazia aceita qualquer origem | Same-origin por padrão; `origins:` libera outras páginas |
| Handshake não autenticado | Aceito, a menos que todos os guards neguem | Recusado com `403`, a menos que o endpoint seja criado com `anonymous: true` |
| Limites e handlers | Um conjunto por servidor (`Configs`, `on()`) | Um conjunto por endpoint (`new Upgrade(...)`, `->on()`) |

O resto desta página trata do servidor dedicado; a página [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)
trata do endpoint. As sessões se comportam igual nos dois: `$Session->send()`, `close()`, salas
(**Channels**) e os códigos de fechamento abaixo.

## Inicie um servidor de echo

O servidor é dirigido por callbacks. `MessageReceived` recebe a `Message` decodificada; **retorne
uma string** e ela é enquadrada de volta para o remetente:

```php
use Bootgly\API\Endpoints\Server\Modes;
use Bootgly\WPI\Nodes\WS_Server_CLI;
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS = new WS_Server_CLI(Mode: Modes::Foreground);
$WS->configure(new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1));

$WS
   ->on(Events::Connected, function ($Session) {
      // um cliente concluiu o handshake
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      return "echo: {$Message->payload}";   // resposta do tipo recebido, enquadrada para você
   })
   ->on(Events::Disconnected, function ($Session) {
      // o cliente (ou o servidor) fechou a conexão
   });

$WS->start();
```

> [!IMPORTANT]
> `configure()` é variádico sobre value objects **Configs** — um por concern, aplicados em qualquer
> ordem. Todo Configs aceita **apenas named arguments**: seu primeiro parâmetro é um guard slot que você
> nunca preenche, então um `new WS_Server_CLI\Configs('0.0.0.0', 8083, 1)` posicional levanta um
> `TypeError`. Passar duas instâncias da mesma classe de Configs em uma mesma chamada de `configure()`
> lança `InvalidArgumentException`, e um `configure()` que nunca carregou `host`, `port` e `workers`
> lança `ArgumentCountError`.

Conecte pelo navegador para confirmar:

```js
const ws = new WebSocket('ws://127.0.0.1:8083');
ws.onopen = () => ws.send('hello');
ws.onmessage = (e) => console.log(e.data);   // "echo: hello"
```

Em um projeto real isso fica dentro do closure `boot` do projeto e é iniciado com
`bootgly project <Projeto> start` (veja `projects/Demo/WS_Server_CLI`).

## Receber e responder

O handler `MessageReceived` recebe `($Session, $Message)`:

- `$Message->payload` — os bytes completos da mensagem (remontados e descomprimidos).
- `$Message->binary` — `true` para mensagem binária, `false` para texto.

Retornar uma `string` não vazia a envia de volta como uma mensagem do tipo recebido — texto para
texto, binário para binário (uma vazia não envia nada). Para escolher o tipo, enviar uma mensagem vazia
ou mais de um frame, chame `$Session->send()` você mesmo e não retorne nada:

```php
->on(Events::MessageReceived, function ($Session, $Message) {
   $Session->send($Message->payload, binary: true);   // echo como binário
   $Session->send('e um complemento');
})
```

Um handler que lança não fecha a sessão: a mensagem fica sem resposta e o servidor segue. A falha
é reportada por `Throwables::notify()` com o endereço do peer, então ela cai no canal de log
`exceptions` do servidor — veja [Tratamento de erros](/guide/error-handling/overview/).

## Enviar a qualquer momento

`$Session` é seu handle para um cliente. Guarde uma referência a ele (ex.: num mapa de presença
indexado por `$Session->id`) e envie para ele quando quiser — frames iniciados pelo servidor passam
pelo mesmo escritor com backpressure:

```php
$Session->send('um push do servidor');
$Session->close(1000, 'tchau');   // código de fechamento + motivo opcional
```

## Heartbeat ping / pong

O servidor mantém as conexões vivas com seu próprio supervisor. Com `heartbeatInterval` (segundos,
padrão `30`), um peer ocioso recebe ping; um peer que perde o pong — ou cujo socket fecha — é
removido e dispara `Disconnected`. Pings de entrada do cliente são respondidos com pong
automaticamente; seu handler nunca vê frames de controle.

```php
$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, heartbeatInterval: 20)
);
```

Use `heartbeatInterval: 0` para desativar os pings do servidor e contar com `idleTimeout`.

Bytes em trânsito contam como atividade, então um peer que continua enviando nunca recebe ping. O que
limita uma mensagem que nunca termina é o `maxMessageWallTime` (segundos, padrão `60`, no mínimo `1`):
do primeiro byte que o servidor guarda de uma mensagem inacabada — um frame que atravessa leituras, ou
uma mensagem fragmentada ainda esperando o frame final — até esse frame final. Passado esse prazo, a
sessão é fechada com `1008`. O supervisor verifica o prazo no próprio tick — `heartbeatInterval` ou,
com o heartbeat desligado, o menor entre `idleTimeout` (30 s quando não definido) e
`maxMessageWallTime` —, então o fechamento chega até um tick depois. No padrão, uma mensagem de 8 MiB precisa chegar a cerca de 140 KiB/s ou
mais; aumente o valor para quem envia mais devagar.

```php
$WS->configure(
   new WS_Server_CLI\Configs(host: '0.0.0.0', port: 8083, workers: 1, maxMessageWallTime: 120)
);
```

## Origens permitidas (proteção contra CSWSH)

Desde a v1.5.0, passe `origins:` para `WS_Server_CLI\Configs` para restringir quais páginas de navegador podem abrir um handshake WebSocket. Navegadores enviam credenciais ambientais (cookies) em handshakes WebSocket entre origens; sem uma allowlist, qualquer página visitada por um usuário autenticado pode abrir um socket autenticado (**Cross-Site WebSocket Hijacking**, CSWSH).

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

- **Checada antes dos guards.** Quando `origins` não está vazia, qualquer upgrade de navegador cujo header `Origin` não esteja listado é recusado na hora com `HTTP/1.1 403 Forbidden` (`Connection: close`) — antes de qualquer guard de autenticação ou `Events::HandshakeRequested` rodar.
- **Clientes que não são navegadores continuam passando.** Uma requisição de upgrade **sem** header `Origin` (ferramentas CLI, serviços backend) é admitida pela allowlist e segue para os seus guards. Quando `origins` não está vazia, um `Origin:` vazio, a origem opaca `null`, um valor malformado ou headers `Origin` repetidos são sempre recusados com `403`.
- **Apenas origens serializadas exatas.** Cada entrada deve ser `scheme://host[:port]` com host em ASCII (punycode `xn--…` para IDNs) e sem curinga (`*`), `null`, path, query, fragment, barra final ou userinfo. As entradas são convertidas para minúsculas, deduplicadas e guardadas com as portas padrão de `http`/`https` explícitas (`https://app.example.com:443`). Qualquer entrada inválida lança `InvalidArgumentException` na construção.
- **Aviso na inicialização.** Quando `Guards` está configurado com `origins` vazia, o servidor registra um aviso uma vez no boot lembrando você de listar as origens das suas páginas.

> [!IMPORTANT]
> **Atualizando para a v1.5.0:** `origins` permanece `[]` por padrão para manter compatibilidade com servidores dedicados cross-origin existentes. Todo endpoint dedicado `WS_Server_CLI` **autenticado por cookie** ou **confiado por posição de rede** (como `localhost` ou intranet) deve listar as origens das suas páginas em `origins:`.

## Seguro (wss://)

Passe um array de contexto de stream TLS em `secure` para servir `wss://`. O TLS é terminado pelo
transporte antes do handshake WebSocket, então nada nos seus handlers muda:

```php
$WS->configure(
   new WS_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8443,
      workers: 1,
      secure: [
         'local_cert' => '/path/to/cert.pem',
         'local_pk'   => '/path/to/key.pem',
      ]
   )
);
```

Os clientes então conectam com `new WebSocket('wss://host:8443')`.

## Reload, stop e falhas de protocolo

Desde a v1.4.9, um worker que sai — num reload, num stop ou numa reciclagem — antes fecha toda sessão
aberta com `1001 Going Away`, para que os clientes saibam que o servidor está saindo e se reconectem
(depois de um reload ou de uma reciclagem, um worker novo aceita na mesma porta). Isso vale para o
servidor dedicado e para as sessões abertas pelo upgrade de uma rota HTTP. Durante um reload ou uma
reciclagem, um handshake ainda em andamento no servidor dedicado quando o worker começa a drenar é
fechado do mesmo jeito quando termina, em até um segundo; uma rota HTTP que faz upgrade enquanto o
worker drena recebe `503`. Desde a v1.5.6, um reload também fecha uma conexão do servidor dedicado que
nunca iniciou o seu handshake; antes, uma conexão dessas segurava o reload por cerca de 15 segundos. Num
stop, o frame de Close é melhor esforço: o que o socket não aceitar na
hora se perde. Antes da v1.4.9, um reload ou um stop cortava as sessões sem frame de Close.

Desde a v1.5.9, um reload do servidor dedicado também aplica os listeners que você adicionou, removeu ou
moveu. Veja [o que um reload aplica, e o que pede um restart](/guide/reload/overview/#o-que-um-reload-aplica-e-o-que-pede-um-restart).

```js
ws.onclose = (e) => {
   if (e.code === 1001) {
      // o servidor está recarregando ou parando: reconecte
   }
};
```

Um frame do cliente que quebra o protocolo encerra a sessão com um frame de Close que traz o motivo
(`1002`, `1007` ou `1009` — veja *Códigos de fechamento* abaixo), e então a conexão fecha. Desde a
v1.4.9 isso vale também quando o frame com falha chega na mesma leitura que outros frames; antes, essa
conexão podia terminar sem o seu frame de Close.

---

## Referência

### Eventos

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;
```

`Connected`, `MessageReceived`, `Disconnected`, `ServerAdvertised`, `ServerStarted`, `ServerStopped`.
Registre cada um com `on()`. `Connected`/`Disconnected` recebem `($Session)` e vêm em pares, em ordem: `Disconnected` dispara uma vez
para uma sessão que recebeu `Connected`, nunca antes de o handler de `Connected` retornar (uma sessão que cai enquanto
esse handler roda — a saudação não pôde ser escrita — recebe `Disconnected` assim que o handler termina), e um cliente
que saiu antes de o `101` poder ser escrito não recebe nenhum dos dois.
`MessageReceived` recebe `($Session, $Message)`; `ServerAdvertised`/`ServerStarted`/`ServerStopped` recebem `($Server)` —
`ServerAdvertised` dispara no processo que possui o terminal (no modo Daemon, o launcher):
componha o banner de inicialização ali e chame `$Server->advertise()` para as linhas de endereço.

### Métodos

```php
new WS_Server_CLI (Modes $Mode = Modes::Daemon)
```

Cria o servidor. `Mode` é um de `Foreground`, `Daemon`, `Interactive`, `Monitor`, `Test`
(`Bootgly\API\Endpoints\Server\Modes`).

```php
configure (Configuring ...$Configs): self
```

Aplica um value object **Configs** por concern, em qualquer ordem — no servidor WebSocket, esse é o
`WS_Server_CLI\Configs` (`Configuring` é `Bootgly\ABI\Configs`). Encadeável. A mesma classe de Configs
duas vezes na mesma chamada lança `InvalidArgumentException`; um servidor que nunca recebeu `host`,
`port` e `workers` lança `ArgumentCountError`.

```php
new WS_Server_CLI\Configs (
   Argument $Named = Argument::Undefined, // guard slot — nunca passe
   null|string $host = null, null|int $port = null, null|int $workers = null,
   null|array $secure = null,
   null|string $user = null, null|string $group = null,
   int $heartbeatInterval = 30,
   null|int $idleTimeout = null,
   int $maxFrameSize = 1048576,
   int $maxMessageSize = 8388608,
   int $maxMessageWallTime = 60,
   array $subprotocols = [],
   bool $compression = true,
   array $Guards = [],
   array $origins = [],
   null|int $maxConnections = null,
   null|int $maxConnectionsPerIP = null,
   null|int $headroom = null,
   null|int $maxWorkerPendingBytes = null,
   null|Closure $Fallback = null,
   int $maxRequests = 0,
   float $jitter = 0.1,
   int|string $maxMemory = 0,
   bool $collectors = false,
   array $Listeners = []
)
```

Faz o bind de host/porta e define a política por conexão — **apenas named arguments** (um guard slot
precede todos os parâmetros, então uma chamada posicional levanta um `TypeError`). `heartbeatInterval`
é a cadência do ping do servidor em segundos (`0` desativa). `idleTimeout` remove peers silenciosos
quando o heartbeat está desligado. `maxFrameSize` (1 MiB) e `maxMessageSize` (8 MiB) limitam um único
frame e uma mensagem remontada — exceder qualquer um fecha com `1009`. `maxMessageWallTime` (60 s)
limita quanto tempo uma mensagem inacabada pode ficar retida — passado esse prazo, a sessão fecha com
`1008` (veja *Heartbeat ping / pong*). `subprotocols` é a lista
ordenada de preferência do servidor. `compression` liga/desliga o `permessage-deflate`. `Guards` é uma
lista de guards de autenticação do handshake. `origins` (desde a v1.5.0, exposta somente leitura como
`Configs::$origins`) é uma allowlist de origens serializadas de navegador (`scheme://host[:port]`, em
minúsculas com as portas padrão de `http`/`https` explícitas, sem curingas nem `null`). Vazia (`[]`)
mantém a checagem desligada (emitindo um aviso na inicialização quando `Guards` não está vazia); não
vazia recusa com `403` headers `Origin` não listados, vazios, `null`, malformados ou repetidos antes de
os guards rodarem, mantendo admitidos clientes que não enviam `Origin`. `maxConnections` / `maxConnectionsPerIP` limitam as
conexões estabelecidas por worker e por IP de cliente. `headroom` (padrão `32`) é o número de entradas do event loop que cada worker mantém livres para o
próprio I/O de dependências, descartando clientes mais cedo: os clientes param em
`$Event->capacity − headroom` (`1000 − headroom` = `968` por padrão no `Select` do PHP 8.5, ou
o orçamento de `RLIMIT_NOFILE` menos `headroom` no [Poll](/manual/WPI/Events/Poll/overview/) do PHP
8.6+) mesmo quando `maxConnections` é maior. O socket de escuta ocupa
uma das entradas reservadas e, com mais de um worker, o relay de broadcast outra, então
dimensione-o para pelo menos a soma dos `pool.max` dos resources do worker mais uma para cada um
deles; `0` o desativa. `maxWorkerPendingBytes` é o orçamento de memória do worker para os bytes
retidos entre leituras (`null` mantém o padrão do transporte, 64 MiB). A saída pendente e as
retenções de entrada — frames parciais e mensagens inacabadas — o compartilham, e a entrada usa no
máximo metade, então a saída sempre tem folga. Tudo o que fica retido — saída e entrada — é cobrado
pelo que o alocador do PHP gasta para mantê-lo (uma string retida acima de cerca de 680 KiB é cobrada
como um chunk inteiro de 2 MiB), não pelo tamanho. Quando uma retenção de entrada não cabe, a sessão que mais retém é fechada
com `1009` enquanto retiver mais do que a sessão que pede passaria a reter depois desta leitura; senão,
a que pede é fechada. Uma reserva de saída recusada derruba aquela conexão. O orçamento limita os bytes retidos entre leituras, não o tamanho da
mensagem: um frame ou fragmento final que se completa em uma leitura e o payload inflado de uma
mensagem comprimida não são cobrados — `maxFrameSize` e `maxMessageSize` os limitam. Na partida, o
orçamento é reduzido para metade do `memory_limit`, com um aviso, quando é maior: a outra metade fica
para o que o orçamento não vê — `maxMessageSize`, cerca de cinco vezes `maxFrameSize` (cópias da
decodificação) e o heap da própria aplicação. `memory_limit = -1` mantém o orçamento como
configurado. Servidores alcançáveis diretamente (sem proxy na frente) também devem definir `maxConnectionsPerIP`. `Fallback` responde requisições HTTP simples
(sem upgrade) — por exemplo, servindo a página do cliente na mesma porta. `secure` é um array de
contexto de stream TLS para `wss://`. `Listeners` aceita instâncias adicionais de
`Bootgly\WPI\Interfaces\TCP_Server_CLI\Configs\Listener` para servir múltiplas portas `ws://` e
`wss://` a partir de um único master e pool de workers (veja
[Múltiplos listeners](/manual/WPI/TCP/TCP_Server_CLI/overview/#múltiplos-listeners)).
`maxRequests`, `jitter` e `maxMemory` reciclam um worker: acima de `maxRequests` conexões aceitas
(cada worker no seu próprio limite, dentro de ±`jitter`, padrão `0.1`) ou de `maxMemory` bytes de
memória real (um `int`, ou um tamanho como `'512M'`) — verificada quando uma conexão é aceita, então
uma sessão longa que faz a memória do worker crescer não dispara nada até a próxima conexão chegar —
o worker é substituído na hora: o substituto aceita no mesmo socket de escuta enquanto o worker antigo
drena. O worker antigo fecha as suas sessões abertas com `1001 Going Away` de imediato (os clientes se
reconectam ao substituto) e deixa a caixa de broadcast entre workers do slot para o substituto; um
handshake ainda em andamento é fechado do mesmo jeito quando termina, em até um segundo. Um slot mantém
no máximo um worker drenando: um substituto que atinge o seu próprio limite enquanto o worker antigo
ainda drena segura a sua reciclagem — continua aceitando, além de `maxRequests` e de `maxMemory` por até
essa drenagem — até o antigo sair; o master encerra um que ainda drena `drainTimeout` + 5 s após o
início da sua reciclagem. O `maxMemory` precisa ficar abaixo do `memory_limit`. `0` (o padrão) mantém
cada gatilho desligado. Veja [Reciclagem de workers](/manual/WPI/TCP/TCP_Server_CLI/overview/#reciclagem-de-workers).

`host`, `port` e `workers` têm default `null` apenas porque o guard slot vem antes deles — o PHP
proíbe um parâmetro obrigatório depois de um opcional. Continuam obrigatórios: omitir qualquer um
lança `ArgumentCountError`.

```php
on (Event&BackedEnum $Event, Closure $Callback): self
```

Registra um handler para um case de `WS_Server_CLI\Events`. Encadeável. Registrar o mesmo evento
duas vezes lança exceção.

```php
start (): bool
```

Faz boot, forka os workers e entra no loop de eventos. Bloqueante em `Foreground`/`Monitor`;
desacopla em `Daemon`.

```php
Session->send (string $payload, bool $binary = false, int $fragment = 0): bool
```

Envia uma mensagem a este cliente — texto por padrão, binário quando `$binary` é `true`. Comprimida
automaticamente quando a sessão negociou `permessage-deflate`. Passe `$fragment` > 0 para dividir o
payload (pós-compressão) em frames de no máximo essa quantidade de bytes — um frame inicial seguido
de frames de continuação — em vez de um único frame.

```php
Session->ping (string $payload = ''): bool
```

Envia um frame de controle ping; o pong do cliente zera o timer de liveness.

```php
Session->close (int $code = 1000, string $reason = ''): bool
```

Envia um frame de close e derruba a conexão (dispara `Disconnected` — chamado do handler de
`Connected`, assim que esse handler retorna). Retorna `true` quando o frame
de Close foi escrito ou enfileirado, `false` quando a sessão já tinha fechado ou o peer se foi.

### Propriedades da Session

`id` (int, o id da conexão), `ip`, `port`, `subprotocol` (negociado, ou `''`), `identity` (definido
por um guard de autenticação, ou `null`), `watched` (bool, somente leitura: se o supervisor de
heartbeat roda na varredura de supervisão do worker em vez de uma tarefa do `Timer`). Os helpers de sala (`join`/`leave`/`broadcast`) estão
documentados na página **Channels**.

### Propriedades da Message

`payload` (string — remontada e descomprimida), `binary` (bool), `opcode` (int).

### Códigos de fechamento

Os códigos que o servidor envia no seu frame de Close, tanto no servidor dedicado quanto numa rota com upgrade:

| Código | Enviado quando |
| --- | --- |
| `1001` | O worker sai: um reload, um stop ou uma reciclagem (`Going Away`) |
| `1002` | Um frame do cliente quebra a RFC 6455: sem máscara, bits reservados ligados, um opcode desconhecido, um frame de controle ou código de close malformado, uma continuação fora de ordem |
| `1007` | Uma mensagem de texto (ou um motivo de close) que não é UTF-8 válido, ou dados comprimidos que não inflam |
| `1008` | Uma mensagem inacabada retida além do `maxMessageWallTime` |
| `1009` | Um frame acima do `maxFrameSize`, uma mensagem acima do `maxMessageSize`, ou uma retenção de entrada acima do orçamento de memória do worker (`maxWorkerPendingBytes`) |
| `1011` | O handler `Connected` lançou uma exceção — a falha é reportada no canal de log `exceptions` |

O frame de Close do próprio cliente é devolvido com o mesmo código.
