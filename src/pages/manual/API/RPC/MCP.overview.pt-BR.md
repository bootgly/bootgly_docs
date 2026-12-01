# Servidor MCP

`Bootgly\API\RPC\MCP` é o núcleo de um servidor Model Context Protocol: ele responde o que um
cliente de IA pede — `initialize`, `ping`, as tools e, quando você as dá, resources e prompts —
sobre o dispatcher **[JSON-RPC](/manual/API/RPC/JSON/overview/)**. A sua aplicação fornece closures
que listam e executam as tools dela; a classe cuida do protocolo em volta delas. Como o
dispatcher, ela recebe um payload raw e devolve o JSON a enviar, então o transporte é seu — e o
que pertence a uma chamada, como a sessão ou a identidade do cliente, entra como o contexto dessa
chamada e chega a cada uma das suas closures como o último argumento dela. Ela fala as revisões
com sessão (`initialize` primeiro) e, quando você liga, a revisão stateless `2026-07-28` ao lado
delas.

## Um servidor com uma tool

Dê ao servidor um nome, uma versão, um `Lister` que retorna as tools e um `Caller` que executa
uma delas:

```php
use Bootgly\API\RPC\JSON;
use Bootgly\API\RPC\JSON\Fault;
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [
      [
         'name' => 'forecast',
         'description' => "Tomorrow's forecast for a city.",
         'inputSchema' => [
            'type' => 'object',
            'properties' => ['city' => ['type' => 'string']],
            'required' => ['city']
         ]
      ]
   ],
   Caller: function (string $name, array $arguments): array {
      // ? An unknown tool is a protocol error
      if ($name !== 'forecast') {
         throw new Fault(JSON::INVALID_PARAMS, "Unknown tool: {$name}");
      }

      $city = $arguments['city'] ?? null;

      // ? A failing call is a tool result the model can read
      if (is_string($city) === false || $city === '') {
         return [
            'content' => [['type' => 'text', 'text' => 'Tell me which city.']],
            'isError' => true
         ];
      }

      return [
         'content' => [['type' => 'text', 'text' => "Sunny in {$city}, 24 °C."]],
         'isError' => false
      ];
   },
   instructions: 'Call forecast for any weather question.'
);
```

Um cliente abre a conversa com `initialize`. O servidor responde a revisão do protocolo que vai
falar, as capabilities, o `serverInfo` e, quando dadas, as `instructions` para o modelo do
cliente:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "Client", "version": "1.0"}}}');
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"},"instructions":"Call forecast for any weather question."}}

var_dump($MCP->handle('{"jsonrpc": "2.0", "method": "notifications/initialized"}'));
// NULL
```

Depois ele lista as tools e as chama:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/list"}');
// {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"forecast","description":"Tomorrow's forecast for a city.","inputSchema":{"type":"object","properties":{"city":{"type":"string"}},"required":["city"]}}]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Lisbon"}}}');
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "forecast", "arguments": {}}}');
// {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"Tell me which city."}],"isError":true}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "radar"}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Unknown tool: radar"}}
```

`tools/list` embrulha o que o `Lister` retorna como `tools`; `tools/call` envia o que o `Caller`
retorna como o resultado, sem mudança. Mantenha os dois tipos de falha separados:

- Uma tool que executou e falhou — argumentos ruins, uma API fora do ar — retorna um resultado
  com `isError: true`. O modelo o lê e pode tentar de novo.
- Uma chamada que o servidor não consegue rotear — uma tool desconhecida — lança um `JSON\Fault`,
  que vira um erro JSON-RPC.

O próprio `tools/call` recusa uma chamada sem um `name` string ou com `arguments` que não são um
objeto, com `-32602 Invalid params`. `arguments` ausentes chegam ao `Caller` como `[]`.

## Revisões do protocolo

`MCP::VERSIONS` guarda as revisões com sessão que o servidor negocia no `initialize`, da mais nova
para a mais antiga (a revisão stateless tem a sua própria lista, `MCP::STATELESS` — veja abaixo). Um
cliente que pede uma delas a recebe; qualquer outro pedido — uma revisão desconhecida, ou
nenhuma — recebe a mais nova. `MCP::negotiate()` faz essa escolha, e o `initialize` a usa:

```php
use Bootgly\API\RPC\MCP;

echo MCP::negotiate('2025-03-26'); // 2025-03-26
echo MCP::negotiate('2099-01-01'); // 2025-11-25
echo MCP::negotiate(null);         // 2025-11-25

print_r(MCP::VERSIONS);
// Array
// (
//     [0] => 2025-11-25
//     [1] => 2025-06-18
//     [2] => 2025-03-26
//     [3] => 2024-11-05
// )
```

## A revisão stateless

A revisão `2026-07-28` acaba com o `initialize` e com as sessões: cada request leva a sua revisão e
as capabilities do cliente em `params._meta`, e o cliente conhece o servidor pelo
`server/discover`. Ela é opt-in — passe `stateless: true` e o servidor passa a falá-la ao lado das
revisões com sessão, na mesma instância:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [
      ['name' => 'forecast', 'description' => "Tomorrow's forecast for a city.", 'inputSchema' => ['type' => 'object', 'properties' => ['city' => ['type' => 'string']]]]
   ],
   Caller: fn (string $name, array $arguments): array => [
      'content' => [['type' => 'text', 'text' => "Sunny in {$arguments['city']}, 24 °C."]],
      'isError' => false
   ],
   instructions: 'Call forecast for any weather question.',
   stateless: true,
   TTL: 60_000
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{"listChanged":false}},"instructions":"Call forecast for any weather question.","ttlMs":60000,"cacheScope":"private","_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Lisbon"}, "_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","content":[{"type":"text","text":"Sunny in Lisbon, 24 °C."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "forecast", "arguments": {"city": "Porto"}}}');
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Sunny in Porto, 24 °C."}],"isError":false}}
```

Cada request escolhe a sua era. O `initialize` é sempre um request com sessão, leve ele o que
levar; um request cujo `params._meta` tem `io.modelcontextprotocol/protocolVersion` é stateless;
qualquer outro é um request com sessão e é respondido exatamente como antes. Com a chave desligada
(o default), todo request é com sessão e o `server/discover` responde `-32601 Method not found` —
então um cliente que fala as duas revisões sonda, recebe esse erro e volta para o `initialize`. Pelo
**[stdio](/manual/CLI/MCP/overview/)** isso funciona como está; a
**[rota Streamable HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/)** lê a mesma chave e
atende clientes stateless sem sessão, conferindo os headers deles com o corpo.

O `server/discover` lista `MCP::STATELESS` como `supportedVersions` — nunca as revisões com
sessão, que precisam de `initialize` — com as mesmas capabilities que o `initialize` declara e as
`instructions`. Um request stateless é conferido antes de qualquer closure sua rodar:

```php
echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/list", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2099-01-01", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":4,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"supported":["2026-07-28"],"requested":"2099-01-01"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/list", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28"}}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Invalid params: _meta io.modelcontextprotocol/clientCapabilities (object) is required"}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 6, "method": "ping", "params": {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}}');
// {"jsonrpc":"2.0","id":6,"error":{"code":-32601,"message":"Method not found"}}
```

- Uma revisão que não é string, ou capabilities do cliente ausentes ou que não são objeto:
  `-32602 Invalid params`. Uma revisão fora de `MCP::STATELESS` — inclusive uma revisão com
  sessão: `-32022` (`MCP::UNSUPPORTED_VERSION`) com as revisões suportadas e a pedida.
- `ping`, `notifications/initialized`, `resources/subscribe`, `logging/setLevel`,
  `subscriptions/listen` e `completion/complete` respondem `-32601`: o núcleo não envia mensagens
  por iniciativa própria e não declara nenhuma subscription.
- Um batch que leva um request stateless é recusado inteiro com um único Invalid Request: a
  revisão não tem batches.

### O que muda ao ligar

Clientes com sessão não veem nada novo. Para um request stateless:

- **O `Initializer` nunca é chamado.** Não há `initialize`, então uma closure não pode depender do
  que o `Initializer` guardou numa sessão — o
  **[exemplo da revisão](#guardar-a-revisão-na-sessão)** abaixo vale só para clientes com sessão.
- **Todo resultado é um objeto com o seu `resultType`.** O servidor acrescenta
  `resultType: "complete"` a menos que o seu resultado traga um (`complete`, `input_required`), e
  acrescenta o seu `io.modelcontextprotocol/serverInfo` ao `_meta` do resultado a menos que você o
  tenha definido — as suas outras chaves de `_meta` ficam. Um objeto é lido exatamente como o
  `json_encode()` o escreve (um que ele não consegue codificar, como um ciclo, é um erro
  interno); um resultado vazio (`[]`, `null`, um `stdClass` vazio) vira
  `{"resultType":"complete", …}`. Uma lista, um escalar, outro `resultType` ou um `_meta` que não
  é objeto é um erro interno, entregue ao Reporter.
- **Dicas de cache.** `server/discover`, `tools/list`, `resources/list`,
  `resources/templates/list`, `resources/read` e `prompts/list` levam `ttlMs` (o argumento `TTL`,
  em milissegundos, `0` por padrão: obsoleto na hora) e `cacheScope` (o argumento `scope`,
  `private` por padrão). Um resultado `public` pode ser compartilhado por caches entre contextos de
  autorização — use-o só para respostas iguais para qualquer chamador. Um `TTL` negativo ou outro
  scope lança `InvalidArgumentException`.
- **Um resource desconhecido é `-32602`.** Um `JSON\Fault(MCP::RESOURCE_NOT_FOUND, …)` lançado pelo
  seu `Reader` é respondido `-32602 Invalid params`, com a mensagem e os dados dele; requests com
  sessão continuam com `-32002`.
- **Tools anotadas com `x-mcp-header` não são suportadas.** No Streamable HTTP, uma tool assim
  precisa dos argumentos espelhados em headers `Mcp-Param-{Name}`, que esta versão não valida. Um
  `tools/list` stateless deixa de fora toda tool cujo `inputSchema` usa a chave `x-mcp-header` em
  qualquer ponto, entregando cada uma ao Reporter pelo nome, e um `tools/call` stateless de uma
  delas responde `-32602 Unknown tool` sem chegar ao `Caller`. Para essa conferência, todo
  `tools/call` stateless pede as tools ao `Lister` antes. Requests com sessão listam e chamam essas
  tools como antes.

### Os metadados do request nas suas closures

Uma closure que precisa do `_meta` do request — o nome do cliente, as capabilities dele — declara
mais um parâmetro depois dos de sempre, sem tipo ou com um tipo que aceite array (`array`,
`mixed`, `null|array`). Num request stateless ela recebe o `_meta` ali; num request com sessão ela
é chamada exatamente como antes, então dê um default a esse parâmetro:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: function (string $name, array $arguments, mixed $context, array $meta = []): array {
      $client = $meta['io.modelcontextprotocol/clientInfo']['name'] ?? 'a session client';

      return ['content' => [['type' => 'text', 'text' => "Hello, {$client}."]], 'isError' => false];
   },
   stateless: true
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "hello", "_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": {"name": "Desktop", "version": "2.0"}}}}');
// {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","content":[{"type":"text","text":"Hello, Desktop."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Weather","version":"1.0.0"}}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "hello"}}');
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Hello, a session client."}],"isError":false}}
```

Só recebe a closure que declara exatamente esse parâmetro a mais: a que para no `$context` (ou
antes dele) mantém os argumentos dela, a que tipa o parâmetro a mais de outro jeito mantém o
default, e uma closure variádica ou um first-class callable de uma função do PHP
(`array_values(...)`) nunca recebe. O servidor lê os parâmetros de cada closure uma vez, quando é
construído.

## Sessões e identidade: o contexto

O servidor não guarda estado por cliente: o que pertence a um cliente — a sessão, a identidade
dele — é do transporte, e viaja com cada chamada como o contexto dela, o segundo argumento de
`handle()`. Toda closure que você dá o recebe como o último argumento: `Lister($context)`,
`Caller($name, $arguments, $context)`, `Initializer($revision, $params, $context)`, e assim por
diante (veja a **[Referência](#referência)**). Uma closure que não precisa dele deixa esse
parâmetro de fora.

### Guardar a revisão na sessão

Isto vale só para clientes com sessão: um request stateless não tem `initialize`, então o
`Initializer` nunca roda para ele.

A revisão acordada no `initialize` fica com o transporte. Passe um `Initializer` —
`fn (string $revision, array $params, mixed $context): void`. Ele é avisado da revisão
respondida no `initialize` e dos params do cliente, com o contexto da chamada — então ele os
guarda na sessão que recebe:

```php
use Bootgly\API\RPC\MCP;

// ! The transport's sessions, by `Mcp-Session-Id`
$Sessions = [
   'c0ffee' => new ArrayObject(),
   'decaf' => new ArrayObject()
];

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments, ArrayObject $Session): array => [
      'content' => [['type' => 'text', 'text' => "Speaking {$Session['revision']} with {$Session['client']}."]],
      'isError' => false
   ],
   Initializer: function (string $revision, array $params, ArrayObject $Session): void {
      $Session['revision'] = $revision;
      $Session['client'] = $params['clientInfo']['name'] ?? 'unknown';
   }
);

// @ The transport, for each message: find its session and pass it as the context
echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26", "clientInfo": {"name": "Inspector", "version": "1.0"}}}', $Sessions['c0ffee']);
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "clientInfo": {"name": "Desktop", "version": "2.0"}}}', $Sessions['decaf']);
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Weather","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "status"}}', $Sessions['c0ffee']);
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Speaking 2025-03-26 with Inspector."}],"isError":false}}

print_r($Sessions['c0ffee']->getArrayCopy());
// Array
// (
//     [revision] => 2025-03-26
//     [client] => Inspector
// )
```

A sessão precisa ser um objeto (aqui um `ArrayObject`) para o `Initializer` escrever nela: um
array PHP passado como contexto é uma cópia. As mensagens seguintes dessa sessão podem então ser
conferidas contra a revisão guardada — por exemplo o header `MCP-Protocol-Version` que os
clientes Streamable HTTP enviam nas requisições depois do `initialize`, da revisão `2025-06-18`
em diante.

Não selecione a sessão por estado compartilhado no lugar disso — uma variável que as closures
capturam por referência, ou uma propriedade definida antes de cada `handle()`. Uma instância do
servidor atende todos os clientes de um worker, e as requisições deles se intercalam: enquanto
uma chamada espera I/O dentro de uma Fiber, outra requisição pode executar e sobrescrever esse
valor compartilhado, e a primeira chamada passa a escrever na sessão do outro cliente, ou a ler
dela. O contexto de uma chamada não muda debaixo dela.

### Autorizar pela identidade

A identidade funciona do mesmo jeito. Passe o principal autenticado como contexto, e deixe o
`Lister` mostrar, e o `Caller` executar, só o que esse chamador pode usar:

```php
use Bootgly\API\RPC\MCP;
use Bootgly\API\Security\Identity;

$MCP = new MCP(
   name: 'Orders',
   version: '1.0.0',
   Lister: fn (Identity $Identity): array => $Identity->check('orders:write') === false ? [] : [
      ['name' => 'cancel', 'description' => 'Cancel an order.', 'inputSchema' => ['type' => 'object', 'properties' => ['order' => ['type' => 'integer']]]]
   ],
   Caller: function (string $name, array $arguments, Identity $Identity): array {
      // ? Listing a tool is not enough: check the caller again on every call
      if ($Identity->check('orders:write') === false) {
         return ['content' => [['type' => 'text', 'text' => 'Not allowed.']], 'isError' => true];
      }

      return ['content' => [['type' => 'text', 'text' => "Order {$arguments['order']} cancelled by {$Identity->id}."]], 'isError' => false];
   }
);

$Ada = new Identity('ada', scopes: ['orders:write']);
$Bob = new Identity('bob');

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}', $Bob);
// {"jsonrpc":"2.0","id":1,"result":{"tools":[]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "cancel", "arguments": {"order": 42}}}', $Bob);
// {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Not allowed."}],"isError":true}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "cancel", "arguments": {"order": 42}}}', $Ada);
// {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Order 42 cancelled by ada."}],"isError":false}}
```

Quando as closures precisam dos dois, passe um objeto que guarde a sessão e a identidade. Sobre
HTTP, a rota entrega a `handle()` o `$Request->identity` — o principal que um guard de
autenticação expôs — ou um objeto assim, como faz a
**[receita HTTP](/manual/API/RPC/JSON/overview/#servir-sobre-http)** da página JSON-RPC.

## Resources e prompts

Resources e prompts são opcionais. Cada par só liga quando as duas closures dele são dadas:

- `Resources` (a lista) **e** `Reader` (ler um) adicionam `resources/list`,
  `resources/templates/list` e `resources/read`, e a capability `resources`. `Templates`, os
  templates de resource, é opcional: sem ele, `resources/templates/list` responde uma lista
  vazia.
- `Prompts` (a lista) **e** `Prompter` (montar um) adicionam `prompts/list` e `prompts/get`, e a
  capability `prompts`.

Dê só uma closure de um par e os métodos dele ficam de fora: o cliente recebe `Method not found`.

```php
use Bootgly\API\RPC\JSON;
use Bootgly\API\RPC\JSON\Fault;
use Bootgly\API\RPC\MCP;

$notes = [
   'notes://welcome' => 'Welcome to the team!',
   'notes://deploy' => 'Deploys run on Fridays.'
];

$MCP = new MCP(
   name: 'Notes',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => throw new Fault(JSON::INVALID_PARAMS, "Unknown tool: {$name}"),
   Resources: fn (): array => [
      ['uri' => 'notes://welcome', 'name' => 'welcome', 'mimeType' => 'text/plain'],
      ['uri' => 'notes://deploy', 'name' => 'deploy', 'mimeType' => 'text/plain']
   ],
   Templates: fn (): array => [
      ['uriTemplate' => 'notes://{slug}', 'name' => 'note', 'mimeType' => 'text/plain']
   ],
   Reader: function (string $URI) use ($notes): array {
      // ?
      if (isSet($notes[$URI]) === false) {
         throw new Fault(MCP::RESOURCE_NOT_FOUND, 'Resource not found', ['uri' => $URI]);
      }

      return [
         ['uri' => $URI, 'mimeType' => 'text/plain', 'text' => $notes[$URI]]
      ];
   },
   Prompts: fn (): array => [
      [
         'name' => 'summarize',
         'description' => 'Summarize one note.',
         'arguments' => [['name' => 'slug', 'required' => true]]
      ]
   ],
   Prompter: function (string $name, array $arguments): array {
      // ?
      if ($name !== 'summarize' || is_string($arguments['slug'] ?? null) === false) {
         throw new Fault(JSON::INVALID_PARAMS, "Unknown prompt or missing slug: {$name}");
      }

      return [
         'description' => 'Summarize one note.',
         'messages' => [
            [
               'role' => 'user',
               'content' => ['type' => 'text', 'text' => "Summarize the note notes://{$arguments['slug']}."]
            ]
         ]
      ];
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25"}}');
// {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":false},"resources":{"listChanged":false,"subscribe":false},"prompts":{"listChanged":false}},"serverInfo":{"name":"Notes","version":"1.0.0"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "resources/read", "params": {"uri": "notes://deploy"}}');
// {"jsonrpc":"2.0","id":4,"result":{"contents":[{"uri":"notes://deploy","mimeType":"text/plain","text":"Deploys run on Fridays."}]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": {"uri": "notes://missing"}}');
// {"jsonrpc":"2.0","id":5,"error":{"code":-32002,"message":"Resource not found","data":{"uri":"notes://missing"}}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 7, "method": "prompts/get", "params": {"name": "summarize", "arguments": {"slug": "deploy"}}}');
// {"jsonrpc":"2.0","id":7,"result":{"description":"Summarize one note.","messages":[{"role":"user","content":{"type":"text","text":"Summarize the note notes://deploy."}}]}}
```

O servidor embrulha as listas — `resources`, `resourceTemplates`, `prompts` — e a resposta do
`Reader` como `contents`; o `Prompter` retorna o resultado inteiro do `prompts/get`
(`description`, `messages`). Para uma URI desconhecida, lance `MCP::RESOURCE_NOT_FOUND`; para um
prompt desconhecido ou argumentos faltando, `JSON::INVALID_PARAMS`. O próprio `resources/read`
recusa uma `uri` ausente ou vazia, e o `prompts/get` um `name` ausente ou `arguments` que não são
um objeto, com `-32602 Invalid params`.

## Resultados vazios

Um resultado MCP vazio é um objeto JSON na rede. Quando um método do protocolo ou uma das suas
closures retorna exatamente `[]` ou `null` como o resultado inteiro, o servidor envia `{}`. Só
esses dois valores mudam: qualquer outro resultado — `0`, `false`, uma string, uma lista não
vazia — é enviado como está:

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): mixed => match ($name) {
      'count' => 0,
      'cities' => ['Lisbon', 'Porto'],
      default => []
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "ping"}');
// {"jsonrpc":"2.0","id":1,"result":{}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "anything"}}');
// {"jsonrpc":"2.0","id":2,"result":{}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 3, "method": "tools/list"}');
// {"jsonrpc":"2.0","id":3,"result":{"tools":[]}}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "count"}}');
// {"jsonrpc":"2.0","id":4,"result":0}

echo $MCP->handle('{"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "cities"}}');
// {"jsonrpc":"2.0","id":5,"result":["Lisbon","Porto"]}
```

Um resultado de `tools/call` ainda deve ser o objeto que o MCP define (`content`, `isError`): o
servidor não corrige um resultado que não é um. A regra cobre só o resultado inteiro. Um array vazio aninhado continua virando `[]`, então uma
tool sem argumentos declara os `properties` do schema dela como um `stdClass`:

```php
'inputSchema' => ['type' => 'object', 'properties' => new stdClass]
// "inputSchema":{"type":"object","properties":{}}
```

## Erros internos e batches

O servidor monta o dispatcher `JSON` dele com o seu `Reporter` e o seu `batch`, então eles
funcionam como na página **[JSON-RPC](/manual/API/RPC/JSON/overview/)**: um `Throwable` inesperado
em uma closure vira `-32603 Internal error` para o cliente e chega ao Reporter para os seus logs,
com o contexto da chamada — `fn (Throwable $Throwable, array $request, mixed $context): void`.

```php
use Bootgly\API\RPC\MCP;

$MCP = new MCP(
   name: 'Weather',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => throw new RuntimeException('upstream API key rejected'),
   Reporter: function (Throwable $Throwable, array $request, mixed $context): void {
      $session = $context['session'] ?? '-';

      error_log("MCP {$request['method']} [{$session}]: {$Throwable->getMessage()}");
   }
);

echo $MCP->handle('{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "forecast"}}', ['session' => 'c0ffee']);
// no log:  MCP tools/call [c0ffee]: upstream API key rejected
// {"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"Internal error"}}
```

O Reporter não deve lançar: uma exceção que ele lança é descartada, então a resposta sai mesmo
assim.

Batches são aceitos até `batch` requisições (100 por padrão). A revisão MCP `2025-03-26` permite
batches JSON-RPC e as revisões seguintes os removeram; `batch: 0` recusa todo batch. Os
transportes conhecem a revisão da sessão: numa sessão de `2025-06-18` em diante, tanto a rota HTTP
quanto o transporte stdio recusam um batch inteiro (`-32600`); `MCP::BATCHES` lista as revisões
que os mantêm. O
`initialize` nunca é aceito dentro de um batch: um batch que o leva é recusado inteiro, antes de
qualquer método executar, com um único Invalid Request:

```php
echo $MCP->handle('[
   {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}},
   {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
]');
// {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}
```

`notifications/initialized` e `notifications/cancelled` são aceitas e não respondem nada.

## Extensões do protocolo

Uma extensão MCP acrescenta métodos — e às vezes resources próprios — sob uma chave de
capability como `io.modelcontextprotocol/skills`. Descreva uma com `RPC\MCP\Extension` e entregue
ao servidor em `Extensions:`; o servidor junta os métodos dela aos seus e a anuncia em
`capabilities.extensions`:

```php
use Bootgly\API\RPC\MCP;
use Bootgly\API\RPC\MCP\Extension;

$Notes = new Extension(
   key: 'com.example/notes',
   settings: ['maxLength' => 280],
   Methods: [
      'notes/count' => fn (array $params, mixed $context): array => ['count' => 3]
   ]
);

$Server = new MCP(
   name: 'Notes',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => ['content' => []],
   stateless: true,
   Extensions: [$Notes]
);
```

Um cliente `2026-07-28` a encontra no `server/discover` e chama o método dela como qualquer outro:

```text
→ {"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{…}}}
← {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{"listChanged":false},"extensions":{"com.example/notes":{"maxLength":280}}},…}}

→ {"jsonrpc":"2.0","id":2,"method":"notes/count","params":{"_meta":{…}}}
← {"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","count":3,"_meta":{…}}}
```

**Os métodos.** Cada método é `fn (array $params, mixed $context): mixed` — os params do request e
o contexto da chamada, como as closures do próprio servidor os recebem — e, como elas, recebe o
`_meta` de um request stateless quando declara mais um parâmetro. O resultado é respondido como
qualquer resultado: `[]` ou `null` como `{}`, com `resultType: "complete"` a menos que traga um
próprio. Um tipo de resultado que uma extensão introduz (Tasks responde `"task"`) só é aceito
quando a extensão o lista em `types:`; qualquer outro é um erro interno.

**Qual era.** Uma extensão atende só a revisão stateless: um cliente com sessão não a vê no
`initialize` e recebe `-32601` nos métodos dela. `legacy: true` atende clientes com sessão também e
a anuncia no resultado do `initialize` — a prática informal anterior a `2026-07-28`, fora do schema
das sessões. Sem nenhuma extensão, toda resposta é byte a byte a de antes.

**Nomes que o núcleo guarda.** O servidor recusa na construção (`InvalidArgumentException`,
nomeando a extensão e o método): um método que o núcleo responde em qualquer era (`initialize`,
`notifications/initialized`, `notifications/cancelled`, `ping`, `server/discover`, `tools/list`,
`tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`,
`prompts/get`) ou recusa de propósito
(`resources/subscribe`, `resources/unsubscribe`, `logging/setLevel`, `subscriptions/listen`,
`completion/complete`), qualquer nome `rpc.`, uma chave dada duas vezes e um método que outra
extensão já tomou. Os nomes são comparados exatamente: `resources/directory/read` e `tasks/get`
estão livres.

```php
new MCP(/* … */, Extensions: [
   new Extension(key: 'com.example/x', Methods: ['tools/call' => fn (): array => []])
]);
// InvalidArgumentException: MCP: the extension 'com.example/x' cannot take the method
// 'tools/call', reserved by the core.
```

**Resources próprios.** Uma extensão que serve arquivos sob um esquema de URI nomeia os prefixos
que possui e um `Reader` para eles — `fn (string $URI, mixed $context): array|false`, o
`contents`, ou `false` para uma URI sob o prefixo dela que ela não serve (respondida como resource
desconhecido com `data.uri`: `-32602` num request stateless, `-32002` num com sessão). Uma URI sob
um prefixo possuído — esquema e authority comparados sem diferenciar maiúsculas, então `NOTE://`
é `note://`, e o resto do prefixo exatamente — é respondida só por aquela extensão, nunca pelo `Reader` da aplicação; duas extensões não podem
possuir prefixos sob os quais caia uma mesma URI. A extensão faz
os métodos de resources existirem mesmo quando a aplicação não serve nenhum (`resources/list`
responde uma lista vazia), e as respostas de `resources/read` dela trazem o próprio `TTL:` e
`scope:` como `ttlMs` e `cacheScope`.

### Tasks: uma extensão sua

A extensão Tasks (`io.modelcontextprotocol/tasks`) não tem helper pronto: ela precisa de um
armazenamento seu, e são poucas closures sobre o mecanismo de extensões. Uma tool que inicia um
trabalho longo responde um `CreateTaskResult` plano a um cliente que declarou a extensão, e
`-32021` a um que não declarou:

```php
use Bootgly\API\RPC\JSON;
use Bootgly\API\RPC\JSON\Fault;
use Bootgly\API\RPC\MCP;
use Bootgly\API\RPC\MCP\Extension;

$key = 'io.modelcontextprotocol/tasks';
// Um cliente a declara como `{"extensions":{"io.modelcontextprotocol/tasks":{}}}`;
// `{}` decodifica para `[]`, então teste a chave, nunca um valor verdadeiro.
$Declares = function (array $meta) use ($key): bool {
   $extensions = $meta['io.modelcontextprotocol/clientCapabilities']['extensions'] ?? null;

   return is_array($extensions) && array_key_exists($key, $extensions);
};
$Missing = fn (): Fault => new Fault(MCP::MISSING_CAPABILITY, 'Missing required client capability', [
   'requiredCapabilities' => ['extensions' => [$key => new stdClass]]
]);
$Find = function (array $params) use ($Store): array {
   return $Store->find($params['taskId'] ?? '')
      ?? throw new Fault(JSON::INVALID_PARAMS, 'Unknown task');
};

$Tasks = new Extension(
   key: $key,
   Methods: [
      'tasks/get' => function (array $params, mixed $context, array $meta) use ($Declares, $Missing, $Find): array {
         $Declares($meta) || throw $Missing();

         return $Find($params);
      },
      'tasks/cancel' => function (array $params, mixed $context, array $meta) use ($Declares, $Missing, $Find, $Store): array {
         $Declares($meta) || throw $Missing();
         $Store->cancel($Find($params)['taskId']);

         return [];
      }
   ],
   types: ['task']
);

$Server = new MCP(
   name: 'Reports',
   version: '1.0.0',
   Lister: fn (): array => [['name' => 'render', 'inputSchema' => ['type' => 'object']]],
   // `$meta` tem default: um cliente com sessão chama o Caller sem ele
   Caller: function (string $name, array $arguments, mixed $context, null|array $meta = null) use ($Declares, $Missing, $Store): array {
      if ($meta === null) {
         return $Store->run($name, $arguments); // um cliente com sessão: rode o trabalho na hora
      }
      $Declares($meta) || throw $Missing();
      $Task = $Store->start($name, $arguments); // taskId, status, createdAt, lastUpdatedAt, ttlMs

      return ['resultType' => 'task', 'pollIntervalMs' => 1000] + $Task;
   },
   stateless: true,
   Extensions: [$Tasks]
);
```

`$Store` representa a sua persistência — uma tabela, uma entrada de cache por task. O `$meta`
do `Caller` precisa do default: o servidor também atende clientes com sessão, que o chamam sem
ele. A resposta
`-32021` envia `requiredCapabilities` com o `stdClass` como `{}`, e via HTTP ela é um `400`; o
`Mcp-Name` que um cliente envia com `tasks/get` (o `taskId`) é aceito e não comparado. Resultados
vazios — `tasks/cancel`, `tasks/update` — respondem `{"resultType":"complete"}`.

## Servir Agent Skills

`RPC\MCP\Skills` é a extensão Agent Skills (`io.modelcontextprotocol/skills`), pronta para uso:
aponte para um diretório e um agente lista, busca e lê as skills dele.

```text
skills/
├── release-notes/
│   ├── SKILL.md
│   └── templates/
│       └── notes.md
└── code-review/
    └── SKILL.md
```

Cada subdiretório com um `SKILL.md` é uma skill, com o nome do diretório; o `SKILL.md` começa com
um frontmatter cujo `name` é igual ao diretório e cuja `description` diz quando usá-la:

```markdown
---
name: release-notes
description: Write release notes from a list of merged changes.
license: MIT
metadata:
  author: example-org
  version: "1.0"
---
# Release notes

Group the changes by kind, then use `templates/notes.md`.
```

```php
use Bootgly\API\RPC\MCP;
use Bootgly\API\RPC\MCP\Skills;

$Server = new MCP(
   name: 'Docs',
   version: '1.0.0',
   Lister: fn (): array => [],
   Caller: fn (string $name, array $arguments): array => ['content' => []],
   stateless: true,
   Extensions: [
      new Skills(__DIR__ . '/skills', directoryRead: true, TTL: 60000)
   ]
);
```

A Skills é só stateless: um cliente `2026-07-28` a descobre, depois lista, busca e lê:

```text
→ server/discover
← "capabilities":{"tools":{…},"resources":{"listChanged":false,"subscribe":false},"extensions":{"io.modelcontextprotocol/skills":{"directoryRead":true}}}

→ skills/list
← {"resultType":"complete","skills":[{"uri":"skill://release-notes/SKILL.md","frontmatter":{"name":"release-notes","description":"Write release notes from a list of merged changes.","license":"MIT","metadata":{"author":"example-org","version":"1.0"}},"resources":[{"uri":"skill://release-notes/SKILL.md","digest":"sha256:9296c583…","size":229},{"uri":"skill://release-notes/templates/notes.md","digest":"sha256:e18f9c4e…","size":27}]}],"ttlMs":60000,"cacheScope":"private",…}

→ skills/get {"uri":"skill://release-notes/SKILL.md"}
← {"resultType":"complete","skill":{"uri":"skill://release-notes/SKILL.md","frontmatter":{…},"resources":[…]},"ttlMs":60000,"cacheScope":"private",…}

→ resources/read {"uri":"skill://release-notes/templates/notes.md"}
← {"resultType":"complete","contents":[{"uri":"skill://release-notes/templates/notes.md","mimeType":"text/markdown","text":"# {{version}}\n\n## Features\n"}],"ttlMs":60000,"cacheScope":"private",…}

→ resources/directory/read {"uri":"skill://release-notes"}
← {"resultType":"complete","resources":[{"uri":"skill://release-notes/SKILL.md","name":"SKILL.md","mimeType":"text/markdown"},{"uri":"skill://release-notes/templates","name":"templates","mimeType":"inode/directory"}],"ttlMs":60000,"cacheScope":"private",…}

→ skills/get {"uri":"skill://nothing/SKILL.md"}
← {"error":{"code":-32602,"message":"No skill is served at skill://nothing/SKILL.md"}}
```

Cada skill vem com o manifesto dos seus arquivos, `SKILL.md` incluído — `uri`, `digest`
(`sha256:` e 64 dígitos hexadecimais) e `size` — para um agente buscar só o que mudou.
O `skills/list` pagina 50 skills por vez (`nextCursor`), contando só as skills que quem chama
pode ver; uma chamada percorre no máximo 100 skills, listadas ou deixadas de fora, então uma página
pode vir curta e ainda trazer um cursor — continue paginando enquanto o `nextCursor` voltar. Um arquivo em UTF-8 válido é lido como
`text`, qualquer outro como um `blob` em base64. O `resources/directory/read` lista um diretório
(não recursivo, subdiretórios como `inode/directory`) e só existe com `directoryRead: true`.

### O que é servido

- Uma skill é percorrida sem seguir links simbólicos: links, entradas com ponto (`.git`, `.env`)
  e o que não for arquivo regular ou diretório ficam de fora. Uma skill com mais de 512 entradas,
  diretórios aninhados em mais de 8 níveis ou mais de 16 MiB no total fica de fora inteira, assim
  como uma skill cujo diretório, ou um diretório dentro dela, é trocado (por um link ou por outro
  diretório) enquanto é percorrida. O percurso entra em cada diretório e o lê por dentro, depois
  de confirmar que o diretório em que entrou é o mesmo que encontrou, então todo arquivo que ele
  registra é uma entrada dos próprios diretórios da skill — nunca um arquivo a que um link ou um
  caminho obsoleto levou.
- Uma URI `skill://` é comparada exatamente com os arquivos percorridos (cada segmento do caminho
  em percent-encoding): `..`, um `%2e%2e` codificado, um caminho absoluto ou uma URI que alcança
  outra skill é respondida como skill desconhecida, e o arquivo servido tem de ser o arquivo
  percorrido: seja qual for o caminho que o PHP resolver ao abri-lo (um link trocado desde então,
  uma entrada obsoleta do cache de realpath do PHP), o handle aberto é recusado a menos que seja
  aquele mesmo arquivo (mesmo device e inode), então um arquivo de fora da skill nunca é servido
  nem tem o hash calculado.
- Um percurso entra nos diretórios da skill um a um, então muda o diretório de trabalho do worker.
  Ele volta para esse diretório antes de responder: pelo nome, e só enquanto esse nome ainda leva
  ao mesmo diretório que deixou (mesmo device e inode); nenhum `Authorizer` ou `Reporter` roda
  nesse meio-tempo. Um diretório de trabalho que o worker não consegue ler, ou em que não consegue
  entrar de novo pelo nome, não impede as Skills. Isso acontece quando ele foi removido por um
  deploy posterior, quando está fechado para o usuário com que o worker roda (ele mesmo ou um
  diretório acima dele, como num servidor iniciado como root a partir de um diretório home e
  rebaixado para outro usuário), ou quando está fora do `open_basedir`. A skill é servida, o
  worker fica em `/` (na raiz das skills quando o `open_basedir` o mantém fora de `/`) e os
  caminhos relativos passam a ser resolvidos a partir dali. O `Reporter` é avisado uma vez: "MCP
  Skills: the working directory '…' cannot be read or entered again (…), so the walks leave the
  worker at '/' — relative paths resolve from there on." Se o diretório de trabalho for removido
  enquanto uma skill é percorrida, ou se o nome dele passar a levar a outro diretório, aquela
  chamada falha com `Internal error` e o worker fica em `/`: nunca no diretório ao qual o nome
  leva agora, nunca dentro de uma skill. Para manter os caminhos relativos onde estavam, inicie o
  servidor a partir de um diretório em que os workers possam entrar, ou use caminhos absolutos.
  Um build thread-safe (ZTS) do PHP é recusado quando `Skills` é construído.
- O frontmatter é um subconjunto de YAML em que todo valor é string: escalares plain, entre aspas
  ou em bloco `|`/`>`, comentários e um nível de mapeamento aninhado (`metadata`). Um valor plain
  que o YAML leria como outro tipo — `yes`, `no`, `on`, `null`, `~`, `1.0`, `12`, uma data — tem de
  vir entre aspas, assim como qualquer valor plain que comece com dígito (`note: '1st-class'`).
  As chaves começam com letra ou `_` e não são palavras do YAML (`true:`, `no:`). Coleções flow,
  âncoras, tags e sequências são recusadas, e só as linhas inteiras dentro dos primeiros 64 KiB de
  um `SKILL.md` são lidas para o frontmatter — o corpo nunca é carregado.
- Uma skill deixada de fora — um limite ultrapassado, um frontmatter ruim, um arquivo que não pode
  ser lido, um diretório que mudou enquanto era percorrido — simplesmente some das respostas.
  Passe um `Reporter` (`fn (Throwable $Throwable, array $request, mixed $context): void`) para
  saber o porquê: ele é chamado uma vez por arquivo e data de modificação, e uma vez para um
  diretório de trabalho ao qual os percursos não conseguem voltar.

### Restringir skills por quem chama

Um `Authorizer` decide, a cada chamada, quais skills quem chama pode ver —
`fn (string $name, mixed $context): bool`, sendo o contexto da chamada o que o transporte passa
(o `Request` via HTTP, o `context:` do comando stdio):

```php
$admins = ['alice'];

new Skills(
   __DIR__ . '/skills',
   // Via HTTP o contexto é o Request; a identity dele é quem se autenticou
   Authorizer: fn (string $name, mixed $context): bool
      => $name !== 'billing-admin' || in_array($context->identity, $admins, true)
);
```

Ele roda primeiro em todo método. Uma skill que ele nega é respondida exatamente como uma que não
existe — o mesmo `-32602` e a mesma mensagem — e nunca é percorrida nem tem hash calculado; o
`skills/list` não a conta nem a nomeia num cursor. Quem chama não distingue uma skill escondida de
uma ausente. Como um cursor nunca nomeia uma skill escondida, e por isso não pode saltar uma sequência delas, uma chamada de `skills/list`
pergunta ao Authorizer sobre cada diretório de skill depois do cursor: mantenha-o barato — uma
consulta em memória, não uma query.

### Dicas de cache

Toda resposta da Skills traz `ttlMs` (`TTL:`, milissegundos, `0` por padrão) e `cacheScope`
(`scope:`, `private` por padrão). `public` deixa um cache compartilhar as respostas entre quem
chama, então é recusado junto com um `Authorizer`. Cada worker guarda os digests em cache por
dispositivo, inode, tamanho e datas — tantos quantos cabem numa página cheia de skills — e só para
um arquivo intocado há 2 segundos: um arquivo reescrito no mesmo segundo tem o hash calculado de
novo.

## Transportes

O Bootgly traz os dois transportes MCP em volta deste núcleo, então a aplicação só escreve as
suas closures:

- **Streamable HTTP** — `Bootgly\WPI\Nodes\HTTP_Server_CLI\Router\MCP`, um route handler:
  `$Router->route('/mcp', new MCP($Server), [GET, POST, DELETE])`. Ele emite e confere o
  `Mcp-Session-Id` (sessões compartilhadas entre workers, vinculadas ao principal autenticado),
  confere `MCP-Protocol-Version` e `Origin`, responde em JSON ou event stream conforme o
  `Accept`, e atende o stream de escuta via `GET` e o `DELETE` — e, com `stateless: true`,
  clientes stateless sem sessão. O contexto de cada chamada é o `Request`. Veja
  **[MCP via HTTP](/manual/WPI/HTTP/HTTP_Server_CLI/MCP/overview/)**.
- **stdio** — `Bootgly\CLI\MCP`, para um servidor que o cliente MCP inicia como processo filho:
  uma mensagem por linha no stdin, uma resposta por linha no stdout, todo o resto no stderr.
  Veja **[MCP via stdio](/manual/CLI/MCP/overview/)**.

O outro lado — chamar as tools de outro servidor MCP a partir da sua aplicação, por qualquer um
dos transportes — é o **[cliente MCP](/manual/API/RPC/MCP_Client/overview/)**, via
**[HTTP](/manual/WPI/HTTP/HTTP_Client_CLI/MCP/overview/)** ou **[stdio](/manual/CLI/MCP/Client/overview/)**.

## O que fica de fora

A classe é só o núcleo do protocolo. A aplicação, ou o transporte em volta dela, cuida de:

- **O transporte.** Streamable HTTP ou stdio: ler mensagens, escrever respostas e as regras do
  próprio transporte (ids de sessão, conferência de `Origin`, streams) — os
  **[transportes](#transportes)** acima fazem isso. `handle()` retorna `null` quando nada é
  devido — um transporte HTTP responde `202`, o stdio não escreve nada.
- **Sessões.** O servidor não guarda estado por cliente; passe a sessão do transporte como o
  contexto, e deixe o `Initializer` guardar a revisão nela (só revisões com sessão).
- **Autenticação e autorização.** Confira quem está chamando antes de o payload chegar a
  `handle()`, passe essa identidade como o contexto, e decida dentro do `Lister` e do `Caller`
  quais tools esse chamador pode ver e executar.

Como não guarda estado por cliente, uma instância pode servir todos os clientes de um worker.

## Referência

### MCP

```php
public function __construct (
   string $name,
   string $version,
   Closure $Lister,
   Closure $Caller,
   null|string $instructions = null,
   null|Closure $Resources = null,
   null|Closure $Templates = null,
   null|Closure $Reader = null,
   null|Closure $Prompts = null,
   null|Closure $Prompter = null,
   null|Closure $Initializer = null,
   null|Closure $Reporter = null,
   int $batch = 100,
   bool $stateless = false,
   int $TTL = 0,
   string $scope = 'private',
   array $Extensions = []
)
```

Cria o servidor e o dispatcher `JSON` dele. `$name` e `$version` são enviados como `serverInfo`;
`$instructions`, quando dado, como `instructions`. As closures — cada uma recebe o `$context` da
chamada como o último argumento, e pode deixá-lo de fora:

| Closure | Formato | Responde |
|---|---|---|
| `Lister` | `fn (mixed $context): array` | As tools, cada uma `['name' => …, 'description' => …, 'inputSchema' => …]`; enviadas como `tools`. |
| `Caller` | `fn (string $name, array $arguments, mixed $context): mixed` | O resultado do `tools/call` (`content`, `isError`). |
| `Resources` | `fn (mixed $context): array` | Os resources (`uri`, `name`, …); enviados como `resources`. Precisa do `Reader`. |
| `Templates` | `fn (mixed $context): array` | Os templates de resource (`uriTemplate`, …); enviados como `resourceTemplates`. |
| `Reader` | `fn (string $URI, mixed $context): array` | O conteúdo de um resource; enviado como `contents`. Precisa de `Resources`. |
| `Prompts` | `fn (mixed $context): array` | Os prompts (`name`, `arguments`, …); enviados como `prompts`. Precisa do `Prompter`. |
| `Prompter` | `fn (string $name, array $arguments, mixed $context): mixed` | O resultado do `prompts/get` (`messages`, …). Precisa de `Prompts`. |
| `Initializer` | `fn (string $revision, array $params, mixed $context): void` | Avisado da revisão acordada e dos params do cliente no `initialize`, para guardar na sessão que recebe. |

`$Reporter` e `$batch` são passados ao dispatcher `JSON` sem mudança — o Reporter é chamado como
`fn (Throwable $Throwable, array $request, mixed $context): void` e não deve lançar; um `$batch`
negativo lança `InvalidArgumentException`. `$stateless` liga a revisão stateless
(`MCP::STATELESS`); `$TTL` (milissegundos) e `$scope` (`private` ou `public`) são o
`ttlMs`/`cacheScope` dos resultados cacheáveis dela — um `$TTL` negativo ou outro scope lança
`InvalidArgumentException`. Num request stateless, uma closure que declara mais um parâmetro depois
do formato dela (sem tipo, `array`, `mixed`, `null|array`) recebe ali o `_meta` do request.
`$Extensions` é uma lista de `MCP\Extension` — os métodos delas juntados aos do servidor,
anunciadas em `capabilities.extensions` (veja **[Extensões do protocolo](#extensões-do-protocolo)**);
um nome de método reservado ou `rpc.`, uma chave ou método dado duas vezes, prefixos que se
sobrepõem ou um elemento que não é `Extension` lança `InvalidArgumentException`.

```php
public function handle (string $payload, mixed $context = null): null|string
```

Responde um payload MCP raw (JSON-RPC 2.0). `$context` é o que pertence a esta chamada — a sessão
do cliente, a identidade dele — e é entregue a toda closure da aplicação e ao Reporter; nada dele
é guardado. Retorna a resposta JSON, ou `null` quando só chegaram notificações. Um resultado `[]`
ou `null` é enviado como `{}`; um batch que leva `initialize` responde um único Invalid Request e
não executa nenhum método. Com `stateless` ligado, um request cujo `params._meta` tem
`io.modelcontextprotocol/protocolVersion` é respondido sem estado — conferido, normalizado e
recusado dentro de um batch.

```php
public static function negotiate (mixed $requested): string
```

Retorna a revisão a falar para o `protocolVersion` que um cliente enviou: a mesma quando ela está
em `MCP::VERSIONS`, a mais nova caso contrário.

```php
public const array VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
```

As revisões com sessão que este servidor fala (abertas pelo `initialize`), da mais nova para a
mais antiga.

```php
public const array STATELESS = ['2026-07-28'];
```

As revisões stateless que este servidor fala quando `stateless` está ligado, da mais nova para a
mais antiga — o que o `server/discover` lista como `supportedVersions` e o `-32022` como
`supported`.

```php
public const array BATCHES = ['2025-03-26', '2024-11-05'];
```

As revisões de sessão que ainda definem batches JSON-RPC: um transporte recusa um batch numa sessão
que acordou qualquer outra revisão (`-32600 Invalid Request`, o batch inteiro).

```php
public const int RESOURCE_NOT_FOUND = -32002;
```

O código de erro do MCP para uma URI de resource desconhecida, para o `Reader` lançar em um
`JSON\Fault`. Um request stateless o recebe como `-32602`.

```php
public const int HEADER_MISMATCH = -32020;
```

O código de erro do MCP para um header HTTP que discorda do corpo do request.

```php
public const int MISSING_CAPABILITY = -32021;
```

O código de erro do MCP para um request que precisa de uma capability que o cliente não declarou no
`_meta` dele — lance-o em um `JSON\Fault` com `['requiredCapabilities' => […]]` como dados.

```php
public const int UNSUPPORTED_VERSION = -32022;
```

O código de erro do MCP para uma revisão stateless que este servidor não fala; o próprio servidor o
lança, com `supported` e `requested` como dados.

```php
public private(set) string $name;
```

O nome do servidor, enviado como `serverInfo.name`.

```php
public private(set) string $version;
```

A versão do servidor, enviada como `serverInfo.version`.

```php
public private(set) null|string $instructions;
```

As instruções enviadas no `initialize` e no `server/discover`, ou `null` quando nenhuma foi dada.

```php
public private(set) bool $stateless;
```

Se a revisão stateless é servida ao lado das com sessão.

```php
public private(set) int $TTL;
```

O `ttlMs` dos resultados cacheáveis stateless, em milissegundos.

```php
public private(set) string $scope;
```

O `cacheScope` dos resultados cacheáveis stateless: `private` ou `public`.

```php
public private(set) JSON $JSON;
```

O dispatcher JSON-RPC em que os métodos do protocolo são registrados, para introspecção — por
exemplo, `$MCP->JSON->batch` é o limite de batch. Responda payloads pelo `$MCP->handle()`, nunca
pelo `$MCP->JSON->handle()`: só o primeiro recusa o que o MCP proíbe, como `initialize` dentro de
um batch.

### Extension

`Bootgly\API\RPC\MCP\Extension` — uma extensão do protocolo, entregue ao `RPC\MCP` em
`Extensions:`. A classe não é final: uma extensão pronta (`Skills`) a estende e entrega os métodos
dela a este construtor.

```php
public function __construct (
   string $key,
   array $settings = [],
   array $Methods = [],
   bool $legacy = false,
   array $prefixes = [],
   null|Closure $Reader = null,
   array $types = [],
   int $TTL = 0,
   string $scope = 'private'
)
```

Descreve a extensão. `$key` é a chave de capability, `{prefix}/{name}` (rótulos separados por
ponto, uma barra, um nome: `io.modelcontextprotocol/skills`); `$settings` o objeto anunciado sob
ela (`[]` é enviado como `{}`); `$Methods` os métodos por nome, cada um
`fn (array $params, mixed $context): mixed`, mais o `_meta` stateless quando declarado; `$legacy`
atende também as revisões com sessão; `$prefixes` os prefixos de URI que ela possui, lidos pelo
`$Reader` (`fn (string $URI, mixed $context): array|false`) — um exige o outro; `$types` os tipos
de resultado que ela acrescenta; `$TTL` e `$scope` o `ttlMs` e o `cacheScope` das respostas de
`resources/read` que ela dá. Lança `InvalidArgumentException` para uma chave malformada, settings
que são uma lista não vazia, um método que não é `Closure` sob um nome não vazio, prefixos sem
Reader (ou o contrário), um prefixo ou tipo vazio, um `$TTL` negativo ou um scope diferente de
`private` e `public`.

```php
public private(set) string $key;
```

A chave de capability.

```php
public private(set) array $settings;
```

Os settings anunciados sob a chave.

```php
public private(set) bool $legacy;
```

Se clientes com sessão também são atendidos (e o `initialize` anuncia a extensão).

```php
public private(set) array $types;
```

Os tipos de resultado que a extensão acrescenta ao lado de `complete` e `input_required`.

```php
public private(set) int $TTL;
```

O `ttlMs` das respostas de `resources/read` que a extensão dá, em milissegundos.

```php
public private(set) string $scope;
```

O `cacheScope` dessas respostas: `private` ou `public`.

```php
public private(set) array $Methods;
```

Os métodos, por nome.

```php
public private(set) array $prefixes;
```

Os prefixos de URI cujos resources só esta extensão responde — esquema e authority comparados sem
diferenciar maiúsculas, o resto exatamente.

```php
public private(set) null|Closure $Reader;
```

Lê um resource sob um prefixo possuído: o conteúdo, ou `false` para um que ela não serve.

### Skills

`Bootgly\API\RPC\MCP\Skills` — a extensão Agent Skills (`io.modelcontextprotocol/skills`), só da
revisão stateless, dona de `skill://`. Final; estende `Extension`.

```php
public function __construct (
   string $root,
   bool $directoryRead = false,
   int $TTL = 0,
   string $scope = 'private',
   null|Closure $Authorizer = null,
   null|Closure $Reporter = null
)
```

Serve as skills sob `$root`, um subdiretório cada. `$directoryRead` acrescenta
`resources/directory/read` (anunciado como o setting `directoryRead`); `$TTL` e `$scope` são o
`ttlMs` e o `cacheScope` de toda resposta; `$Authorizer`
(`fn (string $name, mixed $context): bool`) decide quais skills uma chamada pode ver; `$Reporter`
(`fn (Throwable $Throwable, array $request, mixed $context): void`) fica sabendo por que uma skill
ficou de fora e, uma vez, que um percurso não consegue voltar ao diretório de trabalho do worker
(o worker fica em `/`, ou na raiz das skills sob `open_basedir`). Lança `InvalidArgumentException`
para uma raiz que não é diretório, um Authorizer com o scope `public`, um `$TTL` negativo ou outro
scope. Lança `RuntimeException` num build thread-safe (ZTS) do PHP, que resolve caminhos relativos
por conta própria e onde nenhum percurso poderia ser ancorado aos seus diretórios.

```php
public private(set) string $root;
```

O caminho real do diretório de skills.

```php
public private(set) bool $directoryRead;
```

Se o `resources/directory/read` é servido.

### Métodos respondidos

| Método | Presente | Resultado |
|---|---|---|
| `server/discover` | `stateless` ligado; só requests stateless | `supportedVersions`, `capabilities`, `instructions` |
| `initialize` | sempre; só requests com sessão | `protocolVersion`, `capabilities`, `serverInfo`, `instructions` |
| `notifications/initialized` | sempre; só requests com sessão | nada (notificação) |
| `notifications/cancelled` | sempre | nada (notificação) |
| `ping` | sempre; só requests com sessão | `{}` |
| `tools/list` | sempre | `tools` |
| `tools/call` | sempre | o resultado do `Caller` |
| `resources/list` | `Resources` e `Reader`, ou uma extensão que possui prefixos | `resources` (vazio sem os da aplicação) |
| `resources/templates/list` | `Resources` e `Reader`, ou uma extensão que possui prefixos | `resourceTemplates` (vazio sem os da aplicação) |
| `resources/read` | `Resources` e `Reader`, ou uma extensão que possui prefixos | `contents` |
| `prompts/list` | `Prompts` e `Prompter` | `prompts` |
| `prompts/get` | `Prompts` e `Prompter` | o resultado do `Prompter` |
| o método de uma extensão | a extensão dele; só requests stateless, a menos que `legacy` | o resultado do método |
| `skills/list`, `skills/get` | `Skills` | `skills`, `nextCursor` · `skill` |
| `resources/directory/read` | `Skills` com `directoryRead` | `resources`, `nextCursor` |

Um request stateless recebe cada resultado com o seu `resultType` e o servidor no `_meta`, e os
cacheáveis com `ttlMs` e `cacheScope`.
