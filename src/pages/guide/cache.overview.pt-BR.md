# Cache

O Bootgly traz uma camada de cache nativa e sem dependências em
`Bootgly\ABI\Resources\Cache`. Uma facade, seis drivers bloqueantes — **Memory**, **File**,
**APCu**, **Shared-memory**, **Database** e **Redis** — com TTL, tags, contadores atômicos e
invalidação por tag. É o mesmo cache usado internamente pelo rate limiter multi-worker.

> [!NOTE]
> O cache vive na camada ABI, então todo driver é **bloqueante**. Dentro do worker assíncrono
> do `HTTP_Server_CLI`, prefira `memory` (por worker, array puro — nunca toca uma syscall) ou
> `shared`/`apcu` (sem rede) nos caminhos quentes. Quando uma rota precisar de Redis, use o
> **[resource `$Response->KV`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#aguardar-trabalho-key-value)**
> dentro de `$Response->defer()`; o resource estaciona o Fiber da resposta até o Redis
> responder — uma chamada Redis bloqueante travaria o loop, e o `await()` da
> [facade KV raw](#redis-assíncrono-no-event-loop) também.

## Gravar e ler

Crie um cache, depois grave e leia valores. Escalares e arrays voltam com fidelidade de
tipo; objetos voltam assim que a classe deles é declarada (veja [Segurança](#segurança)):

```php
use Bootgly\ABI\Resources\Cache;

$Cache = new Cache(['driver' => 'file']);

$Cache->store('user:42', ['name' => 'Ada'], TTL: 300);
$User = $Cache->fetch('user:42');   // ['name' => 'Ada'], or null on miss/expiry
$Cache->check('user:42');           // true while present and unexpired
$Cache->delete('user:42');
```

`fetch()` retorna `null` em um miss ou quando a entrada expira. Use `check()` quando precisar
distinguir um `null` armazenado de um miss.

## Contadores e TTL

`increment()` e `decrement()` são atômicos. Um `TTL` positivo é aplicado **apenas quando o
contador é criado pela primeira vez** — no mesmo passo atômico que o cria — então a janela não
desliza nas próximas chamadas, e um contador criado com `TTL` nunca existe sem a sua expiração:
exatamente o comportamento de um rate limiter de janela fixa. Um contador que já existe mantém a
sua expiração, inclusive a de não ter nenhuma:

```php
$hits = $Cache->increment('hits:home');            // 1, 2, 3, ...
$left = $Cache->increment("quota:$ip", TTL: 60);    // window opens on first call
$owed = $Cache->decrement("credits:$id", TTL: 86400);
$secs = $Cache->remain("quota:$ip");                // seconds left (-1 = no expiry, -2 = missing)
```

`decrement()` recebe o mesmo `TTL` e o aplica da mesma forma. Omitir o `TTL` aplica o padrão
configurado no cache, como em toda outra escrita — um contador criado num cache configurado
com `TTL: 0` portanto nunca expira, então passe um `TTL` explícito quando a janela precisa
fechar.

`remain()` informa o tempo de vida restante seguindo a semântica do Redis: `-2` quando a chave
está ausente ou expirada, `-1` quando existe sem expiração, caso contrário os segundos
restantes.

### Regras do TTL

Todo método que recebe um `TTL` (`store`, `create`, `swap`, `renew`, `increment`, `decrement`,
`resolve`) o lê do mesmo jeito, em todo driver:

- `0` (ou omiti-lo) aplica o `TTL` configurado no cache — que é `0`, "nunca expira", por padrão.
- Um `TTL` negativo lança `InvalidArgumentException` e não grava nada.
- `renew()` só move uma expiração: um `renew()` cujo `TTL` resolve para `0` (nenhum passado em um
  cache configurado com `TTL: 0`) lança `InvalidArgumentException` e mantém o prazo da entrada
  como estava. Para manter uma entrada para sempre, grave-a de novo com `store()`.
- Um `TTL` acima de `Cache::HORIZON` (2 147 483 647 segundos, cerca de 68 anos) é gravado como
  `Cache::HORIZON` — o prazo mais longo que todo driver mantém (o APCu trunca um TTL em 32 bits) —
  então `PHP_INT_MAX` significa "o máximo possível" em todo driver.

```php
$Cache->renew('session:42', 900);   // desliza a expiração 15 minutos adiante
$Cache->store('flag', true, -1);    // InvalidArgumentException
```

## Tags e invalidação

Agrupe chaves com tags e descarte o grupo inteiro em uma chamada:

```php
$Cache->store('post:1', $a, tags: ['posts']);
$Cache->store('post:2', $b, tags: ['posts']);

$Cache->invalidate('posts');   // post:1 and post:2 are gone
$Cache->purge();               // evict expired entries; returns the count removed
$Cache->clear();               // empty this cache's namespace
```

## Obter-ou-computar

`resolve()` retorna o valor em cache, computando e gravando em um miss:

```php
$Report = $Cache->resolve('report:daily', TTL: 3600, compute: function () {
   return build_expensive_report();
});
```

A gravação depois do cálculo é incondicional: um `delete()` ou `invalidate()` que chega enquanto
o cálculo roda é sobrescrito com o que ele calculou. Quando uma invalidação precisa vencer um
cálculo em andamento — listas de permissões, por exemplo — prenda cada valor a uma chave de
geração lida antes do cálculo (é o que o `RBAC` faz).

## Escolher um driver

| Driver | `driver` | Escopo | Use para |
|---|---|---|---|
| Memory | `memory` | Por processo, na heap | O mais rápido; caches de processo único, testes, uma camada L1 na frente de um backend compartilhado (sem extensão; não é compartilhado entre workers) |
| File | `file` (padrão) | Por host, em disco | Sempre disponível; padrão seguro |
| APCu | `apcu` | Por processo | Dados quentes de worker único (precisa `ext-apcu`) |
| Shared-memory | `shared` | Por host, **cross-worker** | Estado compartilhado multi-worker, rate limiting (precisa `ext-shmop` + `ext-sysvsem`) |
| Database | `database` | SQL compartilhado, multi-host | Cache `Atomic` portável em PostgreSQL, MySQL ou SQLite sem Redis (via `SQL::pin()`) |
| Redis | `redis` | Rede, multi-host | Cache distribuído; RESP nativo, `ext-redis` opcional |

```php
$Cache = new Cache(['driver' => 'shared', 'prefix' => 'app:']);
$Cache = new Cache(['driver' => 'redis', 'host' => '127.0.0.1', 'port' => 6379]);
```

O driver **Memory** mantém as entradas em um array PHP comum dentro da instância do driver: cada
operação é um acesso direto por hash, sem serialização, sem locks e sem extensão — o backend mais
rápido. O custo é o escopo: cada worker tem sua própria cópia, nada é compartilhado entre workers
forkados, e o store morre com o processo. Use-o como cache de processo único, um dublê de teste,
ou uma camada L1 na frente de um backend compartilhado mais lento.

O driver **Shared-memory** é o backend cross-worker canônico: mantém os dados em um segmento de
memória compartilhada System V protegido por um semáforo System V, então todo worker forkado no
host enxerga as mesmas entradas e `increment()` é atômico entre processos. O segmento tem tamanho
fixo: uma escrita que não cabe lança `RuntimeException` e mantém o que já estava lá; só o
`increment()` recupera antes os registros expirados. Um segmento que já existe é usado com o
tamanho que tem — `size` vale para um novo.

`clear()` e `invalidate()` ficam dentro do `prefix` do próprio cache, então dois caches com prefixos
diferentes podem dividir um segmento. Um cache de prefixo vazio esvazia o segmento inteiro no
`clear()`.

Não há índice de tags: `invalidate()` lê todo registro sob o prefixo (com prefixo vazio, todo registro
do segmento), mesmo quando nenhum tem a tag. São alguns décimos de milissegundo com 1.000 registros, e
cresce com eles. Num caminho que roda a cada requisição, ponha uma versão na chave e troque-a, ou use
`redis`.

O driver **Redis** é nativo por padrão — um socket bloqueante falando RESP via o codec
compartilhado `Bootgly\ABI\Data\RESP`, sem dependência Composer. Quando `ext-redis` está
carregada, ela é usada como transporte mais rápido (caminho em C) atrás da mesma interface.

### Driver Database :version="v1.7.0";

O driver **Database** (`driver: 'database'`) armazena entradas de cache em uma tabela SQL
portável no PostgreSQL, MySQL e SQLite sem exigir infraestrutura Redis/Valkey externa — ideal
para múltiplos workers ou réplicas, sessões `Router\MCP` e limites de taxa compartilhados.

Primeiro gere e aplique a migration embutida da tabela:

```bash
bootgly project <Name> migrate create --template=cache
bootgly project <Name> migrate up
```

Depois conecte `Cache` a um runner fixado no primário via `SQL::pin()` (ou a uma fábrica sem
argumentos por processo `Closure(): Closure` após `pcntl_fork()`):

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ADI\Databases\SQL;

$DB = new SQL([
   'driver' => 'pgsql', // ou 'mysql' / 'sqlite'
   'host' => '127.0.0.1',
   'database' => 'app',
   'username' => 'app',
   'password' => $password,
]);

$Cache = new Cache([
   'driver' => 'database',
   'dialect' => $DB->SQLConfig->driver,
   'table' => 'bootgly_cache', // padrão; aceita também 'schema.table'
   'prefix' => 'app:',         // UTF-8 válido, sem NUL, <= 128 bytes
   'runner' => $DB->pin(),     // ou fn (): Closure => $DB->pin() como fábrica por processo
]);
```

Principais garantias de `Cache\Drivers\Database`:

- **Primitivas `Atomic` portáveis:** `create()`, `swap()`, `evict()`, `renew()` e
  `increment()`/`decrement()` via CAS limitado são atômicos no PostgreSQL, MySQL e SQLite (nunca
  usando `RETURNING` no SQLite). `increment()`/`decrement()` preservam `expires_at` e tags
  existentes, recusam entradas não inteiras e overflow de inteiros com `RuntimeException` e
  retentam contenção transitória de lock/deadlock/busy até o teto total de `50 ms` de backoff por
  chamada (compartilhado com o `purge()` oportunista para nunca travar o worker — prefira Redis ou
  Shared memory para contadores quentes de alta contenção).
- **Chaves com hash e isolamento por prefixo:** As chaves são armazenadas com hash SHA-256 com
  separação de domínio por tamanho de prefixo (`key_hash` `CHAR(64)` chave primária), sem expor
  chaves brutas nem IDs de sessão na PK e evitando colisões entre prefixos distintos. `clear()`,
  `invalidate()` e `purge()` atuam estritamente dentro de `Config::$prefix`; no MySQL,
  comparações em `prefix`, `payload` e `tags` usam UTF-8 binário exato para evitar colisões sob
  collations `_ci` ou espaços à direita.
- **Relógio, varredura e segurança em fork:** Todos os timestamps vêm de `Config::$Clock->time`
  (nunca `now()` do banco). A varredura oportunista (`purge()`) roda no máximo uma vez a cada
  `Database::SWEEP` (300 s) por processo em escritas, em melhor esforço. `Config::$Runner` e
  `Database::$Runner` são marcados com `#[Secret]` (`Redactable`) para que closures com
  credenciais nunca vazem em dumps de debug; filhos criados por fork usando fábrica sem
  argumentos estacionam runners herdados sem fechar o socket do pai.

### Injetar um driver customizado :version="v1.6.0";

Passe uma instância pronta de `Cache\Driver` como segundo argumento (ou nomeado `Driver:`) para
usar um backend customizado sem criar uma subclasse de `Cache`. A resolução no registro é
ignorada — nenhum driver embutido é instanciado ou conectado, mesmo quando
`$Driver->Config->driver` nomeia um driver não registrado ou o driver padrão `file`:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\ABI\Resources\Cache\Config;

$Config = new Config([
   'driver' => 'custom',
   'prefix' => 'app:',
   'TTL' => 300,
]);
$CustomDriver = new MyCacheDriver($Config);

// Herda $CustomDriver->Config diretamente (prefix, TTL, classes, Clock)
$Cache = new Cache(Driver: $CustomDriver);

// Passar a mesma instância de Config junto com $CustomDriver também é aceito
$Same = new Cache($Config, $CustomDriver);
```

A facade e o driver sempre compartilham uma única `Config`: passar um array não vazio ou outra
instância de `Config` junto com `$Driver` lança `InvalidArgumentException`, evitando divergência
de `prefix`, `TTL`, `Clock` ou `classes` entre a facade e o driver (crie um driver separado com
a própria `Config` para cada namespace ou allow-list).

Um driver customizado que implementa `Bootgly\ABI\Resources\Cache\Atomic` pode ser injetado
diretamente no `Cache` e entregue ao `Bootgly\API\Security\JWT\Vault` (com um `secret`
compartilhado de 32+ bytes).

## Contrato atômico de comparação e mutação

`Bootgly\ABI\Resources\Cache\Atomic` marca drivers cujas operações `create()`, `swap()` e
`evict()` são atômicas em todo o escopo de visibilidade do backend. **Database**, **File**,
**Memory**, **Shared-memory** e **Redis** implementam esse contrato. **APCu** não oferece um
compare-and-evict genérico, então não é um driver `Atomic`; um driver customizado só deve
aderir depois de implementar as três primitivas.

| Operação | Garantia |
|---|---|
| `create($key, $value, $TTL)` | Grava somente quando nenhum valor vivo possui a chave |
| `swap($key, $expected, $value, $TTL)` | Substitui somente o valor esperado exato |
| `evict($key, $expected)` | Remove somente o valor esperado exato |

Componentes de segurança que elegem um vencedor entre workers ou hosts exigem esse marcador.
Em especial, um JWT `Vault` apoiado por um Cache preparado rejeita APCu e drivers customizados
não atômicos durante a construção:

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\API\Security\JWT\Vault;

$Cache = new Cache([
   'driver' => 'redis',
   'host' => 'redis.internal',
   'prefix' => 'security:',
]);

$Vault = new Vault(
   $Cache,
   secret: getenv('JWT_VAULT_SECRET') ?: '' // same secret (>= 32 bytes) on every host
);
```

`Vault::claim()` e `Vault::take()` elegem o vencedor atomicamente no backend. Novos envelopes
do Vault também carregam um nonce aleatório autenticado, então um compare-and-evict obsoleto
não remove uma gravação posterior de mesmo valor (ABA). Envelopes legados continuam legíveis
durante uma atualização gradual; a garantia completa do nonce começa depois que as instâncias
antigas que ainda gravam saem do conjunto.

> [!WARNING]
> `Vault::lock()` é um bloqueio de arquivo local ao host, não uma transação Redis distribuída
> de múltiplas chaves.
> Ele serializa trabalho composto somente dentro de um host. Não construa uma transação
> entre hosts compondo várias chaves do Vault sob `lock()`. `JWT\Tokens` não precisa de bloqueio
> entre hosts: num store linearizável com `noeviction` (veja o manual de Authentication), as rotações
> dele continuam seguras entre hosts pela ordem das gravações em volta do `take()` atômico.

## Configuração

Passe um array (ou um `Cache\Config` pronto) ao construtor:

| Chave | Padrão | Aplica a | Significado |
|---|---|---|---|
| `driver` | `file` | todos | Driver ativo |
| `prefix` | `''` (ou `<scope>:` quando um projeto está montado) | todos | Namespace prefixado em toda chave |
| `TTL` | `0` | todos | TTL padrão (segundos; `0` = para sempre) |
| `path` | o diretório de cache próprio do processo — `projects/<Name>/storage/cache[-<uid>]` quando montado (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/cache[-<uid>]` fora de projeto) ou um diretório temporário privado (veja `Config::locate()`) | file | Diretório base |
| `segment` | `0` | shared | Chave System V, de 32 bits (`0` deriva uma isolada por projeto montado via `Context::identify()`) |
| `size` | `16 MiB` | shared | Tamanho em bytes do segmento que ele cria (no mínimo 4096); um que já existe mantém o seu |
| `host` / `port` | `127.0.0.1` / `6379` | redis | Endpoint do servidor |
| `password` / `database` | `''` / `0` | redis | AUTH / SELECT |
| `timeout` | `5.0` | redis | Segundos de conexão/leitura |
| `secure` | `false` | redis | Conexão TLS |
| `dialect` | `'pgsql'` | database | Dialeto SQL (`'pgsql'`, `'mysql'` ou `'sqlite'`) |
| `table` | `'bootgly_cache'` | database | Nome da tabela alvo (também aceita `'schema.table'`) |
| `runner` | `null` | database | Statement runner fixado no primário `Closure(string, array): array{rows: array, affected: int}` (como `$DB->pin()`) ou fábrica por processo sem argumentos `Closure(): Closure` (`#[Secret]`) |
| `classes` | `[]` | database, file, redis, shared, apcu | Classes que o cache pode reconstruir (veja [Segurança](#segurança)) |
| `clock` | `Clock` do sistema | database, file, shared, memory | O [`Clock`](/manual/ABI/Clock/overview/) de onde os TTLs são lidos (segundos inteiros) — passe `Fake\Clock` nos testes. APCu e Redis expiram as entradas no relógio do próprio servidor, então a opção não move os TTLs deles. Uma `Closure(): int` ainda funciona, mas está depreciada desde a 1.1.0 (removida na 2.0.0) |

Os nomes das opções são os nomes das propriedades que elas preenchem, e só esses nomes são
aceitos: uma chave desconhecida — `ttl` no lugar de `TTL`, um erro de digitação, uma opção de
outro subsistema — lança `InvalidArgumentException` em vez de cair em silêncio no padrão. Um
`TTL` que não seja um número não-negativo é recusado pelo mesmo motivo (`'1h'` viraria um
segundo).

## Rate limiting (backend compartilhado)

O middleware HTTP `RateLimit` usa este cache como backend. Com o driver **Shared-memory** (o
padrão), o limite é aplicado **entre todos os workers conectados ao mesmo segmento naquele host**
em vez de ser multiplicado por worker — ele é **somente para um único host** (atrás de um load
balancer, injete um `Cache` Redis compartilhado). Projetos montados derivam segmentos SysV
distintos e prefixos qualificados automaticamente. Registre e construa o `RateLimit` no boot do
servidor (nunca de forma lazy dentro de closures de rota por requisição no worker) para que
extensões ausentes, erros de permissão SysV ou segmentos esgotados falhem rápido na inicialização
via `Shared::probe()` (chame `probe()` no startup ao injetar um `Cache` `shared` customizado):

```php
use Bootgly\ABI\Resources\Cache;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\Middlewares\RateLimit;

$Cache = new Cache([
   'driver' => 'shared',
   'prefix' => 'ratelimit:',
]);
$RateLimit = new RateLimit(
   limit: 60,
   window: 60,
   scope: 'public-api',
   Cache: $Cache
);
// Or use one common Redis backend for a multi-host fleet:
$Redis = new Cache(['driver' => 'redis', 'prefix' => 'ratelimit:']);
$RateLimit = new RateLimit(
   limit: 60,
   window: 60,
   scope: 'public-api',
   Cache: $Redis
);
```

`scope` nomeia a política lógica, não o cliente. Reutilize o mesmo valor explícito para essa
política em todos os workers que compartilham o backend de Cache e dê valores distintos a políticas
independentes. Um scope não distribui estado por conta própria: entre hosts, use o mesmo scope,
prefixo de Cache e um backend realmente compartilhado, como Redis. Quando omitido, o `RateLimit`
deriva um scope determinístico do arquivo e da linha normalizados da chamada `new RateLimit`. Esse
padrão funciona entre workers que executam o mesmo código, mas mover a expressão muda sua
identidade. Use um scope explícito em factories e deploys graduais multi-host, nos quais revisões
antigas e novas podem coexistir. `globalScope` usa `scope` por padrão; compartilhe-o explicitamente
apenas quando políticas distintas e sem sobreposição de rotas devam contribuir para um único teto
agregado.

O algoritmo `Sliding` padrão usa baldes atual e anterior ponderados e alinhados às épocas do
relógio; ele **não** abre uma janela TTL privada na primeira requisição do cliente. `Fixed` tem o
comportamento iniciado pela primeira requisição: a criação do contador define seu TTL e os
incrementos posteriores não estendem a janela. Ambos emitem `X-RateLimit-Limit`,
`X-RateLimit-Remaining` e `X-RateLimit-Reset`; uma requisição rejeitada retorna `429` com
`Retry-After`.

> [!WARNING]
> A migração para namespaces de política v2 inicia contadores novos no primeiro deploy, portanto
> quotas v1 ativas reiniciam uma vez. Registros expirados deixam de contar, e um contador que não
> cabe recupera o espaço deles no segmento Shared-memory. O segmento continua com tamanho fixo:
> quando está cheio de contadores **vivos**, um novo lança exceção. Reserve folga para os principals
> que você espera numa janela, ou execute `purge()` periodicamente fora do tráfego quente para
> poupar as requisições dessa recuperação.

## Redis assíncrono no event loop

O Bootgly chega ao Redis de três formas, e o driver do Cache acima é uma delas:

| | Driver `redis` do Cache | Fachada KV | Driver `redis` das Filas |
|---|---|---|---|
| Classe | `Bootgly\ABI\Resources\Cache` | `Bootgly\ADI\Databases\KV` | `Bootgly\ACI\Queues` |
| O que faz | Guarda valores PHP com TTLs, tags e contadores atômicos | Envia os comandos Redis que você escreve, em pipeline | Roda jobs em segundo plano, com retentativas, atrasos e um dead-letter store |
| Como espera | Bloqueia o processo a cada chamada | O driver dela só bloqueia para resolver um nome de host, e o `await()` dela até a resposta; numa rota, o `$Response->KV` estaciona a requisição em vez disso | Bloqueia o processo do worker |
| Chaves de conexão | Próprias: porta `6379`, `timeout` `5.0`, `secure` `true` ou `false` | As chaves do banco: porta `5432`, `timeout` `30.0`, `secure.mode` `'prefer'` por padrão | Próprias: porta `6379`, `timeout` `5.0`, `secure` `true` ou `false` |

Numa rota `HTTP_Server_CLI`, chegue ao Redis pelo resource de resposta da fachada KV:
[registre o resource `KV`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#registrar-o-resource-kv)
e use o `$Response->KV` dentro de `$Response->defer()` — `fetch()` para um comando, `command()` e
`drain()` para fazer pipeline de vários. Ele estaciona o Fiber da resposta na prontidão (readiness)
da conexão até o Redis responder (veja
[Aguardar trabalho key-value](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/#aguardar-trabalho-key-value)).
O `await()` da própria fachada fica em loop no `stream_select()` e nunca suspende o Fiber que o
chama — dentro de `defer()` também, onde trava todas as requisições do worker —, então chame-o
diretamente só em scripts CLI, comandos de console e workers de fila.

A fachada em si — abri-la, comandos e respostas, pipelining, prazos e cancelamento, o escopo de
config `kv` — está documentada em **[Banco KV](/manual/ADI/Databases/KV/overview/)**, e o driver
dela — autenticação, seleção do banco, TLS e quando o `prefer` cai para plaintext — em
**[Driver Redis](/manual/ADI/Databases/KV/Drivers/Redis/overview/)**. As chaves de conexão dela são
as do banco, com os padrões de um PostgreSQL local, então um array do KV sempre define `driver` e
`port`, e declara um Redis plaintext com `'secure' => ['mode' => 'disable']`: o `prefer` padrão abre
toda conexão com um handshake TLS que um Redis plaintext nunca responde.

## Segurança

O store do cache é uma **fronteira de confiança**: só a sua aplicação deveria conseguir gravar
em `projects/<Name>/storage/cache/` (`storage/cache/` fora de projeto), no segmento SysV, no pool do APCu, na tabela SQL de cache ou na instância Redis — proteja todos
com permissões de filesystem, banco e rede. Como defesa em profundidade, os drivers `database`, `file`, `redis` e
`shared` entregam todo registro gravado a uma **allow-list `allowed_classes` fail-closed** antes
de reconstruir qualquer coisa, então um registro adulterado nunca executa um gadget de object
injection (`__wakeup`/`__destruct`) enquanto está sendo lido. Rejeitar o valor depois não é
defesa — a essa altura o gadget já rodou. O `apcu` decodifica sob a mesma lista, mas só *depois*
de a extensão do PHP ter reconstruído o registro — veja a ressalva abaixo.

Por padrão nada é reconstruído além do próprio wrapper de registro `Cache\Item` do driver File.
Cachear um objeto significa declarar a classe dele:

```php
$Cache = new Cache([
   'driver' => 'file',
   'classes' => [Product::class, Money::class],
]);
```

> [!WARNING]
> Isso mudou nesta release. Um objeto cacheado **sem** ser declarado volta como um **miss** —
> `fetch()` retorna `null` e `check()` retorna `false` — ele nunca é entregue pela metade.
> Declare toda classe que você cacheia, inclusive classes aninhadas dentro de um array
> cacheado ou guardadas por outro objeto, também numa propriedade privada ou num
> `SplObjectStorage`. Valores feitos só de escalares e arrays não precisam de configuração nenhuma.
> Uma classe que só tem a forma antiga `Serializable` grava um corpo que o Bootgly não sabe ler: tudo que
> nele parecer nome de classe também precisa ser declarado. Dê a ela `__serialize()` e `__unserialize()`.

Os registros são decodificados com um limite de aninhamento de 256, o que deixa espaço para
cerca de **250 níveis** de aninhamento no seu próprio valor — muito além de qualquer estrutura
cacheada real, e existe para limitar a recursão que um registro adulterado pode forçar. Um
valor mais profundo que isso, assim como um registro cujos bytes não batem mais com os tipos
declarados das propriedades, volta como um **miss** em vez de levantar erro.

Declare também os enums que você cacheia: o PHP resolve um enum fora do `allowed_classes`, então o
Bootgly lê antes os nomes nos bytes e nunca entrega ao autoloader um que você não declarou. Em
`database` e `shared` (`ENUMS = false`), um enum não declarado é sempre um **miss** (esteja sua
classe já carregada ou não). Nos outros drivers ele ainda volta quando a classe já
está carregada, e é um miss quando não está.

```php
$Cache = new Cache([
   'driver' => 'shared',
   'classes' => [Status::class],   // enum Status: string { … }
]);
```

`file`, `redis` e `shared` aplicam a lista **antes** de qualquer reconstrução: protegem uma chamada a
`unserialize()` diretamente. Os bytes de um segmento `shared` também têm os limites conferidos, e um
segmento corrompido é esvaziado em vez de seguido. Um processo do mesmo usuário ainda consegue
alterar ou remover os *valores* ali, então mantenha `permissions` em `0600` e não abra o segmento
para o grupo.

O `apcu` guarda os registros do Bootgly como strings opacas e as decodifica sob a mesma lista — mas
`apcu_fetch()` não aceita opção nenhuma e reconstrói o que quer que o store guarde **antes** de
qualquer código do driver rodar. Ali a lista barra um *registro* adulterado, não um *objeto*
plantado. A memória do APCu pertence a um SAPI: só código que já roda naquele mesmo pool PHP
consegue gravar nela. Não divida um pool com código em que você não confia; a `ext-apcu` não oferece
uma leitura com que o driver pudesse recusar esse objeto. O `memory` não precisa de lista: guarda
valores vivos no heap do processo e nunca serializa.

> [!NOTE]
> Uma aplicação que não pode compartilhar identidade de cache com vizinhas deve preferir `file` ou
> `redis` — assim como qualquer host em que código em que você não confia roda como o mesmo usuário.

Um dump de debug do cache, da sua config ou do driver Redis mascara a senha do Redis, e o
comando `AUTH` nunca aparece como argumento de stack trace. Veja [Redação](/manual/Bootgly/essential/debugging/overview/#redação).

## Referência

- **Contrato** — `Cache\Driver` (abstrato): `fetch`, `store`, `delete`, `clear`, `check`,
  `increment`, `decrement`, `remain`, `invalidate`, `purge`. A facade `Cache` aplica o `prefix`
  da chave e adiciona `resolve()`.
- **Facade vs driver** — `Cache` expõe o driver ativo (`$Cache->Driver`) e o registro
  `Drivers` (`$Cache->Drivers->register('name', MyDriver::class)`), que constrói drivers de
  forma lazy no primeiro uso. Passe um `Cache\Driver` pronto em `Cache::__construct()`
  (`new Cache(Driver: $CustomDriver)`) para pular a resolução no registro diretamente.
- **Camadas** — o cache é um componente ABI e portanto bloqueante; não pode alcançar o event
  loop. O Redis assíncrono é uma responsabilidade ADI (`Bootgly\ADI\Databases\KV`).
- **Codec RESP** — `Bootgly\ABI\Data\RESP` fornece um `Encoder` stateless e um `Decoder`
  incremental (RESP2 + RESP3), compartilhado pelo driver Redis bloqueante e pelo driver KV
  assíncrono.
- **Drivers** — `Cache\Drivers\{Memory, File, APCu, Shared, Database, Redis}`. Memory mantém as entradas
  em um array PHP por processo (sem serialização, sem locks; o mais rápido, mas não compartilhado
  entre workers e limpo ao encerrar o processo); File grava um arquivo por chave
  com sharding por hash (temp + rename atômico por `File->replace()`, sem sincronizar com o
  disco — um registro pode ser refeito —, `flock` para contadores); Shared guarda
  bytes crus num segmento System V — um índice hash sobre blocos de 64 bytes — protegido por um
  semáforo, e `clear` (sob um prefixo), `invalidate` e `purge` o percorrem algumas centenas de registros por lock; Database (`Atomic`,
  `Database::SWEEP = 300`, `Config::DEFAULT_DIALECT = 'pgsql'`,
  `Config::DEFAULT_TABLE = 'bootgly_cache'`) encapsula payloads em envelope de array base64 sob PK
  `key_hash` SHA-256 em `bootgly_cache` via `Config::$Runner` injetado (`SQL::pin()` ou fábrica
  sem argumentos), mantendo `ABI` livre de `ADI`; Redis mapeia o
  contrato para `SET`/`GET`/`INCRBY`/`EXPIRE`/`TTL`/`SADD`/`SMEMBERS`/`SCAN`. Um contador com
  `TTL` e `swap`/`evict`/`renew` rodam como um script `EVAL` cada, e o Redis confere cada
  comando dentro de um script contra a ACL também: contadores precisam de `EVAL` mais `SET`,
  `INCRBY` e `GET` (por exemplo `+eval +set +incrby +get`, ou `+@scripting +@string`); um
  contador sem `TTL` é um `INCRBY` simples. Quando o Redis recusa um increment — um valor que
  não é contador, um `TTL` que ele não consegue guardar, um comando que a ACL nega — o driver
  lança exceção nos dois transportes em vez de responder `0`. O driver agrupa
  operações multi-comando em round-trips únicos (stores com tags fazem pipeline de
  `SET`+`SADD`s; `invalidate` e `clear` usam `UNLINK` variádico em chunks) e aceitando a
  chave de config `persistent` para conexões persistentes. O `persistent` só é honrado para
  uma conexão cuja sessão é a padrão do servidor — sem `database`, sem `password`, sem TLS:
  o PHP indexa o pool de streams persistentes só por `tcp://host:port`, então uma conexão que
  precisa de sessão própria carregaria essa sessão para todos os outros clientes do endpoint,
  e a deles para ela. Uma config que pede os dois continua funcionando; ela apenas abre o
  próprio socket.
- **Semântica do resolve()** — hit/miss é decidido por um único `fetch()`, então um `null`
  armazenado é tratado como miss e recomputado. Não armazene valores `null` no cache.

```php
Bootgly\ABI\Resources\Cache::__construct (array|Cache\Config $config = [], null|Cache\Driver $Driver = null)
```

Cria uma facade `Cache` apoiada por um driver embutido de `$this->Drivers` ou por uma instância
`$Driver` injetada. Quando `$Driver` é informado, `$this->Drivers->fetch()` é ignorado — nenhum
driver embutido é instanciado ou conectado, e nomes de `driver` não registrados em
`$Driver->Config` não lançam exceção. Omita `$config` (ou passe `[]` ou o próprio
`$Driver->Config`) para que a facade reutilize `$Driver->Config` diretamente — preservando
`prefix`, `TTL`, `classes` e `Clock` sem executar `new Config([])` nem `Context::qualify()`.
Passar um array não vazio separado ou outra instância de `Config` junto com `$Driver` lança
`InvalidArgumentException` para evitar divergência de prefixo e allow-list de desserialização.
`$config` é marcado com `#[SensitiveParameter]`.

```php
Bootgly\ABI\Resources\Cache\Config::locate (null|string $storage = null): string
```

Resolve o diretório de cache próprio deste processo — o `path` padrão do driver File e o
diretório em que ficam os templates compilados. Quando um projeto está montado
(`Bootgly\ABI\Context`), os candidatos são isolados sob `projects/<Name>/storage/`
(`projects/<Name>/storage/cache`, depois `projects/<Name>/storage/cache-<uid>`), ou em
`<BOOTGLY_STORAGE_DIR>/projects/<slug>/cache[-<uid>]` quando `BOOTGLY_STORAGE_DIR` é definida no
ambiente; fora de um
projeto montado eles resolvem na raiz `storage/` (`storage/cache`, depois `storage/cache-<uid>`).
Um diretório só é usado quando é um diretório comum do usuário atual em que ninguém mais pode
escrever, sob ancestrais que só o root ou esse usuário podem alterar; um ausente é criado só para
o dono (`0700`) dentro de um pai próprio. Ancestrais graváveis pelo grupo sem o sticky bit são
recusados com uma mensagem acionável recomendando `chmod +t <dir>` (`1775`) (ou `chmod g-w <dir>`).
Quando a árvore de storage não é confiável (o `storage/`
de outro usuário ou gravável pelo grupo, um bind mount de um usuário do host ou um ancestral não
confiável), o `locate()` recorre a um `bootgly-<uid>/<app>` privado (um por raiz de storage) no
diretório temporário do sistema (ou em `/tmp`) e emite um **aviso explícito uma vez por raiz de
storage rejeitada** via `Config::warn()` em `STDERR` quando `STDERR` é um recurso válido, fazendo
fallback para `error_log()` quando `STDERR` está fechado ou indisponível (como no modo Daemon),
nomeando o caminho rejeitado e o diretório de fallback para que permissões quebradas nunca caiam em
silêncio para `/tmp`. A raiz de storage é verificada como foi escrita, antes de ser resolvida: um
componente no caminho que pertence a outra pessoa, ou um diretório em que outros podem escrever
sem o sticky bit, mantém o processo fora dessa árvore. `$storage` é, por padrão, a raiz de storage
carregada (escopada por projeto quando montado), memorizada por UID efetivo e projeto montado: um
local na árvore de storage é mantido até `forget()` — sob um diretório compartilhado com sticky bit
(`/tmp/app/storage`), só enquanto a entrada logo abaixo dele continua o mesmo diretório do mesmo
dono —, enquanto um temporário é provado de novo a cada chamada. Um `$storage` relativo é tomado
do diretório de trabalho, e `/` mantém o seu próprio `/cache`; um componente dele que não existe —
no caminho escrito ou para onde um dos seus links leva — também mantém o processo fora dessa
árvore. O local é por processo e mantido enquanto ele atende: um processo só se muda quando
encontra a sua árvore de cache sumida ou não confiável — uma compilação de template depois que o
seu diretório `templates/` sumiu, uma escrita do File depois que o diretório de cache sumiu — e os
outros workers mantêm a árvore antiga até lá. Reinicie os workers depois de mudar as permissões de
`storage/`. Lança `RuntimeException`, nomeando os diretórios tentados, quando nem um diretório
temporário é confiável.

```php
Bootgly\ABI\Resources\Cache\Drivers\Shared::probe (): void
```

Anexa e valida antecipadamente o segmento de memória compartilhada, o semáforo System V e a
capacidade de escrita (verificando `ext-shmop`, `ext-sysvsem`, posse e permissões do segmento) em
vez de adiar o anexo para a primeira leitura/escrita. Sob o semáforo, `probe()` grava
alguns bytes em memória livre e os lê de volta, sem criar registro; em falha de capacidade, recupera
uma vez as entradas expiradas antes de lançar `RuntimeException` com código
`Shared::CAPACITY_ERROR`. Quando `$segment` é `0`, o `Shared` deriva a chave SysV a partir de
`Context::identify()`, do UID efetivo e da versão do formato, para que projetos montados distintos nunca compartilhem um
segmento. Lança `RuntimeException` em extensões ausentes, erros de permissão, falha ao anexar ou
segmento esgotado.

```php
Bootgly\ABI\Resources\Cache\Config::forget (): void
```

Descarta o diretório de cache localizado do usuário atual, para que o próximo `locate()` o
resolva de novo — para o código que encontrou o diretório sumido (um cache apagado à mão enquanto
o servidor atende). O cache de templates o chama quando a sua árvore sumiu e não pode ser refeita, ou agora pode ser
alterada por outro usuário; o driver File o chama na sua próxima escrita quando o diretório sumiu
(as leituras erram até lá).

```php
Bootgly\ABI\Resources\Cache\Config->located: bool
```

Se o `path` deste `Config` é o padrão localizado (nenhum `path` informado) em vez de um informado —
somente leitura.

```php
Bootgly\ABI\Resources\Cache\Config::trust (string $directory, int $EUID, bool $sticky = false): bool
```

Se o usuário `$EUID` pode confiar em `$directory` — a regra que `locate()` aplica a cada
candidato, e o cache de templates ao seu subdiretório `templates/`: um diretório comum (não um
link) desse usuário em que o grupo e os outros não podem escrever, sob ancestrais que só o root ou
esse usuário podem alterar (graváveis por grupo ou por todos apenas com o sticky bit). Todo
ancestral é verificado primeiro; depois ele **cria** um diretório ausente só para o dono (`0700`)
quando o pai é desse usuário — ou, com `$sticky` (o que `locate()` passa para o diretório
temporário do sistema), um pai do root com sticky bit — e não cria nada nos outros casos.

## Benchmarking

Faça profiling de cada driver em todo o conjunto de operações (store, fetch, increment,
tags, resolve, ...) com o caso de benchmark `Cache`:

```bash :toolbar="true";
./bootgly test benchmark Cache
```

Ele imprime uma matriz driver×operação (o mais rápido destacado) e salva os `.marks` em
`storage/tests/benchmarks/Cache/`. Drivers cujo backend não está disponível (extensão
ausente / servidor Redis inacessível) aparecem como **N/A**, então a execução continua
funcionando em instalações mínimas. Requer o repositório irmão `bootgly_benchmarks` clonado
ao lado de `bootgly`; veja o `Cache/README.md` dele para a lista de operações e flags de
ajuste.

## Próximas referências

- **[Configuração](/guide/configuration/overview/)** - carregue configs por escopo e valores `.env`.
- **[Performance](/guide/performance/overview/)** - ajuste workers, pools e concorrência.
- **[Banco KV](/manual/ADI/Databases/KV/overview/)** - envie comandos Redis pelo pool assíncrono do DBAL.
