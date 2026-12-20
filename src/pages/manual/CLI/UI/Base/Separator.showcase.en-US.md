---
desc: Live PHP WebAssembly demo of the Bootgly CLI Separator base component — titled full-width divider lines across terminal sections.
---

# Separator

The official Separator demo runs live below — real framework code on PHP 8.4 WebAssembly, in your browser. Use the source button on the terminal to read the exact PHP file being executed.

## Titled full-width lines

The demo draws a plain line across the terminal, then titles placed left, centered and right, the `Double`, `Heavy` and pattern glyphs with their own colors, and a fixed 32-column line whose long and wide titles are cropped to fit.

<d-block-terminal engine="bootgly-cli" title="Separator — live demo" command="demo 63" height="360">
Every line ends on the last column: titles are measured by the columns they show, and a title too wide for the line is cropped with `…`, never wrapped.
</d-block-terminal>

On non-interactive output (pipes, CI) the same lines render with zero escape codes.

The component is documented in the [Separator overview](/manual/CLI/UI/Base/Separator/overview/).
