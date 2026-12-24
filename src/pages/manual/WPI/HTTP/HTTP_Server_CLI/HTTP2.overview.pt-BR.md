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
  ficam estacionadas e drenam conforme chega crédito de `WINDOW_UPDATE`; corpos de
  request respeitam o mesmo `Request\Configs(maxBodySize:)` do HTTP/1.1, e formulários com
  arquivos, o `maxFileSize` (413 acima dele).
- **Orçamento de memória do worker** — o corpo de cada stream é cobrado pelo que o alocador
  gasta para mantê-lo (um corpo acima de cerca de 680 KiB é cobrado como um chunk inteiro de 2 MiB) na cota
  de corpos do [orçamento de memória](/manual/WPI/HTTP/HTTP_Server_CLI/overview/#orçamento-de-memória)
  do worker, dividida com os corpos HTTP/1.1; um stream que não cabe é recusado com `413`
  (`503` para os campos de texto de um formulário) enquanto a conexão e os seus outros streams seguem. Caudas de resposta estacionadas são
  cobradas do mesmo jeito, na cota de saída e nos 12 MiB que uma conexão pode segurar — uma cauda
  que não cabe reseta o seu stream.
- Requests malformados (nomes de header em maiúsculas, campos connection-specific,
  `content-length` divergente) são rejeitados por stream com `400`/`RST_STREAM` — um
  stream ruim nunca derruba a conexão.

## Limitações atuais

- **Sem server push** — `PUSH_PROMISE` nunca é enviado (deprecado na prática; o Chrome
  removeu o suporte). Frames `PRIORITY` são aceitos e ignorados (a RFC 9113 deprecou a
  árvore de prioridades).
- **As APIs de streaming de resposta são orientadas a HTTP/1.1**: sobre HTTP/2, os
  ranges de arquivo de `$Response->upload()` são materializados em frames DATA (até
  16 MiB) e `Transfer-Encoding` é removido — chunked framing não existe no HTTP/2.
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
