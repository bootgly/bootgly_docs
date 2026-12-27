# Poll

`Poll` é o event loop que todo worker de servidor baseado em TCP — `TCP_Server_CLI`,
`HTTP_Server_CLI` e `WS_Server_CLI` — seleciona automaticamente no **PHP 8.6+** quando a API
nativa `Io\Poll` está disponível (`epoll` no Linux, `kqueue` no BSD/macOS, `poll()` nos demais
sistemas). No PHP 8.5, os workers recuam automaticamente para o
[Select](/manual/WPI/Events/Select/overview/) sem nenhuma configuração.

Ele mantém os mesmos contratos do `Select` — reactor, agendador de Fibers, timers únicos e
recorrentes, sinais POSIX e capacidade de admissão — guardando os conjuntos de interesse no kernel
em vez de remontar bitmaps `fd_set` a cada passada. Cada espera escala pelos descritores **prontos**
em vez do total registrado, e nenhum teto `FD_SETSIZE` (`1 024`) limita as conexões por worker.
No `epoll`, os interesses de leitura são edge-triggered, então um worker com milhares de conexões
ociosas não paga nada por elas a cada espera (veja
[Prontidão edge-triggered no epoll](#prontidao-edge-triggered-no-epoll)).

## Seleção automática e inspeção do loop ativo

Os servidores escolhem `Poll` automaticamente sempre que `Io\Poll\Context` existir; nenhum ajuste é
necessário. Dentro de um worker — um handler de rota, por exemplo — você pode consultar o loop
ativo, o backend do sistema operacional e a capacidade atual de descritores:

```php
use Bootgly\WPI\Events\Capacity;
use Bootgly\WPI\Events\Poll;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Loop = HTTP_Server_CLI::$Event;

if ($Loop instanceof Poll) {
   $backend = $Loop->Backend?->name; // ex.: 'Epoll', 'Kqueue', 'Poll'
   $capacity = $Loop->capacity;      // orçamento de descritores do processo (ou PHP_INT_MAX)
}
```

`$Loop->Backend` fica `null` até o primeiro descritor ser admitido (em um worker de servidor, o
socket de escuta já é admitido antes de qualquer requisição rodar).

## Alta concorrência: dimensionando `RLIMIT_NOFILE`, `maxConnections` e `headroom`

Com `Select`, cada worker para em `Select::CAPACITY` (`1 000` entradas por tabela). Com `Poll`,
`$Loop->capacity` acompanha o limite soft `RLIMIT_NOFILE` do processo menos os descritores já
abertos na primeira leitura e uma reserva explícita para o contexto do kernel e o slot de
aceite-e-descarte (ou `PHP_INT_MAX` quando `RLIMIT_NOFILE` é ilimitado).

Eleve o limite de arquivos abertos do processo e `maxConnections` juntos ao manter dezenas de
milhares de conexões simultâneas por worker:

```bash
ulimit -n 65536
```

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$Server->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 16,
      maxConnections: 32_000, // por worker (padrão: 10 000; 0 = ilimitado)
      headroom: 64            // reservado para listener + esperas deferred de DB/KV/HTTP client
   )
);
```

A porta de admissão de cada worker continua limitando clientes em
`min(maxConnections, $Event->capacity - headroom)` (com `maxConnections: 0` removendo o teto
global). Mesmo com `headroom: 0`, `Poll` mantém a reserva de aceite-e-descarte para que um
`RLIMIT_NOFILE` finito nunca prenda o listener em um loop de `EMFILE`.

## Clientes de dependência embarcados acima de 1 024 descritores

Quando um worker `Poll` mantém mais de 1 024 sockets de clientes, novos sockets de dependência
recebem descritores do SO acima de `FD_SETSIZE`. Os clientes adotados embutidos —
`$Response->Resources->HTTP`, uploads multipart do S3, pools `Database` / `KV`, `UDP_Client_CLI` e
`DNS_Client_CLI` — consultam prontidão via `Selector::poll()` (que alterna automaticamente para
`Io\Poll` a partir de `FD_SETSIZE`), mantendo o I/O deferred de dependências operacional sob alta
concorrência.

Dentro de um worker `Poll` com alto número de descritores, prefira clientes adotados
(`$Response->Resources->*` ou `$Client->react($Loop)`) em vez de instanciar um `TCP_Client_CLI` /
`HTTP_Client_CLI` avulso sem adoção (clientes avulsos ainda constroem um loop `Select` próprio).

## Prontidão edge-triggered no epoll

No backend `Epoll`, todo watcher que lê (`EVENT_CONNECT`, `EVENT_READ`) é registrado
edge-triggered com hang-up de leitura (`Event::EdgeTriggered` + `Event::ReadHangUp`); watchers só
de escrita continuam level-triggered. Os backends `Kqueue` e `Poll` mantêm listas level-triggered.
Um watcher de leitura level-triggered faz o `Io\Poll\Context::wait()` do PHP 8.6 percorrer todos
os watchers registrados a cada espera, o que, com dezenas de milhares de conexões ociosas, mantém
o worker ocupado sem atender nada; leituras edge-triggered mantêm essa varredura desligada.

O loop preserva o comportamento level-triggered para todo dono: após cada despertar ele rearma
cada watcher colhido (`EPOLL_CTL_MOD`) antes da próxima espera, então bytes ainda na fila do kernel
são reportados de novo. Bytes que o kernel não enxerga também são entregues:

- **Fibers.** Uma espera de leitura (`schedule()` / `Readiness::read()`) num stream que já tem
  bytes não lidos — no buffer de leitura do PHP ou decifrados dentro do OpenSSL — retoma no próximo
  tick em vez de esperar por um edge.
- **Donos customizados de `add()`.** Após cada despacho de `reading()`, e quando `add()` registra
  um dono num stream que já guarda bytes em buffer, o loop confere o stream e o despacha de novo na
  passada seguinte enquanto houver bytes.
- **Accepts.** Um listener aceita todo o seu backlog a cada prontidão.

Um dono que prova ter drenado o socket pode dispensar o rearme implementando
`Bootgly\WPI\Connections\Drain`. Os transportes TCP de servidor e cliente embutidos e o relay
de WebSocket fazem isso. Um dono customizado só pode reportar `$drained = true` quando sua última
leitura esvaziou a fila do kernel num socket simples (não TLS) com buffer de leitura do stream `0`;
implementar `Drain` também o tira da conferência de bytes em buffer, então `reading()` não pode
deixar nada no buffer do PHP nem no OpenSSL. Deixar `$drained` em `false` é sempre seguro:

```php
use Bootgly\WPI\Connections\Drain;
use Bootgly\WPI\Events\Poll;

final class Reader implements Drain
{
   public private(set) bool $drained = false;

   public function reading (mixed $Socket): void
   {
      $chunk = fread($Socket, 65_536);
      // ... trata $chunk ...

      // ? Uma leitura curta num socket simples, sem buffer, esvaziou a fila do kernel
      $this->drained = is_string($chunk) && strlen($chunk) < 65_536;
   }
}

stream_set_read_buffer($Socket, 0);
$Loop->add($Socket, Poll::EVENT_READ, new Reader);
```

Dados urgentes do TCP (`MSG_OOB`) não têm suporte no `epoll`. Uma leitura para no byte urgente, então
fica curta com bytes ainda atrás dele, e o `Io\Poll` não tem um evento para essa marca. O que o peer
enviou depois do byte urgente não se perde, mas pode ser lido só com os próximos bytes que esse peer
enviar.

Esperas de leitura devem consumir o que esperam: uma Fiber que acorda, não lê nada e volta a
esperar mais de `16` vezes seguidas num stream com bytes em buffer é estacionada na prontidão de
I/O (o worker registra um log uma vez). No `epoll` ela então só acorda com novos bytes do peer ou
no seu deadline, enquanto os backends level-triggered continuam reportando os bytes em buffer.

Se algo registrar um watcher de leitura level-triggered num contexto edge-triggered, a varredura
volta: `$Loop->scanning` passa a `true` e o worker registra um aviso. Com `collectors: true`, os
servidores registram os contadores do loop como métricas (veja
[Colete métricas de transporte e de atraso do loop](/guide/observability/overview/#colete-metricas-de-transporte-e-de-atraso-do-loop)):

| Métrica | Tipo | Significado |
|---|---|---|
| `event_loop_poll_scanning` | gauge | `1` enquanto a varredura a cada espera está ligada, `0` quando limpo |
| `event_loop_poll_forced_rearms_total` | counter | Rearmes (`EPOLL_CTL_MOD`) após um despertar |
| `event_loop_poll_exemptions_total` | counter | Leituras que dispensaram o rearme via `Drain` |
| `event_loop_poll_revisits_total` | counter | Despachos de donos customizados repetidos por bytes em buffer |

## TLS, forks e descritores fechados

- **TLS.** O OpenSSL decifra um registro TLS inteiro de uma vez; uma leitura menor que um registro
  deixa bytes decifrados dentro do OpenSSL com o socket do kernel drenado, invisível para o
  `Io\Poll`. As conexões de servidor leem `Packages::READ` (64 KiB) por despertar — cobrindo um
  registro TLS completo de 16 KiB — e toda espera de leitura de Fiber (`schedule()` /
  `Readiness::read()`) traz `SSL_pending()` à tona automaticamente antes de bloquear. Donos
  persistentes customizados registrados com `add()` em streams TLS que não implementam `Drain` são
  despachados de novo enquanto o OpenSSL ainda guarda bytes decifrados; os que implementam devem
  ler registros TLS inteiros (ao menos 16 KiB por despertar) e nunca reportar uma leitura TLS como
  drenada.
- **Forks.** Um `Io\Poll\Context` pertence ao processo que o criou. Um filho criado por fork
  abandona o contexto herdado sem tocar nos watchers do pai e cria o seu próprio em `loop()`,
  `add()`, `del()`, `schedule()`, `interrupt()`, `destroy()` ou no encerramento. Nunca chame
  `fclose()` diretamente em um stream observado herdado no filho antes de interagir com o loop — o
  hook de fechamento do PHP removeria esse descritor também do contexto do pai (upstream
  `php/php-src#25611`). Da mesma forma, um callback de leitura/escrita que faz fork dentro de
  `loop()` sem se remover deve encerrar o loop (`$loop = false` / `destroy()`) ou chamar
  `exec`/`exit` no filho em vez de retornar para sockets irmãos prontos no mesmo lote de despertar.
- **Descritores fechados.** Fechar um stream observado o remove silenciosamente do kernel. Fibers
  aguardando um descritor fechado são liberadas na passada seguinte (até 64 descritores aguardados,
  ou após um pequeno cooldown limitado em conjuntos maiores); donos persistentes fechados sem
  `del()` são varridos a cada 1 024 passadas.
- **Timers e sinais.** `Poll` implementa `Repeating` (`repeat()` / `cancel()`) e `Signalling`
  (`trap()` / `untrap()`) com a mesma semântica documentada no
  [guia de Timers](/guide/timers/overview/) e em [Select](/manual/WPI/Events/Select/overview/).
  Handlers de sinal rodam de forma síncrona no loop entre callbacks; mutar ou reentrar em `Poll`
  a partir de um handler assíncrono de `pcntl_async_signals(true)` está fora do contrato de
  `Signalling`.

## Referência

`Bootgly\WPI\Events\Poll` implementa `Events`, `Loops`, `Scheduler`, `Cancelling`, `Repeating`,
`Signalling` e `Capacity`.

```php
public const float RESOLUTION = 0.001
```

Menor intervalo recorrente em segundos (`repeat()` eleva valores menores até este piso).

```php
public const float HORIZON = 1_000_000_000.0
```

Maior intervalo recorrente em segundos (~31 anos); intervalos maiores lançam
`InvalidArgumentException`.

```php
public null|Backend $Backend { get; }
```

O `Io\Poll\Backend` concreto escolhido por `Backend::Auto`, ou `null` até a primeira admissão.

```php
public int $capacity { get; }
```

Descritores que este loop pode observar ao mesmo tempo: limite soft `RLIMIT_NOFILE` menos os
descritores abertos e a reserva de contexto/aceite-e-descarte (`PHP_INT_MAX` quando `RLIMIT_NOFILE`
é ilimitado, piso `2`, ou `0` transitoriamente sob `EMFILE`). Medida na primeira leitura e mantida
em cache até renovação pós-fork ou `destroy()`.

```php
public int $parked { get; }
```

Pico de esperas agendadas (fila de tick, descritores aguardados e Fibers dormindo num `Delay`)
observado neste reactor.

```php
public bool $edge { get; }
```

Se o contexto de kernel aberto usa interesses de leitura edge-triggered (`Backend::Epoll`).

```php
public bool $scanning { get; }
```

Se a varredura de todos os watchers a cada espera do PHP 8.6 está ativa no contexto aberto:
`false` num contexto `epoll` limpo de edge, `true` quando um watcher de leitura level-triggered
entrou nele (e nos backends level com watchers de leitura).

```php
public int $rearms { get; }
```

Total de rearmes forçados (`EPOLL_CTL_MOD` com máscara inalterada) que o loop fez após despertares.

```php
public private(set) int $exemptions
```

Despachos de leitura cujo dono provou ter drenado via `Drain` e dispensaram o rearme.

```php
public private(set) int $revisits
```

Despachos de leitura de donos customizados enfileirados de novo porque ainda havia bytes em buffer.

```php
public private(set) int $wakeNS
```

Timestamp monotônico `hrtime(true)` capturado uma vez por despertar de despacho para reuso nos
callbacks quentes de leitura.

```php
public function __construct (Connections &$Connections)
```

Cria o reactor `Poll` vinculado a `$Connections`. Lança `LogicException` quando `Io\Poll\Context`
não está disponível (PHP < 8.6).

```php
public function add ($Socket, int $flag, mixed $payload): bool
```

Admite `$Socket` para `EVENT_CONNECT`, `EVENT_READ` ou `EVENT_WRITE`. Retorna `false` para flags
não suportadas (incluindo `EVENT_EXCEPT`) ou descritores recusados pelo kernel (arquivos comuns,
`php://memory`, streams fechados).

```php
public function del ($Socket, int $flag): bool
```

Remove o interesse `$flag` de `$Socket`. Remove o watcher do kernel imediatamente fora de `loop()`
(evitando manter o stream aberto), ou reconcilia antes da próxima espera dentro de `loop()`.

```php
public function loop (): void
```

Executa o reactor até `$loop` ficar `false` ou `destroy()` ser chamado. Não reentrante: chamar
`loop()` recursivamente lança `LogicException`.

```php
public function schedule (Fiber $Fiber, mixed $value = null, int $flag = self::SCHEDULE_READ): bool
```

Agenda uma Fiber suspensa para retomada por tick ou prontidão de I/O (`resource` ou `Readiness`).
Arquivos comuns, `php://temp` e `/dev/null` retomam no próximo tick; streams não observáveis
(`php://memory`, diretórios, streams fechados) são rejeitados na Fiber com `RuntimeException`.
Um `Bootgly\ACI\Events\Delay` estaciona a Fiber em um timer monotônico de disparo único e a retoma
quando o tempo passa (é com ele que `Response::sleep()` suspende); `interrupt()`, uma geração
cancelada e `destroy()` retiram o assento e o timer juntos.

```php
public function bind (Fiber $Fiber, Closure $Enter, Closure $Leave): void
```

Associa hooks de entrada/saída de segmento de execução ao redor de cada retomada de `$Fiber`.

```php
public function interrupt (Fiber $Fiber, Throwable $Throwable): bool
```

Retira uma `$Fiber` estacionada das filas de tick/I/O e lança `$Throwable` no seu ponto de
suspensão.

```php
public function defer (float|int $deadline, Closure $Callback): int
```

Registra um callback único (`float` em segundos de relógio `microtime(true)` ou `int` em
nanossegundos monotônicos `hrtime(true)`). Retorna o id do timer.

```php
public function repeat (float $interval, Closure $Callback, float $slack = 0.0): int
```

Registra um callback recorrente em grade fixa monotônica a cada `$interval` segundos (`$slack`
opcional para compartilhar despertares). Retorna o id do timer.

```php
public function cancel (int $ID): bool
```

Cancela um timer único ou recorrente registrado com `defer()` ou `repeat()`.

```php
public function trap (int $signal, Closure $Handler): void
```

Instala `$Handler` para rodar no loop entre callbacks sempre que o processo receber `$signal`.

```php
public function untrap (int $signal): bool
```

Libera `$signal` e restaura a disposição anterior.

```php
public function destroy (): void
```

Esvazia todos os conjuntos observados, solta o contexto do kernel, cancela timers, restaura sinais
capturados, para o loop e recolhe Fibers estacionadas com segurança.
