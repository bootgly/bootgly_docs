# Validation

`Bootgly\ADI\Validation` valida qualquer array associativo com objetos de regra componíveis — as mesmas regras verificam o corpo de uma requisição HTTP, o input de um comando CLI, o payload de um job de fila ou uma linha de seeder. Ela vive na camada ADI, então toda camada superior (API, CLI, WPI) pode usá-la.

## Validando dados

Construa uma `Validation` com um array `source` e um mapa de `rules` por campo. A validação roda imediatamente — leia `valid` e `errors` logo em seguida:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Required;

$Validation = new Validation(
   source: [
      'email' => 'user@example.com',
      'age'   => '18',
   ],
   rules: [
      'email' => [new Required, new Email],
      'age'   => [new Required, new Integer, new Minimum(18), new Maximum(120)],
   ]
);

$Validation->valid;  // true | false
$Validation->errors; // ['email' => ['email must be a valid email address.'], ...]
```

Os erros acumulam como `array<field, array<string>>` — uma mensagem por regra que falhou, então um único campo pode carregar várias mensagens.

## Em um comando ou script CLI

Nada de HTTP é necessário — valide qualquer array que você tiver:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\In;
use Bootgly\ADI\Validators\Required;
use Bootgly\ADI\Validators\URL;

$Validation = new Validation(
   source: [
      'name'   => $arguments[0] ?? null,
      'mode'   => $options['mode'] ?? null,
      'origin' => $options['origin'] ?? null,
   ],
   rules: [
      'name'   => [new Required],
      'mode'   => [new In(['daemon', 'foreground'])],
      'origin' => [new URL],
   ]
);

if ($Validation->valid === false) {
   foreach ($Validation->errors as $field => $messages) {
      echo "- {$messages[0]}\n";
   }
   exit(1);
}
```

## Em um seeder ou job

Proteja os dados antes de chegarem ao banco ou ao worker:

```php
use RuntimeException;

use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Date;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Required;

foreach ($rows as $index => $row) {
   $Validation = new Validation(
      source: $row,
      rules: [
         'email'      => [new Required, new Email],
         'created_at' => [new Date('Y-m-d H:i:s')],
      ]
   );

   if ($Validation->valid === false) {
      throw new RuntimeException("Seed row #{$index} is invalid.");
   }
}
```

## Payloads aninhados

Um body JSON raramente é plano. Aponte uma regra para uma chave aninhada com pontos, e para cada
entrada de uma lista com `*`:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Email;
use Bootgly\ADI\Validators\Integer;
use Bootgly\ADI\Validators\Maximum;
use Bootgly\ADI\Validators\Minimum;
use Bootgly\ADI\Validators\Required;

$Order = new Validation(
   source: [
      'customer' => ['email' => 'ada@example.com'],
      'lines' => [
         ['sku' => 'A-1', 'quantity' => '2'],
         ['sku' => '', 'quantity' => '0'],
      ],
   ],
   rules: [
      'customer.email' => [new Required, new Email],
      'lines' => [new Required, new Maximum(100)],
      'lines.*.sku' => [new Required],
      'lines.*.quantity' => [new Required, new Integer, new Minimum(1)],
   ]
);

$Order->errors;
// [
//    'lines.1.sku' => ['lines.1.sku is required.'],
//    'lines.1.quantity' => ['lines.1.quantity must be at least 1.'],
// ]
```

Os erros nomeiam a entrada exata, então um cliente consegue marcar a linha certa. Dê à lista uma
regra própria (`'lines' => [new Required, …]`): `lines.*.sku` sozinho aceita um `lines` ausente. Um
curinga visita no máximo 1000 entradas por chave de regra por padrão — passe `limit:` para payloads
maiores. Uma chave que contém ponto se escreve `'app\.name'`. Caminhos, containers e o limite estão
detalhados em
**[Caminhos aninhados e curingas](/manual/ADI/Validation/overview/#caminhos-aninhados-e-curingas)**.

## Descrevendo a entrada como JSON Schema

As regras que validam um payload também podem descrevê-lo. O `Validation\Renderer` as transforma em
um documento JSON Schema 2020-12 — o `inputSchema` de uma tool MCP, por exemplo:

```php
use Bootgly\ADI\Validation\Renderer;

$rules = [
   'customer.email' => [new Required, new Email],
   'lines.*.sku' => [new Required],
   'lines.*.quantity' => [new Required, new Integer, new Minimum(1)],
];

$Renderer = new Renderer($rules);

$tool = [
   'name' => 'create_order',
   'description' => 'Create an order',
   'inputSchema' => $Renderer->document,
];

// Regras que o JSON Schema não expressa (Confirmed, uploads, as suas) aparecem aqui:
$Renderer->omissions; // []
```

Valide os argumentos com as mesmas `$rules` quando a chamada chegar: o schema orienta o cliente, a
`Validation` decide. O que cada regra vira, e onde os dois diferem, está em
**[Exporte um JSON Schema](/manual/ADI/Validation/overview/#exporte-um-json-schema)**.

## Validação com JSON Schema Draft 2020-12 :version="v1.7.0";

Quando o contrato já é um documento JSON Schema Draft 2020-12 — inclusive um gerado por
`Validation\Renderer::$document` — valide arrays PHP ou objetos `stdClass` diretamente com
`Bootgly\ADI\Validation\Schema`:

```php
use Bootgly\ADI\Validation\Schema;

$schema = [
   'type' => 'object',
   'required' => ['kind', 'target'],
   'properties' => [
      'kind' => ['enum' => ['http', 'grpc']],
      'target' => ['type' => 'string', 'pattern' => '^https?://[^/]+/api/'],
      'timeout' => ['type' => 'number', 'exclusiveMinimum' => 0, 'multipleOf' => 0.1],
      'port' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 65535],
   ],
   'if' => ['properties' => ['kind' => ['const' => 'grpc']], 'required' => ['kind']],
   'then' => ['required' => ['port']],
   'else' => ['additionalProperties' => false],
];

$issues = Schema::check($schema, [
   'kind' => 'grpc',
   'target' => 'https://api.example.com/api/v1',
   'timeout' => 0.3,
]);
// ['$.port: required'] — retorna [] quando válido
```

Principais recursos e contratos de `ADI\Validation\Schema`:

- **Cobertura Draft 2020-12:** Schemas booleanos (`true`/`false`), `$defs` / `definitions`,
  `$ref` local (`#`, `#/...` com decodificação RFC 6901 e avaliação de irmãos do Draft 2020-12),
  `type` (`integer` aceita `int` e floats finitos de parte fracionária zero como `1.0` / `-0.0`
  conforme §4.2.1), `enum`, `const`, `minLength` / `maxLength` (code points Unicode, sem
  `ext-mbstring`), `pattern` seguro para delimitadores (lida com `/`, `\/`, `~`, `\~`, `\\~`, `#`
  com UTF-8 `/u` e fim estrito `/D` sob cache limitado por worker), `format` (`uuid`, `date` com
  calendário real, `date-time` RFC 3339, `email`, `uri` RFC 3986, `ipv4`, `ipv6`), limites
  numéricos exatos `int`/`float` (`minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`),
  `multipleOf` decimal exato (sem erro de `fmod` em `0.3 / 0.1`), `prefixItems`, `items`,
  `contains` / `minContains` / `maxContains`, `minItems` / `maxItems`, `uniqueItems` em `O(N)`
  (via `ABI\Data\JSON\Canonical`), `properties`, `required`, `additionalProperties`,
  `minProperties` / `maxProperties`, `propertyNames`, `dependentRequired`, `allOf`, `anyOf`,
  `oneOf`, `not` e `if` / `then` / `else`.
- **Contrato fail-closed para palavras-chave desconhecidas:** Qualquer palavra-chave fora do
  conjunto suportado, dos metadados padrão (`$schema`, `$id` apenas na raiz, `$anchor`,
  `$comment`, `title`, `description`, `default`, `examples`, `readOnly`, `writeOnly`,
  `deprecated`) e das extensões `x-*` lança `InvalidArgumentException` antecipadamente — inclusive
  em ramos não visitados, `$defs` ou `$stages`. `$id` embutido fora da raiz, `$vocabulary`,
  destinos `$ref` remotos ou não-schema, regex inválida, `format` desconhecido,
  `multipleOf <= 0`, ciclos de `$ref` e DAGs de schema acima do limite lançam
  `InvalidArgumentException` antecipadamente.
- **Limites contra entradas hostis e regra `{}` vs `[]` no PHP:** `$depth` (padrão `64`) e
  `$limit` (padrão `10_000`) limitam aninhamento, cadeias `$ref`, preparação de schema e nós
  schema×valor visitados; exceder qualquer limite — ou encontrar erro PCRE, UTF-8 inválido ou
  `stdClass` circular/com chave iniciada em NUL — falha fechado e nunca inverte dentro de `not`,
  `if`, `anyOf`, `oneOf` ou `contains`. `stdClass` exato é sempre objeto JSON; `[]` vazio é
  avaliado concretamente como `[]` e `{}` (passada única quando `type` restringe a um deles),
  permitindo validar `json_decode('{}', true)` e `json_decode('[]', true)` com segurança.

### Validação discriminada em dois estágios (stages)

Passe `$stages` para validar o envelope primeiro e depois ramificar conforme um ou mais campos
discriminadores:

```php
use Bootgly\ADI\Validation\Schema;

$envelope = [
   'type' => 'object',
   'required' => ['engineId'],
   'properties' => [
      'engineId' => ['type' => 'string'],
   ],
];

$stages = [
   'engineId' => [
      'remotion' => ['required' => ['compositionId']],
      'ffmpeg' => ['required' => ['filterGraph']],
   ],
];

$issues = Schema::check($envelope, ['engineId' => 'ffmpeg'], stages: $stages);
// ['$.filterGraph: required']
```

Falhas do Estágio 1 retornam imediatamente; o Estágio 2 valida presença e mapeamento do
discriminador e então valida o payload contra cada schema de estágio correspondente.

### Pré-compilando schemas para reúso (Schema::compile)

Quando o mesmo schema (especialmente um schema discriminado em múltiplos estágios) valida vários
payloads entre requisições ou jobs, compile-o uma vez em um objeto reutilizável
`Bootgly\ADI\Validation\Schema\Specification` e passe-o para `Schema::check()` e
`Schema::extract()`:

```php
use Bootgly\ADI\Validation\Schema;

$Spec = Schema::compile($envelope, stages: $stages, depth: 32, limit: 5_000);

// Reutiliza o schema normalizado, tabelas const/enum pré-compiladas e mapas de estágio:
$issues = Schema::check($Spec, ['engineId' => 'ffmpeg', 'filterGraph' => 'scale=1280:720']);
$refs = Schema::extract($Spec, ['engineId' => 'ffmpeg', 'filterGraph' => 'scale=1280:720'], 'x-ref');
```

Não passe `$stages` novamente ao chamar `check()` ou `extract()` com uma `Specification` compilada
— os estágios ficam embutidos em `$Spec` durante `compile()` (passar `$stages` não vazio lança
`InvalidArgumentException`). Valores validados de `const` e `enum` recebem cópia profunda na
compilação; anotações opacas `x-*` e metadados mantêm referências aos objetos do chamador e não
devem ser mutados depois.

### Extrair anotações ativas (Schema::extract)

Percorre os ramos ativos do schema (`properties`, `additionalProperties`, `prefixItems`, `items`,
elementos casados de `contains`, `$ref`/`$defs` locais, `allOf`, ramos casados de `anyOf`/`oneOf`,
o ramo tomado de `if`/`then`/`else` e os `$stages` casados) para coletar anotações customizadas
como `'x-ref'`:

```php
use Bootgly\ADI\Validation\Schema;

$refs = Schema::extract(
   schema: [
      'type' => 'object',
      'properties' => [
         'assetId' => ['type' => 'string', 'x-ref' => 'assets'],
      ],
   ],
   value: ['assetId' => 'asset_42'],
   annotation: 'x-ref',
);
// [['path' => '$.assetId', 'annotation' => 'assets', 'value' => 'asset_42']]
```

As entradas são deduplicadas pelo ponteiro RFC 6901 canônico da instância, evitando colisões em
chaves com `.` ou colchetes.

### Referência de Schema

```php
Bootgly\ADI\Validation\Schema::compile (array|bool|stdClass $schema, array $stages = [], int $depth = 64, int $limit = 10_000): Bootgly\ADI\Validation\Schema\Specification
```

Normaliza e verifica `$schema` e os `$stages` opcionais uma única vez em uma `Specification`
reutilizável contendo as tabelas compiladas e os limites padrão `$depth` / `$limit`. Lança
`InvalidArgumentException` antecipadamente em limites inválidos, palavras-chave desconhecidas,
regex/format inválidos ou erros de `$ref`.

```php
Bootgly\ADI\Validation\Schema::check (array|bool|stdClass|Bootgly\ADI\Validation\Schema\Specification $schema, mixed $value, array $stages = [], null|int $depth = null, null|int $limit = null, string $path = '$'): array
```

Valida `$value` contra `$schema` (schema bruto ou `Specification` pré-compilada) e os schemas
discriminados opcionais `$stages`, retornando `list<string>` de mensagens `"$.path: message"`
(`[]` quando válido). Quando `$schema` é uma `Specification`, `$stages` deve ficar vazio e
`$depth` / `$limit` usam os valores compilados como padrão. Lança `InvalidArgumentException`
antecipadamente em limites inválidos, palavras-chave desconhecidas, regex/format inválidos ou erros
de `$ref`.

```php
Bootgly\ADI\Validation\Schema::extract (array|bool|stdClass|Bootgly\ADI\Validation\Schema\Specification $schema, mixed $value, string $annotation, array $stages = [], null|int $depth = null, null|int $limit = null, string $path = '$'): array
```

Coleta todo nó do payload cujo schema ativo declara `$annotation`, retornando
`list<array{path:string, annotation:mixed, value:mixed}>`. Aceita tanto um schema bruto quanto uma
`Specification` pré-compilada (com `$stages` vazio). Lança `InvalidArgumentException` em
`$annotation` vazio, schema/limites inválidos, falhas PCRE/UTF-8 ou estouro de orçamento.

## Campos opcionais e regras implícitas

Um campo ausente, `null`, `''` ou `[]` é tratado como *em branco*. Campos em branco pulam todas as regras **exceto as implícitas** — `Required` é implícita, então ainda roda e falha. Isso torna campos opcionais naturais:

```php
rules: [
   'website' => [new URL], // only validated when a non-blank value arrives
   'email'   => [new Required, new Email], // Required rejects the blank case
]
```

Os detalhes — o que é e o que não é em branco, e como uma regra sua se torna implícita — estão em **[Valores em branco e regras implícitas](/manual/ADI/Validation/overview/#valores-em-branco-e-regras-implícitas)**.

## Mensagens customizadas

Toda regra aceita um argumento opcional `message` no construtor que substitui a mensagem padrão:

```php
new Required('Name cannot be empty.');
new Regex('/\A.{8,}\z/su', 'Password must be at least 8 characters.');
new URL(message: 'Give me a real URL.');
```

Uma mensagem que você passa é montada como a padrão: ela mantém os placeholders da regra e passa pelos catálogos de tradução — veja **[Mensagens](/manual/ADI/Validation/overview/#mensagens)**.

Verifique o tamanho de um texto (uma senha, um nome) com `Length`, que conta caracteres: `Minimum` e `Maximum` comparam strings numéricas pelo valor e medem as outras strings em bytes — veja [Números, tamanhos e contagens](/manual/ADI/Validators/overview/#números-tamanhos-e-contagens).

## Regras customizadas

Estenda `Bootgly\ADI\Validators` (a base de extensão para regras da aplicação), coloque a mensagem padrão em `$template` e implemente `validate()`:

```php
use Bootgly\ADI\Validators;

$InviteCode = new class extends Validators {
   protected string $template = '{field} must match the demo invite code.';

   /**
    * @param array<string,mixed> $data  Full source array — useful for cross-field rules.
    */
   public function validate (string $field, mixed $value, array $data): bool
   {
      return is_string($value) && $value === 'bootgly';
   }
};
```

A regra passa a se comportar como as built-in: `{field}` vira o nome do campo, e uma `message` passada ao seu construtor substitui o template. Como fazê-la rodar em campos em branco, ler os outros campos da origem ou adicionar placeholders — e por que um override de `format()` perde o argumento `message` e os catálogos de tradução — está em **[Escreva uma regra customizada](/manual/ADI/Validation/overview/#escreva-uma-regra-customizada)**.

## Validando requisições HTTP

Em rotas WPI, conecte as mesmas regras no middleware `Validator` — ele lê uma source do Request e falha fechado com um JSON `422` antes do handler rodar. Veja [Validação de Requisição](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#validação-de-requisição) e [Middlewares → Validator](/manual/WPI/HTTP/HTTP_Server_CLI/Middlewares/overview/#validator).

## Validando uploads

`MIME` decide pelo que um arquivo enviado **é**, não pelo que o cliente diz que ele é. Ele
inspeciona os bytes que o servidor recebeu (a extensão `fileinfo` do PHP) e nunca lê o `type`
do registro — o `Content-Type` da part, que qualquer cliente pode definir como quiser:

```php
use Bootgly\ADI\Validation;
use Bootgly\ADI\Validators\Extension;
use Bootgly\ADI\Validators\MIME;
use Bootgly\ADI\Validators\Size;

$Request->download();

$Validation = new Validation($Request->files, [
   'avatar' => [
      new Size(2 * 1024 * 1024),
      new MIME(['image/jpeg', 'image/png']),
      new Extension(['jpg', 'jpeg', 'png']),
   ],
]);
```

Um script PHP enviado como `avatar.png` com `Content-Type: image/png` falha em `MIME`; um PNG
de verdade enviado como `text/plain` passa. Guarde um upload aceito com
[`store()`](/manual/WPI/HTTP/HTTP_Server_CLI/Request/overview/#persistir-um-upload-store), em um disco que o
servidor web não executa — nunca sob um caminho executável ou servido pela web.

O que cada regra de upload lê e como se comportam um input de arquivo vazio e uma lista `photos[]`
estão em **[Uploads](/manual/ADI/Validators/overview/#uploads)**, e por que identificar o formato
não é varrer malware está em **[MIME](/manual/ADI/Validators/overview/#mime)**.

## Regras built-in

`Bootgly\ADI\Validators` traz 18 regras: `Boolean`, `Confirmed`, `Date`, `Email`, `Extension`, `In`, `Integer`, `Keys`, `Length`, `Maximum`, `MIME`, `Minimum`, `Regex`, `Required`, `Size`, `Text`, `URL` e `UUID`. Os argumentos delas, os valores que cada uma aceita e rejeita, as mensagens padrão e as ressalvas estão em **[Validadores](/manual/ADI/Validators/overview/)**; o motor — `Validation`, a classe base `Condition` e como uma mensagem é montada — tem a Referência dele em **[Validação](/manual/ADI/Validation/overview/#referência)**. Toda mensagem é uma key dos catálogos de tradução do domínio `validation`: **[Mensagens de validação localizadas](/guide/i18n/overview/#mensagens-de-validação-localizadas)** mostra um catálogo `pt-BR` completo.
