# Channels

Channels são salas nomeadas. Adicione sessões a um channel e espalhe uma mensagem para todos os
membros com uma chamada — o frame é construído **uma vez** e escrito em cada membro (codifica-uma-
vez, entrega-a-muitos).

> [!NOTE]
> Cada worker `SO_REUSEPORT` tem seu próprio registro de channels, mas o `broadcast()` republica o
> frame para os workers vizinhos por um relay de datagramas por worker, então um broadcast alcança
> todo membro do channel em todos os workers — sem precisar de `workers: 1` ou load balancer sticky.
> Esse relay é de melhor esforço: veja [Entre workers](#entre-workers).

As salas funcionam igual no `WS_Server_CLI` dedicado e nas sessões de um endpoint
[Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) em uma rota do `HTTP_Server_CLI`.

## Entrar, broadcast, sair

Entre no connect, faça broadcast na mensagem, e deixe o disconnect limpar a participação
automaticamente:

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS
   ->on(Events::Connected, function ($Session) {
      $Session->join('lobby');
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      // repassa para todos os outros do lobby; ecoa de volta para o remetente
      $Session->broadcast('lobby', $Message->payload);

      return "você disse: {$Message->payload}";
   })
   ->on(Events::Disconnected, function ($Session) {
      // a participação é liberada automaticamente; nenhum leave() manual é preciso
   });
```

`broadcast()` exclui o remetente por padrão — passe `self: true` para incluí-lo. Um channel é criado
no primeiro `join()` e descartado automaticamente quando seu último membro sai. Para mover um
cliente entre salas, chame `leave()` e depois `join()`:

```php
$Session->leave('lobby');
$Session->join('room-42');
```

## Nomes de sala são compartilhados

As salas vivem em um registro por worker, compartilhado por todas as sessões daquele worker, não
importa quem as abriu, e o relay junta os workers de um mesmo servidor. Então um nome de sala alcança
toda sessão do servidor que entrou nela: em um `HTTP_Server_CLI`, todos os seus endpoints
[Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) compartilham as mesmas salas — um broadcast
para `lobby` feito pelo endpoint `/ws/chat` também alcança as sessões de `/ws/admin` que entraram em
`lobby`. Um `WS_Server_CLI` dedicado roda os seus próprios workers, então as salas dele nunca se
misturam com as de um servidor HTTP.

> [!WARNING]
> Nunca entre numa sala com o nome que o cliente enviou do jeito que veio. Um cliente que pede `admin`,
> ou uma sala que outro endpoint usa, recebe toda mensagem enviada ali. Monte o nome no servidor — com
> um prefixo por endpoint, conferido contra as salas em que o cliente pode entrar, ou derivado da
> identidade dele.

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS->on(Events::MessageReceived, function ($Session, $Message) {
   // ! O cliente escolhe uma das salas em que pode entrar — o nome é montado aqui
   $room = match ($Message->payload) {
      'general' => 'chat:general',
      'random' => 'chat:random',
      default => null,
   };
   if ($room === null) {
      return 'sala desconhecida';
   }

   $Session->join($room);

   return "entrou em {$room}";
});
```

## Entre workers

Com mais de um worker, o `broadcast()` entrega o frame codificado a cada worker vizinho por um relay de
datagramas, e cada vizinho o escreve nos seus próprios membros da sala. O relay é de melhor esforço:

- **Ele é criado antes do fork dos workers.** O servidor dedicado o cria por conta própria. Um `HTTP_Server_CLI`
  o cria quando existe um endpoint `Upgrade` antes do fork — criado no nível superior de um arquivo de
  rotas. Quando todos os endpoints são criados dentro de um closure de rota, não existe relay: os
  broadcasts alcançam apenas os membros no worker de quem envia, e cada worker registra um aviso no
  primeiro upgrade.
- **Um envelope por broadcast precisa caber em `Relay::$maxDatagram`** (65536 bytes): o frame
  codificado mais o nome da sala e 4 bytes. Um broadcast maior ainda chega aos membros no worker de
  quem envia, mas não é repassado aos vizinhos: conta em `dropped` uma vez por vizinho, e o worker
  registra um aviso na primeira vez (uma vez por worker).
- **Um vizinho cheio nunca trava quem envia.** Desde a v1.4.9, quando a caixa de um worker vizinho está
  cheia (um worker que ficou para trás, ou um slot cujo worker já se foi), o envelope é descartado para
  aquele vizinho na hora e contado no contador `dropped` de quem envia — antes, o worker que fazia o
  broadcast podia ficar bloqueado nele. Leia o contador no worker que faz o broadcast:

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Relay;

$dropped = Relay::$Instance?->dropped ?? 0;   // a contagem deste worker; sem relay: 0
```

Um worker que drena para uma reciclagem sai do relay: a caixa do seu slot passa a ser lida pelo
substituto.

## Referência

### Métodos

```php
Session->join (string $channel): Channel
```

Adiciona esta sessão a um channel, criando-o no primeiro uso. Retorna o `Channel` para você
inspecionar `count()` ou fazer broadcast direto. Uma sessão já desconectada — uma escrita que falhou
antes do join, um cliente que saiu durante um await — não entra em nada: o channel é retornado sem
ela (um avulso e vazio quando nenhuma sessão usa esse nome).

```php
Session->leave (string $channel): void
```

Remove esta sessão de um channel. O channel é descartado do registro quando fica vazio.

```php
Session->broadcast (string $channel, string $payload, bool $binary = false, bool $self = false): int
```

Codifica a mensagem uma vez e a escreve em cada membro de `$channel`, republicando para os workers
vizinhos pelo relay para que membros em outros workers também recebam. O remetente é pulado a menos
que `$self` seja `true`. Retorna o número de destinatários **locais**. Frames de broadcast são
enviados sem compressão (um único frame é montado uma vez para todos os membros, tenha cada membro
negociado compressão ou não).

```php
Channel->count (): int
```

O número de sessões atualmente no channel (neste worker).

### Relay

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Relay;
```

```php
public static int $maxDatagram = 65536
```

O maior envelope que o relay leva a um worker vizinho, em bytes: o frame codificado mais o nome da sala
e 4 bytes. Um broadcast acima disso chega apenas aos membros locais.

```php
public static null|Relay $Instance = null
```

O relay deste worker, ou `null` quando ele não tem um: um único worker, um `HTTP_Server_CLI` cujos
endpoints `Upgrade` foram todos criados depois do fork, ou um worker que saiu do relay para drenar numa
reciclagem.

```php
public private(set) int $dropped
```

Os envelopes que os vizinhos deste worker não receberam — um por vizinho: recusado pela caixa cheia
dele, ou maior que `$maxDatagram` (então um para cada vizinho). Cada um se perdeu apenas para aquele
vizinho. Leia como `Relay::$Instance?->dropped`.
