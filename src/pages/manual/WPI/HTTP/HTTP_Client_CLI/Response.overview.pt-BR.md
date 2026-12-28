# HTTP Client CLI — Response

O objeto `Response` contém os dados recebidos de um servidor HTTP após a conclusão de uma requisição. Cada `Request` possui uma `Response` pareada que é automaticamente populada durante a decodificação da resposta.

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Request\Response;
```

## HTTP

`protocol`: A versão do protocolo HTTP da resposta.

```php
$Response->protocol; // 'HTTP/1.1'
```

`code`: O código de status HTTP.

```php
$Response->code; // 200
```

`status`: A frase de razão do status HTTP.

```php
$Response->status; // 'OK'
```

`refusal` :version="v1.6.0";: Motivo determinístico de recusa de política (`null|Bootgly\WPI\Nodes\HTTP_Client_CLI\Guard\Reasons`). Populado junto com `code === 0` apenas quando uma requisição ou redirect foi recusado por política (nunca retentado por `maxRetries`); permanece `null` em respostas normais e falhas transitórias de DNS/TCP/TLS.

```php
$Response->refusal; // null, ou Reasons::Address / Reasons::Taint / Reasons::Hops / ...
```

`address` :version="v1.6.0";: Endereço IP remoto realmente conectado (canônico, sem porta nem colchetes), populado assim que uma conexão de transporte é estabelecida para carregar a requisição em HTTP/1.1 ou HTTP/2 tanto em conexões novas quanto em reuso do pool — inclusive se o peer fechar sem enviar resposta (`''` quando nunca conectou ou foi recusado antes da conexão).

```php
$Response->address; // '93.184.216.34' ou '::1'
```

### Valores de status especiais

`code === 0` significa que nenhuma resposta HTTP foi produzida; `status` diz o motivo:

| `code` | `status` | Significado |
|---|---|---|
| `0` | `'Timeout'` | A requisição expirou antes de receber uma resposta. |
| `0` | `'Connection Failed'` / `'Connection Lost'` / `'Connection Closed'` | A conexão falhou, se perdeu ou foi fechada antes de chegar o head da resposta. |
| `0` | `'Truncated Response'` | A conexão fechou antes do fim do body declarado. |
| `0` | `'Response Too Large'` | A resposta passou de `maxResponseBytes` (16 MiB por padrão). |
| `0` | `'Response Header Fields Too Large'` | O head da resposta passou do teto de 64 KiB. |
| `0` | `'Invalid Response'` | A status line, um campo de header, o `Content-Length` ou o `Transfer-Encoding` não são framing HTTP/1.x válido, ou mais de 64 respostas intermediárias (1xx) vieram antes da final (HTTP/1.1). |
| `0` | `'Invalid Chunked Encoding'` | O framing chunked não é válido. |
| `0` | `'Address Refused'` / `'Host Refused'` / `'Port Refused'` / `'Scheme Refused'` / `'Credentials Refused'` / `'Mixed Address Refused'` / `'Taint Refused'` / `'Redirect Refused'` / `'Insecure Redirect'` / `'Too Many Redirects'` | Recusa determinística de política (`$Response->refusal` guarda o case exato de `Guard\Reasons`; nunca retentada). |

Uma status line sem reason phrase (`HTTP/1.1 200`) é válida: `code` é `200` e `status` é `''`. Um código de 600 a 999 é tratado como erro do servidor: a resposta é enquadrada normalmente e `code` mantém o valor que o upstream enviou.

## Headers

Acesse os headers da resposta através do sub-objeto `Header` ou via property hook `headers`:

```php
// @ Obter todos os headers como array (chaves em lowercase)
$Response->headers;
// ['content-type' => 'application/json', 'x-request-id' => 'abc123', ...]

// @ Obter o valor de um header
$Response->Header->get('Content-Type'); // 'application/json'

// @ Obter um header (case-insensitive)
$Response->Header->get('content-type'); // 'application/json'

// @ Obter todos os valores de um header multi-valor (ex: Set-Cookie)
$Response->Header->collect('Set-Cookie');
// ['session=abc; Path=/', 'theme=dark; Path=/']
```

### API do Header

| Método | Assinatura | Descrição |
|---|---|---|
| `get` | `get (string $name): null\|string` | Obtém o valor de um header. Retorna string concatenada por vírgula para headers multi-valor. Case-insensitive. |
| `collect` | `collect (string $name): array` | Obtém todos os valores de um header como array. Use para headers como `Set-Cookie` que não devem ser combinados. |

### Headers multi-valor

Headers que aparecem múltiplas vezes na resposta (ex: `Set-Cookie`) são armazenados como arrays:

```php
// @ Se a resposta contém:
// Set-Cookie: session=abc; Path=/
// Set-Cookie: theme=dark; Path=/

$Response->Header->get('Set-Cookie');
// 'session=abc; Path=/, theme=dark; Path=/'

$Response->Header->collect('Set-Cookie');
// ['session=abc; Path=/', 'theme=dark; Path=/']
```

### Trimming de OWS

Valores de headers da resposta são limpos de espaço em branco opcional (SP/HTAB) conforme RFC 9110:

```php
// @ Header raw: "Content-Type:   application/json  "
$Response->Header->get('Content-Type'); // 'application/json'
```

## Body

Acesse o body da resposta através do sub-objeto `Body` ou via property hook `body`:

```php
// @ Obter body como string raw
$Response->body; // '{"id":1,"name":"Bootgly"}'

// @ Metadados do body
$Response->Body->length;      // 25 (tamanho do conteúdo em bytes)
$Response->Body->downloaded;  // 25 (bytes baixados até o momento)
$Response->Body->waiting;     // false (true enquanto o body está incompleto)
```

### Decodificação

Decodifique o body da resposta em dados estruturados:

```php
// @ Decodificar body JSON
$data = $Response->Body->decode('json');
// ['id' => 1, 'name' => 'Bootgly']

// @ Decodificar JSON como objeto
$data = $Response->Body->decode('json', associative: false);
// stdClass { id: 1, name: 'Bootgly' }

// @ Padrão (retorna string raw)
$raw = $Response->Body->decode('raw');
// '{"id":1,"name":"Bootgly"}'
```

| Tipo | Retorno | Descrição |
|---|---|---|
| `'json'` | `mixed` | Valor decodificado de JSON. Retorna `null` se o body estiver vazio ou JSON inválido. |
| `default` | `string` | String raw do body. |

## Estado da Conexão

`closeConnection`: Se o servidor indicou que a conexão deve ser fechada.

```php
$Response->closeConnection; // false (keep-alive) ou true (Connection: close)
```

## Transfer Encoding

O cliente trata automaticamente diferentes codificações de transferência:

| Codificação | Detecção | Comportamento |
|---|---|---|
| **Chunked** | `Transfer-Encoding: chunked` | Decodifica chunks, monta body final, trata trailers. |
| **Content-Length** | `Content-Length: N` | Lê exatamente N bytes para o body. |
| **Close-delimited** | Sem Content-Length, sem chunked | Lê até a conexão fechar. |

O framing é estrito: o `Content-Length` precisa ser um único número exato (repetições idênticas
são aceitas; sinal, sufixo, overflow ou repetições que discordam falham com `'Invalid Response'`),
e uma resposta com `Transfer-Encoding` e `Content-Length` ao mesmo tempo é lida pelo
`Transfer-Encoding` e tem a conexão fechada depois (`closeConnection` é `true`).

Toda decodificação é transparente — `$Response->body` sempre contém o body final e decodificado, independente da codificação de transferência.

Todo body é coletado leitura a leitura e seu head é lido uma única vez, então um body grande com `Content-Length` ou close-delimited custa mais ou menos o mesmo que um chunked. Um body com `Content-Length` ou close-delimited que nunca se completa — truncado, com timeout — ainda informa os bytes que chegaram em `Body->raw` e `Body->downloaded`, com `Body->waiting` mantido `true`.

Em **HTTPS sobre HTTP/1.1**, uma resposta close-delimited (sem `Content-Length` e sem `Transfer-Encoding: chunked`) só é considerada completa quando o servidor encerra o TLS de forma limpa com um alerta `close_notify` (RFC 9112 §9.8). Se o servidor envia o corpo e fecha apenas a conexão TCP sem `close_notify`, a requisição falha com `code === 0` e `status === 'Connection Lost'` (os bytes já recebidos permanecem acessíveis em `$Response->Body->raw`).

Tanto em **HTTP/1.1 quanto em HTTP/2**, receber mais de `HTTP_Client_CLI::INTERIM_LIMIT` (`64`) respostas intermediárias `1xx` antes da resposta final falha a perna com `code === 0` e `status === 'Invalid Response'`.

## Reset

Reseta a resposta para seu estado padrão para reutilização:

```php
$Response->reset();
// protocol = 'HTTP/1.1'
// code = 0
// status = ''
// refusal = null
// address = ''
// closeConnection = false
// Headers e Body também são resetados.
```

## Exemplo Completo

```php
use Bootgly\WPI\Nodes\HTTP_Client_CLI;
use Bootgly\WPI\Nodes\HTTP_Client_CLI\Configs;


$Client = new HTTP_Client_CLI;
$Client->configure(
   new Configs(host: 'api.example.com', port: 443, secure: [])
);

$Response = $Client->request(
   method: 'GET',
   URI: '/users/1',
   headers: ['Accept' => 'application/json']
);

// ? Verificar status
if ($Response->code === 200) {
   // ? Ler headers
   $contentType = $Response->Header->get('Content-Type');
   $requestId = $Response->Header->get('X-Request-Id');

   // ? Decodificar body
   $user = $Response->Body->decode('json');
   echo $user['name']; // 'Bootgly'
}
else if ($Response->code === 0) {
   echo "Requisição falhou: {$Response->status}"; // 'Timeout' ou ''
}
else {
   echo "Erro: {$Response->code} {$Response->status}";
}
```
