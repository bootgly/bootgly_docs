# Resolver

`Resolver` turns a host name into its IP addresses through the system's own resolver — the
same lookup PHP performs when it dials a name. It is synchronous: a call blocks until the system
answers. Bootgly's synchronous dials that must check where they connect before connecting — the
ACME client of Auto TLS and the remote JWKS fetch of JWT authentication — resolve through it.

It resolves and classifies. Deciding which address scopes may be dialed (loopback, private or
reserved ranges) stays with the caller through `Resolver::classify()`.

## Resolve a host

```php
use Bootgly\ABI\IO\Resolver;

$Resolver = new Resolver;

$Resolver->resolve('localhost');        // ['::1', '127.0.0.1'] on a typical Linux host
$Resolver->resolve('::ffff:127.0.0.1'); // ['127.0.0.1']
$Resolver->resolve('2001:DB8:0:0::1');  // ['2001:db8::1']
```

The addresses come back canonical, in the order the system resolver gave them, each once. An IP
literal needs no lookup: it is returned as its canonical form, and an IPv4-mapped IPv6 address
(`::ffff:a.b.c.d`) as the IPv4 address it carries. Pass an IPv6 literal without its brackets.

A name with a terminal dot (`api.example.com.`) is absolute: the system's search domains are not
appended to it.

## Tell "no answer" from "a bad answer"

`resolve()` has two failure results, and they mean different things:

```php
$addresses = $Resolver->resolve($host);

if ($addresses === null) {
   // An answer was not an IP address: the lookup itself is not trustworthy
}
else if ($addresses === []) {
   // Nothing resolved: the name does not exist, or the resolver did not answer
}
```

- `[]` — nothing resolved. A host that no resolver should be asked about resolves to `[]`
  without a lookup: an empty name, a name longer than 253 characters, or one holding a NUL byte,
  `%`, `[` or `]`. So does `invalid` or any `*.invalid` name, which never resolves (RFC 6761) —
  not even from the hosts file.
- `null` — the lookup is void: one of the answers is not an IP address. None of the other
  answers is returned.

## Without ext-sockets

With ext-sockets loaded, a name goes to `getaddrinfo()` (`socket_addrinfo_lookup()`), and its
answer is final — a failed lookup is not retried another way. Without ext-sockets, `Resolver`
asks:

1. the system's IPv4 answers (`gethostbynamel()`, the hosts file included), then
2. the name's DNS AAAA records (`dns_get_record()`), asked for the absolute name — never for
   `localhost` or a `*.localhost` name, which stay local. A `local` or `*.local` name is not asked
   either when `/etc/nsswitch.conf` lists a multicast DNS source (`mdns*`, or `resolve`) before
   `dns`: it belongs to multicast DNS, not to the unicast nameservers (RFC 6762). Without such a
   source, it is a plain DNS name and its AAAA records are asked. Without the file, macOS (which
   has none, and answers `*.local` over multicast DNS) skips the query; other systems ask it.

## Classify an IP address :version="v1.6.0";

`Resolver::classify()` maps an IP literal to its `Bootgly\ABI\IO\Resolver\Scopes` case — the
shared outbound rule used by `OAuth\Remote` and `JWT\Remote` (`ACME_Client` keeps its own
stricter NAT64 rule):

```php
use Bootgly\ABI\IO\Resolver;
use Bootgly\ABI\IO\Resolver\Scopes;

Resolver::classify('93.184.216.34');       // Scopes::Public
Resolver::classify('127.0.0.1');           // Scopes::Loopback
Resolver::classify('10.0.0.1');            // Scopes::Private
Resolver::classify('100.64.0.1');          // Scopes::Private (CGNAT)
Resolver::classify('169.254.169.254');     // Scopes::LinkLocal
Resolver::classify('224.0.0.1');           // Scopes::Multicast
Resolver::classify('0.0.0.0');             // Scopes::Unspecified
Resolver::classify('192.0.2.1');           // Scopes::Reserved
Resolver::classify('::ffff:127.0.0.1');    // Scopes::Loopback (mapped IPv4)
Resolver::classify('64:ff9b::10.0.0.1');   // Scopes::Private (NAT64 well-known)
Resolver::classify('64:ff9b::8.8.8.8');    // Scopes::Public (NAT64 well-known)
Resolver::classify('not-an-ip');           // null
```

Callers enforcing a public-only outbound SSRF boundary check
`Resolver::classify($IP) === Scopes::Public`:

```php
$public = array_values(array_filter(
   $Resolver->resolve($host) ?? [],
   static fn (string $IP): bool => Resolver::classify($IP) === Scopes::Public
));
```

`classify()` calls `normalize()` first, so IPv4-mapped IPv6 addresses (`::ffff:a.b.c.d`) are
classified by their embedded IPv4 address, and non-literals (names, brackets, zone identifiers,
legacy numeric forms, NUL bytes) return `null`. Addresses in the NAT64 well-known prefix
(`64:ff9b::/96`) are classified by their embedded IPv4 address; network-specific NAT64 prefixes
are not recognized.

## Dial what you resolved

When you vet the addresses before connecting, dial the vetted address itself — never the name
again, or a second DNS answer could point the connection elsewhere — and keep the name for the
HTTP `Host` header and the TLS peer name:

```php
$addresses = $Resolver->resolve('api.example.com');
if ($addresses === null || $addresses === []) {
   throw new RuntimeException('api.example.com could not be resolved.');
}

$IP = $addresses[0];
$literal = str_contains($IP, ':') ? "[{$IP}]" : $IP;

$Context = stream_context_create([
   'ssl' => ['peer_name' => 'api.example.com'],
]);
$Socket = stream_socket_client("tls://{$literal}:443", $code, $message, 5, STREAM_CLIENT_CONNECT, $Context);
```

## Answer from a test

Each source of the resolver can be replaced by a closure standing in for the PHP function it
names, so a test models DNS answers without the network:

```php
$Resolver = new Resolver(
   Lookup: false, // no getaddrinfo(): resolve as without ext-sockets
   List: static fn (string $host): array => ['192.0.2.10'],
   Query: static fn (string $name): array => [['type' => 'AAAA', 'ipv6' => '2001:db8::10']],
);

$Resolver->resolve('api.example.test'); // ['192.0.2.10', '2001:db8::10']
```

`Query` receives the absolute name (`api.example.test.`). A `Lookup` closure stands in for
`getaddrinfo()` and returns its answers in `socket_addrinfo_explain()`'s shape:

```php
$Resolver = new Resolver(
   Lookup: static fn (string $host): array => [
      ['ai_addr' => ['sin6_addr' => '2001:db8::10']],
      ['ai_addr' => ['sin_addr' => '192.0.2.10']],
   ],
);
```

## Reference

```php
public function __construct (false|null|Closure $Lookup = null, null|Closure $List = null, null|Closure $Query = null, null|string $nsswitch = '/etc/nsswitch.conf')
```

Creates a resolver of the system's resolver. Each argument replaces one source, `null` keeping
the real one: `$Lookup` stands in for `getaddrinfo()` — `fn (string $host): false|array` of
`socket_addrinfo_explain()` arrays — and `false` resolves as without ext-sockets; `$List` for
`gethostbynamel()` — `fn (string $host): false|array` of IPv4 strings; `$Query` for
`dns_get_record($name, DNS_AAAA)` — `fn (string $name): false|array` of records. With `$Lookup`
`null`, the real `getaddrinfo()` is used when ext-sockets is loaded, and the fallback otherwise.
`$nsswitch` is the `nsswitch.conf` the fallback reads to tell whether a multicast DNS source
answers `*.local` names; `null` reads none (they are plain DNS names). A missing file counts as
one on macOS, as none elsewhere.

```php
public function resolve (string $host): null|array
```

Resolves `$host` — a name, or an IP literal (IPv6 without brackets) — to its canonical IP
addresses, blocking until the system answers. An IP literal is returned canonical without a
lookup. Returns the addresses in resolver order, each once; `[]` when nothing resolves (or the
host is empty, longer than 253 characters, holds a NUL byte, `%`, `[` or `]`, or is `invalid` or
a `*.invalid` name, refused without a lookup); `null` when an answer is not an IP address.

```php
public static function normalize (string $IP): null|string
```

Returns the canonical form of an IP literal — an IPv4 dotted quad, or the shortest IPv6 form,
with an IPv4-mapped IPv6 address turned into its IPv4 address — or `null` when `$IP` is not an
IP literal (a name, brackets, a zone, a legacy numeric form such as `010.1.1.1`, a NUL byte).

```php
public static function unwrap (string $IP): null|string
```

Extracts the canonical embedded IPv4 dotted quad from a NAT64 well-known prefix
(`64:ff9b::/96`, RFC 6052) literal, or returns `null` for any other address or non-literal. Useful
when custom IPv4 policies (such as subclass `permit()` allow/deny overrides) must apply equally to
NAT64-translated addresses.

```php
public static function classify (string $IP): null|Scopes
```

Classifies an IP literal into its `Bootgly\ABI\IO\Resolver\Scopes` case (`Public`, `Loopback`,
`Private`, `LinkLocal`, `Multicast`, `Unspecified`, `Reserved`), or `null` when `$IP` is not a
valid bare IP literal. Normalizes via `normalize()` first and classifies `64:ff9b::/96` by its
embedded IPv4 address.

### `Bootgly\ABI\IO\Resolver\Scopes`

| Case | Ranges covered |
|---|---|
| `Scopes::Public` | Globally routable unicast IPv4/IPv6 (including mapped/NAT64-embedded public IPv4). |
| `Scopes::Loopback` | `127.0.0.0/8`, `::1`. |
| `Scopes::Private` | RFC 1918 (`10/8`, `172.16/12`, `192.168/16`), CGNAT (`100.64/10`), ULA (`fc00::/7`), deprecated site-local (`fec0::/10`), NAT64 local-use (`64:ff9b:1::/48`). |
| `Scopes::LinkLocal` | `169.254.0.0/16`, `fe80::/10`. |
| `Scopes::Multicast` | `224.0.0.0/4`, `ff00::/8`. |
| `Scopes::Unspecified` | `0.0.0.0/8`, `::`. |
| `Scopes::Reserved` | `240/4` (reserved/broadcast), `192.88.99/24`, `192.0.0/24`, `192.0.2/24`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `::/96`, SIIT `::ffff:0:0:0/96`, `100::/64`, `2001::/23`, `2001:db8::/32`, `2002::/16`, `3fff::/20`, `5f00::/16`. |
