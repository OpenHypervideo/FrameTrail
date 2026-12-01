---
paths:
  - "src/player/modules/Extensions/**"
  - "src/_shared/frametrail-core/frametrail-core.js"
  - "examples/extension-hello/**"
---

# Client Extensions

## Client Extensions

How they work: [docs/EXTENDING.md](../../docs/EXTENDING.md#writing-an-extension) (for authors) and [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#extensions); the example is `examples/extension-hello/`.

- An extension must never require changes to `index.html`, `build.sh` or modules.
- **Dispatch:** core `changeState()` calls extensions' `onChange` after all modules, each in `try`/`catch`: an exception must never leave the update loop (that would freeze all state propagation). `onReady` is called by `PlayerLauncher`, `onHypervideoChange` there and in `HypervideoModel.updateHypervideo()`; `instance.destroy()` → `Extensions.unload()`.
- **Registration** is global (`FrameTrail.registerExtension(name, factory)`, `defs_extensions` in core); the factory runs once per instance through `instance.initExtension(name)` and gets the internal instance. Interface: `{ init(settings), onReady, onHypervideoChange(id), onChange, onUnload, slots }`. Paths must match `^[^/:?#][^:?#]*$` and resolve to the page's origin; scripts and stylesheets are added once per page (found again by URL; styles ref-counted, inserted before `custom.css`). Slots are made in `Interface.create()` through `Extensions.create()`; `sidePanel` and `titlebarAction` take `when: 'always' | 'edit' | 'view'`; `ViewVideo.toggleEditMode` → `enterExtensionMode()` for an `editPanel`.
- **Loading:** `Extensions.load(cb)` runs in `PlayerLauncher` after `Database.loadData` and before `initModule('Interface')`, on the video and the overview path; with no entries it calls back synchronously. Init option entries win over `config.json` ones of the same name. Failures (404, 10 s timeout, invalid entry, throwing factory or `init`) warn and skip, never block the player. PHP's `[]` for empty `settings` is handed over as `{}`.
- **`sidePanel`** lives outside `.viewVideo`, so it survives hypervideo switches; `ViewVideo.adjustHypervideo()` subtracts `Extensions.sidePanelWidth` (0 at ≤ 768 px, where the panel overlays). Every theme block in `variables.css` lists `.sidePanel:not(.editActive)`; a new theme must too.
- **`editPanel`:** the mode name is the extension's name; `editsHypervideo` (default true) adds it to `LOCK_GATED_EDIT_MODES`, which drives the collaboration lock and the owner/admin check. `Extensions` calls `enter(panel)` in a microtask (built-in modes clear the panel while leaving, in no fixed order) and `leave()` synchronously. CSS that names the built-in panel modes lists `.extensionEditMode` too.
- The `transcriber` slot is used by the transcripts edit mode (`Extensions.transcribers()`, see transcripts.md), the `transition` slot by `HypervideoTransition` (see routing-transitions.md).
- `updateHypervideo()` clears every timer on the page: don't "fix" an extension bug by relying on timers surviving a switch. An extension that shows something across a switch uses the `transition` slot.
