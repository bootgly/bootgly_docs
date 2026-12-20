---
desc: Play live Bootgly Console platform terminal games in your browser via PHP WebAssembly — real game loop and diff-rendered canvas.
---

# Live Games Showcase

The terminal below runs the **real Console platform games** — PHP 8.4 compiled to WebAssembly, entirely in your browser. Each game forks the Terminal Client/Server pair exactly like it does natively: here each role runs in its own PHP WASM worker and a `MessageChannel` plays the pipe.

<d-block-terminal
  engine="bootgly-cli"
  title="Console Games — live"
  commands="Snake:project Demo/Snake start|Pong:project Demo/Pong start|Invaders:project Demo/Invaders start"
  height="560"
>
Pick a game and press Run, then **click the terminal to focus it**. Enter starts, `q` quits.
**Snake** — arrows steer; holding an arrow accelerates (auto-repeat detection).
**Pong** — hold ↑/↓ to move your paddle; first to 5 points wins against the AI.
**Invaders** — ←/→ move the ship, Space fires; the formation marches faster as it shrinks.
</d-block-terminal>

## What you are seeing

The three games are exportable Console platform projects (`Console/projects/`) built on the [Game](/manual/Console/Game/overview/) module:

- The **fixed-timestep Loop** paces the simulation with the channel read timeout — the snake keeps moving and the ball keeps flying with no key pressed, at the same speed as in a native terminal.
- The **Canvas** diff-renders every frame: only the cells that changed are written, so an idle frame costs zero writes.
- The **Keyboard** turns terminal auto-repeats into pressed/held state — that is how *holding* an arrow accelerates the snake and moves the Pong paddle smoothly.
- **Scenes** (Menu → Play → Over) structure each game's flow.
- **Sprites and 2D math** power Invaders: a sprite-sheet formation animating in lockstep, a march cadence on a mutable `Timer` interval, `Vector`-integrated projectiles and `Zone` (AABB) collisions.

A fresh kit imports them into `projects/Demo/` automatically — run them natively:

```bash
php bootgly project Demo/Snake start
php bootgly project Demo/Pong start
php bootgly project Demo/Invaders start
```
