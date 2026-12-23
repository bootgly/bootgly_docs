# Kit CLI

The kit you installed is a delivery vehicle: you never commit to it, everything of yours at its
root (`.agents`, `projects/`, `storage/`, `scripts/`, `tests/`, `*.local.md`, `*.override.md`) is ignored by git, and every kit
**release** is a tag pinning one coherent set of Bootgly Platform versions — framework, Console,
Web. `bootgly kit` is the kit's own command: `boot` lays down the directories a kit runs on, and
`upgrade`, `downgrade` and `list` move it between releases — forward, back, and a look at them. No
`git pull`: the same verbs work on a cloned kit and on a kit generated from the GitHub template,
whose squashed history has no upstream to pull from.

## Boot the resource directories

```bash :toolbar="true";
bootgly kit boot
```

A kit runs on three directories of yours: `scripts/` (copied from the framework's template),
`storage/` (created with its layout — `cache/`, `logs/`, `pids/`, `temp/`, … — the framework
ships no template for it; `sessions/` and `security/` are created by their owners, locked down) and `projects/` (seeded with an empty registry — the
framework's own Demos are never listed in a kit). `kit boot` lays down whichever is missing and
never touches one that exists; a copy that fails leaves nothing half-laid, and the registry comes
last, so a boot that fails leaves the kit unprepared for the next run to complete. You rarely run it by hand: the first `projects create` or `projects import` on a fresh
kit boots it for you.

The one exception is the agent rules — `projects/AGENTS.md`, `projects/.agents/rules/` and the
`bootgly-*` skills in `projects/.agents/skills/` (bridged at the kit root via `.agents ->
projects/.agents` and mirrored physically into every booted `projects/<Name>/.agents/`), the
Bootgly rules and recipes adapted for the AI agents that build your projects: the
framework's skills (`bootgly-project`, `bootgly-build`, `bootgly-config`, `bootgly-test`,
`bootgly-review`) plus a `bootgly-build-<platform>` from each platform package set up in the kit
(`bootgly-build-console`, `bootgly-build-web`). A platform set up with `projects create --platform=`
brings its skill at once; one set up or removed any other way does on the next `kit boot`. They are
Bootgly's: `kit boot` lays them down and rewrites them whenever they differ from the pinned
framework's and platforms' templates, so do not edit them (and prunes any legacy skill links
left by older releases). It recognizes them by a stamp — the first
line of `AGENTS.md`, the line under each skill's frontmatter — and leaves anything unstamped alone: an
`AGENTS.md` of yours in their place (the boot says so), and everything else you keep in
`projects/.agents/`, your own skills included. An `AGENTS.md` of yours takes over the whole set: the
boot then lays and refreshes none of it, rules and skills alike, and the stamped skills already there
stay until you remove them. What is stamped is replaced whole, `.agents/rules/`
included: keep nothing of yours inside it. The `bootgly-` skill prefix is reserved, so name your own
skills otherwise: one of yours already under a name Bootgly ships is kept, and that Bootgly skill is
not laid (the boot says so too — rename yours and the next boot lays it). `kit boot --agents` lays
down only the rules, skills, kit-root `.agents` link and booted projects' `.agents/` mirrors (even
before `projects/` exists); `--resources` lays down only the directories. `bootgly project <Name> boot`
requires `kit boot` ready first and equips each booted project with an initial `AGENTS.md` (yours to
extend) and a gitignored physical `.agents/` mirror.

## See what you can move to

```bash :toolbar="true";
bootgly kit list
```

The releases the kit can move to, newest first, with where the kit stands:

```text
╔═══════════════╤═════════╤═════════╗
║ Release       │ Commit  │ Status  ║
╟───────────────┼─────────┼─────────╢
║ v1.0.0        │ f8bf626 │ newer   ║
║ v1.0.0-rc.1   │ 56d0082 │ current ║
║ v1.0.0-beta.6 │ c994f0a │ older   ║
╚═══════════════╧═════════╧═════════╝
```

"Newest" is Semantic Versioning precedence, not text order: `v1.0.0` ranks above its own
`v1.0.0-rc.1`, `beta.10` above `beta.9`, and a `v1.1.0-beta.1` kit is never dragged back to a
`v1.0.0` stable. A kit a few commits past a release shows `current (+2 commits)`; a kit whose own
commit no tag reaches (generated from the template) shows `current (by the Bootgly pin)` — the
release its framework submodule delivers.

## Upgrade

```bash :toolbar="true";
bootgly kit upgrade
```

Without an argument a kit on a stable release (or on no release) moves to the **newest stable**
release — pre-releases are never picked automatically. A kit already on a pre-release follows its
own pre-release line up to the stable release (and any newer stable past it), never jumping onto
another version's pre-release. The command fetches the release tags,
checks the kit out at the tag and lets the submodules (`Bootgly/`, `Console/`, `Web/`) follow the
pins that tag records — a platform you never set up stays that way. Your `projects/`, `storage/`
and every other ignored directory are yours: a move never writes into them — except the
agent rules (`AGENTS.md`, `.agents/rules/`, the stamped `bootgly-*` skills, the kit-root `.agents`
link and booted projects' `.agents/` mirrors), which the new release
lays down again (or removes, when it predates them) — and the one case where a release carries a
file at such a path is refused by name before anything moves. Upgrading **from** a release that
predates the rules runs that release's code, which knows nothing of them: run
`bootgly kit boot --agents` once afterwards.

The global `bootgly` command is not part of the kit, so an upgrade leaves it as it is. Run
`php bootgly setup` again when the release notes ask for it, as those of v1.5.6 do: see
[Install Bootgly CLI globally](/guide/getting-started/overview/#install-bootgly-cli-globally).

Name a release (stable or pre-release) to go exactly there, with or without the `v`:

```bash :toolbar="true";
bootgly kit upgrade v1.0.0
bootgly kit upgrade 1.0.0
bootgly kit upgrade v1.5.0-alpha.1
```

Running it again is an explicit no-op — "The kit is already on the newest release" (or "newest
stable release" when newer pre-releases exist) — and exits 0. A kit a few commits past the target
release is *returned* onto it (the command says so).

While it moves, the command prints the release's notes (its annotated tag's message) and the lines
git writes — the checkout, the submodules following their pins — as text: Output markup is not
rendered, a byte that is not UTF-8 appears as `?`, and a control character a remote wrote appears
as a visible escape (`\u001b`, `\u009b`). In the notes every control character but the line break
is escaped (a TAB shows as `\t`). In git's lines — a tag name, a submodule path, a remote's
message — a carriage return (git's progress repainting) is dropped, and every other control
character but TAB is a visible escape. Under `--json` the notes come the same way, as `notes`.
`-v` also prints the tag fetch that `list`, `upgrade` and `downgrade` start with, the same way.
This holds for a UTF-8 terminal: one outside UTF-8 mode can read bytes of valid UTF-8 text as
control characters. Since 1.0.12.

## Downgrade

Something broke after moving up? Go back in one command:

```bash :toolbar="true";
bootgly kit downgrade
```

Without an argument a kit on a stable release moves to the **previous stable** release (skipping
intermediate pre-releases and stopping at the earliest stable); a kit on a pre-release steps back
one tag at a time. With an argument, it moves to that named release. The verbs are honest about
direction: `upgrade` to an older release is refused with the `downgrade` line to run instead, and
vice versa.

## When it stops

The command refuses, naming what is in the way, whenever a move could lose something that is not
the kit's to lose:

- **Uncommitted changes to the kit's own files** — every path is listed; commit or stash them.
  A dirty `projects/App` is never one of them: it is ignored by the kit and cannot block.
- **A file the release would overwrite** — untracked or ignored alike (git overwrites an ignored
  file in silence, and everything of yours is ignored): only the very paths the release carries;
  an unrelated file, even inside a directory the release brings, survives the move.
- **A submodule moved, edited or with its pin staged by hand** — the release cannot follow a
  checkout someone chose on purpose.

Two situations ask before going on, and `--yes` answers for you (scripts, agents, CI):

- **Running instances.** They keep the files they loaded until restarted, so the command names
  them and asks. Stop them first (`bootgly project <Name> stop`) or reload them after
  (`bootgly project <Name> reload`).
- **Crossing a major version** (`1.x` → `2.x`, or back).
- **A release that predates this command.** Moving below the first release that shipped
  `bootgly kit upgrade` leaves a kit with no `upgrade` verb to come back with — the command says so
  and prints the way back: `git checkout <release>` then `git submodule update`, in the kit.

```bash :toolbar="true";
bootgly kit upgrade --yes
```

## Scripts and agents

`--json` turns every run — list, move, no-op or refusal — into one JSON document and asks nothing:
a confirmation that would be needed becomes a refusal until `--yes` is passed.

```bash :toolbar="true";
bootgly kit list --json
bootgly kit upgrade --json --yes
```

```json
{
  "command": "kit",
  "verb": "upgrade",
  "kit": "/srv/app",
  "status": "moved",
  "reason": null,
  "remote": "origin",
  "fetched": true,
  "current": { "tag": "v1.0.0-rc.1", "version": "1.0.0-rc.1", "commit": "56d0082…", "distance": 0, "source": "tag" },
  "target":  { "tag": "v1.0.0", "version": "1.0.0", "commit": "f8bf626…", "distance": 0, "source": "tag" },
  "releases": [ { "tag": "v1.0.0", "version": "1.0.0", "commit": "f8bf626…", "current": false }, "…" ]
}
```

`status` is `listed`, `moved`, `noop`, `refused` — or `partial`: the checkout did not fully land (git
reports success with part of a tree unwritten — a read-only directory, a full disk) or the
submodules could not follow (the document then carries the `git submodule update` to run, or the
`git checkout` that goes back). A refusal carries `reason` (and `detail`), the guards add `blockers`
(what, paths, fix), a live instance adds `running`, a release below the command's first one adds
`predates: true`, `added: true` says the `bootgly` remote was created by this run, `verified`
says the releases were checked against what the canonical remote advertises (a tag from a fork or
a mirror is never a release), `mixed: true` on a `list` says a submodule sits off the kit's pin
— a move that did not complete, reported as `partial` again on every retry until it is repaired —
and `agents` on a move says what happened to the agent rules: `refreshed`, `removed` (the release
predates them), `kept` (the files in their place are yours) or `failed`.

## Kits generated from the GitHub template

A kit created with "Use this template" has one squashed commit and no remote pointing at
`bootgly/bootgly.kit`. The first `upgrade` adds that remote as `bootgly`, fetches its releases,
locates the kit by the framework release its `Bootgly/` submodule pins, and moves it like any
other kit. From then on it is a kit on a release.

## Coming from a kit installed before this command

A kit whose framework predates `bootgly kit upgrade` has no such verb yet. Move it once by hand onto
the first release that ships it — every move after that is the command:

```bash :toolbar="true";
git fetch --tags
git checkout refs/tags/v1.0.0-rc.1
git submodule update
```

> [!NOTE]
> The command runs out of the very files it replaces, so the checkout is the last thing it does:
> nothing is loaded from the kit after it — the agent rules are re-laid by the new release's
> launcher, in a process of its own. Do not interrupt the two steps that follow "Upgrading
> the kit" — if the submodules fail to follow, the command prints the `git submodule update` to
> run, and the `git checkout` that goes back.

## Reference

```php
bootgly kit upgrade [<release>] [--json] [--yes]
```

Move the kit to the newest stable release (or the newest release in its line when already on a
pre-release) — or to `<release>`, any stable or pre-release tag name with or without its `v`
(`v1.0.0`, `1.0.0`, `v1.5.0-alpha.1`). A release older than the current one is refused with the
`downgrade` command to run instead.

```php
bootgly kit downgrade [<release>] [--json] [--yes]
```

Move the kit to the previous stable release (or the previous tag when already on a pre-release) —
or to `<release>`. A release newer than the current one is refused with the `upgrade` command to
run instead. A kit that is on no release (and has no framework pin to be located by) must name the
release.

```php
bootgly kit boot [--resources] [--agents]
```

Lay down the kit's resource directories — the framework's `scripts/` template, the `storage/`
layout, and `projects/` with the empty registry — each only where it does not exist yet; then the
agent rules (`projects/AGENTS.md`, `projects/.agents/rules/`, the stamped `bootgly-*` skills in
`projects/.agents/skills/`, the kit-root `.agents -> projects/.agents` link, and booted projects'
physical `.agents/` mirrors), rewritten whenever they differ
from the framework's and platforms' templates while they carry the stamp. `--resources` lays down only
the directories, `--agents` only the rules and skills (and fails when it cannot write them; a file of yours in their place is a skip, not
a failure); both flags, or neither, lay down both. Refused in the framework checkout, whose directories are
the templates. No `--json` form.

```php
bootgly kit list [--json]
```

Print the releases the kit can move to, newest first, marking the current one — nothing moves.
Like the other verbs it fetches the release tags first, adding the `bootgly` remote to a kit that
has none pointing at the canonical repository.

Options — `--json` on every verb but `boot`, `--yes` on `upgrade` and `downgrade` only:

| Option | Meaning |
|---|---|
| `--json` | machine output: one JSON document, no confirmation asked (`--yes` or a refusal) |
| `--yes` | answer every confirmation of a move: running instances, a major crossing, a release that predates the command |

The releases come from the repository every kit descends from, `https://github.com/bootgly/bootgly.kit`,
through the remote that points at it — added as `bootgly` when none does — and only the tags that
repository advertises count: a tag from a fork or a mirror is never a release. A remote that
cannot be reached lets `list` show the releases already known locally, marked unverified; a move
waits until the repository is reachable again.

The releases remote must use `https://` or `file://` without credentials, SSH, or a local path:
credentials in its URL, a remote helper (`ext::` runs a command) or a plaintext transport is
refused with the `git remote set-url` that fixes it — credentials are judged on the URL the kit
stores, so a token your own `insteadOf` rule adds is accepted — and a remote whose host part is
ambiguous (`?` or `#` before the `@`, an scp-like `evil:x@github.com:…`) or that names a helper
is never taken for the canonical repository. Every fetch runs under
`GIT_ALLOW_PROTOCOL=file:https:ssh`, which beats the `protocol.<name>.allow` configuration; a
`GIT_ALLOW_PROTOCOL` you export only narrows it.
Since 1.0.10.

```php
Bootgly\ABI\Data\SemVer::parse (string $version): null|SemVer
```

The value behind the ordering: a Semantic Versioning 2.0.0 primitive (optional leading `v`),
`null` when the string is not a version. `compare (SemVer $Other): int` orders two versions by
§11 precedence — build metadata never counts.

```php
Bootgly\ACI\VCS->__construct (string $path, null|string $binary = null)
```

The git module the command is built on — with `SemVer`, the only dependency created for it:
`$VCS->Git` runs one git command per child process without a shell (`execute()`, `query()`,
`resolve()`, `describe()`, `inspect()`, `fetch()`, `checkout()`), `$VCS->Tags->list()` reads the
version-shaped tags newest first with their commits and `read()` an annotated tag's notes,
`$VCS->Remotes` lists, finds and adds remotes, `$VCS->Submodules` inspects and updates the
submodules the tree declares. `$VCS->Remotes->list()` returns each remote's URL raw, as configured
— credentials included: data to check and connect with, never text to show; display one only
through `Remotes::redact()`.

To show a remote, or what a failed git command printed, without leaking a token:

```php
use Bootgly\ABI\Code\__String\Controls;
use Bootgly\ABI\Data\URI;
use Bootgly\ACI\VCS;
use Bootgly\ACI\VCS\Remotes;

$VCS = new VCS(__DIR__);

foreach ($VCS->Remotes->list() as $name => $URL) {
   echo "{$name}: " . Remotes::redact($URL) . "\n";
}

$status = $VCS->Git->fetch('origin');
if ($status !== 0) {
   // `output` is raw: drop the credentials of every URL, escape controls, keep its line breaks
   echo Controls::escape(URI::redact(mb_scrub($VCS->Git->output, 'UTF-8')), "\n");
}
```

```php
Bootgly\ACI\VCS\Git->execute (array $arguments, null|Closure $Callback = null, array $variables = []): int
```

Run one git command in the working tree — one child process without a shell, git's messages in
English (`LC_ALL=C`), no prompt, stdin from `/dev/null` — and return its exit status (`126` when the
process could not start). `$variables` are set on the child, over the caller's environment.
`$Callback` receives each line as it arrives, without its break, as text to show: a byte that is not
UTF-8 becomes `?`, a carriage return (git's progress repainting) is dropped, and every other control
character but TAB becomes a visible escape (`\u001b`), and the userinfo of every URL in it is
removed (`URI::redact()`) — a remote's URL that git repeats in a message
(`fatal: could not read Password for 'https://<token>@host'`) reaches the callback without its
credentials; only a URL that a line longer than `Git::TAIL` splits across two pieces keeps its
halves as they are. So the line is safe to `write()` to a UTF-8 terminal as is — its Output markup
is not defused: `Escaped::scrub()` it before a `render()`. `$output` keeps the raw bytes (the last
64 KiB, `Git::TAIL`, when a callback streamed them), credentials included, for parsing: display it
only through `Controls::escape(URI::redact(mb_scrub($Git->output, 'UTF-8')))`. Since 1.0.12 for
the callback contract.

```php
Bootgly\ACI\VCS\Git->transfer (array $arguments, null|Closure $Callback = null): int
```

Run one git command that talks to a remote under the network deadline (`Git::DEADLINE`) and the
transport allow-list (`Git::PROTOCOLS`, `file:https:ssh`, set as `GIT_ALLOW_PROTOCOL` on the
child — narrowed to the transports an inherited `GIT_ALLOW_PROTOCOL` also names). `fetch()` and `Tags->probe()` go through it; `Submodules->update()` deliberately does not,
so git's own `protocol.file.allow=user` stays in force for submodules.

```php
Bootgly\ACI\VCS\Git->clone (string $URL, string $target, null|Closure $Callback = null): int
```

Clone a repository through `transfer()`, with option parsing ended before the URL, run from the
working tree the `Git` instance was built on (a relative URL or target is read against it). The
allow-list stops transports, not credentials: screen an untrusted URL first.

```php
Bootgly\ACI\VCS\Remotes::screen (string $URL): null|Bootgly\ACI\VCS\Remotes\Refusals
```

Screen a repository URL against the transports a fetch may use: `null` when it is admitted, or the
reason it is refused — `Malformed`, `Helper`, `Plaintext`, `Unsupported` or `Credentials`.

```php
Bootgly\ACI\VCS\Remotes::redact (string $URL): string
```

The URL for display, without its credentials: the userinfo of a `scheme://` URL is dropped by
`URI::redact()` (a lone name may be a token), except an SSH login without a password
(`ssh://git@host/…` keeps `git@`); an scp-like `user:password@host:path` loses its
`user:password@`; other scp-like addresses (`git@host:path`) and paths come back unchanged. Display
only — it says nothing about which host is dialed: `screen()` the URL first.

```php
Bootgly\ABI\Data\URI::redact (string $text): string
```

Remove the userinfo of every URL in a text, for display: each `scheme://` authority (up to the next
`/`) loses everything up to its last `@` — `https://user:secret@host/p` becomes `https://host/p`,
`redis://:secret@127.0.0.1:6379/0` becomes `redis://127.0.0.1:6379/0`, and prose with several URLs
has each one cleaned. A text without `@` or `://` comes back unchanged. It is not a parser or a
validator, and it errs on the safe side: an `@` after `?` or `#` but before the next `/` also cuts.

## Next references

- **[Logs CLI](/guide/logs/overview/)** — follow the instances you reload after a move.
- **[Console Platform](/guide/console-platform/overview/)** — console projects and their lifecycle.
