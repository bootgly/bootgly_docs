# Observabilidade

O Bootgly traz uma stack de métricas nativa e sem dependências em `Bootgly\ACI\Observability`. Um
registro central `Observability` guarda **instrumentos** (counter, gauge, histogram) e **collectors**
(saúde de processo + runtime). Chamar `gather()` captura tudo em um `Snapshot`, que um **exporter**
converte em bytes (JSON, texto Prometheus, OTLP). O próprio servidor HTTP o expõe — uma sonda
`/health` embutida e um endpoint `/metrics` embutido que mescla as métricas de todos os workers. Tudo
é nativo — sem dependência
Composer, e o coletor vive uma camada abaixo do servidor web (`WPI` alimenta o `ACI`, nunca o
contrário).

## Endpoint de health embutido (probes K8s)

O servidor HTTP responde probes de health nativamente — sem rota, sem middleware, sem o
registry de Observability. Opte com o parâmetro `health:` do `HTTP_Server_CLI\Configs`:

```php
$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      health: '/health'   // ← endpoint de probe embutido (null = desativado, o default)
   )
);
```

`configure()` é variádico sobre value objects **Configs** — um por concern, em qualquer ordem — e todo
Configs aceita **apenas named arguments**: um `new HTTP_Server_CLI\Configs('0.0.0.0', 8080, 4)`
posicional levanta um `TypeError`.

Na plataforma Web (`Web\App`) ele vem **ligado por default** em `/health` — passe
`health: null` no `Web\App\Configs` entregue ao `configure()` para desativar.

```bash
curl -s http://127.0.0.1:8080/health
# {"status":"ok"}
```

O guard responde `GET`/`HEAD` no path exato configurado **antes do pipeline de
middlewares** — RateLimit, Authentication ou qualquer middleware do usuário jamais quebra
um probe — e sempre com `Cache-Control: no-store`. O body é deliberadamente mínimo: o
endpoint é à prova de middleware (auth não consegue protegê-lo), então nunca vaza
internals do processo; vitals ricos (pid, memória, conexões) vivem no endpoint de métricas
abaixo, que só os scrapers que você permitir conseguem ler. Um worker alcançável que
aceita e serve a requisição *é* o sinal de health, o que torna um único endpoint válido
para os dois probes do Kubernetes:

```yaml
livenessProbe:
  httpGet: { path: /health, port: 8080 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /health, port: 8080 }
  periodSeconds: 5
```

Quando configurado, o path do framework sombreia uma rota idêntica do usuário. Readiness
profunda (pings de banco, profundidade de fila) continua sendo responsabilidade da
aplicação.

## Sirva `/metrics`

O servidor HTTP serve as próprias métricas — sem rota, sem registro para montar. Ligue o endpoint com
o parâmetro `metrics:` de `HTTP_Server_CLI\Configs`:

```php
$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      metrics: '/metrics'   // ← endpoint de métricas embutido (null = desligado, o padrão)
   )
);
```

Faça o scrape a partir do mesmo host:

```bash
# Exposição em texto Prometheus (v0.0.4) por padrão:
curl -s http://127.0.0.1:8080/metrics
# # HELP http_requests_total Total HTTP requests handled.
# # TYPE http_requests_total counter
# http_requests_total 1024
# # TYPE server_connections_accepted_total counter
# server_connections_accepted_total{transport="tcp"} 980
# # TYPE process_memory_bytes gauge
# process_memory_bytes{pid="12345"} 6291456
# ...

# …ou o documento do exporter JSON, quando você pede:
curl -s -H 'Accept: application/json' http://127.0.0.1:8080/metrics
# {"timestamp":...,"metrics":{"http_requests_total":{...}, ...}}
```

O que o endpoint faz:

- **Roda antes do pipeline de middlewares**, como a sonda de health: nenhum middleware ou rota vê
  uma requisição a ele. O caminho casa com barras finais e com qualquer query (`/metrics/`,
  `/metrics?x=1`); `GET` e `HEAD` fazem o scrape, qualquer outro método recebe `404`.
- **Todos os workers, mesclados.** Um scrape cai em um worker; ele responde com as próprias métricas
  ao vivo mais o snapshot mais recente de cada outro worker (veja *Como as métricas dos workers se
  mesclam*, abaixo).
- **Tudo o que um worker mede.** Ligá-lo liga `collectors` (séries de transporte e de atraso do loop),
  e cada worker registra as métricas de requisição HTTP (`Telemetry`), a menos que a sua aplicação já
  as tenha ligado no registro dela. O registro é `Observability::$Instance`, com os collectors
  `Process` e `Runtime` — qualquer instrumento que você empurrar nele também é exportado.
- **Nunca em cache**: todo scrape que ele responde leva `Cache-Control: no-store`.
- **Desligado não custa nada mensurável**: com `metrics: null` o único trabalho que sobra é uma
  comparação com `null` por requisição.

O caminho é um único caminho absoluto exato — sem query, fragmento, espaço, segmento vazio ou barra
final — e não pode ser o caminho de `health`; qualquer outra coisa é recusada ao montar os Configs. Na
plataforma Web, passe as mesmas opções em `Web\App\Configs`.

### Quem pode fazer scrape

Por padrão só **este host** pode fazer scrape: o peer do socket precisa ser um endereço de loopback
(`127.0.0.0/8` ou `::1`), e nenhum token é pedido. Abra-o para os seus scrapers com uma política
`Access` — os endereços de onde eles conectam, e um token Bearer:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Access;

$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      metrics: '/metrics',
      Access: new Access(
         allow: ['10.0.0.0/8', 'fd00::/8'],     // literais de IP e faixas CIDR, IPv4 e IPv6
         token: getenv('METRICS_TOKEN') ?: null  // ≥ 32 caracteres, ex.: bin2hex(random_bytes(32))
      )
   )
);
```

```bash
curl -s -H "Authorization: Bearer $METRICS_TOKEN" http://10.0.0.8:8080/metrics
```

- A política decide pelo **peer do socket** — nunca por um endereço que o cliente escreveu num
  cabeçalho — e compara o token em tempo constante.
- Um scrape que a política recusa é respondido com **`404` e corpo vazio**: nenhuma métrica, e nada
  que distinga um token errado de um ausente. Ele ainda conta em `http_responses_total{class="4xx"}`.
- Uma política que deixaria **qualquer** endereço fazer scrape sem token (`0.0.0.0/0`, `::/0`, ou
  faixas que somam isso) é recusada ao montar os Configs. Com token, qualquer faixa é aceita.
- Sem token o servidor registra um aviso ao iniciar, citando o caminho e os endereços permitidos.

### Atrás de um proxy reverso

Um proxy reverso conecta do próprio endereço — muitas vezes loopback — então o peer do socket que a
política vê é o proxy, não o cliente. Duas regras mantêm o endpoint privado:

1. **Uma requisição que carrega um cabeçalho de encaminhamento** (`Forwarded`, `X-Forwarded-For`,
   `X-Real-IP`, `Via`, e as variantes de CDN como `CF-Connecting-IP`) veio por um proxy: ela só é
   aceita **com o token**, seja qual for o peer.
2. **Nunca encaminhe o caminho** para um servidor sem token — um proxy que não adiciona cabeçalho de
   encaminhamento pareceria um scraper local. Bloqueie-o no proxy:

```nginx
location = /metrics { return 404; }
```

Se o Prometheus fizer o scrape através do proxy, permita o endereço do proxy e defina um token.

### Em um container

Dentro de um container o scraper não está no loopback: permita a rede dele e defina um token, depois
publique a porta só onde o scraper roda.

```php
Access: new Access(allow: ['172.16.0.0/12'], token: getenv('METRICS_TOKEN') ?: null)
```

### Como as métricas dos workers se mesclam

Cada worker grava o seu registro em `projects/<Name>/storage/observability/<instância>/worker-<pid>.json`
quando um projeto está montado (ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente; `storage/observability/<instância>/worker-<pid>.json` fora de projeto) a cada 5
segundos e quando para (`<instância>` é o id de estado do servidor, ex.: `HTTP_Server_CLI.8080`, ou
`Demo~HTTP_Server_CLI.8080` num projeto). O master cria o diretório só para o dono (`0700`) antes de
os workers subirem, e cada arquivo é `0600`, gravado atomicamente. Um servidor cujo diretório é um
link, pertence a outro usuário ou está aberto a outros se recusa a iniciar, dizendo o motivo; iniciado
como root com um `user`, o diretório é criado para esse usuário.

- **Contadores nunca voltam.** Quando um worker sai — reciclado, quebrado ou morto — o master dobra
  os contadores e histogramas dele nos totais aposentados da instância, então as somas mescladas
  continuam crescendo. O worker que responde um scrape grava antes o snapshot que expõe, então o
  próximo scrape — seja qual for o worker que o responde — nunca mostra menos. Gauges e séries rotuladas por `pid` (os collectors de processo) saem com o
  processo.
- **Um worker que não consegue gravar o seu snapshot** (o diretório removido ou somente leitura,
  um disco cheio) responde os scrapes que chegam a ele com `503` (corpo vazio, `no-store`) até uma
  gravação dar certo, e registra um aviso citando o diretório e a causa — um por sequência de
  falhas, e mais um só quando a causa muda (um disco cheio é uma causa só, por mais gravações que
  recuse) — alerte sobre scrapes que falham, não só sobre séries ausentes.
- **Uma amostra `NaN` ou infinita não é falha.** O texto mostra `NaN`, `+Inf` ou `-Inf`; JSON não
  guarda esse número, então o documento JSON grava o mesmo token como string (`"value": "NaN"`) e
  se marca com `"finite": false`.
- **Um worker que morre sem parar** perde no máximo os últimos 5 segundos.
- **Um restart ou um reload começa do zero** — um reset de contador, que `rate()` lê como tal.
- **Reciclar adiciona séries de `pid`**: cada worker novo traz as próprias séries
  `process_*{pid=…}`. Com reciclagem agressiva de `maxRequests`, agregue-as por `sum without (pid)`.
- Uma parada ordenada remove o diretório da instância.

> [!NOTE]
> O projeto demo liga o endpoint (`metrics: '/metrics'`). O conjunto de rotas `Observability` dele
> (`router/routes/Observability.routes.php`) mantém uma rota `/health` mais rica (pid, uptime e
> memória deste worker) e faz o bridge dos contadores de socket no mesmo registro, então eles também
> são exportados.

## Registre suas próprias métricas

Crie instrumentos e registre-os em um registro. Há três tipos:

```php
use Bootgly\ACI\Observability;
use Bootgly\ACI\Observability\Metrics\Counter;
use Bootgly\ACI\Observability\Metrics\Gauge;
use Bootgly\ACI\Observability\Metrics\Histogram;

$O = new Observability();

$Requests = new Counter(name: 'http_requests_total', help: 'Total de requisições.', labels: ['method' => 'GET']);
$Workers  = new Gauge(name: 'workers_active', help: 'Workers ativos.');
$Latency  = new Histogram(name: 'request_duration_seconds', help: 'Latência das requisições.');

$O->Metrics->push($Requests)->push($Workers)->push($Latency);

$Requests->increment();        // +1 (counters são monotônicos; deltas negativos lançam erro)
$Workers->set(8.0);            // valor absoluto (também increment()/decrement())
$Latency->observe(0.042);      // uma observação nos buckets
```

Um **counter** só sobe (totais). Um **gauge** é um valor que se move nos dois sentidos. Um
**histogram** agrupa observações em buckets — seus buckets padrão são os do Prometheus
(`0.005s … 10s`), substitua com `buckets:`. Instrumentos com o mesmo `name` mas `labels` diferentes
viram séries distintas sob aquele nome.

> [!NOTE]
> Torne o registro acessível de qualquer lugar atribuindo a instância global opcional:
> `Observability::$Instance = $O;`. As rotas e o bridge de métricas então compartilham um registro.

## Colete saúde de processo & runtime

`new Observability()` registra automaticamente dois **collectors**, então um snapshot já traz
auto-saúde de fábrica (cada série é rotulada pelo `pid` do processo que a coleta — um registro
criado antes do fork rotula cada worker com o seu —, para que as séries dos workers permaneçam
distintas ao mesclar):

| Collector | Métricas |
|---|---|
| `Process` | `process_memory_bytes`, `process_memory_peak_bytes`, `process_cpu_seconds_total`, `process_uptime_seconds`, `process_open_fds` |
| `Runtime` | `runtime_gc_runs_total`, `runtime_gc_collected_total`, `runtime_included_files`, `runtime_opcache_memory_used_bytes`, `runtime_opcache_hit_rate` |

Eles leem apenas builtins do PHP e `/proc/self` — nunca classes de camadas superiores. Passe
`new Observability(collectors: false)` para um registro puro, sem métricas de saúde.

## Colete métricas de transporte e de atraso do loop

Os servidores TCP e UDP contam o próprio tráfego. Transforme essas contagens em métricas com
`collectors:` — todo servidor construído sobre eles o aceita (`TCP_Server_CLI`, `UDP_Server_CLI` e,
via TCP, `HTTP_Server_CLI` e `WS_Server_CLI`):

```php
use Bootgly\ACI\Observability;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

// O registro para o qual os workers reportam — criado antes do start(), então todo worker o herda
Observability::$Instance = new Observability;

$HTTP_Server_CLI->configure(
   new HTTP_Server_CLI\Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 4,
      collectors: true   // ← métricas de transporte + atraso do loop em cada worker (false = o padrão)
   )
);
```

Cada worker registra estas séries em `Observability::$Instance` ao subir (e cria um registro quando
nenhum foi definido):

| Métrica | Tipo | O que conta |
|---|---|---|
| `server_connections_accepted_total` | counter | Conexões (UDP: peers) que o servidor admitiu |
| `server_connections_closed_total` | counter | Conexões (peers) admitidas que foram fechadas |
| `server_connections_active` | gauge | Conexões (peers) admitidas abertas agora |
| `server_connections_refused_total{reason}` | counter | Conexões (UDP: datagramas de peers novos) recusadas, por `reason` |
| `server_received_bytes_total` / `server_sent_bytes_total` | counter | Bytes recebidos / enviados |
| `server_received_datagrams_total` / `server_sent_datagrams_total` | counter | Datagramas recebidos / enviados (só UDP) |
| `event_loop_lag_seconds` | histogram | Quanto atrasado o loop de eventos do worker roda um timer devido a cada 0,1 s |
| `event_loop_poll_scanning` | gauge | `1` enquanto a varredura de todos os watchers a cada espera do PHP 8.6 está ligada (só no loop `Poll`) |
| `event_loop_poll_forced_rearms_total` | counter | Rearmes (`EPOLL_CTL_MOD`) que o loop `Poll` fez após despertares |
| `event_loop_poll_exemptions_total` | counter | Leituras do `Poll` que dispensaram o rearme via `Drain` |
| `event_loop_poll_revisits_total` | counter | Despachos de donos customizados do `Poll` repetidos por bytes em buffer |

As séries `event_loop_poll_*` só existem em workers TCP rodando o loop
[Poll](/manual/WPI/Events/Poll/overview/#prontidao-edge-triggered-no-epoll) (PHP 8.6+).
Toda série leva `transport="tcp"` ou `transport="udp"` (as séries `event_loop_*` não têm rótulo) e
nenhum `pid`: cada uma é um total por worker que se soma no total da frota quando os snapshots dos
workers são mesclados. Os motivos de recusa existem zerados desde o primeiro scrape:

- **TCP** — `accept` (a chamada de accept falhou), `peer` (endereço do peer ilegível), `blacklist`,
  `capacity` (`maxConnections`), `headroom` (a reserva de descritores), `ip`
  (`maxConnectionsPerIP`), `handshakes` (handshakes TLS pendentes demais), `loop` (o loop de
  eventos não tinha espaço para o socket).
- **UDP** — `peer`, `blacklist`, `capacity`, `ip`, `rollback` (uma admissão desfeita antes de
  terminar), `budget` (a admissão esgotou seu trabalho limitado).

Uma conexão TCP conta como aceita assim que é registrada, então uma recusa `loop` também conta como
aceita e fechada — `accepted − closed` é sempre igual a `active`. Um peer UDP conta como aceito só
quando sua admissão é definitiva, e como fechado quando é esquecido (fechado e liberado, ou expirado).
Os bytes contam o que uma escrita entregou, nunca o que ela tentou.

Os totais vivem enquanto o worker vive: `stats reset` no console nunca os zera, e um worker
substituído recomeça do zero, o que um consumidor ciente de contadores (o `rate()` do Prometheus) lê
como um reset. Com `collectors: false` nenhum instrumento, registro ou timer é criado; o único custo
que resta são dois incrementos inteiros por datagrama UDP recebido ou enviado, um por conexão
aceita, fechada ou recusada, e uma entrada de weak map por peer UDP admitido.

O histograma de atraso arma um timer recorrente no loop de eventos do worker, que entrega a cada
execução o instante em que ela era devida. Cada execução observa o quanto passou desse instante: um
callback, uma chamada bloqueante ou uma passada longa que segura o loop aparece como atraso. Uma
parada de S segundos registra pelo menos S − 0,1 s; uma mais curta que 0,1 s só é registrada quando
se sobrepõe a um ponto devido.

## Bridge dos contadores existentes do servidor

O servidor web já conta leituras, escritas, bytes e erros de socket (`Connections::$stats`). Exponha-os
como instrumentos **observáveis** — um callback que lê o valor ao vivo no momento do snapshot. É assim
que o `WPI` alimenta o `ACI` sem o coletor jamais importar o servidor:

```php
use Bootgly\ACI\Observability\Metrics\Counter;
use Bootgly\WPI\Interfaces\TCP_Server_CLI\Connections;

Connections::$stats = true;   // habilita os contadores de socket do servidor (lazy, como o comando `stats`)

$O->Metrics
   ->push(new Counter(name: 'http_bytes_read_total',    help: 'Bytes lidos.',     observe: static fn () => Connections::$read))
   ->push(new Counter(name: 'http_bytes_written_total', help: 'Bytes escritos.',  observe: static fn () => Connections::$written));
```

Como os contadores são por processo após o fork, cada worker reporta seus próprios totais — mesclar os
arquivos por-worker os soma em um total da frota. `Gauge` aceita o mesmo callback `observe:`.

## Acompanhe quanto do reactor o trabalho deferido está usando

Todo `$Response->wait($socket)` estaciona uma Fiber no próprio descritor dela dentro do event loop, e
esses descritores dividem um único orçamento com as suas conexões de cliente. `Select::$parked` é a
**marca máxima** dessa população — o maior número de waiters agendados que o reactor já segurou ao
mesmo tempo, desde que o worker subiu:

```php
use Bootgly\ACI\Observability\Metrics\Gauge;
use Bootgly\WPI\Events\Select;
use Bootgly\WPI\Nodes\HTTP_Server_CLI;

$O->Metrics->push(new Gauge(
   name: 'reactor_parked_peak',
   help: 'Máximo de waiters agendados que este reactor segurou de uma vez.',
   // ? `$Event` é um static tipado: proteja com isSet() para que um snapshot
   //   tirado antes do reactor existir leia 0 em vez de levantar um Error.
   observe: static fn () => isSet(HTTP_Server_CLI::$Event)
      && HTTP_Server_CLI::$Event instanceof Select
         ? HTTP_Server_CLI::$Event->parked
         : 0
));
```

Uma aplicação síncrona reporta `0` para sempre — nada é agendado. Um valor subindo em direção ao teto
de 1000 descritores do selector é o aviso antecipado de que o trabalho deferido está espremendo as
conexões novas: passado esse teto o reactor recusa a espera e o handler deferido falha em vez de
estacionar.

Leia como pico, não como nível. Amostrar a contagem ao vivo de dentro de uma requisição quase sempre
devolve `1` — a geração do próprio chamador —, e é por isso que uma medição pontual não distingue um
reactor ocupado de um ocioso, e que um teste de carga que "não mostrou nada" pode simplesmente nunca
ter enchido as filas.

## Registre métricas de requisição HTTP

`Telemetry` registra métricas por requisição pela admissão de requisições do servidor HTTP — o
servidor entrega cada requisição a ela quando chega e avisa quando a requisição termina. Uma chamada
`boot()` o conecta a um registro:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Telemetry;

new Telemetry($O)->boot();
```

Ele registra `http_requests_total`, `http_responses_total{class}` (`2xx`, `4xx`, …),
`http_request_duration_seconds` (histograma) e `http_requests_in_flight`.

> [!IMPORTANT]
> **`http_requests_total` e `sum(http_responses_total)` não deveriam bater.**
>
> Uma requisição cujo cliente desconectou, ou cujo trabalho deferido foi derrubado antes de uma
> resposta se tornar observável, continua contando como requisição: incrementa
> `http_requests_total`, tem a duração observada e sai de `http_requests_in_flight`. Mas ela não
> tem status, e o Bootgly não inventa um — não existe `499` sintético —, então ela não soma nada
> em `http_responses_total`. Já uma requisição que um listener de `Received` recusa é
> respondida — `500`, ou `503` numa recusa do orçamento do worker — e conta nessa classe.
>
> A diferença é, portanto, um sinal real e não um erro de contabilidade:
>
> ```promql
> http_requests_total - sum(http_responses_total)
> ```
>
> é o número de exchanges que terminaram sem resposta observável. Um fluxo baixo e constante é
> normal (clientes somem no meio da requisição mesmo). Um salto significa que clientes estão
> abandonando requisições ou que um worker está derrubando trabalho deferido — vale correlacionar
> com o histograma de duração, já que ambos apontam para as mesmas requisições.

> [!NOTE]
> Até o `boot()` o servidor não admite nada — o hot path não é afetado quando a telemetria está
> desligada. Com a telemetria ligada, toda requisição é acompanhada da admissão até o fim, síncrona,
> adiada ou cancelada, então a duração é exata em qualquer caso; o registro por requisição é leve em
> alocação (counters/gauge são acumuladores escalares expostos por instrumentos *observáveis*; só o
> histograma de duração registra por requisição).
>
> A telemetria não liga os eventos públicos `Received`/`Handled`: os listeners dela nesses eventos
> são passivos (veja [Escute sem ligar trabalho extra](/guide/events/overview/#escute-sem-ligar-trabalho-extra)).
> Nem tira as rotas declaradas com `cache:` do cache de rotas: uma requisição servida por ele é
> registrada como qualquer outra, com o status e a duração dela.

## Exporte um snapshot

`gather()` constrói um `Snapshot`; um exporter o codifica. O exporter JSON emite um documento
`{timestamp, metrics}` (valores float preservados, ex.: `5.0`):

```php
use Bootgly\ACI\Observability\Exporters\JSON;

$Snapshot = $O->gather();
$json = $O->export(new JSON);     // atalho para (new JSON)->export($O->gather())
```

## Snapshots por conta própria

O endpoint embutido faz a mescla por worker para você. Para guardar snapshots em outro lugar — outro
processo, um sidecar — `dump()` grava um atomicamente (temp + rename, só para o dono `0600` por
padrão):

```php
use Bootgly\ACI\Observability\Exporters\JSON;

$O->dump(new JSON, "$dir/worker-" . getmypid() . ".json");
```

`Snapshot->merge()` soma valores de counter/gauge e adiciona buckets/sum/count de histogramas para
séries com o mesmo nome **e** labels; séries com labels diferentes ficam lado a lado.

> [!NOTE]
> `Observability::aggregate()` — um glob-e-merge de arquivos de dump — está depreciado desde a 1.4.0:
> o endpoint embutido mescla os workers sozinho, e nunca deixa um contador voltar quando um worker
> sai. Ele fica até a 2.0.

## Faça scrape com o Prometheus

Aponte um job de scrape para o endpoint — com o token num arquivo, nunca no próprio job:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: bootgly
    metrics_path: /metrics
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/bootgly.token
    static_configs:
      - targets: ['10.0.0.8:8080']
```

No mesmo host, com a política padrão (loopback, sem token), só `static_configs` basta.

O exporter `Prometheus` também pode ser usado diretamente — cabeçalhos `# HELP`/`# TYPE`, uma linha
por série, histogramas expandidos em `_bucket`/`_sum`/`_count`:

```php
use Bootgly\ACI\Observability\Exporters\Prometheus;

echo $O->export(new Prometheus);
# # HELP http_requests_total Total requests.
# # TYPE http_requests_total counter
# http_requests_total{method="GET"} 5
```

Passe `new Prometheus(namespace: 'bootgly')` para prefixar o nome de toda métrica.

## Faça push com OpenTelemetry (OTLP)

Para pipelines de push, codifique o snapshot como OTLP/HTTP JSON e faça POST num collector. O encoder
é puro (ACI — counter → `sum`, gauge → `gauge`, histogram → `histogram`):

```php
use Bootgly\ACI\Observability\Exporters\OTLP;

$body = $O->export(new OTLP(service: 'my-service'));
```

O Bootgly traz um script de envio pronto que mescla os snapshots dos workers do servidor em execução —
como o endpoint faz — e faz um POST. Rode-o num intervalo (cron / systemd-timer), a partir da raiz do
Bootgly, como o usuário de runtime do servidor (o diretório de snapshots é só do dono):

```bash
cd /path/to/bootgly
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318 \
OTEL_SERVICE_NAME=my-service \
php scripts/observability-ship.php
# observability-ship: POST http://collector:4318/v1/metrics → HTTP 200
```

Ele lê a única instância de servidor em `storage/observability/`; com várias, nomeie a que deve ser
enviada com `BOOTGLY_OBSERVABILITY_DIR`. O servidor precisa rodar com o endpoint de métricas ligado —
é aí que os workers gravam os snapshots, haja scrape ou não.

## Referência

```php
new Observability (bool $collectors = true)
```
O registro. Guarda `Metrics` e `Collectors` públicos; quando `$collectors` é true (padrão) registra
automaticamente os collectors de saúde `Process` + `Runtime`. O estático `$Instance` é um handle
compartilhado opcional.

```php
Observability->gather (): Snapshot
```
Lê todo instrumento e roda todo collector em um único `Snapshot` pontual.

```php
Observability->export (Exporter $Exporter): string
```
Codifica o snapshot atual através de um exporter (atalho para `$Exporter->export($this->gather())`).

```php
Observability->dump (Exporter $Exporter, string $path, int $permissions = 0600, bool $durable = true): bool
```
Faz gather, codifica e grava o snapshot de forma atômica em `$path` (temp + rename, criando o
diretório), com modo `$permissions` (só para o dono por padrão). `$durable: false` pula a
sincronização com o disco — para um snapshot regravado a cada poucos segundos.

```php
Observability::aggregate (string $pattern, float $maxAge = 0.0): Snapshot
```
**Depreciado desde a 1.4.0** (removido na 2.0) — o endpoint de métricas do servidor HTTP mescla os
workers sozinho. Lê e mescla todo snapshot JSON que casa com o glob `$pattern`; quando `$maxAge > 0`,
arquivos mais antigos que isso (em segundos) são ignorados.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Access (array $allow = ['127.0.0.0/8', '::1'], null|string $token = null)
```
Quem pode fazer scrape do endpoint de métricas (`HTTP_Server_CLI\Configs(Access:)`). `$allow` lista
literais de IP e faixas CIDR (IPv4, IPv6, IPv4-mapeado) dos peers de socket permitidos; `$token` é o
token Bearer que todo scrape precisa carregar — um `b64token` da RFC 6750 com pelo menos
`Access::LENGTH` (32) caracteres. Lança `InvalidArgumentException` com `$allow` vazio ou malformado,
um token curto ou malformado, ou faixas que cobrem todo IPv4 ou todo IPv6 sem token. O token nunca
aparece num dump nem num trace. `$allow` é público; `$guarded` diz se um token é exigido.

```php
Access->authorize (string $peer, string $token, bool $forwarded): bool
```
Decide um scrape: o peer do socket precisa cair em `$allow`; com token definido, `$token` (a
credencial Bearer que a requisição trouxe, `''` se nenhuma) precisa ser igual a ele, comparado em
tempo constante; sem token, uma requisição `$forwarded` (que carrega um cabeçalho de encaminhamento)
é recusada.

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Census (string $directory)
```
Os snapshots por worker de uma instância de servidor (`projects/<Name>/storage/observability/<instância>/`
quando um projeto está montado — ou `<BOOTGLY_STORAGE_DIR>/projects/<slug>/...` quando `BOOTGLY_STORAGE_DIR` é definida no ambiente — ou `storage/observability/<instância>/` fora de projeto), como o
endpoint e o script de envio os leem. `$directory` e `$failure` (a causa da última gravação deste
worker que falhou — `no such directory`, `Permission denied`, `No space left on device`, … — ou
`null`) são públicos; constantes `INTERVAL` (5 s entre gravações), `AGE` (30 s,
depois dos quais o arquivo de um worker morto guarda só os contadores), `KEEP` (300 s em que uma
dobra é lembrada), `BYTES` (maior arquivo lido).

```php
Census::encode (Snapshot $Snapshot): string
```
Codifica um snapshot como uma linha JSON — o documento `{timestamp, metrics}` do exporter JSON,
como o arquivo de um worker o guarda e como o endpoint responde a `Accept: application/json`. JSON
não guarda `NaN` nem infinito: só quando o snapshot tem um, cada valor ou soma de histograma não
finito é gravado como o token que a exposição em texto imprime (`"NaN"`, `"+Inf"`, `"-Inf"`), num
documento marcado com `"finite": false`, que o census lê de volta como o número. Um snapshot
finito é codificado exatamente como o exporter JSON o codifica. Retorna `''` quando o snapshot não
vira JSON nem assim (UTF-8 inválido, ou um número não finito fora de um valor ou de uma soma de
histograma).

```php
Census->write (Snapshot $Snapshot): bool
```
Grava o snapshot deste worker em `worker-<pid>.json` (`0600`, atômico). Nunca cria o diretório: uma
gravação num diretório ausente retorna `false`. Uma amostra não finita é gravada como o seu token
(`Census::encode()`): não é falha. Uma gravação que falha define `$failure` com a causa e registra
um aviso por sequência de falhas, e mais um só quando a causa muda. A causa é o motivo do PHP sem a
contagem de bytes que uma gravação recusada cita, então um disco cheio gera um aviso, não um por
gravação. A próxima gravação que der certo, ou uma recusada pelo tamanho, encerra a sequência e
limpa `$failure`. Um snapshot maior que `BYTES` é recusado sem aviso e deixa `$failure` em `null`.

```php
Census->Published: null|Snapshot
```
O último snapshot que este worker gravou: `Census->write()` o define só quando o arquivo é gravado,
então ele é `null` até a primeira gravação dar certo. Uma gravação que falha, ou uma recusada pelo
tamanho (`BYTES`), o deixa como estava. Quando o snapshot do próprio scrape é recusado pelo
tamanho, o endpoint mescla este no lugar dele (um snapshot vazio enquanto ainda for `null`).
Somente leitura: só `write()` o define.

```php
Census->merge (Snapshot $Live): Snapshot
```
Mescla o snapshot ao vivo de um worker com o arquivo de cada outro worker e os totais aposentados.
Fora de um worker (o script de envio), passe um `new Snapshot` vazio.

```php
Census->fold (array $PIDs): int
```
Só no master: dobra os contadores e histogramas de cada worker fora de `$PIDs` em `retired.json` e
remove o arquivo dele; retorna quantos foram dobrados.

```php
Census->clear (): void
```
Esvazia o diretório: arquivos dos workers, totais aposentados e arquivos temporários que sobraram.

```php
Census->remove (): bool
```
Esvazia e remove o diretório; `true` quando ele deixou de existir.

```php
new Counter (string $name, string $help = '', array $labels = [], null|Closure $observe = null)
```
Total monotônico. `increment(int|float $by = 1): void` (negativo lança); `read(): array`. Com
`observe:` definido, `read()` puxa o total ao vivo do callback.

```php
new Gauge (string $name, string $help = '', array $labels = [], null|Closure $observe = null)
```
Um valor que se move nos dois sentidos. `set(float): void`, `increment($by = 1)`, `decrement($by = 1)`,
`read(): array`. Com `observe:`, `read()` puxa o valor ao vivo.

```php
new Histogram (string $name, string $help = '', array $labels = [], array $buckets = Histogram::BUCKETS)
```
Agrupa observações em buckets. `observe(float): void`; `read()` retorna buckets cumulativos
`le => count` (mais um total `+Inf`), `sum` e `count`. `Histogram::BUCKETS` é a escada padrão do
Prometheus.

```php
Observability\Collector
```
Fonte abstrata: `collect(): array`. Concretos `Collectors\Process` e `Collectors\Runtime`, cujas
séries levam o `pid` do processo que as coleta. A coleção `Collectors` expõe
`push(Collector): self` e `collect(): array`; duas fontes que reportam um mesmo nome de métrica com
o mesmo tipo se mesclam em uma métrica com as séries de ambas (uma métrica homônima de outro tipo é
descartada, e uma série cujos labels a métrica já tem mantém a primeira leitura). `gather()` mescla
instrumentos e collectors do mesmo jeito, com o instrumento vencendo num conflito de tipo ou nos
mesmos labels. O estático `Collectors::fold(array $metrics, array $incoming): array` é essa mescla,
para métricas lidas em um processo.

```php
new Observability\Probes\Transport (Metrics $Metrics, Closure $Accepted, Closure $Closed, Closure $Active, Closure $Refused, array $reasons, Closure $Received, Closure $Sent, array $labels = [], null|Closure $Arrivals = null, null|Closure $Departures = null)
```
Registra as séries de transporte de um servidor em `$Metrics` como instrumentos observáveis: cada
closure retorna o total atual do servidor e só é lida quando um snapshot é coletado.
`$Refused(string $reason)` responde por todo nome em `$reasons`, uma série
`server_connections_refused_total` para cada. `$Arrivals`/`$Departures` acrescentam as séries de
datagramas. Os servidores o criam sozinhos quando `collectors:` está ligado.

```php
new Observability\Probes\Lag (Metrics $Metrics, Repeating $Loop, float $interval = Lag::INTERVAL, array $buckets = Lag::BUCKETS, array $labels = [])
```
Registra o histograma `event_loop_lag_seconds` e arma um timer recorrente em `$Loop` a cada
`$interval` segundos (padrão `0.1`; no mínimo `0.001`, senão `InvalidArgumentException`). Cada
execução observa `now − due`, onde `due` é o instante que o loop lhe entrega (veja
`Repeating::repeat()`). `Lag::BUCKETS` vai de 1 ms a 10 s. A
propriedade pública `$timer` é o id do timer, para `$Loop->cancel()`.

```php
Observability\Data\Snapshot
```
DTO: `$timestamp` e `$metrics` públicos (séries agrupadas por nome). `merge(Snapshot): self` funde
outro snapshot (aditivo em nome+labels iguais); o estático `import(array): self` reconstrói um a
partir de um documento decodificado.

```php
Observability\Exporters\JSON
```
Implementa `Observability\Exporter` (`export(Snapshot): string`). Emite um documento JSON
`{timestamp, metrics}` terminado por nova linha, preservando os valores float.

```php
new Observability\Exporters\Prometheus (string $namespace = '')
```
Implementa `Exporter`. Renderiza o texto de exposição Prometheus (v0.0.4): `# HELP`/`# TYPE` + uma
amostra por série; histogramas expandem em `_bucket{le=…}` cumulativo mais `_sum`/`_count`.
`$namespace` prefixa todo nome de métrica.

```php
new Observability\Exporters\OTLP (string $service = 'bootgly', string $scope = 'bootgly.observability')
```
Implementa `Exporter`. Renderiza uma requisição de métricas OTLP/HTTP em JSON (sem protobuf):
counters → `sum` cumulativo monotônico, gauges → `gauge`, histogramas → `histogram` com
`bucketCounts` de-cumulados + `explicitBounds`; campos int64 (`timeUnixNano`, `count`,
`bucketCounts`) são strings. Enviado a um collector por `scripts/observability-ship.php`. Um double
`NaN` ou infinito é gravado como a string que o mapeamento JSON do proto3 dá a ele (`"NaN"`,
`"Infinity"`, `"-Infinity"`); `export()` retorna `''` só para um snapshot que não vira JSON nem
assim (UTF-8 inválido).

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Telemetry (Observability $Observability)
```
Registra os instrumentos de requisição HTTP no registro; `boot(): void` a registra na admissão de
requisições do servidor — mais listeners passivos de `Request\Events::Received`/`Handled` para pares
que o seu próprio código emite à mão — para registrar `http_requests_total`,
`http_responses_total{class}`, `http_request_duration_seconds` e `http_requests_in_flight`. Desligado
até `boot()` (o servidor não admite requisições enquanto nada observa a admissão).

- **Camadas** — `ACI\Observability` depende apenas do ABI e de si mesmo; os `Collectors` leem builtins
  do PHP e `/proc/self`, nunca `ACI\Process` ou qualquer classe `WPI`. O servidor o alimenta através de
  instrumentos observáveis — sem dependência reversa `ACI → WPI`.

## Próximas referências

- **[Logging](/guide/logging/overview/)** — o pipeline `ACI` irmão que compartilha o modelo de pipe/sink.
- **[Eventos](/guide/events/overview/)** — o barramento de eventos do ABI (`Worker::Boot`) usado para configuração por-worker.
- **[Performance](/guide/performance/overview/)** — os padrões de alocação-zero que estes instrumentos seguem.
