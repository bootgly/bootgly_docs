# MCP over stdio

`Bootgly\CLI\MCP` serves an **[MCP server](/manual/API/RPC/MCP/overview/)** over the Model Context
Protocol's **stdio** transport — the one an MCP client (an IDE, a desktop assistant) uses when it
launches your server as a child process: it writes JSON-RPC messages to the process's stdin and
reads the answers from its stdout, one message per line.

## Serve MCP from a command

Build the server core with your tools and hand it to the transport inside a
**[command](/manual/CLI/Commands/overview/)**. `serving()` answers every line until the client
closes stdin:

```php
<?php
namespace projects\commands;

use stdClass;

use Bootgly\API\RPC;
use Bootgly\CLI\Command;
use Bootgly\CLI\MCP;


class MCPCommand extends Command
{
   // * Data
   public string $name = 'mcp';
   public string $description = 'Serve the MCP tools over stdio';


   public function run (array $arguments = [], array $options = []): bool
   {
      $Server = new RPC\MCP(
         name: 'Notes',
         version: '1.0.0',
         Lister: fn (): array => [
            ['name' => 'count', 'description' => 'How many notes there are.', 'inputSchema' => ['type' => 'object', 'properties' => new stdClass]]
         ],
         Caller: fn (string $name, array $arguments): array => [
            'content' => [['type' => 'text', 'text' => '3 notes.']],
            'isError' => false
         ]
      );

      // @ Until the client closes stdin
      return (new MCP($Server))->serving() === 0;
   }
}
```

Register the command as any other, then tell the client how to start it — your project's
`bootgly` script with the command name. For example, in a client's `mcpServers` configuration:

```json
{
   "mcpServers": {
      "notes": {
         "command": "/path/to/your/project/bootgly",
         "args": ["mcp"]
      }
   }
}
```

The class is named `MCP`, like the server core. Import the core's namespace instead of its
class — `use Bootgly\API\RPC;` and `new RPC\MCP(…)` — and both names stay free of aliases.

## What goes where

- **stdin** carries newline-delimited JSON-RPC: one message (or batch) per line, `\n` or `\r\n`.
  Blank lines are skipped; the last line may end without a newline. Once the client's
  `initialize` agreed `2025-06-18` or later, a batch line is answered `-32600 Invalid Request`
  (`id: null`) and none of it runs: those revisions removed batching.
- **stdout** carries the answers, one line each, and nothing else. Notifications get no line.
- **stderr** carries every diagnostic.

Anything a tool prints while it runs — `echo`, `print`, `var_dump`, an output buffer it left
open, flushed or tried to end, an error printed before the process dies — is captured and moved
to stderr, so a stray debug line can never corrupt the protocol. Errors PHP displays are
displayed on stderr too (with `display_errors` off — any value PHP itself reads as off — they stay hidden), and the capture stays in
place after `serving()` returns: whatever the command prints next lands on stderr as well.

Loggers write to stderr too. While serving, the display is off (`Display::NONE`), so every
logger's local `Stream` handlers — stdout by default, the lazy loggers of the framework's clients
included — stay silent, and every record reaches stderr through the live tap (`Logger::$Tap`,
replaced while serving). A logger's `File` or `Syslog` handler keeps writing. Both are set again
after each call and restored when `serving()` returns; a tool that turns the display back on
(`Display::show(…)`, as a client stopping does) and logs in that same call still writes those
records to stdout. So does a worker a client forks: the child turns the display back on and writes
to the stdout it inherited — run clients without workers in a stdio process. The global sinks
(`Logger::$Sinks`) are fed whatever the display says, so never build one on `STDOUT` there.

What bypasses PHP's output otherwise is not captured: writes to the `STDOUT` stream or to
`php://stdout` (`fwrite(STDOUT, …)`, or `CLI\Terminal\Output`, which writes to `STDOUT` by
default) and child processes that inherit stdout (`proc_open`/`exec` without redirecting it).
Point those at `STDERR` in a stdio process and redirect what a child prints.

```bash
printf '%s\n' \
   '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"shell","version":"1"}}}' \
   '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
   '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"count"}}' \
   | bootgly mcp
# {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"Notes","version":"1.0.0"}}}
# {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"3 notes."}],"isError":false}}
```

## Who is calling

A stdio process serves one client: the user who started it. Resolve who that is once — from an
environment variable the client configuration sets, for instance — and pass it as `context`. It
reaches each of your closures as its last argument:

```php
use Bootgly\API\Security\Identity;

$Identity = Tokens::resolve((string) getenv('NOTES_TOKEN'));
// ? No valid token: refuse to start
if ($Identity === null) {
   fwrite(STDERR, "NOTES_TOKEN is missing or invalid\n");

   return false;
}

return (new MCP($Server, context: $Identity))->serving() === 0;
```

## The stateless revision

Both MCP eras ride the same lines, with nothing to configure on the transport. A session client
opens with `initialize`, as above. Turn on the core's `stateless` switch
(**[the stateless revision](/manual/API/RPC/MCP/overview/#the-stateless-revision)**) and
a `2026-07-28` client probes with `server/discover`, then sends every request with its `_meta` —
no `initialize`; the core picks the era of each line:

```bash
printf '%s\n' \
   '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}' \
   '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"count","_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}' \
   | bootgly mcp
# {"jsonrpc":"2.0","id":1,"result":{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{"listChanged":false}},"ttlMs":0,"cacheScope":"private","_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Notes","version":"1.0.0"}}}}
# {"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","content":[{"type":"text","text":"3 notes."}],"isError":false,"_meta":{"io.modelcontextprotocol/serverInfo":{"name":"Notes","version":"1.0.0"}}}}
```

With the switch off, the probe answers `-32601 Method not found`, and a client that speaks both
revisions falls back to `initialize`. A stateless client cancels a request with
`notifications/cancelled`, which gets no line; the core runs one line at a time, so the request it
names has already been answered.

The server's **[protocol extensions](/manual/API/RPC/MCP/overview/#protocol-extensions)** answer
line by line the same way — for example **[Agent Skills](/manual/API/RPC/MCP/overview/#serve-agent-skills)**,
serving a local agent the skills of a directory with `skills/list`, `skills/get` and
`resources/read`; the context an `Authorizer` receives is the command's `context:`.

## Limits and shutdown

- A line longer than `line` bytes (4 MiB by default; the `\n` or `\r\n` ending is not counted)
  is discarded whole and answered once with `-32600 Invalid Request` (`id: null`), with a note
  on stderr; the next line is served.
- End of stdin ends the loop: `serving()` returns `0`. When stdout can no longer be written
  (the client went away), it stops and returns `1`.
- The loop blocks on stdin: the process serves its one client and nothing else.

The other side — launching an MCP server as a child process and calling its tools from your
application — is the stdio transport of the **[MCP client](/manual/API/RPC/MCP_Client/overview/)**:
see **[MCP client over stdio](/manual/CLI/MCP/Client/overview/)**.

## Reference

```php
public function __construct (
   RPC\MCP $Server,
   mixed $context = null,
   int $line = 4_194_304,
   $input = STDIN,
   $output = STDOUT,
   $error = STDERR
)
```

Creates the transport for one server core. `$context` is handed to every call; `$line` is the
longest line accepted, in bytes; `$input`, `$output` and `$error` are the message, answer and
diagnostic streams — the process's own by default, any stream resource otherwise (an in-memory
stream in a test). Throws `InvalidArgumentException` for a `$line` below `1` or a stream that is
not a resource.

```php
public function serving (): int
```

Serves the client until stdin ends: reads one line at a time, answers it through the server core
and writes the answer line to stdout. Returns `0` at end of input, `1` when stdout cannot be
written.

```php
public private(set) RPC\MCP $Server;
```

The server core this process serves.

```php
public private(set) mixed $context;
```

What every call receives as its context.

```php
public private(set) int $line;
```

The longest line accepted, in bytes (the newline excluded).
