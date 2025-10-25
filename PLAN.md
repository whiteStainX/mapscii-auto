# Plan to make a automated camera action scene

## 0) Scope & Goal

**Goal:** Fork MapSCII and add an **opt‑in JSON-over-stdin command pipe** so camera actions (zoom, pan, flyTo, setView, quit) can be scripted without manual keypresses.

**Out of scope for this plan:** Offline/fully-local tile generation/serving, cinematic capture pipelines, and multi-source tiles. This plan focuses _solely_ on cleanly integrating a script pipe into a fork, plus smoke tests.

---

## 1) High-Level Deliverables

1. A feature branch `feat/cmd-stdin` containing:
   - `--cmd-stdin` CLI flag enabling JSONL control from `stdin`.
   - New module: `src/cmdstdin.js` (reads JSON lines, dispatches commands).
   - Refactor: central **Camera API** (setView/zoom/pan/flyTo/quit) with a small tween utility.
   - Minimal examples in `scripts/`.
2. Updated docs in `README.md` (usage & examples), or a separate `DOCS/CMD-STDIN.md`.
3. Basic tests (manual + script-driven) proving deterministic behavior for single-run demos.

---

## 2) Repo Setup

**Install & run (baseline)**

```bash
npm install
node .
# Confirm keyboard: arrows pan, 'a' zoom-in, 'z' zoom-out, 'c' switch mode, 'q' quit.
```

---

## 3) Design Overview

### 3.1 Command Interface (JSON Lines)

- **Transport:** JSON lines over `stdin` (one JSON object per line).
- **Commands** (MVP):

  ```jsonc
  {"cmd":"setView","lon":103.8198,"lat":1.3521,"zoom":8}
  {"cmd":"zoom","delta":+1}                  // +1 zoom step
  {"cmd":"pan","dx":+120,"dy":-40}           // pixel-space pan
  {"cmd":"flyTo","lon":2.3522,"lat":48.8566,"zoom":10,"ms":1200,"ease":"cubicInOut"}
  {"cmd":"renderStep"}                       // optional: advance tween once
  {"cmd":"quit"}
  ```

- **CLI toggle:** `--cmd-stdin` to enable command listener (disabled by default).

- **Error handling:** Invalid JSON or unknown fields are ignored (non-fatal). Log parse errors to `stderr` in verbose mode (optional `--verbose`).

### 3.2 Camera API (Internal)

- Extract keyboard-driven actions into a central object:

  - `setView({ lon, lat, zoom })`
  - `zoom(delta)`
  - `pan(dx, dy)`
  - `flyTo({ lon, lat, zoom, ms, ease })`
  - `renderStep()` (optional deterministic advance)
  - `tick(now)` (called by the main loop if present)
  - `quit()`

- **Tweening:** A minimal ease function and per-frame updater; invoke `requestRender()` on each step.

### 3.3 Non-goals (MVP)

- No changes to tile fetching, styling, or offline sources.
- No native “jump to coordinates” in upstream—**we add it here** via `setView`/`flyTo` paths.

---

## 4) File & Code Changes

> _Exact file names can vary across upstream versions; adjust paths accordingly._

### 4.1 Add `src/cmdstdin.js`

```js
// src/cmdstdin.js
import readline from "node:readline";

/**
 * Attach a JSONL command stream from stdin to the camera API.
 * @param {object} api - { setView, zoom, pan, flyTo, renderStep?, quit }
 */
export function attachCmdFromStdin(api) {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  rl.on("line", (line) => {
    const text = line.trim();
    if (!text) return;
    let m;
    try {
      m = JSON.parse(text);
    } catch (e) {
      // Optional: console.error("[cmdstdin] parse error:", e.message);
      return;
    }
    switch (m.cmd) {
      case "setView":
        api.setView(m);
        break;
      case "zoom":
        api.zoom(m.delta ?? 0);
        break;
      case "pan":
        api.pan(m.dx ?? 0, m.dy ?? 0);
        break;
      case "flyTo":
        api.flyTo(m);
        break;
      case "renderStep":
        api.renderStep?.();
        break;
      case "quit":
        api.quit();
        break;
      default: /* ignore unknown */
    }
  });
  rl.on("close", () => {
    // By design do nothing; keep app open unless "quit" received.
  });
}
```

### 4.2 Factor a Camera API (e.g., `src/camera.js`)

```js
// src/camera.js

// simple ease; can swap to cubicInOut if desired
const easeOutQuad = (t) => t * (2 - t);

export function createCameraAPI({ viewport, renderer, loop }) {
  let tween = null;

  function setView({ lon, lat, zoom }) {
    if (Number.isFinite(lon) && Number.isFinite(lat))
      viewport.centerTo(lon, lat);
    if (Number.isFinite(zoom)) viewport.setZoom(zoom);
    renderer.requestRender();
  }

  function zoom(delta = 0) {
    viewport.setZoom(viewport.zoom + delta);
    renderer.requestRender();
  }

  function pan(dx = 0, dy = 0) {
    viewport.panPixels(dx, dy);
    renderer.requestRender();
  }

  function flyTo({ lon, lat, zoom, ms = 1000, ease = "easeOutQuad" }) {
    const t0 = performance.now();
    const from = { lon: viewport.lon, lat: viewport.lat, zoom: viewport.zoom };
    const to = {
      lon: Number.isFinite(lon) ? lon : from.lon,
      lat: Number.isFinite(lat) ? lat : from.lat,
      zoom: Number.isFinite(zoom) ? zoom : from.zoom,
    };
    const easing = easeOutQuad; // could map by name

    tween = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      const k = easing(t);
      viewport.centerTo(
        from.lon + (to.lon - from.lon) * k,
        from.lat + (to.lat - from.lat) * k
      );
      viewport.setZoom(from.zoom + (to.zoom - from.zoom) * k);
      renderer.requestRender();
      if (t === 1) tween = null;
    };
  }

  function renderStep() {
    if (tween) tween(performance.now());
  }
  function tick(now) {
    if (tween) tween(now);
  }
  function quit() {
    process.exit(0);
  }

  return { setView, zoom, pan, flyTo, renderStep, tick, quit };
}
```

### 4.3 Wire into the main entry (e.g., `index.js` or `main.js`)

- After you construct `viewport`, `renderer`, and any main loop/timer:

```js
import { createCameraAPI } from "./src/camera.js";

const api = createCameraAPI({ viewport, renderer, loop });

// Keyboard handlers should call through `api` (not direct viewport methods):
// e.g. on 'a' => api.zoom(+1), on 'z' => api.zoom(-1), arrows => api.pan(...)

// Enable stdin command pipe via CLI flag
if (process.argv.includes("--cmd-stdin")) {
  const { attachCmdFromStdin } = await import("./src/cmdstdin.js");
  attachCmdFromStdin(api);
}

// If you have a render loop, make sure it calls api.tick(now)
```

### 4.4 CLI Help Text

Add `--cmd-stdin` to help/usage output. If the project already uses a CLI lib (e.g., `minimist`), register the flag there.

---

## 5) Examples & Manual Tests

Create a `scripts/` folder:

**`scripts/sg_flyin.jsonl`**

```json
{"cmd":"setView","lon":0,"lat":0,"zoom":2}
{"cmd":"flyTo","lon":103.8198,"lat":1.3521,"zoom":7,"ms":1000}
{"cmd":"flyTo","lon":103.851959,"lat":1.290270,"zoom":12,"ms":1000}
{"cmd":"pan","dx":60,"dy":-20}
{"cmd":"zoom","delta":1}
{"cmd":"quit"}
```

**Run it:**

```bash
node . --cmd-stdin < scripts/sg_flyin.jsonl
```

**Smoke tests checklist:**

- App stays idle when no input is provided.
- Valid commands perform the expected camera move.
- Unknown commands are ignored without crashing.
- Keyboard **still works** normally when `--cmd-stdin` is enabled.
- `quit` exits the process cleanly.
- No unhandled promise rejections / exceptions in console.

---

## 6) Optional Hardening (Still within scope)

- **Validation & logging:** Add a `--verbose` flag to print accepted commands and reasons for ignored ones.
- **Backpressure safety:** If someone pipes a large file quickly, process line-by-line and let the tween finish—or accept commands that reset the tween (document behavior).
- **Deterministic step mode (preview):** Keep `renderStep` for future capture workflows, but don’t change default timing yet.
- **Unit-ish tests:** Extract `camera.js` logic and test that `flyTo` reaches target with mock viewport.

---

## 7) Documentation

Add `DOCS/CMD-STDIN.md` (or update `README.md`) with:

- **Feature summary** and rationale.
- **CLI usage:** `--cmd-stdin`.
- **Command reference:** JSON schema fields and defaults.
- **Examples:** `scripts/*.jsonl` recipes.
- **Notes:** Any known limitations (e.g., ignores unknown keys, assumes WGS84 lon/lat, expects numeric zoom range).

---

## 8) Commit, Push, PR

```bash
git add .
git commit -m "feat: add --cmd-stdin + camera API (setView/zoom/pan/flyTo)"
git push origin feat/cmd-stdin
# Optionally open a PR from your fork branch to your fork's main
```

_(If you later propose upstreaming, open a PR against upstream with a concise summary, docs references, and examples.)_

---

## 9) Acceptance Criteria (Done When)

- Running `node . --cmd-stdin < scripts/demo.jsonl` visibly executes moves and exits on `quit`.
- Keyboard controls remain fully functional and unchanged.
- No regressions in the default (non-stdin) path.
- Code is isolated (new files: `src/cmdstdin.js`, `src/camera.js`; minimal edits elsewhere).
- Basic docs and one example script are present.

---

## 10) Follow-Ups (Future Work, Not Required Now)

- Add `--deterministic` fixed-step timeline + `--dump-frames` for capture.
- Introduce `--center "<lon>,<lat>"` and `--zoom <n>` CLI to set initial view.
- Add `--ease <name>` registry and variable-duration scenes.
- Provide a small `shots/` library (fly-ins for popular cities).
- Optional: Unix domain socket or TCP port for real-time control instead of `stdin`.
