# JSON command pipe (`--cmd-stdin`)

MapSCII can execute camera moves from JSON objects streamed over `stdin`. Enable the
listener with the `--cmd-stdin` flag and feed newline-delimited JSON commands
(JSONL).

```bash
node . --cmd-stdin < scripts/sg_flyin.jsonl
```

## Supported commands

Each command is a JSON object with a `cmd` property.

| Command | Fields | Description |
| --- | --- | --- |
| `setView` | `lon`, `lat`, `zoom` | Jump to the provided coordinates and zoom (fields are optional). |
| `zoom` | `delta` | Change zoom level by `delta` steps. |
| `pan` | `dx`, `dy` | Pan by pixel offsets (positive `dx` moves east, positive `dy` moves south). |
| `flyTo` | `lon`, `lat`, `zoom`, `ms`, `ease` | Animate to the target view over `ms` milliseconds. `ease` accepts `linear` or `cubicInOut`. |
| `renderStep` | – | Advance the active tween once without scheduling animation. |
| `wait` | `ms` | Pause the command queue for `ms` milliseconds. Useful to hold on the final frame before quitting. |
| `quit` | – | Exit MapSCII. |

## Notes

* Commands are processed sequentially in the order they appear in the JSONL
  stream. Long-running actions such as `flyTo` finish before the next command
  begins, and MapSCII now waits for the renderer to finish drawing before it
  continues.
* Commands with invalid JSON are ignored; pass `--verbose` to print
  diagnostics.
* Keyboard and mouse controls remain active alongside the command pipe.
* The `renderStep` command is optional and only affects in-progress tweens.
* `quit` waits for any outstanding frame to render before exiting. Use `wait`
  or tweak the duration of your animation commands if you want the final frame
  to remain on screen for longer.
