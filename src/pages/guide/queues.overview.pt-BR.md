# Filas

O Bootgly traz uma fila de jobs nativa e sem dependências em `Bootgly\ACI\Queues`. Tire trabalho
lento — e-mails, PDFs, redimensionamento de imagens, chamadas a APIs externas — de dentro da
requisição e rode depois em processos worker supervisionados em background. Três drivers
(File, Redis e o driver de teste síncrono em memória Sync), retry com backoff, um
armazenamento dead-letter e eventos de ciclo de vida já vêm embutidos. O driver File não exige
nenhuma configuração; o driver Redis fala o protocolo pelo próprio codec RESP do Bootgly (sem
dependência via Composer, com fast-path opcional por `ext-redis`).

> [!NOTE]
> Esta é a **fila de jobs sob demanda** (roda o trabalho assim que um worker estiver livre),
> distinta do **[Scheduler](/guide/scheduler/overview/)** (jobs cron por relógio). Use uma fila
> para enviar um recibo por e-mail após o checkout; use o scheduler para limpar um cache a cada
> cinco minutos.

## Escreva um handler

Um job é uma mensagem serializável: uma **class-string de handler** mais um **array de payload**.
O handler é qualquer classe que implemente `Queues\Handler`:

```php
use Bootgly\ACI\Queues\Handler;
use Bootgly\ACI\Queues\Job;

final class SendEmail implements Handler
{
   public function handle (Job $Job): void
   {
      $to = $Job->payload['to'];
      // ... envia o e-mail ...
   }
}
```

> [!IMPORTANT]
> Um job atravessa fronteiras de processo, então carrega **apenas dados serializáveis** — uma
> class-string de handler e um payload escalar/array, nunca uma Closure ou objeto vivo. (Ao
> contrário de um `Schedule\Job` agendado, que pode guardar uma Closure em memória.)

## Enfileire a partir de um request handler

Na plataforma Web, enfileire com uma chamada pela facade `Bootgly\WPI\Queues`:

```php
use Bootgly\WPI\Queues;

Queues::dispatch(SendEmail::class, ['to' => 'user@example.com']);   // fila padrão
Queues::dispatch(SendEmail::class, $payload, 'emails');             // uma fila nomeada
```

`dispatch()` constrói o `Job`, enfileira e o retorna — uma escrita local rápida (File) ou um
round-trip no Redis. Nunca bloqueia o event loop HTTP: a parte lenta roda depois, no processo
worker.

Já tem um `Job`? Empurre direto:

```php
use Bootgly\ACI\Queues\Job;

Queues::push(new Job(SendEmail::class, ['to' => '...']), 'emails');
```

Fora da plataforma Web (um script CLI, um teste), use o gerenciador `ACI\Queues` direto:

```php
use Bootgly\ACI\Queues;

$Queues = new Queues(['driver' => 'file']);
$Queues->fetch('emails')->enqueue(new Job(SendEmail::class, ['to' => '...']));
```

## Rode workers supervisionados

```bash
bootgly queue run                                              # 1 worker supervisionado na fila 'default'
bootgly queue run emails --workers=4 --memory=128M             # 4 workers, recicla limpo em 128M
bootgly queue run emails --workers=4 --stop-when-empty         # drena e sai com 0 (batch / CI)
bootgly queue run emails --drain=30 --sleep=0.1                # timeout de drain e intervalo ocioso
bootgly queue list                                             # lista as filas conhecidas e contagens
```

`queue run` hospeda seus processos worker sob [`ACI\Process\Supervisor`](/guide/workers/overview/)
(com cada worker rodando sobre o loop portável `ACI\Events\Watcher` — zero polling com
`usleep()` e zero dependência de `WPI`):

- **Recuperação de crash**: se um worker morrer no meio de um job (erro fatal, `SIGKILL`, OOM),
  o supervisor refaz o fork do slot com backoff exponencial, e o reaper de *visibility timeout*
  devolve o job reservado expirado para pronto preservando a entrega *at-least-once*.
- **Reciclagem por memória (`--memory=SIZE`)**: interpretado com `Bytes::parse()` (`128M`,
  `512MB`, `1G`, idêntico a `maxMemory` dos servidores). Ao ultrapassar o teto de memória real
  após concluir o job atual, o worker encerra de forma limpa com código `75`
  (`Supervisor::RECYCLE`) e é substituído imediatamente sem backoff de crash.
- **Graceful drain (`--drain=SECONDS`)**: em `SIGTERM`/`SIGINT`/`SIGQUIT`, cada worker conclui
  o job em voo, mantém o restante na fila intacto e sai com `0`; workers presos além do prazo
  são escalados para `SIGKILL`.
- **Encerramento em fila vazia (`--stop-when-empty`)**: workers saem com `0` quando não há job
  devido e não são reforkados, permitindo execuções em batch e CI encerrarem de forma limpa.
- **Segurança pós-fork**: cada worker cria sua própria instância de `Queues` / `Driver` após o
  `pcntl_fork()`, garantindo que sockets Redis nunca sejam compartilhados entre workers.

| Opção | Padrão | Descrição |
|---|---|---|
| `--workers=N` | `1` | Número de processos worker supervisionados (`>= 1`) |
| `--memory=SIZE` | `0` (desligado) | Teto de memória real por worker (`Bytes::parse()`, ex.: `128M`, `512MB`, `1G`) |
| `--stop-when-empty` | desligado | Encerra de forma limpa com código `0` assim que não houver job devido |
| `--drain=SECONDS` | `30` | Timeout de *graceful drain* em segundos antes de `SIGKILL` |
| `--sleep=SECONDS` | `0.1` | Intervalo de poll ocioso em segundos no loop `Watcher` |

## Configure tentativas, backoff e drivers

Um `queues.php` opcional na raiz do projeto retorna um array de config (o worker o lê; sem ele,
rodam padrões sensatos):

```php
// queues.php
use Bootgly\ACI\Queues\Backoffs;

return [
   'driver'     => 'file',                 // 'file' (padrão), 'redis' ou 'sync' (testes)
   'attempts'   => 3,                      // tentativas antes de um job virar dead-letter
   'backoff'    => Backoffs::Exponential,  // Fixed | Linear | Exponential
   'base'       => 10,                     // base do backoff, em segundos
   'visibility' => 60,                     // um job reservado volta a pronto após N s se o worker morrer

   // Driver Redis:
   'host' => '127.0.0.1', 'port' => 6379,
];
```

Os timestamps dos jobs — quando um job fica disponível, e quando um liberado volta a ser devido —
são lidos da opção `clock`, um [`Clock`](/manual/ABI/Clock/overview/) (o do sistema por padrão). Em
um teste, passe `Bootgly\ACI\Tests\Doubles\Fake\Clock` e mova o tempo à mão em vez de dormir:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Tests\Doubles\Fake\Clock;

$Clock = new Clock(1_000_000);
$Queue = new Queues(['clock' => $Clock])->fetch('default');

$Queue->release($Job, 50); // devido em 50 s
$Clock->advance(50);
$Queue->reserve();         // o job de novo
```

Uma closure em `clock` que retorna um timestamp Unix ainda funciona, mas está depreciada desde a
1.1.0 e é removida na 2.0.0.

`persistent => true` reaproveita um socket ao longo do processo, e só é honrado quando a sessão
da conexão é a padrão do servidor — sem `database`, sem `password`, sem TLS. O PHP indexa o pool
de streams persistentes só por `tcp://host:port`, então uma conexão que precisa de sessão própria
a carregaria para todos os outros clientes daquele endpoint — um `SELECT` moveria o banco de
todo mundo. Pedir os dois não é erro; a conexão apenas abre o próprio socket.

Atraso do backoff para a tentativa número *n* (com `base` = 10s):

| Política | Atraso | Exemplo (n = 1, 2, 3) |
|---|---|---|
| `Fixed` | `base` | 10, 10, 10 |
| `Linear` | `base × n` | 10, 20, 30 |
| `Exponential` | `base × 2^(n-1)` | 10, 20, 40 |

## Atrase um job

Defina uma disponibilidade futura antes de enfileirar — o job fica invisível até lá:

```php
$Job = new Job(SendEmail::class, ['to' => '...']);
$Job->postpone(time() + 300);   // fica devido em 5 minutos
Queues::push($Job, 'emails');
```

## Drivers

| Driver | Setup | Escopo | Melhor para |
|---|---|---|---|
| **File** (padrão) | nenhum | um host | sem config, host único; reivindicação por rename atômico em `storage/queues/<name>/` |
| **Redis** | um servidor Redis | cross-host | muitos workers / hosts; reivindicação `ZADD`/`ZREM`, `O(log N)` por op, um round-trip |
| **Sync** | nenhum | em processo | testes e verificação local; executa jobs sincronamente dentro de `enqueue()` sem disco nem Redis |

### Teste sincronamente sem processo worker

Selecione `'driver' => 'sync'` nos testes para rodar cada job enfileirado sincronamente em
memória com a mesma semântica de retry, dead-letter e eventos (`Dispatch` → `Failed` /
`Processed`) do `Worker`:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Queues\Drivers\Sync;
use Bootgly\ACI\Queues\Job;

$Queues = new Queues(['driver' => 'sync', 'attempts' => 2]);
$Queues->fetch('emails')->enqueue(new Job(SendEmail::class, ['to' => 'test@example.com']));

/** @var Sync $Driver */
$Driver = $Queues->Drivers->fetch();
$processed = $Driver->Processed['emails'] ?? []; // jobs concluídos
$failed = $Driver->Failed['emails'] ?? [];       // jobs em dead-letter após esgotar tentativas
```

O driver `Sync` é registrado pelo mesmo seam `Drivers` (`'sync'`) e nunca propaga exceções
de handler para fora de `enqueue()` — jobs esgotados vão para `$Driver->Failed` e são
anunciados via `Events::Failed` com `$willRetry === false`.

O driver File varre o diretório de prontos a cada reserve (`O(N·log N)`), o que serve para
backlogs modestos; prefira **Redis** quando uma fila acumula um backlog grande ou os workers
estão em hosts diferentes.

O driver File escreve cada job de forma atômica (um worker vê o job inteiro ou não o vê) mas não
o sincroniza com o disco: uma queda de energia ou uma falha do kernel pode perder os jobs escritos
logo antes dela — inclusive um job liberado ou recuperado logo antes, que pode voltar como um
arquivo vazio que a fila pula. Prefira **Redis** (com persistência) quando todo job precisa
sobreviver à máquina.

## Eventos de ciclo de vida

A fila emite eventos de domínio pelo barramento de eventos da ABI (`Bootgly\ABI\Events\Emitter`).
Os listeners são opt-in e não custam nada quando nenhum está anexado (guarda `check()` de
zero-alocação):

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ACI\Queues\Events;

Emitter::$Instance->listen(Events::Dispatch,  function (Emission $E) {
   [$queue, $Job] = $E->payload;
});
Emitter::$Instance->listen(Events::Processed, function (Emission $E) {
   [$Job, $durationMs] = $E->payload;
});
Emitter::$Instance->listen(Events::Failed,    function (Emission $E) {
   [$Job, $Throwable, $willRetry] = $E->payload;
});
```

| Evento | Quando | Payload |
|---|---|---|
| `Dispatch` | um job foi armazenado (ou antes da execução síncrona) | `$queue`, `Job` |
| `Processed` | um job rodou com sucesso | `Job`, `$durationMs` (float) |
| `Failed` | um job lançou exceção | `Job`, `Throwable`, `$willRetry` (bool) |

`Queues\Events` implementa `Observing`: um listener que lança exceção é reportado via
`Throwables::notify()` e nunca interrompe nem reexecuta um job concluído. Veja o guia de
**[Eventos](/guide/events/overview/)** para a API completa do barramento.

## Segurança

O armazenamento de jobs é uma **fronteira de confiança**: só a sua aplicação deve conseguir
escrever em `storage/queues/` ou no servidor Redis — proteja-os com permissões de sistema de
arquivos e de rede. Como defesa em profundidade, os drivers desserializam os jobs armazenados com
`allowed_classes` restrito a `Job` (assim um payload adulterado nunca dispara um gadget de
object-injection), e o worker se recusa a instanciar um handler que não seja um `Queues\Handler`
declarado.

Um dump de debug da configuração de filas mascara a senha do Redis, e o comando `AUTH` nunca
aparece como argumento de stack trace. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

## Referência

- **Gerenciador** — `Bootgly\ACI\Queues`: `fetch(string $name = 'default'): Queue`. Guarda o
  `Config` e o registro de `Drivers`.
- **Queue** — `Queues\Queue`: `enqueue(Job)`, `reserve(): null|Job`, `complete(Job)`,
  `release(Job, int $delay = 0)`, `bury(Job)`, `recover(): int`, `count(): int`, `clear()`.
- **Job** — `Queues\Job(class-string $Handler, array $payload = [])`: somente-leitura `$Handler`,
  `$payload`, `$attempts`, `$available`, `$id`; `attempt()`, `postpone(int $timestamp)`.
- **Handler** — `Queues\Handler`: `handle(Job $Job): void`.
- **Worker** — `Queues\Worker(Queue, Config)`: `tick(): bool` (processa um job),
  `run(float $sleep = 0.1, float $recover = 10.0, int|string $memory = 0, bool $stopWhenEmpty = false, null|Watcher $Loop = null): int`
  (loop de consumo de longa duração sobre `ACI\Events\Watcher`, retornando `0` ou
  `Supervisor::RECYCLE`) e `stop(): void`. Conduzido sob `ACI\Process\Supervisor` pelo
  `QueueCommand` (`bootgly queue run|list`).
- **Drivers** — registro `Queues\Drivers` (`'file'`, `'redis'`, `'sync'`);
  `register(name, class)` pluga um driver custom. Todos implementam `Queues\Driver`.
- **Enums** — `Queues\Backoffs` (`Fixed`, `Linear`, `Exponential`) e `Queues\Events`
  (`Dispatch`, `Processed`, `Failed`, implementando `Observing`).
- **Adaptador WPI** — a facade `Bootgly\WPI\Queues` (`dispatch()`, `push()`, `boot()`) sobre
  `WPI\Queues\Messenger`.
- **Camadas** — `ACI\Queues` depende apenas da `ABI` e de raízes `ACI` anteriores (`Events`,
  `Process`); o worker CLI e o adaptador `WPI\Queues` o consomem — zero dependência `ACI → WPI`.

## Próximas referências

- **[Workers em Background](/guide/workers/overview/)** - loop portável `Watcher`, `Process\Supervisor` e verbos de ciclo de vida de processo.
- **[Scheduler](/guide/scheduler/overview/)** - rode jobs cron por relógio com um comando worker.
- **[Eventos](/guide/events/overview/)** - a API completa do barramento de eventos (`Emission`, prioridades).
- **[Cache](/guide/cache/overview/)** - cache File/APCu/Shared/Redis sobre o mesmo codec RESP.
