# Scheduler

O Bootgly traz um agendador de tarefas nativo e sem dependências em `Bootgly\ACI\Schedule`.
Declare jobs no estilo cron em um único arquivo, rode-os com um único comando de worker e
ganhe prevenção de sobreposição, recuperação de execuções perdidas e eventos de ciclo de
vida prontos para uso. O motor cron é escrito do zero — sem dependência do Composer.

> [!NOTE]
> Este é o **agendador de jobs** (cron por relógio de parede), distinto do scheduler de I/O
> assíncrono `Bootgly\ACI\Events\Scheduler` (loop de Fibers) e do
> [`Events\Timer`](/guide/timers/overview/) (timers por intervalo). Use este para rodar um
> backup às 03:00 ou limpar um cache a cada cinco minutos.

## Declare jobs

Os jobs ficam em um arquivo `schedule.php` na raiz do projeto. Ele retorna uma
`Closure(Schedule $Schedule): void`:

```php
// schedule.php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ACI\Schedule;
use Bootgly\ACI\Schedule\Catchups;
use Bootgly\ACI\Schedule\Frequencies;

return function (Schedule $Schedule): void {
   $Cache = new Cache(['driver' => 'file']);

   $Schedule->add('backup', BackupJob::class)       // class-string invocável ou Closure
      ->repeat(Frequencies::Daily, at: '03:00')     // todo dia às 03:00
      ->lock()                                       // nunca sobrepõe uma execução anterior
      ->recover(Catchups::Once);                     // roda uma vez se minutos foram perdidos

   $Schedule->add('cleanup', fn () => $Cache->purge())
      ->repeat('*/5 * * * *');                       // cron cru de 5 campos, mesmo verbo
};
```

O worker procura o `schedule.php` no diretório do projeto bootado
(`BOOTGLY_PROJECT->path`), com fallback para o diretório de trabalho
(`BOOTGLY_WORKING_DIR`) quando nenhum projeto está bootado.

Todo `projects create` do zero scaffolda um `schedule.php` com dois exemplos comentados —
uma closure `heartbeat` em um cron cru `*/5 * * * *` e o job `backup` acima — seguro de
apagar, zero jobs até você ativar um (`schedule list` avisa em vez de não imprimir nada).

## Defina a cadência — `repeat()`

`repeat()` é a única forma de definir quando um job roda. Aceita um case de `Frequencies`,
uma string cron crua ou um `Cron` pronto:

```php
$Job->repeat(Frequencies::Secondly);             // * * * * * *
$Job->repeat(Frequencies::Minutely);             // * * * * *
$Job->repeat(Frequencies::Hourly);               // 0 * * * *
$Job->repeat(Frequencies::Daily, at: '03:00');   // 0 3 * * *
$Job->repeat(Frequencies::Daily, at: '03:00:30'); // 30 0 3 * * * (6 campos, sub-minuto)
$Job->repeat(Frequencies::Weekly, at: '08:30');  // 30 8 * * 0  (domingo)
$Job->repeat(Frequencies::Monthly);              // 0 0 1 * *
$Job->repeat('*/15 * * * * *');                  // cron cru de 6 campos (a cada 15 segundos)
$Job->repeat('*/5 9-17 * * MON-FRI');            // cron cru de 5 campos com nomes de dias da semana
$Job->repeat('0 9 1 JAN,JUL *');                 // cron cru de 5 campos com nomes de meses
```

O motor cron nativo interpreta expressões de 5 campos (`minuto hora dia-do-mês mês dia-da-semana`)
e de 6 campos sub-minuto (`segundo minuto hora dia-do-mês mês dia-da-semana`, segundos `0–59`),
com suporte a `*`, `?` (apenas dia-do-mês e dia-da-semana), listas (`,`), intervalos (`a-b`),
passos (`*/n`, `?/n`, `a-b/n`), nomes de meses (`JAN`–`DEC`) e de dias da semana (`SUN`–`SAT`, sem
distinção de maiúsculas/minúsculas, aceitando `0` e `7` para domingo, ex.: `6-7`). Cada item de
lista, extremo de intervalo e passo é validado estritamente — intervalos invertidos (`SAT-SUN`,
`22-4`), valores fora da faixa (`60`, `24`, `32`, `13`, `8`), passos em valor único (`5/15`,
`MON/2`), `?` fora de dia-do-mês/dia-da-semana, passos zero ou não numéricos, itens vazios e tokens
desconhecidos lançam `InvalidArgumentException` no boot em vez de degradar em silêncio (datas de
calendário impossíveis dentro dos limites, como `0 0 31 2 *`, seguem aceitas e terminam no
horizonte de busca de 4 anos). Segue a semântica
Vixie: quando **ambos** dia-do-mês e dia-da-semana estão restritos, o job roda quando **qualquer um**
casa. Passar `HH:MM:SS` em `at:` gera uma expressão de 6 campos; omitir `:SS` preserva a saída
padrão de 5 campos. Em schedules mistos com ao menos um job de 6 campos, `Schedule::tick()`
deduplica jobs de 5 campos por minuto (`intdiv($timestamp, 60)`), para que rodem no máximo uma
vez por minuto correspondente mesmo que o tick ocorra após `:00`.

| Frequência | Cron | `at:` |
|---|---|---|
| `Secondly` | `* * * * * *` | — |
| `Minutely` | `* * * * *` (`<s> * * * * *` com `:SS`) | `:SS` opcional |
| `Hourly` | `<m> * * * *` (`<s> <m> * * * *` com `:SS`) | minuto (ou `HH:MM:SS`) |
| `Daily` | `<m> <h> * * *` (`<s> <m> <h> * * *` com `:SS`) | `HH:MM` ou `HH:MM:SS` |
| `Weekly` | `<m> <h> * * 0` (`<s> <m> <h> * * 0` com `:SS`) | `HH:MM` ou `HH:MM:SS` (domingo) |
| `Monthly` | `<m> <h> 1 * *` (`<s> <m> <h> 1 * *` com `:SS`) | `HH:MM` ou `HH:MM:SS` (dia 1) |

## Evite sobreposição — `lock()`

Chame `lock()` para que uma execução lenta nunca sobreponha a próxima. `Schedule\Lock` delega
para [`ACI\Locks\Drivers\File`](/guide/locks/overview/) e obtém um `flock` exclusivo
não-bloqueante em `projects/<Name>/storage/schedule/<id>.lock` (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente;
`storage/schedule/<id>.lock` quando desmontado) antes de despachar — preservando exatamente o
nome do arquivo da v1.5 para atualizações rolling. Se o lock estiver retido, a execução é pulada
e um evento `Skipped` (`'overlap'`) é emitido:

```php
$Schedule->add('report', ReportJob::class)
   ->repeat(Frequencies::Minutely)
   ->lock();   // se o report do minuto anterior ainda roda, pula este minuto
```

## Recupere execuções perdidas — `recover()`

Se o worker ficou fora do ar durante um ou mais minutos agendados, `recover()` decide o que
acontece no próximo boot:

```php
$Job->recover(Catchups::Skip);   // padrão — ignora o intervalo, retoma a partir de agora
$Job->recover(Catchups::Once);   // roda uma única recuperação, depois retoma
```

O worker chama `Schedule->recover(time())` uma vez na inicialização. Os timestamps da última
execução são persistidos por job em `projects/<Name>/storage/schedule/state.json` quando
montado (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/schedule/state.json` quando desmontado), para que dois projetos no mesmo kit
usando o mesmo id de job (como `cleanup`) nunca compartilhem locks nem histórico de catch-up.

**Estado atômico, protegido por lock e com recuperação de corrupção.** Construir `Schedule\State` é
estritamente somente leitura (nenhum diretório `schedule/` nem arquivo de lock é criado até a
primeira escrita). Ao gravar, `Schedule\State` cria o diretório de estado sob demanda, serializa
escritas através de um `flock(LOCK_EX)` exclusivo em `state.json.lock` (restringindo arquivos de
lock recém-criados e arquivos temporários de rotação `.seal-<nonce>` para `0600` via
`fstat()`/`lstat()` + `chmod()` para que POSIX ACLs padrão nunca sobrescrevam `umask(0077)`), relê
`state.json` do disco como única fonte de verdade para que escritores concorrentes nunca
sobrescrevam uns aos outros, persiste atomicamente via `ABI\IO\FS\File::replace()` e mantém um
backup irmão `state.json.bak`. Falhas de diretório, lock, escrita principal e escrita do backup
lançam `RuntimeException` (incluindo `Context::$reason` em ancestrais inseguros) em vez de falhar em
silêncio; após uma gravação principal durável, os dados em memória permanecem sincronizados mesmo
que a gravação de `state.json.bak` falhe. Se `state.json` estiver corrompido em disco, `State` recupera automaticamente a partir de
`state.json.bak` (registrando um diagnóstico e preservando uma cópia `state.json.corrupt` na próxima
atualização); quando não existe backup válido, ele registra o erro, preserva o arquivo corrompido e
lança `RuntimeException` em vez de zerar silenciosamente as linhas de base de `Catchups::Once` para
`[]`.

## Rode o worker

Para o `schedule.php` de um projeto, enderece o projeto pelo nome — o comando **monta** o
ambiente do projeto (configs, i18n, autoloader, procedência de logs) sem rodar sua entrada
de boot, então o servidor de um projeto WPI nunca sobe:

```bash
bootgly project App schedule run    # o loop do worker cron do projeto (minuto ou sub-minuto)
bootgly project App schedule list   # somente leitura: lista os jobs e próximas execuções (sem criar schedule/ nem locks)
```

O worker registra uma instância qualificada por PID no registry, então `bootgly project
App show`, `stop <PID>` e o [`logs -f`](/guide/logs/overview/) o endereçam como
qualquer outra instância em execução — e seus records carregam a procedência do projeto e o PID
do worker como sua `instance`, então `logs --instance=<PID>` isola um worker.

Um `schedule.php` na raiz do kit (sem projeto) segue funcionando com a forma pura:

```bash
bootgly schedule run    # inicia o loop do worker cron
bootgly schedule list   # lista os jobs registrados e a próxima execução
```

`schedule run` roda sobre o loop portável [`ACI\Events\Watcher`](/guide/workers/overview/):
recupera execuções perdidas uma vez e agenda cada tick exatamente para o próximo limite de minuto
do relógio em schedules de 5 campos — ou para o segundo devido mais próximo entre os jobs
registrados em schedules sub-minuto de 6 campos (zero polling com `sleep()`). Captura
`SIGTERM`/`SIGINT`/`SIGQUIT` para desligamento gracioso imediato — o tick em execução termina e o
worker para de forma limpa. Cada job roda dentro de um `try/catch (\Throwable)`, então um job que
falha nunca derruba o worker.

### Recarga ao vivo sem reiniciar

`schedule run` também captura `SIGUSR2` e `SIGHUP` para reler `schedule.php` ao vivo
(invalidando caches de stat e OPcache antes):

- Quando a recarga tem sucesso, o conjunto ativo de jobs de `Schedule` é substituído na hora, sem
  downtime, e o timer pendente é cancelado e rearmado imediatamente para que transições entre 5 e 6
  campos entrem em vigor na hora.
- Quando `schedule.php` lança exceção ou deixa de retornar uma `Closure`, o erro é reportado
  na saída e em `STDERR`, e o agendamento anterior continua rodando intacto.

A unit systemd gerada por
[`bootgly project <Name> startup`](/manual/Bootgly/essential/projects/overview/#project-startup)
(`bootgly-<Project>.schedule.service`) inclui `ExecReload=/bin/kill -USR2 $MAINPID`, e
`bootgly project <Name> reload` envia `SIGUSR2` aos servidores e workers do scheduler em execução
(sem sinalizar supervisores de fila), portanto recarregar agendamentos editados em produção é um
único comando:

```bash
bootgly project App reload
sudo systemctl reload bootgly-App.schedule.service
```

```text
$ bootgly project App schedule list
backup      0 3 * * *         next: 2026-06-12 03:00
cleanup     */5 * * * *       next: 2026-06-11 22:05
heartbeat   */15 * * * * *    next: 2026-06-11 22:00:15
```

## Eventos de ciclo de vida

O scheduler emite eventos de domínio pelo barramento de eventos da ABI
(`Bootgly\ABI\Events\Emitter`). Escute-os para logar, alertar ou coletar métricas — os
listeners são opcionais e não custam nada quando nenhum está anexado (guarda `check()` de
zero alocação):

```php
use Bootgly\ABI\Events\Emission;
use Bootgly\ABI\Events\Emitter;
use Bootgly\ACI\Schedule\Events;

Emitter::$Instance->listen(Events::Started,  function (Emission $E) {
   [$id, $Job] = $E->payload;
});
Emitter::$Instance->listen(Events::Finished, function (Emission $E) {
   [$id, $duration] = $E->payload;
});
Emitter::$Instance->listen(Events::Failed,   function (Emission $E) {
   [$id, $Throwable] = $E->payload;
});
Emitter::$Instance->listen(Events::Skipped,  function (Emission $E) {
   [$id, $reason] = $E->payload;
});
```

Veja o guia **[Events](/guide/events/overview/)** para a API completa do barramento
(`Emission`, prioridades, propagação).

| Evento | Quando | Payload |
|---|---|---|
| `Started` | um job vai rodar | `$id`, `Job` |
| `Finished` | um job concluiu | `$id`, `$durationMs` (float) |
| `Failed` | um job lançou exceção | `$id`, `Throwable` |
| `Skipped` | uma execução foi pulada | `$id`, `$reason` (`'overlap'` \| `'catchup-skip'`) |

## Referência

- **Motor** — `Bootgly\ACI\Schedule`: `add(id, Task): Job`, `tick(int $timestamp)`,
  `recover(int $now)`, `$subminute` somente-leitura. Mantém a coleção de `Job` em `$Schedule->Jobs`.
  Em schedules mistos com algum job de 6 campos, jobs de 5 campos são deduplicados por minuto
  (`intdiv($timestamp, 60)`) para disparar no máximo uma vez por minuto correspondente mesmo que o
  tick ocorra após `:00`.
- **Job** — `Schedule\Job` (config holder fluente): `repeat()`, `lock()`, `recover()`,
  `run()`. Uma task é um `class-string` invocável ou uma `Closure`.
- **Cron** — `Schedule\Cron`: expressão de 5 campos (`m h dom mon dow`) ou 6 campos
  (`s m h dom mon dow`) com nomes `JAN`–`DEC` / `SUN`–`SAT` (`0` e `7` para domingo) e validação
  estrita (recusando intervalos invertidos, valores fora da faixa, passos em valor único, `?` fora
  de dom/dow, itens vazios e tokens desconhecidos); `$subminute` somente-leitura;
  `check(int $timestamp): bool` e `advance(int $from): int` (próximo timestamp que casa
  estritamente após `$from`, ou o fim do horizonte de busca de 4 anos quando não há ocorrência).
- **Enums** — `Schedule\Frequencies` (`Secondly`, `Minutely`, `Hourly`, `Daily`, `Weekly`,
  `Monthly`; `$at` opcional aceita `HH:MM` ou `HH:MM:SS`) e `Schedule\Catchups` (`Skip`, `Once`).
- **Lock & State** — `Schedule\Lock` (delega para `ACI\Locks\Drivers\File`, `flock` por job) e `Schedule\State` (mapa JSON atômico
  protegido por lock com selamento `0600` contra POSIX ACLs em `state.json.lock` e `.seal-<nonce>`,
  backup `state.json.bak` lançando `RuntimeException` em falha de gravação e recuperação de
  corrupção), ambos isolados em `projects/<Name>/storage/schedule/` quando montado (ou
  `<BOOTGLY_STORAGE_DIR>/projects/<slug>/schedule/` quando `BOOTGLY_STORAGE_DIR` é definida no
  ambiente; `storage/schedule/` quando desmontado) por meio de
  `Bootgly\ABI\Context::locate('schedule/')`. Orquestrados pelo motor, nunca pelo `Job`.
- **CLI** — `ScheduleCommand` fica na camada CLI, formata `list` como `Y-m-d H:i:s` para jobs
  sub-minuto de 6 campos (`Y-m-d H:i` para 5 campos), desperta no segundo devido mais próximo em
  schedules de 6 campos e cancela/rearma o timer ativo na recarga ao vivo via `SIGHUP`/`SIGUSR2`.
- **Camadas** — `Schedule` é um componente ACI que depende apenas da camada ABI; o worker
  `ScheduleCommand` fica na camada CLI e captura `SIGTERM`/`SIGINT`/`SIGQUIT` (parada
  graciosa) além de `SIGUSR2`/`SIGHUP` (recarga ao vivo de `schedule.php`).
- **Mount de projeto** — `Bootgly\API\Projects\Project->mount(): void` prepara o ambiente
  do projeto (constante `BOOTGLY_PROJECT`, `Bootgly\ABI\Context`, procedência de logs,
  configs, catálogos i18n, autoload do Composer) sem rodar o closure de entrada do boot — o
  que `project <Name> schedule` usa para um worker executar código do projeto sem subir
  servidor. `boot()` = `mount()` + entrada.

## Próximas referências

- **[Locks](/guide/locks/overview/)** - advisory locks no banco entre hosts e locks em arquivo independentes.
- **[Workers em Background](/guide/workers/overview/)** - loop portável `Watcher` e `Process\Supervisor`.
- **[Cache](/guide/cache/overview/)** - limpe ou aqueça caches a partir de um job agendado.
- **[Configuration](/guide/configuration/overview/)** - carregue configs por escopo e `.env`.
- **[Performance](/guide/performance/overview/)** - ajuste workers, pools e concorrência.
