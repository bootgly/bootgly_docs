# Console Platform

The Console platform (`bootgly/bootgly-console`) is Bootgly's **opinionated TUI layer** over the CLI interface: an application shell for full-screen terminal apps ([App](/manual/Console/App/overview/)) and a module for terminal games ([Game](/manual/Console/Game/overview/)).

The starter kit tracks it, like Web, as a git submodule. A fresh kit sets every platform up without asking (`--platform=` narrows that first run); afterwards, a run only adds the platforms `--platform=` names — a platform you removed stays removed (see [Getting started](/guide/getting-started/overview/)).

## Installing the platform

The canonical installer already sets it up — every platform comes initialized:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

## How it boots

The kit launcher boots the platforms **before** the Bootgly platform, because command routing (e.g. `project <Name> start`) happens inside the Bootgly autoboot — Console projects need the platform autoloader already registered:

```php
// <kit>/bootgly (excerpt)
foreach (['Console', 'Web'] as $platform) {
   if (is_file(__DIR__ . "/{$platform}/autoboot.php") === true) {
      @include __DIR__ . "/{$platform}/autoboot.php";
   }
}

$booted = (@include __DIR__ . '/Bootgly/autoboot.php');
```

`Console/autoboot.php` defines the platform constants and registers the autoloader of the `Console\` classes — with no Bootgly dependency, since Bootgly is not loaded yet:

- `CONSOLE_ROOT_BASE` / `CONSOLE_ROOT_DIR` — the platform folder, without and with the trailing separator;
- `CONSOLE_WORKING_BASE` / `CONSOLE_WORKING_DIR` — the same folder, unless a launcher defines both before the include;
- `CONSOLE_VERSION` — the platform release.

The autoloader tries `CONSOLE_WORKING_DIR` first and falls back to `CONSOLE_ROOT_DIR` when they differ.

The platform root, the `Console` class, implements `Bootgly\API\Platform`, so it can only exist once Bootgly's own autoloader does: `Bootgly::autoboot()` creates it right after, before routing any command, defines the global `Console` constant and boots it:

```php
// inside Bootgly::autoboot(), for each installed platform
define('Console', new Console);   // class Console implements Bootgly\API\Platform
Console->autoboot();
```

When `Console/autoboot.php` runs after Bootgly instead — Composer loads a dependency's `files` before the package's own, so `vendor/autoload.php` alone (static analysis, a script) boots Bootgly first — the file mounts the root itself, through the same step:

```php
if (defined('Bootgly') === true) {
   Bootgly::mount('Console');
}
```

Such a script needs no `scripts/autoboot.php` entry: with no `bootgly` launcher defining the working directory, a script outside Bootgly's own root boots in external script mode (**[The validation gate](/manual/CLI/Scripts/overview/#the-validation-gate)**).

That order is too late for commands: Bootgly routes the command while it boots, before the platform's `autoboot.php` runs. A launcher that runs commands includes the platform's `autoboot.php` before Bootgly, as the platform and kit launchers do. A Bootgly older than 1.1 has no `mount()`, so the platform refuses it with a `LogicException`.

A platform whose `autoboot.php` did not run (not installed) is skipped, a `Console` constant that already exists is left alone (a platform release older than 1.1.0 still creates its own root; that allowance goes in 2.0.0), and a root class that cannot be loaded or does not implement `Bootgly\API\Platform` stops the boot with an `Exception` that names it.

The platform is a **class library** over `Bootgly\CLI`: there are no process-wide workables — each app boots per project, through its `.Project.php` signature.

## Console projects

A Console project is a regular Bootgly project bound to the `CLI` interface. Register it in the consumer `projects/Bootgly.projects.php`, keyed by its path under `projects/`:

```php
return [
   'Demo/Snake' => ['interfaces' => ['CLI']],
];
```

And give it a `.Project.php` signature whose `boot` closure runs the app:

```php
use Bootgly\API\Projects\Project;

use Demo\Snake\Snake;


return new Project(
   name: 'Snake',
   description: 'Classic Snake game — Console platform Game module demo',
   version: '1.0.0',
   author: 'Bootgly',
   exportable: true,
   boot: function (array $arguments = [], array $options = []): void
   {
      $Snake = new Snake;
      $Snake->run();
   }
);
```

Start it as any project:

```bash :toolbar="true";
php bootgly project Demo/Snake start
```

The platform ships **exportable projects** under `Console/projects/` — the Snake, Pong and Invaders games. A fresh kit imports them into `projects/Demo/` by itself, as living guides: start one, read it, or copy it under a new path:

```bash :toolbar="true";
php bootgly projects create MyGame --from=Demo/Snake
```

The copy renames only its signature file: its classes still declare `Demo\Snake\…` and keep loading from the original example until you rename that namespace after the new path (`namespace MyGame;`).

## Headless runs

Interactivity is decided once, at boot, by `BOOTGLY_TTY`: true when **STDIN** is a terminal. Piping the output (`| head`) does not change it — the TUI still takes over the terminal. Set `BOOTGLY_TTY=0` to force a headless run: an [App](/manual/Console/App/overview/) renders one frame and returns, a [Game](/manual/Console/Game/overview/) runs one tick and draws one frame, and the command exits — the smoke test for scripts, CI and AI agents:

```bash :toolbar="true";
BOOTGLY_TTY=0 php bootgly project Demo/Snake start | head -40
```

The frame keeps its escape sequences (cursor moves, colors). `BOOTGLY_TTY=1` forces the opposite — an emulated terminal behind a non-terminal STDIN, such as a WebAssembly runtime fed by xterm.js; any other value falls back to checking STDIN.

## Agent skill

The platform ships an agent skill for AI coding agents, `bootgly-build-console`, inside the package: `Console/templates/projects/.agents/skills/bootgly-build-console/SKILL.md`. `bootgly kit boot` — which the first `projects create` or `import` runs — lays it down in `<kit>/projects/.agents/skills/` (bridged at `<kit>/.agents/skills/` and mirrored into every booted `projects/<Name>/.agents/skills/`), beside the framework's own `bootgly-*` skills, and refreshes it whenever the platform release ships a different one: it is machine-managed, so do not edit it. It extends `bootgly-build` for Console work: picking between a command, an App and a Game, the two shells, the `BOOTGLY_TTY=0` smoke test and tests that drive views without a terminal.

---

## Reference

```php
public function autoboot (): void
```

Boots the Console platform singleton (the global `Console` constant) — the one method of the `Bootgly\API\Platform` contract, called by `Bootgly::autoboot()`. Guarded: booting twice throws an `Exception`. The platform itself registers no workables — apps boot per project.
