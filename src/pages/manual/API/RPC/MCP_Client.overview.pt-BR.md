# Cliente MCP

`Bootgly\API\RPC\MCP_Client` lista e chama as tools de **outro** servidor MCP — um motor de
renderização, um serviço de busca, uma ferramenta local que um fornecedor de IA distribui como
comando. Ele fala as duas eras do protocolo sozinho: a revisão stateless `2026-07-28` quando o
servidor a oferece, e as revisões com sessão (`initialize` primeiro) caso contrário. O fio é um
transporte que você entrega a ele:

- **Streamable HTTP** — `Bootgly\WPI\Nodes\MCP_Client_CLI`, para um servidor atrás de uma URL.
  Veja **[Cliente MCP via HTTP](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)**.
- **stdio** — `Bootgly\CLI\MCP\Client`, para um servidor que você inicia como processo filho. Veja
  **[Cliente MCP via stdio](/manual/CLI/MCP/Client/overview/)**.

O cliente é mínimo de propósito: só tools (listar e chamar), respostas em event stream transmitidas
em streaming no HTTP (e delimitadas por linha no stdio), um hook de token em vez de um fluxo OAuth.
**[O que ele deixa de fora](#limites)** está listado no fim.

## Chamar uma tool

Monte um transporte, o cliente sobre ele com o nome e a versão da sua aplicação, e chame:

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
para quando você quer paginar por conta própria. O código é o mesmo via stdio — só o transporte
muda — e dentro de um handler de requisição o transporte HTTP recebe o `Response` da deferral
(**[a partir de um handler de requisição](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#chamar-uma-tool-a-partir-de-um-handler-de-requisição)**).

Um cliente por transporte: um segundo `MCP_Client` num transporte já em uso lança
`LogicException` — mantenha o cliente (e o transporte dele) enquanto precisar do servidor.
Nenhum dos dois é copiado: `clone` de um cliente ou de um transporte também lança `LogicException`.

## Eras do protocolo

A primeira requisição decide a era. O cliente envia `server/discover`: um servidor que a responde
é chamado sem sessão, cada requisição levando a sua revisão, capacidades e informações do cliente
no `_meta`; qualquer outra resposta cai para `initialize` e uma sessão (o header `Mcp-Session-Id`
no HTTP, o processo em execução no stdio), que `close()` encerra — no HTTP com um `DELETE`, que
uma resposta de `initialize` que o cliente recusa (uma revisão que ele não fala, nenhuma tool)
também recebe, para a sessão que essa resposta abriu. Nos dois casos o código acima não muda —
`$Client->revision` e `$Client->stateless` dizem qual foi acordada.

O veredito fica guardado por worker pelo par do transporte — a URL do servidor no HTTP, o comando
e o ambiente dele no stdio —, então um cliente montado a cada job não sonda toda vez. Uma sondagem
que falha (um `5xx`, um `408` ou `429`, um timeout) não guarda nada: o próximo cliente pergunta de novo. Um servidor
guardado como legado que agora recusa o `initialize` (ele passou para a era stateless) é sondado de
novo, uma vez; assim como um servidor stateless que responde uma chamada com `-32022` (uma revisão
que ele não fala mais), e a chamada é enviada de novo. O que cada transporte lê como a resposta da
sondagem, e as outras respostas que fazem uma chamada ser enviada de novo, estão na página dele.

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
`requestState` do servidor, inalterado, até `MCP_Client::RESENDS` vezes. Os `inputRequests` do
servidor não são atendidos: uma resposta que os traz falha (`Protocol`), assim como uma sem
`requestState`.

## Erros

Duas exceções, uma regra: **um erro JSON-RPC do servidor é uma `Rejection`, qualquer outra coisa
é uma `Failure`.**

- **`MCP_Client\Rejection`** — o servidor respondeu um erro: `getCode()`, `getMessage()` e
  `$data`.
- **`MCP_Client\Failure`** — nenhuma resposta MCP: decida pelo `$kind`
  (`MCP_Client\Failure\Kinds`):
  - `Transport` — nenhuma resposta: a conexão falhou ou caiu, um `5xx`, um `408` ou um `429`, o
    servidor stdio saiu. Tentar de novo pode ajudar; no HTTP, quando o servidor enviou um header
    `Retry-After` (delay-seconds ou HTTP-date), `$Failure->retryAfter` traz a espera bruta em
    segundos não negativos (sem teto, `null` quando ausente ou malformado) — o cliente nunca
    tenta de novo automaticamente.
  - `Timeout` — o prazo passou. A tool **pode ter rodado**: repetir às cegas pode rodá-la duas
    vezes.
  - `Protocol` — uma resposta que não é a resposta MCP: um redirect, um status ou media type
    inesperado, uma mensagem malformada, rodadas demais de `input_required`, um walk além dos
    limites.
  - `Authentication` — `401`/`403`: `$status` e `$challenge` vêm preenchidos.
  - `Version` — cliente e servidor não têm revisão do protocolo em comum.

```php
use Bootgly\API\RPC\MCP_Client\Failure;
use Bootgly\API\RPC\MCP_Client\Failure\Kinds;

try {
   $result = $Client->call('render', ['scene' => 42]);
}
catch (Failure $Failure) {
   if ($Failure->kind === Kinds::Transport && $Failure->retryAfter !== null) {
      // cadencie sua própria nova tentativa usando a espera bruta do servidor (segundos)
      $wait = $Failure->retryAfter;
   }
   throw $Failure;
}
```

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

- **Respostas JSON são bufferizadas; event streams HTTP são lidos em streaming.** No HTTP, uma
  resposta `text/event-stream` é decodificada incrementalmente à medida que os chunks chegam e
  retorna assim que a resposta à requisição aparece (sem esperar o stream fechar), enquanto
  respostas JSON e eventos individuais são decodificados inteiros.
- **As respostas são limitadas.** Uma resposta HTTP além do `bytes` do transporte (4 MiB, somando
  os chunks transmitidos) falha (`Transport`); uma linha stdio além do `line` do transporte (4 MiB)
  falha (`Protocol`); uma mensagem com mais de `Transport::CONTAINERS` (131.072) arrays e objetos
  falha (`Protocol`) antes de ser decodificada. Decodificado, um objeto custa uns 420 bytes e uma
  string curta umas doze vezes o tamanho dela, então a pior resposta dentro dos dois limites ocupa
  umas 25 vezes o tamanho dela em memória — uns 95 MiB nos 4 MiB padrão: deixe essa folga no
  `memory_limit`, ou diminua o limite do transporte.
- **Um timeout não é um "não".** Depois de um `Timeout` a tool pode ter rodado; uma chamada com
  efeitos colaterais precisa de uma chave de idempotência sua antes de ser repetida.
- **Sem escuta.** Sem o stream de escuta avulso via `GET`, sem `subscriptions/listen`:
  notificações fora de uma resposta nunca são recebidas (no HTTP, `GET` é usado apenas para
  retomar um stream de resposta legado quebrado via `Last-Event-ID`).
- **Sem sampling, elicitation ou roots.** O cliente não declara capacidades; uma requisição do
  servidor por elas recebe Method not found (stdio) ou é pulada (HTTP).
- **Sem fluxo OAuth.** O
  **[hook de token](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#o-hook-de-token)** do
  transporte HTTP é o ponto de integração.
- **Sem verificação de destino.** O transporte HTTP disca o que a URL dele nomear: confira os
  endereços na closure **[`Resolution`](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#tls-e-o-destino)**
  dele quando a URL vem de usuários.
- **Só POSIX e netos** no stdio: veja os
  **[limites](/manual/CLI/MCP/Client/overview/#limites)** dele.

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

`Transport`, `Timeout`, `Protocol`, `Authentication` ou `Version`. Cada caso tem como valor o seu
nome em minúsculas (`Kinds::Transport->value` é `'transport'`), então um kind que você guarda ou
registra em log volta com `Kinds::from()`.

```php
$Failure->status   // int
```

O status HTTP, `0` quando nenhum chegou ou no stdio.

```php
$Failure->challenge   // null|string
```

O challenge `WWW-Authenticate` de uma falha `Authentication`.

```php
$Failure->retryAfter   // null|int
```

A espera bruta de `Retry-After` do servidor em segundos não negativos (analisada de delay-seconds
ou HTTP-date conforme RFC 9110, sem teto); `null` quando ausente ou malformado. Também carregado
em `MCP_Client\Reply::$retryAfter` a partir do transporte.

### MCP_Client\Transport

```php
abstract class Transport
```

O fio sobre o qual o cliente fala: `send (Exchange $Exchange): Reply` e `close (): void`, mais
`$peer` (a chave do cache de era; vazio: nunca guardado), `$HTTP` e `$generation`. Os transportes
distribuídos são os suportados —
**[`MCP_Client_CLI`](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/#referência)** e
**[`CLI\MCP\Client`](/manual/CLI/MCP/Client/overview/#referência)**; membros futuros chegam com
corpo padrão, nunca como novos métodos abstratos dentro da 1.x.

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
