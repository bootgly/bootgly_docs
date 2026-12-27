# Zip

`Zip` reads PKZIP archives from disk without `ext-zip` and without writing anything to disk. It
treats the central directory as the source of truth, enforces strict CD-to-EOCD contiguity,
verifies local headers, extra fields, and non-overlapping physical spans up front, and streams
each entry out in bounded inflate steps (`4,096` compressed bytes at a time) while checking live
expanded size, stream termination, and CRC-32.

Every unsafe or malformed archive ends in a typed `Bootgly\ABI\IO\Archives\Zip\Refusal` whose
message never quotes untrusted entry names.

## List and read small entries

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

`list()` returns every regular file entry in central-directory order (directories are omitted,
Windows backslashes become `/`, and leading `./` segments are dropped). Files whose lowercase
extension is not in `$extensions` are still listed with `'skipped' => 'extension'` so callers can
report them, and `stream()`/`read()` enforce both `$entry['skipped']` and this instance's
`$extensions` allowlist, refusing disallowed extensions with `Refusal('extension', ...)`.

## Stream large entries with bounded memory

Use `stream()` when reading large files into a sink, hash, or object store without holding the
whole entry in PHP memory:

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

A deflated entry is inflated at most `4,096` compressed bytes per `inflate_add()` call (at most
~4 MiB of output per step at the ~1032:1 DEFLATE ceiling). Expansion ratio caps are checked up
front (per-entry and aggregate across the archive in `list()`, and up front in `stream()`), while
each bounded step enforces the entry's declared size and `$bytes` cap live before handing the
chunk to `$Sink`. `read()` buffers chunks internally and throws `Refusal('crc', ...)` without
returning partial data when CRC-32 verification fails.

## Configure caps and allowed extensions

Tighten or widen limits in the constructor. Pass `extensions: null` to disable extension skipping
entirely (allow every extension), or pass an explicit list (normalized to lowercase without a
leading dot):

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

## Runtime requirements (`ext-zlib`)

Stored entries (method `0`) require only core PHP (`pcre` and `hash`, both bundled). Deflated
entries (method `8`) require `ext-zlib` incremental inflation (`inflate_init`, `inflate_add`,
`inflate_get_status`, `inflate_get_read_len`). If `ext-zlib` is absent, stored entries still read
normally while deflated entries fail cleanly with `Refusal('deflate', ...)`. No `ext-zip` and no
`ext-mbstring` are required.

## Refusal reasons

Every `Zip\Refusal` carries a machine-readable `$reason`:

| Reason | Meaning |
| --- | --- |
| `zip64` | ZIP64 locator (`PK\x06\x07`), `0xFFFF`/`0xFFFFFFFF` sentinel fields, or `0x0001` extra block |
| `multidisk` | Multi-disk EOCD fields or non-zero entry disk number |
| `encrypted` | General-purpose encryption flags (bits `0`, `6`, `13`) or WinZip AE-x method `99` |
| `symlink` | Unix/macOS symbolic link (`0120000`) or special file type (FIFO, device, socket) regardless of creator OS, or Windows NTFS reparse point (`0x0400`) |
| `traversal` | Path contains a `..` segment (including after `\` normalization) |
| `absolute` | Leading `/`, UNC path (`//host/...`), or Windows drive prefix (`C:...`, including after `./` collapse) |
| `invalid` | Empty name, length over `PATH` (`4,096` bytes), depth over `DEPTH` (`128` segments), C0/DEL/C1/BiDi/line-separator control bytes, invalid UTF-8, trailing `/.` / bare `.`, or streaming a directory/empty path |
| `duplicate` | Duplicate normalized file path or file/directory path collision |
| `overlap` | Two archive entries overlap physically on disk (blocks overlapping zip bombs) |
| `entries` | Central directory holds more than `$entries` entries |
| `bytes` | Aggregate declared size or live streamed output exceeds `$bytes` or the entry's declared size |
| `ratio` | Per-entry or aggregate archive size above `SMALL` (`64 KiB`) exceeds `$ratio`:1 (blocks multi-entry `SMALL` split-bombs; checked in `list()` and up front in `stream()`) |
| `method` | Compression method other than `0` (stored) or `8` (deflate) |
| `crc` | Streamed bytes fail the central-directory CRC-32 check |
| `corrupt` | Stream-wrapper URI (`http://`, `phar://`, `php://`, `file://`, ...), non-regular file (directory, FIFO, device, socket), non-ZIP, truncated archive, ambiguous EOCD, non-contiguous CD/EOCD offset or non-contiguous physical entry coverage over `[0, cdOffset)` (blocks concat-offset, orphan-LFH, and prepended-data polyglots), CD over `DIRECTORY` (`32 MiB`), Info-ZIP `0x7075` Unicode path differential, local/central header or flag mismatch, bad data descriptor, directory carrying non-empty payload (only 0-byte stored or canonical 2-/5-byte empty raw deflate is allowed), malformed `$entry` array, or malformed/truncated/trailing deflate stream |
| `deflate` | `ext-zlib` incremental inflation functions are unavailable for a deflated entry |
| `extension` | `stream()` or `read()` was called on an entry marked `'skipped' => 'extension'` or whose extension is outside `$this->extensions` |

## Reference

### Bootgly\ABI\IO\Archives\Zip

Implements `Bootgly\ABI\IO\Archives` (which extends `Bootgly\ABI\IO`).

```php
public const int ENTRIES = 20_000
```

Default maximum number of central-directory entries accepted.

```php
public const int BYTES = 2_147_483_648
```

Default maximum total uncompressed bytes accepted across the archive (`2 GiB`).

```php
public const int RATIO = 200
```

Default maximum expansion ratio (`uncompressed / max(1, compressed)`) enforced per entry and on
the archive's aggregate total whenever larger than `SMALL`.

```php
public const int SMALL = 65_536
```

Uncompressed size threshold (`64 KiB`) at or below which per-entry and aggregate archive ratio
checks are skipped so tiny compressible files are not falsely rejected.

```php
public const array EXTENSIONS = ['html', 'json', 'css', 'js', 'woff2', 'ttf', 'otf', 'jpg', 'png', 'webp', 'svg', 'mp4', 'webm', 'wav', 'mp3', 'md', 'txt']
```

Default extension allowlist (lowercase, no leading dot).

```php
public const int DIRECTORY = 33_554_432
```

Maximum central directory size (`32 MiB`) read into memory.

```php
public const int PATH = 4_096
```

Maximum entry path byte length accepted.

```php
public const int DEPTH = 128
```

Maximum normalized path segment depth accepted.

```php
public function __construct (string $file, int $entries = self::ENTRIES, int $bytes = self::BYTES, int $ratio = self::RATIO, null|array $extensions = self::EXTENSIONS)
```

Creates a reader bound to `$file` without opening it yet. `$entries` (`>= 0`), `$bytes` (`>= 0`),
and `$ratio` (`>= 1`) configure the resource caps; `$extensions` sets the allowed extensions
(normalized to lowercase without leading `.`, rejecting whitespace or control bytes) or `null` to
permit all extensions. Throws `InvalidArgumentException` on invalid bounds or empty, whitespace,
control-character, or non-string extension items.

```php
public function list (): array
```

Rejects stream-wrapper URIs and non-regular files (including FIFOs, checked via `stat()` before
`fopen()` and verified via `fstat()` `(dev, ino)` after open), locates the unambiguous EOCD
record whose central directory ends contiguously at EOCD, validates the central directory, extra
fields (`0x0001` ZIP64 and `0x7075` Unicode Path), every entry's local header and optional data
descriptor, per-entry and aggregate archive ratio/byte caps, sorted path duplicates/collisions,
and contiguous non-overlapping physical coverage over `[0, cdOffset)`, returning the cached list
of file entries (`array<int, array{path: string, method: int, crc: int, compressed: int, size:
int, offset: int, skipped: null|string}>`). Throws `Zip\Refusal`.

```php
public function stream (array $entry, Closure $Sink): void
```

Validates `$entry` keys/types without PHP warnings, enforces `$entry['skipped']` and this
instance's `$this->extensions` allowlist, rejects directory/empty paths, re-checks local header
bounds, name, extra fields, and upfront size/ratio caps, and streams to `$Sink`
(`Closure(string): void`) in bounded inflate steps with live size/bytes checks, `ZLIB_STREAM_END`
and zero trailing bytes, and CRC-32 verification. Throws `Zip\Refusal`.

```php
public function read (array $entry): string
```

Reads one listed entry completely into a string via `stream()`. Throws `Zip\Refusal` (discarding
any partial bytes on CRC or size refusal).

```php
public private(set) string $file
```

Archive path on disk.

```php
public private(set) int $entries
```

Configured entry count ceiling.

```php
public private(set) int $bytes
```

Configured total uncompressed byte ceiling.

```php
public private(set) int $ratio
```

Configured expansion ratio ceiling above `SMALL`.

```php
public private(set) null|array $extensions
```

Normalized extension allowlist, or `null` when all extensions are permitted.

### Bootgly\ABI\IO\Archives\Zip\Refusal

Extends `RuntimeException`.

```php
public function __construct (string $reason, string $message)
```

Creates a typed archive refusal with the machine-readable `$reason` and diagnostic `$message`
(messages for refused names never quote the untrusted entry name).

```php
public readonly string $reason
```

Typed refusal code (`zip64`, `multidisk`, `encrypted`, `symlink`, `traversal`, `absolute`,
`invalid`, `duplicate`, `overlap`, `entries`, `bytes`, `ratio`, `method`, `crc`, `corrupt`,
`deflate`, or `extension`).
