# HTTP/2

O HTTP Server CLI do Bootgly fala **HTTP/2** (RFC 9113) nativamente — framing binário,
compressão de headers HPACK (RFC 7541), multiplexação de streams e controle de fluxo,
tudo implementado como componentes Bootgly sem dependências. Sem extensão, sem proxy,
sem pacote de terceiros.

Suas rotas não mudam: o mesmo handler atende conexões HTTP/1.1 e HTTP/2. O protocolo é
negociado por conexão e a multiplexação é resolvida dentro do servidor — o handler
continua vendo um `$Request` e retornando um `$Response`.

Há duas formas de uma conexão virar HTTP/2:

- **h2 sobre TLS (ALPN)** — browsers e clientes HTTP negociam `h2` durante o handshake
  TLS. Habilitado por padrão assim que o servidor é configurado com `secure`.
- **h2c prior knowledge** — HTTP/2 em texto claro: o cliente abre a conexão com o
  preface HTTP/2 (`PRI * HTTP/2.0`). Habilitado por padrão, zero configuração. É o que
  `curl --http2-prior-knowledge`, ferramentas estilo gRPC e load testers usam.

> O caminho de Upgrade do HTTP/1.1 (`Upgrade: h2c` + 101) **não** é implementado — a
> RFC 9113 o deprecou, e nenhum cliente moderno o utiliza.

## Servir HTTP/2 em texto claro (h2c)

Nada para habilitar. Suba o servidor normalmente:

```php
use Generator;

use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;

$HTTP_Server_CLI = new HTTP_Server_CLI;
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 8
   )
);
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      return $Response->send("Servido via {$Request->protocol}");
   }
);
$HTTP_Server_CLI->start();
```

Verifique com curl — a mesma rota responde nos dois protocolos:

```bash
# HTTP/2 com prior knowledge (texto claro)
curl -s --http2-prior-knowledge http://127.0.0.1:8080/ -w '\n%{http_version}\n'
# Servido via HTTP/2
# 2

# HTTP/1.1 puro continua funcionando na mesma porta
curl -s http://127.0.0.1:8080/ -w '\n%{http_version}\n'
# Servido via HTTP/1.1
# 1.1
```

A troca não custa nada ao hot path do HTTP/1.1: a sondagem do preface de 24 bytes é uma
única comparação de caractere na primeira leitura da conexão.

## Servir HTTP/2 sobre TLS (ALPN)

Passe um contexto TLS em `secure` no Configs do servidor — o ALPN com `h2,http/1.1` é anunciado
automaticamente:

```php
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8443,
      workers: 8,
      secure: [
         'local_cert' => '/caminho/para/cert.pem',
         'local_pk' => '/caminho/para/key.pem',
      ]
   )
);
```

Browsers e curl negociam `h2` no handshake TLS; clientes que só oferecem `http/1.1`
caem para HTTP/1.1 de forma transparente:

```bash
curl -sk --http2 https://127.0.0.1:8443/ -w '\n%{http_version}\n'
# Servido via HTTP/2
# 2

curl -sk --http1.1 https://127.0.0.1:8443/ -w '\n%{http_version}\n'
# Servido via HTTP/1.1
# 1.1
```

## Escolher os protocolos aceitos

O enum `Bootgly\WPI\Modules\HTTP\Protocols` seleciona em `Configs(protocols:)` o que a porta
atende:

- `Protocols::Auto` (padrão) — HTTP/1.x e HTTP/2 na mesma porta (ALPN `h2,http/1.1` sobre
  TLS; prior knowledge `h2c` em texto claro).
- `Protocols::HTTP1` — apenas HTTP/1.x, sem `h2` no anúncio ALPN e sem sondagem de
  preface em texto claro.
- `Protocols::HTTP2` — exclusivo HTTP/2 (`h2` no anúncio ALPN por padrão e decodificação
  direta em `Decoder_HTTP2`). Bytes em texto claro que não formam um preface HTTP/2
  recebem `GOAWAY(PROTOCOL_ERROR)` na hora, em vez de caírem no parser HTTP/1.1.

> **Nota sobre ALPN sobre TLS**: uma conexão TLS em `Protocols::Auto` onde o cliente
> negociou `http/1.1` (ou nenhum protocolo) via ALPN **não** muda para HTTP/2 ao receber
> um preface na primeira leitura (RFC 9113 §3.2).

```php
use Bootgly\WPI\Modules\HTTP\Protocols;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;

// Apenas HTTP/2 (ex.: porta h2c dedicada ou listener TLS exclusivo)
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8082,
      workers: 8,
      protocols: Protocols::HTTP2
   )
);

// Apenas HTTP/1.x (sem h2 no ALPN e sem prior knowledge em texto claro)
$HTTP_Server_CLI->configure(
   new Configs(
      host: '0.0.0.0',
      port: 8080,
      workers: 8,
      protocols: Protocols::HTTP1
   )
);
```

## Detectar o protocolo no handler

A superfície do Request é idêntica entre protocolos. Dois membros conhecem HTTP/2:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      if ($Request->protocol === 'HTTP/2') {
         // $Request->stream carrega o id do stream HTTP/2 (0 em HTTP/1.x)
         $Response->Header->set('X-Stream', (string) $Request->stream);
      }

      return $Response->send('ok');
   }
);
```

Todo o resto — `$Request->method`, `$Request->URI`, `$Request->queries`, headers,
cookies, sessões, middlewares, o Router — se comporta exatamente como no HTTP/1.1. O
pseudo-header `:authority` é exposto como header `host`, e campos `cookie` duplicados
são unidos conforme a RFC 9113 §8.2.3.

## Receber um formulário com arquivos

Um formulário `multipart/form-data` é interpretado como no HTTP/1.1: as parts de texto chegam a
`$Request->fields` e os arquivos a `$Request->files`, gravados em disco enquanto o corpo chega. Não há
nada a ligar, e o mesmo handler atende os dois protocolos:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   function ($Request, Response $Response): Response {
      $name = $Request->fields['name'] ?? '';
      $file = $Request->files['file'] ?? null;

      return $Response->send($file === null
         ? 'no file'
         : "{$name} sent {$file['name']}, {$file['size']} bytes"
      );
   }
);
```

```bash
curl -sk --http2 -F name=ana -F file=@photo.jpg https://127.0.0.1:8443/
# ana sent photo.jpg, 48213 bytes
```

Os limites são os do HTTP/1.1, e uma recusa é a resposta daquela única requisição:

- o formulário inteiro é limitado por `Request\Configs(maxFileSize:)`, não por `maxBodySize` (`413`
  acima dele), e os campos e arquivos pelos demais limites multipart;
- um `boundary` ausente ou malformado, ou um corpo que para antes do último delimitador, é um `400`;
- os campos de texto, e o registro de cada arquivo, ficam em memória: o que não cabe no
  [orçamento de memória](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#orçamento-de-memória) do worker recebe
  `503`, e o que todos os formulários abertos de uma conexão guardam, com os outros corpos dela, é limitado
  a três vezes `Decoder_HTTP2::$maxConnectionBodySize`, contado pelo que o alocador gasta (`413` acima disso);
- o corpo tem 60 segundos para chegar (`408` depois deles); um cliente que silencia perde a conexão
  antes disso, para o `connectionIdleTimeout`;
- um formulário maior que 64 KiB, ou enviado sem `content-length`, recebe uma janela de recepção de
  576 KiB em vez de 64 KiB, para que um cliente distante use toda a sua banda; os bytes seguem para o
  disco, não para a memória;
- os arquivos de um upload recusado, resetado ou perdido com a sua conexão são removidos na hora, e os
  que o handler não moveu, depois da resposta.

> Antes da v1.5.7, um formulário multipart sobre HTTP/2 chegava ao handler com `fields` e `files`
> vazios, e os seus bytes raw em `$Request->input`.

## Streaming de corpos de requisição e respostas full-duplex :version="v1.6.0";

Por padrão, o Bootgly bufferiza cada corpo de requisição até `Request\Configs(maxBodySize:)` antes
de chamar o seu handler. Rotas que recebem uploads grandes, ingestão incremental ou trocas
full-duplex sobre HTTP/2 podem optar por **corpos de requisição em streaming** no momento dos
`HEADERS` diretamente em `Router::route(..., stream: true)`, e qualquer handler dentro de
`Response::defer()` pode transmitir sua resposta incrementalmente em HTTP/2 e HTTP/1.1 com
`$Response->open()` ou `$Response->Stream`.

### Opt-in e leitura incremental do corpo

Marque qualquer rota (ou grupo `:*`) com `stream: true` em `Router::route()` e leia os chunks
dentro de `Response::defer()` com `$Request->Body->read()`. Cada worker aquece conjuntos
declarativos (`Router::load()`, handlers `Generator` e rotas registradas direto em `$Server::$Router`
antes de `start()`) automaticamente em `HTTP_Server_CLI::wire()` antes da primeira conexão:

```php
use Generator;

use Bootgly\WPI\Nodes\HTTP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs as RequestConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Router;

$HTTP_Server_CLI = new HTTP_Server_CLI;
$HTTP_Server_CLI->configure(
   new Configs(host: '0.0.0.0', port: 8080, workers: 8),
   new RequestConfigs(
      maxStreamBodySize: 100 * 1024 * 1024, // 100 MiB totais por requisição em streaming
      maxStreamIdleTime: 30,                // 30 s de ociosidade (exige >= 16 KiB de progresso real)
      maxStreamWallTime: 300                // 300 s de tempo absoluto de vida
   )
);

$HTTP_Server_CLI->on(
   Events::RequestReceived,
   static function (Request $Request, Response $Response, Router $Router): Generator {
      yield $Router->route('/ingest', static function (Request $Request, Response $Response): Response {
         return $Response->defer(static function (Response $Response, Request $Request): void {
            $hash = hash_init('sha256');
            $bytes = 0;

            while (($chunk = $Request->Body->read()) !== null) {
               hash_update($hash, $chunk);
               $bytes += strlen($chunk);
            }

            // Trailers HTTP/2 validados ficam disponíveis assim que read() retorna null
            $clientDigest = $Request->Body->trailers['x-checksum'] ?? null;

            $Response->JSON->send([
               'bytes' => $bytes,
               'sha256' => hash_final($hash),
               'trailer' => $clientDigest,
            ]);
         });
      }, methods: 'POST', stream: true);

      // Herança em grupo: cada rota filha herda `methods` e `stream: true`
      yield $Router->route('/blobs/:*', static function () use ($Router): Generator {
         yield $Router->route(':id<int>', $blobHandler);               // em streaming
         yield $Router->route('status', $statusHandler, stream: false); // opt-out explícito
         yield $Router->serve('ping', 'pong');                          // serve() nunca streama
      }, methods: ['POST', 'PUT'], stream: true);
   }
);
```

- **Custo zero quando não usado:** quando nenhuma rota ativa define `stream: true`, `Router::$Streamed`
  e `Decoder_HTTP2::$Streamed` permanecem `null` — rotas bufferizadas executam uma única verificação
  de `null` e emitem os mesmos frames na mesma vazão.
- **Portabilidade em HTTP/1.1:** chamar `$Request->Body->read()` dentro de `Response::defer()` em
  uma requisição HTTP/1.1 devolve o corpo bufferizado como um único chunk seguido de `null`,
  mantendo o mesmo handler funcionando nos dois protocolos.
- **Controle de fluxo e isolamento de irmãos:** em uma requisição HTTP/2 em streaming, apenas a
  janela de recepção do **stream** aguarda o consumo via `$Request->Body->read()`; a janela da
  **conexão** continua devolvendo crédito na chegada. Um upload lento ou não lido nunca trava
  streams irmãos na mesma conexão HTTP/2.
- **Integridade:** `read()` retorna `null` (EOF) **apenas** após `END_STREAM` com `Content-Length`
  declarado compatível. Corpo truncado, divergência de `Content-Length`, estouro de limite,
  timeout de ociosidade/parede, `RST_STREAM` do cliente ou desconexão TCP lançam uma
  `Request\Raw\Body\Failure` tipada (carregando um caso de `Request\Raw\Body\Causes`) — nunca um
  EOF silencioso. Se não capturada dentro do `defer()`, o Bootgly mapeia `TooLarge` para `413`,
  `IdleTimeout`/`WallTimeout` para `408`, `Budget` para `503` e `LengthMismatch` para
  `RST_STREAM(PROTOCOL_ERROR)`.
- **Respostas antecipadas:** se um middleware de autenticação ou handler responder completamente
  (como `401` ou `413`) antes de o corpo da requisição atingir `END_STREAM`, o Bootgly emite
  `RST_STREAM(NO_ERROR)` logo após a resposta (RFC 9113 §8.1) e descarta os frames `DATA` em
  trânsito sem contá-los no orçamento de rapid-reset.

### Streaming de respostas full-duplex e trailers

Dentro de `Response::defer()`, chame `$Response->open()` para comprometer o cabeçalho da resposta
imediatamente — mesmo antes do fim do corpo da requisição —, escreva chunks com contrapressão e
encerre com trailers validados opcionais:

```php
$HTTP_Server_CLI->on(
   Events::RequestReceived,
   static function (Request $Request, Response $Response, Router $Router): Generator {
      yield $Router->route('/duplex', static function (Request $Request, Response $Response): Response {
         return $Response->defer(static function (Response $Response, Request $Request): void {
            $Writer = $Response->open(
               code: 200,
               headers: ['Content-Type' => 'text/plain; charset=UTF-8'],
               watermark: 65_536
            );

            $total = 0;
            while (($chunk = $Request->Body->read()) !== null) {
               $total += strlen($chunk);
               if ($Writer->write("received {$chunk}\n") === false) {
                  return; // Stream resetado ou cliente desconectou
               }
            }

            $Writer->close([
               'x-total-bytes' => (string) $total,
            ]);
         });
      }, methods: 'POST', stream: true);
   }
);
```

- **Funciona em HTTP/2 e HTTP/1.1:** sobre HTTP/2, `open()` emite `HEADERS` sem `END_STREAM`,
  `write()` emite frames `DATA` incrementais e `close($trailers)` emite um frame `HEADERS` de
  trailer com `END_STREAM` (ou um `DATA(END_STREAM)` vazio sem trailers). Sobre HTTP/1.1, `open()`
  envia `Transfer-Encoding: chunked` e `close($trailers)` emite o chunk terminal `0\r\n` com as
  linhas de trailer validadas.
- **Contrapressão (backpressure):** sempre que os bytes pendentes de saída atingem `$watermark`
  (seja pelas janelas HTTP/2 de stream/conexão ou pelo backlog do socket TCP), `$Writer->write()`
  estaciona a Fiber deferred e a retoma automaticamente ao receber `WINDOW_UPDATE` ou ao drenar o
  socket — nunca descartando chunks silenciosamente nem crescendo a memória sem limite.
- **Erros pós-cabeçalho e reset do peer:** lançar uma exceção após `$Response->open()` nunca emite
  um segundo cabeçalho de resposta: o Bootgly aborta o stream HTTP/2 com `RST_STREAM(CANCEL)` (ou
  fecha a conexão HTTP/1.1 sem `0\r\n\r\n`). Um `RST_STREAM` ou desconexão TCP cancela a Fiber
  deferred pelo ciclo `Cancellation` / `Eviction` do Bootgly, liberando todas as Fibers, timers e
  reservas de buffer.

### Guardas de segurança e middlewares em requisições em streaming

Como uma requisição HTTP/2 em streaming ainda não bufferizou seu corpo quando middlewares e
handlers começam a rodar:

- Ler acessores bufferizados (`$Request->input`, `$Request->fields`, `$Request->files`,
  `$Request->Body->raw`, `$Request->raw`, `$Request->input()`, `$Request->receive()` ou
  `$Request->download()`) lança `LogicException` em vez de devolver strings ou arrays vazios
  silenciosamente.
- Chamar `$Request->Body->read()` fora de uma Fiber `Response::defer()` ativa lança
  `LogicException`.
- **`BodyParser`** verifica `Content-Length` imediatamente e aplica `$maxSize` ao leitor em
  streaming via `$Request->Body->limit($maxSize)`.
- **`Decompression`**, **`CSRF`** e **`Validator`** em `Sources::Fields` ou `Sources::Files`
  recusam requisições em streaming com uma `LogicException` nomeando o middleware (`Validator` em
  `Sources::Headers`, `Sources::Queries` e `Sources::Cookies` continua funcionando normalmente).

## Proteção embutida

O decoder HTTP/2 aplica os limites da RFC 9113 por conexão, com padrões seguros:

- **128 streams concorrentes** (`MAX_CONCURRENT_STREAMS`) — streams excedentes são
  recusados sem derrubar a conexão.
- **Frames de 16 KB e listas de headers decodificadas de 16 KB** — entradas maiores são
  erro de conexão.
- **Mitigação de rapid-reset** (CVE-2023-44487) — mais de 64 resets de stream numa
  janela de 10 segundos fecha a conexão com `ENHANCE_YOUR_CALM`. Os dados que ainda estavam a
  caminho quando o servidor recusou uma requisição são descartados e não contam.
- **Controle de fluxo** nas duas direções — respostas maiores que a janela do cliente
  ficam estacionadas e drenam conforme chega crédito de `WINDOW_UPDATE` (exigindo um quantum de
  progresso de 16 KiB nos ramos raw, pad e arquivo para que gotas de 1 byte não burlem
  `maxWriteWallTime`); corpos de request respeitam `Request\Configs(maxBodySize:)`, formulários
  com arquivos respeitam `maxFileSize`, e requisições em streaming respeitam `maxStreamBodySize`
  (`413` acima deles).
- **Orçamento de memória do worker** — o corpo de cada stream é cobrado pelo que o alocador
  gasta para mantê-lo (um corpo acima de cerca de 680 KiB é cobrado como um chunk inteiro de 2 MiB) na cota
  de corpos do [orçamento de memória](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#orçamento-de-memória)
  do worker, dividida com os corpos HTTP/1.1; um stream que não cabe é recusado com `413`
  (`503` para os campos de texto de um formulário) enquanto a conexão e os seus outros streams seguem. Caudas de resposta estacionadas são
  cobradas do mesmo jeito, na cota de saída e nos 12 MiB que uma conexão pode segurar — uma cauda
  que não cabe reseta o seu stream.
- Requests e trailers malformados (nomes de header em maiúsculas, bytes CTL, SP/HTAB nas pontas,
  pseudo-headers em trailers, campos connection-specific, `te`, `content-length` em trailers ou
  divergente) são rejeitados por stream com `400`/`RST_STREAM(PROTOCOL_ERROR)` — um stream ruim
  nunca derruba a conexão.

## Limitações atuais

- **Sem server push** — `PUSH_PROMISE` nunca é enviado (deprecado na prática; o Chrome
  removeu o suporte). Frames `PRIORITY` são aceitos e ignorados (a RFC 9113 deprecou a
  árvore de prioridades).
- **WebSockets sobre HTTP/2** (extended CONNECT, RFC 8441) está fora de escopo — o
  upgrade de WebSocket permanece no HTTP/1.1.

---

## Referência

### `HTTP_Server_CLI\Configs`

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs(
   host: '0.0.0.0',
   port: 8080,
   workers: 8,
   secure: null,
   protocols: null
   // ...
)
```

O Configs do servidor entregue ao `configure()` — somente argumentos nomeados (seu primeiro slot é a
guarda `Bootgly\ABI\Argument`, então uma chamada posicional lança um `TypeError`). A lista completa
de campos está na página [HTTP Server CLI](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#referência).

`protocols` recebe `Bootgly\WPI\Modules\HTTP\Protocols` (ou `null`, que resolve para `Protocols::Auto`):

- `Protocols::Auto` (padrão) — serve HTTP/1.x e HTTP/2: o ALPN anuncia `h2,http/1.1` sempre que
  `secure` (ou `AutoTLS`) estiver definido, e o preface de prior knowledge é aceito **somente em
  texto claro** (RFC 9113 §3.2/§3.3).
- `Protocols::HTTP1` — serve apenas HTTP/1.x, sem `h2` no ALPN e sem sondagem de prior knowledge.
- `Protocols::HTTP2` — serve apenas HTTP/2: o ALPN anuncia `h2` por padrão e todas as conexões entram
  direto no `Decoder_HTTP2`, respondendo `GOAWAY(PROTOCOL_ERROR)` a prefaces inválidos em texto
  claro e em TLS.

Uma chave `alpn_protocols` custom dentro de `secure` tem precedência sobre o anúncio padrão em
`Protocols::Auto`; `Protocols::HTTP2` rejeita qualquer `alpn_protocols` diferente de `'h2'` na
construção do `Configs`, e rejeita conexões criptografadas que não negociaram `h2` via ALPN com
`GOAWAY(PROTOCOL_ERROR)` em vez de promover via prior knowledge. O modo resolvido é exposto em
`HTTP_Server_CLI::$protocols`.

> `enableHTTP2` (`null|bool`) está **deprecado desde `1.5.0`** (removido na `2.0.0`): use `protocols:`
> (`enableHTTP2: false` mapeia para `Protocols::HTTP1`). Passar `protocols:` e `enableHTTP2:` juntos
> lança `InvalidArgumentException`.

### Opt-in de streaming em `Router::route()`

```php
route (string $route, callable $handler, null|string|array $methods = null, array $middlewares = [], null|array $cache = null, null|bool $stream = null): false
```

Passar `stream: true` habilita o despacho no momento dos `HEADERS` HTTP/2 na rota (ou num grupo `:*`
e seus filhos); `stream: false` faz opt-out explícito de uma rota filha dentro de um grupo streamed,
`serve()` nunca streama e combinar `cache:` com `stream: true` lança `InvalidArgumentException`.
Durante `Router::warm()` (chamado automaticamente por worker em `HTTP_Server_CLI::wire()`), o Bootgly
compila as rotas streamed ativas em `Bootgly\WPI\Nodes\HTTP_Server_CLI\Decoders\Decoder_HTTP2\Matcher`
(`Router::$Streamed`) com paridade total de gramática e precedência de shadowing com `Router::resolve()`
— incluindo rotas estáticas, parâmetros tipados (`:id<int>`, `:slug<slug>`, …), regex inline/pré-definida
e catch-all.

### Limites de streaming em `Request\Configs`

```php
new Bootgly\WPI\Nodes\HTTP_Server_CLI\Request\Configs(
   maxStreamBodySize: 104_857_600,
   maxStreamIdleTime: 30,
   maxStreamWallTime: 300
)
```

Limites dedicados para requisições HTTP/2 em streaming (independentes de `maxBodySize` bufferizado):

- `maxStreamBodySize` — máximo de bytes decodificados do corpo da requisição (padrão `100 MiB`;
  `0` = ilimitado, negativo lança `InvalidArgumentException`).
- `maxStreamIdleTime` — segundos sem pelo menos `16 KiB` de progresso real de `DATA` enquanto a
  janela de recepção do stream está aberta (padrão `30`, precisa ser `>= 1`). Pausa enquanto o
  handler aplica contrapressão com a janela do stream em `0`.
- `maxStreamWallTime` — tempo máximo absoluto de vida do stream em segundos a partir do
  recebimento dos `HEADERS` (padrão `300`, precisa ser `>= 1`).

### API de streaming de `Request\Raw\Body`

```php
public function read (): null|string
```

Lê o próximo chunk não vazio do corpo da requisição dentro de uma Fiber `Response::defer()` ativa,
estacionando enquanto aguarda frames `DATA` do cliente e reabrindo a janela HTTP/2 do stream à
medida que os chunks são consumidos. Retorna `null` apenas em EOF verificado (`END_STREAM` com
`Content-Length` compatível). Em HTTP/1.1, devolve o corpo bufferizado como um único chunk seguido
de `null`. Lança `LogicException` fora de `defer()` e `Request\Raw\Body\Failure` em erros de
integridade, limite, timeout, reset ou desconexão.

```php
public function limit (int $bytes): void
```

Restringe o teto de bytes do leitor em streaming ativo para `min($atual, $bytes)` (ou define
`$bytes` quando o teto do servidor é `0` / ilimitado; usado pelo `BodyParser` para limites por
rota).

```php
public function close (): void
```

Fecha o leitor ativo do corpo em streaming e libera quaisquer bytes enfileirados mantendo
`$streamed` e as guardas de acesso bufferizado armadas, de modo que qualquer `read()` posterior
lance `Request\Raw\Body\Failure` (`Causes::Closed`) em vez de retornar um EOF `null` silencioso.

Propriedades virtuais somente leitura adicionais em `$Request->Body`:

- `public bool $streamed` — `true` em requisições HTTP/2 em streaming opt-in, `false` nos demais casos.
- `public array $trailers` — trailers HTTP/2 de requisição validados (`array<string, string|array<int, string>>`), preenchidos quando `read()` retorna `null`.
- `public int $received` — bytes decodificados do corpo recebidos até o momento.
- `public bool $ended` — `true` após a chegada limpa de `END_STREAM`.

### `Response::open()` e `Response\Writer`

```php
public function open (null|int $code = null, array $headers = [], int $watermark = 65_536, null|int|float $idleTimeout = null): Writer
```

Compromete o cabeçalho da resposta imediatamente dentro de `Response::defer()` e retorna um
`Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Writer`. `$watermark` precisa ser `>= 1` (padrão
`65_536`); `$idleTimeout` (segundos, `null` ou `0` = desativado, exposto em `Writer::$idleTimeout`)
aborta produtores em silêncio de escrita com `Response\Timeout` quando não estão sob contrapressão.
Lança `LogicException` fora de `defer()`, em status sem corpo (`204`/`304`) ou se a resposta já
foi comprometida, enviada, atualizada para WebSocket ou entregue ao SSE; lança
`InvalidArgumentException` para `$watermark < 1`, `$idleTimeout` negativo/não finito, códigos
informacionais (`1xx`) ou inválidos; lança `Decoders\Bodies\Refusal` (`503`) antes de emitir bytes
quando o teto de streams ativos do worker (`Response\Configs(maxStreams:)`) ou a margem de
`memory_limit` é atingida.

Propriedades somente leitura adicionais em `Response\Writer`:

- `public private(set) float $idleTimeout` — limite efetivo de ociosidade do produtor em segundos (`0.0` quando desativado).

```php
public function write (string $data): bool
```

Escreve um chunk de resposta, fatiando em `$watermark` e estacionando a Fiber deferred enquanto os
bytes pendentes de saída atingirem `$watermark`. Retorna `false` se o stream ou a conexão fechar
ou abortar.

```php
public function close (array $trailers = []): void
```

Valida os `$trailers` opcionais (RFC 9113 §8.2 / RFC 9110 §6.5.1 — tokens em minúsculas, sem
pseudo-headers, sem CTLs, sem SP/HTAB nas pontas, sem campos proibidos de conexão/framing/roteamento)
e encerra o stream com `END_STREAM` (HTTP/2) ou o chunk `0\r\n` + seção de trailers (HTTP/1.1).
Lança `InvalidArgumentException` em trailers inválidos e `LogicException` para trailers em HTTP/1.0.

```php
public function abort (Errors $Error = Errors::Cancel): void
```

Aborta um stream de resposta comprometido (`RST_STREAM($Error)` em HTTP/2; fecha o socket sem
`0\r\n\r\n` em HTTP/1.1).

```php
public static function validate (array $trailers): array
```

Valida um mapa de trailers e retorna pares `[nome, valor]` normalizados, lançando
`InvalidArgumentException` em qualquer campo proibido ou malformado.

### Estáticos de `Decoders\Decoder_HTTP2`

```php
public static int $streams = 128;
```

`SETTINGS_MAX_CONCURRENT_STREAMS` anunciado e aplicado. Streams abertos além dele são
recusados com `RST_STREAM(REFUSED_STREAM)`.

```php
public static int $list = 16384;
```

`SETTINGS_MAX_HEADER_LIST_SIZE` anunciado e aplicado, em octetos, medido na lista de
headers decodificada (nome + valor + 32 por campo, conforme RFC 7541 §4.1).

```php
public static int $resets = 64;
```

Resets de stream tolerados numa janela de 10 segundos antes de a conexão ser fechada com
`GOAWAY(ENHANCE_YOUR_CALM)` — o orçamento de rapid-reset (CVE-2023-44487).

### Membros do `Request`

```php
public string $protocol;
```

`'HTTP/2'` em streams HTTP/2; `'HTTP/1.1'` / `'HTTP/1.0'` caso contrário.

```php
public int $stream;
```

O id do stream HTTP/2 que carregou este Request; `0` em conexões HTTP/1.x.

### Primitivas de protocolo

Os blocos de construção wire-level vivem em `Bootgly\WPI\Modules\HTTP2` e são
reutilizáveis fora do servidor: `HTTP2` (constantes de frames/flags/settings),
`Frame::pack()`, `Settings` (parse/pack de payloads SETTINGS), `HPACK` (codec RFC 7541
completo com decodificação Huffman) e `Errors` (códigos de erro da RFC 9113 §7).
