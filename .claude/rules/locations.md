---
paths:
  - "src/_shared/types/ResourceLocation/**"
  - "src/_shared/modules/ResourceManager/**"
---

# Locations

The stored attributes: [docs/TYPES.md](../../docs/TYPES.md) (`location`).

## Locations

A location (`ResourceLocation`, a Leaflet map) is made like a quiz: the Location tile of the Custom Overlay gallery and of the annotations' Custom tab (whose tiles carry `data-tile`, which the drop handler goes by: library thumbs and other users' annotations have the same `data-type`). There is no "Add Map" tab in the New Resource dialog any more; a pasted OpenStreetMap link (`openstreetmap.org` / `osm.org`: `mlat`/`mlon`, else `#map=zoom/lat/lon`) still makes a library location resource (`submitLocation()`, server `fileUpload type=map`, which keeps the `attributes` sent). Library location resources from earlier versions are listed and used as before.

- **New:** `defaultPlace` (Amsterdam) via `newAttributes()`: lat, lon and its bounding box, no zoom; the item is named after the place.
- **Editor** (`renderLocationEditor()`, Options tab): the place search (`searchPlaces()`: Nominatim on Enter or the button only, at most one request per second, cached per query and interface language; results in a `popover="auto"` list), a mini map (`createMap(…, { interactive: true, trackResize: false })`, made once the panel shows it, removed with it), tile style, marker, interaction. Picking a result sets lat, lon, `boundingBox`, the name (`placeName()`: the result's `name`, else its address's first part) and deletes `zoom`, so every box fits the place; panning or zooming the mini map stores its centre and zoom (one undo step per gesture). The marker is the centre. One snapshot undo of `{ attributes, name }` per change (`registerStateUndo` for overlays; `Overlay.applyState()` updates the label when the state has a name).
- **View:** `createMap()` is shared by `renderContent()` and the mini map: the stored zoom, else a bounding box of four numbers fitted (at most `FIT_MAX_ZOOM` 17), else 15. `renderContent()` sets `_ftCleanup` (removes the map) and keeps `_leafletMap` for the views' `invalidateSize()`.
