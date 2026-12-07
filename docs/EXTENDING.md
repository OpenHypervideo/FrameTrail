# Extending FrameTrail

This guide explains how to extend FrameTrail with new resource types, modules, localization, themes, and backend actions, and how to write an extension: code that plugs into FrameTrail from outside, without changing its files ([Writing an Extension](#writing-an-extension)).

## Adding a New Resource Type

Resource types define how different media (images, videos, social embeds, etc.) are displayed and edited in FrameTrail. All resource types inherit from the base `Resource` type.

### 1. Create the Type Definition

Create `src/_shared/types/ResourceMyType/type.js`:

```javascript
/**
 * @module Shared
 */

/**
 * I am the type definition of ResourceMyType.
 *
 * @class ResourceMyType
 * @category TypeDefinition
 * @extends Resource
 */

FrameTrail.defineType(
    'ResourceMyType',

    function(FrameTrail) {
        return {
            parent: 'Resource',

            constructor: function(resourceData) {
                this.resourceData = resourceData;
            },

            prototype: {

                /**
                 * I render the resource content for display in the player.
                 * @method renderContent
                 * @return {HTMLElement}
                 */
                renderContent: function() {
                    var self = this;

                    var element = document.createElement('div');
                    element.className = 'resourceDetail';
                    element.dataset.type = 'mytype';
                    element.innerHTML = '<div class="myTypeContent"><!-- Your content here --></div>';

                    this.initializeContent(element);

                    return element;
                },

                /**
                 * I render a thumbnail for the resource manager.
                 * @method renderThumb
                 * @param {String} id
                 * @return {HTMLElement}
                 */
                renderThumb: function(id) {
                    var self = this;
                    var trueID = id || FrameTrail.module('Database').getIdOfResource(this.resourceData);

                    var thumbBackground = this.resourceData.thumb
                        ? 'background-image: url(' + FrameTrail.module('RouteNavigation').getResourceURL(this.resourceData.thumb) + ');'
                        : '';

                    var tagList = (this.resourceData.tags ? this.resourceData.tags.join(' ') : '');

                    var thumbElement = document.createElement('div');
                    thumbElement.className = 'resourceThumb ' + tagList;
                    thumbElement.dataset.licenseType = this.resourceData.licenseType;
                    thumbElement.dataset.resourceid = trueID;
                    thumbElement.dataset.type = this.resourceData.type;
                    if (thumbBackground) { thumbElement.style.cssText = thumbBackground; }
                    thumbElement.innerHTML = '<div class="resourceOverlay">'
                        + '    <div class="resourceIcon"><span class="icon-mytype"></span></div>'
                        + '</div>'
                        + '<div class="resourceTitle">' + this.resourceData.name + '</div>';

                    var previewButton = document.createElement('div');
                    previewButton.className = 'resourcePreviewButton';
                    previewButton.innerHTML = '<span class="icon-eye"></span>';
                    previewButton.addEventListener('click', function(evt) {
                        self.openPreview(thumbElement);
                        evt.stopPropagation();
                        evt.preventDefault();
                    });
                    thumbElement.appendChild(previewButton);

                    return thumbElement;
                },

                /**
                 * I render property controls for overlay editing.
                 * @method renderPropertiesControls
                 * @param {Overlay} overlay
                 * @return {Object}
                 */
                renderPropertiesControls: function(overlay) {
                    var basicControls = this.renderBasicPropertiesControls(overlay);

                    // Add custom controls if needed
                    var customControl = document.createElement('div');
                    customControl.className = 'customControl';
                    customControl.innerHTML = '<label>Custom Setting</label>'
                        + '<input type="text" value="' + (overlay.data.attributes.customSetting || '') + '">';

                    customControl.querySelector('input').addEventListener('change', function() {
                        overlay.data.attributes.customSetting = this.value;
                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                    });

                    basicControls.controlsContainer.querySelector('#OverlayOptions').appendChild(customControl);

                    return basicControls;
                },

                /**
                 * I render time controls for annotation editing.
                 * @method renderTimeControls
                 * @param {Annotation} annotation
                 * @return {Object}
                 */
                renderTimeControls: function(annotation) {
                    return this.renderBasicTimeControls(annotation);
                },

                initializeContent: function(element) {
                    // Load external scripts, initialize plugins, etc.
                }
            }
        };
    }
);
```

### 2. Create the Stylesheet

Create `src/_shared/types/ResourceMyType/style.css`:

```css
/* Resource detail (displayed in player) */
.resourceDetail[data-type="mytype"] {
    width: 100%;
    height: 100%;
}

.resourceDetail[data-type="mytype"] .myTypeContent {
    /* Your styles */
}

/* Thumbnail in resource manager */
.resourceThumb[data-type="mytype"] .resourceOverlay {
    background: rgba(0, 0, 0, 0.3);
}

/* Annotation tile icon */
.tileElement[data-type="mytype"] [class^="icon-"]::before {
    content: '\e800';  /* Your icon code */
}

/* Edit properties panel icon */
.editPropertiesContainer .propertiesTypeIcon[data-type="mytype"] [class^="icon-"]::before {
    content: '\e800';
}
```

### 3. Register in HTML Files

Add the CSS and JS to `src/index.html`, `src/companion.html` (the page a paired phone opens) and `src/resources.html`:

```html
<!-- In the CSS section (after other type styles) -->
<link rel="stylesheet" type="text/css" href="_shared/types/ResourceMyType/style.css">

<!-- In the JS section (after Resource/type.js, with other resource types) -->
<script type="text/javascript" src="_shared/types/ResourceMyType/type.js"></script>
```

### 4. Add to Build Script

Add entries to `scripts/build.sh` in the appropriate arrays:

```bash
# In CSS_FILES (after other resource type styles)
"_shared/types/ResourceMyType/style.css"

# In JS_FILES (after _shared/types/Resource/type.js, with other resource types)
"_shared/types/ResourceMyType/type.js"
```

### 5. Add to Resource Manager (Optional)

If your resource type should be creatable via the Resource Manager, update `src/_shared/modules/ResourceManager/module.js` to include your type in the add resource dialog.

### 6. Update Backend (For Uploads)

If your resource type involves file uploads, update `src/_server/files.php` to handle the new file type.

### 7. Animate Your Content (Optional)

Every overlay can get entrance, emphasis and exit animations without any work in the type (they animate the overlay's animation layer). If your type's *content* should animate as well — a number counting, bars growing, a stroke drawing itself — implement one of the optional hooks the `OverlayAnimator` looks for. Animations run on the video clock, so they are exact when paused, scrubbed or seeked:

```javascript
// Called whenever the overlay's animations are (re)built. Put CSS animations on
// your elements — keyframe names must start with "ft" — with delays measured
// from ctx.leadInMs (that moment is the overlay's start time).
animateContent: function(resourceDetail, ctx) {

    if (ctx.reducedMotion) { return null; }   // show the end state

    var bar = resourceDetail.querySelector('.myBar');
    bar.style.animation = ctx.entry('ftMyGrow', 800, 'power2Out', ctx.leadInMs, 1, 'both');

    // Optional per-frame JS for what CSS cannot do (e.g. formatted numbers).
    // localMs is the time since the overlay's start; it is called while playing
    // and on every seek, from the overlay's own animation clock.
    return {
        update:  function(localMs) { /* … */ },
        destroy: function() { /* restore the end state */ }
    };
},
```

`ctx` also offers `spanMs` (length of the overlay), `easeCss(id)` / `easeFn(id)` (the shared ease registry) and `editMode`. Three narrower hooks exist: `getTextRevealRoot(resourceDetail)` (the element whose text the text-reveal presets split), `getStrokeTargets(resourceDetail)` (SVG strokes with `pathLength="1"` that the Draw preset animates) and `animateOutline(resourceDetail, keyframes)` (what your content shows of the overlay's box-motion keyframes beyond the box: return `{ update(seconds), destroy() }` or nothing; `update` gets the video time of the box, in every frame while playing and on every seek. The freeform hotspot draws an outline that changes with its keyframes this way). Render your content in its final state — that is what thumbnails, content views and reduced motion show. If your content is re-rendered after an edit, call `overlay.rerenderContent()` (or `overlay.contentChanged()` after an in-place change) so the animations are rebuilt. See `ResourceCounter`, `ResourceChart` and `ResourceCursor` for complete examples.

### 8. Let Clicks Through (Optional)

An overlay takes the clicks on its box, so a click there does not play or pause the video. If your type only shows something (a picture, a number, a mark), implement `takesNoClicks(context)` and return `true`: outside the overlays edit mode a click on it then goes to what lies beneath, another overlay or the video. `context.synced` says whether the overlay plays your media in sync with the video (video and audio take clicks only for their controls, which they have only when not synced). The overlay keeps its clicks anyway when it has `onClick` code or a hover style, and the `overlayClick` event is not sent for an overlay that lets its clicks through. Image, Text, Counter, Chart, Cursor, Video and Audio implement it, and so does Hotspot, for hotspots without a click action.

### 9. Fit Your Content to Its Box (Optional)

An overlay's box gets smaller with the player, and on a phone very small. Content that keeps its pixel sizes then flows out of the box. If your type's content must never overflow (a question with its answers, a short card), implement `getShrinkToFitRoot(resourceDetail)` and return the element that must fit, one that clips (`overflow: hidden` or `auto`, so its `scrollHeight` counts its padding). Your content then keeps its own size while it fits, and once it does not, it is laid out larger and shown smaller as far as it must, also when its parts change later (a result that appears). Quiz implements it. Content that scrolls (a web page, an article) does not need it; content drawn in a viewBox or sized in container units (Chart, Counter) follows its box anyway.

### 10. Describe the Data

A new type is a new value of the body's `frametrail:type`, so the data model changes with it. Add `schemas/attributes/<type>.schema.json` listing every attribute your code reads, with a `description` and the `default` your code applies; add your type to the `oneOf` lists that reference attribute schemas (overlay and annotation bodies in `content-item.schema.json` and `annotation-file.schema.json`, resources in `resources-index.schema.json`, as applicable); and add it to the resource type table in [docs/DATA-MODEL.md](DATA-MODEL.md#resource-types). Keep to the [schema subset](DATA-MODEL.md#schema-subset). The schema's root `description` starts with what the type is for: `node scripts/bundle-schemas.mjs` writes it, with the attributes, into [docs/TYPES.md](TYPES.md). If the type cannot show anything without a source or a text, teach `FrameTrailLint`'s `empty-required` rule (`src/_shared/frametrail-core/serialization/FrameTrailLint.js`) and add a case to `tests/fixtures/lint/`.

Then add an item of the new type to the `all-types` test fixture (`tests/fixtures/data/all-types/`: an overlay in `hypervideo.json`, and an annotation and a resource where the type can be one), and run `node tests/run-js.mjs`. It checks the item against your schema and that it survives reading and writing; see [tests/README.md](../tests/README.md).

## Creating a Custom Module

### Module Structure

```javascript
/**
 * @module Player
 */

/**
 * I am MyCustomModule.
 *
 * @class MyCustomModule
 * @static
 */

FrameTrail.defineModule('MyCustomModule', function(FrameTrail) {

    var labels = FrameTrail.module('Localization').labels;

    // Private variables
    var domElement = null;
    var isActive = false;

    // Private methods
    function create() {
        domElement = document.createElement('div');
        domElement.className = 'myCustomModule';
        // Build UI...
    }

    function destroy() {
        if (domElement) {
            domElement.remove();
            domElement = null;
        }
    }

    // State change handlers
    function onEditModeChange(newValue, oldValue) {
        if (newValue) {
            domElement.classList.add('active');
        } else {
            domElement.classList.remove('active');
        }
    }

    function onUnload() {
        destroy();
    }

    // Initialize on module load
    create();

    // Public interface
    return {
        get element() { return domElement; },
        get isActive() { return isActive; },

        onChange: {
            'editMode': onEditModeChange
        },

        onUnload: onUnload
    };
});
```

### Integrating Your Module

1. **Create files**: `src/player/modules/MyCustomModule/module.js` and optionally `style.css`

2. **Register in HTML**: Add `<script>` and `<link>` tags to `src/index.html` and `src/companion.html`

3. **Add to build script**: Add to `JS_FILES` and `CSS_FILES` in `scripts/build.sh`

4. **Initialize**: In the appropriate launcher or parent module:
   ```javascript
   FrameTrail.initModule('MyCustomModule');
   ```

5. **Use from other modules**:
   ```javascript
   var myModule = FrameTrail.module('MyCustomModule');
   ```

## Writing an Extension

An extension is code that is not part of FrameTrail and plugs into it from outside: nothing in `index.html`, `scripts/build.sh` or any module changes. It can add a panel beside the player, a button to the title bar and an edit mode of its own, follows the interface through lifecycle hooks and state changes, reads and changes the hypervideo through [`edit`](#editing-the-hypervideo), and reaches every module the way FrameTrail's own modules do. It can also have a server part that adds actions and routes to the PHP backend ([Server Extensions](#server-extensions)). A complete example is in [`examples/extension-hello/`](../examples/extension-hello/).

### Register It

```javascript
FrameTrail.registerExtension('hello', function(FrameTrail) {

    var labels = FrameTrail.module('Localization').labels;

    return {
        init:               function(settings) { },      // once, after loading
        onReady:            function() { },              // once, when the interface is up
        onHypervideoChange: function(hypervideoID) { },  // whenever a hypervideo has been (re)loaded
        onChange: {                                      // state changes, like a module's
            editMode: function(editMode, oldEditMode) { }
        },
        onUnload:           function() { },              // when the instance is destroyed
        slots: { /* see Slots */ }
    };

});
```

The name consists of lowercase letters, digits and hyphens. The factory is called once for each FrameTrail instance that loads the extension, and receives that instance: the same object modules get, with `module()`, `getState()`, `changeState()`, `addEventListener()` and the rest, so the extension can use any module (`FrameTrail.module('HypervideoModel').overlays`). Everything in the returned object is optional.

### Load It

Two ways, which can be combined:

- **From `config.json`**, on a FrameTrail installation. Copy the extension's files to `extensions/<name>/` next to `index.html` and list it in `_data/config.json`:

  ```json
  "extensions": [
      {
          "name": "hello",
          "script": "extensions/hello/hello.js",
          "style": "extensions/hello/hello.css",
          "settings": { "greeting": "Hello there" }
      }
  ]
  ```

  `script` and `style` are paths relative to the page. The player refuses absolute URLs, root-relative paths and paths with a query, so an extension always comes from the instance's own origin. A platform hosting the instance can switch an extension on by writing this key ([docs/INTEGRATION.md](INTEGRATION.md#switching-extensions-on)). The files are not part of FrameTrail: copy them again after replacing the code with a new release.

- **From the page**, when you embed FrameTrail yourself. Include the script after FrameTrail's and name the extension in the `extensions` init option, with a name or an entry like the ones in `config.json`:

  ```javascript
  FrameTrail.init({
      target: '#player',
      // …
      extensions: [{ name: 'hello', settings: { greeting: 'Hello from the page' } }]
  }, 'PlayerLauncher');
  ```

An extension named in both places is loaded once: the init option's entry wins, and the one in `config.json` fills in what it lacks. A script already on the page is not loaded again.

Extensions are loaded after the data, which is when `config.json` is known, and before the interface is built. Anything that goes wrong is reported in the browser console and skipped, never fatal: a script or stylesheet that does not load (after at most 10 seconds), an entry that is not valid, a factory or `init()` that throws. A `_data` directory is portable and may name an extension that another installation does not have. An exception in one of an extension's hooks or handlers is reported, and the rest carry on.

`settings` are handed to `init()` untouched; FrameTrail neither reads nor validates them. On a public instance anyone can read `config.json`, so settings must never hold a secret. Secrets belong on the server, in `_data/.auth/<name>.php`, which is never served, and only a [server part](#server-extensions) can use them.

### Lifecycle

| Hook | Called |
|------|--------|
| `init(settings)` | once, after loading. Storage, sign-in and the data are known; the interface does not exist yet. |
| `slots` | read right after, while the interface is built (a side panel's `create`). |
| `onReady()` | once, when the interface is up: the overview is shown, or the first hypervideo is ready to play. |
| `onHypervideoChange(hypervideoID)` | whenever a hypervideo has been loaded and is ready to play: the first one, one the user switched to, and the same one reloaded (e.g. after a collaborator's change). |
| `onChange[state](value, oldValue)` | on every change of that state (`editMode`, `viewMode`, `loggedIn`, `unsavedChanges`, …), after FrameTrail's modules have handled it. |
| `onUnload()` | when the instance is destroyed (`instance.destroy()`). FrameTrail then removes the slots and, once no instance uses it, the stylesheet. |

Two things to know:

- Switching to another hypervideo rebuilds the video view and clears every timer pending on the page (`setTimeout` and `setInterval`). Restart yours in `onHypervideoChange`, and keep your DOM in your slots, which survive the switch. To show something of your own while the hypervideo changes, use the `transition` slot, which is told when to start and when the new hypervideo is ready.
- Types are read once, when the instance starts, before any extension is loaded: an extension cannot add overlay or resource types.

### Slots

`slots` names the places the extension takes in the interface, and the services it offers there; each one is optional. `label` is the tooltip and title; `icon` is a class of FrameTrail's icon font, e.g. `icon-comment` (default `icon-puzzle`).

**`sidePanel`**: a panel docked to the right of the player and the overview, opened and closed from a button in the title bar. While it is open the main area gives up its width; on screens up to 768 px wide it covers the main area instead. It stays open across edit modes and hypervideo switches. One side panel is open at a time.

```javascript
sidePanel: {
    label:   'Hello',
    icon:    'icon-comment',
    width:   320,                                   // px, 200–800 (default 360)
    when:    'always',                              // 'always' (default), 'edit' or 'view'
    create:  function(container, panel) { },        // once, while the interface is built
    onOpen:  function() { },
    onClose: function() { }
}
```

`create` builds the content into `container`; `panel` has `open()`, `close()`, `toggle()` and `isOpen`. With `when: 'edit'` the button and the panel are there only while editing, and a panel left open comes back when editing starts again (`'view'` is the reverse).

**`titlebarAction`**: a button in the title bar, before FrameTrail's own.

```javascript
titlebarAction: {
    label:   'Say hello',
    icon:    'icon-chat',
    when:    'view',                                // 'always' (default), 'edit' or 'view'
    onClick: function(evt) { }
}
```

**`editPanel`**: an edit mode of its own, named after the extension, with a button after the built-in modes in the sidebar. While it is active, the extension has the edit panel beside the video, which the built-in modes share:

```javascript
editPanel: {
    label:           'Hello',
    icon:            'icon-comment',
    editsHypervideo: true,                          // default; see below
    enter: function(panel) {
        // panel.add and panel.properties are the panel's two tabs, empty;
        // panel.showTab('add' | 'properties') switches between them.
    },
    leave: function() { }                           // stop using the panel; the next mode empties it
}
```

A mode that edits the hypervideo (the default) follows the rules of layout, overlays, chapters and transcripts: it is offered to admins and the hypervideo's owner only, entering it claims the collaboration lock, and while another editor holds that lock the video area is blocked. Set `editsHypervideo: false` for a mode that does not write to the hypervideo; like annotations, it is then open to everyone editing. The names of FrameTrail's own modes (`preview`, `layout`, `overlays`, `chapters`, `transcripts`, `annotations`) cannot be used. While the mode is active, `.mainContainer` carries `data-edit-mode="<name>"`.

**`transcriber`**: makes the transcript of the open hypervideo's video, for instance with a speech recognition service. FrameTrail's Transcripts editor then offers it as a button (the slot's `label`, default "Generate transcript"), both for a new transcript and to replace one; the result becomes the subtitles of its language, as one undo step, written with the next save. The slot has no element of its own; when several extensions have one, the first loaded that is offered for the open hypervideo is used.

```javascript
transcriber: {
    label:     'Transcribe the video',
    available: function(context) {
        // context: { hypervideoId, info } (info as edit.getInfo() returns it).
        // true; false when it is not offered here at all (no button, e.g. a service this storage mode
        // cannot reach); or a sentence saying why it cannot be used for this hypervideo now
        // (the button is there, and says so when pressed).
        return true;
    },
    transcribe: function(request) {
        // request: { hypervideoId, language, signal, onProgress }
        //   language: the code the user chose ('de', 'pt-BR'), or null to detect it
        //   signal:   an AbortSignal; aborted when the user stops, leaves editing or the hypervideo
        //   onProgress('text') or onProgress({ message, fraction }): shown while it runs
        return Promise.resolve({ language: 'de', vtt: 'WEBVTT\n\n00:01.000 --> 00:04.000\nHallo\n' });
    }
}
```

The promise resolves with the WebVTT text and its language (a code of letters, digits, `_` and `-`; when missing, the language asked for). FrameTrail checks the text as the player reads it (`FrameTrailLint.checkVTT`) and asks before it replaces a transcript that has cues. A rejection is shown to the user with its message. Cue times are on the video's timeline, so a clip with an in point starts later than 0. A run goes on while the user works in other edit modes.

**`transition`**: what the viewer sees while a link leads from one hypervideo to another, in place of the built-in looks (fade, wipe, iris). It runs when the instance's setting names the extension (`config.json` → `"hypervideoTransition": "<extension name>"`, or Administration → Advanced Settings, where it is listed by its `label`), and only for a jump from inside a hypervideo: a "Jump to hypervideo" action of a hotspot or a quiz answer, event code that writes the address, Back and Forward between hypervideos. Opening a hypervideo from the overview and every change while editing have no transition. FrameTrail does the rest: it holds the jump back, covers the whole player so that nothing can be clicked, changes the hypervideo, keeps it from playing under the cover, and leaves out its start screen.

```javascript
transition: {
    label:     'Wind',
    available: function() {
        // false while it cannot run (its files are still loading, or failed): the hypervideo then changes at once.
        return true;
    },
    leave: function(ctx) {
        // The viewer chose another hypervideo. The one on screen plays on under ctx.cover.
        // FrameTrail changes the hypervideo when the returned promise resolves (or at once, without one).
        ctx.cover.appendChild(myElement);
        return fadeIn(myElement);
    },
    wait: function(ctx) {
        // The hypervideo is changing now (optional). Called again when a newer jump is taken up under the cover.
    },
    enter: function(ctx) {
        // The new hypervideo is ready and paused. FrameTrail removes its cover when the returned promise resolves.
        // ctx.release() lets the hypervideo start before that, under what is left of your picture.
        return fadeOut(myElement);
    },
    cancel: function(ctx) {
        // It ends before its time: stop everything now.
    }
}
```

`ctx` is the same object through one transition: `from` and `to` (hypervideo ids; `to` changes when a newer jump is taken up), `time` (the seconds to arrive at, or `null`), `source` (the element that started the jump, a clicked overlay's `.overlayElement`, or `null`; it leaves the page when the hypervideo changes), `cover` (an element of your own inside FrameTrail's cover, the size of the player, kept between transitions: put your DOM there), `muted` (whether the player's sound is off, for sounds of your own), `signal` (an `AbortSignal`, aborted when the transition ends early) and `release()`. The slot needs `leave` or `enter`; everything else is optional.

A transition ends early, with `cancel(ctx)`, when the viewer goes Back while `leave` runs (the jump is taken back), when the hypervideo does not come (an error, a login that was cancelled), and when a phase takes too long: `leave` and `enter` are cut off after 10 seconds, the wait for the hypervideo after 30. Timers are safe inside `leave` and inside `enter`, but none survives from `leave` into `enter`: the change of hypervideo between them clears them. While `leave` runs, the hypervideo on screen counts as left: it plays on, but its end is not reported (no `ended` event, no `onEnded` code). With reduced motion requested by the viewer (`prefers-reduced-motion`), FrameTrail shows a short fade instead and does not call the extension.

### Labels

```javascript
FrameTrail.module('Localization').addLabels({
    en: { HelloTitle: 'Hello' },
    de: { HelloTitle: 'Hallo' }
});
```

A key that exists already is replaced, so prefix yours with the extension's name. A label missing in the current language is shown in English.

### Telling the viewer something

```javascript
var notice = FrameTrail.module('InterfaceModal').showNotice(labels['HelloSent']);     // fades out after a few seconds
FrameTrail.module('InterfaceModal').showNotice(labels['HelloFailed'], { error: true }); // stays until closed
```

A notice appears below the title bar, in the title bar's colours (the theme's outside the editing modes); `{ stay: true }` keeps one that is no error, and the handle it returns changes it (`notice.update(text, options)`) or takes it away (`notice.close()`). `showStatusMessage()` is the editor's message (Saving …, Changes saved): use it in an edit panel only.

### Styling

Use FrameTrail's CSS custom properties (`--primary-bg-color`, `--primary-fg-color`, `--secondary-bg-color`, `--accent-color`, …; see [Adding a Custom Theme](#adding-a-custom-theme) for what each is for), so that the themes apply, and the classes in `src/_shared/styles/generic.css` for buttons, inputs, `custom-select`, menus (`ft-menu`: a frame with a header and a list of rows, bright whatever the theme, described in that file), `message` and `layoutRow`/`column-*`. Scope your selectors to your slots: `.sidePanelItem[data-extension="<name>"]`, `.titlebar [data-extension="<name>"]`, `.mainContainer[data-edit-mode="<name>"]`. A side panel takes the theme in view mode and the editor's palette while editing, through the same variables; the buttons of `generic.css` are drawn to suit both. A stylesheet listed in `config.json` is added before the global `custom.css`, which can override it.

## Editing the Hypervideo

`edit` reads and changes the hypervideo that is open in the player: on the instance `FrameTrail.init()` returns (`instance.edit`), and on the instance a module or an extension receives (`FrameTrail.edit`). Changes made through it are the editor's changes: the video, the timelines and the content views show them, they are saved by the normal save and autosave, and they can be undone. The page [`examples/edit-api.html`](../examples/edit-api.html) runs through all of it.

```javascript
var edit = instance.edit;

var overlay = edit.add('overlays', {
    body: {
        'frametrail:type':       'text',
        'frametrail:name':       'Welcome',
        'frametrail:attributes': { text: '&lt;p&gt;Hello&lt;/p&gt;' }
    },
    target: { selector: { value: 't=12.5,20&xywh=percent:10,10,40,20' } }
});

edit.update('overlays', overlay.created, { target: { selector: { value: 't=14,22&xywh=percent:10,10,40,20' } } });
edit.add('chapters', { start: 60, title: 'Part two' });
edit.remove('overlays', overlay.created);
```

### The Data

`edit` speaks the stored format described in [DATA-MODEL.md](DATA-MODEL.md) and the schemas in [`schemas/`](../schemas/): what it returns is what a save writes, and what it is given is written as given. Properties FrameTrail does not know, such as a W3C `generator`, are kept.

| Kind | What it is | Referred to by |
|------|------------|----------------|
| `overlays` | overlays, as W3C items | their `created` |
| `annotations` | annotations of every user, as W3C items | their `created` (the user's own), or `{ creator, created }` |
| `chapters` | `{ start, title, description? }` | their `start` (seconds) |
| `contentViews` | the content views of the layout areas | — (set per area) |
| `subtitles` | `{ src, srclang }`; `get` adds the WebVTT text as `vtt` | their language |

A `created` is the ISO 8601 text an item carries (`"2026-10-07T09:36:45.127Z"`).

### Reading

| Method | Returns |
|--------|---------|
| `getHypervideo()` | the hypervideo as its `hypervideo.json` would be saved now (annotations live in their own files) |
| `list(kind, filter)` | all things of a kind. `filter` is a function, or an object: `{ from, to }` (things whose time overlaps the span), `{ type }` (the body's `frametrail:type`), `{ creator }` (the creator's id), `{ area: 'top' }` (content views of one layout area; `'companion'` is a paired phone's, [PAIRING.md](PAIRING.md), `'circular'` the ring around the video) |
| `get(kind, ref)` | one thing, or `null` |
| `getInfo()` | `{ id, video, start, end, duration }`: the open hypervideo's id, its video (what items target; `null` for an empty timeline) and where its time runs. Item times are seconds of the video, from `start` (the clip's in point) to `end`; `duration` and `end` are `null` until the video has told its length |
| `getUser()` | who changes are made as, the creator of what `add` makes: `{ id, name, role, guest }` (`role` is `'admin'` or `'user'`, `guest` means editing without an account), or `null` when nobody is signed in |
| `permission(kind)` | whether the user may change a kind of thing now: `{ allowed: true }`, or `{ allowed: false, code, message }` with the error a write would throw (see below). Asking claims nothing |
| `listHypervideos()` | the installation's hypervideos as their `hypervideo.json` describes them, `{ id, open, meta, clips, subtitles }`; their contents are read once one is open |

Reading works whenever a hypervideo is open; `getUser()`, `permission()` and `listHypervideos()` work at any time.

### Writing

| Method | Does |
|--------|------|
| `add(kind, data)` | adds an overlay, annotation or chapter and returns it as stored |
| `update(kind, ref, patch)` | changes one with a JSON Merge Patch ([RFC 7386](https://www.rfc-editor.org/rfc/rfc7386)) on its stored form: objects are merged, `null` removes a property, everything else is replaced. Returns it as stored |
| `remove(kind, ref)` | removes one and returns it as it was |
| `setLayout(area, contentViews)` | replaces the content views of a layout area: `'top'`, `'bottom'`, `'left'`, `'right'`, `'companion'` (the views of a paired phone), `'circular'` (the ring of thumbnails around the video: one collection, `TimedContent`, small or medium) (or `'areaTop'`, …). A size its type does not have in the area (a `small` transcript, timelines or chapter cards in `'left'` or `'right'`, `small` on a phone) is taken as `medium`, which the returned views say |
| `setSubtitles(lang, vttText)` | sets the subtitles of a language to a WebVTT text, or removes them (`null`). The file is written with the next save |
| `setConfig(patch)` | changes the hypervideo's settings (its `config`, without `layoutArea`) with a JSON Merge Patch. The theme is not one of them: it is the instance's (`config.json` → `theme`), and a patch naming `theme` is refused |

For a new item `add` fills in what follows from its kind and place: `type`, `frametrail:type`, the `creator` (the signed-in user; for annotations always), a `created` of its own, the target's `type` and `source` (the hypervideo's video) and the selector's `type` and `conformsTo`. What is left to give is the body and `target.selector.value`, with keyframes or a rotation if the overlay moves. Defaults the editor gives new items are not filled in: an overlay or annotation that should pause the video at its start needs `"frametrail:pause": true` (the editor's Quiz and Hotspot start with it). A `created` that is given is kept, unless another item of the collection has it already. A chapter cannot start where another one starts, and an item's `created`, `creator` and type cannot be changed: remove it and add a new one.

Before anything changes, the data is validated against the schemas, and a few things the schemas cannot say are checked (an item may not end before it starts; an overlay's type must be one the player can show). What fails is refused with an error, and nothing has changed:

```javascript
try {
    edit.add('chapters', { start: -1 });
} catch (e) {
    e.code;     // 'invalid'
    e.errors;   // [{ path: '/start', message: 'must be >= 0' }] — JSON Pointers into the data given
}
```

`e.code` is `'invalid'` (with `e.errors`), `'notFound'` (no such thing, or no hypervideo open) or `'notAllowed'` (see below); an async transaction that is stopped rejects with `'stopped'` (see [Undo and Transactions](#undo-and-transactions)).

Writes need the permissions the editor needs: edit mode; for overlays, chapters, content views, subtitles and settings an admin or the hypervideo's creator, and no collaboration lock held by someone else (writing claims the lock, as the editors that write the hypervideo do); annotations only in the user's own collection. `permission(kind)` tells beforehand, for instance to offer only what the user may do. An item of a type the player cannot show (such as the legacy `button`) is listed and kept, but not changed.

### Undo and Transactions

Each write is an undo step. A transaction makes several writes one step:

```javascript
edit.transaction('Add the chapters', function(tx) {
    tx.add('chapters', { start: 0,   title: 'Introduction' });
    tx.add('chapters', { start: 95,  title: 'Method' });
    tx.add('chapters', { start: 240, title: 'Results' });
});
```

The function gets an object with the same methods as `edit`; what goes through it belongs to the transaction. When the function throws, every change made through it is taken back and the error passed on, so a transaction happens completely or not at all. A transaction is over when its function returns; its object cannot be used afterwards.

The function may be `async`, for changes that wait for something (a request, an answer):

```javascript
edit.transaction('Add the chapters', async function(tx) {
    var chapters = await fetch(url, { signal: tx.signal }).then(function(r) { return r.json(); });
    chapters.forEach(function(chapter) { tx.add('chapters', chapter); });
}).catch(function(e) {
    if (e.code === 'stopped') { /* stopped by the user: nothing was changed */ }
});
```

`transaction()` then returns a promise for the function's result; the undo step is registered when it resolves, and the changes are taken back when it rejects. Until then the editor is busy, so that nothing comes between the transaction's changes and its undo step:

- editing by hand waits: the video, the edit panel and the timelines take no input, Undo and Redo are unavailable, the hypervideo's settings dialog does not open; playing and scrubbing go on;
- every other write through `edit`, and every other transaction, is refused (`'notAllowed'`);
- the sidebar shows "Automated editing in progress" with a Stop button.

Stop and leaving edit mode end the transaction early: its changes are taken back, `tx.signal` (an `AbortSignal`) is aborted and the promise rejects with code `'stopped'`. Switching to another hypervideo or reloading the open one ends it the same way, and its changes go with the hypervideo. While the editor is busy the state `editBusy` is `{ description }`, otherwise `false`.

Undoing a step that changed one kind of thing switches to that kind's editor, as for edits made by hand; a step that changed several kinds stays in the current edit mode.

## Adding Localization Strings

### 1. Add to English Locale

Edit `src/_shared/modules/Localization/locale/en.js`:

```javascript
window.FrameTrail_L10n['en'] = {
    // ... existing strings ...

    "MyModuleTitle": "My Module",
    "MyModuleDescription": "Description of my module"
};
```

### 2. Add to Other Locales

Edit `src/_shared/modules/Localization/locale/de.js` (and others):

```javascript
window.FrameTrail_L10n['de'] = {
    // ... existing strings ...

    "MyModuleTitle": "Mein Modul",
    "MyModuleDescription": "Beschreibung meines Moduls"
};
```

### 3. Use in Code

```javascript
var labels = FrameTrail.module('Localization').labels;
var title = labels['MyModuleTitle'];
```

A key missing in the current language is looked up in English. Extensions add their labels at runtime with `Localization.addLabels()` ([Labels](#labels)).

## Adding a Custom Theme

### Define Theme Variables

Edit `src/_shared/styles/variables.css`:

```css
.frametrail-body[data-frametrail-theme="mytheme"] :is(
    .mainContainer:not([data-edit-mode="settings"], [data-edit-mode="overlays"], [data-edit-mode="annotations"], [data-edit-mode="chapters"], [data-edit-mode="transcripts"], .extensionEditMode),
    .mainContainer[data-edit-mode] .hypervideoContainer,
    .loadingScreen,
    .userLoginOverlay,
    .signInWall,
    .titlebar:not(.editActive),
    .sidePanel:not(.editActive),
    .layoutEditor
),
.themeItem[data-theme="mytheme"] {
    /* Required: the 4 core colors */
    --primary-bg-color: #your-ground;           /* the player's ground, and the ground of cards and previews */
    --secondary-bg-color: rgba(r, g, b, .6);    /* the tint of panels and buttons, over the ground: keep semi-transparent */
    --primary-fg-color: #your-colour;           /* the theme's own colour: the interface's text and icons, and the accent */
    --secondary-fg-color: #your-secondary;      /* lines and scrollbars */

    /* Recommended: the body text of annotations, cards, quizzes and transcripts */
    --text-color: #your-text;

    /*
     * These are computed automatically from the 4 above — override only if needed:
     *   --semi-transparent-bg-color       (primary-bg at 80%)
     *   --semi-transparent-fg-color       (primary-fg at 30%)
     *   --semi-transparent-fg-highlight-color  (primary-fg at 40%)
     *   --accent-color                    (primary-fg)
     *   --on-accent-color                 (primary-bg: the text on a button in the accent colour)
     *   --text-color                      (primary-fg with most of its colour taken out)
     *
     * These defaults are shared across all built-in themes — override if needed:
     *   --annotation-preview-bg-color: rgba(100, 100, 100, .2)
     *   --highlight-color: #D8D3AD
     *   --tooltip-bg-color: #D8D3AD
     *   --video-background-color: #000
     */

    /* Optional: style (see "Style properties" below) */
    --label-transform: uppercase;
    --glow: 0 0 10px rgba(r, g, b, .55);
}
```

What makes a theme work:

- **The ground is calm, and dark or light.** Text is read on it at length, so it has little colour, and it is clearly dark or clearly light: on a ground of middle lightness neither light nor dark text reads well. A theme's character belongs in its own colour, not in a saturated ground.
- **`--primary-fg-color` is the theme's own colour.** It may be strong (a pink, a cyan), as long as it reads on the ground (a contrast of 4.5 or more): the title bar, the controls and the tabs are drawn in it, and inside content it is the accent (`--accent-color`): what is active or selected, main buttons, headings and links.
- **`--text-color` is what is read.** Where annotations, cards, quizzes and transcripts are shown, FrameTrail draws text in it, not in the theme's own colour. Give it the hue of your colour with little of its strength, light or dark enough for a contrast of 7 or more on the ground. Left out, it is your `--primary-fg-color` with most of the colour taken out, as light or dark as that is (in browsers without relative colours: the colour itself).

The built-in themes are checked for all of this by the tests (`node tests/run-js.mjs`, "themes").

**Style properties (optional).** Besides its colours a theme may say how the player's interface is drawn. The built-in themes Starship, Blueprint, Amber and Radar do; the others leave them out.

- `--label-font`, `--label-transform`, `--label-letter-spacing`: font, letter case and spacing of labels: the title, the tabs of the layout areas, chapter titles, the titles of items in views and of hypervideos, quiz questions, transcript speakers.
- `--glow`: a `box-shadow` for what is active or played: the active item in a view, the progress bar, the open hypervideo in the overview, a quiz answer under the pointer.
- `--icon-glow`: a `text-shadow` for the icons of the controls.
- `--frame-color`: the thin frame of items in views, quiz answers, hypervideo cards and the layout areas.
- `--panel-radius`: the corners of a quiz on the video and of the scrub preview. `--input-border-radius` does the same for buttons and fields.

A theme that sets none of them looks as before, and your own CSS outweighs them: FrameTrail reads them in rules of no specificity (`:where()`), or as the first choice of a value that falls back to the one it had. A font named in `--label-font` has to be loaded by your CSS (`@font-face` in `custom.css`).

In your own CSS, inside the content areas (content views, their details, the resource preview, cards and quizzes on the video) `--primary-fg-color` *is* the body text colour, so `color: var(--primary-fg-color)` is right for text everywhere; use `var(--accent-color)` for what should carry the theme's colour there, with `var(--on-accent-color)` for text on it.

The theme is a setting of the instance (`config.json` → `theme`); hypervideos have no theme of their own. To offer the new theme in Administration → Color Theme, add its id to `THEMES` in `AdminSettingsDialog`, and to `THEMES` in `setup.html` for the setup wizard. Its card is drawn from the theme's colours: a small picture of the player, with the title, the start button and the progress line in the theme's own colour, the ground around the video, a panel in its tint, and in it a card with an active frame, a heading and a button in the accent and lines of body text. A theme defined in the global `custom.css` instead can be chosen by setting `theme` in `config.json`.

### Fonts

Give the player a font of its own on `.frametrail-body` (load it with `@font-face` in `custom.css`):

```css
.frametrail-body {
    font-family: 'Open Sans', Helvetica, Arial, sans-serif;
    font-weight: 300;
}
```

It reaches what a theme's colours reach: the title bar outside editing, the player's areas and controls, the overview, Preview, the video and its overlays in every edit mode, and the dialogs opened from the player (a resource preview, Share, Pair phones), which take the font of the element they were opened from. The editing interface keeps FrameTrail's own font, also where it is on screen together with the player: the title bar while editing, the sidebar, the edit panels, the timelines and controls of the edit modes, the Layout Editor, the other dialogs, and the same dialogs when they are opened from the editing interface. FrameTrail declares its font there itself, so a font set on `.frametrail-body` does not reach it, and its buttons and fields keep FrameTrail's font where your CSS names buttons and fields in general (`button`, `.frametrail-body input[type="text"]`).

What FrameTrail cannot tell apart is a rule that names an element of the interface itself. `.titlebar .titlebarTitle` is the title in the player and while editing; write `.titlebar:not(.editActive) .titlebarTitle` for the player's. The same goes for the size and weight of buttons and fields: a rule such as `.frametrail-body button { font-size: 16px }` reaches the editor's buttons too. Name the player's parts instead: `:is(.layoutArea, .layoutAreaDetails, .overlayContainer) button` for the buttons of content, and `.titlebar:not(.editActive)`, `.mainContainer:not(.editActive)`, `.mainContainer[data-edit-mode="preview"]`, `.videoContainer` and `.ft-dialog.inheritsTheme` (a preview, Share or Pair phones, which take the look of where they were opened) for the player's interface.

### Sizes of the Layout Areas

A layout area (top, bottom, left, right) is as large as the view in its shown tab. FrameTrail gives every type of view a size of its own for small, medium and large, and in the top and bottom areas chapters as steps, large chapter cards, quiz results, timelines and transcripts are as high as their content (see [DATA-MODEL.md](DATA-MODEL.md#hypervideosidhypervideojson), `config.layoutArea`). The area's container says what it shows: `data-size`, `data-view-type` (`TimedContent`, `Chapters`, …) and `data-view-style` (`steps` for chapters as steps, `text` for chapter cards without thumbnails, `circle` for a small collection with round items).

The size itself is the custom property `--view-size`: the view's height in the top and bottom areas, its width at the sides, without the 36 px of the tab bar. To change it in `custom.css`, set it for the area, size and type you mean, with a selector at least as specific as FrameTrail's:

```css
/* A wider column for chapters as steps in the left area */
.layoutArea.areaLeftContainer[data-view-type="Chapters"][data-view-style="steps"][data-size="medium"] {
    --view-size: 300px;
}

/* A transcript in the bottom area: never more than 200px, however much text */
.layoutArea.areaBottomContainer[data-view-type="Transcript"][data-size="large"] {
    --view-size: min(var(--view-fit, 200px), 200px);
}
```

`--view-fit` is the height the content needs (set by FrameTrail on the area for the types that are as high as their content, missing for the others). Rules written for earlier versions, which set `flex-basis` and `min-height` (or `flex` and `min-width`) of `.areaBottomContainer[data-size="…"]` and the like, keep working: they outweigh `--view-size`.

In a player 768px wide or less (a phone held upright) the left area, the video and the right area are rows of one column, and the left and right areas' tabs lie across them. The video's row is as high as the video at the full width, and the open left and right areas share the rest; only when the room is too short for that do all rows share it equally. A transcript in the top or bottom area is one column there that scrolls downwards, as high as the lines of its size.

### Lists of Annotations

A medium collection view in the left or right area is a list: a row per annotation with its picture and its title beside it, and a text as a card with its title and its whole text. A row is 96px high with a picture 141px wide, and its title ends after four lines; in a player 1200px wide or less, and on a paired phone, it is 77px high with a picture 112px wide, and its title ends after three lines (the cards of a medium collection view in the top and bottom areas are 120px wide there too, in a strip of 92px instead of 120px). Under a line of tag labels a title has one line less. Tag labels and title are centred in the row with at least 8px above and below them; in a row lower than they are, they start 8px below its top. Three custom properties size it at every width, set on the area, on a view (through the view's CSS class) or on single rows:

```css
/* Higher rows with a larger picture, and text cards that are cut after 180px */
.layoutArea .contentViewContainer.myList {
    --row-height: 120px;
    --row-picture: 177px;
    --text-card-max: 180px;
}
```

A text higher than `--text-card-max` (260px) fades out and opens in the preview on a click; a shorter one has nothing to open.

In a player 768px wide or less, where the left and right areas are rows above and below the video, a small collection view there is a list too: one line per annotation, with its picture and type icon, then its tag labels and its title, cut with an ellipsis. A text shows its title, or else the beginning of its text.

An annotation without a picture shows its type's icon in the middle of a plain pane (a location on a drawn map, a PDF on a drawn page); its thumbnail has the class `noPicture`.

A small collection view can show its annotations as circles instead of rectangles ("Shape of the annotations" in its settings, `itemShape: "circle"`): for portraits and logos. A circle is as wide as the rectangle would be (44px), so a top or bottom strip of circles is 52px high instead of 40px. The picture fills the circle without the type's icon, and the active annotation has a ring. The area says so with `data-view-style="circle"` and each thumbnail has the class `roundThumb`, so a picture can be placed for its kind of annotation (FrameTrail puts an item's tags on its thumbnail as classes):

```css
/* Portraits from the top, logos whole */
.layoutArea[data-view-style="circle"] .resourceThumb.person { background-position: center top; }
.layoutArea[data-view-style="circle"] .resourceThumb.organisation { background-size: contain; }
```

With "Show tags above the titles" in a collection view's settings (Advanced Options), every item has a line with the labels of its tags above its title (`.resourceTags`). Each label is a `.resourceTag` that also has the tag's id as a class, which is how a tag gets a colour of its own:

```css
.layoutArea .collectionElement .resourceTags .resourceTag.source { color: #e0a53a; }
```

A tag's id is shown in Manage Tags and stays the same when its label is changed.

### Tags in Colour

Tags that form a scheme of codes (a group and its values, [DATA-MODEL.md](DATA-MODEL.md#groups-of-values-a-scheme-of-codes)) are drawn in colour: a tag's own `color`, else one of the theme's palette for tags by the value's place in its group. A theme, a hypervideo's CSS or custom CSS can set the palette, on the elements that carry a theme's variables (`.frametrail-body` and the dialogs, as in "Define Theme Variables"):

```css
.frametrail-body {
    --tag-palette-1: #d1b86e;   /* … to --tag-palette-12: a nominal group's values in turn */
    --tag-scale-1: #75a5d9;     /* … to --tag-scale-12: an ordinal group's values, first to last */
}
```

In a Timelines view by tags (`filterAspect: "tags"`) the list has the class `rowsByTags`. Each bar (`.compareTimelineElement`) carries its annotation's tag ids as classes and in `data-tags`, and `data-relation` when its values evolve or contrast; its values are drawn in `.tagValues > .tagValue`, each with its colour in `--tag-color` (an evolving one has the class `evolving` and its gradient inline). A row (`.userTimelineWrapper`) has its tag's id in `data-row-id` and its colour in `--tag-row-color` (its title in `.userLabel` keeps the theme's text colour, which a tag's colour, chosen for bars, may not have on the theme's ground; the icon before it takes the row's colour), a row of an ordinal scale has a `.userTimeline.ordinalRow` with `--tag-levels`, and its legend is `.timelineValues > .timelineLegendLabel` (with `data-tag`, or `data-relation` for "→" and "vs"), each with a `.timelineLegendSwatch`. Bars of the user and type rows carry the classes and `data-tags` too:

```css
/* Bars of annotations tagged as checked get a frame, in every Timelines view */
.timelineList .compareTimelineElement.checked { box-shadow: inset 0 0 0 2px var(--primary-fg-color); }
```

### Views That Scroll

A view keeps the same air on all four sides, at rest, while it scrolls and at the end: 4px around a collection's items, chapters and quiz results (10px in a large view in the top and bottom areas), and 11px around the text of a Custom HTML or Transcript view (its box lies 4px from the view's edges, with 7px of padding). Where the content goes on beyond an edge, it stops at that air and fades out over the next 32px; a side with nothing more beyond it has no fade, and a view whose content fits has no mask at all. A transcript in columns in the top and bottom areas shows the first 24px of the next column in the fade on the right.

The element that scrolls has the class `moreAbove`, `moreBelow`, `moreLeft` or `moreRight` while there is more on that side: the view's `.contentViewScroll`, or the box that scrolls by itself (`.customhtmlContainer`, `.transcriptContainer`, the rows of a Timelines view). `--scroll-fade` on a view sets the length of the fade (`0px` cuts cleanly at the air), and `mask-image: none` on the element turns it off:

```css
/* A shorter fade in one view, none in another */
.layoutArea .contentViewContainer.notesView { --scroll-fade: 16px; }
.layoutArea .contentViewContainer.plainView .contentViewScroll { mask-image: none; }
```

An element of a Custom HTML view's own markup that scrolls by itself does not fade. A transcript's search field stands above what scrolls, a child of the view (`.contentViewContainer > .transcriptSearchInput`), 4px from its edges.

## Extending the Backend

### Server Extensions

An extension can bring a server part: actions and routes added to FrameTrail's PHP backend without changing any of its files. It is a folder `_server/extensions/<name>/`, named like the extension, whose `extension.php` returns what it offers:

```php
<?php

// Only ever run by FrameTrail's routers, never on its own (see Files below).
if (!function_exists("ftExtensionStorage")) { http_response_code(404); exit; }

function ftHelloPing($ext) {
    return array(
        "status"   => "success",
        "code"     => 0,
        "response" => array("greeting" => $ext["settings"]["greeting"])
    );
}

function ftHelloWhoami($ext) {
    header("Content-Type: text/plain; charset=utf-8");
    $login = userCheckLogin();
    echo ($login["code"] == 1) ? $login["response"]["name"] : "Nobody";
}

return array(
    "actions"  => array("helloPing" => "ftHelloPing"),     // ajaxServer.php?a=helloPing
    "routes"   => array("whoami"    => "ftHelloWhoami"),   // extension.php?e=hello&r=whoami
    "requires" => array("curl")                            // PHP extensions it needs
);
```

The complete example is [`examples/extension-hello/server/`](../examples/extension-hello/server/).

**Switching it on.** The extension's entry in `config.json` → `extensions`, the same entry that loads its browser part, switches the server part on, if the folder is there. An extension named only in the `extensions` init option has no server part: the server never sees init options. An entry without a folder is an extension that only has a browser part, which is not an error.

**Actions** go through `_server/ajaxServer.php`, like FrameTrail's own: a POST with `a=<action>` and the `dataPath`, answered with the array the handler returns, as JSON. They are taken by POST only (a GET is answered 405 before the handler is reached), and a request from another site that carries the visitor's session is refused (403), so a handler that changes something need not guard against cross-site requests itself. Name them after the extension (`helloPing`): an action FrameTrail has itself, now or in a later release, always wins, and of two extensions offering the same action, the first in `config.json` does.

**Routes** go through `_server/extension.php?e=<name>&r=<route>` and answer as they like: their own content type, HTTP status codes and methods, a JSON-RPC endpoint, server-sent events. A route asked with any other method than GET or HEAD from another site, with the visitor's session, is refused (403); GET and HEAD reach it from anywhere, so they must not change anything. The handler writes its answer itself; an array it returns is sent as JSON. An unknown route answers 404. A route that streams should call `session_write_close()` once it knows who is asking: PHP keeps the session file locked for as long as a request holds it, so an open stream would hold up the same person's heartbeat and saves.

**Handlers** are called with `array("name" => …, "settings" => …)`, where `settings` are the entry's `settings` from `config.json`. Both routers start like every request to FrameTrail's backend (`config.php`): the data directory follows `dataPath`, and the session is there, or the user of a [personal API token](DEPLOYMENT.md#personal-api-tokens-apitokens). FrameTrail checks nothing on a handler's behalf. One that needs a signed-in user asks `requireLogin()` or `requireLogin("admin")`, which re-read the user from `users.json`; `userCheckLogin()` returns the user, `ftIsBearerRequest()` says whether the request came with a token. A handler may include FrameTrail's other server files and call their functions. `hypervideoChange()`, for instance, takes subtitle texts (WebVTT keyed by language) as its last argument, so an extension can write subtitles together with the `hypervideo.json` that lists them, which tells open editors.

**Storage and secrets.** `ftExtensionStorage($name)` returns `_data/.extensions/<name>/`, created on first use: the extension's own folder, never served and never exported. It travels with a copy of `_data/`, so it is no place for secrets. Those belong in `_data/.auth/<name>.php`, a PHP file returning an array, which `ftExtensionSecrets($name)` reads. `config.json` is public on a public instance.

**Requirements.** `requires` names PHP extensions (as `extension_loaded()` knows them). While one is missing, the extension's actions and routes answer with code 503, and admins see the reason in the browser console: `userCheckLogin` reports the server parts of the enabled extensions to admins, as `serverExtensions: [{ name, actions, routes, missing, error }]`. A manifest that throws, or does not return an array, is reported the same way and costs only that extension its answers. A PHP fatal error is the exception: two extensions declaring a function of the same name stop every request that loads both. Prefix your functions, or use closures.

**Files.** The web server never runs a PHP file below `_server/` directly (`.htaccess`), so everything goes through the two routers. PHP's built-in server reads no `.htaccess`: start every PHP file of an extension with the guard above. Keep `extension.php` free of side effects. It is loaded whenever FrameTrail meets an action it does not know, and on every admin's heartbeat.

The files are not part of FrameTrail: copy them again after replacing the code with a new release.

**From JavaScript:**

```javascript
var Storage = FrameTrail.module('StorageManager');

// An action: serverPost() adds the dataPath and resolves with the answer, whatever its code.
Storage.serverPost(new URLSearchParams({ a: 'helloPing' })).then(function(answer) {
    console.log(answer.response.greeting);
});

// A route: the URL with e, r and the dataPath, or null when there is no server.
fetch(Storage.extensionURL('hello', 'whoami')).then(function(r) { return r.text(); });
```

### Adding an Action to FrameTrail Itself

A change to FrameTrail (not an extension) adds a case to `src/_server/ajaxServer.php`:

```php
case "myCustomAction":
    include_once("myCustomModule.php");
    $return = myCustomFunction($_REQUEST["param1"], $_REQUEST["param2"]);
    break;
```

and the function to a file of its own, `src/_server/myCustomModule.php`:

```php
<?php

require_once("./config.php");
require_once("./user.php");

function myCustomFunction($param1, $param2) {
    global $conf;

    if ($err = requireLogin()) return $err;

    // Your logic here...

    return array(
        "status"   => "success",
        "code"     => 0,
        "response" => $result
    );
}
```

Call it with `FrameTrail.module('StorageManager').serverPost(new URLSearchParams({ a: 'myCustomAction', param1: 'value1' }))`, as above. It is taken by POST only; an action that only reads and should answer GET too (a link, a download) goes into the read list at the top of `ajaxServer.php`, and must then change nothing, not even the session. A request made with a personal API token reaches every action except the ones that manage the account and its tokens (`ftBearerRefusesAction()` in `src/_server/tokens.php`); add a new action of that kind there. An action that has the server fetch an address goes through `ftFetchPublic()` (`functions.incl.php`), which only reaches the public internet.

## Adding Custom Events

### Fire Custom Events from Modules

```javascript
FrameTrail.triggerEvent('myCustomEvent', {
    timestamp: Date.now(),
    data: 'some value'
});
```

### Listen in Another Module

```javascript
FrameTrail.addEventListener('myCustomEvent', function(event) {
    console.log('Received:', event.detail);
});
```

### Hypervideo Global Events

Users can add JavaScript that runs at specific lifecycle points via the `globalEvents` field in `hypervideo.json`, edited in the hypervideo settings (Advanced Options):

```json
{
    "globalEvents": {
        "onReady": "console.log('Hypervideo ready');",
        "onPlay": "console.log('Playing');",
        "onPause": "console.log('Paused');",
        "onEnded": "console.log('Ended');"
    }
}
```

To start a hypervideo when the viewer gets to it, switch on Autoplay in the same Advanced Options (`config.autoplay`) instead of calling `hypervideo.play()` in `onReady`: it plays after a jump from another hypervideo and when opened from the overview, and leaves a freshly loaded page alone, where the browser would refuse it.

Event code, here and in an overlay's actions (onReady, onClick, onStart, onEnd), is the body of a function called with `FrameTrail` (the instance) and `hypervideo` (the player's controller). Besides `hypervideo.play()`, `hypervideo.pause()` and `hypervideo.currentTime`, it can open and close the layout areas:

```js
hypervideo.openLayoutArea('right');     // 'top', 'bottom', 'left', 'right' or 'circular'
hypervideo.closeLayoutArea('right');
hypervideo.toggleLayoutArea('bottom');
```

Each returns whether the area changed. Nothing happens for an area without views, for one that already is as asked, and while editing (the areas are hidden there, so "Test Code" shows nothing: use Preview). A view's "Start collapsed" only says how its area starts, so an overlay can open such an area when it starts and close it again when it ends. The editors' "Insert action …" menu has these calls ready for every area.

Event code can also read and set the viewer's variables ([DATA-MODEL.md](DATA-MODEL.md#viewer-variables)), as an extension does to feed in values from outside:

```js
FrameTrail.module('Variables').get('region');              // the value, or null
FrameTrail.module('Variables').set('region', 'north');     // or set({ region: 'north', level: null }); null takes a value away
```

A click or an answer needs no code for it: a hotspot and a quiz answer have `set`.

Annotations have no code. For them a collection view has a setting that needs none: "Open the area only while an annotation is active" (Layout Editor, the view's settings → Advanced Options; `openWhenActive` in the [data](DATA-MODEL.md#hypervideosidhypervideojson)). Its area opens when one of the view's annotations starts and closes when the last one has ended. In an area with several views, only the view in the tab that is shown opens and closes it; FrameTrail never changes the tab, the viewer picks it. What these calls, or the viewer, open or close in such an area stays until its annotations next want something else: an area closed by hand opens again with the next group of annotations, one opened by hand closes when a group has been shown and has ended.

## Undo/Redo Support

When making changes that should be undoable:

```javascript
FrameTrail.module('UndoManager').register({
    category: 'overlays',
    description: 'Change overlay position',

    undo: function() {
        overlay.data.position = previousPosition;
        overlay.updatePosition();
    },

    redo: function() {
        overlay.data.position = newPosition;
        overlay.updatePosition();
    }
});

FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
```

Several changes that belong together are registered as one step with `registerGroup(description, commands)`: undo reverses the commands in reverse order, redo repeats them in order. A group of commands of one category switches to its edit mode like a single command; a group across categories stays in the current mode, so its commands must work in any mode. Changes made through [`edit`](#editing-the-hypervideo) are registered for you.

## Checklist for New Types and Modules

When adding a new resource type or module to FrameTrail itself, make sure to:

1. Create `type.js` (or `module.js`) and `style.css` in the appropriate directory under `src/`
2. Add `<script>` and `<link>` tags to `src/index.html` and `src/companion.html` (and `src/resources.html` if applicable)
3. Add entries to `scripts/build.sh` in `JS_FILES` and `CSS_FILES` arrays (in correct order)
4. Add localization strings to all locale files in `src/_shared/modules/Localization/locale/` (`en.js`, `de.js`, `fr.js`), in alphabetical key order
5. If you change what is stored in `_data/` (a new resource type, a new attribute, a new key), update `schemas/` and [docs/DATA-MODEL.md](DATA-MODEL.md), add test fixtures for it, run `node scripts/bundle-schemas.mjs` (the player's copy of the schemas and [docs/TYPES.md](TYPES.md)) and `node tests/run-js.mjs`
6. Test in both development mode (`src/`) and build mode (`build/`)
7. Test in Chrome and Firefox
8. Test with edit mode enabled and disabled

## Best Practices

1. **Follow existing patterns** — Look at similar modules/types for guidance
2. **Use localization** — Never hardcode user-facing strings
3. **Clean up on unload** — Remove event listeners and DOM elements in `onUnload`
4. **Use CSS custom properties** — For theme compatibility
5. **Test edge cases** — Empty data, missing resources, network errors
