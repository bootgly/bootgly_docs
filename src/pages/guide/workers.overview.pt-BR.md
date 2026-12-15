# Workers em Background

O Bootgly fornece duas primitivas na camada `ACI` para trabalho de longa duração fora da
camada Web (`WPI`): um **loop portável de worker** (`Bootgly\ACI\Events\Watcher`) construído
sobre [`ABI\Events\Selector`](/manual/ABI/Events/Selector/overview/), e um **supervisor de
processos** (`Bootgly\ACI\Process\Supervisor`) acompanhado das operações consolidadas de ciclo
de vida em `Bootgly\ACI\Process`.

Nenhum deles depende de `WPI`, então comandos CLI, consumidores de fila, schedulers e scripts
de worker compartilham um único event loop e um único motor de supervisão.

## Rode um loop portável (`Watcher`)

Use `Watcher` sempre que um processo CLI precisar de timers, prontidão de streams, sinais
POSIX síncronos ou Fibers sem subir um servidor TCP/HTTP:

```php
use Bootgly\ACI\Events\Scheduler;
use Bootgly\ACI\Events\Watcher;

$Watcher = new Watcher();

$Watcher->trap(SIGTERM, static function () use ($Watcher): void {
   $Watcher->destroy();
});

$Watcher->repeat(5.0, static function (int $due): void {
   // roda em uma grade monotônica fixa a cada 5 segundos
});

$Watcher->add($pipe, Scheduler::SCHEDULE_READ, static function ($Stream) use ($Watcher): void {
   $chunk = fread($Stream, 4096);
   if ($chunk === '' || $chunk === false) {
      $Watcher->del($Stream, Scheduler::SCHEDULE_READ);
   }
});

$Watcher->loop();
```

`Watcher` implementa `Loops`, `Scheduler`, `Repeating` e `Signalling`:

- **Sem busy-wait**: `Selector::wait()` dorme até o próximo deadline de timer, prontidão de
  stream ou interrupção por sinal (limitado a 250 ms enquanto há sinais capturados para que um
  sinal que chegue logo antes de `wait()` nunca trave indefinidamente).
- **Sinais síncronos**: handlers de sinal rodam nos limites de passada (`pcntl_signal_dispatch()`),
  nunca no meio de um callback, e `untrap()` / `destroy()` restauram as disposições anteriores.
- **Observabilidade de lag**: como `Watcher` implementa `Repeating`, você pode anexar
  `Bootgly\ACI\Observability\Probes\Lag` diretamente para medir atrasos no loop do worker.
- **Testes determinísticos**: passe `Bootgly\ACI\Tests\Doubles\Fake\Clock` em `new Watcher($Clock)`
  para dirigir timers de forma determinística — avance o relógio antes de chamar `loop()` ou de
  dentro dos callbacks para que deadlines vencidos disparem imediatamente sem espera real
  (`Selector::wait()` dorme em tempo real para qualquer deadline futuro).

### Fazer uma Fiber dormir sem bloquear o loop

Uma Fiber agendada pelo loop pode pausar suspendendo com um `Bootgly\ACI\Events\Delay`: ela
estaciona em um timer monotônico de disparo único, contado no relógio do próprio `Watcher`, e
retoma quando esse timer dispara — todos os outros timers, streams e Fibers seguem rodando
enquanto isso:

```php
use Bootgly\ACI\Events\Delay;

$Poller = new Fiber(static function (): void {
   for ($attempt = 1; $attempt <= 3; $attempt++) {
      // ... tenta algo e então recua sem bloquear o loop
      Fiber::suspend(new Delay(0.5 * $attempt));
   }
});
$Watcher->schedule($Poller, $Poller->start());
```

`interrupt()` alcança na hora uma Fiber que dorme (o timer dela é cancelado junto), e `destroy()`
libera quem dorme só pelos blocos `finally`. Um `Delay` recusa um número de segundos negativo,
`NAN` ou infinito com uma `InvalidArgumentException`.

## Supervisione um pool de workers (`Supervisor`)

`Supervisor` faz fork de um pool fixo de slots e roda seu próprio loop `Watcher` para fazer
reap em `SIGCHLD`, refork de slots que caíram com backoff exponencial, reciclagem limpa no
código de saída `75` (`Supervisor::RECYCLE`) e *graceful drain* em `SIGTERM`/`SIGINT`/`SIGQUIT`:

```php
use Bootgly\ACI\Events\Watcher;
use Bootgly\ACI\Process\Supervisor;
use Bootgly\ACI\Process\Supervisor\Restarts;

$Supervisor = new Supervisor(
   workers: 4,
   Restarts: Restarts::Failure,
   backoff: 0.25,
   backoffCap: 30.0,
   stability: 5.0,
   maxRestarts: 0,
   drain: 30.0
);

$ok = $Supervisor->run(static function (int $index): int {
   $Loop = new Watcher();
   $Loop->trap(SIGTERM, static function () use ($Loop): void {
      $Loop->destroy();
   });

   $Loop->repeat(1.0, static function () use ($index): void {
      // trabalho periódico para o slot $index
   });

   $Loop->loop();

   return 0;
});
```

Como o `Supervisor` classifica cada saída de worker:

| Saída do worker | Sob `Restarts::Failure` (padrão) | Backoff |
|---|---|---|
| `0` | Slot concluído de forma limpa — não reforka | nenhum |
| `75` (`Supervisor::RECYCLE`) | Reciclagem voluntária (ex.: teto de memória) — reforka imediatamente, zera a sequência | nenhum |
| Não-zero / sinal | Crash — reforka após backoff exponencial (`backoff * 2^(streak-1)`, limitado a `backoffCap`) | exponencial |

Um worker que sobrevive pelo menos `$stability` segundos zera o contador de crashes do seu
slot. Se `$maxRestarts > 0` e um slot ultrapassa esse limite consecutivo, o slot para de ser
reforkado (`$Supervisor->exhausted[$index] = true`) e `run()` retorna `false`.

Quando `SIGTERM`, `SIGINT` ou `SIGQUIT` chegam (ou `$Supervisor->stop()` é chamado), timers de
backoff pendentes são cancelados, o sinal de parada é encaminhado a todos os filhos vivos e o
supervisor aguarda até `$drain` segundos para que concluam o trabalho em voo antes de escalar
remanescentes para `SIGKILL`.

## Consolide daemon, queda de privilégios e liveness (`Process`)

`Bootgly\ACI\Process` expõe três operações canônicas de ciclo de vida compartilhadas por todo
o framework:

### Checar liveness de processo — `Process::check()`

```php
use Bootgly\ACI\Process;

if (Process::check($pid)) {
   // processo existe (inclusive pertencente a outro usuário retornando EPERM)
}

if (Process::check($pgid, group: true)) {
   // grupo de processos -$pgid está ativo
}
```

PIDs não-positivos sempre retornam `false`. No Linux, PIDs individuais em estado zumbi (`Z`)
ou morto (`X`) ainda não coletados são reportados como inativos.

### Queda de privilégios fail-closed — `$Process->demote()`

```php
use Bootgly\ACI\Process;

$Process = new Process('my-worker');
$Process->demote('www-data', group: 'www-data', own: true);
```

`demote()` é idempotente quando o processo já roda com o UID/GID alvo. Caso contrário exige
root, transfere opcionalmente a posse de `Process\State` enquanto ainda privilegiado
(`own: true`), executa `posix_setgid()` → `posix_initgroups()` → `posix_setuid()`, e verifica
UID/GID real e efetivo ao final — lançando `RuntimeException` em qualquer falha em vez de
continuar silenciosamente como root.

### Daemonizar com handshake de prontidão — `$Process->daemonize()`

```php
use Bootgly\ACI\Process;

$Process = new Process('my-worker');
$daemonPID = $Process->daemonize(directory: '/', umask: 0022, detach: true, timeout: 10.0);

if ($daemonPID > 0) {
   // processo launcher: daemon confirmou prontidão
   echo "Daemon iniciado (PID {$daemonPID})\n";
   exit(0);
}

// filho daemon: líder de sessão, STDIN/STDOUT/STDERR redirecionados para /dev/null
// ... inicializa recursos ...
$Process->announce(); // acorda o launcher (ou passe uma mensagem de falha para abortar)
```

Com `$timeout > 0.0`, o launcher aguarda sobre `ABI\Events\Selector` até o daemon chamar
`$Process->announce()`. Se o daemon reportar falha (`$Process->announce('porta em uso')`) ou
estourar o tempo, o launcher encerra e faz reap da linhagem e lança `RuntimeException`.

## Referência

### `Bootgly\ACI\Events\Watcher`

Implementa `Events`, `Loops`, `Scheduler`, `Repeating` e `Signalling`.

```php
public function __construct (null|Clock $Clock = null)
```

Cria um loop portável de worker sobre `ABI\Events\Selector` e `$Clock` (`Clock` do sistema por padrão).

```php
public function add ($Socket, int $flag, $payload): bool
```

Observa um stream selecionável para `Scheduler::SCHEDULE_READ` ou `Scheduler::SCHEDULE_WRITE`, chamando um `Closure(resource):void` quando pronto.

```php
public function del ($Socket, int $flag): bool
```

Remove o callback de observação do stream para o interesse informado (`SCHEDULE_READ` ou `SCHEDULE_WRITE`).

```php
public function defer (float|int $deadline, Closure $Callback): int
```

Agenda um callback único em um deadline de relógio de parede (`float` segundos) ou monotônico (`int` nanossegundos).

```php
public function repeat (float $interval, Closure $Callback, float $slack = 0.0): int
```

Agenda um callback recorrente em grade monotônica fixa recebendo o instante devido em nanossegundos; retorna um ID cancelável via `cancel()`.

```php
public function cancel (int $ID): bool
```

Cancela um timer único (`defer()`) ou recorrente (`repeat()`).

```php
public function trap (int $signal, Closure $Handler): void
```

Instala um handler de sinal síncrono no loop (exclusivo por sinal no processo).

```php
public function untrap (int $signal): bool
```

Libera um sinal capturado e restaura sua disposição anterior.

```php
public function schedule (Fiber $Fiber, mixed $value = null, int $flag = self::SCHEDULE_READ): bool
```

Agenda uma `Fiber` suspensa para retomada por tick, por prontidão de stream/`Readiness` ou por
timer de um `Delay`.

```php
public function interrupt (Fiber $Fiber, Throwable $Throwable): bool
```

Entrega uma `Throwable` no ponto de suspensão de uma `Fiber` estacionada.

```php
public function loop (): void
```

Executa o event loop até `destroy()` ser chamado ou não restar nada para aguardar.

```php
public function destroy (): void
```

Para o loop, limpa streams/timers/Fibers e restaura todas as disposições de sinal capturadas.

### `Bootgly\ACI\Process\Supervisor`

Constante: `Supervisor::RECYCLE = 75`. Enum: `Bootgly\ACI\Process\Supervisor\Restarts` (`Always`, `Failure`, `Never`).

```php
public function __construct (
   int $workers = 1,
   Restarts $Restarts = Restarts::Failure,
   float $backoff = 0.25,
   float $backoffCap = 30.0,
   float $stability = 5.0,
   int $maxRestarts = 0,
   float $drain = 30.0,
   int $signal = SIGTERM,
   null|Clock $Clock = null,
   null|Logger $Logger = null
)
```

Configura o pool de workers, política de reinício, limites de backoff, janela de estabilidade (`0.0` desativa o reset da sequência de crashes), timeout de drain (`<= Watcher::HORIZON`), sinal de parada e `Clock`/`Logger` opcionais.

```php
public function run (Closure $Worker): bool
```

Faz fork de `$workers` slots executando `Closure(int $index): (int|void)` e supervisiona até todos concluírem, o drain terminar ou `$maxRestarts` se esgotar.

```php
public function stop (null|int $signal = null): void
```

Inicia *graceful drain*: cancela reforks pendentes, encaminha o sinal de parada aos filhos vivos e escala remanescentes para `SIGKILL` após `$drain`.

### Verbos de ciclo de vida em `Bootgly\ACI\Process`

```php
public static function check (int $PID, bool $group = false): bool
```

Verifica se um PID (ou grupo de processos `-$PID` quando `$group` é true) está vivo, respeitando `EPERM` e tratando zumbis no Linux como inativos.

```php
public function demote (string $user, null|string $group = null, bool $own = false): void
```

Transição de privilégios *fail-closed* (`setgid` → `initgroups` → `setuid`) com pós-verificação e transferência opcional via `State::own()`.

```php
public function daemonize (
   null|string $directory = null,
   null|int $umask = 0022,
   bool $detach = true,
   float $timeout = 0.0
): int
```

Daemonização em fork único (`setsid`, `claim()`, `umask`/`chdir` opcionais, detach de FDs para `/dev/null` e handshake de prontidão opcional). Retorna o PID do daemon no launcher e `0` no processo daemon.

```php
public function announce (string $fault = ''): bool
```

Confirma prontidão do daemon (`''`) ou reporta uma falha de inicialização ao launcher aguardando `daemonize(timeout: ...)`.

## Próximas referências

- **[Filas](/guide/queues/overview/)** — rode workers de fila supervisionados com `--workers`, `--memory` e `--stop-when-empty`.
- **[Scheduler](/guide/scheduler/overview/)** — jobs cron alinhados ao minuto rodando sobre `Watcher`.
- **[Selector](/manual/ABI/Events/Selector/overview/)** — a primitiva de prontidão da ABI usada pelo `Watcher`.
