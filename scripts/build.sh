#!/bin/bash
set -e

# ──────────────────────────────────────────────
#  Configuration
# ──────────────────────────────────────────────

SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)/src"
BUILD_DIR="$(cd "$(dirname "$0")/.." && pwd)/build"
VERSION="${1:-dev}"
NPM_VERSION="${VERSION#v}"  # Strip leading 'v' (npm requires plain semver)

BANNER_MULTI="/*!\n * FrameTrail ${VERSION} — Open Hypervideo Environment\n * https://github.com/OpenHypervideo/FrameTrail\n * MIT\n */"
BANNER_SINGLE="/*! FrameTrail ${VERSION} | https://github.com/OpenHypervideo/FrameTrail | MIT */"

# ──────────────────────────────────────────────
#  Clean & prepare
# ──────────────────────────────────────────────

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

echo "Building FrameTrail $VERSION ..."
echo "  Source:  $SRC_DIR"
echo "  Output:  $BUILD_DIR"

# ──────────────────────────────────────────────
#  CSS concatenation order
# ──────────────────────────────────────────────
#  Libraries first, then FrameTrail styles,
#  then types, then modules.
#  This mirrors the <link> order in index.html.

CSS_FILES=(
    # Library CSS
    "_lib/quill/quill.snow.css"
    "_lib/leaflet/leaflet.css"
    # FrameTrail base styles
    "_shared/styles/variables.css"
    "_shared/styles/frametrail-icons.css"
    "_shared/styles/generic.css"
    "_lib/dialog/dialog.css"
    "_shared/modules/AnimationLibrary/presets.css"

    # Type styles (player types)
    "player/types/Annotation/style.css"
    "player/types/Hypervideo/style.css"
    "player/types/Overlay/style.css"

    # Type styles (shared resource types — base type first)
    "_shared/types/Resource/style.css"
    "_shared/types/ResourceImage/style.css"
    "_shared/types/ResourceLocation/style.css"
    "_shared/types/ResourcePDF/style.css"
    "_shared/types/ResourceAudio/style.css"
    "_shared/types/ResourceVideo/style.css"
    "_shared/types/ResourceVimeo/style.css"
    "_shared/types/ResourceWebpage/style.css"
    "_shared/types/ResourceWikipedia/style.css"
    "_shared/types/ResourceYoutube/style.css"
    "_shared/types/ResourceText/style.css"
    "_shared/types/ResourceHtml/style.css"
    "_shared/types/ResourceQuiz/style.css"
    "_shared/types/ResourceHotspot/style.css"
    "_shared/types/ResourceEntity/style.css"
    "_shared/types/ResourceWistia/style.css"
    "_shared/types/ResourceSoundcloud/style.css"
    "_shared/types/ResourceTwitch/style.css"
    "_shared/types/ResourceCodepen/style.css"
    "_shared/types/ResourceFigma/style.css"
    "_shared/types/ResourceLoom/style.css"
    "_shared/types/ResourceUrlPreview/style.css"
    "_shared/types/ResourceMastodon/style.css"
    "_shared/types/ResourceSpotify/style.css"
    "_shared/types/ResourceCursor/style.css"
    "_shared/types/ResourceCounter/style.css"
    "_shared/types/ResourceChart/style.css"

    # Type styles (remaining player types)
    "player/types/Subtitle/style.css"
    "player/types/ContentView/style.css"

    # Module styles
    "_shared/modules/ResourceManager/style.css"
    "_shared/modules/UserManagement/style.css"
    "_shared/modules/ViewResources/style.css"
    "_shared/modules/ManageUsersDialog/style.css"
    "_shared/modules/ManageTagsDialog/style.css"
    "_shared/modules/TagPicker/style.css"
    "_shared/modules/ColorPicker/style.css"
    "player/modules/Interface/style.css"
    "player/modules/InterfaceModal/style.css"
    "player/modules/Sidebar/style.css"
    "player/modules/Titlebar/style.css"
    "player/modules/ViewOverview/style.css"
    "player/modules/ViewOverviewMap/style.css"
    "player/modules/ViewVideo/style.css"
    "player/modules/FreeformShapeEditor/style.css"
    "player/modules/TextInlineEditor/style.css"
    "player/modules/QuizController/style.css"
    "player/modules/VariablesEditor/style.css"
    "player/modules/HypervideoTransition/style.css"
    "player/modules/ChaptersController/style.css"
    "player/modules/TranscriptsEditor/style.css"
    "player/modules/AnnotationsList/style.css"
    "player/modules/ViewLayout/style.css"
    "player/modules/HypervideoSettingsDialog/style.css"
    "player/modules/AdminSettingsDialog/style.css"
    "player/modules/Extensions/style.css"
    "player/modules/ExportDialog/style.css"
    "player/modules/ImportDialog/style.css"
    "player/modules/PairingDialog/style.css"
    "resourcemanager/modules/ResourceManagerLauncher/style.css"
    "companion/modules/CompanionLauncher/style.css"
)

# ──────────────────────────────────────────────
#  JS concatenation order
# ──────────────────────────────────────────────
#  CRITICAL: Order matters! Libraries → core →
#  L10n → types → modules → launcher.
#  This mirrors the <script> order in index.html.

JS_FILES=(
    # Libraries (order from index.html <head>)
    "_lib/hlsjs/hls.min.js"
    "_lib/parsers/vtt.min.js"
    "_lib/interactjs/interact.min.js"
    "_lib/sortablejs/Sortable.min.js"
    "_lib/fflate/fflate.min.js"
    "_lib/quill/quill.min.js"
    "_lib/leaflet/leaflet.js"
    "_lib/collisiondetection/collisiondetection.js"
    "_lib/codemirror6/cm6.bundle.js"
    "_lib/codemirror6/cm6linters.js"
    "_lib/qrcodegen/qrcodegen.js"

    # FrameTrail Core (must come before any defineModule/defineType calls)
    "_shared/frametrail-core/frametrail-core.js"

    # Serialization (pure, no FrameTrail instance; before AnimationLibrary and Database)
    "_shared/frametrail-core/serialization/FrameTrailKeyframes.js"
    "_shared/frametrail-core/variables/FrameTrailVariables.js"
    "_shared/frametrail-core/layout/FrameTrailRingLayout.js"
    "_shared/frametrail-core/layout/FrameTrailAreaOpening.js"
    "_shared/frametrail-core/layout/FrameTrailFit.js"
    "_shared/frametrail-core/annotations/FrameTrailAnnotationList.js"
    "_shared/frametrail-core/quiz/FrameTrailQuiz.js"
    "_shared/frametrail-core/transition/FrameTrailTransition.js"
    "_shared/frametrail-core/markup/FrameTrailMarkup.js"
    "_shared/frametrail-core/serialization/FrameTrailSerializer.js"
    "_shared/frametrail-core/serialization/FrameTrailHTMLFormat.js"
    "_shared/frametrail-core/serialization/FrameTrailLint.js"
    "_shared/frametrail-core/serialization/FrameTrailWebVTT.js"

    # Validation against schemas/ (pure; the schemas are bundled by scripts/bundle-schemas.mjs)
    "_shared/frametrail-core/schema/FrameTrailSchema.js"
    "_shared/frametrail-core/schema/FrameTrailSchemas.js"

    # What the import dialog reads (pure; needs the serializer, the HTML format, the markup helpers, lint and the schemas)
    "_shared/frametrail-core/serialization/FrameTrailImport.js"

    # Pairing with a phone (pure: ids, broker client, protocol messages; docs/PAIRING.md)
    "_shared/frametrail-core/pairing/FrameTrailPairing.js"

    # Localization (bundled into JS — must come before modules that use labels)
    "_shared/modules/Localization/locale/en.js"
    "_shared/modules/Localization/locale/de.js"
    "_shared/modules/Localization/locale/fr.js"
    "_shared/modules/Localization/module.js"

    # Tooltip (top-layer via Popover API; used across player + resource manager)
    "_shared/modules/Tooltip/module.js"

    # Types (parent types before children — Resource before ResourceImage etc.)
    "player/types/Annotation/type.js"
    "player/types/Hypervideo/type.js"
    "player/types/Overlay/type.js"
    "_shared/types/Resource/type.js"
    "_shared/types/ResourceImage/type.js"
    "_shared/types/ResourceLocation/type.js"
    "_shared/types/ResourcePDF/type.js"
    "_shared/types/ResourceAudio/type.js"
    "_shared/types/ResourceVideo/type.js"
    "_shared/types/ResourceVimeo/type.js"
    "_shared/types/ResourceWebpage/type.js"
    "_shared/types/ResourceWikipedia/type.js"
    "_shared/types/ResourceYoutube/type.js"
    "_shared/types/ResourceText/type.js"
    "_shared/types/ResourceHtml/type.js"
    "_shared/types/ResourceQuiz/type.js"
    "_shared/types/ResourceHotspot/type.js"
    "_shared/types/ResourceEntity/type.js"
    "_shared/types/ResourceWistia/type.js"
    "_shared/types/ResourceSoundcloud/type.js"
    "_shared/types/ResourceTwitch/type.js"
    "_shared/types/ResourceCodepen/type.js"
    "_shared/types/ResourceFigma/type.js"
    "_shared/types/ResourceLoom/type.js"
    "_shared/types/ResourceUrlPreview/type.js"
    "_shared/types/ResourceMastodon/type.js"
    "_shared/types/ResourceSpotify/type.js"
    "_shared/types/ResourceCursor/type.js"
    "_shared/types/ResourceCounter/type.js"
    "_shared/types/ResourceChart/type.js"
    "player/types/Subtitle/type.js"
    "player/types/CodeSnippet/type.js"
    "player/types/Chapter/type.js"
    "player/types/ContentView/type.js"

    # Dialog and tabs helpers (must come before modules that use them)
    "_lib/dialog/dialog.js"
    "_lib/tabsjs/tabs.js"

    # Storage layer (must come before StorageManager and Database)
    "_shared/frametrail-core/storage/StorageAdapter.js"
    "_shared/frametrail-core/storage/StorageAdapterServer.js"
    "_shared/frametrail-core/storage/StorageAdapterLocal.js"
    "_shared/frametrail-core/storage/StorageAdapterDownload.js"
    "_shared/frametrail-core/storage/StorageAdapterStatic.js"
    "_shared/frametrail-core/storage/StorageAdapterHTMLFile.js"
    "_shared/modules/StorageManager/module.js"

    # Shared modules
    "_shared/modules/Database/module.js"
    "_shared/modules/TagModel/module.js"
    "_shared/modules/ResourceManager/module.js"
    "_shared/modules/UserManagement/module.js"
    "_shared/modules/ViewResources/module.js"
    "_shared/modules/ManageUsersDialog/module.js"
    "_shared/modules/ManageTagsDialog/module.js"
    "_shared/modules/TagPicker/module.js"
    "_shared/modules/ColorPicker/module.js"
    "_shared/modules/SearchSelect/module.js"
    "_shared/modules/RouteNavigation/module.js"
    "_shared/modules/HypervideoPicker/module.js"
    "_shared/modules/HypervideoFormBuilder/module.js"
    "_shared/modules/UserTraces/module.js"
    "_shared/modules/UndoManager/module.js"
    "_shared/modules/Collaboration/module.js"
    "_shared/modules/AnimationLibrary/module.js"

    # Player modules
    "player/modules/AnnotationsController/module.js"
    "player/modules/AnnotationsList/module.js"
    "player/modules/PlayerLauncher/module.js"
    "player/modules/HypervideoModel/module.js"
    "player/modules/HypervideoController/module.js"
    "player/modules/InteractionController/module.js"
    "player/modules/Interface/module.js"
    "player/modules/InterfaceModal/module.js"
    "player/modules/SignInWall/module.js"
    "player/modules/OverlaysController/module.js"
    "player/modules/OverlayAnimator/module.js"
    "player/modules/OverlayAnimationEditor/module.js"
    "player/modules/FreeformShapeEditor/module.js"
    "player/modules/TextInlineEditor/module.js"
    "player/modules/Sidebar/module.js"
    "player/modules/SubtitlesController/module.js"
    "player/modules/Titlebar/module.js"
    "player/modules/CodeSnippetsController/module.js"
    "player/modules/Variables/module.js"
    "player/modules/VariablesEditor/module.js"
    "player/modules/PauseController/module.js"
    "player/modules/QuizController/module.js"
    "player/modules/ChaptersController/module.js"
    "player/modules/TranscriptsEditor/module.js"
    "player/modules/TimelineController/module.js"
    "player/modules/ViewOverview/module.js"
    "player/modules/ViewOverviewMap/module.js"
    "player/modules/ViewVideo/module.js"
    "player/modules/ViewLayout/module.js"
    "player/modules/HypervideoSettingsDialog/module.js"
    "player/modules/AdminSettingsDialog/module.js"
    "player/modules/OverviewMapSettingsDialog/module.js"
    "player/modules/EditAPI/module.js"
    "player/modules/BundleExport/module.js"
    "player/modules/ImportDialog/module.js"
    "player/modules/ExportDialog/module.js"
    "player/modules/Extensions/module.js"
    "player/modules/HypervideoTransition/module.js"
    "player/modules/PairingHost/module.js"
    "player/modules/PairingDialog/module.js"

    # Resource manager module
    "resourcemanager/modules/ResourceManagerLauncher/module.js"

    # The phone's side of pairing (starts itself on companion.html only)
    "companion/modules/CompanionLauncher/module.js"
)

# ──────────────────────────────────────────────
#  Concatenate
# ──────────────────────────────────────────────

echo "Concatenating CSS (${#CSS_FILES[@]} files)..."
printf '%b\n\n' "$BANNER_MULTI" > "$BUILD_DIR/frametrail.css"
for f in "${CSS_FILES[@]}"; do
    if [ -f "$SRC_DIR/$f" ]; then
        echo "/* === $f === */" >> "$BUILD_DIR/frametrail.css"
        cat "$SRC_DIR/$f" >> "$BUILD_DIR/frametrail.css"
        echo "" >> "$BUILD_DIR/frametrail.css"
    else
        echo "  WARNING: Missing CSS file: $f"
    fi
done

echo "Concatenating JS (${#JS_FILES[@]} files)..."
printf '%b\n\n' "$BANNER_MULTI" > "$BUILD_DIR/frametrail.js"
for f in "${JS_FILES[@]}"; do
    if [ -f "$SRC_DIR/$f" ]; then
        echo "/* === $f === */" >> "$BUILD_DIR/frametrail.js"
        cat "$SRC_DIR/$f" >> "$BUILD_DIR/frametrail.js"
        echo ";" >> "$BUILD_DIR/frametrail.js"
    else
        echo "  WARNING: Missing JS file: $f"
    fi
done

# ──────────────────────────────────────────────
#  Inject version into built JS
# ──────────────────────────────────────────────

echo "Injecting version ${NPM_VERSION} into JS..."
sed -i.bak "s|__FRAMETRAIL_VERSION__|${NPM_VERSION}|g" "$BUILD_DIR/frametrail.js"
rm -f "$BUILD_DIR/frametrail.js.bak"

# ──────────────────────────────────────────────
#  Inline woff2 font files into CSS as base64
# ──────────────────────────────────────────────
#  The source CSS references fonts via relative url()
#  paths (../fonts/...). We inline only woff2 format
#  (universal modern browser support).
#
#  This must happen BEFORE minification so the
#  inlined data URIs end up in both frametrail.css
#  and frametrail.min.css.

echo "Inlining woff2 font files into CSS..."
FONTS_DIR="$SRC_DIR/_shared/fonts"

inline_font() {
    local css_file="$1"
    local url_path="$2"
    local font_file="$3"
    local b64=$(base64 -w0 "$font_file" 2>/dev/null || base64 -i "$font_file")
    # Escape the url path for use in sed
    local escaped_path=$(printf '%s\n' "$url_path" | sed 's/[.[\/*^$()+?{|]/\\&/g')
    local data_uri="data:font/woff2;base64,${b64}"
    # Optional ?query suffix matches cache-bust params (e.g. ?v=2 on icon font)
    sed -i.bak -E \
        "s|url\\(['\"]${escaped_path}(\\?[^'\"]*)?['\"]\\)|url('${data_uri}')|g" \
        "$css_file"
}

# FrameTrail icon webfont
inline_font "$BUILD_DIR/frametrail.css" \
    "../fonts/FrameTrail_Icons/frametrail-icons.woff2" \
    "$FONTS_DIR/FrameTrail_Icons/frametrail-icons.woff2"

# Titillium Web text font (4 weights)
inline_font "$BUILD_DIR/frametrail.css" \
    "../fonts/Titillium_Web/TitilliumWeb-Regular.woff2" \
    "$FONTS_DIR/Titillium_Web/TitilliumWeb-Regular.woff2"
inline_font "$BUILD_DIR/frametrail.css" \
    "../fonts/Titillium_Web/TitilliumWeb-SemiBold.woff2" \
    "$FONTS_DIR/Titillium_Web/TitilliumWeb-SemiBold.woff2"
inline_font "$BUILD_DIR/frametrail.css" \
    "../fonts/Titillium_Web/TitilliumWeb-Bold.woff2" \
    "$FONTS_DIR/Titillium_Web/TitilliumWeb-Bold.woff2"
inline_font "$BUILD_DIR/frametrail.css" \
    "../fonts/Titillium_Web/TitilliumWeb-Light.woff2" \
    "$FONTS_DIR/Titillium_Web/TitilliumWeb-Light.woff2"

rm -f "$BUILD_DIR/frametrail.css.bak"

# ──────────────────────────────────────────────
#  Minify
# ──────────────────────────────────────────────

echo "Minifying JS with terser..."
terser "$BUILD_DIR/frametrail.js" \
    --compress --mangle \
    --comments false \
    --output "$BUILD_DIR/frametrail.min.js"
{ printf '%b\n' "$BANNER_SINGLE"; cat "$BUILD_DIR/frametrail.min.js"; } > "$BUILD_DIR/frametrail.min.js.tmp"
mv "$BUILD_DIR/frametrail.min.js.tmp" "$BUILD_DIR/frametrail.min.js"

echo "Minifying CSS with csso..."
csso "$BUILD_DIR/frametrail.css" \
    --comments none \
    --output "$BUILD_DIR/frametrail.min.css"
{ printf '%b\n' "$BANNER_SINGLE"; cat "$BUILD_DIR/frametrail.min.css"; } > "$BUILD_DIR/frametrail.min.css.tmp"
mv "$BUILD_DIR/frametrail.min.css.tmp" "$BUILD_DIR/frametrail.min.css"

# ──────────────────────────────────────────────
#  Generate bundled HTML entry points
# ──────────────────────────────────────────────
#  Instead of parsing/rewriting the source HTML
#  (fragile), we generate clean minimal files that
#  load only the bundles. The init code is copied
#  from the source HTML and rarely changes.

cat > "$BUILD_DIR/index.html" << 'PLAYER_HTML'
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="cache-control" content="no-cache">
    <title>FrameTrail</title>
    <link rel="shortcut icon" href="favico.png">
    <link rel="stylesheet" href="frametrail.min.css">
    <link rel="stylesheet" href="_data/custom.css">
    <script src="frametrail.min.js"></script>
    <script>
        document.addEventListener('DOMContentLoaded', async function() {
            if (document.location.host) {
                try {
                    const r   = await fetch('_server/ajaxServer.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: 'a=setupCheck'
                    });
                    const ret = await r.json();
                    if (ret['code'] != '1') {
                        window.location.replace(
                            window.location.origin + window.location.pathname.replace(/[^/]*$/, '') + 'setup.html'
                        );
                        return;
                    }
                } catch (e) {}
            }
            window.myInstance = FrameTrail.init({
                target:         'body',
                contentTargets: {},
                contents:       null,
                startID:        null,
                resources:      [{ label: "Choose Resources",
                                   data: "_data/resources/_index.json",
                                   type: "frametrail" }],
                tagdefinitions: null,
                config:         null,
                language:       'en'
            });
        });
    </script>
</head>
<body></body>
</html>
PLAYER_HTML

cat > "$BUILD_DIR/resources.html" << 'RESOURCES_HTML'
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta http-equiv="cache-control" content="no-cache">
    <title>Resource Management</title>
    <link rel="shortcut icon" href="favico.png">
    <link rel="stylesheet" href="frametrail.min.css">
    <link rel="stylesheet" href="_data/custom.css">
    <script src="frametrail.min.js"></script>
    <script>
        document.addEventListener('DOMContentLoaded', async function() {
            if (document.location.host) {
                try {
                    const r   = await fetch('_server/ajaxServer.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: 'a=setupCheck'
                    });
                    const ret = await r.json();
                    if (ret['code'] != '1') {
                        window.location.replace(
                            window.location.origin + window.location.pathname.replace(/[^/]*$/, '') + 'setup.html'
                        );
                        return;
                    }
                } catch (e) {}
            }
            window.myInstance = FrameTrail.init({
                target:    'body',
                resources: [{ label: "Choose Resources",
                              data: "_data/resources/_index.json",
                              type: "frametrail" }],
                config:    null,
                language:  'en'
            }, 'ResourceManagerLauncher');
        });
    </script>
</head>
<body></body>
</html>
RESOURCES_HTML

# The page a paired phone opens (docs/PAIRING.md). No inline script: its
# Content Security Policy allows only this origin's scripts, and the bundle
# starts CompanionLauncher on pages marked data-frametrail-companion.
cat > "$BUILD_DIR/companion.html" << 'COMPANION_HTML'
<!DOCTYPE html>
<html lang="en" data-frametrail-companion>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta http-equiv="Content-Security-Policy" content="script-src 'self'; object-src 'none'; base-uri 'none'">
    <meta name="referrer" content="no-referrer">
    <meta name="robots" content="noindex">
    <title>FrameTrail</title>
    <link rel="shortcut icon" href="favico.png">
    <link rel="stylesheet" href="frametrail.min.css">
    <script src="frametrail.min.js"></script>
</head>
<body></body>
</html>
COMPANION_HTML

# Copy setup.html from source, replacing dev CSS links with the minified bundle
awk '/<!-- BUILD:CSS -->/{print "    <link rel=\"stylesheet\" href=\"frametrail.min.css\">"; skip=1; next} /<!-- \/BUILD:CSS -->/{skip=0; next} !skip{print}' \
    "$SRC_DIR/setup.html" > "$BUILD_DIR/setup.html"

# ──────────────────────────────────────────────
#  Copy static files
# ──────────────────────────────────────────────

echo "Copying static files..."
cp "$SRC_DIR/favico.png" "$BUILD_DIR/"
cp "$SRC_DIR/.htaccess" "$BUILD_DIR/"
cp "$SRC_DIR/.user.ini" "$BUILD_DIR/"
cp -r "$SRC_DIR/_server" "$BUILD_DIR/_server"
# The drop-in folder for server extensions ships empty: whatever was installed
# into src/_server/extensions/ to try it out is not part of a release.
find "$BUILD_DIR/_server/extensions" -mindepth 1 -maxdepth 1 ! -name README.md -exec rm -rf {} +

# ──────────────────────────────────────────────
#  Add release README and LICENSE
# ──────────────────────────────────────────────

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cp "$REPO_ROOT/LICENSE.md" "$BUILD_DIR/"
cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$BUILD_DIR/"

cat > "$BUILD_DIR/README.md" << 'README'
# FrameTrail __VERSION__ — Open Hypervideo Environment

FrameTrail works in four modes:

1. **Server mode** (Apache/PHP) — Multi-user, file uploads, collaborative editing
2. **Local folder mode** (Chrome/Edge) — Single-user, edits saved to a local `_data` folder via the File System Access API
3. **Project file** (Chrome/Edge to save, plays in any browser) — The whole project in one HTML file, every save written into it; media by address or file name, no uploads
4. **In-memory mode** (all browsers) — View and edit in-browser; take your work along with Export

## Quick Start

**Server mode:**
1. Extract this archive into your web server directory
2. Run `php -S localhost:8080` (requires PHP 7.4+ with the extensions curl, mbstring and dom; gd and FFmpeg optional; use a PHP version that still receives security updates) and open `http://localhost:8080`
3. Follow the setup wizard (creates `_data/` — directory needs write permissions)

**Local folder mode (no server):**
1. Open `index.html` in Chrome or Edge
2. Select or create a `_data` folder when prompted — full editing, no server needed

**Project file:**
1. Open `index.html` in Chrome or Edge
2. Choose New Project File or Open Project File when prompted — every save writes the file, which plays wherever it is opened

**In-memory mode:**
Open `index.html` in any browser. View and edit contents; use Export to take your data along.

## Documentation & Source

https://github.com/OpenHypervideo/FrameTrail

## License

FrameTrail is licensed under MIT. See LICENSE.md for details, and THIRD-PARTY-NOTICES.md for the third-party libraries, fonts and ported code FrameTrail includes.
README
sed -i.bak "s/__VERSION__/${VERSION}/" "$BUILD_DIR/README.md"
rm -f "$BUILD_DIR/README.md.bak"

# ──────────────────────────────────────────────
#  Generate npm package.json
# ──────────────────────────────────────────────
#  Only frametrail.min.js and frametrail.min.css
#  are published. Publishing happens in CI via
#  `npm publish build/` — not from this script.

cat > "$BUILD_DIR/package.json" << PKGJSON
{
  "name": "@frametrail/frametrail",
  "version": "${NPM_VERSION}",
  "description": "Open Hypervideo Environment",
  "keywords": ["hypervideo", "annotation", "video", "interactive", "overlay"],
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/OpenHypervideo/FrameTrail.git"
  },
  "homepage": "https://github.com/OpenHypervideo/FrameTrail",
  "files": [
    "frametrail.min.js",
    "frametrail.min.css"
  ]
}
PKGJSON

# ──────────────────────────────────────────────
#  Summary
# ──────────────────────────────────────────────

echo ""
echo "Build complete!"
echo ""
echo "  frametrail.js      $(wc -c < "$BUILD_DIR/frametrail.js" | tr -d ' ') bytes"
echo "  frametrail.min.js  $(wc -c < "$BUILD_DIR/frametrail.min.js" | tr -d ' ') bytes"
echo "  frametrail.css     $(wc -c < "$BUILD_DIR/frametrail.css" | tr -d ' ') bytes"
echo "  frametrail.min.css $(wc -c < "$BUILD_DIR/frametrail.min.css" | tr -d ' ') bytes"
