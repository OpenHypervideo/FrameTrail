# FrameTrail Data Model

FrameTrail keeps everything in JSON files: no database, one `_data/` folder per instance. This document is the contract for those files — what each one holds, how times and boxes are written, and which older shapes readers must still accept. It is written for anyone who reads or writes `_data/` from outside FrameTrail: import and export tools, platforms that provision instances, scripts that generate hypervideos.

The machine-readable half of the contract is the set of JSON Schemas in [`schemas/`](../schemas/). Every property FrameTrail reads is listed there with a description, its type and, where FrameTrail applies one, its default. This document explains how the pieces fit together; the schemas have the details.

## Schemas

The schemas follow JSON Schema draft 2020-12, restricted to a small subset (see [Schema subset](#schema-subset)) so that a validator in any language can check them completely.

| File | Schema |
|------|--------|
| `_data/config.json` | [`config.schema.json`](../schemas/config.schema.json) |
| `_data/tagdefinitions.json` | [`tagdefinitions.schema.json`](../schemas/tagdefinitions.schema.json) |
| `_data/resources/_index.json` | [`resources-index.schema.json`](../schemas/resources-index.schema.json) |
| `_data/hypervideos/_index.json` | [`hypervideos-index.schema.json`](../schemas/hypervideos-index.schema.json) |
| `_data/hypervideos/<id>/hypervideo.json` | [`hypervideo.schema.json`](../schemas/hypervideo.schema.json) |
| one item of `hypervideo.json` → `contents` | [`content-item.schema.json`](../schemas/content-item.schema.json) |
| `_data/hypervideos/<id>/annotations/_index.json` | [`annotations-index.schema.json`](../schemas/annotations-index.schema.json) |
| `_data/hypervideos/<id>/annotations/<userId>.json` | [`annotation-file.schema.json`](../schemas/annotation-file.schema.json) |
| `frametrail:attributes` of an item of type `<type>` | [`attributes/<type>.schema.json`](../schemas/attributes/) |
| a hypervideo with everything it needs, as one document | [`hypervideo-bundle.schema.json`](../schemas/hypervideo-bundle.schema.json) |
| a whole library as one document | [`project-bundle.schema.json`](../schemas/project-bundle.schema.json) |

[`common.schema.json`](../schemas/common.schema.json) holds the definitions the others share: dates, creators, selectors, keyframes, the animation spec.

Each schema's `$id` is `https://frametrail.org/schemas/1/<file>`. The `1` is the version of the data format. Additions that existing data does not need to change for — a new optional property, a new overlay type, a new animation preset — keep the number; a change to the meaning or shape of existing data gets a new one. The `$id`s are identifiers: the files live in this repository, and references between them are relative, so a validator loads the folder and never fetches anything. The schemas of the latest release are also published at those URLs, listed at [frametrail.org/schemas/1](https://frametrail.org/schemas/1/), for tools that load schemas by URL.

Any 2020-12 validator works. With [Ajv](https://ajv.js.org/) in Node:

```javascript
const fs = require('fs'), path = require('path');
const Ajv2020 = require('ajv/dist/2020');

const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });
(function load(dir) {
    for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        if (fs.statSync(file).isDirectory()) load(file);
        else if (name.endsWith('.schema.json')) ajv.addSchema(JSON.parse(fs.readFileSync(file, 'utf8')));
    }
})('schemas');

const validate = ajv.getSchema('https://frametrail.org/schemas/1/hypervideo.schema.json');
if (!validate(JSON.parse(fs.readFileSync('_data/hypervideos/1/hypervideo.json', 'utf8')))) {
    console.log(validate.errors);
}
```

FrameTrail has its own validator for exactly this subset, `FrameTrailSchema` ([`src/_shared/frametrail-core/schema/`](../src/_shared/frametrail-core/schema/)). Like the serializer it needs neither the DOM nor a FrameTrail instance, so it works in the browser as a plain script (`window.FrameTrailSchema`) and in Node. It refuses schemas that use anything outside the subset, and reports each error once, as a JSON Pointer into the document and a message, picking the alternative that was meant when a `oneOf` fails:

```javascript
const FrameTrailSchema = require('./src/_shared/frametrail-core/schema/FrameTrailSchema.js');

const schemas = [];   // every file in schemas/, parsed (load them as above)
const validator = FrameTrailSchema.create(schemas);

validator.validate('hypervideo.schema.json', JSON.parse(fs.readFileSync('_data/hypervideos/1/hypervideo.json', 'utf8')));
// [] when valid, otherwise e.g.
// [{ path: '/contents/3/body/frametrail:attributes/shape', message: 'must be one of "circle", "rectangle", …' }]
```

A name is resolved against `https://frametrail.org/schemas/1/`; a fragment selects a definition (`common.schema.json#/$defs/keyframe`). The player carries a copy of the schemas without titles and descriptions (`FrameTrailSchemas.js` in the same folder, written by `node scripts/bundle-schemas.mjs`) and validates what scripts and extensions give it to store. The same script writes [TYPES.md](TYPES.md), the reference of the item types: what each is for and the attributes it takes, from the descriptions in `schemas/attributes/`. The tests in [`tests/`](../tests/README.md) hold valid and invalid documents, with the errors expected for each, and the exact rules for messages, so that validators in other languages can be checked against the same fixtures.

### Checking files in an editor

FrameTrail does not write `$schema` into the files it stores. To have an editor check the files of a data folder and show the schemas' descriptions while you edit them, map the files to the published schemas. In VS Code, in `settings.json`:

```json
"json.schemas": [
    { "fileMatch": ["**/_data/config.json"],                           "url": "https://frametrail.org/schemas/1/config.schema.json" },
    { "fileMatch": ["**/_data/tagdefinitions.json"],                   "url": "https://frametrail.org/schemas/1/tagdefinitions.schema.json" },
    { "fileMatch": ["**/_data/resources/_index.json"],                 "url": "https://frametrail.org/schemas/1/resources-index.schema.json" },
    { "fileMatch": ["**/_data/hypervideos/_index.json"],               "url": "https://frametrail.org/schemas/1/hypervideos-index.schema.json" },
    { "fileMatch": ["**/_data/hypervideos/*/hypervideo.json"],         "url": "https://frametrail.org/schemas/1/hypervideo.schema.json" },
    { "fileMatch": ["**/_data/hypervideos/*/annotations/_index.json"], "url": "https://frametrail.org/schemas/1/annotations-index.schema.json" },
    { "fileMatch": ["**/_data/hypervideos/*/annotations/*.json", "!**/annotations/_index.json"],
      "url": "https://frametrail.org/schemas/1/annotation-file.schema.json" }
]
```

Where a data folder has another name, put it in place of `_data`. JetBrains IDEs take the same mappings in Settings → Languages & Frameworks → Schemas and DTDs → JSON Schema Mappings.

## File Layout

```
_data/
├── config.json                  # instance settings (public on a public instance)
├── users.json                   # accounts and their API token hashes — not covered here, never exported
├── tagdefinitions.json          # tags: label, description, group, scale, rank and colour per tag id
├── custom.css                   # global CSS, including custom themes
├── resources/
│   ├── _index.json              # the resource library
│   └── …                        # uploaded files and their thumbnails
├── hypervideos/
│   ├── _index.json              # the hypervideo library, the overview map and the viewer variables
│   └── <id>/
│       ├── hypervideo.json      # metadata, settings, layout, clip, overlays, code snippets, chapters
│       ├── annotations/
│       │   ├── _index.json      # who has an annotation file
│       │   └── <userId>.json    # one user's annotations
│       └── subtitles/
│           └── <lang>.vtt       # WebVTT, one file per language
├── .auth/                       # secrets and external-auth state (also the pairing grant secret, pairing_grant.php) — never served, never exported
├── .collab/                     # presence and locks — ephemeral, never exported
├── .extensions/<name>/          # server extensions' own state — never served, never exported
└── .htaccess                    # privacy gate of a private instance (Apache), written by FrameTrail
```

Ids are strings in JSON (object keys). Hypervideo and resource ids handed out by FrameTrail are counting numbers (`"1"`, `"2"`, …), tracked by the increments in the two index files. Hypervideos passed to the player inline (init options) are numbered by their position, from `"0"`.

FrameTrail writes the files pretty-printed, indented by four spaces.

## Bundles

A bundle is a hypervideo or a whole library as one JSON document — the unit of export and import, independent of the folder layout. Media files are never embedded: they are referenced by URL or by their path in `_data/resources/`, as in the files themselves.

A **hypervideo bundle** holds one hypervideo and everything it needs:

```jsonc
{
    "bundle": "hypervideo",
    "formatVersion": 1,
    "id": "9",                                        // its id where it came from; importers assign a new one
    "hypervideo": { … },                              // hypervideo.json
    "annotations": {
        "index": { … },                               // annotations/_index.json
        "files": { "1": [ … ] }                       // annotations/1.json, keyed by file id
    },
    "resources": { "51": { … } },                     // the resource entries it uses: its clip, items made from resources
    "tagdefinitions": { "fact-check": { … } },        // the definitions of the tags its items name
    "variables": { "region": { … } },                 // the declarations of the viewer variables its items name
    "subtitles": { "en": "WEBVTT\n\n00:00.000 --> …" } // subtitle files as text, keyed by srclang
}
```

A **project bundle** holds a library:

```jsonc
{
    "bundle": "project",
    "formatVersion": 1,
    "hypervideosIndex": { … },                        // hypervideos/_index.json, with the overview map
    "hypervideos": { "9": { "bundle": "hypervideo", … } },  // keyed as in hypervideosIndex; without "resources" and "tagdefinitions"
    "resources": { … },                               // resources/_index.json
    "tagdefinitions": { … },
    "config": { "theme": "studio", "defaultLanguage": "en" },
    "customCSS": "…"                                  // custom.css
}
```

`config` carries only the settings that decide how the library looks and plays: `theme`, `defaultLanguage`, `videoFit`, `hypervideoTransition`, `overviewMode`, `overviewTitle`, `overviewShowSearchBar` and the three pairing settings. Accounts, authentication, privacy and upload settings belong to an instance and never travel. A project bundle never contains `users.json` or anything from the dot-folders (`.auth/`, `.collab/` and any other).

A hypervideo's `globalEvents`, `customCSS` and code snippets are JavaScript and CSS that run in the viewer's browser. An importer should show them and ask before taking them. Other code is part of the content and comes with it: overlays' events (`frametrail:events`), a view's `onClickContentItem`, Custom HTML views, HTML items, and texts whose HTML holds scripts, frames or forms. FrameTrail's import lists all of it (`FrameTrailImport.inventory()`), imports the first group only when asked to, and the second with the content.

Everything else in a bundle is data, whatever it holds: names, descriptions, tags, colours and URLs are escaped where FrameTrail shows them (`FrameTrailMarkup`), and URLs are only followed or loaded when their scheme is http(s) (also mailto and tel for links; blob, file and picture data URLs for media). A reader of bundles from elsewhere should do the same.

## Reading and Writing in Code

FrameTrail reads and writes these files through one implementation, `FrameTrailSerializer` ([`src/_shared/frametrail-core/serialization/`](../src/_shared/frametrail-core/serialization/)). It touches neither the DOM nor a FrameTrail instance, so it works in the browser — `window.FrameTrailSerializer`, loaded by FrameTrail itself — and in Node:

```javascript
const fs = require('fs');
const Serializer = require('./src/_shared/frametrail-core/serialization/FrameTrailSerializer.js');

const model = Serializer.parseHypervideo(JSON.parse(fs.readFileSync('_data/hypervideos/9/hypervideo.json', 'utf8')));
model.overlays[0].start = 4;                          // the working model: start, end, position, attributes, …
const json = Serializer.serializeHypervideo(model, { now: Date.now() });
```

| Function | Does |
|----------|------|
| `parseHypervideo(json)` → model | `hypervideo.json` → `{ meta, config, layout, clips, overlays, codeSnippets, otherContents, chapters, subtitles, globalEvents, customCSS }` (`layout` is `config.layoutArea`) |
| `serializeHypervideo(model, context)` | model → `hypervideo.json`. `context`: `sourcePath` (the video every item targets; omitted: items keep theirs), `now` (written as `meta.lastchanged`), `purpose` (`'save'` or `'export'`, which turns Transcript views into CustomHTML), `subtitles` (parsed cues for that) |
| `parseAnnotationFile(json, source)`, `serializeAnnotationFile(annotations, context)` | an annotation file ⇄ annotations |
| `parseOverlay`, `serializeOverlay`, `parseCodeSnippet`, `serializeCodeSnippet`, `parseAnnotation`, `serializeAnnotation` | single items |
| `parseAnnotationIndex(json)`, `setAnnotationIndexEntry(json, fileId, fields)` | `annotations/_index.json`, including its legacy shape |
| `guestUserID(name)` | the user id of a guest, who edits without an account (see [annotations](#annotations_indexjson-and-annotationsuseridjson)) |
| `schemaOfFile(path)` | the schema a file of a `_data` folder follows, by its path relative to the folder (`hypervideos/9/hypervideo.json` → `hypervideo.schema.json`); `null` for files without one |
| `readBundle(source, format, options)`, `writeBundle(bundle, format, options)` | bundles in a registered format (`registerBundleFormat`) |

Writing keeps what the model does not cover. Every parsed object remembers what it was read from, and writing merges the model's changes into that: what did not change is written exactly as it was stored, legacy representations included; what changed is written in the current form; properties FrameTrail does not know are kept. Two things are always written in the current form: an item's `@context` and its `created` (ISO 8601 with milliseconds), so older files are upgraded by their next save.

The **folder** format maps a bundle to the `_data` layout: a map of paths relative to `_data/` to contents (parsed JSON for `.json` files, text for `.vtt` and `.css`). A project bundle is the whole tree; a hypervideo bundle is its folder under `hypervideos/` plus a `resources/_index.json` with the resources it carries. Reading takes `{ bundle: 'project' }`, or `{ bundle: 'hypervideo', id }` for one hypervideo.

The **html** format is the [portable HTML format](HTML-FORMAT.md): a page with the bundle in a JSON data block, which plays anywhere and is read back without running it. `FrameTrailHTMLFormat`, next to the serializer and loaded the same way, registers it (`readBundle(html, 'html')`, `writeBundle(bundle, 'html', { datapath, config, library })`) and also reads FrameTrail's HTML exports from before this format (`parseLegacy`). A page can also be a project file, edited in place: `readProject` reads it as the `_data` folder of a project, `writeProject` writes the folder back into its data block (see [Editing a Page in Place](HTML-FORMAT.md#editing-a-page-in-place)).

The box-motion math — normalising, sampling and bounding keyframes, and the ease functions — is in `FrameTrailKeyframes`, next to the serializer and loaded the same way. It also has what an outline that changes with the keyframes needs (`morphs(keyframes)`, `samplePoints(keyframes, t)`, the geometry of an outline and the edits of such a track). So are the checks beyond the schemas, `FrameTrailLint` ([below](#checks-beyond-the-schemas)).

Inside the player, scripts and extensions read and change the open hypervideo in this format through `instance.edit`, which validates against the schemas and keeps what it does not know ([EXTENDING.md](EXTENDING.md#editing-the-hypervideo)).

## Checks Beyond the Schemas

A schema judges one file at a time. Data can be valid file by file and still not do what was meant: an overlay that starts after the end of the video, an annotation file the index does not list. `FrameTrailLint` (`src/_shared/frametrail-core/serialization/`, next to the serializer and loaded the same way: `window.FrameTrailLint` in the browser, `require()` in Node) finds these.

```javascript
const Lint = require('./src/_shared/frametrail-core/serialization/FrameTrailLint.js');

const parts  = Lint.partsOf(bundle, { hypervideoId: '9', duration: 600 });   // a hypervideo bundle or a project bundle
const result = Lint.run(parts);                                              // or Lint.run(parts, { rules: ['chapter-order'] })
// { errors: 1, warnings: 0, findings: [{ rule: 'item-outside-video', severity: 'error', kind: 'overlays',
//   ref: '2026-10-01T10:00:00.000Z', message: 'Runs from 605 s to 620 s, outside the video (0 s to 600 s); the player never shows it.' }] }

Lint.checkFolder(files);   // a _data folder in the folder format → [{ path, message }]
```

`run()` checks one hypervideo against the rules below. `partsOf()` reads it from a bundle the way the editor does (through the serializer, so an item's `created` is in its ISO form). `duration` is the length of the video as the media file tells it, for a clip that does not say (`duration` 0, no `out`); without it the end of such a video is unknown, and the rules that need it check only the start. A finding names what it is about by `kind` and `ref` — an item's `created`, a chapter's `start`, the language of subtitles — and an annotation also by its `creator`. `Lint.RESULT_SCHEMA` describes the result, in the schema subset.

| Rule | Severity | Finds |
|------|----------|-------|
| `item-outside-video` | error | an item or chapter the player never reaches: at or after the end of the video, or before its start (the clip's `in`) |
| `item-partly-outside` | warning | an overlay or annotation that runs past the end of the video or begins before its start |
| `overlay-overlap` | warning | two overlays covering the same area at the same time; hotspots and cursors are meant to lie over others and are left out, and so are two overlays whose conditions cannot hold for the same viewer |
| `unknown-resource` | warning | the clip or an item naming a resource that is not in the library |
| `empty-required` | error | an item lacking what its type needs: a source, text (or a visible shape), HTML, a question and answers, a position, chart data, the target of an action (a hotspot's, a quiz answer's, a quiz's `onAnswered`), code |
| `missing-license` | warning | an overlay made from a library resource, or showing a media file, without a licence type |
| `chapter-order` | warning | chapters not stored in order of their start, or two with the same start |
| `cue-outside-video` | warning | subtitle cues that start at or after the end of the video, so probably belong to another one |
| `circular-view-unshown` | warning | a view in the ring around the video (`areaCircular`) that is not shown as stored: another type than a collection (`TimedContent`), or a large one (shown as medium) |
| `quiz-defaults` | warning | a quiz that marks more than one answer as default (decided on a tie or when nobody answers): only the first counts |
| `quiz-results-empty` | warning | a Quiz Results view (`QuizResults`) in a hypervideo with no question to list: no quiz overlay, and no quiz annotation together with a collection view (`TimedContent`) to show it |
| `open-when-active-unused` | warning | a collection view that opens its area only while an annotation is active (`openWhenActive`) where that never happens or does nothing: in a hypervideo without annotations, or in the area for paired phones (`areaCompanion`) |
| `hide-when-paired-unused` | warning | a view in the area for paired phones (`areaCompanion`) that is set to be hidden while a phone is paired (`hideWhenPaired`), which does nothing there |
| `keyframe-points-uneven` | error | a freeform hotspot whose keyframes carry outlines (`points`) that do not fit together: a keyframe without one, different numbers of points, or fewer than three. The outline then does not change over time |
| `keyframe-points-unused` | warning | outlines (`points`) on the keyframes of an overlay that is not a freeform hotspot: they are ignored |
| `theme-color-unknown` | warning | a colour of an item (its type's, its hover style's, an animation's) that names a theme colour which does not exist (`theme:` and another name than the three below): the type's default is drawn instead |
| `tag-group-unknown` | warning | a tag the items use that is a value of a group (`group` in `tagdefinitions.json`) which is not defined: it counts as a tag without a group |
| `tag-group-nested` | warning | a tag the items use whose group is itself a value of a group, or that names itself as its group: groups have one level, so it counts as a tag without a group |
| `tag-rank-missing` | warning | an ordinal group (`scale: "ordinal"`) whose values the items use, with values without a `rank`: they come after the ranked ones, by label, which may not be their place on the scale |
| `tag-relation-unused` | warning | an annotation with `frametrail:tagRelation` but no two tags that are values of one group: the setting does nothing |
| `timelines-tags-empty` | warning | a Timelines view by tags (`filterAspect: "tags"`) for which no annotation has a tag (one its `collectionFilter.tags` names, or a value of one): it stays empty |
| `condition-invalid` | error | a condition (`frametrail:condition`, or a subtitle cue's identifier written as JSON) that cannot be read as meant: a clause under a name that cannot name a variable, a clause that is none of the forms (it never holds, so the item is never shown), a condition that is no object |
| `variable-unknown` | warning | a condition, what a hotspot or a quiz sets, or an overlay's binding, naming a viewer variable that is not declared (`hypervideos/_index.json` → `variables`) or a value its variable cannot have; only where the declarations are known |

`checkFolder()` looks at a whole folder for files that do not agree with each other, and for the files no schema describes: a `.json` file that is not JSON; a `.vtt` file the player cannot read as meant (no `WEBVTT` header, a cue timing it does not read, a cue that ends before it starts; `checkVTT(text)` checks one text); a hypervideo `hypervideos/_index.json` lists without its `hypervideo.json`, or one it does not list; a hypervideo without `annotations/_index.json`; an annotation file without its entry in that index, or an entry without its file; a `subtitles` entry without its `.vtt` file, or a `.vtt` file no entry names. A project file is checked through its folder, `FrameTrailHTMLFormat.readProject(html).files`.

The fixtures in [`tests/fixtures/lint/`](../tests/fixtures/lint/) and the [rules in tests/README.md](../tests/README.md#lint-rules) specify both exactly. `node tests/run-js.mjs --data=path/to/_data` runs them on a folder of your own and lists the findings.

## The Files

### `config.json`

Instance settings. Missing keys mean the defaults in the schema. On a public instance anyone can read this file, so it must never hold a secret: the secret half of external authentication lives in `_data/.auth/config.php`, and an extension's secrets in `_data/.auth/<name>.php`.

Booleans are strict. The server refuses uploads only when `allowUploads` is `false` and treats an instance as private only when `alwaysForceLogin` is `true`; the strings `"false"` and `"true"` do neither. [docs/INTEGRATION.md](INTEGRATION.md#writing-the-settings) lists the settings with what a missing key means and when a change takes effect; [docs/DEPLOYMENT.md](DEPLOYMENT.md#configuration) covers `externalAuth`, `externalSettings`, `userAvatars` and `apiTokens`.

`pairingBrokerURL`, `pairingButtonVisible` and `pairingCompanionURL` set up pairing with phones ([docs/PAIRING.md](PAIRING.md)): the broker phones and the player find each other through (a URL, or a path on the player's own server; empty: pairing off), whether the player controls offer the pairing button, and the page a phone opens (empty: `companion.html` beside the player page). What a paired phone shows is per hypervideo, in its `config.layoutArea.areaCompanion`.

`hypervideoTransition` is what the viewer sees while a jump leads from one hypervideo to another: `"none"` (the default; the hypervideo changes at once, and the start screen with the next one's title shows when the change takes a while), one of the built-in looks `"fade"`, `"wipe"` and `"iris"` (a black cover comes in over the hypervideo that is left and goes out over the next one), or the name of a loaded extension that has a transition ([docs/EXTENDING.md](EXTENDING.md#slots)); a name that is neither means none. Only jumps from inside a hypervideo are covered: the "Jump to hypervideo" action of hotspots and quiz answers, event code that writes the address, Back and Forward between hypervideos. Opening a hypervideo from the overview and every change while editing have no transition, and a viewer who asks for reduced motion gets a short fade whatever is set. Whether the hypervideo arrived at then plays is its own `config.autoplay`.

`extensions` lists extensions the instance loads, each `{ name, script, style, settings }` ([docs/EXTENDING.md](EXTENDING.md#writing-an-extension)). `script` and `style` are paths relative to the page, so on its origin; the player refuses anything else. `settings` is handed to the extension's `init()` untouched; FrameTrail neither reads nor validates it, so the schema leaves it open. An extension that cannot be loaded is skipped, so a `_data` directory naming one works on an installation that does not have it. An entry also switches on the extension's server part, if the installation has one in `_server/extensions/<name>/`.

### `tagdefinitions.json`

```json
{ "fact-check": { "label": "Fact check", "description": "Claims checked against sources." } }
```

The tags of the instance, keyed by id: each has a `label` and an optional `description`. Items refer to tags by id in `frametrail:tags`; a content view's `collectionFilter.tags` shows the annotations having any of the tags it lists. Only editors see labels and descriptions: in the tag pickers and in Manage Tags.

Annotation thumbnails carry their tag ids as class names (`resourceThumb fact-check`), so global CSS can style tagged annotations. That is why an id never changes: renaming a tag changes its label only. FrameTrail makes the id of a new tag from its label, as a class name: lowercase letters, digits and dashes, starting with a letter (`Größe` → `grosse`, `2024` → `tag-2024`), with `-2`, `-3`, … when it is taken. Ids in older files may have other characters.

An item may name a tag that is not defined, for instance after the tag was deleted: deleting removes only the definition. Such a tag shows as its id, marked as no longer defined, until the item's author removes it or the tag is defined again with that id.

#### Groups of values: a scheme of codes

Tags can form a scheme of codes, as film analysis, qualitative video research or sports coding use: a group (Field Size) and its values (long shot, medium shot, close-up). A tag is a value of the group its `group` names; it is drawn in its `color`, placed by its `rank`, and a group whose `scale` is `ordinal` orders its values on a scale:

```json
{
    "fieldsize":         { "label": "Field Size", "scale": "ordinal", "rank": 1 },
    "fieldsize-long":    { "label": "long shot", "group": "fieldsize", "rank": 1 },
    "fieldsize-close":   { "label": "close-up", "group": "fieldsize", "rank": 3, "color": "#cf3239" },
    "mood":              { "label": "Music Mood", "color": "theme:accent" },
    "mood-tense":        { "label": "tense", "group": "mood" },
    "dialogue":          { "label": "Dialogue" }
}
```

- **`group`**: the id of the tag this one is a value of. Groups have one level: the group is another defined tag without a `group` of its own. A tag whose group is not defined, is itself, or has a group counts as a tag without a group (lint `tag-group-unknown`, `tag-group-nested`). A tag that has values cannot become a value itself (Manage Tags refuses it).
- **`rank`**: a number; the order of a group's values, and of the tags without a group (the rows of a Timelines view by tags). Tags with a rank come first, the smaller first, then the others by label (then id). Only the order counts, never the distance between ranks; the order of the keys in the file means nothing.
- **`scale`**: `ordinal` for a group whose values are ordered (each value's level is its place: 1 to n), `nominal` (the default, not written) for categories.
- **`color`**: a CSS colour or a theme colour (`theme:accent`, `theme:background`, `theme:text`), drawn wherever FrameTrail draws the tag: its bars and legend entry in a Timelines view by tags, a dot in the tag pickers and beside its label with `showTags`. A value without a colour of its own takes one of the theme's palette for tags by its place: an ordinal group spreads its values over the twelve steps `--tag-scale-1` (its first value) to `--tag-scale-12` (its last), a nominal one takes `--tag-palette-1` to `--tag-palette-12` in turn ([docs/EXTENDING.md](EXTENDING.md#tags-in-colour)). A tag without a group and without a colour is drawn in the theme's accent colour.
- **Labels** are unique among the values of one group, and among the tags without a group: two groups may each have a value "neither".

An annotation names its values in `frametrail:tags`. Several values of one group hold at once (`["setting-day", "setting-exterior"]`); `frametrail:tagRelation` says when they relate otherwise (see Annotations). A view's `collectionFilter.tags` that names a group also lets the annotations with one of its values through.

FrameTrail v1.5.5 and older read the label and description of such a tag and keep its other fields as long as nobody edits it; editing a tag there writes only its label and description.

Older files have a label and description per language code (`{ "lecture": { "en": { "label": "Lecture" }, "de": { "label": "Vorlesung" } } }`). FrameTrail reads the label in the interface language, else the English one, else the first, and writes the one-label form the first time the tag is edited.

### `resources/_index.json`

The resource library: uploaded files and external links that overlays and annotations can be made from. An entry has a `type`, a `name`, a `src` (a file name in `_data/resources/`, or a URL — for embeds the embed URL), an optional `thumb`, licence fields and type-specific `attributes`.

An item made from a resource keeps its **own copy** of the resource's data (`src`, `thumb`, licence, attributes) and refers back with `frametrail:resourceId`. Changing or deleting the resource does not change the item. `created` here is in seconds, unlike almost everywhere else.

A video entry may still carry `subtitles` (file names keyed by language) from earlier versions, which stored subtitle files uploaded together with a video. Nothing reads or writes them any more: a hypervideo's subtitles are in its own `subtitles/` folder.

### `hypervideos/_index.json` and the overview map

```jsonc
{
    "hypervideo-increment": 10,
    "hypervideos": { "1": "./1", "9": "./9" },        // id → folder, relative to _data/hypervideos/
    "overviewMap": {
        "background": "1_1788531102_overview.svg",     // the src of an image resource
        "backgroundColor": "#2f3139",
        "fit": "contain",                              // or "cover"
        "padding": 5,                                  // space kept clear around the image …
        "paddingUnit": "percent",                      // … in percent of the map area's width, or "px"
        "pinStyle": "thumb",                           // or "icon"
        "pinIcon": "icon-location-2",                  // the icon of icon pins
        "pinAnimation": "ripple",                      // or "none", "pulse", "scale", "wobble", "glow"
        "cardShape": "rectangle",                      // or "circle": the card a pin opens
        "lastchanged": 1788942480663,                  // compare-and-swap token, milliseconds
        "markers": {
            "9": { "x": 0.371, "y": 0.182, "size": 6.08 },                       // one pin
            "1": [ { "x": 0.2, "y": 0.6, "size": 6 }, { "x": 0.8, "y": 0.3 } ]   // placed twice
        }
    }
}
```

The overview shows the hypervideos as a grid or, when `config.json` has `overviewMode: "map"`, as pins on the map's background. Markers are keyed by hypervideo id; a marker is one pin, or a list of pins for a hypervideo placed more than once (FrameTrail writes a single pin as the pin itself, never as a list of one). A pin's `x`/`y` are its centre in 0–1 of the background image, `size` its diameter in percent of the stage width; a hypervideo without a marker is not on the map. The map is content, so it lives here rather than in the settings.

The other keys of `overviewMap` say how the map looks (Map Settings, opened while arranging the map). All are optional; a missing key has its default:

| Key | Values | Default | |
|---|---|---|---|
| `background` | the `src` of an image resource | none | The image the pins are placed on. Without one the map is an empty area. |
| `backgroundColor` | a CSS colour | the theme's | Around and behind the image. |
| `fit` | `"contain"`, `"cover"` | `"contain"` | The whole image is shown, or it fills the map area and its edges are cropped. |
| `padding` | a number, 0 or more | `0` | Space kept clear between the edges of the map area and the image, the same on all four sides. |
| `paddingUnit` | `"percent"`, `"px"` | `"percent"` | The unit of `padding`: percent of the map area's width, or pixels. |
| `pinStyle` | `"thumb"`, `"icon"` | `"thumb"` | A pin shows its hypervideo's thumbnail, or all pins show the same icon. |
| `pinIcon` | a class of the FrameTrail icon font | `"icon-location-2"` | The icon of icon pins. Kept while `pinStyle` is `"thumb"`, so the choice is not lost. |
| `pinAnimation` | `"none"`, `"ripple"`, `"pulse"`, `"scale"`, `"wobble"`, `"glow"` | `"none"` | How the pins draw attention. Not shown to viewers who ask for reduced motion. |
| `cardShape` | `"rectangle"`, `"circle"` | `"rectangle"` | The card a click on a pin opens (the hypervideo's thumbnail, title and play button): a rectangle with the title inside it, or a circle with the title below it. |

#### Viewer variables

The index also declares the library's viewer variables, and may name an id of the library:

```jsonc
{
    "hypervideo-increment": 10,
    "hypervideos": { "1": "./1", "9": "./9" },
    "id": "p-4f9c2ak07xw3m1qz8b5d",                   // made once, at random
    "variables": {
        "region": {
            "label": "Where you are tomorrow",          // editors see label and description
            "description": "Asked once at the start of the forecast.",
            "values": [                                 // the values it can have, in order; missing: any value
                { "value": "north", "label": "North Coast" },
                { "value": "harbour", "label": "Harbour" }
            ],
            "default": null,                            // the value a viewer starts with; missing or null: none
            "remember": true                            // false: the value lasts only as long as the page
        }
    }
}
```

A variable has a name and, for each viewer, a value: a text, a number, `true` or `false`, or none (`null`). The viewer gives it one by what they do: an answer of a quiz or a click on a hotspot that has a `set` ([TYPES.md](TYPES.md#quiz)), `{ "region": "north" }`; `null` takes the value away. Event code, extensions and the page can set values too (`FrameTrail.module('Variables').set('region', 'north')` in event code; the `variableValues` init option). Items then carry a [condition](#conditions) on variables and are shown only to the viewers for whom it holds: one hypervideo plays differently for different viewers, without jumping anywhere.

- **Names** consist of lowercase letters and digits, in parts joined by a dot or a dash, start with a letter and have at most 64 characters: `region`, `high-contrast`, `forecast.sky`. An entry under another key is ignored.
- **Values:** a variable with `values` takes only those (and none); a value that is not listed is never set. Without `values` it takes any value: a text someone entered, a number an extension measured. Conditions compare values as texts, so `14` and `"14"` are the same.
- **They belong to the library,** not to one hypervideo: a value lasts across its hypervideos, and across visits where the variable is remembered (`remember`, on by default). Remembered values are kept in the browser's storage (`localStorage`), on that device only, under `frametrail-variables:` and the address of the data folder; where the data has no address of its own (a local folder, a project file, a project bundle given to the page) under the library's `id`, and without one under the page's address. On a server a signed-in user's values are kept apart from those of others who use the same browser. Storage that is missing, full or forbidden keeps nothing; everything else works.
- **Not declared:** a variable that the index does not declare can still be set by code or an extension. It lasts as long as the page and is never remembered.
- **For style sheets:** the player's element (the `target` of `init()`, class `frametrail-body`) carries each declared variable that has a value as an attribute, `data-var-<name>` with a dot of the name written as a dash: `.frametrail-body[data-var-high-contrast="on"] …`.
- **With phones paired** the values are the room's: a quiz the phones vote on sets them at the player by its decision, and every phone shows what the conditions say for the player's values ([PAIRING.md](PAIRING.md)). A phone keeps none.
- **Versions before variables** ignore `set` and conditions: they show every item to everyone.

### `hypervideos/<id>/hypervideo.json`

```jsonc
{
    "meta": { "name": "…", "description": "…", "thumb": "…", "creator": "demo", "creatorId": "1",
              "created": 1783322367127, "lastchanged": 1791235975527 },
    "config": { "openAnnotations": "dynamic", "autohideControls": false, "captionsVisible": false,
                "clipTimeVisible": false,
                "layoutArea": { "areaTop": [], "areaBottom": [], "areaLeft": [], "areaRight": [ { "type": "Transcript", … } ] } },
    "clips": [ { "resourceId": "51", "src": "1_1783322343_lecture.mp4", "duration": 0, "in": 0, "out": 0 } ],
    "contents": [ … ],                                // overlays and code snippets
    "chapters": [ { "start": 8, "title": "Chapter 3" } ],
    "subtitles": [ { "src": "en.vtt", "srclang": "en" } ],
    "globalEvents": { "onReady": "", "onPlay": "", "onPause": "", "onEnded": "" },
    "customCSS": ""
}
```

- **`meta.lastchanged`** is the compare-and-swap token of server-mode saves: a save carries the value it loaded, and the server refuses it when the file has changed since. A tool that writes this file must change it, or an editor that has the hypervideo open overwrites the tool's change with its next save. In local-folder mode the token is the file's modification time instead, so there any write is noticed (the editor shows that the hypervideo changed and refuses to save over it); a tool should still change `lastchanged`, for the same folder served by PHP.
- **`clips`** — only the first clip is played. `src` is a file name in `_data/resources/` or a URL (MP4, WebM, HLS, YouTube, Vimeo). Without `src` and `resourceId` the hypervideo has no video, just a timeline of `duration` seconds. `in` and `out` clip the media: the hypervideo shows the media from `in` to `out` (`0` or missing: its end). Reaching `out` while playing is the hypervideo's end, as the end of its media is: playback stops there and the hypervideo's `onEnded` code runs (for YouTube and Vimeo too, which the player stops at `out`).
- **`config.layoutArea`** — the content views around the video, in four areas, and those of a phone paired with the player in `areaCompanion` ([docs/PAIRING.md](PAIRING.md)): never shown in the player itself; medium views are laid out like the right area's, a large collection shows the annotations at full size in a swipeable row that follows the playback, and a small view is shown (and saved) as medium; empty or missing means the phone shows no views. `areaCircular` holds one collection (`TimedContent`) shown as a grid of annotation thumbnails in rings around the video, clockwise in time from the cell left of the video's bottom edge; the video shrinks to make room for more rings. It is small or medium (a large view is shown, and saved, as medium), a view of another type is not shown, and at 768 px player width or less, or when the thumbnails do not fit around the video, they form a row below the video instead; empty or missing means no ring. The view's `ringGap` (pixels, default 6) is the space between the thumbnails, between them and the video, and between the ring and the player's edges. An area FrameTrail does not know (one of a later version) is kept as it is when the hypervideo is saved. A content view is told apart by `type`: `TimedContent` (a collection of annotations, filtered by `collectionFilter`; `showTags: true` shows the labels of an item's tags above its title, in a medium view, leaving out tags without a definition; `itemShape: "circle"` shows the items of a small view as circles (`rectangle` by default), in the top and bottom areas, the left and right areas and the ring, whose cells are square then; with `openWhenActive: true` its layout area is open only while one of its annotations is active: it opens when one starts, closes when the last has ended and stays open between two that are no more than `openGap` seconds of video time apart, default 3; in an area with several views only the view in the tab that is shown opens and closes it, with its own gap, and FrameTrail never changes the tab: the views in the other tabs neither open the area nor keep it open (their annotations are not shown, so they do not pause and their quizzes are not asked at the player), nothing automatic happens while the shown tab's view does not have the option, and when the hypervideo loads the shown tab is the area's last view; what the viewer or event code opens or closes by hand, and a tab the viewer picks, stays until the annotations of the shown tab's view next want something else; around the video and in the ring, not for the phones' views, and `initClosed` has no effect on such a view), `CustomHTML`, `Transcript` (built from the subtitles of `transcriptSource`; empty, or a language without subtitles, means the first subtitles), `Timelines` (rows of bars over the hypervideo's time, one row per user (`filterAspect: "creatorId"`, the default; the signed-in user's own annotations have no row), per type of annotation (`"type"`), or per tag (`"tags"`: a row per tag without a group in the order of the tag definitions, with a legend of the group's values that the row's annotations name; each annotation lies in the row of every such tag it names, directly or through one of its values, its bar drawn in its values' colours, as high as its level on an ordinal scale, as a slope or side by side where its `frametrail:tagRelation` says; `collectionFilter.tags` then also picks the rows: a value picks its group's row), any other field of the annotations giving a row per value; `zoomControls: true` adds buttons that zoom into the time; a row can be dragged to another place for as long as the page is open, a click on a bar goes to its start, and a row's annotations download as a tab-separated file; an annotation's `frametrail:graphdata` is drawn in its bar, in a row by tags in the colour of its value or row on the row's ground), `Chapters` (the chapters as cards, or with `chapterStyle: "steps"` as a progress indicator: a dot per chapter on a line that fills up to the chapter that plays; `showChapterTime: false` hides the start times) and `QuizResults` (the hypervideo's questions and what was answered: its quiz overlays and the quiz annotations a `TimedContent` view shows, a dot each, in rows by chapter or by question (`quizRows`: `chapters`, the default, or `questions`); with a score, a legend and a "Start again" button as `showQuizScore`, `showQuizLegend` (both on unless `false`) and `showQuizRestart` say; `rememberQuizResults` keeps the results in the browser's storage, for the hypervideo, when any of its views says so; not shown in the ring). A transcript view is stored as a transcript; only an export that has to stand alone may turn it into `CustomHTML`. A view's `contentSize` (`small`, `medium`, `large`) means what its type makes of it, and a layout area is as large as the view in its shown tab: annotations are a strip of icons, thumbnails, or shown in full (in a medium view of the left and right areas a text is a card with its title and its whole text), and `CustomHTML` has their sizes; in the top and bottom areas chapters as steps, quiz results, timelines (up to 2, 4, 8 rows) and transcripts (in columns, up to 3, 6, 12 lines; in a player 768 px wide or less one column that scrolls) are as high as their content, chapter cards as high as their thumbnail and text; in the left and right areas each type has its own widths, and a transcript, timelines and chapter cards have no `small` there (too narrow to read: such a view is shown, and saved, as `medium`). Any view of the player (not a phone's) with `hideWhenPaired: true` is hidden while a phone is paired with the player (at least one connected), for a view whose content the phones show: its tab goes, and its area with it when no other view is left there; where it was the tab that is shown, the tab beside it is shown meanwhile, and it is the shown tab again once no phone is paired, unless the viewer picked another tab meanwhile.
- **`config.openAnnotations`** — how an annotation of a small or medium collection view in the top or bottom area opens when the viewer clicks it (hypervideo settings → Advanced Options, "Open annotations"): `"dynamic"` (the default; its details open in the layout, between the area and the video, and the video makes room) or `"preview"` (in the preview window on the video, which pauses it, as annotations of the left and right areas and the ring always do). Optional: missing means `"dynamic"`. Files of earlier versions have `config.slidingMode` (`"adjust"`, `"overlay"` or `"none"`) and `config.slidingTrigger` (`"key"` or `"click"`) instead: both are legacy and not used, whatever their values (a hypervideo with `"overlay"` opens its annotations in the dynamic layout too), and they stay in a file as they are. New hypervideos are written without them.
- **`config.autoplay`** — `true`: the hypervideo starts playing when the viewer comes to it inside the page, after a jump from another hypervideo (once a transition between them is over, see `hypervideoTransition` in `config.json`) or when it is opened from the overview. It never starts on a freshly loaded page, where the browser would refuse sound before a click, and never while editing. Optional: missing means `false`, and the editor writes the key once the switch (hypervideo settings → Advanced Options) is turned on.
- **`chapters`** — `{ start, title, description? }`, ordered by `start`; `description` is an optional second line that Chapters views show below the title. A chapter has no other identity than its `start`, which is unique within the hypervideo.
- **`subtitles`** — one WebVTT file per language in the `subtitles/` folder next to the file, named `<srclang>.vtt`. The editor shows them as transcripts (the Transcripts edit mode), in Transcript views and as captions; cue times are on the video's timeline (a clip with an in point starts later than 0). It keeps what it does not change in a file (header, NOTE, STYLE and REGION blocks, cue ids and settings, line endings) and writes cues in the order of their start. A speaker is a voice tag at the start of a cue (`<v Ada>Hello`); `config.captionsVisible` turns captions on from the start.
- **`globalEvents`** — JavaScript run on player events, edited in the hypervideo settings (Advanced Options). Event code is the body of a function called with `FrameTrail` (the instance) and `hypervideo` (its HypervideoController): besides `play()`, `pause()` and `currentTime`, it has `openLayoutArea(name)`, `closeLayoutArea(name)` and `toggleLayoutArea(name)` for the layout areas `top`, `bottom`, `left`, `right` and `circular`. The same goes for an overlay's `frametrail:events`; the editors' action presets insert these calls.
- **`customCSS`** — deprecated: CSS for this hypervideo. It is still applied while the hypervideo is shown, but FrameTrail no longer edits it; CSS belongs in the instance's `custom.css`.

### `annotations/_index.json` and `annotations/<userId>.json`

Each user's annotations of a hypervideo are in their own file, named by user id, and only that user (or an administrator through the server) writes it. A new hypervideo starts with its maker's own file, empty, and `mainAnnotation` naming it; a copy (Fork) keeps its maker's annotations only. The index lists the files:

```json
{
    "mainAnnotation": "1",
    "annotationfiles": {
        "1": { "name": "demo", "description": "demo's annotations", "created": 1773150038,
               "lastchanged": 1791417588906, "hidden": false, "owner": "demo", "ownerId": 1 }
    }
}
```

`created` is in seconds, `lastchanged` in milliseconds (seconds in older files). `lastchanged` is the compare-and-swap token of the user's file: the editor's save carries the value it loaded (`annotationfileSave` → `baseVersion`; `0` for a user who had no file), and the server refuses it with code 7 when the file has been saved since — from another tab, or by a script with the user's API token — so the editor shows that the annotations changed instead of overwriting them. A tool that writes an annotation file must therefore change its entry's `lastchanged` (`annotationfileSave` does; it may also send `baseVersion` itself). In a local folder or project file the token is the file's version (modification time and size), so there any write is noticed. User ids are strings, except `ownerId`, which the server writes as a number. In local-folder mode there are no accounts: a user id is derived from the name the user enters, as `guest_<name>-<hash>` (the name "Anna B" gives `guest_anna-b-919e0619`; `FrameTrailSerializer.guestUserID(name)` computes it), so the same name finds its annotation file again. An annotation file is a JSON array of annotations (below).

## Items: Overlays, Code Snippets and Annotations

Overlays and code snippets (in `hypervideo.json` → `contents`) and annotations (in the annotation files) are [W3C Web Annotations](https://www.w3.org/TR/annotation-model/) with FrameTrail's extension terms:

```jsonc
{
    "@context": ["http://www.w3.org/ns/anno.jsonld", "https://frametrail.org/ns/context.jsonld"],
    "type": "Annotation",
    "frametrail:type": "Overlay",                      // Overlay | CodeSnippet | Annotation
    "creator": { "nickname": "demo", "type": "Person", "id": "1" },
    "created": "2026-10-06T09:36:45.127Z",
    "frametrail:tags": ["intro"],
    "target": {
        "type": "Video",
        "source": "1_1783322343_lecture.mp4",          // the hypervideo's video
        "selector": {
            "type": "FragmentSelector",
            "conformsTo": "http://www.w3.org/TR/media-frags/",
            "value": "t=12.5,20&xywh=percent:18,22,47,40"
        }
    },
    "body": {
        "type": "TextualBody",
        "frametrail:type": "text",                     // the resource type
        "format": "text/html",
        "value": "",
        "frametrail:name": "Welcome",
        "frametrail:thumb": null,
        "frametrail:resourceId": null,
        "frametrail:attributes": { "text": "&lt;p&gt;Hello&lt;/p&gt;", "animation": { "in": { "preset": "fadeIn" } } }
    },
    "frametrail:events": { "onClick": "console.log('clicked');" },
    "frametrail:pause": true
}
```

| `frametrail:type` | Lives in | Target selector | Notes |
|-------------------|----------|-----------------|-------|
| `Overlay` | `hypervideo.json` → `contents` | time span and box | shown over the video; may move (keyframes) and rotate; `frametrail:events`, `frametrail:pause`, `frametrail:condition`, `frametrail:bindings` |
| `CodeSnippet` | `hypervideo.json` → `contents` | a point in time `t=<start>` | body is `TextualBody`, `frametrail:type` `codesnippet`, `format` `text/javascript`, the code in `value`; FrameTrail has no editor for them, they run when written into the file; `frametrail:condition` |
| `Annotation` | `annotations/<userId>.json` | time span | shown in timelines and content views; `frametrail:uri`, `frametrail:graphdata`, `frametrail:tagRelation`, `frametrail:pause`, `frametrail:condition` |

`frametrail:tagRelation` (annotations) says how two or more of its tags that are values of one group relate, in their order in `frametrail:tags`: `"evolving"`, the value changes from the first to the last over the annotation's time span (a zoom from a medium shot to a close-up: a Timelines view by tags draws a slope from one value's level and colour to the next); `"contrasting"`, the values stand against each other at the same time (on an ordinal scale bars of their own heights in front of each other, else shares with a line between them). Missing or `null`: they hold at once (equal shares, one above the other). It applies to every group of which the annotation has two or more values; with fewer it does nothing (lint `tag-relation-unused`). The editor offers it beneath an annotation's tags when it has two values of a group.

`frametrail:pause: true` (overlays and annotations) pauses the video at the item's start: when playback crosses it, or starts at it (an item at 0:00, "Play from here"); seeking into the middle of its time span does not. An annotation pauses only while it is shown: in a content view of the player that is the shown tab of an open area, or in the phone area while phones are paired. Items made in the editor get their type's default — `true` for quizzes and the plain hotspot, `false` otherwise; a missing `frametrail:pause` is `false`.

### Conditions

`frametrail:condition` (overlays, code snippets and annotations) says for which viewers the item is there, by their [variables](#viewer-variables). It is an object of clauses, one per variable name, which must all hold:

```jsonc
"frametrail:condition": {
    "region": "north",                       // the variable has this value
    "level": ["basic", "advanced"],          // … one of these (null among them: or none)
    "seen-intro": null,                      // … no value
    "language": { "not": ["de", "fr"] }      // … none of these; { "not": null }: it has a value
}
```

An item is active while playback is in its time span **and** its condition holds. The condition is checked again whenever a variable changes, also while the video is paused, so an answer shows at once. What follows from being active follows from the condition too: an overlay's `onStart` and `onEnd` code, an audio or video overlay that plays along (a narration with one clip per variant), `frametrail:pause` (an item pauses only when its condition holds as playback crosses its start), a quiz being asked, an annotation's place in the lists, timelines and Quiz Results views, and an area that opens with its annotations. A code snippet runs only for viewers for whom its condition holds. A clause that is none of these forms never holds; an item without a condition is there for everyone.

While editing (every edit mode but the Preview) all items are there, whatever their condition, unless the editor switches on "Show only what this viewer sees" (the "Viewing as" button of the timelines).

A subtitle cue carries a condition as its WebVTT identifier, the line above its timing line, written as JSON on one line:

```
{"region": "north"}
00:00:21.900 --> 00:00:25.295
On the north coast, expect a fresh westerly wind.
```

Such a cue is shown, and listed in a Transcript view, only for viewers for whom the condition holds. Any other identifier means nothing to FrameTrail.

### Values in content

An overlay can show the value of a viewer variable. `frametrail:bindings` (overlays) names, per attribute of `frametrail:attributes`, the variable whose value the attribute takes while the variable has one:

```jsonc
"body": { "frametrail:type": "counter", "frametrail:attributes": { "from": 0, "to": 14, "suffix": "°" } },
"frametrail:bindings": { "to": "forecast.tmax" }       // counts to the forecast's value; to 14 without one
```

**The stored attribute is the fallback.** A viewer whose variable has no value sees what is stored (a sample forecast, say), and so do versions before variables, exports without the extension that supplies the values, and editors: while editing, the stored attributes are shown and changed, never a viewer's values. Any attribute a type reads can be bound; the value replaces it as it is (a chart's `data` takes a text of its "Label: value" lines, a counter's `to` a number).

In texts (text and html items, Custom HTML views), an element with `data-var` shows the variable's value in place of its own content, which is the fallback:

```html
<p>Sunrise at <span data-var="forecast.sunrise" data-var-format="time">7:58</span> in <span data-var="place.name">your town</span></p>
```

`data-var-format` says how the value is written: `number` or `number:1` (decimals; in the language's notation), `time` (on the 24-hour clock), `date` or `weekday` for a value that is a date and time (`2026-12-04T07:58`, shown as that place's clock says, not moved to the viewer's time zone). Without it the value is shown as it is. The rich-text editor of text overlays does not know such elements and may drop them when the text is edited there; in HTML items they stay.

Where the values come from is not FrameTrail's business beyond what viewers choose: an extension or the page sets them (`FrameTrail.module('Variables').set({ 'forecast.tmax': 9 })`), for instance from a service it asks. FrameTrail itself fetches nothing. A few values it knows by itself, and a value set under one of these names wins over it:

| Name | Value |
|---|---|
| `now.time` | the viewer's time of day, `14:32`; content that shows it follows the minute while the video's time moves |
| `now.hour` | the hour, 0 to 23 |
| `now.daypart` | `morning` (from 5), `afternoon` (from 12), `evening` (from 18), `night` (from 23): for a condition, such as a greeting |
| `now.date`, `now.weekday` | today, for the formats `date` and `weekday` |
| `language` | the interface language |
| `paired` | `yes` while a phone is paired, else no value |

### Resource types

The body's `frametrail:type` is the resource type. It decides how the item is rendered and which schema in `schemas/attributes/` describes its `frametrail:attributes`.

| `frametrail:type` | Overlay | Annotation | Resource | `body.type` | `body.format` | `src` in |
|-------------------|:-------:|:----------:|:--------:|-------------|---------------|----------|
| `text` | ✓ | ✓ | | TextualBody | text/html | `value` |
| `html` | ✓ | ✓ | | | | `source` |
| `quiz` | ✓ | ✓ | | TextualBody | text/html | `value` |
| `hotspot` | ✓ | | | TextualBody | text/html | — |
| `cursor` | ✓ | | | Dataset | application/x-frametrail-cursor | — |
| `counter` | ✓ | | | Dataset | application/x-frametrail-counter | — |
| `chart` | ✓ | | | Dataset | application/x-frametrail-chart | — |
| `image` | ✓ | ✓ | ✓ | Image | image/`<extension>` | `source` |
| `video` | ✓ | ✓ | ✓ | Video | video/mp4 | `source` |
| `audio`, `pdf` | ✓ | ✓ | ✓ | | | `source` |
| `youtube`, `vimeo`, `wistia`, `loom`, `twitch` | ✓ | ✓ | ✓ | Video | text/html | `source` |
| `soundcloud`, `spotify` | ✓ | ✓ | ✓ | Sound | text/html | `source` |
| `webpage`, `wikipedia`, `entity` | ✓ | ✓ | ✓ | Text | text/html | `value` |
| `location` | ✓ | ✓ | ✓ | Dataset | application/x-frametrail-location | `source` |
| `mastodon`, `codepen`, `urlpreview` | ✓ | ✓ | ✓ | Text | text/html | `source` |
| `figma` | ✓ | ✓ | ✓ | Image | text/html | `source` |

`body.type` and `body.format` are derived from `frametrail:type` for other W3C consumers; FrameTrail never reads them, and older files omit them for some types. The resource's `src` goes into `body.source` or `body.value` as the last column says; overlays read whichever is present. Items made from a resource repeat its name, thumbnail, licence and attributes in `frametrail:name`, `frametrail:thumb`, `frametrail:licenseType`, `frametrail:licenseAttribution` and `frametrail:attributes`.

Location items are made in the editor, like text, HTML and quiz items, and carry no `frametrail:resourceId`; their place is chosen in their properties. The editor no longer makes location resources, except from a pasted OpenStreetMap link. A resources index may still hold location resources from earlier versions, and items made from them work as before.

The text of `text` and `html` items (`attributes.text`) is stored HTML-escaped (`&lt;p&gt;…`) and unescaped before rendering.

### Theme colours

Every colour in the attributes of `text` (its `box`), `hotspot`, `chart`, `counter`, `cursor` and `location` (its `marker`), of an overlay's `hoverStyle` and of an animation's `params`, and the overview map's `backgroundColor`, is a CSS colour or one of three colours of the instance's theme (`config.json` → `theme`):

| Value | The theme's | Read on |
|-------|-------------|---------|
| `theme:accent` | own colour | `theme:background` |
| `theme:background` | ground; also the colour of text on its own colour | `theme:text` |
| `theme:text` | body text | `theme:background` |

A theme colour is drawn as the theme shown has it, so the item changes with the theme. Each has a partner the theme makes readable on it: a shape takes one of a pair for its fill and the other for its text, and a location's marker draws its edge and dot in the partner of its colour. The editor's tiles make shapes, speech bubbles, clouds, quotes, notifications and hotspots in theme colours; a colour picked by hand replaces one. A location's marker without a colour is `theme:accent`; the overview map without a `backgroundColor` has the theme's background. Versions up to v1.5.1 do not know theme colours: they draw one as no colour or as a default (black in a speech bubble, cloud or block arrow), and a location without a marker colour with a red marker. A `theme:` name other than these three draws the type's default (lint `theme-color-unknown`).

Every overlay type also takes `opacity`, `hoverStyle`, `zIndex` and `animation` in its attributes; hotspots take an action (`action`, `actionTarget`, `actionTargetTime`), and so do a quiz's answers and its `onAnswered` (with the quiz's own actions `""` continue and `pause` beside them). They are listed in each attribute schema. [TYPES.md](TYPES.md) has every type's attributes with their values and defaults, and what each type is for.

## Time and Space

### Time

Times are seconds, as decimal numbers, on the timeline of the **media**: they include the clip's `in` point. On a clip with `in: 30`, an overlay that appears 5 seconds into the hypervideo starts at `35`. This holds for items, chapters, keyframes and code snippets alike.

Items carry their time in the target selector's `value`, in [Media Fragments](https://www.w3.org/TR/media-frags/) syntax:

- `t=<start>,<end>` — a time span: overlays, annotations;
- `t=<start>` — a point in time: code snippets.

FrameTrail writes plain decimal numbers (`t=12.5,20`). Nothing else from the Media Fragments time syntax (`npt:`, clock times, open ranges) is read.

Video, YouTube and Vimeo items may also carry a selector on the **body**, `t=<startOffset>,<endOffset>`: the part of the embedded media to play, in seconds of that media.

### Space

An overlay's box follows the time span in the same `value`, joined by `&`:

```
t=12.5,20&xywh=percent:18,22,47,40
```

`xywh=percent:<left>,<top>,<width>,<height>`, in percent of the video frame. FrameTrail only writes and reads the `percent:` form. Values may be fractional.

A text overlay with `attributes.autoSize: "height"` has a box as high as its content: the editor writes the height whenever the content or the width changes, so the stored box is what the author saw. Text is laid out on a stage 800 px wide, whatever the player's size, so the height that fits depends only on the content, the width and the video's aspect ratio. When shown, the content of such an overlay is never clipped, in case other fonts make it longer.

### Box motion (keyframes) and rotation

An overlay's box can move, resize and rotate over its time span. Media Fragments can express one static rectangle per time range and no W3C or IIIF selector describes a moving region, so the motion is a FrameTrail extension on the overlay's selector:

```jsonc
"selector": {
    "type": "FragmentSelector",
    "conformsTo": "http://www.w3.org/TR/media-frags/",
    "value": "t=12.5,20&xywh=percent:18.2,22.4,46.8,19.7",  // union box of the motion within the span
    "frametrail:keyframes": [
        { "t": 12.5, "xywh": [18.2, 30.1, 15, 12] },
        { "t": 15.0, "xywh": [40.6, 24.0, 16, 13], "r": 30, "ease": "easeInOut" },
        { "t": 18.0, "xywh": [50.0, 22.4, 15, 12], "ease": "hold" }
    ]
}
```

- `t` is a time in seconds as above; keyframes are sorted by `t`. `xywh` is the box in percent of the video frame and may lie partly or wholly outside 0–100. `r` is the rotation in degrees, clockwise around the box centre (missing: 0). `ease` is the easing of the segment to the next keyframe (missing: linear; `hold` keeps the box until the next keyframe).
- The box between keyframes is interpolated; before the first and after the last keyframe it holds.
- The plain `xywh` in `value` is the union of the moving box within `[start, end]`, clamped to 0–100: what a consumer that does not know the extension shows. It is always the unrotated box.
- Keyframes may lie outside the time span; they still shape the motion at its edges.
- A box that does not move but is rotated has `frametrail:rotation` (degrees) on the selector instead. It is omitted when 0 and whenever there are keyframes, which carry the rotation themselves.

#### An outline that changes with the keyframes

The outline of a freeform hotspot (`shape: "freeform"`, its attribute `points`) stretches and turns with the box. It can also change its shape over time: each keyframe then carries the outline of its moment as `points`, beside `t`, `xywh`, `r` and `ease`.

```jsonc
"frametrail:keyframes": [
    { "t": 81,   "xywh": [24.8, 20.1, 36.2, 48.9],
      "points": [ { "x": 12.5, "y": 0, "smooth": true }, { "x": 100, "y": 31 }, { "x": 64, "y": 100 } ] },
    { "t": 84.5, "xywh": [23, 18.4, 38.9, 52.3], "r": -4, "ease": "easeInOut",
      "points": [ { "x": 9, "y": 4, "smooth": true }, { "x": 100, "y": 27.5 }, { "x": 71, "y": 100 } ] }
]
```

- `points` on a keyframe has the shape of the hotspot's `points`: `{ x, y, smooth? }` in 0–100 coordinates of **that keyframe's box** (values outside are allowed; the editor fits each keyframe's box to its outline).
- **All keyframes or none.** The outline changes over time only when every keyframe of the overlay has `points`, all with the same number of points, three or more. The points are matched by their place in the list. Anything else is shown with the outline of the attributes all the time, and lint reports it (`keyframe-points-uneven`).
- Between two keyframes each point moves in a straight line in box coordinates, with the eased progress of the segment, as the box does. `ease: "hold"` holds the outline too. Before the first and after the last keyframe the outline holds.
- **Corner or curve belongs to the point**, not to the keyframe: `smooth` is read from the first keyframe. Write it the same in every keyframe.
- **The attributes keep an outline**: `points` in the attributes is the outline of the first keyframe, and `path` is derived from it. It is what a consumer shows that does not know the outlines on the keyframes, as the plain `xywh` in `value` is for the box. The editor keeps it so after every change of the keyframes; a script that writes keyframe outlines writes it too.
- The stroke, the pulse and the click area follow the outline. Like every overlay animation it is a function of the video time: exact when paused or sought.
- Other overlays ignore `points` on their keyframes and keep them (`keyframe-points-unused`).
- In the editor a point moved on a hotspot with keyframes writes the outline of the keyframe at the playhead (making the keyframe if there is none); from the first such move on, every keyframe has an outline. Adding or removing a point, and corner or curve, go into every keyframe. A newly drawn shape replaces the outline at every time: the keyframes lose their `points`.

### Animation

Overlays can animate in, loop and animate out (`attributes.animation`, see [`common.schema.json`](../schemas/common.schema.json) → `animation`). The entrance plays before `start` and the exit after `end`, so the overlay is fully present for exactly `[start, end]`. Older overlays carry `animationIn`, `animationOut` and `animationDuration` instead; they are read and mapped to `animation`, which replaces them on the next edit.

## Identity and Timestamps

Items have no id property. Within its collection (a hypervideo's overlays, its code snippets, one user's annotations) an item is identified by its **`created`** timestamp; an annotation across files by its creator's id and `created`. A chapter is identified by its `start`. A tool that adds items must therefore keep `created` unique within the collection, and chapter starts unique within the hypervideo.

Write `created` as an ISO 8601 date-time in UTC with milliseconds — `"2026-10-06T09:36:45.127Z"` — which is the `xsd:dateTime` the W3C model requires. Older files carry the output of JavaScript's `Date.prototype.toString()` (`"Mon Jul 06 2026 09:36:45 GMT+0200 (Central European Summer Time)"`), which has no milliseconds: two items created within the same second share a value. Readers must accept both forms and keep such items apart. FrameTrail does so as it reads a file: of two items in a collection with the same `created` (or none), the later one in the array moves on by 1 ms, which its next save writes.

Timestamps are not all in the same unit:

| Where | Unit |
|-------|------|
| items' `created` | ISO 8601 (older: `toString()` text) |
| `hypervideo.json` → `meta.created`, `meta.lastchanged` | Unix timestamp in milliseconds |
| `config.json` → `lastchanged` | Unix timestamp in milliseconds |
| `hypervideos/_index.json` → `overviewMap.lastchanged` | Unix timestamp in milliseconds |
| `resources/_index.json` → `created` | Unix timestamp in seconds |
| `annotations/_index.json` → `created` | Unix timestamp in seconds |
| `annotations/_index.json` → `lastchanged` | Unix timestamp in milliseconds (seconds in older files) |

## Unknown Properties

The schemas allow unknown properties almost everywhere, and **a writer must keep what it does not know**: read the object, change what you own, write it back with everything else in place. That is what lets another tool's data survive a save, and an older reader survive newer data.

FrameTrail's own writer does this for every item, for `meta` and `config` of a hypervideo, and for content items of a kind it does not know, which it keeps untouched (see [Reading and writing in code](#reading-and-writing-in-code)).

The W3C `generator` property — the software that created or last changed an item, as an IRI or an object such as `{ "type": "Software", "name": "…" }` — is explicitly allowed on items. FrameTrail does not write it, and keeps it.

## Namespace and JSON-LD Context

FrameTrail's extension terms are in the namespace `http://frametrail.org/ns/`, documented at [frametrail.org/ns](https://frametrail.org/ns/). The namespace stays `http://`: it is an identifier, not a link, and every term's IRI is built from it, so switching to `https://` would rename every term. The documentation page itself is served over HTTPS.

The `@context` of an item is

```json
["http://www.w3.org/ns/anno.jsonld", "https://frametrail.org/ns/context.jsonld"]
```

The first entry is required by the W3C model. The second is FrameTrail's context document: it declares the `frametrail:` prefix, types the terms that hold JSON (`frametrail:attributes`, `frametrail:bindings`, `frametrail:condition`, `frametrail:events`, `frametrail:keyframes`) as `@json` so that a JSON-LD processor keeps their contents, types `frametrail:uri` as an IRI and `frametrail:tags` as a set. `@json` needs a JSON-LD 1.1 processor. As a set, `frametrail:tags` has no order for a JSON-LD processor, while FrameTrail reads the order of an annotation's values where its `frametrail:tagRelation` is `evolving` or `contrasting`: an application that processes such annotations as JSON-LD and writes them back may have to keep that order itself.

Older files declare only the prefix inline, `["http://www.w3.org/ns/anno.jsonld", { "frametrail": "http://frametrail.org/ns/" }]`. That is enough for FrameTrail, which never reads `@context`, but a JSON-LD processor drops the contents of attributes, bindings, conditions, events and keyframes. To process such a file as JSON-LD, replace its `@context` with the one above.

## Legacy Shapes

Readers must accept these shapes. Each is in the schemas as a separate alternative or marked "Legacy" in its description.

| Shape | Where | Read as |
|-------|-------|---------|
| `created` as `Date.prototype.toString()` text | items | the same instant, without milliseconds |
| `[]` instead of `{}` | `frametrail:attributes`, `frametrail:events`, `globalEvents`, animation `params`, a resource's `attributes`, an extension's `settings` in `config.json`, and the maps in the index files and `tagdefinitions.json` | an empty object — older versions of the PHP backend wrote it, because they decoded files to PHP arrays, which cannot tell the two apart. FrameTrail now writes `{}`, and keeps a `[]` it finds where nothing changes |
| body `frametrail:type` `"button"` | overlays | no Resource type exists; FrameTrail does not render the item and keeps it |
| user entries at the top level of `annotations/_index.json` (`{ name, description, hidden, src }`), next to or instead of `annotationfiles` | local-folder mode | an annotation file of that user; moved under `annotationfiles` when that user next saves |
| `annotation-increment` | `hypervideo.json`, `annotations/_index.json` | not used |
| `frametrail:attributes` at the item level instead of the body | very old overlays | the body's attributes, when the body has none |
| `frametrail:lat`, `frametrail:long`, `frametrail:boundingBox` on the body | location annotations | `attributes.lat`, `.lon`, `.boundingBox` |
| `tileStyle` `carto-light`, `carto-dark`, `carto-voyager` | location attributes | the styles `light`, `dark`, `soft` (CARTO's tiles need an API key since September 2026); kept as stored until the style is changed in the editor |
| `animationIn`, `animationOut`, `animationDuration` | overlay attributes | `attributes.animation` |
| `linkUrl` | hotspot attributes | `action: "openUrl"` with that target, when `action` is empty |
| `onCorrectAnswer`, `onWrongAnswer` (`showText`, `resumePlayback`, `jumpForward`, `jumpBackward`), and `onAnswered` with `showText` / `resumePlayback` | quiz attributes, when no answer and no `onAnswered` has an `action` | actions: the correct or wrong outcome for the decided answer, a jump as `jumpToTime` from where the quiz was answered, `resumePlayback: false` as `pause`, `showText` as `feedback`. The quiz editor converts them on its first change (jumps from the quiz's start; a multiSelect quiz keeps its correct outcome as `onAnswered`) |
| an `onStart` that only pauses (`FrameTrail.module('HypervideoController').pause();`, or `hypervideo.pause();`) | overlays without `frametrail:pause` (quiz and hotspot overlays made before it) | `frametrail:pause: true`; the call is not run. Kept as stored until the item's pause is switched in the editor, which writes `frametrail:pause` and removes the call |
| a label and description per language code (`{ "en": { "label": … }, "de": { … } }`) | tags in `tagdefinitions.json` | the label in the interface language, else the English one, else the first; written as `{ label, description }` the first time the tag is edited |
| `overviewMap` (markers as a list of `{ hypervideoID, x, y, size }`) | `config.json` | the overview map, when `hypervideos/_index.json` has none; moved there by the first map save |
| `defaultTheme` | `config.json`, a project bundle's `config`, init options, `data-frametrail-config` | `theme`, when that is empty |
| `allowCollaboration`, `defaultUserRole`, `updateServiceURL`, `autoUpdate` | `config.json` | not used |
| `theme` | `hypervideo.json` → `config` | not used: a hypervideo has no theme of its own, the instance's `theme` applies. Kept in the file as it is |
| `hidden` | `hypervideo.json` → `config` | not used |
| `start`, `end` | clips | not used |
| `embed` | `urlpreview` attributes | not used |
| `alternateVideoFile` | `video` attributes | not used |

## Schema Subset

The schemas use these keywords and nothing else:

| Keyword | Meaning |
|---------|---------|
| `$schema`, `$id`, `title`, `description` | Annotations; no effect on validation. |
| `default` | The value FrameTrail uses when the key is missing. No effect on validation. |
| `$defs` | Holds definitions for `$ref`. |
| `$ref` | A reference, resolved against the `$id` of the schema it is in: `#/$defs/x` in the same file, `common.schema.json#/$defs/x` or `attributes/text.schema.json` in the same folder. All targets are in `schemas/`; nothing is fetched. A `$ref` has no sibling keywords other than `description`. |
| `type` | A type name or a list of them: `object`, `array`, `string`, `number`, `integer` (a number without a fractional part), `boolean`, `null`. |
| `properties`, `required` | Properties of an object, and the ones that must be present. |
| `additionalProperties` | A schema for the properties not in `properties` (used for maps such as `resources`), or `false`. Without it, other properties are allowed. |
| `items`, `minItems`, `maxItems` | One schema for every item of an array; bounds on its length. |
| `enum`, `const` | Allowed values, compared as JSON (`const: []` matches only an empty array). |
| `minimum`, `maximum` | Inclusive bounds. |
| `pattern` | A regular expression the string must contain a match for; the schemas anchor theirs with `^…$`. Only syntax that ECMA-262 and PCRE read alike: literals, `\.`, character classes, groups, alternation, `?`, `*`, `+`, `{n,m}`. |
| `oneOf` | Exactly one alternative matches. Where every alternative is an object that fixes the same property with `const` — `frametrail:type`, a content view's `type`, a bundle's `bundle` — a validator can pick the alternative by that property and report only its errors. The other `oneOf`s set an object against PHP's empty array, or tell legacy forms apart by type or pattern. |

A validator that implements these keywords checks the schemas completely; a full JSON Schema 2020-12 validator gives the same results. `FrameTrailSchema` implements exactly these and refuses any other keyword, so a schema that needs more fails the tests. Decode JSON so that `{}` and `[]` stay different (in PHP: `json_decode($json)` without `true`, or an equivalent); otherwise an empty object cannot be told from an empty array, and a file written back turns every `{}` into `[]`. FrameTrail's PHP backend decodes this way wherever it writes a file back.
