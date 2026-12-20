# Wizard Component

The `Wizard` component is a declarative multi-step guided flow on the [Timeline](/manual/CLI/UI/Components/Timeline/overview/) spine: each step binds a label to a handler, and `run()` walks them forward-only with the timeline fixed at the top of the screen — past steps with a green `✔` (and their notes), the active one with a cyan `◉` and the upcoming ones muted in gray `○`. The step content is **nested inside the timeline**: the handler's editor renders through a nested output region — every content row carries the dim `│` guide and shifts into the content area — with the upcoming steps always visible below, no matter how many steps the wizard carries. It is the component behind the canonical project installer (`bootgly projects create`).

A live demo is available in the [showcase](/manual/CLI/UX/Components/Wizard/showcase/).

## Instance

Create an instance passing the terminal `Input` and `Output` (the UX composite signature — handlers reach both through the Wizard). The optional `title` heads the frame on every repaint:

```php
use const Bootgly\CLI;
use Bootgly\CLI\UX\Components\Wizard;

$Terminal = CLI->Terminal;

$Wizard = new Wizard($Terminal->Input, $Terminal->Output);
$Wizard->title = '@#Cyan: My installer @;';
```

## Adding steps

`add()` binds a label to a handler. The handler receives the Wizard and returns the step note — the short gray annotation rendered beside the completed label — or `null` for no note:

```php
$Wizard->add('Name', function (Wizard $Wizard): string {
   // ... ask something ...
   return $name;   // becomes: ✔ Name (App)
});

$Wizard->add('Build', function (Wizard $Wizard): null {
   // ... do work, no note ...
   return null;    // becomes: ✔ Build
});
```

## Running

`run()` walks the steps in order: each activation clears the screen, paints the title and the full frame — past + active steps, the guide-row content area, the upcoming steps — and anchors the cursor inside the content area (relative movements only, safe on scrolled and embedded terminals). The handler's editor renders right there, between the active step and the next one:

```text
│
✔ Name (App)
│
◉ Interface
│
│  Which interface?
│  (↑/↓ to move, Enter to confirm)
│
│  ❯ ○ CLI — Console app
│    ○ WPI — Web (HTTP) server
│
○ Confirm
│
○ Build
│
```

A guide caps the timeline on both ends — above the first step and below the last one — so the flow reads as coming from somewhere and going somewhere instead of starting and ending abruptly.

The content area is `reserve` rows tall (3 by default, plus one breathing guide on each side) — unused rows read as the connector. That height is a **starting size, not a ceiling**: content taller than it makes the area grow, pushing the upcoming steps further down instead of painting over them. Steps with a known taller editor still declare their height with `rows` on `add()` (e.g. a 5-line Select wants `rows: 6`), so the frame settles at once instead of growing row by row. While a handler runs, its components write through a nested [`Region`](/manual/CLI/Terminal/Output/Region/overview/) output: rows gain the guide automatically, the area grows by the line breaks passing through it, and `Terminal::$width` shrinks by the guide width, so width-aware components fit — and stay on one row, which is what keeps the growth counting straight — without knowing they are embedded. The Terminal's global `Output` is swapped to the same `Region` while the handler runs (and restored right after), so command-level code that reads `CLI->Terminal->Output` at call time nests too — no rewiring needed. One thing does not nest on its own: a **child process** (a `git` call, a build tool) inherits the terminal and writes straight to it, landing outside the guide column and tearing the frame open — pipe its stream back and write it line by line through the Output instead, and every row lands inside the region like any other content. Completion closes on a fresh screen with the final all-done vertical frame; a failure appends the final frame below, preserving the failed step's content and Alerts:

```php
$done = $Wizard->run();
```

It returns `true` when the flow completes and `false` when a step fails — or when called again (flows are one-shot) or with no steps.

## Components between steps

Handlers instantiate components directly with the shared IO — any component renders between the timeline points:

```php
use Bootgly\CLI\UI\Components\Textbox;

$Wizard->add('Name', function (Wizard $Wizard): string {
   $Textbox = new Textbox($Wizard->Input, $Wizard->Output);
   $Textbox->prompt = 'Project name';
   $Textbox->required = true;

   return $Textbox->ask();
});
```

The same works for `Select`, `Fieldset`, `Alert`, `Progress` — or raw output. See the [Textbox](/manual/CLI/UI/Components/Textbox/overview/) page for its options, search and confirmation modes. Data flows between steps through closure captures (`use (&$name)`).

## Dynamic branches

`add()` also works during `run()` — mid-run additions insert **right after the active step** (in add order), so a handler slots the steps of the branch it resolves before the upcoming ones. Declare the common steps upfront (they stay visible in gray) and branch in place:

```php
$Wizard->add('Interface', function (Wizard $Wizard) use (&$interface): string {
   // ... choose CLI or WPI ...

   // ? WPI flows get a Port step — slotted before the upcoming Confirm
   if ($interface === 'WPI') {
      $Wizard->add('Port', fn (Wizard $Wizard): string => /* ... */);
   }

   return $interface;
});
$Wizard->add('Confirm', fn (Wizard $Wizard): null => /* ... */);
```

A resolver step may also append a whole branch — the installer's Mode step adds the entire from-scratch, platform-import or git-import sequence once the user picks one.

## Failing a step

Throw any `Throwable` to fail the step and stop the flow: the step is marked with a red `✖`, later steps stay pending, `run()` returns `false` and the Throwable is exposed on `$Wizard->Throwable`. The message becomes the ✖ note — keep it a short slug and render rich context (an `Alert`) before throwing:

```php
$Wizard->add('Confirm', function (Wizard $Wizard): null {
   $Textbox = new Textbox($Wizard->Input, $Wizard->Output);

   if ($Textbox->confirm('Create the project?', default: true) === false) {
      throw new Exception('aborted');   // becomes: ✖ Confirm (aborted)
   }

   return null;
});
```

## Non-interactive output

On pipes and CI, no screens are cleared and no frames are printed: the title renders once and each transition appends one plain line — `◉ label` on activation, `✔ label (note)` on completion, `✖ label (note)` on failure — exactly the Timeline append behavior. Handlers' components degrade on their own (a `Textbox` reads one stdin line), so the same code runs interactively and in scripts.

## Reference

### Properties

```php
public Input $Input
```

The terminal Input shared with the step handlers' components.

```php
public Output $Output
```

The terminal Output shared with the step handlers' components.

```php
public string $title
```

Config. Heading repainted above the frame on interactive terminals — rendered once on non-interactive output. Default: `''`.

```php
public private(set) Timeline $Timeline
```

Data (read-only). The state and rendering spine — configure the state glyphs through `$Wizard->Timeline->glyphs`.

```php
public private(set) null|Throwable $Throwable
```

Metadata (read-only). The Throwable that failed the flow — `null` while none.

```php
public private(set) bool $finished
```

Metadata (read-only). Whether the flow ended (completed or failed).

```php
public int $reserve
```

Config. The default content area height, in guide rows, nested between the active step and the next (minimum 2: guide + content). It sizes the area the step starts with — taller content grows it, pushing the upcoming steps down. Default: `3`.

### add()

```php
public function add (string $label, Closure $handler, int $rows = 0): Step
```

Adds a step: the label enters the timeline and the handler is invoked when the step activates. `rows` sizes this step's **initial** content area (`0` follows the wizard `reserve`) — it is not a limit: content taller than it pushes the upcoming steps down instead of overwriting them. Size it to the step's tallest editor so the frame does not grow row by row while the editor paints. Callable before and during `run()` — mid-run additions insert right after the active step, in add order. Returns the Timeline `Step`.

### run()

```php
public function run (): bool
```

Runs the flow forward-only, one-shot: activates each step, presents the frame (a fresh screen per activation on interactive terminals; an append line on pipes), invokes the handler and marks the step done with the returned note. A handler throw fails the step and stops the flow. Returns whether the flow completed.

### render()

```php
public function render (int $mode = self::WRITE_OUTPUT): null|string
```

Renders the current timeline frame — blank-line separated when writing; returns the raw markup frame with `RETURN_OUTPUT`.
