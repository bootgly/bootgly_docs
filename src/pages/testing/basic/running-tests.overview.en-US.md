# Running Tests

Bootgly ships its own built-in test framework — no PHPUnit, no Composer scripts. Tests run through the `bootgly` CLI, the same executable used to boot every other Bootgly project.

## Requirements

- PHP 8.5+
- Bootgly installed locally (run via `php bootgly`) or globally (run via `bootgly` after `php bootgly setup`)
- Optional: a Redis for the cases that need one (Cache, Queues, KV, the MCP sessions bound). They read `REDIS_HOST` and `REDIS_PORT` (default `6379`); without a Redis they are skipped, and a `REDIS_HOST` that nothing answers fails the Cache TTL contract and the MCP sessions-bound cases instead of skipping them. The KV TLS case (`8.17`) runs only when `REDIS_PORT` is set, and fails when nothing answers on that port. The CI runs them against a Redis of its own.

## Run all suites

Run every registered suite from a framework or platform checkout root (in a **Kit**, where you stand decides the scope — see below):

```bash :toolbar="true";
php bootgly test
```

The runner loads the registry of the **resolved scope** (see below), iterates over each suite directory, and prints the summary at the end. A human run opens with that scope — `[test] scope: …` followed by the registry it resolved, or the project set when a merged `projects/` run has no single registry; agent runs read the JSON results document instead. The exit status is non-zero for any failing or incomplete run.

## Where you stand decides the scope

In a **Bootgly Kit**, `bootgly test` has no flags to memorize: the working
directory selects what runs.

| Working directory | What runs |
| ----------------- | --------- |
| inside a project (e.g. `projects/App`) | that project's suites — its `tests/autoboot.php` registry; the longest registered path wins, so a nested `projects/App/API` is its own scope |
| `projects/` | **every** registered project, merged into one run — the set is printed first, and the totals report *registered vs executed* |
| an unregistered directory under `projects/` | refused, naming the directory and the registry — register the project first |
| the kit root (or anywhere else) | on a terminal, a picker asks which project (or all); headless, the registered projects and their `cd`-based invocations are printed on `stderr` and the run exits non-zero |

The platform flags override the working directory everywhere: `--bootgly` runs
the framework suites, `--console` and `--web` the platform suites. In a
framework or platform checkout, `bootgly test` keeps running that checkout's
own `tests/autoboot.php`.

A project's `tests/autoboot.php` **always** returns a `Suites` registry listing
its suite directories, and each of those directories holds the `autoboot.php`
that returns the `Suite` itself (`bootgly projects create` scaffolds exactly
that: a registry plus `tests/example/`). A registry that returns a `Suite`
instead is refused, naming the file — that file would have to be read twice,
once as the registry and once as the suite bootstrap it stood for, which makes
any `class`, `function` or `define()` inside it fatal and runs every
`pretest()` twice. A shipped example imported into a kit before this contract
still carries the old layout — re-import it with
`bootgly projects create <Name> --from=<Name> --refresh`.

## Run a specific suite

Each suite directory listed in the resolved registry is addressable by its 1-based index:

```bash :toolbar="true";
php bootgly test 16
```

The example above runs only suite `16`. Indexes follow the order declared inside the resolved registry's `Suites(...)` constructor — in a merged `projects/` run, the printed set shows each project's index range.

## Run a single test case

Pass the suite index followed by the test (case) index to execute one specification:

```bash :toolbar="true";
php bootgly test 16 1
```

Both indexes are 1-based. Use this form to focus on a single failing case during development without re-running the whole suite.

## Help

List the accepted arguments and options straight from the terminal:

```bash :toolbar="true";
php bootgly test --help
```

`-h` is the short form of the same flag. The help prints the argument and option tables and exits with success — no suite is executed. For benchmark-specific options, use `php bootgly test benchmark --help` (see the Benchmarks section below).

## Verbosity

Raise the detail of assertion **failure** messages with the global `-v` option:

```bash :toolbar="true";
php bootgly test -v
```

`-v`/`-vv`/`-vvv` is the same global verbosity option every Bootgly command accepts (see [Commands](/manual/CLI/Commands/overview/)). On `test` it is fed into the assertion failure Fallbacks: at the default level a failure prints redacted placeholders (`actual`, `expected`); with `-v` the real scalar values are shown and arrays are JSON-encoded; `-vv` also serializes objects into the message. Assertions that do not implement graded detail always print their values.

## View

Choose how results are rendered with `--view=`:

```bash :toolbar="true";
php bootgly test --view=heatmap
```

| Mode | Behavior |
| ---- | -------- |
| `list` | Prints each case as it runs — how deep is up to [`--output`](#output). Default for targeted runs (`php bootgly test <suite>` / `<suite> <case>`), and for **any** run whose `stdout` is not a terminal — a redirected or piped run is a log, so CI gets a list instead of a dashboard (one line per suite by default, see [Output](#output)). The view is **rendering only**: whichever mode renders, the run still executes everything it was asked to run (see [Fail-fast](#fail-fast)). |
| `heatmap` | Renders one dashboard card per suite — rounded frame, a progress gauge and one colored square per assertion (green passed, soft-red failed, beige skipped). The gauge fills deterministically by **test cases** (their count is known upfront), while the squares are the individual **assertions** discovered as each case runs — so a suite of 63 cases can show 254 assertions. On interactive terminals the card paints live as cases run. All suites run to the end, failures are listed under each card — along with any debug output (`dump()`) the failing case captured — and the exit code is non-zero when any case failed. Default for full runs (`php bootgly test`) on an interactive terminal. Pass `--view=heatmap` explicitly to render the cards into a pipe or a file as well. The dashboard needs the whole run, so an explicit `--view=heatmap` cannot be combined with `--fail-fast` — the runner refuses the pair with an alert. |

The card is composed by the runner from three components: a [Fieldset](/manual/CLI/UI/Base/Fieldset/overview/) boxes a [Charts Meter](/manual/CLI/UI/Components/Charts/overview/) (the cases progress) and a [Heatmap](/manual/CLI/UI/Components/Heatmap/overview/) (the assertions grid). AI agents (`AI_AGENT=1`) always receive the JSON results document, regardless of the view. When a run produces no document, `stdout` stays empty — the reason and the child's output go to `stderr`.

An agent run executes everything it was asked to run, like any other, and the document lists every failure under `failures`. Only `--fail-fast` stops it at the first failing case — and the document says so instead of hiding it: `suites.total` is what the resolved registry **registered**, and every suite the run did not reach is counted in `suites.skipped`. So a `--fail-fast` run that stopped at the first of 105 suites reports `total: 105, failed: 1, skipped: 104, passed: 0`, never a shrunken total with `skipped: 0`. Inside a suite that loaded, the same holds for cases: a registered case the run never reached — a `--fail-fast` stop, a Throwable that escaped the suite, a live test server that stopped taking requests — is counted in `cases.skipped` with the message `not reached`. Only the cases of a suite that never loaded are unknowable.

## Output

Choose how deep the `list` view goes with `--output=`:

```bash :toolbar="true";
php bootgly test > tests.log                 # CI shape: one line per suite
php bootgly test --output=case > tests.log   # one line per case
php bootgly test 23                          # a targeted run: every assertion
```

A full run into a pipe or a file (CI) prints one line per suite:

```
✓ (1) Bootgly/ABI/Code/__Array/tests          5 passed +0.003356s
✓ (13) Bootgly/ADI/Database/tests             7 skipped, 141 passed +15.165513s
========== (24) Command class test ==========
 006  FAIL  TestCommand-verdict-01:  +1.397942s
╟ ✘ A redirected full run defaults to the list view
 ↪️…
✘ (24) Bootgly/CLI/Commands/tests             1 failed, 15 passed +13.364913s
```

| Level | Prints |
| ----- | ------ |
| `suite` | One line per suite once it ends — status (`✓` passed, `✘` failed, `─` all skipped), index, path, case counts (`not reached` cases noted) and duration. A suite with a failure also prints its header and each failed case. Default for a **full run whose `stdout` is not a terminal**. |
| `case` | The suite header, one line per case (`PASS` / `FAIL` / `SKIP`) and the suite summary — the assertions of a passing case are left out. |
| `assertion` | Everything: the suite header, each case with each of its assertions, and the suite summary. Default for targeted runs and for a list run on a terminal. |

A failed case prints in full — its line, its assertions, its message and any debug output (`dump()`) it captured — whatever the level, and `--fail-fast` still stops at it (a suite whose `autoBoot` mutes the display, such as a live-server E2E harness, surfaces one `FAIL` line and any captured debug output per failed case after the suite and stops at the end of that suite under `--fail-fast`, see [Fail-fast](#fail-fast)). Like `--view`, `--output` is **rendering only**: it never changes what the run executes. An explicit `--output` on a terminal renders the list instead of the implicit heatmap; combined with an explicit `--view=heatmap` the runner refuses the pair with an alert, as it does for an unknown level or a bare `--output`. Agents (`AI_AGENT=1`) ignore it and receive the JSON document.

At `suite` a long suite prints nothing until it ends: set `BOOTGLY_TEST_TRACE=1` to get one STDERR line as each suite starts, so a stall is located.

## The agent results document

`AI_AGENT=1` — or any of the markers `Bootgly\API\Environment\Agent` knows (`CLAUDECODE`,
`CODEX_THREAD_ID`, `GEMINI_CLI`, …) — switches the human output off and makes the runner print
**one JSON object, on a single line**, to `stdout`. That document is produced by
`Bootgly\ACI\Tests\Results`: the runner calls `record()` once per test case, `compile()` folds
those records together with the suite tallies into the result array, and `encode()` writes it out.

```bash :toolbar="true";
AI_AGENT=1 php bootgly test 34 --fail-fast
```

A real run of suite `34` (`Bootgly/WPI/Nodes/HTTP_Server_CLI/Request/Session/`), verbatim:

```json
{"result":"passed","agent":"1","suites":{"total":114,"failed":0,"skipped":113,"passed":1},"cases":{"total":12,"failed":0,"skipped":0,"passed":12},"assertions":12,"duration_ms":105.54}
```

| Key | Type | Meaning |
| --- | ---- | ------- |
| `result` | `string` | `failed` when any case failed **or** any suite failed; `passed` otherwise. A suite can fail with no failed case — an error thrown in a test body aborts it before its cases register — and the verdict still reads `failed`. |
| `agent` | `null\|string` | The detected agent: the trimmed value of `AI_AGENT` when it is set (`"1"` above), otherwise the name behind the marker variable (`claude`, `codex`, `gemini`, …). |
| `suites.total` | `int` | How many suites the resolved registry **registered** — not how many ran. The targeted run above registered all 114. |
| `suites.failed` | `int` | Suites that ended with at least one failed case. |
| `suites.flaky` | `int` | **Present only when the run could retry** — with `--retry`, or when a case that declares `retry` failed. Suites that failed and then passed; they are in none of the other counts. |
| `suites.skipped` | `int` | `total − failed − passed − flaky`: every registered suite that reported no outcome — the 113 a targeted run never asked for, and the ones a `--fail-fast` run never reached. |
| `suites.passed` | `int` | Suites that ran to the end with no failure. |
| `cases.total` | `int` | `failed + skipped + passed`: every registered case of the suites that loaded — the ones that ran and the ones the run never reached (skipped, `not reached`). The cases of a suite that never loaded are unknowable, so nothing is counted for them. |
| `cases.failed` / `cases.skipped` / `cases.passed` | `int` | Per-status counts over the recorded cases. |
| `assertions` | `int` | Assertions executed across the suites that ran. |
| `duration_ms` | `float` | Wall time of the run, in milliseconds, rounded to two decimals. |
| `failures` | `array` | **Present only when at least one case failed.** One object per failed case: `suite` (the suite's name — its directory for a suite that never loaded, or that refused an unknown targeted case), `case` (its 1-based index), `file`, `message` (the assertion's failure help, or the cause the runner saw — a Throwable's class, message and origin, a timeout, an unreachable server) and `elapsed_ms`. A Throwable that escapes a suite is a failed case too: the case that was running — or the next case without a record, when it escaped between two cases — or `case: 0` with an empty `file` when no case had started or the suite never loaded. |
| `skips` | `array` | **Present only when a case skipped at least one assertion** (`Assertion->skip()` — a driver or service the host cannot run, say). One object per such case: `suite`, `case`, `file` and `assertions`, the skipped assertions' descriptions, one plain line each (`assertion #<n>` for one without a description). The case itself still counts as passed or failed: this key is what tells a case that ran every leg from one that skipped some. |
| `flaky` | `array` | **Present only when something was flaky.** One object per suite or case that failed and then passed: `index` and `directory` of the suite, `declared` (`true` for a case that ran again by its own `retry`, without its suite), `retry` (the attempt that passed) of `limit`, and the first failure — `case`, `file`, `message`. |
| `retry` | `object` | **Present with `suites.flaky`.** `limit` is the `N` of `--retry` (`null` without it), `refusal` says why no suite ran again (`null` when they did), and `failed` lists what failed in every attempt, each with its `failures`: the first attempt, then one per retry. |

A failing run carries that last key, and lists **every** failure — `--fail-fast` is what reduces
it to the first one:

```json
{"result":"failed","agent":"1","suites":{"total":114,"failed":1,"skipped":113,"passed":0},"cases":{"total":2,"failed":1,"skipped":0,"passed":1},"assertions":7,"duration_ms":89.32,"failures":[{"suite":"Bootgly/WPI/Nodes/HTTP_Server_CLI/Request/Session/","case":4,"file":"4-session-regenerate.Test.php","message":"the session id changed but the payload did not follow","elapsed_ms":6.25}]}
```

A run where a suite was flaky passes, and says so:

```json
{"result":"passed","agent":"1","suites":{"total":6,"failed":0,"skipped":0,"passed":5,"flaky":1},"cases":{"total":18,"failed":0,"skipped":0,"passed":18},"assertions":18,"duration_ms":212.4,"flaky":[{"index":2,"directory":"projects/App/tests/mailbox/","declared":false,"retry":1,"limit":1,"case":2,"file":"1.2-delivery","message":"the message is in the inbox"}],"retry":{"limit":1,"refusal":null,"failed":[]}}
```

Parse the last line of `stdout` and nothing else: the exit status is non-zero for a failing run,
and a run that produced no document leaves `stdout` empty, with the reason on `stderr`.

### A run that ends badly after its last suite

PHP still runs shutdown functions and destructors once the last suite has ended. When one of them
throws or exits, the run did not pass, whatever its cases said: the verdict waits for that moment,
and the document carries one more failure, whose `suite` is `(runner)`.

```
[test] The run ended badly after its last suite, in what the suites left behind: Exception: late in /app/tests/Orders/1.1-create.Test.php:12
[test] FAILED — 1 suites: 0 failed, 0 skipped, 1 passed, the runner died
```

An object that a suite leaves alive in a static is the usual cause. The exit status is `255` for an
uncaught exception or a fatal error, and `1` for an `exit()`, whatever its code: a serial run fails
for an `exit(0)` too. Under `--parallel` an `exit(0)` is not noticed, since the worker ended with
success; any other end is.

A run that had already failed, or that a case ended, keeps its verdict, and its exit status is never
the `0` of such an `exit(0)`. It says so before that moment too, so the failure is told whatever ends
the process:

```
[test] Ending (FAILED) — 6 suites: 1 failed, 0 skipped, 5 passed
[test] FAILED — 6 suites: 1 failed, 0 skipped, 5 passed
```

When it is the memory limit that ends it at that point, PHP drops what would tell the verdict: a run
that had passed until then has no document and no last line, and its exit status is still `255`.

### What a suite leaves running

A run ends every process that its suites started and left: a server, a worker, a child in a session
of its own. In a serial run it happens at the very end, after the shutdown functions and the
destructors of the suites, whether the run passed, failed or stopped early. There, each process
gets a `SIGTERM` and up to 2 seconds to clean up, then a `SIGKILL`. Neither the verdict nor the exit status
changes because of it.

> **A daemon that a suite starts on purpose is ended too.** Start what has to outlive the run outside
> of it, before `bootgly test`.

It works on Linux, where `/proc` tells which processes came from the run. A process that closed every
descriptor it inherited, or that runs as another user, is not found. When a signal kills a serial run
that no agent started, nothing is left to do it.

### A run that is interrupted

A `SIGINT`, `SIGTERM`, `SIGHUP` or `SIGQUIT` sent to an agent's run (a `timeout`, a **Ctrl+C**, a
terminal that closes) reaches the runner, the suite under way and every process the run started. The
exit status is `128` plus the signal (`130`, `143`), and it is what counts: `stdout` is empty unless
the run had already written its document. `stderr` says why:

```
[test] INTERRUPTED — signal 15, no results document.
```

A runner that does not end within 5 seconds is killed. What its suites left has up to 2 seconds more
when the runner ended in time, never past those 5 seconds by more than half of one. Give
`timeout --kill-after` more than that. A signal that the caller ignores ends nothing, so
`nohup` and a job in the background of a script work as usual.

## Fail-fast

By default a run executes everything it was asked to run — every suite of a full run, every case of a targeted one — and reports every failure. Pass `--fail-fast` to stop at the first failing case instead:

```bash :toolbar="true";
php bootgly test --fail-fast
php bootgly test 23 --fail-fast
AI_AGENT=1 php bootgly test --fail-fast
```

`--fail-fast` is a bare switch (a value fails with an alert) and it decides the contract alone — `--view` never does, and neither does the agent mode. A suite that manages its own cases (the live E2E harnesses) stops where its runner decides; the run then stops at the end of that suite. Without `--fail-fast` the HTTP server harness runs every case even when one fails, times out or its request throws — it stops only when the server can no longer take a request, or when three consecutive timeouts are followed by an unanswered liveness probe (a server holding requests open on purpose still answers the probe, so the run goes on), and reports the rest as `not reached`; the HTTP client harness starts its mock server and its client again after a failed case and goes on, and stops after 3 failed cases in a row: the message of the last one says so, and the rest is reported as `not reached`. The suites never reached are reported as skipped, in the summary line and in the agent document alike.

## Parallel execution

Run suites concurrently across isolated worker processes with `--parallel`:

```bash :toolbar="true";
php bootgly test --parallel=auto
php bootgly test --parallel=6 --durations=15
```

- Pass a positive integer (`--parallel=4`) or `auto` (or bare `--parallel`) to match the host's logical CPU count. Without `--parallel`, suites run serially in a single process.
- Each persistent worker gets its own process group and isolated `BOOTGLY_STORAGE_DIR` under `Temporaries`, pulls suites dynamically from the coordinator queue (work-stealing), and buffers stdout per suite so human output (`--output=suite|case|assertion`, `--view=heatmap`) and `AI_AGENT=1` JSON output never interleave.
- If a worker crashes mid-suite, the coordinator records that suite as failed, reaps the dead worker's process group, and spawns a replacement worker so remaining suites still complete (unless `--fail-fast` is set, which terminates in-flight workers and accounts for unstarted suites as `skipped`).
- Combining `--parallel` with `--coverage` runs each driver inside the workers and automatically merges their raw coverage snapshots in the coordinator before rendering reports and evaluating gates.

## Sharding and durations

Partition a large registry across CI jobs deterministically with `--shard=K/N` and profile per-suite wall time with `--durations`:

```bash :toolbar="true";
# Measure and save per-suite durations (prints the 15 slowest suites)
php bootgly test --parallel=6 --durations=15 --durations-out=durations.json

# Run shard 1 of 4 using LPT (Longest Processing Time first) load balancing
php bootgly test --parallel=4 --shard=1/4 --durations-in=durations.json
```

- `--shard=K/N` (`1 <= K <= N`) assigns every registered suite to **exactly one** shard while preserving each suite's original 1-based index. Suites outside the shard count in `suites.skipped` so `total` stays equal to the registered count.
- When `--durations-in=PATH` is supplied, the scheduler orders suites heaviest-first (LPT) and greedily assigns each suite to the shard with the lowest cumulative weight; unknown suites inherit the median known duration. If the input file does not exist yet (e.g. a cold CI cache), the runner warns on `stderr` and falls back to uniform round-robin sharding.
- `--durations[=N]` prints the top `N` slowest suites (default `10`) in human mode; `--durations-out=PATH` writes the JSON timing ledger atomically.

## Retry a flaky test :version="v1.6.0";

A test that fails now and then teaches everyone to ignore a red run. Bootgly can run what failed
again, and it never calls the result a pass: a test that fails and then passes is **flaky**, and
the run says so.

### Retry the failed suites of a run

```bash :toolbar="true";
php bootgly test --retry=1
php bootgly test --parallel=4 --retry=2
php bootgly test 16 --retry=1
```

Once the last suite has ended, each failed suite runs again: alone, in a fresh process, after the
processes its first attempt left behind were ended, until it passes or it has run `N` more times.
A targeted run repeats what it was asked to run — the suite, or the one case.

```
[test] retry 1 of 1: (2) projects/App/tests/mailbox/ ran again, alone
✓ (2) projects/App/tests/mailbox    3 passed +0.052314s
…
Flaky — failed, then passed when run again alone (1):
   (2) projects/App/tests/mailbox/ — passed on retry 1 of 1
      first failure: 1.2-delivery: the message is in the inbox
[test] PASSED — 6 suites: 0 failed, 0 skipped, 5 passed, 1 flaky
```

- **It passes** — the suite is flaky. The exit status is `0`, and the suite is counted and listed
  apart with its first failure, never among the ones that passed. To pass, it has to prove that what
  had failed ran again: a case it skipped, or never reached, is still a failure.
- **It fails every time** — the run fails, and the failure of each attempt is listed.
- **More than three suites failed** — that is a broken build, not a flaky test: none of them runs
  again, and the run says why. A shard is a run of its own, with its own three.

### Retry one case with a known defect

When the fix has to wait, let the case itself ask for the retry:

```php
<?php

use App\Mailbox;
use Bootgly\ACI\Tests\Suite\Test;


return new Test(
   description: 'Mailbox: a queued message is delivered',
   retry: 1, // ISSUE-42: the poller can wake up late on a busy host
   test: function () {
      $Mailbox = new Mailbox;
      $Mailbox->send('Hello');

      yield assert(assertion: $Mailbox->receive() === 'Hello', description: 'the message is in the inbox');
   }
);
```

That case runs again in **any** run, with no option: only it, after every suite has ended. A case of
a live server suite gets its server booted again. It is reported like a flaky suite, by its case
number.

A retry forgives that one case and nothing beside it. If its suite also failed somewhere else,
stopped before it reached every case, or its process died, even after the last case, the suite just
failed.

The case runs again **alone**, without the cases before it. If it fails because of what they left
behind, it passes every time it is alone, and every run reports it as flaky: a test that is flaky in
*every* run has a constant defect.

### Keep it honest

A flaky test is a defect that has not been explained yet. Record it in your tracker the first time a
run reports one, whatever the exit status was; name that issue in a comment beside `retry:`, and
remove both with the fix.

On GitHub Actions each flaky suite or case is also a warning of the run and a line of the job
summary, so a green job still shows it:

```yaml
- run: php bootgly test --parallel=4 --shard=${{ matrix.shard }}/4 --retry=1
```

## Coverage

The runner accepts coverage flags handled by `Bootgly\ACI\Tests\Coverage`:

| Option | Description |
| ------ | ----------- |
| `--coverage` | Enable coverage with the auto-detected driver (Xdebug, then PCOV); the run stops before any suite when neither can measure. |
| `--coverage-driver=<name>` | Force a driver: `xdebug`, `pcov`, `native`, or `nothing`. |
| `--coverage-native-mode=<mode>` | Native driver mode (default `strict`). |
| `--coverage-report=<format>[:<path>]` | Report format (`text`, `html`, `clover`). When `path` is omitted the report is printed to stdout. A bare `--coverage-report` means `text`. An unknown format or a file path without a directory is refused before any suite runs; streams such as `php://stderr` are accepted. |
| `--coverage-diff[=<range>]` | Bare: per-file covered/uncovered lines in the `text` report. With a git range (`origin/main...HEAD`): measure only the lines it changed. |
| `--coverage-path=<dir>` | Measure every PHP source under `dir`; files no test loaded count at zero. |
| `--coverage-floor=<percent>` | Fail the run when covered statements are below `percent`. |
| `--coverage-classes` | Fail the run when a class, trait or enum has no covered statement. |
| `--coverage-export=<path>` | Write the raw coverage snapshot JSON (before report filtering) to `path` for later merging across shards. |
| `--coverage-merge=<glob>` | Merge exported snapshot JSON files (comma-separated paths or glob patterns) and run reports/gates without executing suites. |

Example — native driver, text report to stdout, scoped to suite `8`:

```bash
php -d opcache.enable_cli=0 bootgly test 8 \
   --coverage-driver=native \
   --coverage-report=text
```

The native driver requires `opcache.enable_cli=0` so that source files are not pre-compiled before the coverage filter can instrument them. Interpreter options you pass this way (`-d`, `-n`, `-c`) are carried into the run even when an AI-agent environment makes `bootgly test` re-invoke itself.

## Benchmarks

The `benchmark` subcommand runs performance cases under `benchmarks/`:

```bash
php bootgly test benchmark <CASE> --opponents=bootgly --loads=<set>:*
```

Use `--help` after the case name to inspect runner-specific options:

```bash
php bootgly test benchmark <CASE> --help
```

## Static analysis

Test files must remain free of static-analysis errors. Run PHPStan with the project configuration after writing or changing tests:

```bash :toolbar="true";
vendor/bin/phpstan analyse -c @/phpstan.neon
```

## Tests that launch a server :version="v1.6.0";

A test that starts a server in another process has to choose its port first. `Ports::reserve()`
gives one from outside the range the system hands out by itself, so nothing takes it before the
server does, and `Ports::await()` returns once the server really serves it. On a machine where that
range is nearly every port (`1024 65535`) there is none outside it: the port is only less likely to
be taken.

```php
use Bootgly\ACI\Tests\Ports;

$port = Ports::reserve();
$Process = proc_open([PHP_BINARY, 'server.php', (string) $port], [], $pipes);

yield assert(
   assertion: Ports::await($port),
   description: 'the server serves its port'
);
```

Do not bind port `0`, read its number and close it: until the server binds that port, any other
process may get it.

## Common patterns

- Re-run a failing test in isolation with `php bootgly test <suite> <case>` before pushing.
- Hunting one failure in a suite? `php bootgly test <suite> --fail-fast` stops at the first red case; without it the suite always runs to its end.
- A test that fails now and then? `php bootgly test --retry=1` reports it as flaky instead of stopping your build — then fix it.
- Want the case names in a CI log? `php bootgly test --output=case`.
- Gate a branch on its own changes: `php bootgly test --coverage --coverage-path=Bootgly/ --coverage-diff=origin/main...HEAD --coverage-floor=90` (see [Code Coverage](/testing/deep/coverage/overview/)).
- For CI, prefer the global form `bootgly test` — `proc_open` subprocesses inherit CI environment variables (e.g. `GITHUB_ACTIONS`), which can change suite registration if your tests rely on `Environment::CI_CD`.

## Reference

### Output levels

`Bootgly\ACI\Tests\Suite\Outputs` — the depth of the human list output, a string-backed enum whose values are the `--output` levels: `Outputs::Suite` (`'suite'`), `Outputs::Case` (`'case'`) and `Outputs::Assertion` (`'assertion'`).

```php
public static Outputs $output = Outputs::Assertion;
```

`Suite::$output` — the level every Suite and Tester of the process renders at. `TestCommand` sets it from `--output` (or its default); anything that drives Suites outside the runner keeps `Outputs::Assertion`. At `Outputs::Suite` a Suite prints only its failed cases, framed by its header, and the runner prints each suite's line. It never mutes the JSON document nor changes `Suite::$quiet` (the heatmap's switch), so `--fail-fast` keeps stopping at the failing case.

### Results

`Bootgly\ACI\Tests\Results` — the static collector behind the agent document. `TestCommand`
turns `Results::$enabled` on when `Agent::detect()` reports an agent and stores that agent's name
in `Results::$agent`. Its public data is `$cases` (every recorded case), `$suitesTotal`,
`$suitesFailed`, `$suitesSkipped`, `$suitesPassed`, `$assertions` and `$durationMs`, plus
`$coverage` — the outcome of a coverage gate (`null` when none ran), see below — and `$retry`, what
ran again (`null` when nothing could).

```php
public static function record (string $suite, int $case, string $file, string $status, null|string $message = null, float $elapsedMs = 0, array $skips = []): void
```

Records one test case. `$status` is `'passed'`, `'failed'` or `'skipped'`; `$message` carries the
failure help, or why a case was skipped without running (`not reached`, `ignored`), and stays `null`
otherwise; `$elapsedMs` is rounded to two decimals as it is stored; `$skips` lists the descriptions
of the assertions the case skipped.
It returns immediately while `$enabled` is `false`, so a human run pays nothing for it.

```php
public static function compile (): array
```

Folds the recorded cases and the suite tallies into the result array — exactly the structure of the
JSON document above, `failures` included only when a case failed and `skips` only when a case
skipped an assertion. When a coverage gate ran, a
`coverage` key carries `$coverage` (`{"gate":"passed"|"failed"|"skipped","failures":[…]}`) and a
failed gate turns `result` into `failed`; a coverage measurement that fails (an unreadable
`--coverage-path`) is reported the same way, gate or not. The case counts are derived from
`$cases`, and `suites.skipped` from `total − failed − passed`, so a `--fail-fast` run reports the
suites it never reached instead of shrinking its total (it falls back to the incremental
`$suitesSkipped` if that subtraction ever goes negative).

```php
public static function encode (): string
```

`compile()` as a single-line JSON document (`JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE`)
terminated by a newline — what the runner writes to `stdout`.

### Ports

`Bootgly\ACI\Tests\Ports` — ports for the servers that tests launch.

```php
public static function reserve (string $transport = 'tcp'): int
```

Chooses a port of `tcp` or `udp` that is free on every local address, outside the ephemeral range of
the kernel when that leaves room for it. It is not held, and never given twice by one process. `udp` needs `ext-sockets`. Throws
an `InvalidArgumentException` for another transport and a `RuntimeException` when no port is free.

```php
public static function await (int $port, float $seconds = 10.0): bool
```

Waits until something serves that TCP port of `127.0.0.1` and returns whether it does. A connection
that is accepted and closed at once does not count: a server that starts opens its port for an
instant only to see whether it is taken.

```php
public static null|array $range = null;
```

The first and the last port to choose from, when the default does not fit the machine.

### Suites\Durations

`Bootgly\ACI\Tests\Suites\Durations` — per-suite wall-time duration ledger behind `--durations`, `--durations-in` and `--durations-out`.

```php
public function record (string $directory, float $milliseconds): void
```

Records one suite's elapsed wall time in milliseconds under its normalized directory key.

```php
public function rank (int $limit = 10): array
```

Returns up to `$limit` suites sorted descending by duration (tie-broken alphabetically; `<= 0` returns all).

```php
public function format (int $limit = 10): string
```

Renders the slowest-suites table with seconds and share of cumulative suite time.

```php
public static function read (string $path): self
```

Reads and validates a versioned JSON durations ledger (`version: 1`). Throws `RuntimeException` on unreadable or malformed files.

```php
public function write (string $path): void
```

Persists the sorted ledger atomically via sibling temp file and `rename()`; refuses symlinks and unwritable directories.

### Suite\Test

```php
public private(set) null|int $retry;
```

`new Test(…, retry: N)` — how many times this case runs again when it fails, `null` (the default)
for never. A value below `1` throws an `InvalidArgumentException`, so the suite fails to load. The
HTTP server and HTTP client `Test` classes take the same parameter.

| Situation | What happens |
| --------- | ------------ |
| `--retry=N` is also given | The case keeps its own number, and its suite is not one of the three. |
| Another case of the suite failed too | The suite failed. With `--retry=N` it runs again whole. |
| Some case of the suite was not reached | The suite failed — the HTTP client harness, for one, stops at its first failure. |
| The process of the suite died, during a case or after them all | The suite failed, and the death is named. With `--retry=N` it runs again whole. |
| `--fail-fast` | The run stops at that failure and nothing runs again. |

### Suites\Retries

`Bootgly\ACI\Tests\Suites\Retries` — what failed in one run and what running it again proved, behind
`--retry` and `Test->retry`.

| Option | Behavior |
| ------ | -------- |
| `--retry=N` | A positive integer. A bare `--retry`, `0`, a number that does not fit an integer or any other value is refused before a suite runs. |
| `--retry=N --fail-fast` | Refused: a retry waits for the whole run. |
| `--retry=N` without `--parallel` | Every suite runs in a worker process, one at a time, so that a failed one can be ended whole. |
| An interrupted run (`SIGINT`, `SIGTERM`) | Starts no retry and keeps its failures. |
| `--coverage`, `--durations` | A suite counts by the attempt that passed. When only a case ran again, its suite keeps what it measured and the lines of the attempt that passed are added. With `--retry` and `--coverage` together, each suite is measured in a process of its own, so a project of many small suites takes longer. |

A retry has to prove that everything that failed in the attempts before it ran again and passed.
Otherwise it counts as a failure:

| What had failed | What proves it |
| --------------- | -------------- |
| An assertion | The same assertion of that case ran. One that was **skipped**, or that the case ended before, proves nothing. |
| An exception, in the case or in the teardown of its fixture | The case got past the point where it had thrown, or ran to its end and skipped nothing new. |
| The process died in a case (`exit`, a fatal error, a signal) | That case ran, and skipped no assertion. |
| The process died and nobody knows in which case, or after the last one; or the suite counted a failure and recorded none | Every case ran, but for what the first attempt had itself skipped. |
| Something outside the cases — the boot of a server, a teardown | The suite got past it: at least one case ran, and every case that had run was reached again. |

A worker process that dies when its suites are over belongs to no suite: the run fails and names it,
with `--parallel` as with `--retry`.

```php
public function hold (array $report, int $case = 0): bool
```

Holds the report of a suite that failed when something of it runs again; `false` when its failure is
final.

```php
public function judge (array $report, int $case = 0): bool
```

Judges one retry of what is held; `true` when it passed.

```php
public function format (): string
```

Renders the block of the human summary. `annotate ()` and `digest ()` render the GitHub Actions
warnings and the lines of the job summary.

### Suites\Scheduler

`Bootgly\ACI\Tests\Suites\Scheduler` — deterministic LPT scheduler and CI shard partitioner behind `--shard` and `--parallel`.

```php
public static function parse (string $specification): array
```

Parses and validates a `K/N` shard specification (`1 <= K <= N`), returning `[part, total]`. Throws `InvalidArgumentException` otherwise.

```php
public static function detect (): int
```

Detects logical CPU cores (`/proc/cpuinfo`, falling back to `sysctl -n hw.ncpu` on Darwin or `nproc`, default `2`).

```php
public function plan (null|int $part = null, null|int $total = null): array
```

Builds the ordered list of `[index, directory, weight]` entries — all suites when `$part`/`$total` are `null`, or one LPT-balanced shard preserving original 1-based suite indices.

### Suites\Workers

`Bootgly\ACI\Tests\Suites\Workers` — persistent worker pool with dynamic work-stealing and isolated per-slot storage.

```php
public function execute (array $plan, Closure $Handler, null|Retries $Retries = null): int
```

Executes `$plan` across up to `$concurrency` persistent worker subprocesses, invokes `$Handler` with each completed suite report, collects raw `Coverage\Snapshot` files on clean shutdown when `$coverage` is enabled, and returns the count of unstarted suites after a `--fail-fast` abort. With `$Retries`, what it holds runs again once the plan is over, one at a time and each in a worker of its own; `$Handler` receives every attempt, numbered by `attempt`.
