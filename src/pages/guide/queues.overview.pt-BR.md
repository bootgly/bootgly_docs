# Filas

O Bootgly traz uma fila de jobs nativa e sem dependências em `Bootgly\ACI\Queues`. Tire trabalho
lento — e-mails, PDFs, redimensionamento de imagens, chamadas a APIs externas — de dentro da
requisição e rode depois em processos worker supervisionados em background. Quatro drivers
(File, Database para PostgreSQL/MySQL/SQLite, Redis e o driver de teste síncrono em memória Sync),
renovação cooperativa de lease, drenagem em processo para testes, retry com backoff, um
armazenamento dead-letter e eventos de ciclo de vida já vêm embutidos. O driver File não exige
nenhuma configuração; o driver Database usa seu banco SQL existente sem Redis; o driver Redis fala
o protocolo pelo próprio codec RESP do Bootgly (sem dependência via Composer, com fast-path
opcional por `ext-redis`).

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
> Um job atravessa fronteiras de processo, então carrega **apenas escalares, `null` e arrays** —
> uma class-string de handler e um payload escalar/array, nunca uma Closure, enum ou objeto
> (`Job::__construct()` recusa objetos e enums com `InvalidArgumentException`). Ao contrário de um
> `Schedule\Job` agendado, que pode guardar uma Closure em memória.

### Renovando o lease em handlers longos :version="v1.6.0";

Como um handler bloqueante pausa o loop do worker enquanto executa, chame `$Job->renew()` entre
etapas de um job demorado para estender sua reserva antes que `visibility` expire:

```php
use Bootgly\ACI\Queues\Handler;
use Bootgly\ACI\Queues\Job;

final class ImportReport implements Handler
{
   public function handle (Job $Job): void
   {
      foreach ($Job->payload['chunks'] as $chunk) {
         // ... processa o bloco ...
         if ($Job->renew() === false) {
            // Lease já foi perdido e retomado por outro worker; pare cedo
            return;
         }
      }
   }
}
```

O `Worker` vincula `$Job->renew()` antes de chamar `handle()` e o desvincula no `finally` (e
`Job::__serialize()` nunca serializa a closure de renovação). `false` significa **apenas** que o
lease foi perdido: `Database` estende `reserved_until` cercado pelo token de reivindicação, `Sync`
sempre responde `true`, e drivers sem suporte a renovação (`File`, `Redis`) lançam
`RuntimeException`.

## Enfileire a partir de um request handler

Na plataforma Web, enfileire com uma chamada pela facade `Bootgly\WPI\Queues`:

```php
use Bootgly\WPI\Queues;

Queues::dispatch(SendEmail::class, ['to' => 'user@example.com']);   // fila padrão
Queues::dispatch(SendEmail::class, $payload, 'emails');             // uma fila nomeada
```

`dispatch()` constrói o `Job`, enfileira e o retorna — uma escrita local rápida (File) ou um
round-trip no Redis. Nunca bloqueia o event loop HTTP: a parte lenta roda depois, no processo
worker. Se o driver subjacente falhar ao enfileirar (`enqueue()` retornar `false`), tanto
`WPI\Queues::dispatch()` quanto `WPI\Services\Mail::dispatch()` lançam `RuntimeException` em vez de
devolver silenciosamente um `Job` não enfileirado (`Queues::push(): bool` permanece inalterado).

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

Para um projeto, enderece-o pelo nome — o comando **monta** o ambiente do projeto
(`BOOTGLY_PROJECT`, `Bootgly\ABI\Context`, configs, catálogos de i18n, autoloader do Composer) sem
executar seu closure de boot, de modo que o servidor de um projeto WPI nunca é iniciado. Ele lê
exclusivamente `<projeto>/queues.php` (sem vazamento do diretório atual nem da raiz do kit) e
registra uma instância qualificada por PID acessível por `show`, `stop <PID>` e
[`logs`](/guide/logs/overview/):

```bash
bootgly project App queue run                                      # 1 worker supervisionado na fila 'default'
bootgly project App queue run emails --workers=4 --memory=128M     # 4 workers, recicla limpo em 128M
bootgly project App queue run emails --workers=4 --stop-when-empty # drena e sai com 0 (batch / CI)
bootgly project App queue run emails --drain=30 --sleep=0.1        # timeout de drain e intervalo ocioso
bootgly project App queue list                                     # lista as filas conhecidas e contagens
```

Quando `<projeto>/queues.php` existe, [`bootgly project <Name> startup`](/manual/Bootgly/essential/projects/overview/#project-startup)
gera automaticamente uma unit systemd dedicada `bootgly-<Project>.queue.service` junto às units de
servidor e scheduler. `bootgly project <Name> reload` envia sinal apenas para servidores e workers
do scheduler, sem sinalizar supervisores de fila — pare e inicie (ou reinicie) o worker de fila
explicitamente ao publicar código novo de handlers.

Filas standalone ou na raiz do kit continuam funcionando na forma direta:

```bash
bootgly queue run [queue] [--workers=N] [--memory=SIZE] [--stop-when-empty] [--drain=SECONDS] [--sleep=SECONDS]
bootgly queue list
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
   'driver'     => 'file',                 // 'file' (padrão), 'database', 'redis' ou 'sync' (testes)
   'durable'    => false,                  // Driver File: true aplica fsync nos arquivos de job e diretórios pai
   'attempts'   => 3,                      // tentativas antes de um job virar dead-letter
   'backoff'    => Backoffs::Exponential,  // Fixed | Linear | Exponential
   'base'       => 10,                     // base do backoff, em segundos
   'visibility' => 60,                     // um job reservado volta a pronto após N s se o worker morrer

   // Driver Database (gere a tabela com `bootgly project <Name> migrate create --template=queues`):
   // 'driver'  => 'database',
   // 'dialect' => $Database->SQLConfig->driver, // 'pgsql', 'mysql' ou 'sqlite'
   // 'table'   => 'bootgly_jobs',               // nome padrão da tabela
   // 'runner'  => $Database->pin(),             // runner fixado em conexão única no primário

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
| **File** (padrão) | nenhum | um host | sem config, host único; reivindicação por rename atômico em `projects/<Name>/storage/queues/<name>/` (ou `storage/queues/<name>/` desmontado) |
| **Database** | migration SQL (`--template=queues`) | cross-host (PG/MySQL) ou um host (SQLite) | deploys multi-container compartilhando PostgreSQL, MySQL (5.7 / 8.0 / 8.4) ou SQLite sem Redis; reservas cercadas por token e `$Job->renew()` |
| **Redis** | um servidor Redis | cross-host | workers multi-host de alta vazão; transições atômicas em Lua (`EVAL`) indexadas por token único `<seq>:<id>` em `<scope>:queue:<name>` |
| **Sync** | nenhum | em processo | testes e verificação local; executa jobs sincronamente dentro de `enqueue()` sem disco, SQL nem Redis |

### Configuração do driver Database :version="v1.6.0";

Gere a migration portável `bootgly_jobs` (funciona igual no PostgreSQL, MySQL e SQLite) e
aplique-a:

```bash
bootgly project App migrate create --template=queues
bootgly project App migrate up
```

Depois configure `<projeto>/queues.php` com um runner fixado no primário via
[`SQL::pin()`](/manual/ADI/Databases/SQL/overview/#referência):

```php
// queues.php
use Bootgly\ADI\Databases\SQL;
use Bootgly\API\Environment\Configs\DatabaseConfig;

$Database = new SQL(new DatabaseConfig(BOOTGLY_PROJECT->Configs->get('database'))->configure());

return [
   'driver'     => 'database',
   'dialect'    => $Database->SQLConfig->driver, // 'pgsql', 'mysql' ou 'sqlite'
   'table'      => 'bootgly_jobs',
   'visibility' => 60,
   'runner'     => $Database->pin(),
];
```

- **Reivindicação atômica por engine**: o PostgreSQL reivindica em um único
  `UPDATE … FOR UPDATE SKIP LOCKED … RETURNING`; o MySQL marca com
  `UPDATE … ORDER BY available_at ASC, id ASC LIMIT 1` (compatível com MySQL 5.7, 8.0 e 8.4 sem
  exigir `SKIP LOCKED`) e lê pelo token único de reivindicação; o SQLite marca com
  `UPDATE … WHERE id = (SELECT … LIMIT 1) AND status = 'ready'` e lê pelo token (nunca usando
  `RETURNING`). Deadlocks transitórios, lock-wait timeouts e erros de SQLite ocupado são
  retentados até um limite e depois lidos como fila ociosa em vez de derrubar o worker.
- **Leases cercados por objeto**: `complete()`, `release()`, `bury()` e `renew()` são cercados
  pelo token por reivindicação guardado em um `WeakMap` indexado pelo objeto `Job` exato retornado
  por `reserve()` — um job retomado nunca herda o token do novo detentor. No MySQL, um `renew()`
  que retorna `0` linhas alteradas (ex.: renovado duas vezes no mesmo segundo) confirma com um
  `SELECT` antes de responder `false`.
- **Sincronização de relógio**: todos os timestamps de disponibilidade e visibilidade vêm de
  `Config::$Clock->time`, nunca do `now()` do banco. Mantenha os relógios dos hosts dos workers
  sincronizados (ex.: NTP/chrony) para que o desvio fique bem abaixo de `Config::$visibility`; um
  worker com relógio adiantado em mais de `visibility` pode recuperar um job ainda ativo cedo demais.
- **Payloads seguros para binários**: os payloads são armazenados como `Job` serializados em
  base64, então strings com bytes NUL (`"\0"`) ou bytes binários/UTF-8 inválidos fazem round-trip
  intactos nas três engines.
- **Listagem de filas (`bootgly queue list`)**: `Driver::list()` enumera as filas do backend ativo
  — subdiretórios no `File`, `SELECT DISTINCT queue` (filtrado por `prefix`) no `Database` e nomes
  em memória no `Sync`. Drivers que não conseguem enumerar filas (`Redis`) retornam `null`, e
  `bootgly queue list` informa isso em vez de imprimir `"No queues found."`.

### Isolamento por projeto

Quando um projeto está montado (`Project::mount()`), o armazenamento de filas é isolado
automaticamente por meio de `Bootgly\ABI\Context` — dois projetos no mesmo kit usando o mesmo nome
de fila (ex.: `default`) nunca compartilham jobs:

- **Driver File** — resolve o `path` padrão para `projects/<Name>/storage/queues/<name>/{ready,reserved,failed}/`
  (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/queues/<name>/...` quando desmontado).
- **Driver Database** — qualifica o `prefix` padrão por meio de `Context::qualify()` (`<scope>:`)
  e isola cada linha e consulta `list()` por `"{$prefix}{$queue}"`, permitindo que vários projetos
  compartilhem com segurança a mesma tabela `bootgly_jobs`.
- **Driver Redis** — qualifica o `prefix` padrão por meio de `Context::qualify()` (`<scope>:`),
  produzindo as chaves `<scope>:queue:<name>` (além de `:reserved`, `:payloads`, `:seq` e `:failed`)
  para que vários projetos compartilhem com segurança a mesma instância e banco lógico do Redis.

### Garantias de ordenação FIFO

Com um **único worker** em uma fila, tanto o driver File quanto o Redis garantem **ordenação FIFO
estrita** — inclusive em rajadas de jobs enfileirados dentro do mesmo segundo:

- **File** nomeia cada job como `<available-ts>-<16-hex-monotonic-seq>-<id>.job` (combinando
  `hrtime(true)` com uma guarda monotônica local ao processo para que a ordem léxica da varredura
  coincida com a ordem de enfileiramento; arquivos legados `<available-ts>-<id>.job` continuam
  legíveis e reivindicáveis).
- **Redis** gera uma sequência atômica por fila via `INCR <key>:seq`, armazena os payloads no hash
  `<key>:payloads` indexado por um token único de reivindicação `<20-digit-seq>:<id>` e indexa as
  entradas prontas e reservadas pelo mesmo token nos sorted sets. Jobs legados pré-v1.5.0 gravados
  como payloads serializados diretamente nos sorted sets do Redis são detectados no `reserve()` e
  atualizados atomicamente via Lua (`EVAL`) para tokens `<seq>:<id>` e entradas em `:payloads`.

**Limites da ordenação:** FIFO estrito vale para um **único worker** consumindo jobs devidos.
**Não há garantia de ordenação global** com múltiplos workers concorrentes (`--workers > 1` ou
workers em múltiplos hosts, onde os jobs executam em paralelo) nem entre retentativas atrasadas e
recuperações por *visibility timeout* (um job liberado ou recuperado recebe um novo timestamp de
disponibilidade e um novo número de sequência).

### Durabilidade e confiabilidade fail-loud

- **Escritas crash-safe no File (`'durable' => true`)**: por padrão (`'durable' => false`), o
  driver File escreve cada job de forma atômica (arquivo temporário + rename via
  `FSFile->replace()`, garantindo que o worker veja o job inteiro ou não o veja) sem `fsync` para
  maior vazão. Defina `'durable' => true` em `Queues\Config` para aplicar `fsync` tanto no arquivo
  do job quanto no diretório pai a cada escrita, garantindo que jobs confirmados sobrevivam a
  quedas de energia ou falhas de kernel. Para backlogs grandes ou frotas multi-host, prefira
  **Redis** com persistência no servidor (AOF/RDB) — o driver File varre `ready/` (`O(N·log N)`) a
  cada reserva.
- **Transições atômicas em Lua no Redis e paridade com `ext-redis`**: toda transição de estado no
  Redis (`enqueue`, `reserve`, atualização de jobs legados, `complete`, `release`, `bury`, `recover`
  e quarentena de registros corrompidos) executa atomicamente dentro de um único script Lua (`EVAL`)
  indexado pelo token único de reivindicação `<seq>:<id>` — nunca casando bytes do payload
  serializado e impedindo que um worker obsoleto roube uma nova reserva. Tanto o transporte RESP
  nativo quanto `ext-redis` expõem erros de servidor/transporte como `RuntimeException` (verificando
  `rawCommand() === false` e `getLastError()`).
- **Quarentena de registros corrompidos**: nenhum driver descarta silenciosamente nem recircula
  infinitamente registros corrompidos. O driver File move arquivos `.job` indecodificáveis (em
  `ready/` ou `reserved/`) para `failed/corrupt-<file>` e lança `RuntimeException`, e `reserve()`
  distingue uma corrida perdida entre workers (`ENOENT`, ignorada) de erros de permissão ou sistema
  de arquivos (lança `RuntimeException`). O driver Redis coloca atomicamente em quarentena payloads
  indecodificáveis ou incompatíveis em `<key>:failed` e lança `RuntimeException` em vez de alternar
  entre `ready` e `reserved`.
- **Despacho e preparação de diretórios fail-loud**: `WPI\Queues::dispatch()` e
  `WPI\Services\Mail::dispatch()` lançam `RuntimeException` sempre que `enqueue()`/`push()` retorna
  `false` (`Queues::push(): bool` mantém seu contrato booleano). No driver File, `prepare()` lança
  `RuntimeException` quando a criação do diretório falha (ex.: diretório pai sem escrita ou arquivo
  no caminho) e inclui `Context::$reason` quando a validação dos ancestrais do storage recusa o
  caminho.
- **Lease perdido vs erro de driver no `Worker`**: em todos os drivers, `complete()`, `release()`
  e `bury()` retornam `false` quando a reserva do job já foi perdida ou recuperada pelo
  *visibility timeout* (assim um worker obsoleto nunca duplica uma entrada em dead-letter nem emite
  `Events::Processed`). `Worker::process()` reporta um lease perdido (`false`) via `Events::Failed`
  com uma causa `RuntimeException` e **mantém o worker rodando** para o próximo job. Uma exceção
  real do driver (queda do banco, falha de transporte do Redis, erro de sistema de arquivos) segue
  emitindo `Events::Failed` e relançando.

### Drene uma fila real em processo nos testes (`Worker::drain()`) :version="v1.6.0";

Quando quiser testar serialização real, cadeias de jobs atrasados ou reivindicação no banco/disco
sem subir um subprocesso worker nem dormir, chame `Worker::drain()`:

```php
use Bootgly\ACI\Queues;
use Bootgly\ACI\Queues\Job;
use Bootgly\ACI\Queues\Worker;
use Throwable;

$Queues = new Queues(['driver' => 'file', 'path' => $tmpPath]);
$Queue = $Queues->fetch('emails');
$Worker = new Worker($Queue, $Queues->Config);

$Job = new Job(SendEmail::class, ['to' => 'test@example.com']);
$Job->postpone(time() + 300);
$Queue->enqueue($Job);

$failures = [];
$processed = $Worker->drain(
   max: 0,                // 0 = drena até esvaziar
   ignoreDelay: true,     // reivindica jobs atrasados (e cadeias atrasadas) em ordem de vencimento
   OnFailure: static function (Job $Failed, Throwable $Error) use (&$failures): void {
      $failures[] = [$Failed->id, $Error->getMessage()];
   }
);
```

`drain()` passa pelo `reserve()` real do driver ativo (avançando `Config::$Clock` apenas durante a
reivindicação quando `ignoreDelay: true` e restaurando-o antes de rodar o handler). Quando
`$OnFailure` é informado, um job que falha vai direto para dead-letter e é entregue a
`$OnFailure($Job, $Error)` sem aguardar backoffs de retentativa.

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
escrever em `projects/<Name>/storage/queues/` (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/queues/` quando desmontado),
na tabela `bootgly_jobs` ou no servidor Redis — proteja-os com permissões de sistema de arquivos,
SQL e rede. Como defesa em profundidade, `Job` aceita apenas escalares, `null` e arrays no payload
(até `Job::DEPTH = 255` níveis de arrays aninhados, alinhado ao `max_depth` de 256 do
`Driver::decode()` incluindo o objeto `Job` externo), e o `Driver::decode()` compartilhado
inspeciona os bytes com `Bootgly\ABI\Data\Serialized`
**antes** de chamar `unserialize()` — rejeitando qualquer token de enum `E:` (antes que o nome da
classe alcance o autoloader do PHP), qualquer corpo `Serializable` `C:`, qualquer string escapada
`S:` e qualquer classe de objeto diferente de `Job` nos drivers `File`, `Redis` e `Database`. O
worker também se recusa a instanciar um handler que não seja um `Queues\Handler` declarado.

Um dump de debug da configuração de filas mascara a senha do Redis, e o comando `AUTH` nunca
aparece como argumento de stack trace. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

## Referência

- **Config** — `Queues\Config(array $config = [])`: `driver` (`'file'`), `dialect` (`'pgsql'`),
  `table` (`'bootgly_jobs'`), `prefix` (`Context::qualify('')`), `path`
  (`Context::locate('queues')`), `durable` (`false`, somente-leitura
  `public private(set) bool $durable`), `attempts` (`3`), `backoff` (`Backoffs::Exponential`),
  `base` (`10`), `visibility` (`60`), `Runner` (closure runner fixada no primário para
  `'database'`), opções de conexão Redis (`host`, `port`, `password`, `database`, `timeout`,
  `secure`, `persistent`) e `Clock`.
- **Gerenciador** — `Bootgly\ACI\Queues`: `fetch(string $name = 'default'): Queue`,
  `list(): null|array`. Guarda o `Config` e o registro de `Drivers`.
- **Queue** — `Queues\Queue`: `enqueue(Job)`, `reserve(): null|Job`, `complete(Job): bool`,
  `release(Job, int $delay = 0): bool`, `bury(Job): bool`, `renew(Job): bool`, `recover(): int`,
  `count(): int`, `clear()`.
- **Job** — `Queues\Job(class-string $Handler, array $payload = [])`: somente-leitura `$Handler`,
  `$payload` (apenas escalares, `null` e arrays), `$attempts`, `$available`, `$id`; `attempt()`,
  `postpone(int $timestamp)`, `bind(null|Closure $Renewer): static`, `renew(): bool`,
  `Job::verify(array $payload): bool`.
- **Handler** — `Queues\Handler`: `handle(Job $Job): void`.
- **Worker** — `Queues\Worker(Queue, Config)`: `tick(): bool` (processa um job),
  `drain(int $max = 0, bool $ignoreDelay = false, null|Closure $OnFailure = null): int`
  (drenagem em processo para testes usando o driver real),
  `run(float $sleep = 0.1, float $recover = 10.0, int|string $memory = 0, bool $stopWhenEmpty = false, null|Watcher $Loop = null): int`
  (loop de consumo de longa duração sobre `ACI\Events\Watcher`, retornando `0` ou
  `Supervisor::RECYCLE`) e `stop(): void`. Conduzido sob `ACI\Process\Supervisor` pelo
  `QueueCommand` (`bootgly queue run|list`) e pelo `ProjectCommand`
  (`bootgly project <Name> queue run|list`).
- **Drivers** — registro `Queues\Drivers` (`'database'`, `'file'`, `'redis'`, `'sync'`);
  `register(name, class)` pluga um driver custom. Todos estendem `Queues\Driver` (`renew()`,
  `list()` concretos e `decode()` compartilhado).
- **Enums** — `Queues\Backoffs` (`Fixed`, `Linear`, `Exponential`) e `Queues\Events`
  (`Dispatch`, `Processed`, `Failed`, implementando `Observing`).
- **Adaptador WPI** — a facade `Bootgly\WPI\Queues` (`dispatch()` — lança `RuntimeException` em falha de enfileiramento; `push(): bool` — inalterado; `boot()`) sobre `WPI\Queues\Messenger`. `WPI\Services\Mail::dispatch()` também lança `RuntimeException` quando `Queues::push()` retorna `false`.
- **Camadas** — `ACI\Queues` depende apenas da `ABI` e de raízes `ACI` anteriores (`Events`,
  `Process`); o worker CLI e o adaptador `WPI\Queues` o consomem — zero dependência `ACI → WPI`
  ou `ACI → ADI`.

## Próximas referências

- **[Locks](/guide/locks/overview/)** - locks em arquivo e advisory locks no banco sobre o mesmo runner `SQL::pin()`.
- **[Workers em Background](/guide/workers/overview/)** - loop portável `Watcher`, `Process\Supervisor` e verbos de ciclo de vida de processo.
- **[Scheduler](/guide/scheduler/overview/)** - rode jobs cron por relógio com um comando worker.
- **[Eventos](/guide/events/overview/)** - a API completa do barramento de eventos (`Emission`, prioridades).
- **[Cache](/guide/cache/overview/)** - cache File/APCu/Shared/Redis sobre o mesmo codec RESP.
