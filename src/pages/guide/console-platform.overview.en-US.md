# Console Platform

Build full-screen terminal apps — dashboards, tools, even games — with Bootgly's opinionated TUI platform. Zero dependencies, pure PHP.

## Set it up

The [canonical installer](/guide/getting-started/overview/) sets it up right away — every platform comes installed, with no question asked:

```bash :toolbar="true";
curl -fsSL https://bootgly.com/install | bash
```

## Your first TUI app

Create a project (interface **CLI**) with the wizard, then make its `.Project.php` boot a `Console\App`:

```php
use Bootgly\API\Projects\Project;

use Console\App;


return new Project(
   name: 'Hello',
   exportable: true,
   boot: function (array $arguments = [], array $options = []): void
   {
      $App = new App;

      $App->Screens->load(__DIR__ . '/screens');
      $App->Statusbar->left = ['Hello'];
      $App->Keymaps->bind('l', 'Logs', function () use ($App): void {
         $App->Screens->switch('Logs');
      });

      $App->boot();
      $App->run('Dashboard');
   }
);
```

Screens are plain files: a manifest plus one view per screen —

```php
// screens/screens.index.php
return [
   'Dashboard',
   'Logs'
];
```

```php
// screens/Dashboard.php
use Console\App;
use Console\App\Screens\Screen;

return static function (App $App, Screen $Screen): string {
   return "Dashboard — press ? for help, Ctrl+P for the palette";
};
```

Start it:

```bash :toolbar="true";
php bootgly project Hello start
```

You get the shell for free: alternate screen (your shell scrollback survives), `?` opens a help overlay generated from your keymaps, `Ctrl+P` opens a command palette over them, `q` quits with the terminal fully restored — including Ctrl+C.

## Play in the browser

The platform ships three complete games as exportable projects — play them right here (PHP WASM, no server):

<d-block-terminal
  engine="bootgly-cli"
  title="Console Games — live"
  commands="Snake:project Demo/Snake start|Pong:project Demo/Pong start|Invaders:project Demo/Invaders start"
  height="560"
>
Pick a game and press Run, then **click the terminal to focus it**. Enter starts, `q` quits. Snake: arrows steer, holding accelerates. Pong: hold ↑/↓, first to 5 wins. Invaders: ←/→ move, Space fires.
</d-block-terminal>

In your own kit, a fresh kit imports them into `projects/Demo/` automatically — run them natively:

```bash
php bootgly project Demo/Snake start
php bootgly project Demo/Pong start
php bootgly project Demo/Invaders start
```

They are compact references for the **Game** module: fixed-timestep loop, diff-rendered Canvas, held-key detection, scenes, sprite sheets and 2D math.

## Going deeper

- [Console](/manual/Console/overview/) — how the platform boots and how projects bind to it.
- [App](/manual/Console/App/overview/) — the app shell: Screens + Router, Keymaps, Statusbar, Toasts, Palette, Tail.
- [Game](/manual/Console/Game/overview/) — the game shell: Loop, Canvas (Block/Half/Braille), Keyboard, Scenes, Sprites and 2D math.
- Cookbook — build [Monitor](/cookbook/console/monitor/overview/), a live system dashboard on the App shell, and [Breakout](/cookbook/console/breakout/overview/), a game on the Game shell, step by step.
