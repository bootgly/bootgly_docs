# Cliente MCP

`Bootgly\API\RPC\MCP_Client` lista e chama as tools de **outro** servidor MCP — um motor de
renderização, um serviço de busca, uma ferramenta local que um fornecedor de IA distribui como
comando. Ele fala as duas eras do protocolo sozinho: a revisão stateless `2026-07-28` quando o
servidor a oferece, e as revisões com sessão (`initialize` primeiro) caso contrário. O fio é um
transporte que você entrega a ele:

- **Streamable HTTP** — `Bootgly\WPI\Nodes\MCP_Client_CLI`, para um servidor atrás de uma URL;
- **stdio** — `Bootgly\CLI\MCP\Client`, para um servidor que você inicia como processo filho.

O cliente é mínimo de propósito: só tools (listar e chamar), respostas lidas inteiras, um hook de
token em vez de um fluxo OAuth. **[O que ele deixa de fora](#limites)** está listado no fim.

## Chamar uma tool via HTTP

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

`call()` devolve o resultado da tool decodificado: `content`, `structuredContent`, `isError`… —
**[ler resultados](#ler-resultados)** mostra o que tirar dele. `walk()` devolve todas as tools que
o servidor lista (cada uma um array com `name`, `inputSchema`, …); `list()` devolve uma página,
para quando você quer paginar por conta própria.

A primeira requisição decide a era. O cliente envia `server/discover`: um servidor que a responde
é chamado sem sessão, cada requisição levando a sua revisão, capacidades e informações do cliente
no `_meta`; qualquer outra resposta cai para `initialize` e uma sessão (o header
`Mcp-Session-Id`), que `close()` encerra com um `DELETE` — assim como uma resposta de `initialize`
que o cliente recusa (uma revisão que ele não fala, nenhuma tool), para a sessão que essa resposta
abriu. Nos dois casos o código acima não muda —
`$Client->revision` e `$Client->stateless` dizem qual foi acordada.

O veredito fica guardado por worker pela URL do servidor, então um cliente montado a cada job não
sonda toda vez. Uma sondagem que falha (um `5xx`, um timeout) não guarda nada: o próximo cliente
pergunta de novo. Um servidor guardado como legado que agora recusa o `initialize` (ele passou para
a era stateless) é sondado de novo, uma vez.

Via HTTP o transporte é dono do seu cliente HTTP: HTTP/1.1, **nenhum redirect seguido, nenhuma
requisição repetida**. Um `3xx` falha a chamada (`Protocol`), um `5xx` também (`Transport`, diga o
corpo o que disser). Uma chamada só é enviada de novo nas respostas que dizem que o servidor não a
rodou: uma sessão legada perdida (`404`, depois de um novo `initialize`), um header divergente
(`-32020`, depois de listar as tools de novo) e uma revisão stateless que o servidor não fala mais
(`-32022`, ou um `400` sem um erro moderno, depois de uma nova sondagem) — cada uma uma vez. Um
servidor que responde `400` a uma chamada que ele rodou a veria duas vezes: esse servidor quebra o
protocolo.

Um cliente por transporte: um segundo `MCP_Client` num transporte já em uso lança
`LogicException` — mantenha o cliente (e o transporte dele) enquanto precisar do servidor.
Nenhum dos dois é copiado: `clone` de um cliente ou de um transporte também lança `LogicException`.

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

Monte **um cliente por deferral**. Um cliente pertence à deferral que o usou primeiro: uma
chamada de outro contexto deferido enquanto ele está em uso lança `LogicException`, e um
transporte montado dentro de uma deferral sem o `Response` dela também lança `LogicException` — o
event loop próprio dele bloquearia o worker.

Cada era custa idas e voltas num cliente novo: um servidor stateless leva a sondagem e a chamada
(duas requisições); um servidor com sessão leva a sondagem, `initialize`,
`notifications/initialized` e a chamada (quatro), mais o `DELETE` no `close()`. Com a era
guardada por worker, o próximo cliente pula a sondagem.

## Chamar uma tool via stdio

Muitos servidores MCP são distribuídos como comando. `CLI\MCP\Client` o inicia na primeira
mensagem e fala uma mensagem JSON-RPC por linha no stdin e no stdout dele:

```php
use Bootgly\API\RPC\MCP_Client;
use Bootgly\CLI\MCP\Client;

$Client = new MCP_Client(
   new Client(
      ['npx', '-y', 'some-mcp-server'],
      environment: ['ENGINE_API_KEY' => $key]
   ),
   name: 'App',
   version: '1.0.0'
);

$result = $Client->call('search', ['query' => 'bootgly']);
$Client->close();
```

- **O comando** é uma lista argv, executada sem shell, em `directory` (o do pai quando null).
- **O ambiente** é uma allowlist do ambiente do pai (`Client::ENVIRONMENT`: `PATH`, `HOME`,
  `USER`, `LOGNAME`, `SHELL`, `TERM`, `LANG`, `TMPDIR`) mais o `environment` que você passar — as
  credenciais vão aí. `inherit: true` passa o ambiente inteiro do pai.
- **O stderr** vai para a closure `Sink` (`fn (string $chunk): void`) ou é lido e descartado, então
  um servidor falante nunca enche o pipe e trava.
- **A espera** nos pipes é `stream_select`, então eles precisam ter número abaixo de `FD_SETSIZE`
  (1024 por padrão): um processo que já tem tantos descritores recebe na hora uma falha
  `Transport` que o nomeia. Um sinal que interrompe a espera não a encerra: o cliente espera de novo.
- **Uma saída do processo** falha a mensagem em andamento; a próxima mensagem inicia um processo
  novo. Um servidor que saiu ocioso é iniciado de novo para a próxima mensagem (na era legada,
  depois de um novo `initialize`).
- **Os descritores** que o pai mantém (os sockets, os arquivos dele) nunca chegam ao filho: cada
  um que ele herdaria vira `/dev/null` lá. Eles são lidos de `/proc/self/fd` no Linux e de
  `/dev/fd` nos outros sistemas; onde nenhum dos dois os lista, o filho os herda. Iniciar o filho
  toma um descritor a mais para cada um mapeado, então o limite soft de arquivos abertos sobe
  exatamente isso nesse momento (dentro do limite hard) e volta logo depois (o filho fica com o
  limite elevado). Quando mesmo assim o pai não tem espaço para o mapeamento mais os três pipes (o
  soft já é igual ao hard, falta a ext-posix, ou há poucos descritores livres para os pipes), o
  início falha (`Transport`, nomeando o limite a elevar).
- **`close()`** (e a destruição) fecha o stdin, espera `Client::GRACE` segundos, depois envia
  `SIGTERM`, depois `SIGKILL`.

Ele bloqueia quem chama: use em comandos e jobs, nunca num handler de requisição.

## O hook de token

Um servidor atrás de OAuth quer `Authorization: Bearer <token>` em toda requisição. Dê ao
transporte HTTP uma closure `Token`; ela é consultada **uma vez por requisição HTTP** — a
sondagem, `initialize`, cada notificação e chamada, o `DELETE` — e a resposta dela nunca é
guardada em cache, nunca vai numa URL, nunca é enviada depois de um redirect (nenhum é seguido).
Devolva `null` para não enviar nenhum.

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
Bootgly mostram o `Token` do transporte redigido, `$Transport->URL` descarta o userinfo, e uma
`Failure` não carrega bytes da requisição.

## Ler resultados

O resultado de uma tool chega como o servidor enviou, decodificado em arrays:

```php
$result = $Client->call('render', ['scene' => 42]);

if (($result['isError'] ?? false) === true) {
   // a tool rodou e falhou: o content explica por quê
}

$data = $result['structuredContent'] ?? null;     // a saída tipada da tool, quando ela tem uma
foreach ($result['content'] ?? [] as $block) {
   match ($block['type']) {
      'text' => print($block['text']),
      'resource_link' => print($block['uri']),
      default => null
   };
}
```

- **`isError: true`** é uma falha da tool, informada como resultado — nunca uma exceção.
- **`structuredContent`** volta como decodificado, sem validação contra o `outputSchema` da tool:
  confira o que você usa.
- **`{}` e `[]`** decodificam igual (um array vazio). Na ida o cliente mantém os objetos:
  `arguments`, capacidades e `_meta` vazios vão como `{}`; para um objeto vazio aninhado passe
  `new stdClass`.

Quando um servidor stateless responde `input_required`, o cliente reenvia a chamada com o
`requestState` do servidor, inalterado, até `MCP_Client::RESENDS` vezes; os `inputRequests` do
servidor não são atendidos.

## Erros

Duas exceções, uma regra: **um erro JSON-RPC do servidor é uma `Rejection`, qualquer outra coisa
é uma `Failure`.**

- **`MCP_Client\Rejection`** — o servidor respondeu um erro: `getCode()`, `getMessage()` e
  `$data`.
- **`MCP_Client\Failure`** — nenhuma resposta MCP: decida pelo `$kind`
  (`MCP_Client\Failure\Kinds`):
  - `Transport` — nenhuma resposta: a conexão falhou ou caiu, um `5xx`, o servidor stdio saiu.
    Tentar de novo pode ajudar.
  - `Timeout` — o prazo passou. A tool **pode ter rodado**: repetir às cegas pode rodá-la duas
    vezes.
  - `Protocol` — uma resposta que não é a resposta MCP: um redirect, um status ou media type
    inesperado, uma mensagem malformada, rodadas demais de `input_required`, um walk além dos
    limites.
  - `Authentication` — `401`/`403`: `$status` e `$challenge` vêm preenchidos.
  - `Version` — cliente e servidor não têm revisão do protocolo em comum.

Uma `Rejection` **não** é, de propósito, um `JSON\Fault`. Dentro de uma tool do seu próprio
servidor MCP Bootgly, uma `Rejection` não capturada vira o Internal error (`-32603`) do seu
servidor: o código e os dados de um servidor remoto nunca vazam como a sua resposta. Repasse uma
de propósito:

```php
use Bootgly\API\RPC\JSON;

catch (Rejection $Rejection) {
   throw new JSON\Fault(JSON::INTERNAL_ERROR, 'The engine refused the job.');
}
```

## Limites

O que o cliente não faz, para você planejar em volta:

- **As respostas são bufferizadas.** Uma resposta em event stream é lida inteira e varrida atrás
  da resposta; notificações de progresso e requisições do servidor nela são puladas, e um stream
  que o servidor mantém aberto depois da resposta falha no timeout.
- **As respostas são limitadas.** Uma resposta HTTP além de `bytes` (4 MiB) falha (`Transport`),
  como uma linha stdio além de `line`; uma mensagem com mais de `Transport::CONTAINERS` (131.072)
  arrays e objetos falha (`Protocol`) antes de ser decodificada. Decodificado, um objeto custa
  uns 420 bytes e uma string curta umas doze vezes o tamanho dela, então a pior resposta dentro
  dos dois limites ocupa umas 25 vezes o tamanho dela em memória — uns 95 MiB nos 4 MiB padrão:
  deixe essa folga no `memory_limit`, ou diminua `bytes`.
- **Um timeout não é um "não".** Depois de um `Timeout` a tool pode ter rodado; uma chamada com
  efeitos colaterais precisa de uma chave de idempotência sua antes de ser repetida.
- **Sem escuta.** Sem o stream de escuta via `GET`, sem `subscriptions/listen`: notificações fora
  de uma resposta nunca são recebidas.
- **Sem sampling, elicitation ou roots.** O cliente não declara capacidades; uma requisição do
  servidor por elas recebe Method not found (stdio) ou é pulada (HTTP).
- **Sem fluxo OAuth.** O hook de token é o ponto de integração.
- **Sem verificação de destino.** O transporte HTTP disca o que a URL dele nomear. Quando a URL
  vem de usuários, confira os endereços numa closure `Resolution` (o ponto de discagem do cliente
  HTTP) — recuse os privados, de loopback e link-local.
- **Só POSIX** no stdio: o construtor lança exceção no Windows.
- **Netos.** `close()` para o filho direto; um wrapper que inicia outro processo (`npx`, `uvx`, um
  script shell) pode deixá-lo rodando.

## Referência

### MCP_Client

```php
new MCP_Client (Transport $Transport, string $name, string $version, null|Closure $Reporter = null)
```

O cliente sobre um transporte. `name` e `version` são enviados como `clientInfo`. `Reporter`
(`fn (Failure $Failure): void`) é avisado do que o cliente deixa de fora — uma tool cuja anotação
`x-mcp-header` é inválida, uma requisição do servidor pulada. Lança `LogicException` quando o
transporte já serve outro cliente.

```php
$Client->list (null|string $cursor = null): array
```

Uma página de `tools/list`: o resultado como enviado (`tools`, e `nextCursor` quando há mais
páginas). Passe o `nextCursor` anterior para a próxima página; uma string vazia é um cursor, não o
fim.

```php
$Client->walk (): array
```

Todas as tools, `list()` página após página até uma sem `nextCursor`. Falha com `Protocol` além de
`MCP_Client::TOOLS` tools ou de `MCP_Client::BYTES` bytes de respostas.

```php
$Client->call (string $name, array $arguments = []): array
```

Chama uma tool e devolve o resultado decodificado. `arguments` precisa ser um objeto (um array
associativo, ou vazio); uma lista lança `InvalidArgumentException`.

```php
$Client->close (): void
```

Encerra a conversa: o `DELETE` da sessão legada (HTTP) ou o processo do servidor (stdio). O
cliente mantém a era; uma chamada posterior abre uma sessão nova.

```php
$Client->revision   // null|string
```

A revisão do protocolo acordada com o servidor; null antes da primeira requisição.

```php
$Client->stateless   // bool
```

Se o servidor é falado na era stateless.

```php
MCP_Client::PROBE · CANCEL · RESENDS · TOOLS · BYTES
```

Segundos que a sondagem stdio espera (`5`), segundos que um cancelamento pode levar (`1`), o
máximo de reenvios de `input_required` (`3`), o máximo de tools (`10_000`) e de bytes de respostas
(64 MiB) que um walk lê.

### MCP_Client\Rejection

```php
$Rejection->getCode () · getMessage () · $Rejection->data
```

O erro JSON-RPC do servidor: o código, a mensagem e o `data` decodificado (null quando não veio).

### MCP_Client\Failure

```php
$Failure->kind   // MCP_Client\Failure\Kinds
```

`Transport`, `Timeout`, `Protocol`, `Authentication` ou `Version`.

```php
$Failure->status   // int
```

O status HTTP, `0` quando nenhum chegou ou no stdio.

```php
$Failure->challenge   // null|string
```

O challenge `WWW-Authenticate` de uma falha `Authentication`.

### MCP_Client\Transport

```php
abstract class Transport
```

O fio sobre o qual o cliente fala: `send (Exchange $Exchange): Reply` e `close (): void`, mais
`$peer` (a chave do cache de era; vazio: nunca guardado), `$HTTP` e `$generation`. Os transportes
distribuídos são os suportados; membros futuros chegam com corpo padrão, nunca como novos métodos
abstratos dentro da 1.x.

```php
$Transport->prepare (): void
```

Chamado antes de o cliente compor cada mensagem: um transporte cujo par terminou ocioso o libera
aqui e muda a sua `generation` (o transporte stdio faz isso). Nada por padrão.

```php
$Transport->end (string $session, string $revision): void
```

Chamado quando o cliente recusa uma resposta de `initialize` que abriu uma sessão legada — uma
revisão que ele não fala, ou nenhuma tool: o transporte HTTP envia o `DELETE` dessa sessão
nomeando `$revision`, por melhor esforço. Um id que não é um `Mcp-Session-Id` válido nunca é
passado. Nada por padrão.

```php
Transport::decode (string $JSON): mixed
```

Decodifica uma mensagem do par (objetos como arrays) — o único jeito como o cliente e os
transportes distribuídos leem o que um servidor escreveu. Lança `JsonException` para JSON inválido
e `Failure` (`Protocol`) além de `Transport::CONTAINERS` arrays e objetos, contados fora das
strings.

### Transporte WPI: MCP_Client_CLI

```php
new MCP_Client_CLI (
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

O transporte Streamable HTTP. `URL` precisa ser uma URL `http(s)` absoluta. `Token`:
`fn (): null|string`, consultada uma vez por requisição. `timeout`: segundos que a resposta pode
levar depois de conectado; `connectTimeout`: a resolução, a conexão e o handshake TLS. `bytes`: a
maior resposta, cabeçalho incluído — além dela a chamada falha (`Transport`). `secure`:
opções de contexto de stream TLS (null: os padrões seguros em `https`). `Resolution`: a resolução
de nomes da discagem, com a assinatura de `HTTP_Client_CLI->Resolution`. `Response`: o `Response`
da deferral, dentro de `defer()`. Lança `InvalidArgumentException` para outra URL, um timeout
não positivo ou um `bytes` não positivo.

```php
$Transport->URL   // string
```

O endpoint sem o userinfo (que nunca é enviado).

```php
$Transport->timeout · $Transport->connectTimeout · $Transport->bytes
```

Os timeouts e o limite de resposta passados.

### Transporte CLI: CLI\MCP\Client

```php
new Client (
   array $command,
   null|string $directory = null,
   array $environment = [],
   bool $inherit = false,
   int|float $timeout = 30,
   int $line = 4_194_304,
   null|Closure $Sink = null,
   null|Closure $Reporter = null
)
```

O transporte stdio. `command`: a lista argv (strings, sem shell). `environment`: variáveis por cima
da allowlist; `inherit`: o ambiente inteiro do pai em vez dela. `timeout`: segundos que uma
requisição espera. `line`: a linha mais longa lida, em bytes. `Sink`: `fn (string $chunk): void`,
o stderr do filho. `Reporter`: `fn (Failure $Failure): void`, o que o transporte pula. Lança
`InvalidArgumentException` para um comando vazio ou um limite não positivo, `RuntimeException` no
Windows.

```php
$Transport->pid   // int
```

O id do processo do servidor em execução; `0` quando nenhum roda.

```php
Client::ENVIRONMENT · Client::GRACE
```

As variáveis do pai passadas por padrão, e os segundos que `close()` espera antes de cada sinal.
