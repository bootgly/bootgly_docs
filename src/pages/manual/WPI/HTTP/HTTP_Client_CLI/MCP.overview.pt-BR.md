# Cliente MCP via HTTP

`Bootgly\WPI\Nodes\MCP_Client_CLI` é o transporte **Streamable HTTP** do
**[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**: ele leva as mensagens do cliente até um
servidor MCP atrás de uma URL. Cada mensagem é um `POST` para o endpoint e cada resposta é lida
inteira — `application/json`, ou um `text/event-stream` bufferizado e varrido atrás da resposta à
requisição.

O transporte monta e é dono do seu **[cliente HTTP](/manual/WPI/HTTP/HTTP_Client_CLI/overview/)**:
HTTP/1.1, **nenhum redirect seguido, nenhuma requisição repetida**. Da sua aplicação ele recebe só
o endpoint, um hook de token, os timeouts, o limite de resposta, opções TLS, um ponto de discagem
e — dentro de um handler de requisição — o `Response` da deferral.

## Chamar uma tool a partir de um comando

A partir de um comando ou de um job, monte o transporte com a URL do servidor, o cliente com o
nome e a versão da sua aplicação, e chame:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

$Client = new MCP_Client(
   new MCP_Client_CLI('https://engine.example.com/mcp'),
   name: 'App',
   version: '1.0.0'
);

$tools = $Client->walk();                       // todas as tools, página após página
$result = $Client->call('render', ['scene' => 42]);

$Client->close();
```

Aqui o transporte roda num event loop próprio e **bloqueia quem chama** enquanto o servidor
responde, pelo tempo que você o mantiver. `close()` encerra uma sessão legada com o `DELETE` dela
(por melhor esforço: um `405` ou uma falha é ignorado) e fecha as conexões. O que `call()` devolve,
e como o cliente acerta uma era do protocolo, é igual em todo transporte: veja o
**[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**.

## Chamar uma tool a partir de um handler de requisição

Um comando pode bloquear enquanto o servidor responde; um handler de requisição não — o worker
atende outras conexões. Dentro de um handler, chame a partir de
**[`defer()`](/manual/WPI/HTTP/HTTP_Server_CLI/Response/overview/)** e passe o `Response` da
deferral para o transporte: a chamada estaciona a Fiber da deferral no reactor do worker e a
retoma quando a resposta chega.

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\API\RPC\MCP_Client\Rejection;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

yield $Router->route('/preview', function (Request $Request, Response $Response) {
   return $Response->defer(function (Response $Response) {
      $Client = new MCP_Client(
         new MCP_Client_CLI('https://engine.example.com/mcp', timeout: 10, Response: $Response),
         name: 'App',
         version: '1.0.0'
      );

      try {
         $result = $Client->call('render', ['scene' => 42]);
         $Response->JSON->send($result['structuredContent'] ?? []);
      }
      catch (Rejection | Failure) {
         $Response(code: 502)->JSON->send(['error' => 'The engine is unavailable.']);
      }
   });
});
```

Com `Response`, o transporte monta um resource de resposta HTTP próprio no `Response` da deferral
— o **[modo embedded](/manual/WPI/HTTP/HTTP_Client_CLI/overview/#modo-embedded)** do cliente HTTP, com redirects
e repetições desligados.

Monte **um cliente por deferral**. Um cliente pertence à deferral que o usou primeiro: uma
chamada de outro contexto deferido enquanto ele está em uso lança `LogicException`, e um
transporte montado dentro de uma deferral sem o `Response` dela também lança `LogicException` — o
event loop próprio dele bloquearia o worker.

Cada era custa idas e voltas num cliente novo: um servidor stateless leva a sondagem e a chamada
(duas requisições); um servidor com sessão leva a sondagem, `initialize`,
`notifications/initialized` e a chamada (quatro), mais o `DELETE` no `close()`. A era fica
guardada por worker pela URL do servidor (esquema, host, porta, caminho e query), então o próximo
cliente pula a sondagem.

## O hook de token

Um servidor atrás de OAuth quer `Authorization: Bearer <token>` em toda requisição. Dê ao
transporte uma closure `Token`; ela é consultada **uma vez por requisição HTTP** — a sondagem,
`initialize`, cada notificação e chamada, o `DELETE` — e a resposta dela nunca é guardada em cache,
nunca vai numa URL, nunca é enviada depois de um redirect (nenhum é seguido). Devolva `null` para
não enviar nenhum.

```php
$Transport = new MCP_Client_CLI(
   'https://engine.example.com/mcp',
   Token: static fn (): null|string => $Tokens->fetch('engine')
);
```

O Bootgly 1.4 não traz fluxo OAuth: a closure é onde o OAuth da sua aplicação se encaixa (o
armazenamento de tokens, o refresh). Quando o servidor recusa o token (`401` ou `403`), a chamada
lança uma `Failure` do tipo `Authentication` com o challenge `WWW-Authenticate` — renove e chame de
novo:

```php
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\API\RPC\MCP_Client\Failure\Kinds;

try {
   $result = $Client->call('render', ['scene' => 42]);
}
catch (Failure $Failure) {
   if ($Failure->kind !== Kinds::Authentication) {
      throw $Failure;
   }
   $Tokens->refresh('engine', challenge: $Failure->challenge);
   $result = $Client->call('render', ['scene' => 42]);
}
```

Se o seu provedor de tokens descobre o servidor de autorização pelo RFC 9728 (o
`resource_metadata` do challenge, depois `/.well-known/oauth-protected-resource` mais o caminho da
URL do MCP, depois o documento raiz), ele **deve** conferir o `resource` do documento que
responde: igual à URL do MCP — para o documento raiz, a origem (`https://host[:porta]`) também é
aceita —, comparado exatamente a não ser por uma barra final (sem ignorar maiúsculas, sem
normalizar a porta padrão), e recusar o documento caso contrário. Um documento que responde e é
recusado **faz a descoberta falhar**: o provedor não passa para a próxima URL, porque um documento
que nomeia outro recurso não pode ser usado (RFC 9728 §3.3). Só uma URL que não rende um objeto
JSON — uma busca que falhou, um status diferente de `200`, um corpo que não é um objeto — passa
para a próxima. Este cliente não traz fluxo OAuth, então a conferência é do seu provedor.

O token e o userinfo da URL nunca chegam a um dump: `var_dump()`, `print_r()` e o `Dumper` do
Bootgly mostram o `Token` do transporte redigido (e um `passphrase` em `secure`), `$Transport->URL`
descarta o userinfo — que também nunca é enviado — e uma `Failure` não carrega bytes da requisição.

## TLS e o destino

Uma URL `https` é discada com TLS e os padrões seguros: o certificado é verificado contra o host da
URL. Passe `secure` para acrescentar opções de contexto de stream — uma CA privada, um certificado
de cliente:

```php
$Transport = new MCP_Client_CLI(
   'https://engine.internal.example.com/mcp',
   secure: ['cafile' => '/etc/ssl/certs/internal-ca.pem']
);
```

As opções são as do **[SSL/TLS](/manual/WPI/TCP/TCP_Client_CLI/overview/#ssltls)** do cliente
HTTP.

O transporte **não verifica o destino**: ele disca o que a URL dele nomear. Quando a URL vem de
usuários, confira os endereços numa closure `Resolution` — o ponto de discagem do cliente HTTP,
com a assinatura descrita em
**[Discando um nome](/manual/WPI/TCP/TCP_Client_CLI/overview/#discando-um-nome)** — e recuse os
privados, de loopback e link-local:

```php
use Closure;

use Bootgly\WPI\Nodes\DNS_Client_CLI;
use Bootgly\WPI\Nodes\MCP_Client_CLI;

$DNS = new DNS_Client_CLI();

$Transport = new MCP_Client_CLI(
   $URL,
   Resolution: static fn (string $host, null|Closure $Wait, null|int $deadline, object $Reactor): array
      => array_values(array_filter(
         $DNS->resolve($host, $Wait, $deadline, $Reactor),
         static fn (string $address): bool => filter_var(
            $address,
            FILTER_VALIDATE_IP,
            FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE
         ) !== false
      ))
);
```

Sem `Resolution`, o resolvedor do próprio cliente HTTP disca cada endereço que o nome responder.
Uma URL cujo host é um IP literal nunca chega à closure: confira esse host você mesmo antes de
montar o transporte.

## Timeouts e o limite de resposta

- **`connectTimeout`** (30 segundos) limita a resolução do nome, a conexão e o handshake TLS.
- **`timeout`** (30 segundos) limita a resposta depois de conectado. Uma chamada além dele falha
  com `Timeout` — a tool **pode ter rodado**. Na era com sessão o cliente avisa o servidor em
  seguida, por melhor esforço e dentro de `MCP_Client::CANCEL` segundos, com
  `notifications/cancelled` (esse prazo é dividido ao meio entre a discagem e a resposta); na era
  stateless a resposta fechada já é o cancelamento.
- **`bytes`** (4 MiB) é a maior resposta, cabeçalho incluído: além dela a chamada falha
  (`Transport`). Uma resposta é bufferizada e decodificada inteira, então isso limita a memória que
  um servidor pode fazer você gastar — o **[cliente MCP](/manual/API/RPC/MCP_Client/overview/#limites)**
  traz a conta.

## O que o transporte recusa

As regras abaixo são o lado HTTP do protocolo: valem qualquer que seja a era.

- **Nenhum redirect, nenhuma repetição.** Um `3xx` falha a chamada (`Protocol`). Um `5xx`, um
  `408` ou um `429` também (`Transport`, diga o corpo o que disser; um erro JSON-RPC nesse corpo
  fica como a exceção anterior da falha, uma `Rejection`): tentar de novo pode ajudar, depois de
  uma pausa sua num `429` (o `Retry-After` dele não é exposto). Um `401`/`403` falha com
  `Authentication`.
- **Só a resposta MCP.** Um `200` cujo media type não é nem `application/json` nem
  `text/event-stream`, ou um event stream sem a resposta à requisição, falha a chamada
  (`Protocol`).
- **Enviada de novo só quando o servidor não a rodou.** Uma sessão legada perdida (`404`, depois de
  um novo `initialize`), um header divergente (`-32020`, depois de listar as tools de novo) e uma
  revisão stateless que o servidor não fala mais (`-32022`, ou um `400` sem um erro moderno,
  depois de uma nova sondagem) — cada uma uma vez. Um servidor que responde `400` a uma chamada
  que ele rodou a veria duas vezes: esse servidor quebra o protocolo.
- **A resposta da sondagem.** `server/discover` assenta a era stateless quando é respondido `200`
  com uma descoberta, ou `400` com uma recusa moderna (`-32020`, `-32021`, ou `-32022` com as
  revisões que o servidor fala). Um redirect, um `5xx`, um `408` ou `429`, um `406`, `413` ou `415`,
  um `401`/`403` ou nenhuma resposta (uma conexão que falhou, um timeout) falha a chamada e não
  guarda nada — o próximo cliente pergunta de novo. Qualquer outra resposta significa a era legada.

## Limites

- **As respostas são bufferizadas.** Uma resposta em event stream é lida inteira e varrida atrás
  da resposta; notificações de progresso e requisições do servidor nela são puladas, e um stream
  que o servidor mantém aberto depois da resposta falha no timeout.
- **Sem escuta.** Sem o stream de escuta via `GET`: notificações fora de uma resposta nunca são
  recebidas.
- **Sem requisições do servidor.** Requisições de sampling, elicitation ou roots num stream são
  puladas.

## Referência

```php
public function __construct (
   string $URL,
   null|Closure $Token = null,
   int|float $timeout = 30,
   int|float $connectTimeout = 30,
   int $bytes = 4_194_304,
   null|array $secure = null,
   null|Closure $Resolution = null,
   null|Response $Response = null
)
```

Cria o transporte para um endpoint. `$URL` precisa ser uma URL `http(s)` absoluta; `$Token`
(`fn (): null|string`) é consultada uma vez por requisição; `$timeout` são os segundos que a
resposta pode levar depois de conectado e `$connectTimeout` a resolução, a conexão e o handshake
TLS; `$bytes` a maior resposta, cabeçalho incluído — além dela a chamada falha (`Transport`);
`$secure` as opções de contexto de stream TLS (null: os padrões seguros em `https`); `$Resolution`
a resolução de nomes da discagem, com a assinatura de `HTTP_Client_CLI->Resolution`; `$Response` o
`Response` da deferral, dentro de `defer()`. Lança `InvalidArgumentException` para uma URL que não
é `http(s)` absoluta, um timeout não positivo ou um `$bytes` não positivo, e `LogicException`
quando montado dentro de uma deferral sem o `Response` dela.

```php
public function send (Exchange $Exchange): Reply
```

Faz o `POST` de uma mensagem e lê a resposta inteira — chamado pelo cliente, não pelo seu código.
Lança `Failure` do tipo `Transport` (nenhuma resposta), `Timeout` (além do prazo) ou `Protocol` (um
`200` sem a resposta, um media type inesperado), e `LogicException` a partir de outro contexto
deferido que não o dono.

```php
public function end (string $session, string $revision): void
```

Envia o `DELETE` de uma sessão legada que o cliente recusou antes de usar, nomeando `$revision`
(vazio: nenhuma) — por melhor esforço: um `405` ou uma falha é ignorado.

```php
public function close (): void
```

Encerra a sessão legada com o `DELETE` dela (por melhor esforço) e fecha as conexões.

```php
public private(set) string $URL;
```

O endpoint sem o userinfo (que nunca é enviado).

```php
public private(set) int|float $timeout;
```

Os segundos que a resposta pode levar depois de conectado.

```php
public private(set) int|float $connectTimeout;
```

Os segundos que a resolução, a conexão e o handshake TLS podem levar.

```php
public private(set) int $bytes;
```

A maior resposta, em bytes, cabeçalho incluído.
