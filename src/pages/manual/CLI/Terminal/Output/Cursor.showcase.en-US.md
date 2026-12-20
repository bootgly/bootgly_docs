---
desc: Live PHP WebAssembly demos of Bootgly Terminal Cursor — positioning, movement, visibility and ANSI cursor control in the browser.
---

# Class `Cursor`

Below are examples of using the Terminal Output `Cursor` class.

## Live demos

The official cursor demos, running on PHP 8.4 WebAssembly in your browser:

<d-block-terminal
  engine="bootgly-cli"
  title="Cursor — live demos"
  commands="Positioning:demo 3|Shaping:demo 4|Visualizing:demo 5"
  height="320"
>
Pick a demo and press Run. The source button shows the exact PHP demo file.
</d-block-terminal>

## Basic movements

Example with `up()`:

```php
$Cursor->up(lines: 2);             // Moves the cursor two lines up
$Cursor->up(lines: 1, column: 10); // Moves the cursor one line up and to column 10
```

Example with `right()`:

```php
$Cursor->right(columns: 5); // Moves the cursor five columns to the right
```

Example with `down()`:

```php
$Cursor->down(lines: 2);             // Moves the cursor two lines down
$Cursor->down(lines: 1, column: 10); // Moves the cursor one line down and to column 10
```

Example with `left()`:

```php
$Cursor->left(columns: 5); // Moves the cursor five columns to the left
```

## Absolute movements

Examples:

```php
$Cursor->place(line: 5);             // Moves the cursor to line 5
$Cursor->place(column: 10);          // Moves the cursor to column 10
$Cursor->place(line: 5, column: 10); // Moves the cursor to coordinate (5, 10)
```

## Memorizing positions

Examples:

```php
$Cursor->save();    // Saves the current cursor position
```

```php
$Cursor->restore(); // Restores the last saved cursor position
```

## Reporting position

Example:

```php
$Cursor->report(); // Outputs the current cursor position

$Cursor->position; // Returns the current cursor position. [0 => row, 1 => column]
```

The query is bounded: on a terminal that never answers it — a pty with no emulator
behind it, such as a `script`-wrapped CI step or `docker run -t` — `position` degrades
to `0,0` within about half a second and the terminal modes are restored. It also
degrades to `0,0` immediately when either stream is not a TTY (a pipe or a file).

## Changing appearance

Examples:

```php
$Cursor->shape('block');     // Changes the cursor shape to block █
$Cursor->shape('underline'); // Changes the cursor shape to underline _
$Cursor->shape('bar');       // Changes the cursor shape to bar |
$Cursor->shape();            // Changes the cursor shape back to default
```

## Changing visibility

Examples:

```php
$Cursor->blink(true);  // Activates the blinking of the cursor
$Cursor->blink(false); // Deactivates the blinking of the cursor
```

```php
$Cursor->show(); // Makes the cursor visible
```

```php
$Cursor->hide(); // Makes the cursor invisible
```
