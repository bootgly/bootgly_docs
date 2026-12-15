# Poll

`Poll` é o event loop que todo worker de servidor baseado em TCP — `TCP_Server_CLI`,
`HTTP_Server_CLI` e `WS_Server_CLI` — seleciona automaticamente no **PHP 8.6+** quando a API
nativa `Io\Poll` está disponível (`epoll` no Linux, `kqueue` no BSD/macOS, `poll()` nos demais
sistemas). No PHP 8.4 e 8.5, os workers recuam automaticamente para o
[Select](/manual/WPI/Events/Select/overview/) sem nenhuma configuração.

Ele mantém os mesmos contratos do `Select` — reactor, agendador de Fibers, timers únicos e
recorrentes, sinais POSIX e capacidade de admissão — guardando os conjuntos de interesse no kernel
em vez de remontar bitmaps `fd_set` a cada passada. Cada espera escala pelos descritores **prontos**
em vez do total registrado, e nenhum teto `FD_SETSIZE` (`1 024`) limita as conexões por worker.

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
`RLIMIT_NOFILE` finito nunca prenda o listener level-triggered em um loop de `EMFILE`.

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

## TLS, forks e descritores fechados

- **TLS.** O OpenSSL decifra um registro TLS inteiro de uma vez; uma leitura menor que um registro
  deixa bytes decifrados dentro do OpenSSL com o socket do kernel drenado, invisível para o
  `Io\Poll`. As conexões de servidor leem `Packages::READ` (64 KiB) por despertar — cobrindo um
  registro TLS completo de 16 KiB — e toda espera de leitura de Fiber (`schedule()` /
  `Readiness::read()`) traz `SSL_pending()` à tona automaticamente antes de bloquear. Donos
  persistentes customizados registrados com `add()` em streams TLS também devem ler ao menos
  16 KiB por despertar.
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
