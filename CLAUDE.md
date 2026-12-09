# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

FrameTrail is an open hypervideo environment for creating, annotating and remixing interactive videos: a client-side JavaScript application with an optional PHP backend that stores everything as JSON files in a `_data` folder, no database (copy `_data` between servers and everything works). All source code is in `src/` and runs as it is; `build/` (git-ignored) is the production output.

## Where Things Are Documented

The docs are the reference. Read the one for the area before changing it, and keep it true when the code changes.

| Doc | What it answers |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Core framework, modules (inventory, init order), types, state, storage adapters, routing, CSS layers, PHP endpoints and sessions, init options |
| [docs/DATA-MODEL.md](docs/DATA-MODEL.md) | The `_data` contract: every file, item and attribute, legacy shapes, the schema subset, lint rules |
| [docs/TYPES.md](docs/TYPES.md) | The item types, generated from `schemas/attributes/` |
| [docs/HTML-FORMAT.md](docs/HTML-FORMAT.md) | The portable HTML format of exports and project files |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Running, building, Docker, every `config.json` key, API tokens, export and import for users |
| [docs/INTEGRATION.md](docs/INTEGRATION.md) | Embedding, external authentication and settings, platforms |
| [docs/EXTENDING.md](docs/EXTENDING.md) | New types and modules, client and server extensions, the Edit API, themes, fonts, custom CSS for layout areas |
| [docs/PAIRING.md](docs/PAIRING.md) | Pairing phones: setup, broker contract, protocol, private instances |
| [docs/EVENTS.md](docs/EVENTS.md) | Events for event code and extensions |
| [tests/README.md](tests/README.md), [schemas/README.md](schemas/README.md) | Fixture formats and test rules; the schemas and their publishing |

How single features are built (the rules behind them, pitfalls, local checks) is in `.claude/rules/`, listed at the end. Each file loads by itself when a file it covers is read or edited.

## Commands

```bash
php -S localhost:8080                          # in src/: server mode; the first run opens the setup wizard
node tests/run-js.mjs                          # Node 20+, no dependencies (node:test)
node tests/run-js.mjs --data=src/_data         # also check a real _data folder (its lint findings are listed as diagnostics)
node tests/run-php.mjs                         # server contract over php -S with a throwaway _data-test-* folder; skipped without php
node tests/extract-examples.mjs                # after changing the data in an examples/*.html page
node scripts/bundle-schemas.mjs                # after changing a schema (the player's copy and docs/TYPES.md; the tests check both)
bash scripts/build.sh [v2.0.0]                 # production build into build/ (npm install -g terser csso-cli once)
node scripts/pairing-broker.mjs                # stub pairing broker on http://localhost:8787
node scripts/pairing-lan.mjs --path <path to src>/   # phone trials: https://<computer>.local:8443, broker at /pairing-broker/
```

- Local folder mode: open `src/index.html` in Chrome or Edge. Docker: `docker compose up -d` (DEPLOYMENT.md).
- CI (`.github/workflows/build.yml`) runs `run-js.mjs`, `run-php.mjs` and a build on every push to `main` / `develop` and every PR. A `v*` tag on `main` makes the GitHub Release and the npm package (`release.yml`); the FrameTrail-Website repository's daily workflow then publishes its schemas (by hand: `node scripts/publish-schemas.mjs ../FrameTrail-Website/schemas/1`, then `node dev/schemas-page.mjs` there).
- Feature branches from `develop`, merged back by PR; `main` is for releases.
- Fixtures (`tests/fixtures/`, formats in tests/README.md): expected errors are what `FrameTrailSchema` reports, expected findings what `FrameTrailLint` reports; check that they name the real problem before committing them. Every lint rule needs a case that finds it.

## Adding Code

- No build step and no ES modules: every file is a `<script>` or `<link>` on the page, under the global `FrameTrail`. Plain DOM APIs (no jQuery). 4 spaces.
- A module: `FrameTrail.defineModule('Name', function (FrameTrail) { …; return { …public, onChange: { stateName: fn(newValue, oldValue) }, onUnload } })` (`src/_shared/frametrail-core/_templateModule.js`); the factory body is its initialisation. A type: `FrameTrail.defineType()` (`_templateType.js`). Shared ones go into `src/_shared/`, player ones into `src/player/`.
- **A module cleans up after itself in `onUnload`,** which runs when the instance is destroyed (`instance.destroy()`), when the module is unloaded, and when it is initialised again (every change of hypervideo re-creates `ViewVideo`, `HypervideoModel`, `HypervideoController` and what that one initialises): whatever it added outside the instance's element goes there, or it keeps the module and the whole hypervideo in memory, and an old module's handlers keep firing (nine key handlers after eight hypervideos made the space bar play and pause at once). That is: listeners on `window`, `document` and `<body>` (as named functions), observers, timers, elements in `<body>`, `TagModel.subscribe()`, `Sortable.create()` (`destroy()`), `interact()` (`unset()`). `.claude/checks/destroy/run.mjs` (not in git) lists what a destroyed instance leaves, with the source lines (`leftovers`), counts the page's elements over rounds of create and destroy (`memory`) and over changes of hypervideo (`switch`), and finds what holds on (`retainers`).
- One stylesheet per module or type, beside its JS. A new file gets its tags in `src/index.html` and `src/companion.html` (the phone's page loads the player's files), in `src/resources.html` when it is shared, and its place in the `JS_FILES` / `CSS_FILES` arrays of `scripts/build.sh`, in load order.
- Labels go into all three locale files, `en.js`, `de.js`, `fr.js` in `src/_shared/modules/Localization/locale/` (keys in alphabetical order); a missing key falls back to English. `Localization.setLanguage(locale)` switches, `addLabels({ en: {…}, de: {…} })` merges labels at runtime (extensions). The language is `config.defaultLanguage` (`data-frametrail-language`), not an init option of its own.
- A `<select>` is wrapped in `<div class="custom-select">` (`generic.css`).
- A menu (choices that open from a button or drop down from a field) is `.ft-menu` (`generic.css`, its structure described there): it is drawn there only, its place sets where it opens and its rows' own parts. Menus are bright whatever the theme; only the control bar's (`.ft-menu-player`) take the player's colours.
- Vendored libraries are in `src/_lib/` (the external ones listed in THIRD-PARTY-NOTICES.md); `tabsjs/` (FTTabs, a tab widget) and `dialog/` (a wrapper of the native `<dialog>`) are FrameTrail's own.

## Architecture Rules

- **Pages:** `src/index.html` (player and editor, booted by `PlayerLauncher`), `src/resources.html` (resource manager), `src/setup.html` (first run), `src/companion.html` (a paired phone; strict CSP, no inline script, `CompanionLauncher`).
- **Instance vs global:** the global `FrameTrail` is the factory and registry; `module()`, `changeState()`, `getState()` exist only on an initialised instance, the argument of `defineModule` callbacks. `initModule('X')` before `module('X')`, which is undefined otherwise. Several instances can share a page.
- **Plain classes** (the storage adapters in `src/_shared/frametrail-core/storage/`) have no instance: the caller passes it.
- **Pure globals** have no instance and no DOM, and their wrapper also exports them under `require()` in Node; keep it so (tests and tools load them there): `FrameTrailSerializer`, `FrameTrailKeyframes`, `FrameTrailHTMLFormat`, `FrameTrailLint`, `FrameTrailWebVTT`, `FrameTrailImport` (`serialization/`), `FrameTrailMarkup` (`markup/`), `FrameTrailSchema`, `FrameTrailSchemas` (`schema/`, the latter generated), `FrameTrailPairing` (`pairing/`), `FrameTrailRingLayout`, `FrameTrailAreaOpening`, `FrameTrailFit` (`layout/`), `FrameTrailAnnotationList` (`annotations/`), `FrameTrailQuiz` (`quiz/`), `FrameTrailTransition` (`transition/`), `FrameTrailVariables` (`variables/`), all in `src/_shared/frametrail-core/`. Rules that can be pure go there, tested in `tests/run-js.mjs`.
- **State** (all of it in ARCHITECTURE.md, "Core State Properties"): `editMode` is `false` or the mode (`preview`, `overlays`, `annotations`, `layout`, `chapters`, `transcripts`, an extension's name); `viewMode` `video` / `overview`; `slidePosition` `middle` / `bottom` / `top`; `muted` is a state, not a property of `HypervideoController`, so it outlives a change of hypervideo (`HypervideoController.muted` reads and sets it, `applyMuted()` gives it to each new player); `editBusy` (`{ description }` while an async Edit API transaction is open: editing by hand waits); `pairing` (`PairingHost`'s status: `{ status, link, phones, connected, max, problem }`); `companion` (a phone's link to the desktop it follows).
- **Storage modes** (`storageMode`; details in `.claude/rules/storage.md`): `server` (PHP, `src/_server/ajaxServer.php`), `local` (File System Access API on a `_data` folder), `file` (a project file: one HTML page in the portable format, written in place), `needsFolder` (no folder or file open yet: the storage dialog), `download` (in memory, leaves through Export), `static` (reads a static host, in memory). `StorageManager.isLocal()` is `local` or `file` (read and written through the adapter); `=== 'local'` only where real files beside the data are needed. A change given to `adapter.updateJSON(path, change)` may run more than once: no side effects that add up.
- **Save gates:** `StorageManager.canSave()` and `saveTarget()` decide every save the user can reach (Save button, Ctrl+S, the unsaved-changes prompt; `saveTarget()` is `'save'`, `'pageFile'` or `'export'`), never `isGuestMode()` or `storageMode`. `canSave()` is false for a guest on a server and the adapter's `canSave` otherwise (false in download and static mode). Guest mode is an identity flag in any storage mode; a guest's `userID` is `FrameTrailSerializer.guestUserID(name)`.
- **No timers across a switch:** `HypervideoModel.updateHypervideo()` clears every timer on the page. Code that must outlive it uses rAF, CSS transitions and animations, an animation's `finished`, run tokens or generation counters; and nothing guesses with a timer when a transition ends.

## Stored Data

- **Any change to what is stored** (a type, an attribute, a config key, a file) updates in the same change: the schemas in `schemas/` (every property the code reads has a `description`; defaults the code applies go into `default`), docs/DATA-MODEL.md, the generated copies (`node scripts/bundle-schemas.mjs`), the fixtures (an item in `tests/fixtures/data/all-types`, cases in `tests/fixtures/cases/`), and `FrameTrailLint` with its cases in `tests/fixtures/lint/` when it changes what makes sense (findings are written for people).
- Type documentation is written in the schema descriptions (the part of a root description before "This schema describes"; its first sentence says what the type is for), never in docs/TYPES.md. Never edit `FrameTrailSchemas.js` by hand.
- DATA-MODEL.md's table of resource types is tested against `RESOURCE_TYPES` and the schemas, its lint rule table against `FrameTrailLint.RULES`.
- **Schema subset only** (DATA-MODEL.md, "Schema Subset"; `FrameTrailSchema` throws on any other keyword); patterns in syntax common to ECMA-262 and PCRE; discriminated `oneOf` by a `const` property.
- **Legacy shapes stay valid** as separate `oneOf` alternatives or descriptions starting "Legacy."; never drop one without checking that no stored data uses it. Unknown properties are allowed almost everywhere, and writers keep them.
- **All reading and writing of `hypervideo.json`, content items and annotation files goes through `FrameTrailSerializer`** (`Database` delegates to it). Writing is a three-way merge against `_stored`, so unchanged parts are written byte for byte: never build stored JSON by hand next to it, and add a new field to both the `parse*` and the `write*` side. `parseContents` / `parseAnnotationFile` de-duplicate `created` per collection (annotations per creator) by moving the later item on by 1 ms (`dedupeCreated`).
- **Cross-hypervideo rule:** `HypervideoSettingsDialog` is also opened from the overview for hypervideos that are not loaded. What it does to items acts on the edited one (`isLoadedHypervideo()`: live data for the loaded one, `applyToStored()` on the JSON the dialog writes otherwise), never on the loaded one. Shortening a duration deletes or truncates overlays and code snippets, never annotations (they belong to their authors); the same for its `globalEvents` (the loaded one's through `HypervideoModel.events`, live and not marked unsaved: the dialog's write saves them; events nobody changed are not written).
- `Database.convertToDatabaseFormat(id)` builds the model from `hypervideos[id]`; it takes live overlays, code snippets, global events, custom CSS and the layout's views only when `id` is the open hypervideo.
- Every config source (Database, bundle and page settings, a folder's `config.json`, Import, the phone's config) goes through `FrameTrailSerializer.normalizeConfig()` before merging. The theme is a setting of the instance only (`config.theme`).
- The namespace `http://frametrail.org/ns/` stays HTTP (it is an identifier). A published schema (`https://frametrail.org/schemas/1/`) stays published; a new format version gets `/schemas/2/` beside it.

## Server Rules

Details in `.claude/rules/server.md`; adding an action step by step: [docs/EXTENDING.md](docs/EXTENDING.md#adding-an-action-to-frametrail-itself).

- Every request carries `dataPath` (the absolute URL path of the client's `_data`), resolved and checked once in `config.php`, so actions need no code for it. `StorageManager.serverPost(new URLSearchParams({ a: action, … }))` adds it; a direct `fetch()` adds `getAdapter().dataPathAbsolute`. Each data directory has a session of its own.
- Actions are taken by POST only; one that only reads and should answer GET too goes into `$ftReadActions` (`ajaxServer.php`) and must change nothing, not even the session. A request that carries the session from another site is refused (`ftRequestIsCrossSite()`), so FrameTrail's own calls stay same-origin: no `credentials: 'include'` anywhere.
- A new core action goes into the switch of `ajaxServer.php` (an extension's action is a server extension) and answers JSON with `success` / `error`. One that manages the account or its tokens goes into `ftBearerRefusesAction()` (`tokens.php`).
- Fetching an address somebody names goes through `ftFetchPublic()` (`functions.incl.php`), needs a login and closes the session first (`session_write_close()`). A stored file goes through `ftStoreMedia()` (`files.php`: its content decides what it is; SVGs through `ftSanitizeSvg()`), a thumbnail sent by a client through `ftThumbFromDataURL()`; limits per user through `ftRateLimit()`.
- A file that is read, changed and written back is decoded with `json_decode($json)` (objects), never with `true`, and an empty map is created as `new stdClass()`: PHP arrays write `{}` as `[]` (`ftResourceIndexRead()`, `ftHypervideoIndexRead()`, `tags.php`).
- Code that empties `$_SESSION` mid-request must leave the session's scope stamp (`ftScope`) to be written again.
- `updateConfigFile()` is the only in-instance writer of `config.json` after setup and keeps `externalAuth` / `externalSettings` from disk. `ftUserWithoutSecrets()` strips `passwd` and `tokens` from every answer that carries a user.

## Saving and Unsaved Changes

The contract: "saved" only after the write reached persistent storage; nothing drops unsaved work without asking; the dirty state, badges and lock agree with reality; a save never overwrites a change made elsewhere unseen; a session that ends never drops work silently.

- **One decision:** `StorageManager.saveTarget()`. `HypervideoModel.save()` refuses where nothing can be persisted (`canPersist()`: download, static, a server guest — it opens Export instead) and while `editBusy` (the autosave tries again later); a save that wrote nothing says nothing (unless it waited behind another save, `{ deferred: true }`); a failed save calls `callbackCancel`.
- **One prompt:** `HypervideoModel.confirmUnsaved({ proceed(outcome), cancel })` — Yes / Discard / Cancel ("Save to this file" for a page file; **Export** / Discard / Cancel where nothing can be saved, which opens the Export dialog and changes nothing). Used by `leaveEditMode` (logout, Leave edit mode, `stopEditing()`), the overview's open, `#hypervideo=` routes (Cancel restores the hash; `askingToSwitchTo` keeps popstate + hashchange to one question), new hypervideo (`Sidebar.openAfterAdding`), fork, a video-source change in the settings dialog, the title bar's folder/file switch and the admin settings' reloads (`reloadForSettings`). Anything new that drops the model or reloads the page goes through it. Discard = `discardUnsaved()` + the caller's reload; `updateHypervideo()` also calls `discardUnsaved()` (the new model starts clean).
- **Leaving the page:** one `beforeunload` listener per instance in `PlayerLauncher` (`preventDefault()` + `returnValue`; returning a string does nothing), removed in its `onUnload`.
- **Library reloads keep the editor's entry:** `Database.keepsEditorEntry()` — `loadHypervideoData()` does not replace (or re-read) the open hypervideo's entry, which holds its unsaved settings/chapters and its CAS baseline. Whoever writes the open hypervideo past `save()` sets the written `lastchanged` on the entry itself (the settings dialog: `noteWritten()`, after `HypervideoModel.whenSaveIdle()`, then `hypervideoPartSaved(version)`).
- **Failures:** code 1 → `ensureAuthenticated()` and one retry; code 4 (deleted elsewhere) → `ErrorHypervideoGone`; `NotAllowedError` / `SecurityError` / `NotFoundError` of a local adapter → `showStorageProblemDialog()` (Allow → `requestAccess()` and retry; Export); before writing the hypervideo, `Collaboration.confirmLock()` — a lock lost to a takeover writes the annotations only and says who took over (`MessageCollabLockLost`).
- **"Save to this file":** `Database.adoptAnnotationIndex()` before the follow-up save; `BundleExport` gives every annotation file of a download-mode project an index entry.

## Markup From Data

Any data can come from elsewhere (an import, a folder copied in, a static host), so whatever data the code puts into markup goes through `FrameTrailMarkup` (`src/_shared/frametrail-core/markup/`, loaded before every module and type). Data is everything that is not a label of the locale files: names, titles, tags, colours, classes, icons, URLs, user names, `config.json`, the server's answers.

- **Text** into element content: `escapeText`; into an attribute (title, alt, value, `data-*`, tooltips): `escapeAttribute`, always quoted. Where it is simple, set `textContent` / `setAttribute` instead.
- **Class names** from data (tag ids, a view's `cssClass`, icons): `classTokens`; split it for `classList.add/remove`, which throws on a space.
- **URLs:** a link's `href` and `window.open` → `linkURL(url)` (nothing when empty), `noopener` always; an iframe's `src` → `safeURL(url, { relative: false })` or `about:blank`; media `src` / `poster` / a card's picture → `mediaURL(url)` (a type's `this.mediaURL(src)` resolves the path first); CSS `url()` → `cssURL(url)`, which is the whole value. A `javascript:` URL in an iframe or a link, or opened without `noopener`, runs in FrameTrail's origin. Colours from data → `cssColor()` (theme colours become the theme's custom properties).
- **Documents of this origin:** an `<object>` or frame shows a same-origin, `blob:` or `file:` source only when it is what the type shows (a PDF only when its path ends in `.pdf`), and such a frame never gets `allow-same-origin` (a webpage's and an entity's iframe get it only for other sites).
- Text that is only to be read (labels, CSV, `attributes.text` decoded for a title) is parsed in an inert document (`DOMParser`), never through a `<div>` of the page, where `<img onerror>` runs.
- **HTML on purpose:** a license attribution → `sanitizeInline`; Wikipedia's `extract_html` → `sanitizeFormatted` (else its `extract` as text). Never show HTML because `activeHTML()` found nothing in it: it is for reporting (the import's review), and a detector can be outwitted.
- Content with code by design is not escaped and is listed by the import's review: the HTML of html items and Custom HTML views, the text of text, html and entity items (`attributes.text`, decoded by `getTextHTML()`), urlpreview's and Mastodon's embed HTML, event code.
- **Checks:** `.claude/checks/xss/` (not in git): `make-data.mjs` writes `src/_data-xss`, the all-types fixture with a payload in every string; `run.mjs` walks every view, edit mode and dialog and lists every payload that ran or landed in the page.

## Feature Notes

`.claude/rules/` holds how single features are built, under the headings they had in this file. A note loads by itself when a file it covers is read or edited; read it on purpose when planning a change in its area. The checks a note names (in `.claude/checks/`, listed in its README) are local scripts, not in git. Notes on a new feature go into the file of its area (or a new file with `paths:` frontmatter, added to this table), not into this file, which keeps only what applies everywhere.

| File | Sections |
|---|---|
| `storage.md` | Storage Modes (CAS tokens, `Collaboration`, local folders and project files) |
| `server.md` | Server Configuration, External Authentication, External Settings, Personal API Tokens, Server Extensions |
| `content-views.md` | Content View Sizes, Lists of Annotations, Opening Annotations, Edges of Views That Scroll, Chapters View, Quiz Results View |
| `layout-areas.md` | Circular Layout Area, Layout Area Actions, Areas That Open With Their Annotations, Control Bar Menus |
| `layout-editor.md` | Dragging in the Layout Editor, Annotation Properties |
| `annotations-editor.md` | The List of Annotations (the annotations edit mode's panel: tabs, rows, adding at a place) |
| `video-view.md` | Fitting the Video, Loading, Errors and Notices, Clips and the End of a Hypervideo |
| `overlays.md` | Overlay Scaling, Overlay Animation, Box Motion and Rotation, Auto Size and Inline Text Editing, Editor Selection, Timeline Filters, Custom Overlay Gallery |
| `shapes-hotspots.md` | Freeform Hotspot Shape (and an outline that changes over time), Shapes (Text and Hotspot) |
| `preview-cards.md` | Resource Preview, Sparse Cards and Short Texts |
| `quiz.md` | Quiz Sessions, Pause at Start |
| `transcripts.md` | Transcripts Edit Mode |
| `themes-fonts.md` | Themes, Theme Setting, Fonts of the Player |
| `pairing.md` | Device Pairing |
| `export-import.md` | Export and Import |
| `overview-map.md` | Overview Map |
| `tags.md` | Tags |
| `routing-transitions.md` | Routing and View State, Hypervideo Transitions and Autoplay |
| `extensions.md` | Client Extensions |
| `edit-api.md` | Edit API |
| `locations.md` | Locations |
| `code-and-events.md` | Code Snippets, Events and Hypervideo CSS |
| `variables.md` | Viewer Variables and Conditions |
