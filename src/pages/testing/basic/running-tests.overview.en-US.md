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
| `suites.skipped` | `int` | `total − failed − passed`: every registered suite that reported no outcome — the 113 a targeted run never asked for, and the ones a `--fail-fast` run never reached. |
| `suites.passed` | `int` | Suites that ran to the end with no failure. |
| `cases.total` | `int` | `failed + skipped + passed`: every registered case of the suites that loaded — the ones that ran and the ones the run never reached (skipped, `not reached`). The cases of a suite that never loaded are unknowable, so nothing is counted for them. |
| `cases.failed` / `cases.skipped` / `cases.passed` | `int` | Per-status counts over the recorded cases. |
| `assertions` | `int` | Assertions executed across the suites that ran. |
| `duration_ms` | `float` | Wall time of the run, in milliseconds, rounded to two decimals. |
| `failures` | `array` | **Present only when at least one case failed.** One object per failed case: `suite` (the suite's name — its directory for a suite that never loaded, or that refused an unknown targeted case), `case` (its 1-based index), `file`, `message` (the assertion's failure help, or the cause the runner saw — a Throwable's class, message and origin, a timeout, an unreachable server) and `elapsed_ms`. A Throwable that escapes a suite is a failed case too: the case that was running — or the next case without a record, when it escaped between two cases — or `case: 0` with an empty `file` when no case had started or the suite never loaded. |
| `skips` | `array` | **Present only when a case skipped at least one assertion** (`Assertion->skip()` — a driver or service the host cannot run, say). One object per such case: `suite`, `case`, `file` and `assertions`, the skipped assertions' descriptions, one plain line each (`assertion #<n>` for one without a description). The case itself still counts as passed or failed: this key is what tells a case that ran every leg from one that skipped some. |

A failing run carries that last key, and lists **every** failure — `--fail-fast` is what reduces
it to the first one:

```json
{"result":"failed","agent":"1","suites":{"total":114,"failed":1,"skipped":113,"passed":0},"cases":{"total":2,"failed":1,"skipped":0,"passed":1},"assertions":7,"duration_ms":89.32,"failures":[{"suite":"Bootgly/WPI/Nodes/HTTP_Server_CLI/Request/Session/","case":4,"file":"4-session-regenerate.Test.php","message":"the session id changed but the payload did not follow","elapsed_ms":6.25}]}
```

Parse the last line of `stdout` and nothing else: the exit status is non-zero for a failing run,
and a run that produced no document leaves `stdout` empty, with the reason on `stderr`.

## Fail-fast

By default a run executes everything it was asked to run — every suite of a full run, every case of a targeted one — and reports every failure. Pass `--fail-fast` to stop at the first failing case instead:

```bash :toolbar="true";
php bootgly test --fail-fast
php bootgly test 23 --fail-fast
AI_AGENT=1 php bootgly test --fail-fast
```

`--fail-fast` is a bare switch (a value fails with an alert) and it decides the contract alone — `--view` never does, and neither does the agent mode. A suite that manages its own cases (the live E2E harnesses) stops where its runner decides; the run then stops at the end of that suite. Without `--fail-fast` the HTTP server harness runs every case even when one fails, times out or its request throws — it stops only when the server can no longer take a request, or when three consecutive timeouts are followed by an unanswered liveness probe (a server holding requests open on purpose still answers the probe, so the run goes on), and reports the rest as `not reached`; the HTTP client harness stays in lock-step with its mock server, so it stops at its first failure and reports the rest as `not reached`. The suites never reached are reported as skipped, in the summary line and in the agent document alike.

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

## Common patterns

- Re-run a failing test in isolation with `php bootgly test <suite> <case>` before pushing.
- Hunting one failure in a suite? `php bootgly test <suite> --fail-fast` stops at the first red case; without it the suite always runs to its end.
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
`$coverage` — the outcome of a coverage gate (`null` when none ran), see below.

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
public function execute (array $plan, Closure $Handler): int
```

Executes `$plan` across up to `$concurrency` persistent worker subprocesses, invokes `$Handler` with each completed suite report, collects raw `Coverage\Snapshot` files on clean shutdown when `$coverage` is enabled, and returns the count of unstarted suites after a `--fail-fast` abort.
