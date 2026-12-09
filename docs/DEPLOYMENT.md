# Deploying FrameTrail

This guide covers the four ways to run FrameTrail (server, local folder, project file, and in-memory), how to build from source, and the release process.

## Deployment Options

### Option 1: Server Deployment (PHP)

Full multi-user mode with file uploads and user management.

**Requirements:**
- PHP 7.4+ with the extensions curl, mbstring and dom (dom cleans uploaded SVGs: without it no SVG is accepted); gd for resizing pictures and thumbnails, FFmpeg for transcoding video and sound (both optional). Use a PHP version that still receives security updates ([supported versions](https://www.php.net/supported-versions.php))
- CA certificates curl can find (`curl.cainfo` in php.ini, or the system's): the server verifies every https address it fetches (Import from an address, Copy media files, link previews, Openverse, avatars), and fetches nothing over https without them
- On Apache, `mod_rewrite` and `mod_headers`
- The directory needs write permissions so FrameTrail can create `_data/`

**Quickest local setup:**
```bash
php -S localhost:8080
```
Then open `http://localhost:8080`. No Apache, no XAMPP needed if PHP is installed.

**Public / production server:** Use Apache (`.htaccess` included and handles security rules) or nginx + PHP-FPM (add a deny rule for `_data/` in your nginx config).

Among those rules, two keep uploaded files inert, and on nginx both need an equivalent of their own: no `.php` (or `.phtml`, `.phar`, …) is executed anywhere except directly in `_server/`, and `.svg` files are served with `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:`, so an SVG opened directly cannot run script on the instance's origin. With nginx, make sure your `location ~ \.php$` block only matches `_server/`, and add the header in a `location ~* \.svgz?$` block.

The rules also deny the dot-directories in `_data/`: `.auth/` (secrets, external-auth state, rate limits), `.collab/` (presence and locks) and `.extensions/` (server extensions' private storage). On nginx, deny every path inside `_data/` with a segment that starts with a dot. Files in a data directory are served with `X-Content-Type-Options: nosniff` (on nginx, add it for the `_data` paths), so a browser never makes a page or a script of an uploaded file.

What the server takes, and from whom:

- **Actions that change something are taken by POST only** (an answer 405 to GET), also those of server extensions; only actions that read (`userGet`, `userCheckLogin`, `userTokenList`, `fileGetByFilter`, `fileGetCapabilities`, `tagUsage`, `configVersions`, `dataExport`) answer GET too. A request **from another site** that carries the visitor's session is refused (403): the browser's `Sec-Fetch-Site`, and `Origin`, which must be the host the request went to. Behind a reverse proxy that changes the host, pass the original one on (`X-Forwarded-Host` or `Forwarded: host=…`), or saving is refused. Requests with a [personal API token](#personal-api-tokens-apitokens) and requests without a session are not affected.
- **Uploads are stored by what they are**, not by the type or name the browser sends: a file whose content is not the picture, video, sound or PDF it claims to be is refused (code 9). SVGs are stored without script, links to elsewhere and stylesheets that load anything. A resource that points elsewhere must be an http(s) address. The author of a new hypervideo is whoever is signed in; only an administrator can give a hypervideo to another user.
- **The server fetches addresses for signed-in users only**, and only on the public internet: every address a name resolves to must be public (not this machine, the private network, link-local and cloud metadata addresses, and the other reserved blocks), checked again on every redirect, and connected to as checked (DNS rebinding cannot slip a private address in between).

**Steps:**

1. Download the [latest release](https://github.com/OpenHypervideo/FrameTrail/releases) zip
2. Extract to your web server directory (e.g., `/var/www/html/frametrail/`)
3. Set write permissions:
   ```bash
   chmod -R 775 /var/www/html/frametrail/
   chown -R www-data:www-data /var/www/html/frametrail/
   ```
4. Open in your browser (e.g., `http://example.com/frametrail/`)
5. Follow the setup wizard to create an admin account
6. The wizard creates the `_data/` directory with initial configuration

Server mode is also the only mode that can defer identity to a surrounding system — an LMS, a portal, or an institutional identity provider — instead of keeping its own accounts. See [docs/INTEGRATION.md](INTEGRATION.md).

**What's in the release zip:**
- `frametrail.min.js` + `frametrail.min.css` — Minified bundles
- `frametrail.js` + `frametrail.css` — Unminified bundles (for debugging)
- `index.html`, `resources.html`, `setup.html` — Entry points
- `companion.html` — The page a paired phone opens ([docs/PAIRING.md](PAIRING.md))
- `_server/` — Full PHP backend, with an `extensions/` folder for [server extensions](EXTENDING.md#server-extensions) that holds only its README
- `.htaccess` — Apache rewrite rules
- `.user.ini` — PHP settings (upload size, memory, time limits)
- `favico.png`, `README.md`, `LICENSE.md`, `THIRD-PARTY-NOTICES.md`
- `package.json` — The npm package's manifest (CI publishes the two minified bundles with it)

**Or use Docker:**

```bash
git clone https://github.com/OpenHypervideo/FrameTrail.git
cd FrameTrail
docker compose up -d
```

Open `http://localhost:8080` and follow the setup wizard. The `Dockerfile` builds the minified bundle from source in a throwaway Node stage (mirrors `scripts/build.sh`) and serves it via PHP + Apache — no Node or build tooling ends up in the final image. `_data/` persists in the named `frametrail_data` volume across container restarts/upgrades.

FFmpeg (server-side video transcoding + thumbnail/scrub-sprite generation) is left out by default to keep the image lean (~400MB smaller); the app detects its absence at runtime and skips those features gracefully. To include it:

```bash
docker compose build --build-arg WITH_FFMPEG=true
```

or uncomment the `args:` block in `compose.yaml`.

### Option 2: Local Folder Mode (No Server)

Single-user editing without a server. Uses the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API) to read and write files directly on disk. File uploads (images, video, audio) are supported, but server-side capabilities like media transcoding and user management are not available.

**Requirements:**
- Chrome or Edge (the File System Access API is not supported in Firefox or Safari)

**Steps:**

1. Download and extract FrameTrail (either a release zip or the `src/` directory)
2. Open `index.html` directly in Chrome or Edge
3. FrameTrail detects the local environment and prompts you to select a `_data` folder
4. Select an existing `_data` folder or create a new empty folder
5. Editing is available — all changes are saved directly to the selected folder

**How it works:**

The `StorageAdapterLocal` class uses the File System Access API (`showDirectoryPicker`, `FileSystemDirectoryHandle`, etc.) to read and write JSON files and uploaded media. The browser asks for permission the first time you access a folder, then remembers it for the session.

Other programs (scripts, a text editor, a second browser tab) may change the folder while FrameTrail has it open. FrameTrail notices a changed `hypervideo.json`, `hypervideos/_index.json` or annotation file of your own when its window gets the focus or the tab comes back into view, when you enter edit mode, and every 30 seconds while editing, and offers to reload it (Refresh in the editor's sidebar). It does not save over such a change: saving shows a conflict dialog instead, and the changes made in the editor are kept until you reload. A hypervideo deleted meanwhile is not written again (saving says it was deleted; Export keeps the changes), and the indexes (`hypervideos/_index.json`, `resources/_index.json`, `tagdefinitions.json`, an annotation index) are read, changed and written in one step, so two tabs adding a hypervideo or a resource at the same moment get different ids. When the browser withdraws the access to the folder, saving asks for it again (**Allow**).

**Limitations:**
- Identity is name-only (a login dialog prompts for a display name before entering edit mode; no account or password required)
- No media transcoding (no server-side processing)
- Browser must support File System Access API (Chrome/Edge only)

### Option 3: Project File (One HTML File)

A whole project in one HTML file, edited and saved in place. The file is a page in the [portable HTML format](HTML-FORMAT.md): it plays wherever it is opened (also from the disk, in any browser), and in Chrome or Edge FrameTrail saves every change back into it.

**Requirements:**
- Chrome or Edge for saving in place (File System Access API). Other browsers play the file and edit it in memory; Export downloads it again in the same format.

**Steps:**

1. Open `index.html` of a FrameTrail without a server, as for a local folder
2. In the dialog, choose **New Project File** (it asks whether to embed FrameTrail into the file, then where to save the file) or **Open Project File** (a page Export wrote, or one made here)
3. Editing is available — every save writes the file

A page in this format opened directly from the disk works too: it plays in memory, and in edit mode its Save button reads **Save to this file**. The first time it asks for the file (choose the same file), then remembers it: the next time the page is opened, it edits its own file. An HTML file Export downloads is such a file: opened from the disk, it is edited and saved in place the same way.

**How it works:**

`StorageAdapterHTMLFile` reads the page's data block as a `_data` folder held in memory, so everything that works with a local folder works here, and writes the project back into the data block on every save: atomically (the browser writes a copy and swaps it in), and only the data block — the rest of the page, its title, the library and anything added by hand stay as they are. A failed write leaves the file as it was and the changes unsaved. The browser remembers the file as it remembers a folder; when it has to ask for permission again, the dialog offers **Reopen**. The title bar shows the file's name (in edit mode); clicking it opens the dialog to choose another folder or file.

Another tab or program may write the file meanwhile. FrameTrail notices it as in a local folder, offers Refresh, and does not save a hypervideo over a change made to it; changes to other parts of the file are kept — also when two tabs save at the same moment (each write reads the file again first). A file moved or deleted meanwhile is reported as such, with Export to keep the changes.

**Media files:** a project file holds no media files, and FrameTrail cannot write any next to it (the browser grants access to the file alone). Resources are URLs, or paths relative to the file: put media files into a folder `resources` next to the project file and add them by name in the "Paste URL" tab (`intro.mp4`, `media/photo.jpg`). The upload tab is not offered; to upload files, use a local folder. Relative paths show when the project file itself is the page that is open; opened through "Open Project File" from another page, the browser does not tell where the file is, so only URLs play there.

**Limitations:**
- Identity is name-only, as in a local folder
- No uploads; media by URL or by a path relative to the file
- Saving in place needs Chrome or Edge
- Only the playback settings travel with the project (theme, language, video fit, transition between hypervideos, overview, pairing with phones); settings that belong to an installation (uploads, sign-in, user traces) are not stored

### Option 4: In-Memory Mode (All Browsers)

No server, no file system access required. FrameTrail automatically falls back to this mode when running in Firefox, Safari, or any browser without the File System Access API and no PHP backend.

**Requirements:**
- Any modern browser (Chrome, Firefox, Edge, Safari)

**How it works:**

The `StorageAdapterDownload` holds all data in memory. Hypervideo data is passed via init options at startup (see [Inline on a Page](#inline-on-a-page-full-data-no-server) below). Viewing is always available. For editing, a login dialog prompts for a display name (guest mode — no account needed). The Save button is disabled (no persistent target); use **Export** to take your work along.

**Limitations:**
- No persistence — changes are lost on page reload unless exported
- No resource management — adding or deleting resources is not available

### Export

The Export dialog (sidebar, in edit mode; in the overview too; Ctrl+S where nothing can be saved) never moves the work: the page goes on where it is. On top it asks what to export, as two cards — the hypervideo shown by its thumbnail and name, the project by its title (when one is set), the number of its hypervideos and their thumbnails — with the switches that apply beside them:

- **This hypervideo** — offered only when the dialog is opened from within a hypervideo. It takes no resource library;
- **Whole project** — every hypervideo, the overview map, the tag definitions, the playback settings and the global CSS. **Include resource library** (on by default) takes the library too: the uploaded files and links to choose from when editing. Hypervideos play without it, since their clips and items keep their own copy of what they show; without it, the export lists no resources and nothing in it points back at one;
- **Rewrite user annotations to their authors' names** (offered when annotations were made with accounts, on by default) — without a server, an annotation belongs to whoever edits under a name (a guest's id is made from the name). The export gives every account's annotations to the account's name (the current user's under the name they have now), so their authors can still edit them in a local folder, a project file or a page in memory by logging in with that name. Turn it off for an export meant for another server.

Then where it goes:

- **Export to Local Folder** (Chrome and Edge; elsewhere shown, but inactive) — a `_data` folder, written into an empty folder you choose, with the media files it refers to (copied from the server, the local folder, or where the page plays them; files that cannot be fetched are listed). FrameTrail opens it without a server (**Select Folder**). A page that runs in memory (static or in-memory mode) offers afterwards to **continue editing in the folder**, in this tab;
- **Download Files**, as
  - **HTML File** — one page in the [portable HTML format](HTML-FORMAT.md) that plays anywhere, also opened from the disk, and can be imported again; opened from the disk in Chrome or Edge, it is a [project file](#option-3-project-file-one-html-file) that saves in place. **Embed FrameTrail into the file** (off by default) puts the library inside (about 3 MB, works offline; taken from the installation's own `frametrail.min.js`, else from jsDelivr); otherwise the page loads it from jsDelivr, pinned to the release that wrote the file (small, needs a network connection);
  - **JSON Data** — the same data as a bundle (`schemas/hypervideo-bundle.schema.json`, `schemas/project-bundle.schema.json`);
  - **ZIP Archive** — the `_data` folder of the export as a zip (of the one hypervideo, or the whole project with the whole `config.json`; never `users.json`), for a server, to import, or to open as a local folder once unpacked. **Include media files** (server mode) has the server add the media files the export refers to (action `exportZip`): the way to move a hypervideo or a project with its uploads to another FrameTrail with Import.

  HTML files and JSON data hold no media files: uploaded files are linked to this instance's `_data/` (from a local folder: to a `_data/` folder next to the file; from a project file: where its own media paths point), so they play while the instance is reachable — on a private instance only for a signed-in browser.

Scripts get the downloads through the player instance:

```javascript
FrameTrail.instances[0].export({
    format:        'html',        // 'html' (default), 'json' (the bundle) or 'zip' (the _data folder)
    scope:         'project',     // 'hypervideo' (default: the open one, or hypervideoID) or 'project'
    hypervideoIDs: ['1', '9'],    // project only: some of its hypervideos (default all)
    library:       false,         // project only: leave the resource library out (default true)
    localAuthors:  true,          // rewrite annotations made with accounts to their authors' names
    includeMedia:  true,          // zip only, server mode: with the media files
    scripts:       'inline',      // where an HTML page gets FrameTrail: 'cdn' (default) or 'inline'
    download:      false          // resolve with { filename, type, data, missing } instead of downloading
}).then(function(file) { … });
```

`instance.saveAs()` opens the Export dialog. The server's own backup of the whole `_data` folder as stored, with every uploaded file, is the action `dataExport`.

### Import

The **Import** button next to "Create Hypervideo" (sidebar, edit mode; in server, local-folder and project-file mode — in memory there is nothing to import into) opens a dialog that takes a drop anywhere on it, "Choose file", "Choose folder", or an address.

**From a file or a folder:**

- a page in the portable HTML format (all its data blocks), or an HTML export of an earlier FrameTrail;
- a bundle (`.json`), or a `hypervideo.json` that Save As JSON wrote earlier;
- a zip of a `_data` folder: Export's ZIP Archive (with or without media files), or the server's backup (`dataExport`). Only its directory and the files the import needs are read, so a zip with large videos never has to fit in memory;
- a `_data` folder, or a folder that holds one (`users.json` and hidden folders are never read);
- a page saved from a site that offers its data (see "From an address"; its own address is taken from `og:url` or its canonical link).

**From an address** (http or https): FrameTrail looks for its data there, in this order, and runs nothing it finds:

- what the address itself holds: anything of the list above, or a [IIIF Presentation 3](https://iiif.io/api/presentation/3.0/) manifest with a video (its label becomes the name, the video the clip, WebVTT files it names as `supplementing` the subtitles, `tagging` and `commenting` annotations with a time text annotations);
- what a page there advertises: `<link rel="alternate" type="application/json">` (or `application/ld+json`) to such data, and `<video data-frametrail-annotations="…">`;
- FrameTrail annotations a page holds as JSON in an inline script, with the video it declares (schema.org `VideoObject`, `og:video`, `<video>`/`<source>`); completed by a manifest the page advertises (its transcript), and given a default layout: a Transcript view and an annotations view on the right;
- another FrameTrail: the `_data` folder beside the page. Its hypervideos are listed and only the chosen ones read in full; `#hypervideo=<id>` at the end of the address chooses one.

The browser reads the address first. What it may not read (a site that does not allow other sites to read it, no CORS), a server reads instead, for signed-in users (`importFetch`: text only, at most 5 MB, 600 addresses per user in 10 minutes). Without a server, such an address cannot be read: save the page and drop it, or use the address of the data itself. A zip at an address is read by the browser only.

**The review** lists what is imported and keeps everything that changes the project apart:

- every hypervideo gets a **new id** and **belongs to you**; jumps between hypervideos of the same source are pointed at the new ids. Of a project, the hypervideos are chosen one by one; only the resources the chosen ones use come along;
- **resources** this instance already has (the same URL or file) are reused, the others are added. **Media** stay where they are and are linked, unless "Copy media files" is switched on (on a server that allows uploads, and in local-folder mode): the server copies them from their addresses and checks what they are (`fileImportFromUrl`), in a local folder the browser does. Media files a zip or a folder carries are copied (not into a project file, which holds none). Streams (HLS) are always linked. What cannot be copied stays linked and is listed;
- **annotations** of all users go into your own annotations of each hypervideo, each keeping its author, so you can edit them from then on (a switch, on by default);
- **code**: the review lists all of it. Global events, code snippets and the hypervideo's custom CSS come only with "Import code" (off by default; any editor may switch it on). Code that is part of the content — overlays with code for their events, views with code for a click, Custom HTML views, HTML items, texts with scripts, frames or forms in them — comes with the content, and runs for everyone who opens the hypervideo: import only from sources you trust;
- **changes to this project**, of a project only, in a box of their own: replace the overview map, take over the playback settings (each one that would change is listed, old and new), add the global CSS. They are always off by default, on a server for administrators only, and the settings and CSS not at all when a platform manages them (`externalSettings`). Settings that take effect at the next start (the overview's grid or map, the language) offer a reload. Tags this instance lacks are added under the ids the imported items name.

Before anything is written, the import is validated against the schemas and checked for what would stop it half-way (media paths that point where this page cannot load from, subtitles that are not WebVTT); then nothing is written. The result lists the imported hypervideos, with links, and what was not copied or not found.

**To make a page importable**, link its data: a bundle, a page in the portable format or a IIIF manifest, through `<link rel="alternate" type="application/json" href="…">`, served with `Access-Control-Allow-Origin: *` so a browser without a server can read it too.

## Player Initialization

To add FrameTrail to any web page, include `frametrail.min.js` and `frametrail.min.css` and call `FrameTrail.init()`. Three patterns are supported — choose the one that fits your page structure.

### Adopt an existing `<video>` element

Point FrameTrail at a `<video>` already in your page. FrameTrail auto-creates a wrapper div before it and takes over the element — your page layout is unchanged.

```html
<video id="my-video"
       src="https://example.com/video.mp4"
       style="width: 900px; height: 600px; display: block;"
       playsinline="">
</video>

<script>
document.addEventListener('DOMContentLoaded', function() {
    FrameTrail.init({
        videoElement: '#my-video',          // selector or DOM ref — no target needed
        annotations:  'annotations.json',  // URL string, array of URLs, or inline W3C objects
        config:       { defaultLanguage: 'en', autohideControls: true }
    }, 'PlayerLauncher');
});
</script>
```

The wrapper div inherits the video's computed `width` and `height`, so the player fills exactly the same space the `<video>` occupied.

### Explicit container + video URL

Use when you have a container `<div>` but no pre-existing `<video>` element.

```html
<div id="player" style="width: 900px; height: 600px;"></div>

<script>
document.addEventListener('DOMContentLoaded', function() {
    FrameTrail.init({
        target:      '#player',
        videoSource: 'https://example.com/video.mp4',
        annotations: 'annotations.json',
        config:      { defaultLanguage: 'en' }
    }, 'PlayerLauncher');
});
</script>
```

### Data-attribute auto-init

The lowest-friction option: decorate `<video>` tags with `data-frametrail` and call `FrameTrail.autoInit()` once. One call initialises every matching element on the page.

```html
<video data-frametrail
       data-frametrail-annotations="annotations.json"
       data-frametrail-config='{"autohideControls": true}'
       src="https://example.com/video.mp4"
       playsinline="">
</video>

<!-- Multiple players: add more <video data-frametrail> elements -->

<script>
document.addEventListener('DOMContentLoaded', function() {
    FrameTrail.autoInit();
    // To limit the scan to a subtree: FrameTrail.autoInit(document.getElementById('article'));
});
</script>
```

Supported data attributes:

| Attribute | Effect |
|-----------|--------|
| `data-frametrail` | presence flag — marks the element for auto-init |
| `data-frametrail-annotations` | URL of a W3C annotations JSON file |
| `data-frametrail-language` | language code (e.g. `en`, `de`) — maps to `config.defaultLanguage` |
| `data-frametrail-config` | inline JSON config object |

All instances created by `autoInit()` are accessible via `FrameTrail.instances[]`.

See [examples/](../examples/) for runnable HTML files for each pattern.

### `dataPath` and `server` options — subdirectory or remote origin

When your page lives in a subdirectory of the FrameTrail installation (e.g. `examples/`) or on a different host, pass `dataPath` and `server` so that FrameTrail's internal requests resolve correctly without needing a `<base href>` on the page. Both take a **full base URL including the directory name** with a trailing slash.

```javascript
// Page is in examples/, FrameTrail root is one level up
FrameTrail.init({
    dataPath: '../_data/',
    server:   '../_server/',
    startID: 'your-hypervideo-id',
    // …
}, 'PlayerLauncher');

// FrameTrail backend on a separate server (the remote server must send CORS headers)
FrameTrail.init({
    dataPath: 'https://frametrail.example.com/_data/',
    server:   'https://frametrail.example.com/_server/',
    startID: 'your-hypervideo-id',
    // …
}, 'PlayerLauncher');
```

### Static CDN Hosting (read-only, no PHP)

FrameTrail can serve hypervideo data from a static CDN without any PHP backend. Pass an explicit `dataPath` pointing to the CDN and leave `server` unset. StorageManager detects this combination (explicit `dataPath`, no `server`) and sets `storageMode` to `'static'`: data is read from the CDN, edits are stored in memory, and users can export their changes with Export.

```javascript
FrameTrail.init({
    dataPath: 'https://cdn.example.com/project/_data/',
    // no server option — StorageManager sees explicit dataPath + no server → 'static' mode
    startID: 'your-hypervideo-id',
}, 'PlayerLauncher');
```

**CORS requirement:** The CDN must send `Access-Control-Allow-Origin: *` (or your page's origin) for the JSON files under `_data/`. File uploads and user management are unavailable in static mode.

**The folder's CSS and its users:** a page beside its `_data` links the folder's CSS itself (`<link rel="stylesheet" href="_data/custom.css">`), so it applies from the first paint. Where the page links no stylesheet at the folder's `custom.css` (a `dataPath` on another site), FrameTrail reads it from the folder. `users.json` is never read in static mode: it holds the accounts (e-mail addresses, password hashes), which a server never serves and a static host should not publish. Pass the names and colours the annotations' authors are shown with as `users: { '2': { name: 'Ada', color: '339966' }, … }` (the keys are the user ids of the annotation files).

### Inline on a Page (full data, no server)

Pass all hypervideo and resource data directly via init options, bypassing the `_data/` directory entirely. This works in every storage mode and is the primary approach for in-memory mode (Option 4).

```javascript
FrameTrail.init({
    target: '#container',
    startID: '0',
    config: { theme: 'dark' },
    contents: [{
        hypervideo: {
            meta: { name: 'My Video', creator: 'Anonymous', creatorId: 'anon',
                    created: Date.now(), lastchanged: Date.now() },
            config: { layoutArea: {} },
            clips: [{ resourceId: 'my-video', duration: 120, start: 0, end: 120 }],
            contents: [],
            subtitles: [],
            globalEvents: {},
            customCSS: ''
        },
        annotations: []
    }],
    resources: [{
        label: 'Inline resources',
        type: 'frametrail',
        data: {
            'my-video': { name: 'Main Video', type: 'youtube', src: 'dQw4w9WgXcQ' }
        }
    }]
}, 'PlayerLauncher');
```

**Note:** When no PHP server and no local folder are available, FrameTrail falls back to `storageMode: 'download'` — the `StorageAdapterDownload` holds data in memory. Inline data init options work fully in this mode: viewing and editing are both functional, and changes can be exported with the Export dialog. Nothing persists past a page reload unless exported.

See [docs/ARCHITECTURE.md](ARCHITECTURE.md) for the full initialization options reference.

## Building from Source

### Prerequisites

```bash
# Node.js 20+ required
npm install -g terser csso-cli
```

### Running the Build

```bash
# From the repository root
bash scripts/build.sh

# With a version label (embedded in the build README)
bash scripts/build.sh v2.0.0
```

### What the Build Script Does

1. **Concatenates CSS** — All CSS files from `src/` in load order → `build/frametrail.css`
2. **Concatenates JS** — All JS files from `src/` in load order → `build/frametrail.js`, with the version injected
3. **Inlines fonts** — Embeds woff2 font files as base64 data URIs in the CSS
4. **Minifies** — terser for JS, csso for CSS → `build/frametrail.min.js` + `build/frametrail.min.css`
5. **Generates HTML** — Clean entry points that load only the two bundles (`index.html`, `resources.html`, `companion.html`), and `setup.html` with its stylesheets replaced by the bundle
6. **Copies static files** — `_server/` (with `_server/extensions/` emptied but for its README), `.htaccess`, `.user.ini`, `favico.png`, `LICENSE.md`, `THIRD-PARTY-NOTICES.md`
7. **Writes** the release `README.md` and the npm `package.json` (published by CI, not by the script)

### Build Output

```
build/
├── index.html              # Player entry (loads bundles)
├── resources.html          # Resource manager entry
├── setup.html              # Setup wizard
├── companion.html          # The page a paired phone opens (docs/PAIRING.md)
├── frametrail.js           # All JS concatenated (~2MB)
├── frametrail.min.js       # Minified JS (~800KB)
├── frametrail.css          # All CSS concatenated (with inlined fonts)
├── frametrail.min.css      # Minified CSS
├── .htaccess               # Apache rules
├── .user.ini               # PHP settings (upload size, memory, time limits)
├── favico.png
├── _server/                # PHP backend (extensions/ emptied but for its README)
├── README.md               # Short installation guide
├── LICENSE.md
├── THIRD-PARTY-NOTICES.md
└── package.json            # npm manifest (publishes frametrail.min.js + .min.css)
```

### Development vs Production

| | Development (`src/`) | Production (`build/`) |
|---|---|---|
| Files loaded | ~60 individual `<script>` and `<link>` tags | 2 bundles (`frametrail.min.js` + `.min.css`) |
| Edit workflow | Edit file → reload browser | Run build script → reload |
| Fonts | Loaded as separate woff2 files | Inlined as base64 in CSS |
| PHP backend | `src/_server/` | `build/_server/` (identical copy) |

For development, always work in `src/`. Only run the build when preparing a production deployment or testing the build output.

## CI/CD

### Build Verification

Every push to `main` or `develop` and every pull request triggers the build workflow (`.github/workflows/build.yml`):

1. Runs the tests (`node tests/run-js.mjs`, `node tests/run-php.mjs`)
2. Checks out the code on Ubuntu
3. Installs Node.js 20 + terser + csso-cli
4. Runs `scripts/build.sh`
5. Verifies all expected output files exist
6. Uploads the build as a downloadable artifact (7-day retention)

The artifact is downloadable from the **Actions** tab on GitHub — useful for quick testing without a full release.

### Creating a Release

Releases are fully automated via `.github/workflows/release.yml`. To create one:

```bash
# 1. Make sure main is up to date
git checkout main
git pull

# 2. Create and push a version tag
git tag v2.0.0
git push origin v2.0.0
```

GitHub Actions automatically:
1. Detects the `v2.0.0` tag
2. Runs `scripts/build.sh v2.0.0`
3. Zips the `build/` directory → `frametrail-v2.0.0.zip`
4. Creates a GitHub Release with the zip attached
5. Auto-generates release notes from merged PRs since the last tag

The release appears under **Releases** in the GitHub sidebar. Users download the zip, extract to their server, open in browser, done.

## Data Management

### Backing Up

Back up the entire `_data/` directory. It contains all user accounts, hypervideos, annotations, resources, and configuration. There is no database — it's all JSON files and uploaded media.

```bash
cp -r _data/ _data_backup_$(date +%Y%m%d)/
```

### Migrating Between Servers

Copy the `_data/` directory from one FrameTrail installation to another. Everything works immediately — user accounts, hypervideos, annotations, uploaded resources.

```bash
# On source server
tar czf frametrail-data.tar.gz _data/

# On target server
tar xzf frametrail-data.tar.gz
```

### Configuration

Server-side config is in `src/_server/config.php`:
- `$conf["dir"]["data"]` — Path to `_data` directory (default: `../_data`). Can be overridden by the client's `dataPath` init option — the PHP backend resolves the URL path to a filesystem path and validates it is within the server root (parent of `_server/`) and holds a `config.json`. It is resolved anew on every request. Each data directory has a session of its own: the session cookie is named from the host and the directory, and every session is stamped with them, so being signed in to one is not being signed in to another, and an account of one directory is never taken for the account with the same id in another.

Runtime config is in `_data/config.json`:
- `userNeedsConfirmation` — Require admin approval for new accounts
- `allowUploads` — Enable file uploads
- `alwaysForceLogin` — Make the instance **private**: require a valid login to view any content (see below). Set in the setup wizard, and afterwards under Administration → Configuration
- `theme` — Color theme of the instance: the overview and every hypervideo show it. Set under Administration → Color Theme. `defaultTheme`, its former name, is still read
- `hypervideoTransition` — What the viewer sees while a link leads from one hypervideo to another: `"none"` (default), `"fade"`, `"wipe"`, `"iris"`, or the name of an extension that has a transition. Set under Administration → Advanced Settings. Not for hypervideos opened from the overview, and not while editing
- `overviewTitle` — What this instance calls its overview, e.g. a project name. Shown in the title bar and, where FrameTrail is the whole page, in the browser tab. Empty or absent (the default) uses the localized "Overview" label
- `overviewMode` — How the overview presents the hypervideos: `"grid"` (default) or `"map"`
- `overviewShowSearchBar` — Show a search field in the title bar for filtering the overview by title (default: off). Applies to both presentations; on the map only hypervideos that have been placed can be found, since unplaced ones have no pin
- `externalAuth` — Defer identity to a hosting platform or identity provider instead of keeping local passwords (see below)
- `externalSettings` — Hand every setting in this list, and `custom.css`, to the hosting platform: the settings dialog disappears and `configChange` / `globalCSSChange` are refused (see below)
- `userAvatars` — Whether profile pictures are shown, and where they may come from (default: `off`, see below)
- `extensions` — Extensions the instance loads: their browser part, and their server part if `_server/extensions/<name>/` has one ([docs/EXTENDING.md](EXTENDING.md#writing-an-extension))
- `apiTokens` — Let signed-in users create personal API tokens for other programs (default: off, see below)
- `pairingBrokerURL`, `pairingButtonVisible`, `pairingCompanionURL` — Pairing with phones: the broker phones and the player find each other through (empty: no pairing), whether the player controls offer the pairing button (default: off), and the page a phone opens (empty: `companion.html` beside the player page). See [docs/PAIRING.md](PAIRING.md), which also covers the stub broker, STUN/TURN and coturn

#### Private instances (`alwaysForceLogin`)

When `alwaysForceLogin` is `true`, FrameTrail turns the instance into a real access-controlled deployment (server mode only):

- Every file under `_data/**` is served through a session gate (`_server/serve.php`) instead of statically, so unauthenticated requests get `403`. Authenticated media requests keep full HTTP `Range` support for seeking. Uploaded media, JSON, subtitles, etc. are all covered; `users.json` is never served.
- One exception, for phones paired with a player ([PAIRING.md](PAIRING.md#private-instances)): a request with a valid pairing grant cookie may read a file in `_data/resources/`, and nothing else, without a session. The signed-in player asks for grants and passes them to its phones; each holds ten minutes. The grants are signed with `_data/.auth/pairing_grant.php`, which the first grant creates; delete it to end every grant at once. The same `serve.php` reads them behind an nginx rule, so nothing changes there.
- The guest ("Edit as Guest") bypass is disabled — a real account is required to view or edit.
- The `dataExport` ZIP endpoint requires a valid session, and so do the two actions that read `_data` on the server's side: `userGet` (on a public instance it answers anonymous callers with each user's name, colour and avatar, so annotation authors can be drawn) and `fileGetByFilter` (the resource index).
- The client authenticates first, then loads data.
- The setup wizard (a "Private Instances" row on its first step, and a hint at its privacy switch) and the admin settings (under the privacy switch) check whether the server applies rewrite rules from `.htaccess`, using the probe in `_server/privacyprobe/`, and warn when it ignores them (PHP's built-in server, nginx) or refuses them (Apache without the needed `AllowOverride` or `FollowSymLinks`). Setup is never blocked by it: an nginx rule written by hand protects `_data` where the probe cannot see it.

How activation works:

- The gate is a small **`_data/.htaccess`** file (a per-directory Apache rewrite that routes `_data/**` to `_server/serve.php`). FrameTrail **writes** this file when the instance is private and **deletes** it when public, so all instance-specific state stays inside the (portable) `_data/` directory and the shared app-root `.htaccess` is never modified. FrameTrail regenerates it whenever **its own PHP** writes `config.json` (setup wizard, or any admin settings save). `_data/` must be **writable** by the web server (it already is — FrameTrail writes `config.json` there).
- The rewrite target inside `_data/.htaccess` is a root-relative URL that encodes the app's base path (so sub-directory installs work). If you copy `_data/` to an install served under a **different** URL base, regenerate the file (any config save does this) so the target path stays correct.
- **Apache only.** `.htaccess` is ignored by nginx. nginx has no per-directory config, so on nginx + PHP-FPM (e.g. Plesk) add a server/`location` rule that routes `_data/**` to `_server/serve.php` (and continue to deny `users.json`). `serve.php` reads `config.alwaysForceLogin` per request and serves public content without a session, so a single always-on `location` rule is safe for both public and private instances there.
- If `config.json` is written by an external process (not through FrameTrail's PHP), that process must create/delete `_data/.htaccess` itself with the correct base path — otherwise the gate will not activate. When turning **private**, create `_data/.htaccess` **before** (or together with) setting `alwaysForceLogin=true` to avoid a brief window where private content is still served statically.

When `alwaysForceLogin` is `false`, `_data/.htaccess` is absent and `_data/**` is served statically (no PHP overhead).

#### External authentication (`externalAuth`)

When FrameTrail runs inside a larger system — a learning management system, a portal, your own platform — it can defer identity to that system instead of keeping its own passwords. Two providers ship: a **signed token bridge** for a platform that already knows who the visitor is, and an **OpenID Connect relying party** for an institution that runs its own identity provider. See [docs/INTEGRATION.md](INTEGRATION.md) for the flow, the platform-side contract and worked walkthroughs; this section is the configuration reference.

Configuration is split across two files. Both halves are merged, with the second winning:

- **`_data/config.json` → `externalAuth`** — the public half. The browser fetches this file over HTTP, so **nothing secret may live in it**.
- **`_data/.auth/config.php`** — the secret half. A PHP file returning an array, so a misconfigured web server executes it rather than serving it.

External authentication is active only when **both** `mode` and `provider` are set.

| Key | Default | Notes |
|-----|---------|-------|
| `mode` | — | `interactive` (FrameTrail shows a sign-in wall) or `transparent` (identity is the platform's to give). Required |
| `provider` | — | `token` or `oidc`. Required |
| `providerId` | provider name | `^[a-z0-9_-]{1,32}$`. Tags the accounts this provider creates and namespaces their subjects |
| `label` | `""` | The platform's name, interpolated into every sign-in string the visitor sees |
| `loginUrl` | `""` | Where a Login button leads. For OIDC, point it at `/_server/sso.php?a=start` |
| `logoutUrl` | `""` | Second hop after `sso.php?a=logout`. For OIDC, discovery supplies this if the provider publishes one |
| `manageUsersUrl` | `""` | The platform's user roster; replaces FrameTrail's user management dialog for admins |
| `renewUrl` | `""` | Platform URL loaded in a hidden frame for silent re-authentication. Same-site only — omit it otherwise |
| `canLogout` | `true` | `false` removes the Logout menu entry |
| `sessionCookie` | — | **Never sent to the browser.** Name of the platform's session cookie (`^[A-Za-z0-9_.-]{1,64}$`), pinned at hand-off and compared on every request. This is the whole of logout propagation |
| `maxSessionAge` | `86400` | **Never sent to the browser.** Absolute session bound in seconds, counted from establishment. Clamped to 300…2592000; `0` disables it |
| `algs` | `["RS256"]` | Accepted signature algorithms. Available here: `RS256` (openssl), `EdDSA` (libsodium), `HS256` |

Token provider only:

| Key | Default | Notes |
|-----|---------|-------|
| `issuer` | — | Exact-match against the token's `iss`. Required |
| `audience` | — | Exact-match against the token's `aud`. Required. Never derived from the Host header |
| `publicKey` | — | PEM public key, used for both `RS256` and `EdDSA`. Not secret — may stay in `config.json` |
| `hmacSecret` | — | `HS256` only. **Belongs in `.auth/config.php`** |
| `skewSeconds` | `60` | Tolerated clock skew |
| `maxAgeSeconds` | `120` | Maximum permitted token lifetime (`exp - iat`), regardless of what the issuer asked for |

OIDC provider only:

| Key | Default | Notes |
|-----|---------|-------|
| `issuer` | — | Discovery base; `<issuer>/.well-known/openid-configuration` is fetched from it |
| `clientId` | — | Required |
| `clientSecret` | — | **Belongs in `.auth/config.php`** |
| `redirectUri` | derived | Register and configure it explicitly — the fallback derives it from the request's Host header |
| `scope` | `openid profile email` | |
| `adminClaim` / `adminValue` | — | Which claim, and which membership in it, means admin. Without both, everyone is a user |
| `cacheSeconds` | `21600` | Discovery and JWKS cache lifetime |

Which keys the browser may see is a whitelist (`ftExternalAuthPublic()` in [`src/_server/auth.php`](../src/_server/auth.php)), not a blacklist — adding a key to the config file can never leak it.

#### Securing an external-auth install

- **Nothing secret in `config.json`.** The browser fetches it over HTTP. Secrets go in `_data/.auth/config.php`. With an asymmetric algorithm there is no secret at all on the FrameTrail side.
- **Protect `_data/.auth/`.** The shipped [`src/.htaccess`](../src/.htaccess) denies it, with `.collab/` and `.extensions/` — **Apache only**, like the private-instance gate above. On nginx + PHP-FPM add your own `location` rule denying any path inside `_data/` with a segment that starts with a dot.
- **Register `redirectUri` explicitly** with your provider and set it in the config. The Host-header fallback is a convenience, not a configuration.
- **HTTPS throughout.** Behind a reverse proxy, `X-Forwarded-Proto` must be set, or the session cookie ships without its `Secure` flag.
- **`_data/` must stay writable.** The replay store under `_data/.auth/jti/` is fail-closed: a full or read-only disk makes logins fail rather than letting tokens become replayable.
- **Backups now contain secrets** (with the pairing grant secret, `.auth/pairing_grant.php`, on a private instance that has paired phones). The `dataExport` ZIP endpoint skips `.auth/`, but a filesystem `cp -r _data/` does not. Treat those backups accordingly, and check any external export tooling excludes `.auth/` as well.
- **Preserve the keys on external writes.** Anything that rewrites `config.json` wholesale must carry `externalAuth`, `externalSettings` and `userAvatars` through, or the instance silently reverts to local passwords. FrameTrail's own `configChange` does this for the first two whatever the request carries: they are copied from the file on disk, and dropped if the disk has none.

#### External settings (`externalSettings`)

`{ "providerId": …, "label": …, "manageUrl": … }` in `_data/config.json`. While it is present the platform is the only writer of `config.json`, `custom.css` and the privacy rule in `_data/.htaccess`; the settings dialog is not drawn, and both settings writes are refused with code `8`. See [docs/INTEGRATION.md](INTEGRATION.md#handing-the-instance-settings-to-the-platform) for what changes, the keys and their defaults, and how to detect support.

#### User avatars (`userAvatars`)

Profile pictures are off by default and turned on with `userAvatars` in `_data/config.json`. The ladder is about **origins**, not features:

| Value | Behaviour |
|-------|-----------|
| `off` | No pictures anywhere; initials only. The default |
| `local` | Pictures, but only ones stored in this instance's own `_data/resources/` |
| `cache` | As `local`, and a picture supplied by an identity provider is fetched once, server-side, and stored here |
| `remote` | As `local`, and a provider-supplied picture is loaded by the visitor's browser from wherever it lives |

Only `remote` makes a visitor's browser talk to a third party, which for some hosts is a published promise rather than a preference — so it is opt-in and never inherited.

Two consequences worth deciding deliberately:

- **Avatars are public data.** The user lookup returns `avatar` alongside `name` and `color` in its public fields, so anonymous visitors see every user's avatar reference. In `remote` mode that means their browsers contact the provider; FrameTrail sends no referrer, so the third party does not learn which hypervideo, but the request happens.
- **Cached avatars live in `_data/resources/avatars/`**, and are therefore served like any other resource — world-readable on a public instance, and included in `dataExport` ZIPs.

Caching is hardened against SSRF: HTTPS only, DNS resolution checked against private and reserved ranges before and after a redirect, one redirect maximum, a five-second timeout, a 2 MB cap, an `image/*` content type requirement, and a decode-and-re-encode through GD rather than a byte copy. That is a reason to be comfortable with `cache`, not a reason to skip the decision between `cache` and `remote`.

#### Personal API tokens (`apiTokens`)

A personal API token lets a program that is not a browser act as a user: a script, an integration, a tool that talks to a [server extension](EXTENDING.md#server-extensions). It sends the token in a header, and is that user for the one request, with the user's role and permissions:

```bash
# FRAMETRAIL_TOKEN holds the token, e.g. ft_8a4e63377cb93b3a_KtHeWAOh6soHOqiXSOQ…
curl -H "Authorization: Bearer $FRAMETRAIL_TOKEN" \
     -d a=userCheckLogin https://example.org/frametrail/_server/ajaxServer.php
```

Tokens are off by default; most instances never need them. With `"apiTokens": true` in `_data/config.json`, "My Settings" gets a section where each signed-in user creates, lists and revokes their own tokens. A token is shown once, when it is created; `users.json` keeps only the SHA-256 of its secret. Tokens can expire after 30, 90 or 365 days, or not at all; a user can have up to 20. There is no switch in the settings dialog: set the key in the file.

- **Tokens work only while `apiTokens` is `true`,** or while external authentication is on (then the platform hands tokens out, see [docs/INTEGRATION.md](INTEGRATION.md#personal-api-tokens), and My Settings offers none, whatever `apiTokens` says). Switching it off makes every token stop working at once; they work again if it is switched back on.
- **Every request is checked against `users.json`:** a revoked or expired token, and the token of a user who has been deactivated or deleted, answers `401` with the next request.
- **A token request starts no session** and sets no cookie, so a token cannot be turned into a session that outlives its revocation.
- **A token is not a way into the account:** login, logout, registration, changing or deleting an account and managing tokens are refused with code `403` when a request comes with a token.
- **Failed attempts are limited:** after 10 failed token requests from one address within 10 minutes, token requests from it answer `429` until the 10 minutes are over. The counts live in `_data/.auth/bearer/`.
- An `Authorization` header that does not hold a FrameTrail token (`Bearer ft_…`) is ignored, so a proxy that sends its own keeps working.
- **A script that writes** — the user's annotations (`annotationfileSave`) or a hypervideo (`hypervideoChange`) — is noticed by every open editor, the user's own included: a page tells its own writes from all others (it sends a page id with its requests), so a change made with a token, in another tab or on another device shows the "changed" notice, and the editor does not save over it. The script can guard its own write the same way: send the `lastchanged` of the user's entry in `annotations/_index.json` it read as `baseVersion` (`0` when the user has no file yet), and the server answers code 7 instead of writing when the file was saved in the meantime.
- **Apache with PHP behind FastCGI or CGI** (PHP-FPM) drops the `Authorization` header unless told otherwise. The shipped `.htaccess` passes it on for `_server/` with a rewrite rule; with `AllowOverride` that excludes `FileInfo`, set `CGIPassAuth On` instead (Apache 2.4.13+). nginx passes it to PHP-FPM as `HTTP_AUTHORIZATION` by default. On a private instance `_data/` is read through `serve.php`, behind a rewrite of its own that this rule does not reach: reading `_data/` there with a token needs `CGIPassAuth On`.

### File Permissions

The web server process (e.g., `www-data`) needs write access to:
- The installation directory (for creating `_data/` on first setup)
- `_data/` and all subdirectories (for saving data, uploading files)

```bash
chown -R www-data:www-data /path/to/frametrail/
chmod -R 775 /path/to/frametrail/_data/
```
