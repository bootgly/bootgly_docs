# JSON

`Bootgly\ABI\Data\JSON` é o conjunto sem dependências do Bootgly para canonicalização JSON e
merge patch. Reúne duas RFCs da IETF sob uma fachada enxuta — serialização canônica **RFC 8785
(JCS)** (`JSON::encode()` / `Canonical::encode()`) e **RFC 7396** JSON Merge Patch
(`JSON::apply()` / `JSON::diff()`, `Merge::apply()` / `Merge::diff()`) — sem exigir nenhuma
extensão opcional do PHP (`ext-mbstring` e `ext-iconv` não são necessárias).

## Codificar JSON canônico (RFC 8785 / JCS)

`JSON::encode()` produz uma única sequência determinística de bytes JSON UTF-8 para assinaturas
criptográficas, hashing de conteúdo, chaves de deduplicação e verificação entre linguagens:

```php
use Bootgly\ABI\Data\JSON;

$bytes = JSON::encode([
   'z' => -0.0,
   'a' => 1e21,
   'url' => 'https://example.com/a/b',
   'emoji' => '😀',
]);
// {"a":1e+21,"emoji":"😀","url":"https://example.com/a/b","z":0}
```

Regras de formatação garantidas por `Canonical::encode()`:

- **Ordenação de chaves por unidades de código UTF-16 (RFC 8785 §3.2.3):** As chaves de objeto
  são ordenadas pela ordem de code units UTF-16, não por bytes UTF-8 — caracteres do plano
  suplementar (`U+10000`–`U+10FFFF`) ordenam antes da faixa alta do BMP (`U+E000`–`U+FFFF`).
- **Formatação ECMAScript `Number::toString` (RFC 8785 §3.2.2.3):** `-0.0` serializa como `0`,
  floats finitos usam os dígitos decimais IEEE-754 mais curtos com ida-e-volta exata em decimal
  fixo no intervalo `[1e-6, 1e21)` e notação científica com `e` minúsculo e `+` explícito fora
  desse intervalo. `NAN`, `INF` e `-INF` lançam `ValueError`.
- **Strings UTF-8 estritas (RFC 8785 §3.2.2.2):** Sequências UTF-8 inválidas e surrogates UTF-16
  isolados lançam `ValueError`. Controles C0 (`U+0000`–`U+001F`), `"` e `\` recebem escape
  (escapes curtos `\b`, `\t`, `\n`, `\f`, `\r` ou `\u00xx` minúsculo); `/`, `U+2028`, `U+2029` e
  todo outro UTF-8 não-ASCII válido passam sem escape.
- **Mapeamento de contêineres e objetos PHP:**
  - `[]` vazio codifica como `[]`; listas não vazias codificam como `[...]`; arrays associativos
    codificam como `{...}`.
  - `stdClass` exato (`new stdClass` / `(object) []`) sempre codifica como `{...}` e recusa nomes
    de propriedade iniciados em `\0` (evitando diferenciais com o `json_encode()` do PHP, que
    descarta propriedades com prefixo NUL).
  - Valores `JsonSerializable` são desenrolados recursivamente com detecção de ciclos e limite de
    profundidade raiz-folha (`$depth`).
  - Casos de `BackedEnum` codificam seu valor escalar `int` ou `string`.
  - Outros objetos (incluindo subclasses de `stdClass` e enums unitários), closures e resources
    lançam `ValueError`.

> [!IMPORTANT]
> **Inteiros de 64 bits e interoperabilidade IEEE-754 (RFC 8785 / I-JSON RFC 7493):** Valores
> `int` do PHP codificam literalmente em toda a faixa de 64 bits (`PHP_INT_MIN`..`PHP_INT_MAX`)
> para não perder precisão. Ao gerar assinaturas ou hashes verificados por implementações JCS
> baseadas em IEEE-754/JavaScript, passe inteiros fora de
> `[-9007199254740991, 9007199254740991]` (`±(2^53 - 1)`) como strings.

> [!NOTE]
> **`serialize_precision` travado:** A formatação IEEE-754 mais curta com ida-e-volta exige
> `serialize_precision = -1`. `Canonical::encode()` ajusta e restaura a configuração em cada
> chamada e falha fechado com `RuntimeException` ao codificar um `float` finito não zero quando a
> diretiva INI está travada em outro valor. Payloads sem floats continuam funcionando normalmente.

## Aplicar e calcular Merge Patches (RFC 7396)

`JSON::apply()` aplica um patch RFC 7396 a um valor alvo, e `JSON::diff()` calcula um patch
mínimo que transforma `$target` em `$result`. Ambos funcionam nas duas representações JSON
nativas do PHP:

### Modo array associativo

```php
use Bootgly\ABI\Data\JSON;

$target = [
   'title' => 'Goodbye!',
   'author' => [
      'givenName' => 'John',
      'familyName' => 'Doe',
   ],
   'tags' => ['example', 'sample'],
   'content' => 'This will be unchanged',
];

$patch = [
   'title' => 'Hello!',
   'phoneNumber' => '+01-123-456-7890',
   'author' => ['familyName' => null],
   'tags' => ['example'],
];

$merged = JSON::apply($target, $patch);
// [
//    'title' => 'Hello!',
//    'author' => ['givenName' => 'John'],
//    'tags' => ['example'],
//    'content' => 'This will be unchanged',
//    'phoneNumber' => '+01-123-456-7890',
// ]

$minimal = JSON::diff($target, $merged);
// Mesmo patch mínimo: chaves removidas viram null, subárvores inalteradas são omitidas,
// listas alteradas são emitidas por inteiro.
```

No modo array puro, arrays associativos não-lista e `[]` vazio contam como objetos JSON (pois
arrays PHP não distinguem `{}` de `[]`), listas não vazias são substituídas integralmente e
chaves iniciadas em `\0` continuam válidas.

### Modo stdClass exato

Sempre que uma das entradas for um `stdClass` exato, o modo estrito de `stdClass` é ativado
automaticamente:

```php
use Bootgly\ABI\Data\JSON;

$target = json_decode('{"meta":{},"items":[1,2],"drop":true}');
$patch = json_decode('{"meta":{"v":2},"items":[],"drop":null}');

$merged = JSON::apply($target, $patch);
// $merged->meta é stdClass { v: 2 }
// $merged->items é [] (array JSON vazio — nunca confundido com {})
// $merged->drop foi removido
// $target e $patch nunca são mutados in-place
```

- `stdClass` exato sempre representa um objeto JSON (preservando `{}` sem ambiguidade), e `[]`
  sempre representa um array JSON vazio.
- Nomes de propriedade iniciados em `\0` em `stdClass` lançam `ValueError` (acompanhando o
  `JSON_ERROR_INVALID_PROPERTY_NAME` de `json_decode(..., false)`).
- `apply()` aloca cada caminho de objeto modificado sem mutar `$target` ou `$patch` in-place.
  Subárvores `stdClass` intactas de `$target` e elementos de listas substituídas são
  estruturalmente compartilhados; as guardas de profundidade, ciclo e prefixo `\0` aplicam-se aos
  caminhos de objeto percorridos e aos valores de substituição de `$patch` (chame
  `Canonical::encode()` se precisar validar integralmente subárvores intactas).

> [!NOTE]
> **Semântica de `null` na RFC 7396:** Em um JSON Merge Patch, `null` como valor de membro de
> objeto significa sempre "remover chave" — a RFC 7396 não consegue distinguir definir uma chave
> como `null` de removê-la. `Merge::diff()` omite membros `null` inalterados (preservando-os em
> `apply()`), enquanto membros adicionados ou alterados para `null` emitem `null` (interpretado
> como remoção por `apply()`).

## Referência

### JSON

`Bootgly\ABI\Data\JSON` é a fachada de conveniência que delega diretamente para `JSON\Canonical`
e `JSON\Merge`.

```php
public static function encode (mixed $value, int $depth = 512): string
```

Delega para `Canonical::encode($value, $depth)`. Codifica `$value` em bytes JSON UTF-8 canônicos
segundo a RFC 8785 (JCS). Lança `ValueError` se `$depth < 1`, profundidade excedida, referência
circular, `NAN`/`INF`, UTF-8 inválido, propriedade `stdClass` iniciada em `\0` ou tipo não
suportado; lança `RuntimeException` ao codificar um `float` finito não zero com
`serialize_precision` travado em valor diferente de `-1`.

```php
public static function apply (mixed $target, mixed $patch, int $depth = 512): mixed
```

Delega para `Merge::apply($target, $patch, $depth)`. Aplica um JSON Merge Patch RFC 7396 sobre
`$target` sem mutar `$target` nem `$patch` in-place. Lança `ValueError` se `$depth < 1`,
profundidade excedida, referência circular em `stdClass` ou propriedade `stdClass` iniciada em
`\0`.

```php
public static function diff (mixed $target, mixed $result, int $depth = 512): mixed
```

Delega para `Merge::diff($target, $result, $depth)`. Calcula um JSON Merge Patch RFC 7396 mínimo
que transforma `$target` em `$result`, preservando o formato de objeto de `$result` (`stdClass`
vs `array`). Lança `ValueError` se `$depth < 1`, profundidade excedida, referência circular em
`stdClass` ou propriedade `stdClass` iniciada em `\0`.

### JSON\Canonical

`Bootgly\ABI\Data\JSON\Canonical` implementa o JSON Canonicalization Scheme (JCS, RFC 8785).

```php
public static function encode (mixed $value, int $depth = 512): string
```

Serializa `null`, `bool`, `int`, `float`, `string`, `array`, `stdClass` exato,
`JsonSerializable` ou `BackedEnum` em bytes JSON UTF-8 canônicos com ordenação de chaves por
unidades de código UTF-16 e formatação de floats ECMAScript `Number::toString`. `$depth` (`>= 1`)
limita tanto a profundidade de contêineres quanto o desenrolamento raiz-folha de
`JsonSerializable`.

### JSON\Merge

`Bootgly\ABI\Data\JSON\Merge` implementa aplicação e diff mínimo de JSON Merge Patch (RFC 7396).

```php
public static function apply (mixed $target, mixed $patch, int $depth = 512): mixed
```

Aplica `$patch` em `$target`. Patches não-objeto substituem `$target` por inteiro; patches objeto
mesclam recursivamente, removendo chaves com valor `null` e substituindo listas por inteiro.
Ativa automaticamente o modo `stdClass` estrito quando qualquer entrada é um `stdClass` exato.

```php
public static function diff (mixed $target, mixed $result, int $depth = 512): mixed
```

Calcula o merge patch RFC 7396 mínimo de `$target` para `$result`. Emite `null` para chaves
removidas, omite subárvores inalteradas (independentemente da ordem das chaves ou de instâncias
`stdClass` distintas) e emite listas adicionadas ou alteradas por inteiro.

## Próximas referências

- **[Validation](/guide/validation/overview/#validação-com-json-schema-draft-2020-12)** — usa `JSON\Canonical` para igualdade `O(N)` em `uniqueItems`, `const` e `enum`.
- **[Protobuf](/manual/ABI/Data/Protobuf/overview/)** — codec binário proto3 em PHP puro e compilador `.proto` em `ABI\Data`.
