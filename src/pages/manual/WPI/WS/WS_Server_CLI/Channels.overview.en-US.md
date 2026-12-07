# Channels

Channels are named rooms. Add sessions to a channel and fan a message out to every member with one
call — the frame is built **once** and written to each member (encode-once, deliver-many).

> [!NOTE]
> Each `SO_REUSEPORT` worker keeps its own channel registry, but `broadcast()` republishes the frame
> to peer workers over a per-worker datagram relay, so a broadcast reaches every member of the channel
> across all workers — no `workers: 1` or sticky load balancer required. That relay is best effort:
> see [Across workers](#across-workers).

Rooms work the same for the dedicated `WS_Server_CLI` and for the sessions of an
[Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/) endpoint on an `HTTP_Server_CLI` route.

## Join, broadcast, leave

Join on connect, broadcast on message, and let disconnect clean up membership automatically:

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS
   ->on(Events::Connected, function ($Session) {
      $Session->join('lobby');
   })
   ->on(Events::MessageReceived, function ($Session, $Message) {
      // relay to everyone else in the lobby; echo back to the sender
      $Session->broadcast('lobby', $Message->payload);

      return "you said: {$Message->payload}";
   })
   ->on(Events::Disconnected, function ($Session) {
      // membership is released automatically; no manual leave() needed
   });
```

`broadcast()` excludes the sender by default — pass `self: true` to include them. A channel is
created on the first `join()` and dropped automatically when its last member leaves. To move a
client between rooms, call `leave()` then `join()`:

```php
$Session->leave('lobby');
$Session->join('room-42');
```

## Room names are shared

Rooms live in one registry per worker, shared by every session of that worker whatever opened it, and
the relay joins the workers of one server. So a room name addresses every session of the server that
joined it: on an `HTTP_Server_CLI`, all its [Upgrade](/manual/WPI/WS/WS_Server_CLI/Upgrade/overview/)
endpoints share the same rooms — a broadcast to `lobby` from the `/ws/chat` endpoint reaches the
sessions of `/ws/admin` that joined `lobby` too. A dedicated `WS_Server_CLI` runs its own workers, so
its rooms never mix with an HTTP server's.

> [!WARNING]
> Never join a room name a client sent as it is. A client that asks for `admin`, or for a room another
> endpoint uses, receives every message broadcast there. Build the name on the server — prefixed per
> endpoint, checked against the rooms the client may enter, or derived from its identity.

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Events;

$WS->on(Events::MessageReceived, function ($Session, $Message) {
   // ! The client picks one of the rooms it may enter — the name is built here
   $room = match ($Message->payload) {
      'general' => 'chat:general',
      'random' => 'chat:random',
      default => null,
   };
   if ($room === null) {
      return 'unknown room';
   }

   $Session->join($room);

   return "joined {$room}";
});
```

## Across workers

With more than one worker, `broadcast()` hands the encoded frame to every peer worker through a
datagram relay, and each peer writes it to its own members of the room. The relay is best effort:

- **It is built before the workers fork.** The dedicated server builds it itself. An `HTTP_Server_CLI`
  builds it when an `Upgrade` endpoint exists before the fork — created at the top level of a route
  file. When every endpoint is created inside a route closure, no relay exists: broadcasts reach only
  the members on the sender's worker, and each worker logs one warning when it first upgrades.
- **One envelope per broadcast must fit `Relay::$maxDatagram`** (65536 bytes): the encoded frame plus
  the room name and 4 bytes. A larger broadcast still reaches the members on the sender's worker, but
  is not relayed to the peers: it counts in `dropped` once per peer, and the worker logs a warning the
  first time (once per worker).
- **A full peer never stalls the sender.** Since v1.4.9, when a peer worker's mailbox is full (a
  worker that falls behind, or a slot whose worker is gone), the envelope is dropped for that peer at
  once and counted in the sender's `dropped` counter — before, the broadcasting worker could block on
  it. Read the counter on the worker that broadcasts:

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Relay;

$dropped = Relay::$Instance?->dropped ?? 0;   // this worker's count; no relay: 0
```

A worker that drains for a recycle leaves the relay: its slot's mailbox is read by its replacement.

## Reference

### Methods

```php
Session->join (string $channel): Channel
```

Add this session to a channel, creating it on first use. Returns the `Channel` so you can inspect
`count()` or broadcast directly. A session already disconnected — a write that failed before the
join, a client that left during an await — joins nothing: the channel is returned without it (a
detached, empty one when no session holds that name).

```php
Session->leave (string $channel): void
```

Remove this session from a channel. The channel is dropped from the registry when it becomes empty.

```php
Session->broadcast (string $channel, string $payload, bool $binary = false, bool $self = false): int
```

Encode the message once and write it to every member of `$channel`, republishing to peer workers over
the relay so members on other workers receive it too. The sender is skipped unless `$self` is `true`.
Returns the number of **local** recipients. Broadcast frames are sent uncompressed (one frame is built
once for every member, whether or not each member negotiated compression).

```php
Channel->count (): int
```

The number of sessions currently in the channel (on this worker).

### Relay

```php
use Bootgly\WPI\Nodes\WS_Server_CLI\Relay;
```

```php
public static int $maxDatagram = 65536
```

The largest envelope the relay carries to a peer worker, in bytes: the encoded frame plus the room name
and 4 bytes. A broadcast over it reaches the local members only.

```php
public static null|Relay $Instance = null
```

This worker's relay, or `null` when it has none: a single worker, an `HTTP_Server_CLI` whose `Upgrade`
endpoints were all created after the fork, or a worker that left the relay to drain for a recycle.

```php
public private(set) int $dropped
```

The envelopes this worker's peers did not get — one per peer: refused by its full mailbox, or longer
than `$maxDatagram` (then one for every peer). Each one was lost for that peer only. Read it as
`Relay::$Instance?->dropped`.
