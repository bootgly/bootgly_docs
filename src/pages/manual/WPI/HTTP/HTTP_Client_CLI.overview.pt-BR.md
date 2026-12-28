# HTTP Client CLI

O HTTP Client CLI é o cliente HTTP nativo do Bootgly PHP Framework. Ele é construído sobre a infraestrutura do TCP Client CLI com uma arquitetura totalmente event-driven e non-blocking — 100% PHP puro, sem cURL, sem extensões.

## Recursos

| Recurso | Descrição |
|---|---|
| **Métodos HTTP** | GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS |
| **Decodificação RFC 9112** | Chunked transfer-encoding, content-length, close-delimited |
| **100-Continue** | Requisição em duas fases: headers primeiro, body após aceitação do servidor |
| **1xx Informacional** | Tratamento completo de respostas informacionais (no máximo 64 antes da final no HTTP/1.1 e HTTP/2, cobradas em `maxResponseBytes`) |
| **Codificação do Body** | Raw, JSON, form-urlencoded, uploads com `Generator` e streams `Request\Events::Send` |
| **Streaming de Bodies** | `Request\Events::Receive` / `Send` incrementais via `on()` / `forget()` e `$body` `Generator` em HTTP/1.1 e HTTP/2, com backpressure de controle de fluxo e `$idleTimeout` |
| **Trailers de Resposta** | Trailers validados em HTTP/1.1 chunked e HTTP/2 expostos separadamente em `$Response->trailers` |
| **Cancelamento por Chamada** | `cancel(Response)` cancela uma chamada de forma limpa (`RST_STREAM(CANCEL)` no HTTP/2 mantendo a conexão; fecha só o socket dela no HTTP/1.1) |
| **Decodificador SSE Client** | Decodificador incremental WHATWG `text/event-stream` (`Bootgly\WPI\Modules\HTTP\Client\SSE`) |
| **Headers** | Headers de requisição case-insensitive, headers de resposta multi-valor, trimming de OWS por RFC 7230 |
| **Keep-Alive** | Reutilização automática de conexão (`Connection: keep-alive`) |
| **Pool de Conexões** | Pool por origem com limites `min`/`max`, reuso keep-alive, re-dial de conexões stale |
| **HTTP/2** | Negociação TLS-ALPN, h2c prior knowledge, streams multiplexados em batch |
| **Pipelining** | Enfileirar múltiplas requisições por conexão |
| **Modo Batch** | `batch()` + múltiplos `request()` + `drain()` |
| **Event-Driven** | Modo async via hooks `on()` com rastreamento de requisição por socket |
| **SSL/TLS** | Suporte completo a HTTPS |
| **Redirects** | Seguidos até um limite configurável, sob uma política de destino por salto |
| **Guard SSRF de Saída** | Pinning de IP em lookup DNS único, validação pré/pós-DNS de escopos (`Guard`), `$Veto` por salto, taint público → privado e `Response::$refusal` / `$address` tipados |
| **Timeouts** | Timeout de conexão e de resposta |
| **Retries** | Backoff exponencial com jitter, retry HTTP opt-in honrando `Retry-After` |
| **Multi-Worker** | Geração de carga baseada em fork para benchmarking |

## Início Rápido

### Requisição GET Simples

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'example.com', port: 80)
);

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->code;   // 200
echo $Response->body;   // '<!doctype html>...'
```

### POST com Body JSON

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

$Response = $Client->request(
   method: 'POST',
   URI: '/users',
   headers: ['Accept' => 'application/json'],
   body: ['name' => 'Bootgly', 'role' => 'framework']
);

echo $Response->code;                       // 201
$data = $Response->Body->decode('json');     // ['id' => 1, ...]
```

### POST com Dados de Formulário

```php
$Response = $Client->request(
   method: 'POST',
   URI: '/login',
   headers: ['Content-Type' => 'application/x-www-form-urlencoded'],
   body: 'username=admin&password=secret'
);
```

## Configuração

O `configure()` é variádico sobre value objects **Configs** — um por concern, aplicados em qualquer
ordem. A configuração do cliente vive em `HTTP_Client_CLI\Configs`:

| Parâmetro | Tipo | Padrão | Descrição |
|---|---|---|---|
| `host` | `string` | — | Host alvo para conexão. |
| `port` | `int` | — | Porta alvo. |
| `workers` | `int` | `0` | Número de processos worker (para benchmarking). |
| `secure` | `null\|array` | `null` | Opções de contexto seguro SSL/TLS. Use `[]` para TLS padrão. Auto-configura `peer_name` para verificação de hostname. |
| `pool` | `null\|array` | `null` | Limites do pool de conexões: `['min' => N, 'max' => N]`. Padrões: min `0`, max `1`. |
| `enableHTTP2` | `null\|bool` | `null` | Negociação HTTP/2: `null` = ALPN quando `secure` está definido; `true` = também h2c em cleartext; `false` = nunca. |

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client->configure(
   new Configs(
      host: 'api.example.com',
      port: 443,
      secure: [],
      pool: ['min' => 2, 'max' => 8],
      enableHTTP2: true
   )
);
```

> [!IMPORTANT]
> Todo Configs aceita **apenas named arguments**. Seu primeiro parâmetro é um guard slot que você nunca preenche, então
> um `new Configs('api.example.com', 443)` posicional levanta um `TypeError` em vez de vincular silenciosamente os valores errados.

Passar duas instâncias da mesma classe de Configs em uma mesma chamada de `configure()` lança `InvalidArgumentException`, e um
`configure()` que nunca carregou `host` e `port` lança `ArgumentCountError`.

### Propriedades do Client

| Propriedade | Tipo | Padrão | Descrição |
|---|---|---|---|
| `maxRedirects` | `int` | `10` | Máximo de redirects a seguir; passado dele a requisição falha com `'Too Many Redirects'` (0 = desabilitado). |
| `Redirection` | `null\|Closure` | `null` | Política de destino consultada em cada salto de redirect (veja Tratamento de Redirects). |
| `Guard` | `null\|Guard` | `null` | Guard de SSRF de saída e veto por salto de redirect (veja Guard SSRF de Saída). |
| `crossOriginHeaders` | `array` | `['accept', 'accept-encoding', 'accept-language', 'user-agent']` | Headers da requisição que um redirect leva para outra origem. |
| `allowInsecureRedirect` | `bool` | `false` | Seguir um redirect que rebaixa de `https` para `http`. |
| `connectTimeout` | `int\|float` | `30` | Timeout de conexão em segundos, por tentativa de discagem — o lookup do nome, o connect a cada um dos seus endereços e o handshake TLS juntos. Em um reactor adotado, eles fazem park em vez de bloquear o loop do host (0 = sem timeout). |
| `timeout` | `int\|float` | `30` | Timeout de resposta em segundos. |
| `idleTimeout` | `int\|float` | `0` | Timeout de silêncio do peer em segundos (`0` = desabilitado); pausa durante callbacks de streaming e backpressure. |
| `maxResponseBytes` | `int` | `16777216` | Máximo de bytes da resposta — headers + body não entregue (16 MiB; `0` = ilimitado). Chunks entregues ao `Request\Events::Receive` liberam sua carga para que streams possam exceder o teto. |
| `maxWireBytes` | `int` | `0` | Teto cumulativo opcional de bytes no fio (heads + body bruto + trailers) por etapa de requisição, aplicado mesmo em streaming com `Request\Events::Receive` (`0` = desligado). |
| `maxControlBytes` | `int` | `1048576` | HTTP/2: máximo de bytes de respostas (confirmações) que um servidor pode fazer uma conexão lhe dever de uma vez (1 MiB; `0` = ilimitado). |
| `maxRetries` | `int` | `0` | Máximo de retries em falha (0 = desabilitado). |
| `retryDelay` | `int\|float` | `1.0` | Delay base de backoff em segundos — dobra a cada tentativa. |
| `retryMaxDelay` | `int\|float` | `30.0` | Teto do delay de backoff em segundos. |
| `retryTimeout` | `int\|float` | `60.0` | Orçamento wall-clock da campanha de retry por requisição em segundos (0 = ilimitado). |
| `retryJitter` | `float` | `0.25` | Fração de jitter proporcional aplicada a cada delay de backoff. |
| `retryOn` | `array` | `[]` | Status codes de retry HTTP opt-in (ex.: `[429, 503]`). |
| `enableHTTP2` | `bool\|null` | `null` | Modo de negociação HTTP/2 (veja a seção HTTP/2). |

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

// ? Configure
$Client->maxRedirects = 5;
$Client->timeout = 10;
$Client->maxRetries = 3;
$Client->retryDelay = 0.5;
```

## SSL/TLS (HTTPS)

Ative HTTPS com o campo `secure` do Configs:

```php
// @ Configurações TLS padrão (verificação automática de peer_name)
$Client->configure(
   new Configs(host: 'secure.example.com', port: 443, secure: [])
);

// @ Opções SSL customizadas
$Client->configure(
   new Configs(host: 'secure.example.com', port: 443, secure: [
      'peer_name' => 'secure.example.com',
      'verify_peer' => true,
      'verify_peer_name' => true,
   ])
);
```

Quando `secure` não é `null` e `peer_name` não está definido, o cliente automaticamente usa o parâmetro `host` (com colchetes removidos para literais IPv6) para verificação de hostname.

### Respostas close-delimited sobre TLS :version="v1.6.0";

Sobre TLS, uma resposta sem `Content-Length` e sem `Transfer-Encoding: chunked` (body delimitado pelo fechamento da conexão) só é aceita como completa quando o peer encerra a sessão TLS de forma limpa com um alerta `close_notify` (RFC 9112 §9.8). Um `FIN` TCP nu sem `close_notify`, um `RST` TCP, um registro TLS truncado (cabeçalho ou payload) ou um registro TLS corrompido / MAC inválido falham a chamada com `code === 0` (`'Connection Lost'` / `'Truncated Response'`) em vez de retornar `200 OK` sobre bytes parciais.

> [!NOTE]
> O stream wrapper OpenSSL do PHP habilita `SSL_OP_IGNORE_UNEXPECTED_EOF` e não expõe `SSL_get_shutdown()`. O Bootgly acompanha o enquadramento de registros TLS entre leituras parciais e diagnósticos do OpenSSL antes do EOF para que alertas `close_notify` fragmentados legítimos passem enquanto FIN nu, RST, registros truncados/forjados e registros corrompidos falham; um registro pós-handshake completo benigno que não seja alerta (como um `NewSessionTicket` TLS 1.3) seguido imediatamente por um FIN nu permanece como fronteira do OpenSSL/PHP. Prefira `Content-Length`, `Transfer-Encoding: chunked` ou HTTP/2 sempre que a integridade do fim da resposta for crítica para segurança.

## Pool de Conexões

O cliente mantém um pool de conexões por origem nos modos sync/batch. Conexões keep-alive ficam estacionadas entre requisições e são reutilizadas de forma transparente, em vez de discar uma nova conexão por requisição:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(
      host: 'api.example.com',
      port: 443,
      secure: [],
      pool: ['min' => 2, 'max' => 8]
   )
);

// @ A primeira requisição pré-disca o pool até `min` (2 conexões), de forma lazy
$Response1 = $Client->request(method: 'GET', URI: '/users');

// @ Requisições seguintes reutilizam as conexões keep-alive estacionadas
$Response2 = $Client->request(method: 'GET', URI: '/posts');
```

Combinado com o modo batch, `max` limita a concorrência — requisições excedentes entram na fila e são promovidas conforme conexões são liberadas:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [], pool: ['max' => 4])
);

$Client->batch();

$Responses = [];
for ($id = 1; $id <= 10; $id++) {
   $Responses[] = $Client->request(method: 'GET', URI: "/users/{$id}");
}

$Client->drain();
// @ 10 requisições sobre no máximo 4 conexões — o excedente enfileirou e foi promovido
```

Regras do pool:

- Os padrões são `min` = `0` e `max` = `1`; `max` tem teto de 1000 (limite do backend de eventos Select) e `min` é limitado por `max`.
- `min` pré-disca de forma lazy na primeira requisição — as conexões aquecidas estacionam idle no pool.
- Uma resposta keep-alive devolve a conexão ao pool; uma resposta `Connection: close` a descarta.
- Conexões stale estacionadas são tratadas de forma transparente: uma sondagem de liveness não-consumidora descarta sockets mortos na aquisição, então uma requisição — inclusive um POST — sai em uma conexão nova quando o servidor já tinha fechado a estacionada. O `drain()` olha as conexões de um batch mais uma vez, pelo tempo que o batch esperou. Sobre HTTPS HTTP/2, frames de controle pendentes e alertas TLS `close_notify` são drenados na aquisição, então uma conexão fechada sem `GOAWAY` também é descartada e redialada de forma transparente.
- Sobre HTTP/1.1, uma conexão reutilizada ainda pode terminar depois que a requisição foi escrita e antes de **qualquer** byte de resposta. O servidor pode ter processado essa requisição, então só um método idempotente (GET, HEAD, PUT, DELETE, OPTIONS, TRACE) é reenviado, uma vez, em uma conexão nova, sem consumir `maxRetries`. Um POST ou um PATCH, mesmo escrito só em parte, não é enviado de novo: ele falha com código `0` e status `'Connection Closed'`, e repeti-lo ou não é decisão sua. Ele só é reenviado quando nenhum de seus bytes tinha sido enviado.
- O pool é por origem por construção: reconfigurar para outro host/porta aposenta todas as conexões do pool da origem anterior. Nos modos síncrono e batch, uma requisição feita para aquela origem não vai para a nova: o que ainda está na fila, em voo ou esperando um retry falha na hora com código `0`, então chame `drain()` antes de `configure()`. O mesmo acontece quando só as opções de TLS mudam. Quando um `configure()` posterior entrega um Configs sem `pool`, os limites anteriores são mantidos.
- `configure()` também pode vir com o cliente em uso, em qualquer modo: veja [Apontar um cliente em uso para outra origem](#apontar-um-cliente-em-uso-para-outra-origem).

Conexões idle podem ser expiradas com o `expiration` do pool (segundos; `0` = nunca expirar):

```php
$Client->Pool->expiration = 60;  // expira conexões estacionadas há mais de 60s
```

O estado do pool é publicamente legível para observabilidade:

```php
echo $Client->Pool->created;       // conexões vivas no pool
echo count($Client->Pool->idle);   // conexões estacionadas
echo count($Client->Pool->busy);   // conexões em voo
```

## HTTP/2

O cliente fala HTTP/2 com três modos de negociação, controlados por `enableHTTP2` (um campo do `Configs` ou a propriedade pública):

| `enableHTTP2` | Comportamento |
|---|---|
| `null` (padrão) | Oferece `h2,http/1.1` via TLS-ALPN quando `secure` está definido. Cleartext permanece HTTP/1.1. |
| `true` | Adicionalmente fala h2c **prior knowledge** em conexões cleartext (opt-in explícito). |
| `false` | Nunca negocia HTTP/2. |

Isso vale para os modos síncrono e batch. Um cliente [event-driven](#modo-event-driven) fala só HTTP/1.1: ele nunca oferece h2, seja qual for o `enableHTTP2`, então um servidor que tem os dois responde a ele em HTTP/1.1.

### h2 via TLS-ALPN

Com TLS, nenhum opt-in é necessário — o ALPN negocia o protocolo e o cliente faz fallback transparente para HTTP/1.1 quando o servidor recusa h2:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'http2.example.com', port: 443, secure: [])
);
// @ TLS-ALPN oferece `h2,http/1.1` — o servidor escolhe o protocolo

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->protocol;  // 'HTTP/2' (ou 'HTTP/1.1' quando o servidor recusou h2)
```

### h2c prior knowledge (cleartext)

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: '127.0.0.1', port: 8080, enableHTTP2: true)
);
// @ h2c cleartext com prior knowledge — sem handshake de Upgrade

$Response = $Client->request(method: 'GET', URI: '/');

echo $Response->protocol;  // 'HTTP/2'
```

### Desabilitando HTTP/2

```php
$Client->configure(
   new Configs(host: 'example.com', port: 443, secure: [], enableHTTP2: false)
);
// @ h2 não é oferecido via ALPN — a conexão permanece HTTP/1.1
```

### Multiplexação no modo batch

Sobre HTTP/2, requisições em batch multiplexam como streams concorrentes sobre **uma** conexão:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'http2.example.com', port: 443, secure: [])
);

$Client->batch();

$R1 = $Client->request(method: 'GET', URI: '/a');
$R2 = $Client->request(method: 'GET', URI: '/b');
$R3 = $Client->request(method: 'GET', URI: '/c');

$Client->drain();
// @ As três requisições rodaram como streams em uma única conexão h2
```

Notas de HTTP/2:

- `$Response->protocol` reporta `'HTTP/2'`; `$Response->status` fica vazio — HTTP/2 não tem reason-phrase, use `$Response->code`.
- Redirects, timeouts, `INTERIM_LIMIT` (64 heads intermediários `1xx` por stream) e `maxResponseBytes` funcionam sobre h2 de forma idêntica ao HTTP/1.1, inclusive falhando cedo no `HEADERS` quando uma resposta bufferizada declara `content-length` acima de `maxResponseBytes`.
- O header `TE: trailers` de saída é permitido em requisições HTTP/2 (qualquer outro valor de `TE` continua removido por RFC 9113 §8.2.2). Frames `HEADERS` finais de trailers validados ficam expostos em `$Response->trailers`, sem se misturar em `$Response->headers`.
- O HTTP/2 obriga o cliente a responder alguns frames do servidor (confirmações de PING e SETTINGS, atualizações de janela de controle de fluxo). Um servidor que continua enviando esses frames sem ler as respostas não consegue fazer o cliente dever mais que `maxControlBytes` (1 MiB) delas de uma vez — contadas desde que a conexão esvaziou sua saída pela última vez: além disso a conexão é fechada e toda requisição nela falha com code `0` e status `'Control Flood'`, nunca retentada. Uploads e bodies de requisição nunca contam. Isso vale também para HTTPS sem nenhuma configuração, já que ali o cliente oferece h2 por padrão.
- Uma requisição que estoura o timeout enquanto sua conexão ainda tinha bytes não enviados na fila (por exemplo, o servidor parou de ler) e sem outro stream aberto fecha essa conexão em vez de devolvê-la ao pool.
- Uma requisição que o servidor recusou — `REFUSED_STREAM`, ou um stream acima do último que o `GOAWAY` dele nomeia — nunca foi processada: ela é enviada mais uma vez, seja qual for o método, na mesma conexão quando ela ainda aceita streams ou em outra, e não consome `maxRetries`.
- Depois de um erro de conexão que o próprio cliente encontra (um frame malformado, por exemplo), o servidor pode ter processado a requisição: só um método idempotente (GET, HEAD, PUT, DELETE, OPTIONS, TRACE) é enviado mais uma vez, e só quando nenhum cabeçalho de resposta tinha chegado. Um POST ou um PATCH falha com código `0` e o nome do erro, como `'HTTP/2 Stream Error: Protocol'`.
- Uma conexão que termina sem um `GOAWAY` falha toda requisição nela com código `0` e status `'Connection Closed'`, seja qual for o método: o pool não envia nenhuma de novo, e então `maxRetries` se aplica como em qualquer falha de rede.
- Uma requisição além dos streams que o servidor permite espera na fila até um deles terminar. Quando o servidor não permite nenhum (`SETTINGS_MAX_CONCURRENT_STREAMS` em `0`) e nada mais está em voo, a requisição é enviada assim que o servidor volta a permitir um stream, ou termina com status `'Timeout'` depois de `timeout` segundos.
- `Expect: 100-continue` é exclusivo do HTTP/1.1: headers específicos de conexão são removidos no h2 (RFC 9113 §8.2.2) e o body é enviado imediatamente.
- O pool co-localiza aquisições extras em conexões com capacidade de multiplexação antes de discar novas — uma conexão h2 anuncia sua capacidade de streams ao pool.

## Tratamento de Redirects

O cliente segue redirects HTTP (301, 302, 303, 307, 308) até `maxRedirects`:

```php
$Client->maxRedirects = 5;  // padrão: 10

$Response = $Client->request(method: 'GET', URI: '/old-page');
// @ Segue automaticamente o header Location
echo $Response->code;  // 200 (do destino final)
```

### Como um Location é resolvido

O `Location` é resolvido contra a requisição atual como uma URI-reference da RFC 3986: um caminho
relativo é mesclado e seus segmentos `.` / `..` removidos, uma referência de rede (`//host/caminho`)
vai para o host que ela nomeia, e o esquema não diferencia maiúsculas — `HTTPS://` é TLS, nunca texto
claro. Só alvos `http` e `https` viram requisições. Qualquer outra coisa faz a requisição falhar com
código `0` e status `'Redirect Refused'` — o 3xx nunca é devolvido como se fosse a resposta:

- outro esquema (`gopher:`, `ftp:`, `file:`, `javascript:` ...) ou um esquema sem autoridade (`https:foo`);
- informação de usuário na autoridade (`http://user:pass@host/`);
- bytes de controle, espaços ou barras invertidas, uma porta fora de 1–65535, um host malformado;
- um request-target maior que `HTTP_Client_CLI::TARGET_LIMIT` (8 KiB), seja como for que o `Location` chegou lá.

Um 3xx sem `Location` é devolvido como a resposta final.

### Comportamento de redirect por RFC 9110

| Código | Mudança de Método | Body e seus campos |
|---|---|---|
| 301, 302, 303 | Muda para GET (exceto HEAD) | Removidos (`Content-Type`, `Content-Length`, `Content-Encoding`, `Expect` ...) — todos os outros headers ficam |
| 307, 308 | Preservado | Preservados |

### Escolhendo para onde um redirect pode ir

Defina `Redirection` com uma `Closure` que decide cada salto — inclusive na mesma origem — antes de
qualquer coisa ser enviada para lá. Ela recebe o host do alvo (em minúsculas; um literal IPv6 sem
colchetes, sem ponto final), a porta e se é `https`. Retorne `true` para seguir; qualquer outra
coisa, ou uma exceção, faz a requisição falhar com código `0` e status `'Redirect Refused'`:

```php
$Client->Redirection = static fn (string $host, int $port, bool $secure): bool =>
   $secure && ($host === 'api.example.com' || $host === 'files.example.com');
```

`pin()` instala a política que mantém o cliente na origem para a qual ele está configurado — o
esquema, o host e a porta exatos. É o que o [resource HTTP da resposta](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/) embarcado aplica por padrão:

```php
$Client->pin();
```

A política roda no event loop do cliente: mantenha-a como uma decisão rápida, nunca bloqueie nem
chame o cliente dentro dela. Ela julga o host como o `Location` o nomeia, antes do DNS — um nome
ainda pode resolver para um endereço privado. Para restringir escopos de IP resolvidos, evitar DNS
rebinding e inspecionar endereços resolvidos em cada salto, anexe um [`Guard`](#guard-ssrf-de-saída-e-veto-por-salto-de-redirect).

### Guard SSRF de saída e veto por salto de redirect :version="v1.6.0";

Anexe uma instância de `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard` em `$Client->Guard` sempre que
requisições de saída atingirem hosts não confiáveis, webhooks ou URLs fornecidas por usuários:

```php
use Bootgly\ABI\IO\Resolver\Scopes;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Hop;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'webhooks.example.com', port: 443, secure: [])
);

$Client->Guard = new Guard(
   ports: [443],
   scopes: [Scopes::Public],
   secureOnly: true,
   taint: true,
   mixed: false,
   Veto: static fn (Hop $Hop): bool => $Hop->hop <= 3 && $Hop->public
);

$Response = $Client->request(method: 'POST', URI: '/deliver', body: ['event' => 'order.paid']);

if ($Response->code === 0 && $Response->refusal !== null) {
   // Recusa determinística de política (nunca retentada por maxRetries):
   // $Response->refusal é um case de Guard\Reasons (Address, Host, Port, Taint, ...)
   echo "Recusado pela política ({$Response->refusal->value}): {$Response->status}\n";
}
else if ($Response->code === 0) {
   // Erro transitório de rede / DNS / TLS — seguro para retentar em filas de jobs
   echo "Erro transitório de transporte: {$Response->status}\n";
}
else {
   // IP remoto conectado (canônico, sem porta nem colchetes)
   echo "Entregue para {$Response->address} com HTTP {$Response->code}\n";
}
```

Como o `Guard` impõe a fronteira de saída em cada salto (sync, `batch()`/`drain()`, streaming `Request\Events`, HTTP/1.1, HTTP/2 e `Response\Resources\HTTP` embarcado):

- **Triagem pré-DNS** — executa antes de qualquer consulta DNS ou abertura de socket tanto na requisição inicial quanto em cada `Location` de redirect:
  - Credenciais na autoridade (`user:pass@`) são recusadas com `Reasons::Credentials`.
  - Alvos não-HTTPS são recusados com `Reasons::Scheme` quando `secureOnly: true`.
  - Formas obscuras ou não canônicas de IPv4 (`2130706433`, `0177.0.0.1`, `0x7f.1`, `127.1`, ponto final) e hosts malformados são **sempre** recusados com `Reasons::Host`, mesmo quando `Scopes::Loopback` é permitido.
  - Nomes internos (`localhost` / `*.localhost` salvo se `Scopes::Loopback` estiver em `$scopes`; `*.local`, `*.internal` e nomes de rótulo único salvo se `Scopes::Private` estiver em `$scopes`) são recusados com `Reasons::Host`. Literais IP canônicos (`127.0.0.1`, `::1`, `[::1]`) ignoram as regras de hostname e seguem direto para `Resolver::classify()`.
  - Portas de destino fora de `$ports` são recusadas com `Reasons::Port`. O padrão de `$ports` é `[443]` quando `secureOnly: true`, senão `[80, 443]`; passe `[]` para aceitar qualquer porta válida `1..65535`.
- **Pinning de IP com resolução DNS única** — quando `$Client->Guard` está definido, toda discagem (inclusive literais IP, sem mutar `$Client->resolveLiterals`) resolve **estritamente uma vez** via `$Client->Resolution` (por padrão `DNS_Client_CLI::resolve()`). O cliente disca diretamente o(s) IP(s) aprovados mantendo `Host` / `:authority` e o `peer_name` TLS (SNI) no hostname original.
- **Validação pós-DNS de IP e proteção contra RRset misto** — todo IP resolvido é classificado via `Bootgly\ABI\IO\Resolver::classify()` (cobrindo IPv4-mapped IPv6 e NAT64 `64:ff9b::/96`). Sob o padrão `mixed: false`, qualquer resposta DNS que misture endereços `Scopes::Public` e não públicos — ou contenha qualquer escopo proibido junto a um permitido — é recusada em fail-closed com `Reasons::Mixed`. Defina `mixed: true` para filtrar apenas os endereços permitidos (recusando com `Reasons::Address` se nenhum restar).
- **Taint de redirect público → não público (`taint: true`)** — assim que qualquer salto na cadeia responde a partir de um IP `Scopes::Public`, qualquer salto de redirect seguinte que resolva para um IP não público é recusado com `Reasons::Taint` mesmo quando `$scopes` também inclui `Scopes::Private` ou `Scopes::Loopback`. O taint é rastreado por requisição, sem vazar entre chamadas independentes no mesmo cliente.
- **Callback `$Veto` por salto** — `Closure(Hop $Hop): bool` roda após a validação de IP e antes do connect TCP (e na reutilização de conexão do pool / redirects keep-alive na mesma origem usando o IP conectado sem re-resolver DNS). Retornar qualquer coisa diferente de `true` estrito, ou lançar exceção, recusa o salto com `Reasons::Redirect`. Se `$Client->Guard` e `$Client->Redirection` (como `pin()`) estiverem ambos definidos, ambos precisam aprovar o salto.
- **Recusas tipadas vs erros transitórios** — recusas determinísticas de política definem `$Response->code = 0` e `$Response->refusal` (`Guard\Reasons`) e **nunca** são retentadas por `maxRetries`. Recusas padrão de redirect também populam `$Response->refusal` mesmo quando `$Client->Guard` é `null` (`Hops`, `Downgrade`, `Credentials`, `Redirect`), enquanto `maxRedirects = 0` continua devolvendo o `3xx` bruto com `$Response->refusal === null`. Erros transitórios de DNS (`NXDOMAIN`, `SERVFAIL`, timeout de lookup) e falhas de TCP/TLS mantêm `$Response->refusal === null`.

### O que uma perna de redirect carrega

Headers pertencem à origem que os recebeu. Um salto para outra origem — outro esquema, host ou
porta, inclusive um upgrade `http` → `https` — carrega só os headers listados em
`crossOriginHeaders` (por padrão `Accept`, `Accept-Encoding`, `Accept-Language` e `User-Agent`),
mais os campos que descrevem um body que um 307/308 reenvia. `Authorization`, cookies, chaves de API
e um `Host` que você definiu ficam para trás — a nova origem recebe o próprio `Host` — e um salto
posterior de volta à primeira origem não os traz de volta. Acrescente um nome para carregá-lo:

```php
$Client->crossOriginHeaders[] = 'X-Request-Id';
```

Um salto que permanece na mesma origem mantém todos os headers.

As opções TLS seguem a mesma regra. A mesma origem mantém o contexto TLS da perna. Outra origem
recebe as opções que você passou para `configure()` menos as que pertencem à origem para a qual você
as configurou: o certificado de cliente (`local_cert`, `local_pk`, `passphrase`) nunca é apresentado
lá, `verify_peer`, `verify_peer_name` e `allow_self_signed` voltam aos padrões seguros do PHP,
`SNI_server_name` é removido e `peer_name` nomeia o novo host. Um bundle de CA (`cafile`, `capath`),
`peer_fingerprint` e a lista de cifras continuam valendo — um fingerprint fixado faz todo salto para
outro host falhar. Como os headers, essas opções não voltam num salto posterior à origem configurada:
a identidade do cliente só é apresentada nas pernas que nunca saíram dela.

Um salto que rebaixa de `https` para `http` é recusado: a requisição falha com código `0` e status `'Insecure Redirect'`, e nada é discado. Como 307 e 308 reenviam o body original, seguir esse salto o colocaria em texto claro na rede. Opte por permitir quando realmente precisar:

```php
$Client->allowInsecureRedirect = true;
```

### Quando uma cadeia para

- Passado o `maxRedirects`, a requisição falha com código `0` e status `'Too Many Redirects'`; o head
  do 3xx recusado continua legível (`$Response->Header->get('Location')`). `maxRedirects = 0`
  desabilita redirects: todo 3xx é devolvido como a resposta final.
- `'Redirect Refused'`, `'Too Many Redirects'`, `'Insecure Redirect'` e `'Redirect Failed'` nunca
  são retentados.
- Os modos batch e event-driven não conseguem rediscar: um salto que passa por todas as verificações
  acima mas precisa de outra conexão (outra origem, ou um 3xx com `Connection: close`) é entregue como
  o 3xx final. Uma recusa — pelas regras de esquema, pelo limite de saltos, pela regra de rebaixamento
  ou pela `Redirection` — chega a eles com código `0`, como qualquer outra falha.

Uma cadeia de redirects nunca re-aponta o cliente. Onde quer que a cadeia termine — em outra origem, ou em uma perna que não pôde ser discada — o host, a porta, as opções TLS e a contagem de workers que você configurou são restaurados e o pool de conexões é reconstruído para a sua própria origem, de modo que a próxima requisição vai para onde você a mandou. Um `configure()` chamado enquanto a cadeia roda é mantido no lugar disso. Um `request()` feito enquanto a cadeia roda, por um signal handler, não é enviado: o cliente está no alvo do redirect nesse momento, então a requisição falha com código `0` e status `'Connection Failed'`. `abort()` leva o cliente de volta à sua origem na hora. Uma perna que não pode ser discada falha com código `0` e status `'Redirect Failed'`, e nunca é repetida: repetir enviaria o caminho do alvo do redirect para o seu host original.

## Um cliente, uma origem

Um cliente fica ligado à origem que você passa em `configure()`, e as instâncias não interferem entre si: dois clientes no mesmo processo mantêm cada um o seu host, porta, opções TLS e pool. Nada é global ao processo — cada instância tem o seu próprio reactor, os seus próprios hooks de `on()`, os seus próprios contadores e o seu próprio pool, então qualquer número de clientes pode rodar lado a lado em um processo.

O modo event-driven também é por instância, e é exclusivo com a adoção de reactor: um cliente que adotou o reactor de um host via `react()` não pode entrar no modo event-driven — `on()` recusa, e `start()` recusa rodar. O modo event-driven é dono de um loop; um cliente de reactor adotado apenas pega um emprestado. Escolha um modelo de posse por cliente.

### Apontar um cliente em uso para outra origem

`configure()` pode ser chamado a qualquer momento: entre duas requisições, em um callback de resposta, em um timer do loop. Outro host, outra porta ou outras opções TLS são **outra origem**, e uma requisição pertence à origem para a qual foi feita — ela nunca vai para outra, nem as suas credenciais. O que acontece com o trabalho em andamento depende do modo:

| Modo | O que `configure()` para outra origem faz |
|---|---|
| Síncrono e batch | Toda requisição ainda não respondida falha com código `0`: na fila, em voo, esperando um retry ou em uma perna de redirect. Chame `drain()` antes para mantê-las. |
| Em um reactor do host | O mesmo. Uma requisição cuja conexão ainda está abrindo em uma Fiber também falha, quando essa discagem termina: a conexão é fechada e nunca serve à nova origem. |
| Event-driven | Uma requisição já enviada ainda é respondida, pela origem que a recebeu, e o callback recebe essa resposta; um redirect nela é entregue como o 3xx final, sem ser seguido, mesmo quando é a policy `Redirection` que chama `configure()`. Uma requisição preparada por `request()` e ainda não enviada é descartada: chame `configure()` primeiro e `request()` depois. |

O último `configure()` vale. Quando um timer ou um signal handler o chama enquanto um `request()` síncrono espera, essa requisição falha com código `0` e o cliente fica na nova origem depois que a chamada retorna, mesmo que ela estivesse seguindo um redirect.

No modo event-driven, peça a próxima requisição depois de `configure()`, no mesmo callback:

```php
$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response) use ($Client, $token): void {
      if ($Request->URI !== '/where') {
         return;
      }

      // A próxima requisição vai para files.example.com, em uma conexão nova
      $Client->configure(new Configs(host: 'files.example.com', port: 443, secure: []));
      $Client->request(method: 'GET', URI: '/report', headers: ['Authorization' => "Bearer {$token}"]);
   }
);
```

O cliente disca a nova origem logo depois do callback, envia a requisição para lá e fecha a conexão que estava usando. Essa discagem bloqueia o loop até conectar ou até `connectTimeout` acabar; quando ela falha, `Events::ResponseReceive` é chamado com código `0` e status `'Connection Failed'`. Uma requisição pedida nessa chamada não é discada por você: chame `connect()` depois dela, para uma origem de reserva, por exemplo. Um cliente com várias conexões move cada uma quando ela responde e o callback pede uma requisição.

Os mesmos host, porta e opções TLS são a mesma origem: configurá-los de novo (com outro `pool`, por exemplo) não encerra nenhuma discagem nem move nenhuma conexão event-driven. Nos modos síncrono e batch, porém, todo `configure()` refaz o pool, inclusive o da mesma origem: as conexões dele são fechadas, e uma requisição em voo em uma delas falha com código `0`, a menos que a [regra de replay do pool](#pool-de-conexões) a envie de novo: um método idempotente em uma conexão reutilizada, antes de qualquer byte da resposta. Chame `drain()` antes também nesse caso.

## Discando um nome

O cliente disca um endereço, nunca um nome: ele resolve `host` pelo nó [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) e conecta ao que volta. O nome em si continua em todo o resto — o header `Host:` (`:authority` no HTTP/2), os redirects e o TLS: o nome de servidor enviado (SNI) e o nome que o certificado precisa ter são `host`, não o endereço. Um literal IP — `192.0.2.10`, `[2001:db8::1]` ou um `2001:db8::1` sem colchetes — é discado como foi dado por padrão, sem lookup (a menos que `$resolveLiterals` seja `true`).

```php
$Client->configure(new Configs(host: 'api.example.com', port: 443, secure: []));

// Resolve api.example.com, disca o primeiro endereço, verifica o certificado para api.example.com
$Response = $Client->request(method: 'GET', URI: '/status');
```

Quando o nome tem vários endereços, eles são tentados um de cada vez:

- **Ordem** — a ordem do resolvedor (o destino que ele escolheria primeiro vem primeiro), com as famílias de endereço alternando: IPv6, IPv4, IPv6, …
- **Fallback** — um endereço que recusa a conexão, não é alcançável ou fica em silêncio durante a sua fatia do orçamento é pulado, e o próximo é discado. Uma falha de TLS encerra a discagem: outro endereço mostraria o mesmo certificado.
- **Memória** — um endereço que falhou é tentado por último nas discagens dos próximos 10 segundos (por processo, por endereço e porta), nunca pulado: um nome cujo único endereço falhou ainda o disca. Alcançá-lo o limpa.

Um único `connectTimeout` cobre a discagem inteira, lookup incluído: ele é tomado antes do lookup, então um nameserver lento gasta o mesmo orçamento. O connect TCP de cada endereço recebe o tempo restante dividido pelos endereços restantes — no mínimo 2 segundos — para que um primeiro endereço silencioso não gaste tudo, e o handshake TLS recebe o que sobra.

Num worker, dentro de `defer()`, o lookup faz park como o resto da discagem (veja [O que faz park](#o-que-faz-park)). Em qualquer outro lugar o lookup pergunta ao resolvedor do sistema — a resposta que a própria discagem do PHP teria — e bloqueia, como a discagem sempre fez. Fora de um worker, um nome que o resolvedor do sistema não resolveu é perguntado de novo na próxima discagem; num worker a falha dele é guardada por 5 segundos, para que um nome que não resolve não bloqueie toda requisição.

O lookup é a closure `$Resolution` do cliente, herdada de [`TCP_Client_CLI`](/manual/WPI/TCP/TCP_Client_CLI/overview/#discando-um-nome), onde o seu contrato de 5 argumentos (incluindo a porta `$port` de destino) é descrito. Definir `$Client->resolveLiterals = true` inclui também literais IP configurados pelo chamador em `$Resolution`. Cada salto de redirect entre origens fornecido pelo servidor sempre passa por `$Resolution` — incluindo redirects para literais IP ou portas não permitidas — mesmo quando `$resolveLiterals` é `false`, para que um cabeçalho `Location` remoto não consiga contornar `$Resolution` apontando para um IP literal (retornar à origem configurada restaura `$resolveLiterals`). Definir `$Resolution` como `null` disca o nome do jeito do PHP: um lookup bloqueante, e só o primeiro endereço (quando `$Guard` é `null`; quando `$Guard` está definido, `$Resolution = null` recorre a `DNS_Client_CLI::resolve()` para que o pinning de IP não possa ser contornado).

## Timeouts

```php
// ? Timeout de conexão
$Client->connectTimeout = 5;  // 5 segundos

// ? Timeout de resposta
$Client->timeout = 10;        // 10 segundos

$Response = $Client->request(method: 'GET', URI: '/slow-endpoint');

if ($Response->code === 0) {
   echo $Response->status;  // 'Timeout'
}
```

`code === 0` sempre significa que nenhuma resposta HTTP foi produzida, e `status` diz o motivo: `'Timeout'`, `'Cancelled'`, `'Connection Failed'`, `'Connection Lost'`, `'Connection Closed'`, `'Truncated Response'`, `'Response Too Large'`, `'Control Flood'` (HTTP/2: o servidor forçou mais que `maxControlBytes` de respostas não enviadas), `'Request Header Fields Too Large'`, `'Response Header Fields Too Large'` quando o head da resposta (status line + campos de header) passa de 64 KiB, `'Invalid Response'` quando o head não é framing HTTP/1.x válido ou mais de 64 respostas intermediárias vieram antes da final (HTTP/1.1 e HTTP/2), ou `'Invalid Chunked Encoding'` quando o framing de uma resposta chunked não é HTTP válido (uma linha de chunk-size que não é hexadecimal, grande demais para ser real ou maior que 8 KiB, uma chunk-extension inválida ou byte de controle por RFC 9112 §7.1.1, uma seção de trailers inválida ou acima de 64 KiB, ou dados de chunk que não terminam em CRLF como a RFC 9112 §7.1 exige).

O cliente não confia no framing de nenhum upstream. Uma resposta é `'Invalid Response'` quando a status line não é `HTTP/1.x SP 3DIGIT [SP reason]` com um código de 100 a 999 (a falta da reason phrase é aceita; um código de 600 a 999 é tratado como erro do servidor e mantém seu valor em `code`); quando o head traz um CR ou LF solto, uma linha de campo sem dois-pontos, um nome de campo que não é um token (espaço antes dos dois-pontos, um NUL, um byte de controle), ou um NUL no valor de um campo; quando o `Content-Length` não é um único número exato (sinal, sufixo, overflow, ou repetições que discordam — repetições idênticas são aceitas); quando o `Transfer-Encoding` está vazio; ou quando uma resposta HTTP/1.0 usa `Transfer-Encoding`. Uma linha de header dobrada (obs-fold) é unida com um espaço antes de ser lida. Uma resposta com `Transfer-Encoding` e `Content-Length` ao mesmo tempo é lida pelo `Transfer-Encoding` e sua conexão nunca é reutilizada. O `Connection` é lido como lista de tokens: `Connection: TE, close` ou `Connection:close` fecham a conexão.

Respostas intermediárias (1xx) — `100 Continue`, `102 Processing`, `103 Early Hints` — são lidas e descartadas antes da resposta final. Tanto no HTTP/1.1 quanto no HTTP/2, no máximo `HTTP_Client_CLI::INTERIM_LIMIT` (64) são aceitas por perna de resposta e cada head intermediário conta em `maxResponseBytes`; uma a mais falha a requisição com `'Invalid Response'`, para que um upstream não fique enviando respostas intermediárias em vez de responder. A contagem recomeça a cada perna de redirect e a cada retry.

Os dois timeouts limitam fases diferentes. `connectTimeout` limita cada **tentativa de discagem** — o lookup do nome, o connect TCP e o handshake TLS juntos (veja [Discando um nome](#discando-um-nome)); ele é gasto de novo a cada tentativa (um retry, uma perna de redirect, um replay). `timeout` arma apenas a **janela de resposta**, e só depois que a conexão está de pé e a requisição foi despachada.

Essa separação importa em um reactor adotado (veja [Modo Embedded](#modo-embedded)): um peer que aceita a conexão TCP mas nunca negocia mantém a Fiber deferida parkeada até `connectTimeout` expirar. Com `connectTimeout = 0` não há deadline de discagem nenhum, e a Fiber fica parkeada até a geração da deferral ser cancelada.

## Retries & Backoff

Retry automático em falha de conexão ou timeout, com backoff exponencial limitado e jitter:

```php
$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

$Client->maxRetries = 3;        // 0 = desabilitado (padrão)
$Client->retryDelay = 0.5;      // delay base: ~0.5s, ~1s, ~2s, ...
$Client->retryMaxDelay = 10.0;  // teto do backoff em segundos
$Client->retryTimeout = 30.0;   // orçamento wall-clock para toda a campanha de retry
$Client->retryJitter = 0.25;    // fração de jitter proporcional (0 = sem jitter)

$Response = $Client->request(method: 'GET', URI: '/unstable-endpoint');
```

### Retry em nível HTTP (`retryOn`)

Retentar com base em status codes de resposta é opt-in via `retryOn`, honrando o header de resposta `Retry-After`:

```php
$Client->maxRetries = 5;        // também orça os retries em nível HTTP
$Client->retryOn = [429, 503];  // retenta nesses status codes

$Response = $Client->request(
   method: 'POST',
   URI: '/jobs',
   body: ['task' => 'render']
);
// @ Em 429/503 o cliente espera (backoff ou Retry-After, o que for
//   maior) e retenta — até maxRetries vezes
```

Regras de retry:

- **Backoff**: `retryDelay` dobra a cada tentativa, limitado por `retryMaxDelay`, mais um jitter proporcional de até `retryJitter` × delay.
- **Orçamento da campanha**: `retryTimeout` (padrão `60.0`; `0` = ilimitado) é um orçamento wall-clock por requisição — um retry cuja espera excederia o orçamento é vetado e a requisição permanece falhada.
- **Retries por falha de rede** (conexão recusada/reset, timeout) aplicam-se apenas a métodos idempotentes: GET, HEAD, PUT, DELETE, OPTIONS, TRACE. Métodos não-idempotentes (POST, PATCH) só são retentados quando a requisição comprovadamente nunca foi enviada.
- **Falhas determinísticas nunca são retentadas**: qualquer recusa de política (`$Response->refusal !== null`), além de `'Cancelled'`, `'Response Too Large'`, `'Control Flood'`, `'Response Header Fields Too Large'`, `'Invalid Response'`, `'Invalid Chunked Encoding'`, `'Request Header Fields Too Large'`, `'Insecure Redirect'`, `'Redirect Failed'`, `'Redirect Refused'` e `'Too Many Redirects'` — a mesma resposta voltaria. `'Truncated Response'`, `'Connection Lost'` e `'Timeout'` são falhas de rede (com `$Response->refusal === null`) e seguem as regras acima. Nada é retentado depois que um chunk foi entregue ao `Request\Events::Receive` ou depois que um body de requisição em stream (`Generator` ou `Request\Events::Send`) começou a produzir bytes.
- **Retries em nível HTTP** (`retryOn`) são solicitados pelo servidor e aplicam-se a **qualquer** método. `Retry-After` é honrado nas formas delta-seconds e HTTP-date, limitado a 300 segundos (`MAX_RETRY_AFTER`); ele pode estender a espera de backoff computada, nunca encurtá-la.
- `retryOn` exige `maxRetries > 0` — o mesmo orçamento limita os dois tipos de retry.
- O backoff é **agendado no event loop** — esperar pela próxima tentativa nunca bloqueia o processo.

## Modo Batch

Envie múltiplas requisições concorrentes:

```php
$Client->batch();

$Response1 = $Client->request(method: 'GET', URI: '/users');
$Response2 = $Client->request(method: 'GET', URI: '/posts');
$Response3 = $Client->request(method: 'GET', URI: '/comments');

$Client->drain();

// @ Todas as respostas agora estão populadas
echo $Response1->code;  // 200
echo $Response2->code;  // 200
echo $Response3->code;  // 200
```

## Streaming de Bodies, Trailers e Cancelamento por Chamada :version="v1.6.0";

Requisições bufferizadas continuam sendo o padrão. Para fazer streaming de downloads grandes, feeds ao vivo, uploads ou trocas bidirecionais sem bufferizar payloads inteiros na memória, registre callbacks `Request\Events::Receive` / `Request\Events::Send` via `on()` (one-shot ou com uma `$key` reutilizável), passe um `Generator` diretamente em `$body` para uploads lineares e, opcionalmente, defina `$Client->idleTimeout` — a mesma API funciona em HTTP/1.1 e HTTP/2.

### Receber o body da resposta em stream (`Request\Events::Receive`)

Registre `Request\Events::Receive` (`Closure(string $chunk, Response $Response): mixed`) com `on()` para receber fatias decodificadas conforme chegam. `$Response` já traz código de status e headers preenchidos antes do primeiro chunk, `$Response->Body->raw` permanece `''`, e retornar `false` encerra o stream antecipadamente.

Sem `$key`, o handler é **one-shot** (consumido e limpo pelo próximo `request()` sem chave); com uma `$key` nomeada, o handler é **reutilizável** entre chamadas (inclusive em pernas paralelas de `batch()`) até ser removido com `forget()`:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response;


$Client = new HTTP_Client_CLI;
$Client->configure(new Configs(host: 'files.example.com', port: 443, secure: []));
$Client->idleTimeout = 15.0;

$File = fopen('/tmp/archive.bin', 'wb');
$Response = $Client
   ->on(RequestEvents::Receive, static function (string $chunk, Response $Response) use ($File): bool {
      fwrite($File, $chunk);

      return true; // retorne false para parar antes do EOF
   })
   ->request(method: 'GET', URI: '/downloads/archive.bin');
fclose($File);
```

- `Request\Events::Receive` sempre roda na **Fiber chamadora** (modo embedded) ou na **pilha do chamador** (modo standalone, saindo do event loop a cada entrega) — nunca dentro de um callback de leitura do reactor.
- No HTTP/1.1, chunks são entregues conforme os bytes chegam (um único chunk de 1 MiB atravessa a marca d'água de 64 KiB sem deadlock); a leitura pausa acima de 64 KiB não entregues e retoma abaixo de 32 KiB.
- No HTTP/2, **apenas a janela de recepção do stream** aguarda o consumo pelo `Receive`; a janela da conexão é reposta no recebimento para que um callback lento ou parkeado nunca trave streams irmãos na mesma conexão.
- Chunks entregues liberam sua carga em `maxResponseBytes`, permitindo que streams de vários GiB passem por um `maxResponseBytes` pequeno enquanto head + bytes não entregues permanecem limitados.
- Redirects seguidos (3xx) e status de `retryOn` são decididos no head da resposta para que seus bodies nunca cheguem ao `Receive`.
- Lançar uma exceção no `Receive` cancela a chamada de forma limpa antes de propagar; chamadas seguintes no mesmo cliente continuam funcionando normalmente.

### Enviar o body da requisição em stream (`Generator` ou `Request\Events::Send`) e HTTP/2 bidirecional

Para uploads lineares (arquivos, streams gerados), passe um **`Generator`** diretamente em `$body` — o cliente fatia automaticamente os chunks gerados conforme o crédito de controle de fluxo do peer:

```php
$Upload = $Client->request(
   method: 'PUT',
   URI: '/blobs/42',
   headers: ['Content-Type' => 'application/octet-stream'],
   body: (static function () use ($fh): Generator {
      while (($chunk = fread($fh, 65_536)) !== false && $chunk !== '') {
         yield $chunk;
      }
   })()
);
```

Para trocas **ping-pong** full-duplex onde os chunks de saída dependem das respostas de entrada, registre `Request\Events::Send` (`Closure(int $budget): null|string`) junto com `Request\Events::Receive` (pareando pela mesma `$key` ou one-shot; passar um `$body` não-nulo junto com `Request\Events::Send` lança `InvalidArgumentException`). No HTTP/1.1, uploads em stream usam `Transfer-Encoding: chunked` automaticamente, a menos que você forneça um `Content-Length` explícito correspondente ao total de bytes emitidos; no HTTP/2, os chunks viram frames `DATA` respeitando o controle de fluxo do peer.

Se um servidor enviar uma resposta final `2xx` antecipada enquanto o corpo da requisição (`string`, `Generator` ou `Request\Events::Send`, em HTTP/1.1 ou HTTP/2) ainda está sendo enviado e parar de ler o restante do payload, o cliente aguarda o término do envio em vez de entregar um `2xx` prematuro sobre um upload truncado. Quando o envio trava além de `$timeout`, a chamada falha em fail-closed com `code === 0` e `status === 'Timeout'` (com `$maxRetries > 0`, uploads bufferizados idempotentes como `PUT` seguem as regras de retry por falha de rede, enquanto uma fonte em stream `Generator` ou `Request\Events::Send` que já começou a produzir bytes nunca é retentada).

`Request\Events::Send` tem três valores de retorno distintos:

- **`string` não vazia** — bytes do body para transmitir.
- **`''` (string vazia)** — *nada ainda*; mantém o body da requisição aberto sem encerrar o stream e volta a consultar quando chegam dados do peer, crédito de janela ou prontidão de escrita.
- **`null`** — fim do body da requisição (`0\r\n\r\n` no HTTP/1.1, `END_STREAM` no HTTP/2).

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;

$next = 'ping-1';
$step = 1;

$Client
   ->on(RequestEvents::Receive, static function (string $chunk) use (&$next, &$step): void {
      echo "Recebido: {$chunk}\n";
      $step++;
      $next = $step <= 3 ? "ping-{$step}" : null;
   }, key: 'rpc')
   ->on(RequestEvents::Send, static function (int $budget) use (&$next): null|string {
      if ($next === null) {
         return null; // encerra o stream de saída
      }
      if ($next === '') {
         return '';   // nada ainda — aguarda o chunk do peer
      }
      $chunk = $next;
      $next = '';

      return $chunk;
   }, key: 'rpc');

$Response = $Client->request(
   method: 'POST',
   URI: '/stream',
   headers: ['TE' => 'trailers'],
   key: 'rpc'
);
$Client->forget(key: 'rpc');
```

### Timeout de ociosidade do peer (`$Client->idleTimeout`)

`$Client->idleTimeout` (`int|float` em segundos; `0` desativa, valor negativo/não finito lança `InvalidArgumentException`) limita o silêncio do peer independentemente do `$timeout` total. O relógio de ociosidade corre **apenas enquanto se aguarda o peer** — ele pausa automaticamente enquanto `Receive` ou `Send` está executando ou parkeado, e enquanto o backpressure impede o peer de enviar. Quando o peer realmente silencia por `$idleTimeout` segundos, a chamada termina com `code === 0` e `status === 'Timeout'`.

### Regra de reentrância

Chamar `on()`, `forget()`, `request()`, `batch()`, `drain()` ou `abort()` na **mesma** instância de `HTTP_Client_CLI` de dentro de `Receive`, `Send` ou de um `Generator` em `$body` lança `LogicException` **antes** de alterar handlers ou despachar qualquer requisição. Quando um callback de streaming precisa fazer outra chamada HTTP de saída, use uma **segunda** instância de `HTTP_Client_CLI` ou um segundo resource `Response\Resources\HTTP`. Chamar `cancel($Response)` dentro de `Receive` é permitido.

### Trailers de resposta

Trailers validados de respostas HTTP/1.1 chunked e frames `HEADERS` finais de HTTP/2 ficam expostos em `$Response->trailers` (nomes em minúsculas, `string` ou `array<int,string>` para campos repetidos) e **nunca** se misturam em `$Response->Header` / `$Response->headers`. Envie `TE: trailers` em requisições HTTP/2 para anunciar suporte a trailers:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;

$Response = $Client
   ->on(RequestEvents::Receive, static function (string $chunk): void {
      // processa os frames da resposta
   })
   ->request(
      method: 'POST',
      URI: '/rpc',
      headers: ['TE' => 'trailers']
   );

$grpcStatus = $Response->trailers['grpc-status'] ?? null;
```

Campos de framing, roteamento, autenticação/cookie e específicos de conexão (`authorization`, `connection`, `content-length`, `host`, `keep-alive`, `proxy-authenticate`, `proxy-authorization`, `proxy-connection`, `set-cookie`, `te`, `trailer`, `transfer-encoding`, `upgrade`, `www-authenticate`), pseudo-headers, bytes de controle e obs-fold são rejeitados em trailers; campos sensíveis em trailers são redatados em dumps de depuração, e trailers contam em `maxResponseBytes` tanto em HTTP/1.1 quanto em HTTP/2.

### Cancelamento por chamada (`cancel()`)

Cancele uma única chamada ativa passando o seu handle `Response` para `cancel()`:

```php
$Client->batch();
$Slow = $Client->request(method: 'GET', URI: '/slow');
$Fast = $Client->request(method: 'GET', URI: '/fast');

// Cancela apenas $Slow — $Fast completa normalmente
$Client->cancel($Slow);
$Client->drain();
```

- No **HTTP/2**, `cancel()` envia `RST_STREAM(CANCEL)` apenas para aquele stream, mantendo a conexão multiplexada e sua janela de controle de fluxo de conexão intactas para chamadas irmãs e futuras.
- No **HTTP/1.1**, `cancel()` fecha apenas a conexão daquela chamada, sem tocar em conexões irmãs ou do pool.
- Retorna `true` quando a chamada estava ativa e foi cancelada (`code === 0`, `status === 'Cancelled'`); retorna `false` se já concluiu, já foi cancelada ou é desconhecida.

### Consumindo Server-Sent Events

Combine `Request\Events::Receive` com o decodificador público WHATWG `text/event-stream` `Bootgly\WPI\Modules\HTTP\Client\SSE` (o espelho no lado cliente de `Bootgly\WPI\Modules\HTTP\Server\SSE`):

```php
use Bootgly\WPI\Modules\HTTP\Client\SSE;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events as RequestEvents;


$Client = new HTTP_Client_CLI;
$Client->configure(new Configs(host: 'api.example.com', port: 443, secure: []));
$Client->idleTimeout = 30.0;

$Decoder = new SSE(maxEventBytes: 1_048_576);

$Client
   ->on(RequestEvents::Receive, static function (string $chunk) use ($Decoder): bool {
      foreach ($Decoder->feed($chunk) as $Event) {
         echo "[{$Event->event}] ({$Event->id}) {$Event->data}\n";
         if ($Event->event === 'done') {
            return false; // encerra o stream antecipadamente
         }
      }

      return true;
   }, key: 'sse')
   ->request(
      method: 'GET',
      URI: '/events',
      headers: ['Accept' => SSE::TYPE],
      key: 'sse'
   );
$Decoder->finish();
$Client->forget(key: 'sse');
```

`Client\SSE` aceita fronteiras arbitrárias de chunk (incluindo divisões de 1 byte no BOM UTF-8 inicial e em `\r\n`), finais `\r` / `\n` / `\r\n`, comentários (`:...`), `event`, `data`, `id` (ignorando valores com `U+0000`, aplicando na linha em branco e zerando com `id:` vazio), `retry` apenas com dígitos ASCII, e aplica `$maxEventBytes` (`OverflowException`) sem contar heartbeats de comentário. Conforme a spec WHATWG, um evento final sem linha em branco no EOF é descartado por `finish()`.

> [!NOTE]
> Streaming via `Request\Events`, bodies `Generator` e `$idleTimeout` são suportados nos modos síncrono, batch e embedded (HTTP/1.1 e HTTP/2) sem ativar o modo event-driven legado (`HTTP_Client_CLI\Events`). O modo event-driven permanece HTTP/1.1 bufferizado e lança `LogicException` se `Request\Events`, um `$body` `Generator` ou `$idleTimeout > 0` for usado. A descompressão automática de respostas (`gzip`/`deflate`) não é feita pelo cliente.

## Modo Event-Driven

Registre hooks para operação totalmente assíncrona:

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Events;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: '127.0.0.1', port: 8080)
);

$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response): void {
      echo "Status: {$Response->code}\n";
      echo "Body: {$Response->body}\n";
   }
);

$Client->request(method: 'GET', URI: '/');
$Client->start();
```

### Uma requisição depois da outra

`request()` prepara uma requisição, e cada `connect()` abre uma conexão que a envia. Uma requisição preparada em um callback de resposta é enviada assim que o callback retorna, sem `connect()`:

```php
$targets = ['/one', '/two', '/three', '/four', '/five'];
$left = count($targets);

$Client->on(
   Events::WorkerStarted,
   function (HTTP_Client_CLI $Client) use (&$targets): void {
      // Duas conexões, cada uma com uma primeira requisição própria
      for ($index = 0; $index < 2; $index++) {
         $Client->request(method: 'GET', URI: array_shift($targets));
         $Client->connect();
      }

      $Client->Event->loop();
   }
);
$Client->on(
   Events::ResponseReceive,
   function (Request $Request, Response $Response) use ($Client, &$targets, &$left): void {
      echo "{$Request->URI}: {$Response->code}\n";

      // Esta conexão segue com o próximo alvo
      if ($targets !== []) {
         $Client->request(method: 'GET', URI: array_shift($targets));
      }
      // Todos os alvos foram respondidos: feche as conexões, e o loop termina
      if (--$left === 0) {
         $Client->abort();
      }
   }
);

$Client->start();
```

- O cliente guarda **uma** requisição preparada: a última, tenha ela sido preparada por um callback de resposta, um timer, outro hook ou o código depois do `connect()`. Ela leva só os seus próprios headers e body.
- Quando nenhuma conexão a enviou ainda, a próxima resposta a envia, **uma vez**: logo depois do callback, na conexão que respondeu, ou em uma nova quando aquela fecha (`Connection: close`, um body que termina com a conexão) ou foi fechada pelo callback.
- Todo `connect()` envia a requisição preparada: conexões abertas uma depois da outra com um único `request()` antes delas a enviam uma vez cada uma. A resposta de uma conexão que continua aberta a consome, então um `connect()` posterior sem um `request()` antes abre uma conexão ociosa: nada sai uma segunda vez.
- Um callback que não pede nada não envia nada: a conexão fica aberta e ociosa, e quando o servidor a fecha mais tarde nenhum callback é chamado.
- Uma requisição preparada em `Events::ClientConnect` toma o lugar da que estava preparada, e é ela que aquela conexão envia. Em uma conexão que o próprio cliente abre para uma requisição, a enviada é essa requisição.
- Abrir uma conexão nova bloqueia o loop até conectar ou até `connectTimeout` acabar. Quando ela falha, `Events::ResponseReceive` é chamado com código `0` e status `'Connection Failed'`.
- Depois de uma falha (código `0`) nada é discado por você: a requisição preparada no callback dela, ou mais tarde, espera o seu `connect()`. Para tentar de novo a requisição que falhou, prepare-a de novo: `request(...)`, depois `connect()`.
- Sem nada preparado desde então, o `connect()` depois de uma falha, ou de uma resposta cuja conexão fechou, depende de como a última requisição foi enviada. Uma que um `connect()` tinha enviado sai de novo, mesmo quando foi outra a requisição que falhou: o servidor pode já tê-la processado, então prepare outra antes quando ela não puder se repetir. Uma que uma resposta tinha enviado não é guardada, e uma conexão ociosa é aberta.
- Cada conexão tem a sua `Request` e a sua `Response`. Uma requisição para o método e o alvo que a conexão acabou de usar, com os mesmos headers e body, preenche os mesmos dois objetos de novo: copie o que for guardar.

### Hooks Disponíveis

| Hook | Assinatura | Descrição |
|---|---|---|
| `Events::WorkerStarted` | `Closure(HTTP_Client_CLI $Client)` | Chamado na inicialização da instância do worker. |
| `Events::ClientConnect` | `Closure($Socket, $Connection)` | Chamado quando uma conexão é estabelecida. |
| `Events::ClientDisconnect` | `Closure($Connection)` | Chamado quando uma conexão é fechada. |
| `Events::DataRead` | `Closure($Socket, $Connection)` | Chamado após a leitura de dados raw da resposta. |
| `Events::DataWrite` | `Closure($Socket, $Connection)` | Chamado após a escrita dos dados da requisição. |
| `Events::ResponseReceive` | `Closure(Request, Response)` | Chamado quando uma resposta HTTP completa é recebida, ou quando a requisição falha (código `0`). |

## Modo Embedded

Um cliente pode rodar **dentro** de outro runtime em vez de conduzir um loop próprio. No modo embedded ele adota o reactor do host — tipicamente o de um worker do HTTP Server — e toda espera faz park da Fiber chamadora em vez de bombear um event loop privado. O worker continua servindo as outras conexões enquanto o upstream responde.

A receita feita à mão, dentro de uma resposta deferida, são quatro chamadas nesta ordem:

```php
use Bootgly\WPI\Interfaces\TCP_Server_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response;


return $Response->defer(function (Response $Response) {
   $Client = new HTTP_Client_CLI(HTTP_Client_CLI::MODE_EMBEDDED);
   $Client->react(TCP_Server_CLI::$Event);
   $Client->schedule(fn (mixed $value = null): Response => $Response->wait($value));
   $Client->configure(
      new Configs(host: '127.0.0.1', port: 8080)
   );

   $Upstream = $Client->request(method: 'GET', URI: '/users/1');

   $Response->JSON->send(['code' => $Upstream->code]);
});
```

- `MODE_EMBEDDED` — o cliente roda dentro do runtime de outro processo: sem lock de estado de processo, sem Commands/Terminal, sem broadcast de sinal de shutdown e sem sobrescrever as vars de debugging. O host é dono de tudo isso.
- `react()` — adota o reactor do host. O cliente deixa de ser dono do seu loop: `halt()` libera apenas a sua própria contabilidade e nunca destrói o reactor do host, e `start()` lança exceção. Precisa ser chamado antes de qualquer conexão ser aberta.
- `schedule()` — injeta a bridge de espera. `$Response->wait()` faz park da Fiber deferida sobre um readiness (ou um resource, ou `null`), e o cliente usa essa bridge para toda espera que ele passaria dentro de um loop.
- `configure()` — a mesma configuração de origem de qualquer outro cliente.

### O que faz park

`request()` faz park da Fiber deferida até a `Response` estar completa. `batch()` + `drain()` fazem park dela até toda requisição em batch se resolver — aqui `drain()` não roda um loop, ele faz park.

Se um throw interrompe esse park — o `Timeout` do deferral, por exemplo — `drain()` ainda encerra o modo batch na saída, então um job que o captura pode continuar usando o cliente. As requisições do batch interrompido continuam pendentes: o próximo `request()` ou `drain()` espera por elas também, a menos que `abort()` as descarte antes.

A discagem também faz park, a partir do nome: o nome do host é resolvido pelo nó [`DNS_Client_CLI`](/manual/WPI/DNS/DNS_Client_CLI/overview/) no loop do worker, depois abrir a conexão faz park sobre readiness de escrita e o handshake TLS faz park sobre readiness de leitura, em fatias de 1 segundo limitadas pelo deadline de discagem. Assim, um nameserver lento, ou um upstream inalcançável ou silencioso, não custa nada ao worker além de uma consulta e um socket discando — o reactor continua ticando e as outras conexões continuam sendo servidas. Como os endereços do nome são tentados está em [Discando um nome](#discando-um-nome).

### Uma Fiber é dona de um cliente

Um cliente embedded é conduzido por exatamente **uma** Fiber. Código rodando na pilha do reactor — um callback de timer, o handler de outra conexão — nunca disca: ele enfileira a requisição e acorda a Fiber dona, que atende a fila entre os parks. Campanhas de retry seguem a mesma regra: o timer de backoff dispara na pilha do reactor do host e apenas entrega o re-dispatch; quem o executa é a Fiber dona.

Não compartilhe um cliente embedded entre contextos deferidos, e não chame `request()` de dentro de um callback do reactor.

### Leia a requisição dentro da Fiber

Dentro da Fiber deferida, leia o estado da requisição de entrada a partir de `WPI->Request` — nunca de um `$Request` capturado por `use ()`:

```php
return $Response->defer(function (Response $Response) {
   $URI = WPI->Request->URI;  // ✅ a requisição admitida desta própria deferral
   // ...
});
```

`defer()` clona a requisição admitida para dentro da deferral e a instala como `WPI->Request` em cada segmento de execução daquela Fiber. Já o objeto `$Request` vivo pertence à troca que o worker está decodificando no momento — quando a Fiber retomar, ele pode já estar carregando outra requisição, intercalada.

### Falha, abort e o episódio parkeado

Todo terminal de falha resolve o episódio parkeado: a Fiber retoma exatamente uma vez, com `code === 0` e um `status` nomeado — o mesmo contrato que o cliente standalone honra. Isso inclui as duas falhas exclusivas deste modo:

- Uma rejeição por orçamento de fds pelo reactor do host (*selector admission*) falha o conjunto em voo de forma determinística em vez de pendurar a Fiber para sempre.
- Inanição de capacidade — um deadline silencioso inteiro expirou e a fila ainda não pôde ser pareada com uma conexão enquanto nada está em voo — falha a fila em alto e bom som (`'Connection Failed'`) em vez de parkear indefinidamente. Vale só para uma requisição que nada mais limita: com um `timeout` ou um deadline, a espera termina ali com `'Timeout'`, como no loop do próprio cliente.

`abort()` abandona tudo de uma vez: requisições enfileiradas, em voo e em retry, e a que ainda está abrindo a sua conexão, terminalizam com código `0` (`'Connection Failed'`, ou `'Truncated Response'` quando bytes já tinham chegado), e **toda** conexão é fechada — inclusive as keep-alive ociosas, porque elas também seguram registros no reactor. Uma discagem que espera em uma Fiber termina quando ela acorda: o seu socket é fechado e a sua requisição, nunca enviada, retorna ali. O cliente continua utilizável e o próximo `request()` disca do zero, mas o piso do pool (`pool['min']`) não é reaquecido: o warm-up é por configuração, e o pool se reenche sob demanda até `pool['max']`. Um episódio de drain parkeado, se houver um aberto, é acordado para observar a quiescência.

`unpark()` é o companheiro para um contexto que **nunca** vai retomar — uma Fiber despejada cuja geração já foi resolvida. Ele aposenta o notificador daquele episódio. Nunca o chame enquanto a Fiber parkeada ainda puder retomar: o reactor ainda segura a ponta de leitura. `$parked` diz se existe um episódio aberto.

### Prefira o response resource

Tudo acima é o que o response resource HTTP built-in já faz por você. Registre-o uma vez e chame-o de dentro do `defer()`:

```php
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Configs as ServerConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Configs as ResponseConfigs;
use Bootgly\WPI\Nodes\HTTP_Server_CLI\Response\Resources\HTTP;


$HTTP_Server_CLI->configure(
   new ServerConfigs(host: '0.0.0.0', port: 8080, workers: 4),
   new ResponseConfigs(Resources: [
      'Upstream' => static fn (object $Context): HTTP => new HTTP(host: 'api.example.com', secure: [])
   ])
);

$Response->defer(function (Response $Response) {
   $Upstream = $Response->Upstream->request(method: 'GET', URI: '/users/1');
   $Response->JSON->send(['code' => $Upstream->code]);
});
```

Ele monta `MODE_EMBEDDED`, `react()` e `schedule()` por você, e libera o cliente quando a deferral se resolve. Recorra à receita feita à mão apenas quando você precisar de um cliente que o resource não dá. Veja a página [Response Resources](/manual/WPI/HTTP/HTTP_Server_CLI/Response/Resources/overview/).

O transporte HTTP do **[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**
(**[`MCP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)**) é
construído sobre este modo: dentro de `defer()` ele monta um recurso de resposta HTTP próprio no
`Response` da deferral, com redirects e retries desligados.

## Suporte a 100-Continue

O cliente trata automaticamente `Expect: 100-continue` para bodies de requisição grandes:

```php
$Response = $Client->request(
   method: 'POST',
   URI: '/upload',
   headers: ['Expect' => '100-continue'],
   body: $largePayload
);
// @ Headers são enviados primeiro.
// @ Body é enviado apenas após o servidor responder com 100 Continue.
```

`Expect: 100-continue` é exclusivo do HTTP/1.1 — em conexões HTTP/2 o header é removido (campos específicos de conexão são proibidos pela RFC 9113 §8.2.2) e o body é enviado imediatamente.

Se um servidor HTTP/1.1 devolver uma resposta final sem `100 Continue`, o cliente descarta o body não enviado e fecha a conexão em vez de reutilizá-la (RFC 9110 §10.1.1). Da mesma forma, quando uma resposta final chega antes do fim do envio do body (string, `Generator` ou `Request\Events::Send`), respostas `4xx`/`5xx` (e `3xx` ao abortar) interrompem o envio imediatamente — enviando `RST_STREAM(NO_ERROR)` em HTTP/2 — enquanto um `2xx` antecipado conclui o envio do body, salvo se o peer fechar ou enviar `RST_STREAM(NO_ERROR)` (um reset diferente de `NO_ERROR` falha o stream, e um servidor travado falha fechado com código `0` `'Timeout'`).

## Arquitetura

O HTTP Client CLI é construído sobre a infraestrutura do TCP Client CLI:

| Camada | Componente |
|---|---|
| **TCP** | `TCP_Client_CLI` + Connections + Packages |
| **HTTP** | `HTTP_Client_CLI` + Request + Response + Encoders/Decoders |

Cada instância de cliente é dona de um reactor `Select` próprio — a mesma classe de reactor que alimenta o HTTP Server — ou adota o de um host via `react()` (veja [Modo Embedded](#modo-embedded)). O gerenciamento de conexões e o modelo de I/O non-blocking são compartilhados com o server de todo modo.

## Referência

### `Bootgly\WPI\Nodes\HTTP_Client_CLI`

`react()`, `schedule()`, `$Event`, `$owned`, `$Wait` e `MODE_EMBEDDED` são herdados sem alteração de [`TCP_Client_CLI`](/manual/WPI/TCP/TCP_Client_CLI/overview/) e não são repetidos abaixo.

```php
public function configure (Bootgly\ABI\Configs ...$Configs): self
```

Adota um Configs por concern — para este cliente, `HTTP_Client_CLI\Configs` — em qualquer ordem, e devolve o cliente para encadeamento. Lança `InvalidArgumentException` em uma classe de Configs repetida na mesma chamada ou em um Configs que este node não aceita, e `ArgumentCountError` enquanto `host` e `port` nunca tiverem sido definidos. Ele aposenta todas as conexões do pool, então nos modos síncrono e batch uma requisição em voo em uma delas falha com código `0`, inclusive quando a mesma origem é configurada de novo (nesse caso, uma idempotente em uma conexão reutilizada pode ser enviada de novo). Outro host, outra porta ou outras opções TLS também falham, nesses modos, toda outra requisição ainda pendente para a origem anterior: na fila, esperando um retry ou com a conexão ainda abrindo. No modo event-driven, uma requisição já enviada ainda é respondida, uma preparada e não enviada é descartada, e a próxima de um callback de resposta sai em uma conexão nova. Veja [Apontar um cliente em uso para outra origem](#apontar-um-cliente-em-uso-para-outra-origem).

```php
new Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs(/* apenas named arguments */)
```

O alvo do cliente e o seu transporte. Apenas named arguments — o primeiro slot do construtor é o guard `Bootgly\ABI\Argument`, então uma chamada posicional levanta um `TypeError`. `secure` recebe opções de contexto de stream SSL/TLS (`[]` para os padrões; `peer_name` é auto-definido a partir de `host`, com colchetes removidos para literais IPv6). `pool` recebe os limites do pool de conexões `['min' => N, 'max' => N]` (padrões: min `0`, max `1`); quando omitido em uma reconfiguração, os limites anteriores são mantidos. `enableHTTP2` seleciona o modo de negociação HTTP/2 (`null` = ALPN quando `secure` está definido; `true` = também h2c prior knowledge em cleartext; `false` = nunca); quando omitido, o valor atual da propriedade é mantido.

| Parâmetro | Tipo | Padrão | Descrição |
|---|---|---|---|
| `host` | `string` | — (obrigatório) | Host alvo para conexão. |
| `port` | `int` | — (obrigatório) | Porta alvo. |
| `workers` | `int` | `0` | Número de processos worker criados via fork (para benchmarking). |
| `secure` | `null\|array` | `null` | Opções de contexto seguro SSL/TLS. |
| `pool` | `null\|array` | `null` | Limites do pool de conexões: `['min' => N, 'max' => N]`. |
| `enableHTTP2` | `null\|bool` | `null` | Modo de negociação HTTP/2. |

```php
public function on (
   Event & BackedEnum $Event,
   Closure $Callback,
   null|string $key = null
): self
```

Registra ou um hook do ciclo de vida event-driven (`HTTP_Client_CLI\Events::*` — `$key` deve ser `null`, senão lança `InvalidArgumentException`) ou um callback de streaming por requisição (`HTTP_Client_CLI\Request\Events::Receive` ou `Request\Events::Send`, que nunca ativa o modo event-driven). Quando `$key` é `null` (padrão), callbacks de `Request\Events` são one-shot e consumidos pelo próximo `request()` sem chave; quando `$key` é uma string não vazia, persistem entre chamadas `request(..., key: $key)` (inclusive pernas paralelas em `batch()`) até serem removidos com `forget()`. Passar `$key` vazia lança `InvalidArgumentException`; chamar `on()` de forma reentrante de dentro de um callback de streaming lança `LogicException`.

```php
public function forget (
   null|(Event & BackedEnum) $Event = null,
   null|string $key = null
): self
```

Remove callbacks de streaming `Request\Events` registrados: quando `$key` é `null`, `forget()` limpa todos os handlers one-shot pendentes e `forget($Event)` limpa apenas aquele evento one-shot pendente (sem tocar nos handlers com chave); quando `$key` é informada, `forget(key: $key)` remove todos os handlers de `Request\Events` sob aquela chave e `forget($Event, key: $key)` remove somente aquele evento específico sob `$key`. Lança `InvalidArgumentException` para enums fora de `Request\Events` ou `$key` vazia, e `LogicException` se chamado de forma reentrante de dentro de um callback de streaming.

```php
public function request (
   string $method = 'GET',
   string $URI = '/',
   array $headers = [],
   mixed $body = null,
   null|string $key = null
): self|Response
```

Envia uma requisição HTTP. `method` deve ser um token HTTP e `URI` deve usar origin-form (`/caminho?query`), ou `*` com `OPTIONS`; espaços raw, controles, barras invertidas e fragments são rejeitados com `InvalidArgumentException` antes de qualquer conexão ser aberta. `$body` aceita `string`, `array` ou `Generator` (upload linear em stream fatiado pelo crédito de controle de fluxo; chunks vazios `''` emitidos são ignorados). Passar um `$body` não-nulo junto com um callback `Request\Events::Send`, uma `$key` vazia ou desconhecida, ou `Content-Length` + `Transfer-Encoding` em conflito com upload em stream lança `InvalidArgumentException`. Usar `Request\Events`, um `$body` `Generator` ou `$idleTimeout > 0` no modo event-driven, ou chamar `request()` de forma reentrante dentro de um callback de streaming ou `Generator`, lança `LogicException`. No modo sync, aguarda até a `Response` estar completa (seguindo redirects e executando retries). No modo batch, retorna imediatamente uma referência de `Response` — populada depois pelo `drain()`. No modo event-driven, retorna `self` e prepara a requisição que o `connect()`, ou a próxima resposta, envia — veja [Uma requisição depois da outra](#uma-requisição-depois-da-outra). Em um reactor adotado, a Fiber deferida faz park a cada espera e executa os callbacks de streaming estritamente nessa Fiber.

```php
public function cancel (Response $Response): bool
```

Cancela uma única requisição ativa sem afetar chamadas irmãs. No HTTP/2 envia `RST_STREAM(CANCEL)` mantendo a conexão multiplexada e sua janela de controle de fluxo de conexão intactas; no HTTP/1.1 fecha apenas a conexão daquela chamada. Marca a resposta com `code = 0` e `status = 'Cancelled'`, cancela timers e entradas de fila/retry e acorda qualquer episódio de drain parkeado. Retorna `true` quando a chamada estava ativa e foi cancelada, ou `false` se já concluiu, já foi cancelada ou é desconhecida.

```php
public function batch (): void
```

Entra no modo batch: chamadas subsequentes de `request()` são adiadas até `drain()` ser chamado, permitindo execução concorrente. Requisições além do `max` do pool entram na fila e são promovidas conforme capacidade é liberada; sobre HTTP/2 elas multiplexam como streams em uma conexão.

```php
public function drain (): void
```

Executa o event loop até todas as requisições pendentes completarem e, então, sai do modo batch. Em um reactor adotado, ele faz park da Fiber chamadora até toda requisição pendente completar, em vez de rodar um loop.

```php
public function abort (): void
```

Abandona toda requisição enfileirada, em voo e em retry e fecha toda conexão — inclusive as keep-alive do pool. Uma requisição cuja conexão ainda está abrindo também é abandonada: ela nunca é enviada, e a sua chamada retorna quando essa discagem termina. Um cliente event-driven guarda a requisição preparada antes, e só o próximo `connect()` a envia. O cliente continua utilizável: o próximo `request()` disca do zero. O piso do pool (`pool['min']`) não é reaquecido — o warm-up é por configuração, e o pool se reenche sob demanda até `pool['max']`. As requisições abandonadas terminalizam com código `0` (`'Connection Failed'`, ou `'Truncated Response'` quando bytes já tinham chegado), e um episódio de drain parkeado, se houver um aberto, é acordado para observar a quiescência — seu notificador é fechado pela própria Fiber parkeada quando ela retoma; `unpark()` é para uma que nunca vai retomar.

```php
public function unpark (): void
```

Aposenta o episódio de drain parkeado de um contexto que nunca vai retomar. O notificador do episódio é o par de descritores do próprio cliente, fechado pela Fiber parkeada quando ela retoma; uma Fiber despejada (com a geração já resolvida) nunca retoma, então o caminho resolvido aposenta o par ele mesmo. Nunca o chame enquanto a Fiber parkeada ainda puder retomar — o reactor ainda segura a ponta de leitura.

```php
public function pin (): static
```

Instala uma política `Redirection` que segue um salto só quando ele mantém o esquema, o host e a porta exatos para os quais o cliente está configurado agora, e retorna o cliente. O pino não se move quando o cliente é reconfigurado depois — chame `pin()` de novo; `$Redirection = null` o remove. Lança `LogicException` num cliente que nunca foi configurado: ele não tem origem para prender.

```php
public bool $parked { get; }
```

Se há um episódio de drain atualmente parkeado neste cliente.

```php
public int $maxRedirects = 10;
```

Máximo de redirects a seguir por requisição. Passado dele, a requisição falha com código `0` e status `'Too Many Redirects'`, nunca retentada. `0` desabilita redirects: todo 3xx é devolvido como a resposta final.

```php
public null|Closure $Redirection = null;
```

Política de destino para redirects: `Closure(string $host, int $port, bool $secure): bool`, consultada em cada salto — inclusive na mesma origem — com o host do alvo (em minúsculas; um literal IPv6 sem colchetes, sem ponto final). Qualquer coisa diferente de `true`, ou uma exceção, faz a requisição falhar com código `0` e status `'Redirect Refused'` (`$Response->refusal === Reasons::Redirect`). `null` segue qualquer alvo http(s).

```php
public null|Guard $Guard = null;
```

Guard SSRF de saída e veto por salto de redirect (`null` = desabilitado). Aplica checagens pré-DNS de host/porta/esquema/credenciais, pinning de IP em lookup DNS único via `$Resolution`, validação pós-DNS de escopo/misto/taint e `Guard::$Veto` por salto antes do connect TCP ou reuso no pool. Compõe em mão única com `$Redirection` (`pin()`): quando ambos estão definidos, ambos precisam aprovar o salto.

```php
public array $crossOriginHeaders = ['accept', 'accept-encoding', 'accept-language', 'user-agent'];
```

Headers da requisição que um redirect leva para outra origem, comparados sem diferenciar maiúsculas. Todo outro header que você definiu fica com a origem que o recebeu; um 307/308 que reenvia o body também leva `Content-Type`, `Content-Length`, `Content-Encoding` e `Content-Language`.

```php
public null|bool $enableHTTP2 = null;
```

Modo de negociação HTTP/2. `null` (padrão): oferece `h2,http/1.1` via TLS-ALPN quando `secure` está definido — cleartext permanece HTTP/1.1. `true`: também fala h2c prior knowledge em conexões cleartext. `false`: nunca negocia HTTP/2.

```php
public int|float $idleTimeout = 0;
```

Timeout de silêncio do peer em segundos (`0` = desabilitado; valor negativo, `NAN` ou `INF` lança `InvalidArgumentException` na atribuição). Roda de forma independente de `$timeout`, pausando enquanto callbacks de streaming executam ou enquanto backpressure retém o peer.

```php
public int $maxResponseBytes = 16_777_216;
```

Máximo de bytes da resposta (headers + body não entregue) por requisição — 16 MiB por padrão. `0` = ilimitado (um opt-out explícito). Exceder o limite falha a requisição com code `0` e status `'Response Too Large'`, e ela nunca é retentada. Aplicado de forma consistente em HTTP/1.1 e HTTP/2: em chamadas bufferizadas, um `Content-Length` declarado (ou tamanho de chunk HTTP/1.1) que somado ao head passa do limite falha rápido antes de baixar o body; com `Request\Events::Receive`, chunks entregues liberam sua carga não entregue para que streams possam exceder o limite enquanto buffers não consumidos ficam limitados. O head da resposta tem seu próprio teto fixo de 64 KiB (`'Response Header Fields Too Large'`), seja qual for este limite.

```php
public int $maxWireBytes = 0;
```

Teto cumulativo opcional de bytes no fio (heads + body bruto + trailers, incluindo cabeçalhos de frames HTTP/2, padding e prioridade de `HEADERS`/`DATA`, e framing de chunks HTTP/1.1 com falha rápida imediata em tamanhos de chunk declarados acima do teto) por etapa de requisição, aplicado mesmo ao fazer streaming para `Request\Events::Receive` (`0` = desligado, padrão, permitindo downloads de vários GiB limitados apenas pelos bytes não entregues de `$maxResponseBytes`). Além dele a requisição falha com code `0` e status `'Response Too Large'`.

```php
public int $maxControlBytes = 1_048_576;
```

Máximo de bytes de respostas que um servidor HTTP/2 pode fazer uma conexão lhe dever — confirmações de SETTINGS e PING, reposições de WINDOW_UPDATE — contadas desde que a conexão esvaziou sua saída pela última vez, incluindo as respostas de uma única leitura, para que um servidor que não as lê não consiga fazer o cliente crescer. Uploads, heads e bodies de requisição nunca contam. Além dele a conexão é fechada e toda requisição nela falha com code `0` e status `'Control Flood'`, que nunca é retentada. `0` = ilimitado; orçamentos muito abaixo do padrão podem disparar com um servidor em rajada que lê. O HTTP/1.1 não é afetado: o cliente não deve respostas a um servidor HTTP/1.1.

```php
public const int INTERIM_LIMIT = 64;
```

Máximo de respostas intermediárias (1xx) aceitas antes da final, por perna de resposta HTTP/1.1 ou HTTP/2. Uma a mais falha a requisição com code `0` e status `'Invalid Response'`, que nunca é retentada, e os heads intermediários são cobrados em `maxResponseBytes`. Contado por perna de redirect e por retry.

```php
public const int TARGET_LIMIT = 8192;
```

Maior request-target, em bytes, que um redirect pode produzir. Um maior — um `Location` hostil, ou referências relativas que se acumulam salto após salto — faz a requisição falhar com código `0` e status `'Redirect Refused'`.

```php
public int $maxRetries = 0;
```

Número máximo de retries por requisição (`0` = desabilitado). Orça tanto os retries por falha de rede quanto os retries em nível HTTP (`retryOn`).

```php
public int|float $retryDelay = 1.0;
```

Delay base de backoff em segundos — dobra a cada tentativa de retry.

```php
public int|float $retryMaxDelay = 30.0;
```

Teto do delay de backoff em segundos.

```php
public int|float $retryTimeout = 60.0;
```

Orçamento wall-clock da campanha de retry por requisição, em segundos (`0` = ilimitado). Um retry cuja espera excederia o orçamento é vetado.

```php
public float $retryJitter = 0.25;
```

Fração de jitter proporcional aplicada a cada delay de backoff (`0` = sem jitter).

```php
public array $retryOn = [];
```

Status codes de retry em nível HTTP, opt-in (ex.: `[429, 503]`). Exige `maxRetries > 0`. Honra o header de resposta `Retry-After` e aplica-se a qualquer método.

```php
public const int MAX_RETRY_AFTER = 300;
```

Limite, em segundos, aplicado ao header de resposta `Retry-After` (nas formas delta-seconds e HTTP-date).

```php
public protected(set) Pool $Pool;
```

O pool de conexões por origem (modos sync/batch). Publicamente legível para configuração (`expiration`) e observabilidade.

### `Bootgly\WPI\Interfaces\TCP_Client_CLI\Pool`

```php
public int $min;
```

Piso do pool — conexões pré-discadas de forma lazy na primeira requisição. Padrão `0`.

```php
public int $max;
```

Teto do pool — o número máximo de conexões vivas no pool. Padrão `1`, com teto de `1000` (limite do backend de eventos Select). `min` é limitado por `max`.

```php
public int|float $expiration = 0;
```

Idade de expiração de conexões idle em segundos (`0` = nunca expirar). Conexões idle estacionadas por mais tempo que isso são fechadas na próxima aquisição.

```php
public protected(set) array $idle = [];
```

Conexões estacionadas, indexadas por socket ID.

```php
public protected(set) array $busy = [];
```

Conexões em voo, indexadas por socket ID.

```php
public private(set) int $created = 0;
```

Conexões vivas no pool (anexadas menos descartadas).

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Events`

Enum backed de string que implementa `Bootgly\WPI\Event` para callbacks de streaming por requisição registrados via `on()` e removidos via `forget()`.

| Case | Valor | Assinatura | Descrição |
|---|---|---|---|
| `Receive` | `'receive'` | `Closure(string $chunk, Response $Response): mixed` | Recebe chunks decodificados do body da resposta na pilha/Fiber chamadora; retornar `false` encerra o stream cedo preservando status e headers. |
| `Send` | `'send'` | `Closure(int $budget): null\|string` | Fornece bytes do body de requisição na pilha/Fiber chamadora (`string` envia bytes, `''` aguarda sem encerrar o stream, `null` sinaliza EOF). |

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response`

```php
public null|Reasons $refusal = null;
```

Motivo determinístico de recusa de política (`Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons`) populado junto com `code = 0` quando uma requisição ou redirect é recusado por política (nunca retentado por `$maxRetries`). Sempre `null` em respostas HTTP normais e falhas transitórias de DNS/TCP/TLS. Resetado para `null` em `Response::reset()`.

```php
public string $address = '';
```

Endereço IP remoto realmente conectado (canônico, sem porta nem colchetes, ex.: `'127.0.0.1'` ou `'::1'`), populado assim que uma conexão de transporte é estabelecida para carregar a requisição em HTTP/1.1 ou HTTP/2 tanto em conexões novas quanto em reuso do pool (inclusive se o peer fechar sem enviar resposta), ou `''` quando nunca conectou ou foi recusado antes da conexão. Resetado para `''` em `Response::reset()`.

```php
public private(set) array $trailers = [];
```

Campos de trailer validados recebidos em respostas HTTP/1.1 chunked ou frames `HEADERS` finais de HTTP/2, indexados pelo nome em minúsculas (`string` ou `array<int,string>` para campos repetidos). Nunca misturados em `$Header` ou `$headers`.

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard` :version="v1.6.0";

Value object de política imutável e `Redactable`. A configuração é exposta via propriedades `public private(set)`:

| Propriedade | Tipo | Descrição |
|---|---|---|
| `ports` | `array<int,int>` | Portas de destino permitidas normalizadas (`1..65535`); `[]` permite qualquer porta válida. |
| `scopes` | `array<int,Scopes>` | Lista não vazia deduplicada de cases `Resolver\Scopes` permitidos. |
| `secureOnly` | `bool` | Se HTTPS é obrigatório no salto inicial e em todo salto de redirect. |
| `taint` | `bool` | Se um salto `Scopes::Public` anterior proíbe redirecionar para um IP não público. |
| `mixed` | `bool` | `false` recusa em fail-closed respostas DNS mistas ou com escopo proibido; `true` filtra para endereços permitidos. |
| `Veto` | `null\|Closure(Hop):bool` | Closure opcional de veto por salto (`#[Secret]`, mascarada em dumps de depuração). |

```php
public function __construct (
   null|array $ports = null,
   array $scopes = [Scopes::Public],
   bool $secureOnly = false,
   bool $taint = true,
   bool $mixed = false,
   null|callable $Veto = null
)
```

Cria um guard imutável de SSRF de saída e veto por salto de redirect. Lança `InvalidArgumentException` em portas não inteiras ou fora de `1..65535`, `$scopes` vazio ou entradas fora de `Scopes`. `$ports = null` usa `[443]` quando `$secureOnly === true`, senão `[80, 443]`; passe `[]` para permitir qualquer porta válida `1..65535`. `$Veto` é normalizado via `Closure::fromCallable()` e marcado com `#[Secret]` (`Redactable`).

```php
public function screen (
   string $host,
   int $port,
   bool $secure,
   bool $credentials = false
): null|Reasons
```

Executa a validação pré-DNS do destino (credenciais, esquema, host canônico / IPv4 obscuro / nomes internos, porta). Retorna `null` quando permitido ou o case determinístico de `Reasons` quando recusado.

```php
public function vet (array $addresses, bool $tainted = false): array
```

Valida endereços IP canônicos resolvidos contra `$scopes`, `$mixed` e `$taint`. Retorna `[null, list<string>, bool]` (`[null, $admitted, $allPublic]`) na admissão ou `[Reasons, [], false]` na recusa.

```php
public function approve (Hop $Hop): bool
```

Invoca `$Veto($Hop)` em fail-closed: retorna `true` quando `$Veto === null` ou `$Veto($Hop) === true`; retorna `false` em qualquer outro retorno ou `Throwable` lançado.

```php
public function probe (string $IP): bool
```

Retorna `true` quando `$IP` classifica como `Scopes::Public` (usado para armar o taint de redirect por requisição a partir do IP conectado).

```php
public static function normalize (string $host): string
```

Canonicaliza um host para forma de comparação em minúsculas (IPv6 na forma mais curta sem colchetes, sem ponto final).

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Hop` :version="v1.6.0";

Value object `final readonly` imutável entregue a `Guard::$Veto`:

| Propriedade | Tipo | Descrição |
|---|---|---|
| `host` | `string` | Host alvo canônico em minúsculas (IPv6 sem colchetes, sem ponto final). |
| `port` | `int` | Porta alvo (`1..65535`). |
| `secure` | `bool` | `true` para HTTPS, `false` para HTTP em texto claro. |
| `URI` | `string` | Request-target (caminho e query opcional). |
| `method` | `string` | Método HTTP efetivo deste salto. |
| `code` | `int` | `0` no salto inicial; `301`/`302`/`303`/`307`/`308` em saltos de redirect. |
| `hop` | `int` | `0` no salto inicial; `1..N` em saltos de redirect. |
| `same` | `bool` | `true` no salto inicial e redirects na mesma origem; `false` em redirects cross-origin. |
| `originHost` | `string` | Host canônico em minúsculas da origem inicial da requisição. |
| `originPort` | `int` | Porta da origem inicial da requisição. |
| `originSecure` | `bool` | Se a origem inicial da requisição usava HTTPS. |
| `addresses` | `array<int,string>` | Endereço(s) IP resolvidos aprovados para este salto, ou IP do peer conectado em reuso de pool. |
| `public` | `bool` | `true` quando todo endereço em `$addresses` classifica como `Scopes::Public`. |

### `Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons` :version="v1.6.0";

Enum backed de string com recusas determinísticas de política populadas em `Response::$refusal`:

| Case | Valor | Significado |
|---|---|---|
| `Address` | `'address'` | Escopo do IP resolvido não é permitido por `Guard::$scopes`. |
| `Credentials` | `'credentials'` | URL ou `Location` contém userinfo na autoridade (`user:pass@`). |
| `Downgrade` | `'downgrade'` | Rebaixamento de redirect HTTPS → HTTP recusado. |
| `Hops` | `'hops'` | Quantidade de redirects excedeu `HTTP_Client_CLI::$maxRedirects`. |
| `Host` | `'host'` | Host vazio/inválido, IPv4 obscuro/não canônico ou hostname interno proibido. |
| `Mixed` | `'mixed'` | Resposta DNS misturou endereços públicos e não públicos (ou escopos proibidos sob `mixed: false`). |
| `Port` | `'port'` | Porta de destino fora de `Guard::$ports`. |
| `Redirect` | `'redirect'` | Recusado por `Guard::$Veto` / `$Redirection`, `Location` inválido, esquema não-http(s) ou alvo acima de `TARGET_LIMIT`. |
| `Scheme` | `'scheme'` | Esquema não-HTTPS recusado sob `Guard::$secureOnly`. |
| `Taint` | `'taint'` | Origem/salto público redirecionou para endereço não público sob `Guard::$taint`. |

```php
public function describe (bool $redirect = false): string
```

Mapeia este motivo de recusa para o texto legível de `Response::$status` (`'Address Refused'`, `'Credentials Refused'` ou `'Redirect Refused'` quando `$redirect === true`, `'Insecure Redirect'`, `'Too Many Redirects'`, `'Host Refused'`, `'Mixed Address Refused'`, `'Port Refused'`, `'Redirect Refused'`, `'Scheme Refused'`, `'Taint Refused'`).

### `Bootgly\WPI\Modules\HTTP\Client\RetryAfter`

```php
public static function parse (null|string $value, null|int $now = null): null|int
```

Analisa um valor do header `Retry-After` conforme RFC 9110 §10.2.3 — delay-seconds ASCII não negativo ou HTTP-date (IMF-fixdate, RFC 850 com janela de ano de dois dígitos da RFC 9110 §5.6.7, ou `asctime()` do C ANSI) — em segundos não negativos brutos sem teto. Datas HTTP no passado retornam `0`; valores `null`, vazios ou malformados retornam `null`. O parâmetro opcional `$now` sobrescreve o timestamp Unix atual para testes determinísticos.

### `Bootgly\WPI\Modules\HTTP\Client\SSE`

```php
public const string TYPE = 'text/event-stream';
```

Tipo MIME canônico WHATWG de Server-Sent Events (para headers `Accept` ou checagens de content-type).

```php
public int $maxEventBytes;
```

Máximo de bytes bufferizados para uma única linha incompleta ou evento não despachado (`0` = ilimitado; padrão `1_048_576`). Linhas de comentário keep-alive não contam nesse teto.

```php
public private(set) string $lastEventId = '';
```

O último ID de evento confirmado ao longo do stream (para retomada via `Last-Event-ID`).

```php
public private(set) null|int $retry = null;
```

O último atraso válido de reconexão `retry:` em milissegundos (`null` até ser recebido).

```php
public function __construct (int $maxEventBytes = 1_048_576)
```

Cria um decodificador incremental WHATWG `text/event-stream`. `$maxEventBytes` limita a memória de uma única linha incompleta ou evento não despachado (`0` = ilimitado); lança `InvalidArgumentException` se negativo.

```php
public function feed (string $chunk): array
```

Alimenta a próxima fatia de bytes decodificados e retorna um array de instâncias `Bootgly\WPI\Modules\HTTP\Client\SSE\Event` despachadas na ordem do fio. Lança `OverflowException` se uma linha ou evento exceder `$maxEventBytes` (limpando buffers em progresso enquanto preserva o `$lastEventId` já confirmado).

```php
public function finish (): array
```

Sinaliza EOF, descartando qualquer evento final sem linha em branco conforme a spec WHATWG e retornando `[]`.

```php
public function reconnect (): void
```

Prepara o decodificador para uma etapa reconectada de stream SSE conforme WHATWG §9.2.6: reinicia a sonda de BOM UTF-8, buffers de linha/evento e carry-over de `CR`, preservando o `$lastEventId` e o `$retry` já confirmados.

```php
public function reset (): void
```

Zera todo o estado do decodificador (`$lastEventId`, `$retry`, sonda de BOM e buffers em progresso) para um novo stream.

### `Bootgly\WPI\Modules\HTTP\Client\SSE\Event`

```php
public private(set) string $data;
```

Payload `data:` unido por LF para este evento.

```php
public private(set) string $event;
```

Tipo do evento vindo de `event:` (padrão `'message'`).

```php
public private(set) null|string $id;
```

Último ID de evento ativo no despacho (`null` quando vazio).

```php
public private(set) null|int $retry;
```

Atraso `retry:` deste evento em milissegundos (`null` quando ausente nele).
