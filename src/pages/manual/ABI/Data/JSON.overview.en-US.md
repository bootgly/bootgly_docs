# JSON

`Bootgly\ABI\Data\JSON` is Bootgly's dependency-free JSON canonicalization and merge-patch
toolkit. It bundles two IETF RFCs behind one compact facade — **RFC 8785 (JCS)** canonical
serialization (`JSON::encode()` / `Canonical::encode()`) and **RFC 7396** JSON Merge Patch
(`JSON::apply()` / `JSON::diff()`, `Merge::apply()` / `Merge::diff()`) — with zero optional PHP
extensions required (`ext-mbstring` and `ext-iconv` are not needed).

## Encode canonical JSON (RFC 8785 / JCS)

`JSON::encode()` produces a single deterministic UTF-8 JSON byte sequence for cryptographic
signatures, content-addressed hashes, deduplication keys, and cross-language verification:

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

Key formatting rules guaranteed by `Canonical::encode()`:

- **UTF-16 code unit key sorting (RFC 8785 §3.2.3):** Object keys are sorted by UTF-16 code unit
  order, not UTF-8 byte order — supplementary-plane characters (`U+10000`–`U+10FFFF`) sort before
  high BMP code points (`U+E000`–`U+FFFF`).
- **ECMAScript `Number::toString` formatting (RFC 8785 §3.2.2.3):** `-0.0` serializes as `0`,
  finite floats use shortest round-trip IEEE-754 decimal digits in fixed decimal over
  `[1e-6, 1e21)` and scientific notation with lowercase `e` and explicit `+` outside that range.
  `NAN`, `INF`, and `-INF` throw `ValueError`.
- **Strict UTF-8 strings (RFC 8785 §3.2.2.2):** Invalid UTF-8 sequences and lone UTF-16
  surrogates throw `ValueError`. C0 controls (`U+0000`–`U+001F`), `"`, and `\` are escaped
  (using short escapes `\b`, `\t`, `\n`, `\f`, `\r` or lowercase `\u00xx`); `/`, `U+2028`,
  `U+2029`, and all other valid non-ASCII UTF-8 pass through unescaped.
- **PHP container and object mapping:**
  - Empty PHP `[]` encodes as `[]`; non-empty lists encode as `[...]`; associative arrays encode
    as `{...}`.
  - Exact `stdClass` (`new stdClass` / `(object) []`) always encodes as `{...}` and rejects
    property names starting with `\0` (preventing differentials with PHP's `json_encode()`, which
    drops mangled property names).
  - `JsonSerializable` values unwrap recursively under both cycle detection and a root-to-leaf
    depth guard (`$depth`).
  - `BackedEnum` cases encode as their backing `int` or `string` value.
  - Arbitrary objects (including `stdClass` subclasses and unit enums), closures, and resources
    throw `ValueError`.

> [!IMPORTANT]
> **64-bit integers and IEEE-754 interoperability (RFC 8785 / I-JSON RFC 7493):** PHP `int`
> values encode verbatim across the full 64-bit range (`PHP_INT_MIN`..`PHP_INT_MAX`) so native
> 64-bit values never lose precision. When generating signatures or hashes verified by
> JavaScript/IEEE-754 JCS implementations, pass integers outside
> `[-9007199254740991, 9007199254740991]` (`±(2^53 - 1)`) as strings.

> [!NOTE]
> **Locked `serialize_precision`:** Shortest round-trip IEEE-754 formatting requires
> `serialize_precision = -1`. `Canonical::encode()` sets and restores it around each call and
> fails closed with `RuntimeException` if an encoding encounters a finite non-zero `float` while
> the INI setting is locked to another value. Float-free payloads continue to work regardless of
> `serialize_precision`.

## Apply and compute Merge Patches (RFC 7396)

`JSON::apply()` merges an RFC 7396 patch into a target value, and `JSON::diff()` computes a
minimal patch that turns `$target` into `$result`. Both work seamlessly in PHP's two native JSON
representations:

### Associative-array mode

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
// Same minimal patch: removed keys become null, unchanged subtrees are omitted,
// changed lists emit whole.
```

In pure array mode, non-list associative arrays and empty `[]` count as JSON objects (because PHP
arrays cannot distinguish `{}` from `[]`), non-empty lists replace whole, and leading-`\0` array
keys remain valid.

### Exact stdClass mode

When either input is an exact `stdClass`, strict `stdClass` mode activates automatically:

```php
use Bootgly\ABI\Data\JSON;

$target = json_decode('{"meta":{},"items":[1,2],"drop":true}');
$patch = json_decode('{"meta":{"v":2},"items":[],"drop":null}');

$merged = JSON::apply($target, $patch);
// $merged->meta is stdClass { v: 2 }
// $merged->items is [] (empty JSON array — never confused with {})
// $merged->drop is removed
// $target and $patch are never mutated in-place
```

- Exact `stdClass` always represents a JSON object (preserving `{}` unambiguously), and PHP `[]`
  always represents an empty JSON array.
- Property names starting with `\0` on `stdClass` throw `ValueError` (matching PHP's
  `json_decode(..., false)` `JSON_ERROR_INVALID_PROPERTY_NAME`).
- `apply()` allocates every modified object path fresh so caller `$target` and `$patch` objects
  are never mutated in-place. Untouched `$target` `stdClass` subtrees and replacement list
  elements are structurally shared with the inputs; depth, cycle, and leading-`\0` guards apply
  to traversed object paths and replacement `$patch` values (call `Canonical::encode()` if
  full-document validation of untouched subtrees is required).

> [!NOTE]
> **RFC 7396 `null` semantics:** In a JSON Merge Patch, `null` as an object member value always
> means "delete key" — RFC 7396 cannot represent setting a key to an explicit `null`.
> `Merge::diff()` omits unchanged `null` members (so `apply()` preserves them), while newly added
> or changed-to-`null` members emit `null` (which `apply()` interprets as deletion).

## Reference

### JSON

`Bootgly\ABI\Data\JSON` is the convenience facade delegating directly to `JSON\Canonical` and
`JSON\Merge`.

```php
public static function encode (mixed $value, int $depth = 512): string
```

Delegates to `Canonical::encode($value, $depth)`. Encodes `$value` into deterministic RFC 8785
(JCS) UTF-8 JSON bytes. Throws `ValueError` on `$depth < 1`, exceeded depth, circular references,
`NAN`/`INF`, invalid UTF-8, leading-`\0` `stdClass` property names, or unsupported types; throws
`RuntimeException` when encoding a finite non-zero `float` while `serialize_precision` is locked
to a value other than `-1`.

```php
public static function apply (mixed $target, mixed $patch, int $depth = 512): mixed
```

Delegates to `Merge::apply($target, $patch, $depth)`. Applies an RFC 7396 JSON Merge Patch to
`$target` without mutating `$target` or `$patch` in-place. Throws `ValueError` on `$depth < 1`,
exceeded depth, circular `stdClass` references, or leading-`\0` `stdClass` property names.

```php
public static function diff (mixed $target, mixed $result, int $depth = 512): mixed
```

Delegates to `Merge::diff($target, $result, $depth)`. Computes a minimal RFC 7396 JSON Merge
Patch transforming `$target` into `$result`, preserving `$result`'s object shape (`stdClass` vs
`array`). Throws `ValueError` on `$depth < 1`, exceeded depth, circular `stdClass` references, or
leading-`\0` `stdClass` property names.

### JSON\Canonical

`Bootgly\ABI\Data\JSON\Canonical` implements RFC 8785 JSON Canonicalization Scheme (JCS).

```php
public static function encode (mixed $value, int $depth = 512): string
```

Serializes `null`, `bool`, `int`, `float`, `string`, `array`, exact `stdClass`,
`JsonSerializable`, or `BackedEnum` into canonical UTF-8 JSON bytes with UTF-16 code unit key
sorting and ECMAScript `Number::toString` float formatting. `$depth` (`>= 1`) caps both container
nesting depth and root-to-leaf `JsonSerializable` unwrapping depth.

### JSON\Merge

`Bootgly\ABI\Data\JSON\Merge` implements RFC 7396 JSON Merge Patch apply and minimal diff.

```php
public static function apply (mixed $target, mixed $patch, int $depth = 512): mixed
```

Applies `$patch` onto `$target`. Non-object patches replace `$target` whole; object patches merge
recursively, removing keys set to `null` and replacing lists whole. Automatically switches to
strict `stdClass` mode whenever either input is an exact `stdClass`.

```php
public static function diff (mixed $target, mixed $result, int $depth = 512): mixed
```

Computes the minimal RFC 7396 merge patch from `$target` to `$result`. Emits `null` for removed
keys, omits unchanged subtrees (order-independently across object keys and distinct `stdClass`
instances), and emits added or changed lists whole.

## Next references

- **[Validation](/guide/validation/overview/#json-schema-draft-2020-12-validation)** — uses `JSON\Canonical` for `O(N)` `uniqueItems`, `const`, and `enum` equality.
- **[Protobuf](/manual/ABI/Data/Protobuf/overview/)** — pure-PHP proto3 binary wire codec and `.proto` compiler in `ABI\Data`.
