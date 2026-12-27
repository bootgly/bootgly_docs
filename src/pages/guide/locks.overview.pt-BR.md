# Locks

O Bootgly traz um gerenciador de locks nativo, não-bloqueante e sem dependências em
`Bootgly\ACI\Locks`. Coordene trabalho exclusivo entre processos no mesmo host (driver File,
`flock`) ou entre vários hosts compartilhando um banco SQL (driver Database, advisory locks de
sessão do PostgreSQL e do MySQL) — sem exigir Redis e sem dependências externas.

> [!NOTE]
> `ACI\Locks` oferece locks exclusivos **não-bloqueantes** (`acquire()`, `release()`, `check()`):
> cada chamada responde na hora com `true` ou `false` e nunca dorme esperando contenção.

## Locks em arquivo em um único host

O driver padrão `file` usa `flock(LOCK_EX | LOCK_NB)` com arquivos privados `0600`, validação de
symlinks/ancestrais e identidade persistente de inode:

```php
use Bootgly\ACI\Locks;

$Locks = new Locks(['driver' => 'file']);
$Lock = $Locks->fetch('nightly-report');

if ($Lock->acquire() === false) {
   return; // outro processo ou handle já detém o lock
}

try {
   // trabalho exclusivo
}
finally {
   $Lock->release();
}
```

Cada chamada a `$Locks->fetch($name)` retorna um handle `Lock` distinto com identidade de dono
própria. Dois objetos `Lock` com o mesmo nome no mesmo processo nunca adquirem juntos — o
perdedor recebe `false`, e chamar `$Loser->release()` não libera nada. Quando um `Lock` que detém
a trava é destruído no processo que a adquiriu, `__destruct()` libera o lock automaticamente
(filhos criados por fork nunca liberam o lock do pai).

Quando um projeto está montado (`Project::mount()`), o `path` padrão isola por projeto em
`projects/<Name>/storage/locks/` (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/locks/` quando
desmontado), e `prefix` usa `Context::qualify('')` por padrão.

## Advisory locks no banco entre múltiplos hosts

Para coordenar vários containers ou hosts sobre um PostgreSQL ou MySQL compartilhado, use o
driver `database` com uma **sessão única fixada no primário** criada por
[`SQL::pin()`](/manual/ADI/Databases/SQL/overview/#referência):

```php
use Bootgly\ACI\Locks;
use Bootgly\ADI\Databases\SQL;

$Database = new SQL([
   'driver' => 'pgsql',          // ou 'mysql'
   'host' => '127.0.0.1',
   'port' => 5432,
   'database' => 'app',
   'username' => 'app',
   'password' => $password,
   // Mesmo com réplicas configuradas na fachada da aplicação,
   // pin() cria uma sessão dedicada de conexão única no primário.
   'replicas' => [
      ['host' => '10.0.0.2', 'port' => 5432],
   ],
]);

$Locks = new Locks([
   'driver' => 'database',
   'dialect' => $Database->SQLConfig->driver,
   'runner' => $Database->pin(),
]);

$Lock = $Locks->fetch('billing-reconcile');
if ($Lock->acquire()) {
   try {
      // roda em no máximo um container da frota
   }
   finally {
      $Lock->release();
   }
}
```

> [!IMPORTANT]
> Advisory locks vivem pela duração de uma **sessão do banco** no **primário**:
> - Use sempre `$Database->pin()` (ou um runner equivalente fixado em uma única conexão ao
>   primário com `replicas: []` e `pool: ['min' => 0, 'max' => 1]`). Rotear para uma réplica de
>   leitura ou alternar conexões do pool quebra a posse do lock.
> - Se o processo detentor cair (`SIGKILL`, OOM, reinício do host), o servidor de banco libera o
>   advisory lock da sessão automaticamente assim que a conexão TCP fecha.
> - `ACI\Locks` nunca importa `ADI`: a closure runner
>   `Closure(string $SQL, array $parameters): array{rows: array, affected: int}` preserva a
>   separação de camadas `ACI → ADI`.

### Suporte por dialeto

| Dialeto | Mecanismo | Derivação de chave |
|---|---|---|
| `pgsql` | `pg_try_advisory_lock($1)` / `pg_advisory_unlock($1)` / `pg_locks` (`pid = pg_backend_pid()`) | Inteiro não-negativo de 60 bits derivado de SHA-256 do preimage com tamanho enquadrado `sprintf('bootgly:lock:%d:%s:%d:%s', strlen($prefix), $prefix, strlen($name), $name)` |
| `mysql` | `GET_LOCK(?, 0)` / `RELEASE_LOCK(?)` / `IS_USED_LOCK(?) = CONNECTION_ID()` | Chave ASCII de 61 caracteres `"bootgly:lock:" . substr(sha256(...), 0, 48)` sobre o mesmo preimage enquadrado (cabe no limite de 64 do MySQL) |
| `sqlite` | Recusado no construtor com `InvalidArgumentException` | O SQLite não tem advisory locks de sessão no servidor; use o driver `file` em host único |

### Proteção contra reentrância no mesmo processo

Advisory locks do PostgreSQL e do MySQL são reentrantes na mesma sessão do banco, diferente do
`flock`. `ACI\Locks\Drivers\Database` rastreia chaves detidas por closure runner em um `WeakMap`
para que locks de banco se comportem como locks de arquivo no mesmo processo: um segundo objeto
`Lock` com o mesmo nome na mesma sessão retorna `false` em `acquire()`, e o `release()` dele não
libera nada. A posse local só é limpa depois que o unlock no banco conclui sem lançar exceção (um
`release()` com erro em sessão ainda viva continua bloqueando reentrância), e quando uma chave
consta localmente `acquire()` consulta o servidor (`pg_locks` / `IS_USED_LOCK`) para limpar
entradas obsoletas automaticamente se a sessão caiu e reconectou. `check()` também consulta o
servidor diretamente para confirmar se a sessão ainda detém o lock.

## Atualizações rolling com `Schedule\Lock`

`Bootgly\ACI\Schedule\Lock` delega para `ACI\Locks\Drivers\File` sobre
`Context::locate('schedule/')` mantendo exatamente o mesmo mapeamento de arquivo
`schedule/<safe-id>.lock`. Processos na v1.5 e na v1.6 excluem uns aos outros no mesmo arquivo
durante uma atualização rolling.

## Referência

### Locks

`Bootgly\ACI\Locks` gerencia locks nomeados sobre um driver configurado.

```php
__construct (array|Config $config = [])
```

Cria o gerenciador a partir de um array de config ou `Locks\Config` (marcado com `#[SensitiveParameter]`).

```php
fetch (string $name): Lock
```

Retorna um handle `Lock` novo ligado a `$name` e ao driver configurado. Cada chamada produz uma
identidade de dono independente.

### Locks\Config

```php
__construct (array $config = [])
```

| Chave | Padrão | Descrição |
|---|---|---|
| `driver` | `'file'` | Nome do driver ativo (`'file'`, `'database'`, ou nome customizado registrado) |
| `prefix` | `Context::qualify('')` | Prefixo de namespace da chave (usado pelo driver Database; o driver File isola via `path`) |
| `path` | `Context::locate('locks')` | Diretório para o driver File |
| `dialect` | `'pgsql'` | Dialeto SQL para o driver Database (`'pgsql'` ou `'mysql'`) |
| `runner` | `null` | Closure runner fixada no primário `Closure(string, array): array{rows: array, affected: int}` (obrigatória para `'database'`) |

### Locks\Lock

```php
acquire (): bool
```

Tenta adquirir o lock sem esperar. Retorna `true` se adquiriu, `false` se já estiver retido por
outro processo ou outro handle no mesmo processo.

```php
release (): bool
```

Libera o lock se pertencer a este handle. Retorna `false` sem destravar se outro handle ou
processo o detiver.

```php
check (): bool
```

Retorna `true` se este handle detém o lock no momento (`Database` confirma com o servidor via
`pg_locks` ou `IS_USED_LOCK`).

### Locks\Driver

Contrato abstrato para backends de lock (`File`, `Database`, ou drivers customizados registrados
via `$Locks->Drivers->register($name, $class)`):

```php
acquire (string $name, string $owner = ''): bool
```

Tenta adquirir `$name` para `$owner` sem bloquear.

```php
release (string $name, string $owner = ''): bool
```

Libera `$name` somente quando detido por `$owner`.

```php
check (string $name, string $owner = ''): bool
```

Verifica se `$name` está atualmente detido por `$owner`.

## Próximas referências

- **[Filas](/guide/queues/overview/)** — filas no banco usando o mesmo runner `SQL::pin()`.
- **[Scheduler](/guide/scheduler/overview/)** — locks de sobreposição do cron sobre `ACI\Locks\Drivers\File`.
- **[Banco SQL](/manual/ADI/Databases/SQL/overview/)** — runner de sessão fixada no primário `SQL::pin()`.
