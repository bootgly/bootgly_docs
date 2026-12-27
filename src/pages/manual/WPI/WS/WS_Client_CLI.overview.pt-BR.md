# WS Client CLI

`Bootgly\WPI\Nodes\WS_Client_CLI` é um cliente WebSocket nativo e sem dependências. Ele roda sobre o
mesmo transporte orientado a eventos do HTTP Client CLI (loop `stream_select`, TLS via stream context)
e é compatível na rede com o **WS Server CLI** — então conversar com um endpoint WebSocket é um punhado
de callbacks `on()`, não um novo runtime.

Ele fala RFC 6455 (handshake, frames de texto/binário mascarados, fragmentação, ping/pong) e RFC 7692
(`permessage-deflate`), sobre `ws://` e `wss://`.

> [!NOTE]
> Pela RFC 6455 §5.1 todo frame do cliente é **mascarado** com uma chave aleatória nova — o `send()`
> faz isso por você. Frames vindos do servidor são esperados **sem máscara**; um frame mascarado do
> servidor é um erro de protocolo e fecha a conexão.

## Conectar a um servidor de eco

O cliente é dirigido por callbacks. O `connect()` monta a requisição de upgrade, disca o servidor e roda
o loop de eventos até a conexão fechar — ou seja, ele **bloqueia**, como executar um app cliente:

```php
use Bootgly\WPI\Nodes\WS_Client_CLI;
use Bootgly\WPI\Nodes\WS_Client_CLI\Configs;
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;

$WS = new WS_Client_CLI();
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083)
);

$WS
   ->on(Events::Connected, function ($Session) {
      $Session->send('hello');           // o 101 foi verificado
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      echo $Message->payload;            // a resposta do servidor
      $Session->close();                 // pronto — encerra o loop
   })
   ->on(Events::Disconnected, function ($Session) {
      // o servidor (ou este cliente) fechou a conexão
   });

$WS->connect('/');
```

O `configure()` é variádico sobre value objects **Configs** — um por concern, aplicados em qualquer
ordem. Todo Configs aceita **apenas named arguments**: seu primeiro parâmetro é um guard slot que você
nunca preenche, então um `new Configs('127.0.0.1', 8083)` posicional levanta um `TypeError` em vez de
vincular silenciosamente os valores errados. Passar duas instâncias da mesma classe de Configs em uma
mesma chamada lança `InvalidArgumentException`, e um `configure()` que nunca carregou `host` e `port`
lança `ArgumentCountError`.

Em um projeto real isso vive dentro do closure `boot` do projeto (veja `projects/Demo/WS_Client_CLI`).

## Receber e enviar

O `MessageReceived` recebe `($Session, $Message)`:

- `$Message->payload` — os bytes completos da mensagem (remontada e descomprimida).
- `$Message->binary` — `true` para mensagem binária, `false` para texto.

`$Session` é a sua referência para a conexão. Envie texto ou binário a qualquer momento, de qualquer
callback:

```php
->on(Events::Connected, function ($Session) {
   $Session->send('uma mensagem de texto');
   $Session->send($bytes, binary: true);            // binário
   $Session->send($grande, fragment: 16384);        // divide em frames de até 16 KiB
})
```

## Subprotocolos e cabeçalhos

Ofereça subprotocolos e adicione cabeçalhos de upgrade (ex.: `Origin`, `Authorization`) no `connect()`:

```php
$WS->connect(
   '/chat',
   headers: [
      'Origin'        => 'https://app.example',
      'Authorization' => 'Bearer ' . $token,        // auth no handshake
   ],
   subprotocols: ['json', 'chat'],
);

// a escolha do servidor, uma vez Connected:
$Session->subprotocol;   // ex.: 'json', ou '' se nenhum
```

## Compressão (permessage-deflate)

A compressão é **ligada por padrão**: o cliente oferece `permessage-deflate` e, quando o servidor
aceita, as mensagens de saída são deflacionadas e as de entrada infladas automaticamente — seus
handlers sempre veem bytes puros. O cliente respeita as flags `no_context_takeover` que o servidor
responde: com `client_no_context_takeover` (sempre respondida pelo servidor Bootgly) cada mensagem de
saída é comprimida por si. A inflação de entrada consome incrementalmente o orçamento de
`maxMessageSize`; uma expansão que o ultrapassa é interrompida com o código de close `1009` antes de
reter toda a saída. Verifique o que foi negociado com `$Session->Deflator !== null`. Entrada comprimida
malformada fica contida como erro de protocolo e encerra com `1007`; o warning do zlib nunca escapa.
Um runtime que desabilita seletivamente `pcntl_signal_dispatch` enquanto mantém PCNTL assíncrono ativo
é recusado antes da inflação.
Desligue a oferta com `compression: false`:

```php
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083, compression: false)
);
```

## Heartbeat

Defina `heartbeatInterval` (segundos) para o cliente pingar um servidor ocioso e descartar um peer que
não responde ao pong. É `0` (desligado) por padrão — o cliente sempre responde aos pings do servidor
com um pong de qualquer forma:

```php
$WS->configure(
   new Configs(host: '127.0.0.1', port: 8083, heartbeatInterval: 20)
);
```

Enquanto uma saída anterior ainda espera o servidor lê-la, o cliente não enfileira um pong por ping:
guarda só o payload do ping mais recente e o responde uma vez — à frente do próximo frame que enfileirar
(um `send()` ou seu frame de close), ou quando a fila esvazia (RFC 6455 §5.5.3). Assim, um servidor que
continua pingando sem ler não consegue fazer a memória do cliente crescer.

## Reconexão

Ative `reconnect` para rediscar automaticamente após uma queda **abrupta** (um reset do peer ou erro de
transporte sem frame de close WebSocket). Cada tentativa usa backoff exponencial limitado —
`reconnectDelay` dobrando até `reconnectMaxDelay` — por até `reconnectAttempts` vezes (`0` = ilimitado).
Um close **gracioso** (seu `$Session->close()`, um frame de close do servidor, ou uma falha de
protocolo) **não** reconecta; o loop encerra. Um handshake recusado também não — um status diferente de
`101`, uma chave de aceite inválida, uma extensão ou subprotocolo não oferecido, ou um head do `101` maior
que 64 KiB: `Disconnected` dispara com `$Session->closing === true` e o motivo é registrado como warning.

`reconnectTimeout` é um **orçamento de tempo de parede** (em segundos) para toda a campanha — o loop
sempre desiste quando esse tempo se passa desde a primeira queda, mesmo com `reconnectAttempts: 0`
(ilimitado). Isso garante que uma porta permanentemente morta (conexão recusada para sempre) não possa
rediscar sem fim; use `0` para não impor limite de tempo.

```php
$WS->configure(
   new Configs(
      host: '127.0.0.1', port: 8083,
      reconnect: true,
      reconnectAttempts: 0,    // tentativas ilimitadas...
      reconnectDelay: 1,       // 1s, 2s, 4s, ... limitado em reconnectMaxDelay
      reconnectMaxDelay: 30,
      reconnectTimeout: 60,    // ...mas limitado a 60s de tempo de parede total (0 = sem limite)
   )
);
```

O `Connected` dispara novamente a cada re-handshake bem-sucedido e o `Disconnected` a cada queda; o
backoff reinicia após uma conexão bem-sucedida.

Uma reconexão envia de novo a mesma URI e os mesmos headers, credenciais incluídas, então ela só vai para a
origem para a qual `connect()` foi chamado. Quando `configure()` define outro host, outra porta ou outras
opções TLS nesse meio-tempo, a sessão aberta segue com a origem anterior, mas a queda dela **não** reconecta,
e uma campanha que já esperava termina: um warning é registrado e `connect()` retorna. Chame-o de novo, com
os headers da nova origem:

```php
$WS->connect('/feed', ['Authorization' => "Bearer {$token}"]);

// A sessão caiu depois que o `configure()` apontou o cliente para outra origem
$WS->connect('/feed', ['Authorization' => "Bearer {$other}"]);
```

Para desistir de uma campanha, chame `close()` na sessão que caiu, a que o `Disconnected` recebeu
(`$WS->Session`), em um handler de sinal ou em um timer do loop, por exemplo. Durante o backoff, a
reconexão não é feita e o `connect()` retorna. Enquanto o cliente disca, o `connect()` retorna quando essa
discagem termina (no máximo `connectTimeout`), e a conexão que ela abriu, se houver, é fechada. Uma sessão
de uma chamada anterior de `connect()` não desiste de nada.

## Clientes concorrentes

O `connect()` conduz **uma** conexão e bloqueia. Para rodar **vários** clientes ao mesmo tempo em um
único processo — um pool pequeno, ou fan-out para múltiplos endpoints — dê a cada um seu próprio
`WS_Client_CLI`, chame `open()` em cada (não bloqueante) e rode o loop compartilhado uma vez com o
`WS_Client_CLI::run()` estático:

```php
use Bootgly\WPI\Nodes\WS_Client_CLI;
use Bootgly\WPI\Nodes\WS_Client_CLI\Configs;
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;

$Clients = [];
foreach (['/rooms/a', '/rooms/b', '/rooms/c'] as $path) {
   $WS = new WS_Client_CLI();
   $WS->configure(
      new Configs(host: '127.0.0.1', port: 8083)
   );
   $WS
      ->on(Events::Connected, fn ($Session) => $Session->send('hi'))
      ->on(Events::MessageReceived, function ($Session, $Message) {
         echo $Message->payload;
      });

   $WS->open($path);          // não bloqueante: disca, NÃO roda o loop
   $Clients[] = $WS;
}

WS_Client_CLI::run();         // um loop compartilhado; retorna quando a ÚLTIMA conexão fechar
```

Cada cliente mantém seus próprios handlers e sua própria `Session`, então eventos nunca cruzam entre
conexões. Construa todos os clientes e chame `open()` em cada um **antes** de chamar `run()`.

> [!NOTE]
> O `reconnect` se aplica apenas ao `connect()` bloqueante. Em modo concorrente uma queda abrupta apenas
> remove aquele cliente do loop compartilhado; o `run()` retorna assim que a última conexão se encerra.

## Seguro (wss://)

Passe um array de stream-context TLS como `secure` para conectar sobre `wss://`. O TLS é estabelecido
antes do handshake WebSocket, então nada mais nos seus handlers muda:

```php
$WS->configure(
   new Configs(
      host: 'example.com',
      port: 443,
      secure: [
         'verify_peer' => true,
         // 'peer_name' é definido como host automaticamente
      ],
   )
);
```

---

## Referência

### Eventos

```php
use Bootgly\WPI\Nodes\WS_Client_CLI\Events;
```

`Connected`, `MessageReceived`, `Disconnected`. Registre cada um com `on()`. `Connected`/`Disconnected`
recebem `($Session)`; `MessageReceived` recebe `($Session, $Message)`. O `Connected` dispara somente
após o `101` ser verificado (linha de status + `Sec-WebSocket-Accept`).

### `WS_Client_CLI\Configs`

```php
new Bootgly\WPI\Nodes\WS_Client_CLI\Configs(/* apenas named arguments */)
```

O destino e a política por conexão. Apenas named arguments — o primeiro slot do construtor é o guard
`Bootgly\ABI\Argument`, então uma chamada posicional levanta um `TypeError`.

| Parâmetro | Tipo | Padrão | Descrição |
|---|---|---|---|
| `host` | `string` | — (obrigatório) | Host ou IP do endpoint WebSocket. Um nome (e, quando `$Client->resolveLiterals = true`, um literal IP) é resolvido pelo [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) ou por uma closure `$Resolution` customizada e os seus endereços são discados um de cada vez, enquanto `Host:` e o TLS mantêm o host — veja [Discando um nome](/manual/WPI/TCP/TCP_Client_CLI/overview/#discando-um-nome). |
| `port` | `int` | — (obrigatório) | Porta remota. |
| `workers` | `int` | `0` | Herdado do transporte e mantido por compatibilidade: o `connect()` abre uma única conexão bloqueante e nunca faz fork, então não tem efeito. |
| `secure` | `null\|array` | `null` | Array de stream-context TLS para `wss://`. O `peer_name` assume o `host` por padrão (sem colchetes para literais IPv6). |
| `heartbeatInterval` | `int` | `0` | Cadência de ping do cliente em segundos; `0` desliga. O cliente responde aos pings do servidor com pong de qualquer forma. |
| `maxFrameSize` | `int` | `1048576` (1 MiB) | Payload máximo aceito de um frame de entrada — exceder fecha com `1009`. |
| `maxMessageSize` | `int` | `8388608` (8 MiB) | Payload máximo aceito de uma mensagem remontada — exceder (inflação incluída) fecha com `1009`. |
| `compression` | `bool` | `true` | Alterna a oferta de `permessage-deflate`. |
| `reconnect` | `bool` | `false` | Redisca automaticamente após uma queda abrupta. Closes graciosos nunca reconectam. |
| `reconnectAttempts` | `int` | `0` | Máximo de tentativas de rediscagem; `0` = ilimitado. |
| `reconnectDelay` | `int` | `1` | Backoff base em segundos, dobrando a cada tentativa. |
| `reconnectMaxDelay` | `int` | `30` | Teto do backoff em segundos. |
| `reconnectTimeout` | `int` | `60` | Orçamento total de tempo de parede em segundos para toda a campanha de reconexão; `0` = sem limite. |
| `handshakeTimeout` | `int` | `10` | Segundos para receber e verificar o `101` após cada disca; `0` = sem limite. O head do `101` tem teto de 64 KiB, seja qual for este valor. |
| `closeTimeout` | `float` | `5.0` | Segundos que um close frame enfileirado pode esperar um socket congestionado drenar antes de o transporte ser fechado à força. `0` fecha à força imediatamente quando o frame não pode ser escrito de forma síncrona. |

### Métodos

```php
new WS_Client_CLI ()
```

Cria o cliente.

```php
configure (Bootgly\ABI\Configs ...$Configs): self
```

Adota um Configs por concern — para este cliente, `WS_Client_CLI\Configs` — em qualquer ordem, e
devolve o cliente para encadeamento. Lança `InvalidArgumentException` em uma classe de Configs repetida
na mesma chamada ou em um Configs que este node não aceita, e `ArgumentCountError` enquanto `host` e
`port` nunca tiverem sido definidos. Outro host, outra porta ou outras opções TLS não tocam na sessão
aberta, mas encerram a reconexão dela: veja [Reconexão](#reconexão).

```php
on (Event&BackedEnum $Event, Closure $Callback): self
```

Registra um handler para um caso de `WS_Client_CLI\Events`. Encadeável. Registrar o mesmo evento duas
vezes lança exceção.

```php
connect (string $URI = '/', array $headers = [], array $subprotocols = [])
```

Gera o `Sec-WebSocket-Key`, envia o `GET` de upgrade (com `$headers` e quaisquer `$subprotocols`
oferecidos) e roda o loop de eventos até a conexão fechar. Bloqueante.

```php
open (string $URI = '/', array $headers = [], array $subprotocols = [])
```

Como `connect()`, mas **não bloqueante**: disca e retorna sem rodar o loop de eventos, para que vários
clientes possam ser abertos e então conduzidos juntos pelo `run()`. O reconnect não se aplica neste
modo. Retorna o socket, ou `false` em caso de falha ao discar.

```php
WS_Client_CLI::run (): void
```

Roda o loop de eventos compartilhado até toda conexão aberta com `open()` fechar. Estático — chame uma
vez, após abrir todos os clientes.

```php
Session->send (string $payload, bool $binary = false, int $fragment = 0): bool
```

Envia uma mensagem — texto por padrão, binário quando `$binary` é `true`. Mascarada automaticamente;
comprimida quando a sessão negociou `permessage-deflate`. Passe `$fragment` > 0 para dividir o payload
(pós-compressão) em frames de no máximo essa quantidade de bytes.

```php
Session->ping (string $payload = ''): bool
```

Envia um frame de controle ping; o pong do servidor limpa o timer de liveness.

```php
Session->close (int $code = 1000, string $reason = ''): bool
```

Envia um frame de close e derruba a conexão (dispara `Disconnected`, encerra o loop). Em uma sessão que
caiu ela retorna `false`, e desiste da [reconexão](#reconexão) dela, se houver uma.

### Propriedades da Session

`subprotocol` (negociado, ou `''`), `Deflator` (não-`null` quando `permessage-deflate` está ativo),
`established` (bool), `key` (o `Sec-WebSocket-Key` enviado).

### Propriedades da Message

`payload` (string — remontada e descomprimida), `binary` (bool), `opcode` (int).
