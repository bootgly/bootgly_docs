# Zip

`Zip` lê arquivos PKZIP diretamente do disco sem `ext-zip` e sem escrever nada em disco. Ele trata
o diretório central como fonte da verdade, exige contiguidade estrita entre o diretório central e o
EOCD, verifica cabeçalhos locais, campos extras e faixas físicas sem sobreposição de antemão e faz
streaming de cada entrada em passos limitados de descompressão (`4.096` bytes comprimidos por vez),
validando tamanho expandido ao vivo, término do stream e CRC-32.

Todo arquivo inseguro ou malformado termina numa `Bootgly\ABI\IO\Archives\Zip\Refusal` tipada cuja
mensagem nunca cita nomes de entrada não confiáveis.

## Listar e ler entradas pequenas

```php
use Bootgly\ABI\IO\Archives\Zip;
use Bootgly\ABI\IO\Archives\Zip\Refusal;

$Zip = new Zip('/path/to/upload.zip');

try {
   foreach ($Zip->list() as $entry) {
      if ($entry['skipped'] !== null) {
         continue;
      }

      $contents = $Zip->read($entry);
      // Use $entry['path'] and $contents
   }
}
catch (Refusal $Refusal) {
   // Branch on $Refusal->reason ('traversal', 'ratio', 'overlap', 'crc', ...)
}
```

`list()` devolve cada arquivo regular na ordem do diretório central (diretórios são omitidos,
barras invertidas do Windows viram `/` e segmentos `./` iniciais são descartados). Arquivos cuja
extensão em minúsculas não esteja em `$extensions` ainda aparecem na lista com
`'skipped' => 'extension'` para que quem chama possa reportá-los, e `stream()`/`read()` aplicam
tanto `$entry['skipped']` quanto a allowlist `$extensions` desta instância, recusando extensões não
permitidas com `Refusal('extension', ...)`.

## Fazer streaming de entradas grandes com memória limitada

Use `stream()` ao ler arquivos grandes para um sink, hash ou object storage sem manter a entrada
inteira na memória do PHP:

```php
use Bootgly\ABI\IO\Archives\Zip;

$Zip = new Zip('/path/to/bundle.zip');

foreach ($Zip->list() as $entry) {
   if ($entry['skipped'] !== null) {
      continue;
   }

   $Hash = hash_init('sha256');
   $Zip->stream($entry, static function (string $chunk) use ($Hash): void {
      hash_update($Hash, $chunk);
   });

   $digest = hash_final($Hash);
}
```

Uma entrada comprimida com deflate é inflada em no máximo `4.096` bytes comprimidos por chamada a
`inflate_add()` (no máximo ~4 MiB de saída por passo no teto ~1032:1 do DEFLATE). Os tetos de razão
de expansão são verificados de antemão (por entrada e agregados no arquivo inteiro em `list()`, e
de antemão em `stream()`), enquanto cada passo limitado impõe o tamanho declarado da entrada e o
limite `$bytes` ao vivo antes de entregar o bloco ao `$Sink`. `read()` acumula blocos internamente
e lança `Refusal('crc', ...)` sem devolver dados parciais quando o CRC-32 falha.

## Configurar limites e extensões permitidas

Aperte ou amplie os limites no construtor. Passe `extensions: null` para desativar o filtro de
extensões (permitindo qualquer extensão) ou informe uma lista explícita (normalizada para
minúsculas e sem ponto inicial):

```php
// Allow only CSV and JSON files up to 50 MiB total, 500 entries, 100:1 max ratio
$Zip = new Zip(
   file: '/path/to/import.zip',
   entries: 500,
   bytes: 52_428_800,
   ratio: 100,
   extensions: ['csv', 'json']
);

// Allow any file extension
$All = new Zip('/path/to/archive.zip', extensions: null);
```

## Requisitos de runtime (`ext-zlib`)

Entradas armazenadas sem compressão (método `0`) exigem apenas o core do PHP (`pcre` e `hash`,
ambos embutidos). Entradas comprimidas com deflate (método `8`) exigem a inflação incremental da
`ext-zlib` (`inflate_init`, `inflate_add`, `inflate_get_status`, `inflate_get_read_len`). Se a
`ext-zlib` estiver ausente, entradas armazenadas continuam sendo lidas normalmente enquanto
entradas deflate falham de forma limpa com `Refusal('deflate', ...)`. Não requer `ext-zip` nem
`ext-mbstring`.

## Motivos de recusa

Toda `Zip\Refusal` carrega um `$reason` legível por máquina:

| Motivo | Significado |
| --- | --- |
| `zip64` | Localizador ZIP64 (`PK\x06\x07`), campos sentinela `0xFFFF`/`0xFFFFFFFF` ou bloco extra `0x0001` |
| `multidisk` | Campos EOCD multi-disco ou número de disco de entrada diferente de zero |
| `encrypted` | Flags de criptografia (bits `0`, `6`, `13`) ou método WinZip AE-x `99` |
| `symlink` | Link simbólico Unix/macOS (`0120000`) ou tipo especial (FIFO, dispositivo, socket) independentemente do SO criador, ou reparse point NTFS do Windows (`0x0400`) |
| `traversal` | Caminho contém um segmento `..` (inclusive após normalização de `\`) |
| `absolute` | Prefixo `/`, caminho UNC (`//host/...`) ou unidade Windows (`C:...`, inclusive após colapsar `./`) |
| `invalid` | Nome vazio, comprimento acima de `PATH` (`4.096` bytes), profundidade acima de `DEPTH` (`128` segmentos), bytes de controle C0/DEL/C1/BiDi/separadores de linha, UTF-8 inválido, `/.` final / `.` isolado ou streaming de diretório/caminho vazio |
| `duplicate` | Caminho normalizado duplicado ou colisão entre arquivo e diretório |
| `overlap` | Duas entradas se sobrepõem fisicamente em disco (bloqueia zip bombs sobrepostos) |
| `entries` | Diretório central contém mais do que `$entries` entradas |
| `bytes` | Soma dos tamanhos declarados ou saída em streaming excede `$bytes` ou o tamanho declarado da entrada |
| `ratio` | Tamanho por entrada ou agregado do arquivo acima de `SMALL` (`64 KiB`) excede `$ratio`:1 (bloqueia split-bombs de várias entradas `SMALL`; verificado em `list()` e de antemão em `stream()`) |
| `method` | Método de compressão diferente de `0` (stored) ou `8` (deflate) |
| `crc` | Bytes lidos falham na verificação CRC-32 do diretório central |
| `corrupt` | URI de stream wrapper (`http://`, `phar://`, `php://`, `file://`, ...), arquivo não regular (diretório, FIFO, dispositivo, socket), não é ZIP, arquivo truncado, EOCD ambíguo, diretório central não contíguo ao EOCD ou cobertura física não contígua de entradas em `[0, cdOffset)` (bloqueia poliglotas de concat-offset, LFH órfão e dados prefixados), diretório central acima de `DIRECTORY` (`32 MiB`), diferencial Info-ZIP `0x7075` Unicode Path, divergência de cabeçalho ou flags local/central, data descriptor inválido, diretório com payload não vazio (permite apenas stored de 0 B ou deflate bruto vazio canônico de 2 B / 5 B), array `$entry` malformado ou stream deflate corrompido/truncado/com bytes extras |
| `deflate` | Funções de inflação incremental da `ext-zlib` indisponíveis para uma entrada deflate |
| `extension` | `stream()` ou `read()` foi chamado em uma entrada marcada como `'skipped' => 'extension'` ou cuja extensão não está em `$this->extensions` |

## Referência

### Bootgly\ABI\IO\Archives\Zip

Implementa `Bootgly\ABI\IO\Archives` (que estende `Bootgly\ABI\IO`).

```php
public const int ENTRIES = 20_000
```

Número máximo padrão de entradas aceitas no diretório central.

```php
public const int BYTES = 2_147_483_648
```

Total máximo padrão de bytes descomprimidos aceitos no arquivo (`2 GiB`).

```php
public const int RATIO = 200
```

Razão máxima padrão de expansão (`uncompressed / max(1, compressed)`) aplicada por entrada e ao
total agregado do arquivo sempre que acima de `SMALL`.

```php
public const int SMALL = 65_536
```

Limiar de tamanho descomprimido (`64 KiB`) igual ou abaixo do qual as checagens de razão por
entrada e agregada do arquivo são ignoradas para que arquivos minúsculos muito compressíveis não
sejam recusados em falso.

```php
public const array EXTENSIONS = ['html', 'json', 'css', 'js', 'woff2', 'ttf', 'otf', 'jpg', 'png', 'webp', 'svg', 'mp4', 'webm', 'wav', 'mp3', 'md', 'txt']
```

Allowlist padrão de extensões (minúsculas, sem ponto inicial).

```php
public const int DIRECTORY = 33_554_432
```

Tamanho máximo do diretório central (`32 MiB`) lido para a memória.

```php
public const int PATH = 4_096
```

Comprimento máximo em bytes aceito para o caminho de uma entrada.

```php
public const int DEPTH = 128
```

Profundidade máxima de segmentos normalizados aceita para um caminho.

```php
public function __construct (string $file, int $entries = self::ENTRIES, int $bytes = self::BYTES, int $ratio = self::RATIO, null|array $extensions = self::EXTENSIONS)
```

Cria um leitor vinculado a `$file` sem abri-lo ainda. `$entries` (`>= 0`), `$bytes` (`>= 0`) e
`$ratio` (`>= 1`) configuram os limites de recursos; `$extensions` define as extensões permitidas
(normalizadas para minúsculas sem `.` inicial, recusando espaços ou caracteres de controle) ou
`null` para permitir todas as extensões. Lança `InvalidArgumentException` em limites inválidos ou
itens de extensão vazios, com espaços/controle ou não-string.

```php
public function list (): array
```

Recusa URIs de stream wrapper e arquivos não regulares (incluindo FIFOs, checados via `stat()`
antes do `fopen()` e verificados por `(dev, ino)` no `fstat()` após abrir), localiza o registro
EOCD inequívoco cujo diretório central termina de forma contígua no EOCD, valida o diretório
central, campos extras (`0x0001` ZIP64 e `0x7075` Unicode Path), cabeçalho local e eventual data
descriptor de cada entrada, tetos de razão e bytes por entrada e agregados do arquivo,
duplicatas/colisões de caminho ordenadas e cobertura física contígua sem sobreposição em
`[0, cdOffset)`, devolvendo a lista em cache das entradas de arquivo (`array<int, array{path:
string, method: int, crc: int, compressed: int, size: int, offset: int, skipped: null|string}>`).
Lança `Zip\Refusal`.

```php
public function stream (array $entry, Closure $Sink): void
```

Valida chaves e tipos de `$entry` sem warnings PHP, aplica `$entry['skipped']` e a allowlist
`$this->extensions` desta instância, recusa caminhos de diretório/vazios, revalida os limites, nome
e campos extras do cabeçalho local além dos tetos iniciais de tamanho e razão, e faz streaming para
`$Sink` (`Closure(string): void`) em passos limitados de inflação com verificação ao vivo de
tamanho/bytes, `ZLIB_STREAM_END` sem bytes extras e CRC-32. Lança `Zip\Refusal`.

```php
public function read (array $entry): string
```

Lê uma entrada listada inteira para uma string via `stream()`. Lança `Zip\Refusal` (descartando
quaisquer bytes parciais em recusas de CRC ou tamanho).

```php
public private(set) string $file
```

Caminho do arquivo em disco.

```php
public private(set) int $entries
```

Teto configurado de quantidade de entradas.

```php
public private(set) int $bytes
```

Teto configurado de bytes descomprimidos totais.

```php
public private(set) int $ratio
```

Teto configurado de razão de expansão acima de `SMALL`.

```php
public private(set) null|array $extensions
```

Allowlist normalizada de extensões, ou `null` quando todas as extensões são permitidas.

### Bootgly\ABI\IO\Archives\Zip\Refusal

Estende `RuntimeException`.

```php
public function __construct (string $reason, string $message)
```

Cria uma recusa tipada de arquivo com o `$reason` legível por máquina e a `$message` diagnóstica
(mensagens para nomes recusados nunca citam o nome não confiável da entrada).

```php
public readonly string $reason
```

Código tipado da recusa (`zip64`, `multidisk`, `encrypted`, `symlink`, `traversal`, `absolute`,
`invalid`, `duplicate`, `overlap`, `entries`, `bytes`, `ratio`, `method`, `crc`, `corrupt`,
`deflate` ou `extension`).
