---
paths:
  - "src/_shared/modules/{TagModel,TagPicker,ManageTagsDialog}/**"
  - "src/_server/tags.php"
---

# Tags

## Tags

Tags route annotations into content views (a TimedContent view's `collectionFilter.tags`: any of them) and are class names on annotation thumbnails (custom CSS). Viewers see their labels only where a collection view says so (`showTags`, see Lists of Annotations). Data: [docs/DATA-MODEL.md](../../docs/DATA-MODEL.md#tagdefinitionsjson).

- **One label per tag:** `tagdefinitions.json` → `{ "<id>": { label, description } }`. The legacy form (a label per language code) is read by `FrameTrailSerializer.tagEntry()` (interface language → `en` → first) and written in the one-label form on the first edit. There is no language UI.
- **Ids never change:** `FrameTrailSerializer.tagID(label, existing)` makes a class-safe id from the label for a new tag; renaming changes the label only. Deleting removes only the definition: items keep the id, which `TagModel.getTag()` reports as `known: false` (the picker shows it marked, Manage Tags lists it under "Not defined" with Define).
- **Who:** `TagModel.canCreate()` (anyone who can edit; on a server a signed-in account) adds tags (`addTag(label)`, PHP `tagAdd`, never over an existing id: code 5 answers with the definitions and the client takes the tag with that label or a new id); `canManage()` (admins) changes and deletes (`setTag`, `deleteTag(id, force)`, PHP `tagSet` / `tagDelete`, which refuses a tag in use without `force`). `usage()`: PHP `tagUsage` on a server, else counted from `BundleExport.collectFolder('project')`. `ensureTag(id, label)` (imports) adds an exact id if missing.
- **TagModel** is the only reader and writer of the definitions: in memory (download, static) what it wrote is the truth (`written`), `updateTagModel()` never fails a load (a missing file is no tags), `subscribe(fn)` tells open pickers.
- **UI:** `TagPicker.create({ selected, onAdd, onRemove, placeholder?, framed? })` (`src/_shared/modules/TagPicker/`): chips, a field with a top-layer popover list, "Create tag …", "Manage tags …" for admins. Used by the annotation panel (always visible, beside the thumbnail, no frame; one undo step per tag) and the content-view filter (`framed`, "Search tags …"). `TagPicker.createList({ items, label?, chipClass?, … })` is the same picker for a fixed list (the filter's types and users): nothing to create or manage, chips `.tagPickerChip` with their own class (`typeItem`, `userItem`). Both share `picker(options, source)`; tag chips keep `data-tag`. `ManageTagsDialog`: one dialog, rows edited in place (written on Enter or blur, Esc reverts), usage per row, delete confirms.
- **Bundles:** a hypervideo bundle carries the definitions of the tags its items name (`FrameTrailSerializer.usedTagIds()`), a project bundle all of them.
