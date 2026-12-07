/**
 * @module Shared
 */


/**
 * I am the type definition of a Resource.
 *
 * I am an abstract type, I should not be instantiated directly but rather my sub-types:
 * * {{#crossLink "ResourceImage"}}ResourceImage{{/crossLink}}
 * * {{#crossLink "ResourceLocation"}}ResourceLocation{{/crossLink}}
 * * {{#crossLink "ResourceVideo"}}ResourceVideo{{/crossLink}}
 * * {{#crossLink "ResourceVimeo"}}ResourceVimeo{{/crossLink}}
 * * {{#crossLink "ResourceWebpage"}}ResourceWebpage{{/crossLink}}
 * * {{#crossLink "ResourceWikipedia"}}ResourceWikipedia{{/crossLink}}
 * * {{#crossLink "ResourceYoutube"}}ResourceYoutube{{/crossLink}}
 * * {{#crossLink "ResourceText"}}ResourceText{{/crossLink}}
 *
 * @class Resource
 * @category TypeDefinition
 * @abstract
 */



FrameTrail.defineType(

    'Resource',

    function (FrameTrail) {
        return {
            constructor: function(resourceData){
                this.labels = FrameTrail.module('Localization').labels;
            },
            prototype: {

                /**
                 * I execute the shared overlay action model used by hotspot-like overlay types.
                 * The action is described by attribute fields: action ('openUrl' | 'jumpToTime' |
                 * 'jumpToHypervideo') plus actionTarget (and, for jumpToHypervideo, an optional
                 * actionTargetTime in seconds). For backwards compatibility, a linkUrl attribute
                 * (older hotspots) is treated as 'openUrl'. Custom JavaScript is NOT part of this
                 * model — use the overlay's onClick event handler for that.
                 *
                 * A set attribute ({ <variable>: value }) gives the viewer's variables values
                 * first, so what the action leads to already shows what they say.
                 *
                 * @method executeOverlayAction
                 * @param {Object} attributes
                 * @param {HTMLElement} [source] The element that was clicked (an overlay's element): a transition between hypervideos hands it to an extension
                 */
                executeOverlayAction: function(attributes, source) {

                    var action = attributes.action,
                        target = attributes.actionTarget;

                    if (attributes.set && FrameTrail.module('Variables')) {
                        FrameTrail.module('Variables').set(attributes.set);
                    }

                    if (!action && attributes.linkUrl) {
                        action = 'openUrl';
                        target = attributes.linkUrl;
                    }

                    switch (action) {
                        case 'openUrl':
                            if (!target || typeof target !== 'string') { break; }
                            if (target.indexOf('#') === 0) {
                                window.location.hash = target.replace(/^#/, '');
                            } else {
                                // Never a javascript: or data: URL: it would run in the page's origin.
                                var url = FrameTrailMarkup.linkURL(target);
                                if (url) { window.open(url, '_blank', 'noopener'); }
                            }
                            break;
                        case 'jumpToTime':
                            FrameTrail.module('HypervideoController').currentTime = parseFloat(target) || 0;
                            break;
                        case 'jumpToHypervideo':
                            if (target) {
                                // Writes the address ("#hypervideo=<id>&t=<seconds>"); the route change does the rest.
                                var RouteNavigation = FrameTrail.module('RouteNavigation');
                                if (RouteNavigation && RouteNavigation.navigateToHypervideo) {
                                    RouteNavigation.navigateToHypervideo(target, {
                                        time:   attributes.actionTargetTime,
                                        source: source || null
                                    });
                                }
                            }
                            break;
                    }

                },

                /**
                 * I render shared editor controls for the overlay action model
                 * (attributes.action + attributes.actionTarget + attributes.actionTargetTime),
                 * used by hotspot-like types. The target control adapts to the chosen action:
                 * a URL text field for "Open URL", a time field for "Jump to time", and a
                 * hypervideo thumb + picker (+ optional time) for "Jump to hypervideo".
                 * "Custom JavaScript" is intentionally not an option — the onClick event handler
                 * with the code editor covers that.
                 *
                 * options (all optional), for an action model held elsewhere (a quiz's answers):
                 * target, the object holding the action (default: the item's attributes);
                 * actions, the choices [{ value, label }] (default: none, Open URL, Jump to time,
                 * Jump to hypervideo; actions without a target show no target control);
                 * beforeChange, called before anything is changed; onChange, called after a
                 * change in place of registering an undo step of my own.
                 *
                 * @method renderActionControls
                 * @param {Object} overlayOrAnnotation
                 * @param {Object} [options]
                 * @return HTMLElement
                 */
                renderActionControls: function(overlayOrAnnotation, options) {

                    options = options || {};

                    var self = this,
                        attributes = options.target || overlayOrAnnotation.data.attributes,
                        category = overlayOrAnnotation.overlayElement ? 'overlays' : 'annotations',
                        TARGETED = ['openUrl', 'jumpToTime', 'jumpToHypervideo'],
                        actions  = options.actions || [
                            { value: '',                 label: this.labels['GenericNone'] },
                            { value: 'openUrl',          label: this.labels['ActionOpenUrl'] },
                            { value: 'jumpToTime',       label: this.labels['ActionPresetJumpToTime'] },
                            { value: 'jumpToHypervideo', label: this.labels['ActionPresetJumpToHypervideo'] }
                        ];

                    var beforeChange = function() {
                        if (options.beforeChange) { options.beforeChange(); }
                    };

                    // Seconds <-> HH:MM:SS helpers for the <input type="time" step="1"> controls.
                    var secondsToClock = function(value) {
                        var sec = parseFloat(value);
                        if (isNaN(sec) || sec < 0) { return ''; }
                        sec = Math.floor(sec);
                        var h = Math.floor(sec / 3600),
                            m = Math.floor((sec % 3600) / 60),
                            s = sec % 60,
                            pad = function(n) { return (n < 10 ? '0' : '') + n; };
                        return pad(h) + ':' + pad(m) + ':' + pad(s);
                    };
                    var clockToSeconds = function(clock) {
                        if (!clock) { return ''; }
                        var parts = clock.split(':').map(function(p) { return parseInt(p, 10) || 0; });
                        while (parts.length < 3) { parts.unshift(0); }
                        return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
                    };

                    // Prepend https:// when the user typed a bare domain, but leave in-page
                    // hashes, protocol-relative URLs and anything with an explicit scheme
                    // (http://, https://, mailto:, tel:, …) untouched.
                    var normalizeUrl = function(value) {
                        var val = (value || '').trim();
                        if (!val) { return ''; }
                        if (val.charAt(0) === '#' || val.indexOf('//') === 0 || /^[a-z][a-z0-9+.-]*:/i.test(val)) {
                            return val;
                        }
                        return 'https://' + val;
                    };

                    var _acw = document.createElement('div');
                    _acw.innerHTML = '<div class="layoutRow actionControlsRow">'
                        + '    <div class="column-5">'
                        + '        <label>'+ this.labels['SettingsAction'] +'</label>'
                        + '        <div class="custom-select">'
                        + '        <select class="actionSelect"></select>'
                        + '        </div>'
                        + '    </div>'
                        + '    <div class="column-7 actionTargetColumn">'
                        + '        <label class="actionTargetLabel">'+ this.labels['SettingsActionTarget'] +'</label>'
                        + '        <div class="actionTargetContent"></div>'
                        + '    </div>'
                        + '</div>';
                    var container = _acw.firstElementChild;

                    var actionSelect  = container.querySelector('.actionSelect'),
                        targetColumn  = container.querySelector('.actionTargetColumn'),
                        targetLabel   = container.querySelector('.actionTargetLabel'),
                        targetContent = container.querySelector('.actionTargetContent');

                    actions.forEach(function(choice) {
                        var option = document.createElement('option');
                        option.value = choice.value;
                        option.textContent = choice.label;
                        actionSelect.appendChild(option);
                    });
                    actionSelect.value = attributes.action || '';

                    var snapshot = function() {
                        return {
                            action: attributes.action,
                            actionTarget: attributes.actionTarget,
                            actionTargetTime: attributes.actionTargetTime,
                            // What the action gives the viewer's variables (see the row "Set variable" below)
                            set: attributes.set ? JSON.stringify(attributes.set) : undefined
                        };
                    };

                    var registerActionUndo = function(oldValues, newValues) {
                        if (options.onChange) {
                            options.onChange();
                            return;
                        }
                        (function(elementId, cat, capturedOld, capturedNew, labels) {
                            var findElement = function() {
                                var arr = (cat === 'overlays')
                                    ? FrameTrail.module('HypervideoModel').overlays
                                    : FrameTrail.module('HypervideoModel').annotations;
                                for (var i = 0; i < arr.length; i++) {
                                    if (arr[i].data.created === elementId) return arr[i];
                                }
                                return null;
                            };
                            var applyValues = function(values) {
                                var el = findElement();
                                if (!el) return;
                                el.data.attributes.action = values.action;
                                el.data.attributes.actionTarget = values.actionTarget;
                                el.data.attributes.actionTargetTime = values.actionTargetTime;
                                if (values.set) { el.data.attributes.set = JSON.parse(values.set); } else { delete el.data.attributes.set; }
                                if (container.isConnected) {
                                    actionSelect.value = values.action || '';
                                    renderTargetContent();
                                    renderSetRow();
                                }
                                FrameTrail.module('HypervideoModel').newUnsavedChange(cat);
                            };
                            FrameTrail.module('UndoManager').register({
                                category: cat,
                                description: labels['SettingsAction'],
                                undo: function() { applyValues(capturedOld); },
                                redo: function() { applyValues(capturedNew); }
                            });
                        })(overlayOrAnnotation.data.created, category, Object.assign({}, oldValues), Object.assign({}, newValues), self.labels);
                    };

                    // (Re)builds the target control(s) for the currently selected action.
                    var renderTargetContent = function() {

                        targetContent.innerHTML = '';
                        targetColumn.style.display = (TARGETED.indexOf(actionSelect.value) < 0) ? 'none' : '';

                        // The Target heading adapts to the chosen action.
                        var targetLabels = {
                            openUrl:          self.labels['GenericUrl'],
                            jumpToTime:       self.labels['GenericTime'],
                            jumpToHypervideo: self.labels['GenericHypervideo']
                        };
                        targetLabel.textContent = targetLabels[actionSelect.value] || self.labels['SettingsActionTarget'];

                        if (actionSelect.value === 'openUrl') {

                            var urlInput = document.createElement('input');
                            urlInput.type = 'text';
                            urlInput.className = 'actionTargetInput';
                            urlInput.placeholder = 'https://example.com';
                            urlInput.value = (attributes.actionTarget != null) ? attributes.actionTarget : '';

                            var urlBefore = null;
                            urlInput.addEventListener('focus', function() { urlBefore = snapshot(); });
                            urlInput.addEventListener('input', function() {
                                beforeChange();
                                attributes.actionTarget = this.value;
                                FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                            });
                            urlInput.addEventListener('blur', function() {
                                var normalized = normalizeUrl(this.value);
                                if (normalized !== this.value) {
                                    this.value = normalized;
                                    attributes.actionTarget = normalized;
                                    FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                                }
                                if (urlBefore && urlBefore.actionTarget !== attributes.actionTarget) {
                                    registerActionUndo(urlBefore, snapshot());
                                }
                                urlBefore = null;
                            });
                            targetContent.appendChild(urlInput);

                        } else if (actionSelect.value === 'jumpToTime') {

                            var timeInput = document.createElement('input');
                            timeInput.type = 'time';
                            timeInput.step = '1';
                            timeInput.className = 'actionTargetInput';
                            timeInput.value = secondsToClock(attributes.actionTarget) || '00:00:00';

                            var timeBefore = null;
                            timeInput.addEventListener('focus', function() { timeBefore = snapshot(); });
                            // Live-persist on input so the value survives even if the editor is
                            // torn down (e.g. switching to Preview) before "change" would fire.
                            timeInput.addEventListener('input', function() {
                                beforeChange();
                                attributes.actionTarget = clockToSeconds(this.value);
                                FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                            });
                            timeInput.addEventListener('change', function() {
                                attributes.actionTarget = clockToSeconds(this.value);
                                FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                                if (timeBefore && timeBefore.actionTarget !== attributes.actionTarget) {
                                    registerActionUndo(timeBefore, snapshot());
                                }
                                timeBefore = snapshot();
                            });
                            targetContent.appendChild(timeInput);

                        } else if (actionSelect.value === 'jumpToHypervideo') {

                            var _hvw = document.createElement('div');
                            _hvw.innerHTML = '<div class="actionHypervideoTarget" style="display:flex; align-items:center; gap:8px;">'
                                + '    <div class="hypervideoThumb actionHypervideoThumb" style="width:130px; height:85px; margin:0; float:none; flex-shrink:0; background-color:#e9e9e9;">'
                                + '        <div class="hypervideoTitle actionHypervideoName"></div>'
                                + '    </div>'
                                + '    <button type="button" class="button btn btn-sm hypervideoPickerButton" style="flex-shrink:0;"><span class="icon-hypervideo"></span> '+ self.labels['SettingsHotspotPickHypervideo'] +'</button>'
                                + '</div>'
                                + '<div style="margin-top:6px;">'
                                + '    <label>'+ self.labels['ActionPresetJumpToTime'] +' ('+ self.labels['GenericOptional'] +')</label>'
                                + '    <input type="time" step="1" class="actionTargetTimeInput">'
                                + '</div>';
                            while (_hvw.firstElementChild) { targetContent.appendChild(_hvw.firstElementChild); }

                            var thumbEl  = targetContent.querySelector('.actionHypervideoThumb'),
                                nameEl   = targetContent.querySelector('.actionHypervideoName'),
                                picker   = targetContent.querySelector('.hypervideoPickerButton'),
                                jumpTime = targetContent.querySelector('.actionTargetTimeInput');

                            var refreshHypervideoPreview = function() {
                                var id = attributes.actionTarget,
                                    hypervideos = FrameTrail.module('Database').hypervideos,
                                    hv = (id && hypervideos) ? hypervideos[id] : null;
                                if (hv) {
                                    thumbEl.style.backgroundImage = hv.thumb
                                        ? FrameTrailMarkup.cssURL(FrameTrail.module('RouteNavigation').getResourceURL(hv.thumb))
                                        : '';
                                    thumbEl.style.backgroundColor = '';
                                    nameEl.textContent = hv.name || id;
                                    nameEl.style.display = '';
                                } else {
                                    // No hypervideo selected yet: neutral placeholder tile, no title
                                    // (the picker button already reads "Pick Hypervideo").
                                    thumbEl.style.backgroundImage = '';
                                    thumbEl.style.backgroundColor = '#e9e9e9';
                                    nameEl.textContent = '';
                                    nameEl.style.display = 'none';
                                }
                            };
                            refreshHypervideoPreview();

                            jumpTime.value = secondsToClock(attributes.actionTargetTime) || '00:00:00';
                            var jumpBefore = null;
                            jumpTime.addEventListener('focus', function() { jumpBefore = snapshot(); });
                            // Live-persist on input (see jumpToTime above).
                            jumpTime.addEventListener('input', function() {
                                beforeChange();
                                attributes.actionTargetTime = clockToSeconds(this.value);
                                FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                            });
                            jumpTime.addEventListener('change', function() {
                                attributes.actionTargetTime = clockToSeconds(this.value);
                                FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                                if (jumpBefore && jumpBefore.actionTargetTime !== attributes.actionTargetTime) {
                                    registerActionUndo(jumpBefore, snapshot());
                                }
                                jumpBefore = snapshot();
                            });

                            picker.addEventListener('click', function(evt) {
                                evt.preventDefault();
                                evt.stopPropagation();
                                if (!FrameTrail.module('HypervideoPicker')) {
                                    FrameTrail.initModule('HypervideoPicker');
                                }
                                FrameTrail.module('HypervideoPicker').openPicker(function(hypervideoID) {
                                    beforeChange();
                                    var before = snapshot();
                                    attributes.actionTarget = hypervideoID;
                                    refreshHypervideoPreview();
                                    FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                                    registerActionUndo(before, snapshot());
                                });
                            });

                        }

                    };

                    actionSelect.addEventListener('change', function() {
                        beforeChange();
                        var before = snapshot();
                        attributes.action = this.value;
                        // Reset the target when switching action kinds, seeding sensible defaults
                        // so the time-based actions always start at 00:00:00 rather than empty.
                        if (this.value === 'jumpToTime') {
                            attributes.actionTarget = 0;
                            attributes.actionTargetTime = '';
                        } else if (this.value === 'jumpToHypervideo') {
                            attributes.actionTarget = '';
                            attributes.actionTargetTime = 0;
                        } else if (this.value === 'openUrl') {
                            attributes.actionTarget = '';
                            attributes.actionTargetTime = '';
                        } else if (options.target) {
                            // An action without a target, held elsewhere: none is kept.
                            delete attributes.actionTarget;
                            delete attributes.actionTargetTime;
                        } else {
                            attributes.actionTarget = '';
                            attributes.actionTargetTime = '';
                        }
                        renderTargetContent();
                        FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                        registerActionUndo(before, snapshot());
                    });

                    renderTargetContent();

                    // "Set variable": what the action gives the viewer's variables before it happens (the player's
                    // VariablesEditor). The row follows the action's in a wrapper of both.
                    var wrapper = document.createElement('div'),
                        setRow  = null;
                    wrapper.className = 'actionControls';
                    wrapper.appendChild(container);

                    function renderSetRow() {
                        var Editor = FrameTrail.module('VariablesEditor');
                        if (!Editor) { return; }
                        var before = null,
                            next   = Editor.renderSetControl(attributes, {
                                beforeChange: function() { beforeChange(); before = snapshot(); },
                                onChange: function() {
                                    FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                                    registerActionUndo(before || snapshot(), snapshot());
                                    wrapper.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                            });
                        if (setRow) { setRow.replaceWith(next); } else { wrapper.appendChild(next); }
                        setRow = next;
                    }

                    renderSetRow();

                    return wrapper;

                },

                /**
                 * I open the preview of a resource: a dialog with what .renderContent returns
                 * (e.g. {{#crossLink "ResourceImage/renderContent:method"}}ResourceImage/renderContent{{/crossLink}}).
                 *
                 * The dialog itself grows out of the thumbnail and goes back into it. It is opened at once, at its final place and size, with its content rendered, and is shown through a window of the thumbnail's shape that opens to the whole dialog (a transform and a clip-path, so nothing is laid out while it grows). A copy of the thumbnail (the poster) lies in that window and fades out while the content fades in. So the first frame is the thumbnail and the last the dialog as it stays, whatever the type shows.
                 *
                 * The dialog is 880 × 480 (less in a small window) in the middle of the window. With options.onVideo (opened from the player: a collection view, an overlay's code) it belongs to the video (ViewVideo.previewFromPlayer()): it is centred on the video where ViewVideo.previewBox() has room for it (the same size, smaller where the video is smaller, never larger), and the video pauses while it is open and plays on when it closes, if it was playing.
                 *
                 * @method openPreview
                 * @param {HTMLElement} elementOrigin The thumbnail
                 * @param {Object} [options] onVideo: opened from the player, show the preview on the video and pause it
                 */
                openPreview: function(elementOrigin, options) {

                    // Accept both DOM element and jQuery object
                    if (elementOrigin && elementOrigin.jquery) {
                        elementOrigin = elementOrigin[0];
                    }
                    options = options || {};

                    var self = this,
                        WIDTH = 880,
                        HEIGHT = 480,
                        DURATION = 300,
                        FADE_DURATION = 150,
                        reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

                    // Opened from the player: the preview belongs to the video, which pauses beneath it. It is shown on the video only where the player says there is room, asked again whenever the video changes its size.
                    var ViewVideo = options.onVideo ? FrameTrail.module('ViewVideo') : null,
                        fromPlayer = !!(ViewVideo && ViewVideo.previewFromPlayer && ViewVideo.previewFromPlayer()),
                        HypervideoController = fromPlayer ? FrameTrail.module('HypervideoController') : null,
                        hypervideoID = fromPlayer ? FrameTrail.module('RouteNavigation').hypervideoID : null,
                        resumePlayback = false;

                    // List views show the thumbnail in a ::before pseudo-element (ancestor-dependent CSS). A clone would lose that context, so the poster is a clean element with the picture. In the left and right areas: a medium view, and a small one where the player is narrow (its one-line rows, ContentView/style.css); and the rows of the editor's list of annotations, which are drawn as the medium ones.
                    var isListView = !!(elementOrigin.closest('.view-list') || elementOrigin.closest('.annotationsList') ||
                        (elementOrigin.closest('.collectionElement') &&
                         (elementOrigin.closest('[data-area="areaLeft"]') || elementOrigin.closest('[data-area="areaRight"]')) &&
                         (elementOrigin.closest('[data-size="medium"]') || window.getComputedStyle(elementOrigin, '::before').content !== 'none')));

                    /**
                     * Where the thumbnail is shown now, or null when it is gone. Asked again for closing: collections follow the playback, the ring is laid out again.
                     */
                    function originRect() {
                        if (!elementOrigin.isConnected) { return null; }
                        var rect = elementOrigin.getBoundingClientRect(),
                            left = rect.left,
                            top = rect.top,
                            width = rect.width,
                            height = rect.height;
                        if (isListView) {
                            // Only the visible ::before thumbnail area (inset in the round rows of a narrow player)
                            var beforeCs = window.getComputedStyle(elementOrigin, '::before'),
                                beforeW = parseFloat(beforeCs.width),
                                beforeH = parseFloat(beforeCs.height);
                            if (beforeW && beforeW < width) { width = beforeW; }
                            if (beforeH && beforeH < height) { height = beforeH; }
                            left += parseFloat(beforeCs.left) || 0;
                            top += parseFloat(beforeCs.top) || 0;
                        }
                        if (!(width > 0) || !(height > 0)) { return null; }
                        return { left: left, top: top, width: width, height: height };
                    }

                    /**
                     * The corners of the window the dialog grows out of: the thumbnail's, round for a round one.
                     */
                    function cornerRadius(origin) {
                        return elementOrigin.classList.contains('roundThumb') ? Math.min(origin.width, origin.height) / 2 : 3;
                    }

                    /**
                     * The copy of the thumbnail that lies in the dialog's window while it grows.
                     */
                    function makePoster() {
                        var poster;
                        if (isListView) {
                            poster = document.createElement('div');
                            poster.className = 'resourceThumb';
                            var thumbBg = elementOrigin.style.getPropertyValue('--thumb-bg');
                            if (thumbBg) {
                                poster.style.backgroundImage = thumbBg;
                            }
                            poster.style.backgroundSize = 'cover';
                            poster.style.backgroundPosition = 'center top';
                            poster.style.backgroundRepeat = 'no-repeat';
                            // A round picture (a small view's itemShape) stays round
                            if (elementOrigin.classList.contains('roundThumb')) { poster.classList.add('roundThumb'); }
                            // Without a picture the thumbnail is its type's icon on a quiet pane
                            if (elementOrigin.classList.contains('noPicture')) {
                                poster.classList.add('noPicture');
                                poster.setAttribute('data-type', elementOrigin.getAttribute('data-type') || '');
                                var originOverlay = elementOrigin.querySelector('.resourceOverlay');
                                if (originOverlay) { poster.appendChild(originOverlay.cloneNode(true)); }
                            }
                        } else {
                            poster = elementOrigin.cloneNode(true);
                            // A title hidden where the thumbnail is (the ring's small cells), or shown there as a hover label (small views), is not part of the picture.
                            var title = elementOrigin.querySelector('.resourceTitle'),
                                posterTitle = poster.querySelector('.resourceTitle');
                            if (title && posterTitle) {
                                posterTitle.style.display = elementOrigin.closest('.layoutArea[data-size="small"]')
                                    ? 'none' : window.getComputedStyle(title).display;
                            }
                        }
                        poster.classList.add('resourcePreviewPoster');
                        // The thumbnail's theme (the dialog has the default one for these)
                        var cs = window.getComputedStyle(elementOrigin);
                        [
                            '--primary-bg-color', '--secondary-bg-color',
                            '--primary-fg-color', '--secondary-fg-color',
                            '--semi-transparent-bg-color', '--semi-transparent-fg-color',
                            '--semi-transparent-fg-highlight-color',
                            '--thumb-title-bg', '--thumb-title-color', '--thumb-title-shadow',
                            '--thumb-icon-color', '--thumb-icon-shadow'
                        ].forEach(function(v) {
                            var val = cs.getPropertyValue(v).trim();
                            if (val) { poster.style.setProperty(v, val); }
                        });
                        return poster;
                    }

                    var previewContent = document.createElement('div');
                    previewContent.className = 'resourcePreviewDialog';
                    var contentEl = self.renderContent();
                    if (contentEl && contentEl.jquery) { contentEl = contentEl[0]; }
                    previewContent.appendChild(contentEl);

                    var phase = 'opening',   // 'opening' | 'open' | 'closing'
                        animations = [],
                        poster = null,
                        placed = null,
                        playFromHere = false;

                    // The video pauses beneath a preview opened from the player (on the video or, where it has no room there, in the middle of the window), and plays on when the preview closes.
                    if (HypervideoController && HypervideoController.isPlaying) {
                        resumePlayback = true;
                        HypervideoController.pause();
                    }

                    // Opened from where content is shown to the viewer (a content view or its details: the player, and
                    // Preview while editing), not from the editing interface (resource lists and pickers, properties)
                    var fromContentArea = !!(elementOrigin && elementOrigin.closest && elementOrigin.closest('.contentViewContainer, .contentViewDetailsContainer'));

                    var previewDialogCtrl = Dialog({
                        // No title where the content names itself: a text, HTML, and a sparse card (its own heading)
                        title:     (self.resourceData.type == 'text' || self.resourceData.type == 'html' || (contentEl && contentEl.querySelector && contentEl.querySelector('.resourceCard.sparse'))) ? '' : self.resourceData.name,
                        content:   previewContent,
                        // A row of the editor's list of annotations has the panel's colours the other way round (AnnotationsList/style.css): the dialog takes the panel's, as the picker's thumbnails beside it give them
                        inheritTheme: elementOrigin.closest('.annotationsList') || elementOrigin,
                        classes:   'resourcePreviewFrame' + (fromContentArea ? ' fromContentArea' : ''),
                        resizable: false,
                        width:     WIDTH,
                        height:    HEIGHT,
                        modal:     true,
                        beforeClose: function(done) {
                            phase = 'closing';
                            dlg.classList.add('closing');
                            if (animations.length) {
                                // Still opening: back from where it is.
                                animations.forEach(function(animation) { animation.reverse(); });
                            } else {
                                animate(true);
                            }
                            whenFinished(done);
                        },
                        close: function() {
                            previewDialogCtrl.destroy();
                            // Play on, unless another hypervideo was opened meanwhile.
                            if ((resumePlayback || playFromHere) && HypervideoController
                                && FrameTrail.module('RouteNavigation').hypervideoID === hypervideoID
                                && FrameTrail.module('HypervideoController') === HypervideoController) {
                                HypervideoController.play();
                            }
                        }
                    });

                    var dlg = previewDialogCtrl.widget(),
                        fadedParts = [dlg.querySelector('.ft-dialog-titlebar'), dlg.querySelector('.ft-dialog-content')].filter(Boolean);

                    /**
                     * I give the dialog its place and size: on the video where there is room, else in the middle of the window.
                     */
                    function place() {
                        var box = fromPlayer ? ViewVideo.previewBox(WIDTH, HEIGHT) : null,
                            key = box ? [box.left, box.top, box.width, box.height].join(' ') : '';
                        if (key === placed) { return; }
                        placed = key;
                        dlg.classList.toggle('onVideo', !!box);
                        dlg.style.left   = box ? box.left + 'px' : '';
                        dlg.style.top    = box ? box.top + 'px' : '';
                        dlg.style.width  = (box ? box.width : WIDTH) + 'px';
                        dlg.style.height = (box ? box.height : HEIGHT) + 'px';
                        var mapEl = previewContent.querySelector('.resourceDetail');
                        if (mapEl && mapEl._leafletMap) {
                            mapEl._leafletMap.invalidateSize();
                        }
                    }

                    /**
                     * I start the animations between the thumbnail and the dialog (backwards for closing). Without a thumbnail to grow from, and for viewers who asked for less motion, the dialog fades.
                     */
                    function animate(backwards) {

                        var origin = reducedMotion ? null : originRect(),
                            timing = { duration: origin ? DURATION : FADE_DURATION, easing: 'ease', fill: 'both' };

                        // Closing is the same way back with its own easing (it slows down into the thumbnail), so the keyframes are turned around, not the direction.
                        function keyframes(list) {
                            if (!backwards) { return list; }
                            return list.slice().reverse().map(function(keyframe) {
                                if (keyframe.offset === undefined) { return keyframe; }
                                var turned = Object.assign({}, keyframe);
                                turned.offset = 1 - keyframe.offset;
                                return turned;
                            });
                        }

                        if (!origin) {
                            animations = [dlg.animate(keyframes([{ opacity: 0 }, { opacity: 1 }]), timing)];
                            return;
                        }

                        // The dialog is laid out at its final place. Scaled so that it covers the thumbnail, a window of the thumbnail's shape (in the dialog's own pixels) lies in its middle.
                        var target = dlg.getBoundingClientRect(),
                            scale = Math.max(origin.width / target.width, origin.height / target.height),
                            insetX = Math.max(0, (target.width - origin.width / scale) / 2),
                            insetY = Math.max(0, (target.height - origin.height / scale) / 2),
                            moveX = origin.left - target.left - insetX * scale,
                            moveY = origin.top - target.top - insetY * scale;

                        if (!poster) { poster = makePoster(); }
                        poster.style.left = insetX + 'px';
                        poster.style.top = insetY + 'px';
                        poster.style.width = origin.width + 'px';
                        poster.style.height = origin.height + 'px';
                        poster.style.transform = 'scale(' + (1 / scale) + ')';
                        dlg.appendChild(poster);
                        dlg.style.transformOrigin = '0 0';

                        animations = [
                            dlg.animate(keyframes([
                                {
                                    transform: 'translate(' + moveX + 'px, ' + moveY + 'px) scale(' + scale + ')',
                                    clipPath: 'inset(' + insetY + 'px ' + insetX + 'px ' + insetY + 'px ' + insetX + 'px round ' + (cornerRadius(origin) / scale) + 'px)'
                                },
                                {
                                    transform: 'translate(0px, 0px) scale(1)',
                                    // beyond the dialog: its shadow comes with it
                                    clipPath: 'inset(-40px -40px -40px -40px round 0px)'
                                }
                            ]), timing),
                            poster.animate(keyframes([{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }]), timing)
                        ];
                        fadedParts.forEach(function(part) {
                            animations.push(part.animate(keyframes([{ opacity: 0 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }]), timing));
                        });
                        // The thumbnail's title and icon grow with its picture: they go first.
                        poster.querySelectorAll('.resourceTitle, .resourceIcon').forEach(function(label) {
                            animations.push(label.animate(keyframes([{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }]), timing));
                        });

                    }

                    function whenFinished(callback) {
                        Promise.all(animations.map(function(animation) { return animation.finished; })).then(callback, function() {});
                    }

                    place();
                    animate(false);

                    whenFinished(function() {
                        // Closed while it opened: the animations ran back, the dialog goes with their last frame.
                        if (phase != 'opening') { return; }
                        phase = 'open';
                        animations.forEach(function(animation) { animation.cancel(); });
                        animations = [];
                        if (poster) { poster.remove(); }
                        dlg.style.transformOrigin = '';
                    });

                    if (fromPlayer) {

                        // The dialog stays on the video while it is open (and goes there, or leaves it, when the video gets or loses the room): the video changes its place and size with the window, over several frames and not always with an event (the areas ease to their new sizes).
                        (function follow() {
                            if (!dlg.isConnected) { return; }
                            if (phase == 'open') { place(); }
                            window.requestAnimationFrame(follow);
                        })();

                        // "Play from here" in a preview that paused the video: go there, close and play.
                        previewContent.addEventListener('click', function(evt) {
                            if (evt.target.closest && evt.target.closest('.resourcePlayFromHereButton')) {
                                playFromHere = true;
                                previewDialogCtrl.close();
                            }
                        });

                    }

                },


                /**
                 * I render the "Shown when" button of the time controls: it opens the dialog of the
                 * item's condition (frametrail:condition: the viewers it is shown to, by their
                 * variables; the player's VariablesEditor) and is lit while the item has one.
                 * initShownWhenButton() wires it. Nothing where the player has no such editor.
                 *
                 * @method renderShownWhenButton
                 * @param {Overlay|Annotation} item
                 * @return {String} HTML
                 */
                renderShownWhenButton: function(item) {

                    if (!FrameTrail.module('VariablesEditor')) { return ''; }

                    return '    <button type="button" class="shownWhenButton' + (item.data.condition ? ' active' : '') + '" aria-label="'+ this.labels['VariablesShownWhen'] +'"'
                         + ' data-tooltip-bottom-right="'+ FrameTrailMarkup.escapeAttribute(FrameTrail.module('VariablesEditor').describe(item.data.condition)) +'">'
                         + '<span class="icon-data-unstructured"></span></button>';

                },

                /**
                 * I wire the "Shown when" button (renderShownWhenButton).
                 *
                 * @method initShownWhenButton
                 * @param {HTMLElement} controlsContainer
                 * @param {Overlay|Annotation} item
                 */
                initShownWhenButton: function(controlsContainer, item) {

                    var button = controlsContainer.querySelector('.shownWhenButton'),
                        Editor = FrameTrail.module('VariablesEditor');

                    if (!button || !Editor) { return; }

                    button.addEventListener('click', function(evt) {
                        evt.preventDefault();
                        Editor.editCondition(item, function() {
                            if (!button.isConnected) { return; }
                            button.classList.toggle('active', !!item.data.condition);
                            button.setAttribute('data-tooltip-bottom-right', Editor.describe(item.data.condition));
                        });
                    });

                },

                /**
                 * I render the "Pause" switch of the time controls: whether the overlay or annotation
                 * pauses the video at its start (frametrail:pause, or its legacy form, an onStart that
                 * only pauses; FrameTrailSerializer.pausesAtStart()). initPauseAtStartSwitch() wires it.
                 *
                 * @method renderPauseAtStartSwitch
                 * @param {Overlay|Annotation} item
                 * @return {String} HTML
                 */
                renderPauseAtStartSwitch: function(item) {

                    var on = window.FrameTrailSerializer.pausesAtStart(item.data);

                    // The pause icon rides on the knob; the hint names the switch.
                    return '    <label class="switch pauseAtStartSwitch" data-tooltip-bottom-right="'+ this.labels['SettingsPauseAtStartHint'] +'">'
                         + '<input id="PauseAtStart" type="checkbox" autocomplete="off" aria-label="'+ this.labels['SettingsPauseAtStartHint'] +'"'+ (on ? ' checked' : '') +'>'
                         + '<span class="slider round"><span class="icon-pause-1"></span></span></label>';

                },

                /**
                 * I wire the "Pause" switch (renderPauseAtStartSwitch) to the item's frametrail:pause: on
                 * sets it, off removes it (missing is off). Either way an onStart that only pauses, its
                 * legacy form, goes, so that the switch alone decides. One undo step per change.
                 *
                 * @method initPauseAtStartSwitch
                 * @param {HTMLElement} controlsContainer
                 * @param {Overlay|Annotation} item
                 */
                initPauseAtStartSwitch: function(controlsContainer, item) {

                    var self       = this,
                        Serializer = window.FrameTrailSerializer,
                        input      = controlsContainer.querySelector('#PauseAtStart'),
                        isOverlay  = !!item.overlayElement,
                        category   = isOverlay ? 'overlays' : 'annotations',
                        itemId     = item.data.created;

                    if (!input) { return; }

                    // Undo may run when the panel shows another item, or none.
                    function findItem() {
                        var items = FrameTrail.module('HypervideoModel')[category];
                        for (var i = 0; i < items.length; i++) {
                            if (items[i].data.created === itemId) { return items[i]; }
                        }
                        return null;
                    }

                    function setPause(target, on) {
                        if (!target) { return; }
                        if (on) {
                            target.data.pause = true;
                        } else {
                            delete target.data.pause;
                        }
                        if (input.isConnected) {
                            input.checked = Serializer.pausesAtStart(target.data);
                        }
                        FrameTrail.module('HypervideoModel').newUnsavedChange(category);
                    }

                    input.addEventListener('change', function() {

                        var on = input.checked;

                        if (!isOverlay) {
                            setPause(item, on);
                            FrameTrail.module('UndoManager').register({
                                category: 'annotations',
                                description: self.labels['SidebarMyAnnotations'] + ' ' + self.labels['SettingsPauseAtStart'],
                                undo: function() { setPause(findItem(), !on); },
                                redo: function() { setPause(findItem(), on); }
                            });
                            return;
                        }

                        var before     = item.snapshotState(['pause', 'events']),
                            hadSnippet = Serializer.isPauseSnippet(item.data.events && item.data.events.onStart),
                            editor     = controlsContainer.querySelector('#ActionOnStart .cm6-wrapper');

                        if (hadSnippet) {
                            // The onStart editor writes what it shows: it shows the call gone first.
                            if (editor && editor._cm6view) {
                                editor._cm6view.dispatch({ changes: { from: 0, to: editor._cm6view.state.doc.length, insert: '' } });
                            }
                            delete item.data.events.onStart;
                        }
                        setPause(item, on);

                        FrameTrail.module('OverlaysController').registerStateUndo(item, self.labels['SidebarOverlays'] + ' ' + self.labels['SettingsPauseAtStart'],
                            before, item.snapshotState(['pause', 'events']));

                    });

                },


                /**
                 * When an {{#crossLink "Overlay/gotInFocus:method"}}Overlay got into Focus{{/crossLink}}, its properties and some additional controls to edit the overlay's attributes
                 * should be shown in the right window of the player.
                 *
                 * I provide a basic method, which can be extended by my sub-types.
                 *
                 * I render properities controls for the UI for the overlay's following attributes:
                 *
                 * * overlay.data.start
                 * * overlay.data.end
                 * * overlay.data.position.top
                 * * overlay.data.position.left
                 * * overlay.data.position.width
                 * * overlay.data.position.height
                 *
                 * __Why__ is this function a method of Resource and not Overlay? --> Because there is only one type of Overlay, but this can hold in its resourceData attribute different types of Resources.
                 * And because the properties controls can depend on resourceData, the method is placed here and in the sub-types of Resource.
                 *
                 * @method renderBasicPropertiesControls
                 * @param {Overlay} overlay
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function, changeDimensions: Function &#125;
                 */
                renderBasicPropertiesControls: function(overlay) {

                    var self = this,
                        manualInputMode   = true,
                        hasMediaRatio     = (typeof overlay.hasMediaRatio === 'function') && overlay.hasMediaRatio();

                    var controlsContainer = document.createElement('div');
                    controlsContainer.className = 'controlsWrapper';

                    var _dcw = document.createElement('div');
                    _dcw.innerHTML = '<div class="timeControls">'
                                            + '    <div class="propertiesTypeIcon" data-type="' + FrameTrailMarkup.escapeAttribute(overlay.data.type) + '"><span class="icon-doc-inv"></span></div>'
                                            + '    <label for="TimeStart">'+ this.labels['SettingsTimeStart'] +'</label>'
                                            + '    <input id="TimeStart" type="number" min="0" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.start) + '" data-tooltip-bottom-right="'+ this.labels['SettingsTimeStart'] +'">'
                                            + '    <label for="TimeEnd">'+ this.labels['SettingsTimeEnd'] +'</label>'
                                            + '    <input id="TimeEnd" type="number" min="0" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.end) + '">'
                                            + this.renderPauseAtStartSwitch(overlay)
                                            + this.renderShownWhenButton(overlay)
                                            + '    <button class="deleteOverlay" aria-label="'+ this.labels['GenericDelete'] +'" data-tooltip-bottom-right="'+ this.labels['GenericDelete'] +'"><span class="icon-trash"></span></button>'
                                            + '</div>'
                                            + '<div class="positionControls">'
                                            + '    <label for="PositionTop">'+ this.labels['SettingsPositionTop'] +'</label>'
                                            + '    <input id="PositionTop" class="positionTop" type="number" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.position.top) + '">'
                                            + '    <label for="PositionLeft">'+ this.labels['SettingsPositionLeft'] +'</label>'
                                            + '    <input id="PositionLeft" class="positionLeft" type="number" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.position.left) + '">'
                                            + '    <label for="PositionWidth">'+ this.labels['SettingsPositionWidth'] +'</label>'
                                            + '    <input id="PositionWidth" class="positionWidth" type="number" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.position.width) + '">'
                                            + '    <label for="PositionHeight">'+ this.labels['SettingsPositionHeight'] +'</label>'
                                            + '    <input id="PositionHeight" class="positionHeight" type="number" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.position.height) + '">'
                                            + '    <label for="PositionRotation">'+ this.labels['SettingsPositionRotation'] +'</label>'
                                            + '    <input id="PositionRotation" class="positionRotation" type="number" step="1" value="' + FrameTrailMarkup.escapeAttribute(overlay.data.rotation || 0) + '">'
                                            + '</div>'
                                            + '<div class="overlayOptionsWrapper">'
                                            + '    <div class="overlayOptionsTabs">'
                                            + '        <ul>'
                                            + '            <li><a href="#OverlayOptions">'+ this.labels['GenericOptions'] +'</a></li>'
                                            + '            <li><a href="#OverlayAnimation">'+ this.labels['SettingsAnimation'] +'</a></li>'
                                            + '            <li class="ui-tabs-right"><a href="#ActionOnEnd">onEnd</a></li>'
                                            + '            <li class="ui-tabs-right"><a href="#ActionOnStart">onStart</a></li>'
                                            + '            <li class="ui-tabs-right"><a href="#ActionOnClick">onClick</a></li>'
                                            + '            <li class="ui-tabs-right"><a href="#ActionOnReady">onReady</a></li>'
                                            + '            <li class="ui-tabs-right tab-label">'+ this.labels['SettingsActions'] +': </li>'
                                            + '        </ul>'
                                            + '        <div id="OverlayOptions">'
                                            + '            <hr class="overlayAppearanceSeparator">'
                                            + '            <div class="layoutRow">'
                                            + '                <div class="column-4">'
                                            + '                    <label>'+ this.labels['SettingsOpacity'] +'</label>'
                                            + '                    <input type="range" class="opacityRange" min="0" max="1" step="0.01" value="'+ FrameTrailMarkup.escapeAttribute((overlay.data.attributes.opacity != null) ? overlay.data.attributes.opacity : 1) +'">'
                                            + '                </div>'
                                            + '            </div>'
                                            + '            <hr>'
                                            + '            <div class="layoutRow">'
                                            + '                <div class="column-4">'
                                            + '                    <label>'+ this.labels['SettingsArrange'] +'</label>'
                                            + '                    <div class="arrangeButtons">'
                                            + '                        <button class="arrangeButton" data-arrange="back" data-tooltip-bottom-left="'+ this.labels['ArrangeSendToBack'] +'"><span class="icon-angle-double-down"></span></button>'
                                            + '                        <button class="arrangeButton" data-arrange="backward" data-tooltip-bottom-left="'+ this.labels['ArrangeSendBackward'] +'"><span class="icon-angle-down"></span></button>'
                                            + '                        <button class="arrangeButton" data-arrange="forward" data-tooltip-bottom-right="'+ this.labels['ArrangeBringForward'] +'"><span class="icon-angle-up"></span></button>'
                                            + '                        <button class="arrangeButton" data-arrange="front" data-tooltip-bottom-right="'+ this.labels['ArrangeBringToFront'] +'"><span class="icon-angle-double-up"></span></button>'
                                            + '                    </div>'
                                            + '                </div>'
                                            + '                <div class="column-8">'
                                            + '                    <label>'+ this.labels['SettingsAlign'] +'</label>'
                                            + '                    <div class="alignButtons">'
                                            + '                        <button class="alignButton" data-align="left" data-tooltip-bottom-right="'+ this.labels['AlignLeft'] +'"><span class="icon-align-left"></span></button>'
                                            + '                        <button class="alignButton" data-align="centerH" data-tooltip-bottom-right="'+ this.labels['AlignCenter'] +'"><span class="icon-align-center"></span></button>'
                                            + '                        <button class="alignButton" data-align="right" data-tooltip-bottom-right="'+ this.labels['AlignRight'] +'"><span class="icon-align-right"></span></button>'
                                            + '                        <button class="alignButton" data-align="top" data-tooltip-bottom-right="'+ this.labels['AlignTop'] +'"><span class="icon-align-left" style="display:inline-block; transform:rotate(90deg)"></span></button>'
                                            + '                        <button class="alignButton" data-align="middleV" data-tooltip-bottom-right="'+ this.labels['AlignMiddle'] +'"><span class="icon-align-center" style="display:inline-block; transform:rotate(90deg)"></span></button>'
                                            + '                        <button class="alignButton" data-align="bottom" data-tooltip-bottom-right="'+ this.labels['AlignBottom'] +'"><span class="icon-align-right" style="display:inline-block; transform:rotate(90deg)"></span></button>'
                                            + '                    </div>'
                                            + '                </div>'
                                            + '            </div>'
                                            + (hasMediaRatio
                                                  ? '            <hr>'
                                                  + '            <div class="layoutRow">'
                                                  + '                <div class="column-12">'
                                                  + '                    <button class="fitMediaButton"><span class="icon-resize-full-alt"></span> '+ this.labels['SettingsFitToMedia'] +'</button>'
                                                  + '                </div>'
                                                  + '            </div>'
                                                  : '')
                                            + '            <hr>'
                                            + '            <div class="layoutRow">'
                                            + '                <div class="column-4">'
                                            + '                    <div class="checkboxRow">'
                                            + '                        <label class="switch">'
                                            + '                            <input id="HoverStyle" class="hoverStyleCheckbox" type="checkbox" autocomplete="off" '+ (overlay.data.attributes.hoverStyle ? 'checked' : '') +'>'
                                            + '                            <span class="slider round"></span>'
                                            + '                        </label>'
                                            + '                        <label for="HoverStyle">'+ this.labels['SettingsHoverEffect'] +'</label>'
                                            + '                    </div>'
                                            + '                </div>'
                                            + '                <div class="column-4 hoverStyleControl">'
                                            + '                    <label>'+ this.labels['SettingsOpacity'] +'</label>'
                                            + '                    <input type="range" class="hoverOpacityRange" min="0" max="1" step="0.01" value="'+ FrameTrailMarkup.escapeAttribute((overlay.data.attributes.hoverStyle && overlay.data.attributes.hoverStyle.opacity != null) ? overlay.data.attributes.hoverStyle.opacity : 0.85) +'">'
                                            + '                </div>'
                                            + '                <div class="column-4 hoverStyleControl">'
                                            + '                    <label>'+ this.labels['SettingsHoverScale'] +'</label>'
                                            + '                    <input type="range" class="hoverScaleRange" min="0.8" max="1.5" step="0.05" value="'+ FrameTrailMarkup.escapeAttribute((overlay.data.attributes.hoverStyle && overlay.data.attributes.hoverStyle.scale != null) ? overlay.data.attributes.hoverStyle.scale : 1.05) +'">'
                                            + '                </div>'
                                            + '            </div>'
                                            + '            <div class="layoutRow">'
                                            + '                <div class="column-4 hoverStyleControl hoverBorderColumn">'
                                            + '                    <label>'+ this.labels['SettingsHoverBorder'] +'</label>'
                                            + '                </div>'
                                            + '                <div class="column-4 hoverStyleControl hoverBackgroundColumn">'
                                            + '                    <label>'+ this.labels['SettingsHoverBackground'] +'</label>'
                                            + '                </div>'
                                            + '            </div>'
                                            + '        </div>'
                                            + '        <div id="OverlayAnimation" class="overlayAnimationPanel"></div>'
                                            + '        <div id="ActionOnReady">'
                                            + '            <textarea class="onReadyAction codeTextarea" data-eventname="onReady"></textarea>'
                                            + '            <button class="executeActionCode">'+ this.labels['SettingsTestCode'] +'</button>'
                                            + '            <div class="message active">'+ this.labels['MessageTestCode'] +'</div>'
                                            + '        </div>'
                                            + '        <div id="ActionOnClick">'
                                            + '            <textarea class="onClickAction codeTextarea" data-eventname="onClick"></textarea>'
                                            + '            <button class="executeActionCode">'+ this.labels['SettingsTestCode'] +'</button>'
                                            + '            <div class="message active">'+ this.labels['MessageTestCode'] +'</div>'
                                            + '        </div>'
                                            + '        <div id="ActionOnStart">'
                                            + '            <textarea class="onStartAction codeTextarea" data-eventname="onStart"></textarea>'
                                            + '            <button class="executeActionCode">'+ this.labels['SettingsTestCode'] +'</button>'
                                            + '            <div class="message active">'+ this.labels['MessageTestCode'] +'</div>'
                                            + '        </div>'
                                            + '        <div id="ActionOnEnd">'
                                            + '            <textarea class="onEndAction codeTextarea" data-eventname="onEnd"></textarea>'
                                            + '            <button class="executeActionCode">'+ this.labels['SettingsTestCode'] +'</button>'
                                            + '            <div class="message active">'+ this.labels['MessageTestCode'] +'</div>'
                                            + '        </div>'
                                            + '    </div>'
                                            + '</div>';

                    while (_dcw.firstElementChild) {
                        controlsContainer.appendChild(_dcw.firstElementChild);
                    }

                    // Set as values, not written into the markup above: the HTML parser
                    // would decode entities in the code ('&amp;' became '&')
                    controlsContainer.querySelectorAll('.codeTextarea').forEach(function(textarea) {
                        textarea.value = overlay.data.events[textarea.dataset.eventname] || '';
                    });

                    this.initPauseAtStartSwitch(controlsContainer, overlay);
                    this.initShownWhenButton(controlsContainer, overlay);

                    // The Animation tab is rendered by the player's OverlayAnimationEditor
                    var OverlayAnimationEditor = FrameTrail.module('OverlayAnimationEditor');
                    if (OverlayAnimationEditor) {
                        OverlayAnimationEditor.renderAnimationPanel(overlay, controlsContainer.querySelector('#OverlayAnimation'));
                    } else {
                        controlsContainer.querySelector('a[href="#OverlayAnimation"]').parentElement.remove();
                        controlsContainer.querySelector('#OverlayAnimation').remove();
                    }

                    FTTabs(controlsContainer.querySelector('.overlayOptionsTabs'), {
                        heightStyle: 'fill',
                        active: overlay._lastPropertiesTab || 0,
                        activate: function(event, ui) {
                            overlay._lastPropertiesTab = FTTabs(controlsContainer.querySelector('.overlayOptionsTabs'), 'option', 'active');
                            FTTabs(controlsContainer.querySelector('.overlayOptionsTabs'), 'refresh');
                            var cm6Wrapper = ui.newPanel.querySelector('.cm6-wrapper');
                            if (cm6Wrapper && cm6Wrapper._cm6view) { cm6Wrapper._cm6view.requestMeasure(); }
                        }
                    });

                    var oldOverlayData;

                    (function() {
                        var ts = controlsContainer.querySelector('#TimeStart');
                        ts.setAttribute('max', FrameTrail.module('HypervideoModel').duration);
                        ts.parentElement.setAttribute('data-input-id', ts.id);
                        oldOverlayData = Object.assign({}, overlay.data);
                        ts.addEventListener('input', function(evt) {
                            if(manualInputMode){
                                overlay.data.start = parseFloat(this.value);
                                overlay.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = overlay.data.start;
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'OverlayChange',
                                    overlay: overlay.data,
                                    changes: [{ property: 'start', oldValue: oldOverlayData.start, newValue: overlay.data.start }]
                                });
                            }
                        });
                        ts.addEventListener('change', function(evt) {
                            if(manualInputMode){
                                overlay.data.start = parseFloat(evt.target.value);
                                overlay.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = overlay.data.start;
                                FrameTrail.module('OverlaysController').stackTimelineView();
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'OverlayChange',
                                    overlay: overlay.data,
                                    changes: [{ property: 'start', oldValue: oldOverlayData.start, newValue: overlay.data.start }]
                                });
                            }
                        });
                    }());

                    (function() {
                        var te = controlsContainer.querySelector('#TimeEnd');
                        te.setAttribute('max', FrameTrail.module('HypervideoModel').duration);
                        te.parentElement.setAttribute('data-input-id', te.id);
                        te.addEventListener('input', function(evt) {
                            if(manualInputMode){
                                overlay.data.end = parseFloat(this.value);
                                overlay.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = overlay.data.end;
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'OverlayChange',
                                    overlay: overlay.data,
                                    changes: [{ property: 'end', oldValue: oldOverlayData.end, newValue: overlay.data.end }]
                                });
                            }
                        });
                        te.addEventListener('change', function(evt) {
                            if(manualInputMode){
                                overlay.data.end = parseFloat(evt.target.value);
                                overlay.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = overlay.data.end;
                                FrameTrail.module('OverlaysController').stackTimelineView();
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'OverlayChange',
                                    overlay: overlay.data,
                                    changes: [{ property: 'end', oldValue: oldOverlayData.end, newValue: overlay.data.end }]
                                });
                            }
                        });
                    }());

                    // Add undo support for time spinners
                    var timeBeforeEdit = {};
                    ['#TimeStart', '#TimeEnd'].forEach(function(sel) {
                        var el = controlsContainer.querySelector(sel);
                        el.addEventListener('focus', function() {
                            timeBeforeEdit = {
                                start: overlay.data.start,
                                end: overlay.data.end
                            };
                        });
                        el.addEventListener('blur', function() {
                            if (timeBeforeEdit.start !== overlay.data.start ||
                                timeBeforeEdit.end !== overlay.data.end) {
                                (function(overlayId, oldTime, newTime, labels) {
                                    var findOverlay = function() {
                                        var overlays = FrameTrail.module('HypervideoModel').overlays;
                                        for (var i = 0; i < overlays.length; i++) {
                                            if (overlays[i].data.created === overlayId) {
                                                return overlays[i];
                                            }
                                        }
                                        return null;
                                    };
                                    FrameTrail.module('UndoManager').register({
                                        category: 'overlays',
                                        description: labels['SidebarOverlays'] + ' Time',
                                        undo: function() {
                                            var o = findOverlay();
                                            if (!o) return;
                                            o.data.start = oldTime.start;
                                            o.data.end = oldTime.end;
                                            o.updateTimelineElement();
                                            FrameTrail.module('OverlaysController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                        },
                                        redo: function() {
                                            var o = findOverlay();
                                            if (!o) return;
                                            o.data.start = newTime.start;
                                            o.data.end = newTime.end;
                                            o.updateTimelineElement();
                                            FrameTrail.module('OverlaysController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                        }
                                    });
                                })(overlay.data.created, 
                                   JSON.parse(JSON.stringify(timeBeforeEdit)), 
                                   { start: overlay.data.start, end: overlay.data.end }, 
                                   self.labels);
                            }
                        });
                    });

                    // Position inputs edit the box at the playhead: the position, or the
                    // keyframe at the playhead (clamped to the span) when the box moves
                    // (see Overlay.setRect / editTime)
                    function bindPositionInput(selector, prop, inputId) {
                        var elem = controlsContainer.querySelector(selector);
                        elem.parentElement.setAttribute('data-input-id', inputId);
                        var applyInput = function(value) {
                            var oldValue = overlay.getRectAt(overlay.editTime())[prop],
                                rect = overlay.getRectAt(overlay.editTime());
                            rect[prop] = parseFloat(value);
                            if (isNaN(rect[prop])) { return; }
                            overlay.setRect(rect);
                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                            FrameTrail.triggerEvent('userAction', {
                                action: 'OverlayChange',
                                overlay: overlay.data,
                                changes: [{ property: 'position.' + prop, oldValue: oldValue, newValue: rect[prop] }]
                            });
                        };
                        elem.addEventListener('input', function(evt) {
                            if (manualInputMode) { applyInput(this.value); }
                        });
                        elem.addEventListener('change', function(evt) {
                            if (manualInputMode) {
                                applyInput(evt.target.value);
                                FrameTrail.module('OverlaysController').refreshMotionControls(overlay);
                            }
                        });
                    }

                    oldOverlayData = Object.assign({}, overlay.data);
                    bindPositionInput('.positionTop',    'top',    'PositionTop');
                    bindPositionInput('.positionLeft',   'left',   'PositionLeft');
                    bindPositionInput('.positionWidth',  'width',  'PositionWidth');
                    bindPositionInput('.positionHeight', 'height', 'PositionHeight');
                    bindPositionInput('.positionRotation', 'rotation', 'PositionRotation');

                    // Add undo support for position spinners
                    var positionStateBefore = null;
                    ['.positionTop', '.positionLeft', '.positionWidth', '.positionHeight', '.positionRotation'].forEach(function(sel) {
                        var el = controlsContainer.querySelector(sel);
                        el.addEventListener('focus', function() {
                            positionStateBefore = overlay.snapshotState(['position', 'rotation', 'keyframes']);
                        });
                        el.addEventListener('blur', function() {
                            if (!positionStateBefore) { return; }
                            FrameTrail.module('OverlaysController').registerStateUndo(
                                overlay,
                                self.labels['SidebarOverlays'] + ' Position',
                                positionStateBefore,
                                overlay.snapshotState(['position', 'rotation', 'keyframes'])
                            );
                            positionStateBefore = null;
                        });
                    });

                    // With box motion the inputs show the box at the playhead
                    if (overlay.hasKeyframes()) {
                        var rectNow = overlay.getRectAt(overlay.editTime());
                        controlsContainer.querySelector('.positionTop').value      = rectNow.top;
                        controlsContainer.querySelector('.positionLeft').value     = rectNow.left;
                        controlsContainer.querySelector('.positionWidth').value    = rectNow.width;
                        controlsContainer.querySelector('.positionHeight').value   = rectNow.height;
                        controlsContainer.querySelector('.positionRotation').value = Math.round(rectNow.rotation * 1000) / 1000;
                    }

                    if (Array.isArray(overlay.data.attributes) && overlay.data.attributes.length < 1) {
                        overlay.data.attributes = {};
                    }

                    // Helper to sync appearance UI controls from current data
                    var syncAppearanceUI = function(a) {
                        var range = controlsContainer.querySelector('.opacityRange');
                        if (!range || !range.isConnected) return;
                        range.value = (a.opacity != null) ? a.opacity : 1;
                    };

                    // --- Opacity Range ---
                    var opacityBeforeChange = (overlay.data.attributes.opacity != null) ? overlay.data.attributes.opacity : 1;
                    controlsContainer.querySelector('.opacityRange').addEventListener('focus', function() {
                        opacityBeforeChange = (overlay.data.attributes.opacity != null) ? overlay.data.attributes.opacity : 1;
                    });
                    controlsContainer.querySelector('.opacityRange').addEventListener('input', function() {
                        overlay.data.attributes.opacity = parseFloat(this.value);
                        overlay.updateOverlayElement();
                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                    });
                    controlsContainer.querySelector('.opacityRange').addEventListener('change', function() {
                        var newOpacity = parseFloat(this.value);
                        if (opacityBeforeChange !== newOpacity) {
                            (function(overlayId, oldOpacity, newOp, labels) {
                                var findOverlay = function() {
                                    var overlays = FrameTrail.module('HypervideoModel').overlays;
                                    for (var i = 0; i < overlays.length; i++) {
                                        if (overlays[i].data.created === overlayId) return overlays[i];
                                    }
                                    return null;
                                };
                                FrameTrail.module('UndoManager').register({
                                    category: 'overlays',
                                    description: labels['SidebarOverlays'] + ' ' + labels['SettingsOpacity'],
                                    undo: function() {
                                        var o = findOverlay();
                                        if (!o) return;
                                        o.data.attributes.opacity = oldOpacity;
                                        o.updateOverlayElement();
                                        syncAppearanceUI(o.data.attributes);
                                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                    },
                                    redo: function() {
                                        var o = findOverlay();
                                        if (!o) return;
                                        o.data.attributes.opacity = newOp;
                                        o.updateOverlayElement();
                                        syncAppearanceUI(o.data.attributes);
                                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                    }
                                });
                            })(overlay.data.created, opacityBeforeChange, newOpacity, self.labels);
                        }
                        opacityBeforeChange = newOpacity;
                    });

                    // --- Arrange (Stacking Order) Buttons ---
                    controlsContainer.querySelectorAll('.arrangeButton').forEach(function(btn) {
                        btn.addEventListener('click', function() {
                            FrameTrail.module('OverlaysController').arrangeOverlay(overlay, btn.dataset.arrange);
                        });
                    });

                    // --- Align Buttons ---
                    controlsContainer.querySelectorAll('.alignButton').forEach(function(btn) {
                        btn.addEventListener('click', function() {

                            var before = overlay.snapshotState(['position', 'rotation', 'keyframes']),
                                rect   = overlay.getRectAt(overlay.editTime());

                            switch (btn.dataset.align) {
                                case 'left':    rect.left = 0;                       break;
                                case 'centerH': rect.left = (100 - rect.width) / 2;  break;
                                case 'right':   rect.left = 100 - rect.width;        break;
                                case 'top':     rect.top  = 0;                       break;
                                case 'middleV': rect.top  = (100 - rect.height) / 2; break;
                                case 'bottom':  rect.top  = 100 - rect.height;       break;
                            }

                            overlay.setRect(rect);

                            controlsContainer.querySelector('.positionTop').value  = rect.top;
                            controlsContainer.querySelector('.positionLeft').value = rect.left;

                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                            FrameTrail.module('OverlaysController').registerStateUndo(
                                overlay,
                                self.labels['SidebarOverlays'] + ' ' + self.labels['SettingsAlign'],
                                before,
                                overlay.snapshotState(['position', 'rotation', 'keyframes'])
                            );
                            FrameTrail.module('OverlaysController').refreshMotionControls(overlay);

                        });
                    });

                    // --- Fit to media: the box takes the shape of its image, video or player ---
                    var fitMediaButton = controlsContainer.querySelector('.fitMediaButton');
                    if (fitMediaButton) {
                        fitMediaButton.addEventListener('click', function() {
                            overlay.readMediaRatio(function(ratio) {
                                if (!ratio) { return; }
                                var before = overlay.snapshotState(['position', 'rotation', 'keyframes']);
                                if (!overlay.fitToRatio(ratio, 'center')) { return; }
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                FrameTrail.module('OverlaysController').registerStateUndo(
                                    overlay,
                                    self.labels['SidebarOverlays'] + ' ' + self.labels['SettingsFitToMedia'],
                                    before,
                                    overlay.snapshotState(['position', 'rotation', 'keyframes'])
                                );
                                FrameTrail.module('OverlaysController').refreshMotionControls(overlay);
                            });
                        });
                    }

                    // --- Hover Effect Controls ---
                    // Border and background while hovered: colour pickers, None for no border / background (empty)
                    var hoverColorPicker = function(propertyName, labelKey, fallback) {
                        var hoverBeforeChange = null,
                            write = function(color) {
                                if (!overlay.data.attributes.hoverStyle) { return false; }
                                if (!hoverBeforeChange) { hoverBeforeChange = JSON.parse(JSON.stringify(overlay.data.attributes.hoverStyle)); }
                                overlay.data.attributes.hoverStyle[propertyName] = color || '';
                                overlay.updateHoverStyle();
                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                return true;
                            };
                        return FrameTrail.module('ColorPicker').create({
                            value:    (overlay.data.attributes.hoverStyle && overlay.data.attributes.hoverStyle[propertyName]) || null,
                            fallback: fallback,
                            none:     true,
                            label:    self.labels[labelKey],
                            onInput:  write,
                            onChange: function(color) {
                                if (!write(color)) { return; }
                                registerHoverUndo(hoverBeforeChange, overlay.data.attributes.hoverStyle);
                                hoverBeforeChange = null;
                            }
                        });
                    };
                    var hoverBorderPicker     = hoverColorPicker('borderColor', 'SettingsHoverBorder', '#ffffff'),
                        hoverBackgroundPicker = hoverColorPicker('backgroundColor', 'SettingsHoverBackground', '#000000');
                    controlsContainer.querySelector('.hoverBorderColumn').appendChild(hoverBorderPicker);
                    controlsContainer.querySelector('.hoverBackgroundColumn').appendChild(hoverBackgroundPicker);

                    var hoverControls = controlsContainer.querySelectorAll('.hoverStyleControl');
                    var setHoverControlsVisible = function(visible) {
                        hoverControls.forEach(function(c) { c.style.display = visible ? '' : 'none'; });
                    };
                    setHoverControlsVisible(!!overlay.data.attributes.hoverStyle);

                    var registerHoverUndo = function(oldHoverStyle, newHoverStyle) {
                        (function(overlayId, capturedOld, capturedNew, labels) {
                            var findOverlay = function() {
                                var overlays = FrameTrail.module('HypervideoModel').overlays;
                                for (var i = 0; i < overlays.length; i++) {
                                    if (overlays[i].data.created === overlayId) return overlays[i];
                                }
                                return null;
                            };
                            FrameTrail.module('UndoManager').register({
                                category: 'overlays',
                                description: labels['SidebarOverlays'] + ' ' + labels['SettingsHoverEffect'],
                                undo: function() {
                                    var o = findOverlay();
                                    if (!o) return;
                                    if (capturedOld) {
                                        o.data.attributes.hoverStyle = JSON.parse(JSON.stringify(capturedOld));
                                    } else {
                                        delete o.data.attributes.hoverStyle;
                                    }
                                    o.updateHoverStyle();
                                    FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                },
                                redo: function() {
                                    var o = findOverlay();
                                    if (!o) return;
                                    if (capturedNew) {
                                        o.data.attributes.hoverStyle = JSON.parse(JSON.stringify(capturedNew));
                                    } else {
                                        delete o.data.attributes.hoverStyle;
                                    }
                                    o.updateHoverStyle();
                                    FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                }
                            });
                        })(overlay.data.created,
                           oldHoverStyle ? JSON.parse(JSON.stringify(oldHoverStyle)) : null,
                           newHoverStyle ? JSON.parse(JSON.stringify(newHoverStyle)) : null,
                           self.labels);
                    };

                    controlsContainer.querySelector('.hoverStyleCheckbox').addEventListener('change', function() {
                        var oldHoverStyle = overlay.data.attributes.hoverStyle || null;
                        if (this.checked) {
                            overlay.data.attributes.hoverStyle = {
                                opacity: parseFloat(controlsContainer.querySelector('.hoverOpacityRange').value),
                                scale: parseFloat(controlsContainer.querySelector('.hoverScaleRange').value),
                                borderColor: '',
                                backgroundColor: ''
                            };
                        } else {
                            delete overlay.data.attributes.hoverStyle;
                        }
                        setHoverControlsVisible(this.checked);
                        hoverBorderPicker.setValue(null);
                        hoverBackgroundPicker.setValue(null);
                        overlay.updateHoverStyle();
                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                        registerHoverUndo(oldHoverStyle, overlay.data.attributes.hoverStyle || null);
                    });

                    var bindHoverControl = function(selector, propertyName, parseValue) {
                        var el = controlsContainer.querySelector(selector);
                        var hoverBeforeChange = null;
                        el.addEventListener('focus', function() {
                            hoverBeforeChange = overlay.data.attributes.hoverStyle
                                ? JSON.parse(JSON.stringify(overlay.data.attributes.hoverStyle))
                                : null;
                        });
                        el.addEventListener('input', function() {
                            if (!overlay.data.attributes.hoverStyle) return;
                            overlay.data.attributes.hoverStyle[propertyName] = parseValue(this.value);
                            overlay.updateHoverStyle();
                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                        });
                        el.addEventListener('change', function() {
                            if (!overlay.data.attributes.hoverStyle) return;
                            overlay.data.attributes.hoverStyle[propertyName] = parseValue(this.value);
                            overlay.updateHoverStyle();
                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                            registerHoverUndo(hoverBeforeChange, overlay.data.attributes.hoverStyle);
                            hoverBeforeChange = JSON.parse(JSON.stringify(overlay.data.attributes.hoverStyle));
                        });
                    };

                    bindHoverControl('.hoverOpacityRange', 'opacity', parseFloat);
                    bindHoverControl('.hoverScaleRange', 'scale', parseFloat);

                    controlsContainer.querySelector('.deleteOverlay').addEventListener('click', function(){

                        FrameTrail.module('OverlaysController').deleteOverlay(overlay);

                    });

                    // Init CodeMirror 6 editors for Actions / Events
                    var CM6 = window.FrameTrailCM6;
                    var codeTextareas = controlsContainer.querySelectorAll('.codeTextarea');

                    for (var i=0; i<codeTextareas.length; i++) {
                        (function(textarea) {
                            var eventName = textarea.dataset.eventname;
                            var eventCodeBeforeEdit = null;
                            var eventCodeChanged = false;

                            var cm6Wrapper = document.createElement('div');
                            cm6Wrapper.className = 'cm6-wrapper';
                            cm6Wrapper.style.height = 'calc(100% - 80px)';
                            textarea.insertAdjacentElement('afterend', cm6Wrapper);
                            textarea.style.display = 'none';

                            var overlayEventEditor = new CM6.EditorView({
                                state: CM6.EditorState.create({
                                    doc: textarea.value,
                                    extensions: [
                                        CM6.oneDark,
                                        CM6.lineNumbers(),
                                        CM6.highlightActiveLine(),
                                        CM6.highlightActiveLineGutter(),
                                        CM6.drawSelection(),
                                        CM6.history(),
                                        CM6.keymap.of([].concat(CM6.defaultKeymap, CM6.historyKeymap)),
                                        CM6.EditorView.lineWrapping,
                                        CM6.StreamLanguage.define(CM6.legacyModes.javascript),
                                        window.FrameTrailCM6Linters.js,
                                        CM6.lintGutter(),
                                        CM6.EditorView.domEventHandlers({
                                            focus: function() {
                                                eventCodeBeforeEdit = overlay.data.events[eventName] || '';
                                                eventCodeChanged = false;
                                            },
                                            blur: function(evt, view) {
                                                var newValue = view.state.doc.toString();
                                                if (eventCodeChanged && eventCodeBeforeEdit !== newValue) {
                                                    (function(overlayId, evtName, oldCode, newCode, labels) {
                                                        var findOverlay = function() {
                                                            var overlays = FrameTrail.module('HypervideoModel').overlays;
                                                            for (var j = 0; j < overlays.length; j++) {
                                                                if (overlays[j].data.created === overlayId) { return overlays[j]; }
                                                            }
                                                            return null;
                                                        };
                                                        FrameTrail.module('UndoManager').register({
                                                            category: 'overlays',
                                                            description: labels['SidebarOverlays'] + ' ' + labels['SettingsActions'],
                                                            undo: function() {
                                                                var o = findOverlay();
                                                                if (!o) return;
                                                                o.data.events[evtName] = oldCode;
                                                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                                            },
                                                            redo: function() {
                                                                var o = findOverlay();
                                                                if (!o) return;
                                                                o.data.events[evtName] = newCode;
                                                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                                            }
                                                        });
                                                    })(overlay.data.created, eventName, eventCodeBeforeEdit, newValue, self.labels);
                                                }
                                                eventCodeBeforeEdit = null;
                                                eventCodeChanged = false;
                                            }
                                        }),
                                        CM6.EditorView.updateListener.of(function(update) {
                                            if (!update.docChanged) { return; }
                                            var newValue = update.state.doc.toString();
                                            overlay.data.events[eventName] = newValue;
                                            eventCodeChanged = true;
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                        })
                                    ]
                                }),
                                parent: cm6Wrapper
                            });
                            cm6Wrapper._cm6view = overlayEventEditor;

                            var HypervideoFormBuilder = FrameTrail.module('HypervideoFormBuilder');
                            if (HypervideoFormBuilder) {
                                cm6Wrapper.insertAdjacentElement('beforebegin', HypervideoFormBuilder.renderActionPresetPicker(function() {
                                    return cm6Wrapper._cm6view;
                                }));
                            }
                        })(codeTextareas[i]);
                    }

                    controlsContainer.querySelectorAll('.executeActionCode').forEach(function(btn) {
                        btn.addEventListener('click', function(evt) {
                            var cmWrapper = evt.currentTarget.parentElement.querySelector('.cm6-wrapper');
                            var code;
                            if (cmWrapper && cmWrapper._cm6view) {
                                code = cmWrapper._cm6view.state.doc.toString();
                            } else {
                                var ta = evt.currentTarget.parentElement.querySelector('textarea');
                                code = ta ? ta.value : '';
                            }
                            try {
                                var testRun = new Function('FrameTrail', 'hypervideo', code);
                                    testRun.call(overlay, FrameTrail, FrameTrail.module('HypervideoController'));
                            } catch (exception) {
                                alert('Code contains errors: '+ exception.message);
                            }
                        });
                    });


                    var PropertiesControlsInterface = {

                        controlsContainer: controlsContainer,

                        changeStart:  function(val) {
                            manualInputMode = false;
                            controlsContainer.querySelector('#TimeStart').value = val;
                            manualInputMode = true;
                        },

                        changeEnd: function(val) {
                            manualInputMode = false;
                            controlsContainer.querySelector('#TimeEnd').value = val;
                            manualInputMode = true;
                        },

                        changeDimensions: function(val) {
                            manualInputMode = false;
                            controlsContainer.querySelector('.positionTop').value = val.top;
                            controlsContainer.querySelector('.positionLeft').value = val.left;
                            controlsContainer.querySelector('.positionWidth').value = val.width;
                            controlsContainer.querySelector('.positionHeight').value = val.height;
                            if (val.rotation !== undefined) {
                                controlsContainer.querySelector('.positionRotation').value = val.rotation;
                            }
                            manualInputMode = true;
                        }

                    }




                    return PropertiesControlsInterface;

                },

                /**
                 * When an {{#crossLink "Annotation/gotInFocus:method"}}Annotation got into Focus{{/crossLink}}, its properties and some additional controls attributes
                 * should be shown in the right window of the player.
                 *
                 * I provide a basic method, which can be extended by my sub-types.
                 *
                 * I render properities controls for the UI for the annotations's following attributes:
                 *
                 * * annotation.data.start
                 * * annotation.data.end
                 *
                 * __Why__ is this function a method of Resource and not Annotation? --> Because there is only one type of Annotation, but this can hold in its resourceData attribute different types of Resources.
                 * And because the properties controls can depend on resourceData, the method is placed here and in the sub-types of Resource.
                 *
                 * @method renderBasicTimeControls
                 * @param {Annotation} annotation
                 * @return &#123; controlsContainer: HTMLElement, changeStart: Function, changeEnd: Function &#125;
                 */
                renderBasicTimeControls: function(annotation) {

                    var self = this,
                        manualInputMode   = true;

                    var controlsContainer = document.createElement('div');
                    controlsContainer.className = 'controlsWrapper';

                    var _dtcw = document.createElement('div');
                    _dtcw.innerHTML = '<div class="timeControls">'
                                            + '    <div class="propertiesTypeIcon" data-type="' + FrameTrailMarkup.escapeAttribute(annotation.data.type) + '"><span class="icon-doc-inv"></span></div>'
                                            + '    <label for="TimeStart">'+ this.labels['SettingsTimeStart'] +'</label>'
                                            + '    <input id="TimeStart" type="number" min="0" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(annotation.data.start) + '">'
                                            + '    <label for="TimeEnd">'+ this.labels['SettingsTimeEnd'] +'</label>'
                                            + '    <input id="TimeEnd" type="number" min="0" step="0.1" value="' + FrameTrailMarkup.escapeAttribute(annotation.data.end) + '">'
                                            + this.renderPauseAtStartSwitch(annotation)
                                            + this.renderShownWhenButton(annotation)
                                            + '    <button class="deleteAnnotation" aria-label="'+ this.labels['GenericDelete'] +'" data-tooltip-bottom-right="'+ this.labels['GenericDelete'] +'"><span class="icon-trash"></span></button>'
                                            + '</div>';
                    var defaultControls = _dtcw.firstElementChild;

                    var thumbContainer = document.createElement('div');
                    thumbContainer.className = 'previewThumbContainer';
                    thumbContainer.appendChild(annotation.resourceItem.renderThumb());

                    // The time controls and, always in view, the tags, beside the thumbnail.
                    var header = document.createElement('div');
                    header.className = 'annotationPropertiesHeader';
                    header.innerHTML = '<div class="annotationPropertiesMain">'
                                     + '    <div class="annotationTags"><label>'+ this.labels['GenericTags'] +'</label></div>'
                                     + '</div>';
                    header.firstElementChild.prepend(defaultControls);
                    header.appendChild(thumbContainer);

                    // Where the annotation is shown, and the options of its type (see initTabs).
                    var annotationOptions = document.createElement('div');
                    annotationOptions.className = 'annotationOptionsWrapper';
                    annotationOptions.innerHTML = '<div class="annotationOptionsTabs">'
                                            + '    <ul>'
                                            + '        <li><a href="#AnnotationDisplay">'+ this.labels['GenericDisplay'] +'</a></li>'
                                            + '        <li><a href="#AnnotationOptions">'+ this.labels['GenericOptions'] +'</a></li>'
                                            + '    </ul>'
                                            + '    <div id="AnnotationDisplay"></div>'
                                            + '    <div id="AnnotationOptions"></div>'
                                            + '</div>';

                    controlsContainer.classList.add('annotationControls');
                    controlsContainer.appendChild(header);
                    controlsContainer.appendChild(annotationOptions);

                    // Display

                    var ViewLayout = FrameTrail.module('ViewLayout'),
                        display    = ViewLayout ? ViewLayout.renderAnnotationDisplay(annotation) : null;

                    if (display) {
                        annotationOptions.querySelector('#AnnotationDisplay').appendChild(display.element);
                    }

                    // Tags

                    var tagPicker = null;

                    (function(annotationId) {

                        // Undo may run when this panel shows another annotation, or none.
                        function findAnnotation() {
                            var annotations = FrameTrail.module('HypervideoModel').annotations;
                            for (var i = 0; i < annotations.length; i++) {
                                if (annotations[i].data.created === annotationId) {
                                    return annotations[i];
                                }
                            }
                            return null;
                        }

                        function changed() {
                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                            FrameTrail.module('ViewLayout').updateManagedContent();
                            FrameTrail.module('ViewLayout').updateContentInContentViews();
                            if (tagPicker && tagPicker.element.isConnected) { tagPicker.refresh(); }
                            if (display && display.element.isConnected) { display.refresh(); }
                            syncRelation();
                        }

                        // A tag put back by undo goes where it was: the order of a group's values counts (tagRelation)
                        function setTag(target, tag, on, position) {
                            if (!target) return;
                            if (!Array.isArray(target.data.tags)) { target.data.tags = []; }
                            var at = target.data.tags.indexOf(tag);
                            if (on && at === -1) {
                                if (typeof position === 'number' && position >= 0 && position <= target.data.tags.length) {
                                    target.data.tags.splice(position, 0, tag);
                                } else {
                                    target.data.tags.push(tag);
                                }
                            }
                            if (!on && at !== -1) { target.data.tags.splice(at, 1); }
                            // Its row in the list of annotations (the annotations edit mode) shows its tags
                            var AnnotationsList = FrameTrail.module('AnnotationsList');
                            if (AnnotationsList) { AnnotationsList.updateRow(target); }
                            // The timeline's tag filter may let it through now, or leave it out
                            var TimelineController = FrameTrail.module('TimelineController');
                            if (TimelineController && TimelineController.tagsChanged) { TimelineController.tagsChanged(); }
                            if (target === annotation) { changed(); } else {
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.module('ViewLayout').updateContentInContentViews();
                            }
                        }

                        // One undo step for each tag added or removed.
                        function changeTag(tag, on) {
                            var position = (annotation.data.tags || []).indexOf(tag);
                            setTag(annotation, tag, on);
                            FrameTrail.module('UndoManager').register({
                                category: 'annotations',
                                description: self.labels['SidebarMyAnnotations'] + ' Tag',
                                undo: function() { setTag(findAnnotation(), tag, !on, on ? undefined : position); },
                                redo: function() { setTag(findAnnotation(), tag, on); }
                            });
                        }

                        // How two or more values of one group relate (tagRelation): shown only where it has such values
                        var relation = document.createElement('div');
                        relation.className = 'annotationTagRelation';
                        relation.innerHTML = '<label>' + self.labels['TagRelation'] + '</label>'
                                           + '<div class="custom-select"><select aria-label="' + FrameTrailMarkup.escapeAttribute(self.labels['TagRelation']) + '">'
                                           + '<option value="">' + self.labels['TagRelationAtOnce'] + '</option>'
                                           + '<option value="evolving">' + self.labels['TagRelationEvolving'] + '</option>'
                                           + '<option value="contrasting">' + self.labels['TagRelationContrasting'] + '</option>'
                                           + '</select></div>';
                        var relationSelect = relation.querySelector('select');

                        function syncRelation() {
                            var TagModel = FrameTrail.module('TagModel'),
                                places   = TagModel ? TagModel.getScheme().tags : {},
                                perRow   = Object.create(null),
                                several  = (annotation.data.tags || []).some(function(tag) {
                                    var place = places[tag];
                                    if (!place || place.level === 0) return false;
                                    perRow[place.row] = (perRow[place.row] || 0) + 1;
                                    return perRow[place.row] > 1;
                                });
                            relation.hidden = !several;
                            relationSelect.value = (annotation.data.tagRelation === 'evolving' || annotation.data.tagRelation === 'contrasting') ? annotation.data.tagRelation : '';
                        }

                        function setRelation(target, value) {
                            if (!target) return;
                            target.data.tagRelation = value || null;
                            if (target === annotation) { changed(); } else {
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.module('ViewLayout').updateContentInContentViews();
                            }
                        }

                        relationSelect.addEventListener('change', function() {
                            var before = annotation.data.tagRelation || null,
                                after  = relationSelect.value || null;
                            setRelation(annotation, after);
                            FrameTrail.module('UndoManager').register({
                                category: 'annotations',
                                description: self.labels['SidebarMyAnnotations'] + ' ' + self.labels['TagRelation'],
                                undo: function() { setRelation(findAnnotation(), before); },
                                redo: function() { setRelation(findAnnotation(), after); }
                            });
                        });

                        if (!FrameTrail.module('TagPicker')) return;

                        tagPicker = FrameTrail.module('TagPicker').create({
                            selected: function() { return annotation.data.tags || []; },
                            onAdd:    function(tag) { changeTag(tag, true); },
                            onRemove: function(tag) { changeTag(tag, false); }
                        });
                        header.querySelector('.annotationTags').appendChild(tagPicker.element);
                        header.querySelector('.annotationTags').appendChild(relation);
                        syncRelation();

                    })(annotation.data.created);

                    this.initPauseAtStartSwitch(controlsContainer, annotation);
                    this.initShownWhenButton(controlsContainer, annotation);

                    // Timing

                    var oldAnnotationData;

                    (function() {
                        var ts = controlsContainer.querySelector('#TimeStart');
                        ts.setAttribute('max', FrameTrail.module('HypervideoModel').duration);
                        ts.parentElement.setAttribute('data-input-id', ts.id);
                        oldAnnotationData = Object.assign({}, annotation.data);
                        ts.addEventListener('input', function(evt) {
                            if(manualInputMode){
                                annotation.data.start = parseFloat(this.value);
                                annotation.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = annotation.data.start;
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: annotation.data,
                                    changes: [{ property: 'start', oldValue: oldAnnotationData.start, newValue: annotation.data.start }]
                                });
                            }
                        });
                        ts.addEventListener('change', function(evt) {
                            if(manualInputMode){
                                annotation.data.start = parseFloat(evt.target.value);
                                annotation.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = annotation.data.start;
                                FrameTrail.module('AnnotationsController').stackTimelineView();
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: annotation.data,
                                    changes: [{ property: 'start', oldValue: oldAnnotationData.start, newValue: annotation.data.start }]
                                });
                            }
                        });
                    }());

                    (function() {
                        var te = controlsContainer.querySelector('#TimeEnd');
                        te.setAttribute('max', FrameTrail.module('HypervideoModel').duration);
                        te.parentElement.setAttribute('data-input-id', te.id);
                        te.addEventListener('input', function(evt) {
                            if(manualInputMode){
                                annotation.data.end = parseFloat(this.value);
                                annotation.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = annotation.data.end;
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: annotation.data,
                                    changes: [{ property: 'end', oldValue: oldAnnotationData.end, newValue: annotation.data.end }]
                                });
                            }
                        });
                        te.addEventListener('change', function(evt) {
                            if(manualInputMode){
                                annotation.data.end = parseFloat(evt.target.value);
                                annotation.updateTimelineElement();
                                FrameTrail.module('HypervideoController').currentTime = annotation.data.end;
                                FrameTrail.module('AnnotationsController').stackTimelineView();
                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: annotation.data,
                                    changes: [{ property: 'end', oldValue: oldAnnotationData.end, newValue: annotation.data.end }]
                                });
                            }
                        });
                    }());

                    // Add undo support for annotation time spinners
                    var annotationTimeBeforeEdit = {};
                    ['#TimeStart', '#TimeEnd'].forEach(function(sel) {
                        var el = controlsContainer.querySelector(sel);
                        el.addEventListener('focus', function() {
                            annotationTimeBeforeEdit = {
                                start: annotation.data.start,
                                end: annotation.data.end
                            };
                        });
                        el.addEventListener('blur', function() {
                            if (annotationTimeBeforeEdit.start !== annotation.data.start ||
                                annotationTimeBeforeEdit.end !== annotation.data.end) {
                                (function(annotationId, oldTime, newTime, labels) {
                                    var findAnnotation = function() {
                                        var annotations = FrameTrail.module('HypervideoModel').annotations;
                                        for (var i = 0; i < annotations.length; i++) {
                                            if (annotations[i].data.created === annotationId) {
                                                return annotations[i];
                                            }
                                        }
                                        return null;
                                    };
                                    FrameTrail.module('UndoManager').register({
                                        category: 'annotations',
                                        description: labels['SidebarMyAnnotations'] + ' Time',
                                        undo: function() {
                                            var a = findAnnotation();
                                            if (!a) return;
                                            a.data.start = oldTime.start;
                                            a.data.end = oldTime.end;
                                            a.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        },
                                        redo: function() {
                                            var a = findAnnotation();
                                            if (!a) return;
                                            a.data.start = newTime.start;
                                            a.data.end = newTime.end;
                                            a.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        }
                                    });
                                })(annotation.data.created,
                                   JSON.parse(JSON.stringify(annotationTimeBeforeEdit)),
                                   { start: annotation.data.start, end: annotation.data.end },
                                   self.labels);
                            }
                        });
                    });

                    controlsContainer.querySelector('.deleteAnnotation').addEventListener('click', function(){

                        FrameTrail.module('AnnotationsController').deleteAnnotation(annotation);

                    });

                    var PropertiesControlsInterface = {

                        controlsContainer: controlsContainer,

                        changeStart:  function(val) {
                            manualInputMode = false;
                            controlsContainer.querySelector('#TimeStart').value = val;
                            manualInputMode = true;
                        },

                        changeEnd: function(val) {
                            manualInputMode = false;
                            controlsContainer.querySelector('#TimeEnd').value = val;
                            manualInputMode = true;
                        },

                        // The tabs, once the type has added its options: Options only when there are any. They
                        // open on the tab last chosen for the annotation, else on its options.
                        initTabs: function() {
                            var tabs    = controlsContainer.querySelector('.annotationOptionsTabs'),
                                options = tabs.querySelector('#AnnotationOptions'),
                                names   = ['display', 'options'];
                            if (!options.children.length) {
                                tabs.querySelector('a[href="#AnnotationOptions"]').parentElement.remove();
                                options.remove();
                                names = ['display'];
                            }
                            var active = names.indexOf(annotation._lastPropertiesTab);
                            FTTabs(tabs, {
                                heightStyle: 'fill',
                                active: (active === -1) ? names.length - 1 : active,
                                activate: function(event, ui) {
                                    annotation._lastPropertiesTab = names[FTTabs(tabs, 'option', 'active')];
                                    if (display && ui.newPanel.id === 'AnnotationDisplay') { display.refresh(); }
                                    var cm6Wrapper = ui.newPanel.querySelector('.cm6-wrapper');
                                    if (cm6Wrapper && cm6Wrapper._cm6view) { cm6Wrapper._cm6view.requestMeasure(); }
                                }
                            });
                        }

                    }




                    return PropertiesControlsInterface;

                },

                /**
                 * I hold the icon class for this resource type.
                 * Subtypes should override this.
                 * @attribute iconClass
                 * @type String
                 */
                iconClass: 'icon-doc',

                /**
                 * I say whether a new overlay or annotation of this type pauses the video at its
                 * start (frametrail:pause) unless its maker says otherwise. Subtypes that ask
                 * something of the viewer (Quiz, Hotspot) override this.
                 * @attribute pauseByDefault
                 * @type Boolean
                 */
                pauseByDefault: false,

                /**
                 * I say whether items of this type exist only as overlays (Hotspot, Cursor, Counter, Chart): no
                 * annotation is made of them, so a content view's type filter does not offer them.
                 * @attribute overlayOnly
                 * @type Boolean
                 */
                overlayOnly: false,

                /**
                 * I return a display label for timeline elements.
                 * Subtypes can override for custom behavior.
                 * @method getDisplayLabel
                 * @return String
                 */
                getDisplayLabel: function() {
                    return this.resourceData.name || this.resourceData.type || '';
                },

                /**
                 * I return the URL of a resource file (RouteNavigation.getResourceURL) for the src or poster of an
                 * img, video, audio or source element: "" when it is not one a browser shows as media (file: is
                 * kept for project files opened from disk). Not escaped for markup.
                 * @method mediaURL
                 * @param {String} src
                 * @return {String}
                 */
                mediaURL: function(src) {
                    return FrameTrailMarkup.mediaURL(FrameTrail.module('RouteNavigation').getResourceURL(src));
                },

                /**
                 * I return my text as HTML: attributes.text of text, html and entity items
                 * is stored HTML-escaped ("&lt;p&gt;…"). Decoded in a textarea, whose
                 * content is never parsed as markup, so a text stored unescaped comes back
                 * as it is.
                 * @method getTextHTML
                 * @return {String}
                 */
                getTextHTML: function() {

                    var unescapeHelper = document.createElement('textarea');
                    unescapeHelper.innerHTML = this.resourceData.attributes.text || '';
                    return unescapeHelper.value;

                },

                /**
                 * I store HTML as my text (HTML-escaped, see getTextHTML).
                 * @method setTextHTML
                 * @param {String} html
                 */
                setTextHTML: function(html) {

                    var escapeHelper = document.createElement('div');
                    escapeHelper.appendChild(document.createTextNode(html));
                    this.resourceData.attributes.text = escapeHelper.innerHTML;

                },

                /**
                 * I show an annotation's changed text (HTML) wherever the annotation is shown, after its text
                 * was edited in its properties: in the views (a thumbnail shows it as its text preview; the details
                 * of a top or bottom view and a large view show the annotation in full, where only the text
                 * itself changes and title, shape and license line stay) and in the thumbnail of its
                 * properties, while they are still the ones shown. Its bar's preview is drawn by
                 * Annotation.updateLabel(). What a place does not have is passed over: a large view has no
                 * thumbnail, and the properties are gone once the annotation is deselected.
                 *
                 * @method showAnnotationText
                 * @param {Annotation} annotation
                 * @param {String} html
                 */
                showAnnotationText: function(annotation, html) {

                    var show = function(element) {

                        element = (element && element.jquery) ? element[0] : element;
                        if (!element || !element.querySelector) { return; }

                        var detail  = element.querySelector('.resourceDetail'),
                            preview = element.querySelector('.resourceThumb .resourceTextPreview');

                        if (detail) {
                            (detail.querySelector('.textOverlayBody') || detail.querySelector('.resourceContent') || detail).innerHTML = html;
                        }
                        if (preview) {
                            preview.innerHTML = html;
                        }

                    };

                    (annotation.contentViewDetailElements || []).forEach(show);
                    (annotation.contentViewElements || []).forEach(show);

                    var AnnotationsController = FrameTrail.module('AnnotationsController'),
                        ViewVideo             = FrameTrail.module('ViewVideo');

                    if (AnnotationsController && ViewVideo && AnnotationsController.annotationInFocus === annotation) {
                        show(ViewVideo.EditPropertiesContainer.querySelector('.previewThumbContainer'));
                    }

                },

                /**
                 * I render a small settings form for an overlay's attributes, laid out in
                 * layoutRows (no new CSS). Every change updates the attribute, re-renders
                 * the overlay content and registers an undo step.
                 *
                 * rows: [[field, field, …], …] — a field is
                 *   { key, type: 'number'|'text'|'textarea'|'color'|'select'|'switch',
                 *     labelKey, column (1-12), min, max, step, options: [{ value, label }],
                 *     hintKey, rerenderOnInput (default true) }
                 *
                 * @method renderAttributeForm
                 * @param {Overlay} overlay
                 * @param {Array} rows
                 * @return HTMLElement
                 */
                renderAttributeForm: function(overlay, rows) {

                    var self   = this,
                        attrs  = overlay.data.attributes,
                        form   = document.createElement('div'),
                        before = null,
                        renderTimer = null;

                    form.className = 'attributeForm';

                    var escapeAttr = function(value) {
                        return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
                    };

                    var rerender = function(immediately) {
                        window.clearTimeout(renderTimer);
                        if (immediately) {
                            overlay.rerenderContent();
                        } else {
                            renderTimer = window.setTimeout(function() { overlay.rerenderContent(); }, 150);
                        }
                    };

                    var commit = function() {
                        var after = overlay.snapshotState(['attributes']);
                        if (before) {
                            FrameTrail.module('OverlaysController').registerStateUndo(
                                overlay, self.labels['SidebarOverlays'] + ' ' + self.labels['GenericOptions'], before, after, { rerender: true }
                            );
                        }
                        before = after;
                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                    };

                    rows.forEach(function(row) {

                        var rowElement = document.createElement('div');
                        rowElement.className = 'layoutRow';

                        row.forEach(function(field) {

                            var column = document.createElement('div'),
                                value  = attrs[field.key],
                                control;

                            column.className = 'column-' + (field.column || 12);

                            if (field.type === 'switch') {
                                // The text is a label of its own, so it names the input to toggle it.
                                var id = field.key + '-' + Math.random().toString(36).slice(2, 10);
                                column.innerHTML = '<div class="checkboxRow">'
                                    + '<label class="switch"><input type="checkbox" id="' + id + '" autocomplete="off"' + (value ? ' checked' : '') + '><span class="slider round"></span></label>'
                                    + '<label for="' + id + '">' + self.labels[field.labelKey] + '</label>'
                                    + '</div>';
                                control = column.querySelector('input');
                            } else {
                                column.innerHTML = '<label>' + self.labels[field.labelKey] + '</label>';
                                if (field.type === 'select') {
                                    var wrap = document.createElement('div');
                                    wrap.className = 'custom-select';
                                    control = document.createElement('select');
                                    control.innerHTML = field.options.map(function(option) {
                                        // Labels can be data (a chart's items): text, never markup. A browser that parses <select> content
                                        // as it parses the body creates an <img> written into an option.
                                        return '<option value="' + escapeAttr(option.value) + '"' + (String(option.value) === String(value) ? ' selected' : '') + '>' + FrameTrailMarkup.escapeText(option.label) + '</option>';
                                    }).join('');
                                    wrap.appendChild(control);
                                    column.appendChild(wrap);
                                } else if (field.type === 'color') {
                                    // The colour picker; the value is #rrggbb or a theme colour
                                    var colorField = FrameTrail.module('ColorPicker').create({
                                        value:    value,
                                        fallback: field.fallback,
                                        label:    self.labels[field.labelKey],
                                        onInput:  function(color) {
                                            if (!before) { before = overlay.snapshotState(['attributes']); }
                                            attrs[field.key] = color;
                                            if (field.rerenderOnInput !== false) { rerender(false); }
                                        },
                                        onChange: function(color) {
                                            if (!before) { before = overlay.snapshotState(['attributes']); }
                                            attrs[field.key] = color;
                                            rerender(true);
                                            commit();
                                        }
                                    });
                                    control = colorField.input;
                                    column.appendChild(colorField);
                                } else if (field.type === 'textarea') {
                                    control = document.createElement('textarea');
                                    control.rows = field.rows || 4;
                                    control.value = (value == null) ? '' : value;
                                    column.appendChild(control);
                                } else {
                                    control = document.createElement('input');
                                    control.type = field.type;
                                    if (field.min != null)  { control.min = field.min; }
                                    if (field.max != null)  { control.max = field.max; }
                                    if (field.step != null) { control.step = field.step; }
                                    control.value = (value == null) ? '' : value;
                                    column.appendChild(control);
                                }
                            }

                            if (field.hintKey) {
                                column.insertAdjacentHTML('beforeend', '<div class="fieldHint">' + self.labels[field.hintKey] + '</div>');
                            }

                            var read = function() {
                                if (field.type === 'switch') { return control.checked; }
                                if (field.type === 'number') {
                                    var number = parseFloat(control.value);
                                    if (isNaN(number)) { return undefined; }
                                    if (field.min != null) { number = Math.max(field.min, number); }
                                    if (field.max != null) { number = Math.min(field.max, number); }
                                    return number;
                                }
                                if (field.type === 'select' && field.numeric) { return parseFloat(control.value); }
                                return control.value;
                            };

                            control.addEventListener('focus', function() {
                                before = overlay.snapshotState(['attributes']);
                            });

                            // A colour picker calls back itself (ColorPicker)
                            if (field.type === 'text' || field.type === 'textarea' || field.type === 'number') {
                                control.addEventListener('input', function() {
                                    var v = read();
                                    if (v === undefined) { return; }
                                    if (!before) { before = overlay.snapshotState(['attributes']); }
                                    attrs[field.key] = v;
                                    if (field.rerenderOnInput !== false) { rerender(false); }
                                });
                            }

                            if (field.type !== 'color') {
                                control.addEventListener('change', function() {
                                    var v = read();
                                    if (v === undefined) { return; }
                                    if (!before) { before = overlay.snapshotState(['attributes']); }
                                    attrs[field.key] = v;
                                    rerender(true);
                                    commit();
                                });
                            }

                            rowElement.appendChild(column);

                        });

                        form.appendChild(rowElement);

                    });

                    form.appendChild(document.createElement('hr'));

                    return form;

                },

                /**
                 * I return an http(s) address as a card shows it: host without "www.", then path, query and
                 * fragment, decoded where they can be ("/" alone left out). Null for anything that is not an
                 * http(s) address (linkURL decides what may be a link).
                 *
                 * @method addressOf
                 * @param {String} url
                 * @return {Object|null} { href (for the link), full (the whole address, a title), host, path }
                 */
                addressOf: function(url) {

                    var href = FrameTrailMarkup.linkURL(url),
                        address = null;
                    try { address = href ? new URL(href, window.location.href) : null; } catch (e) { address = null; }
                    if (!address || !/^https?:$/.test(address.protocol)) { return null; }

                    var path = address.pathname + address.search + address.hash;
                    if (path === '/') { path = ''; }
                    try { path = decodeURI(path); } catch (e) { /* shown as it is */ }

                    return { href: href, full: address.href, host: address.hostname.replace(/^www\./, ''), path: path };

                },

                /**
                 * I build the sparse form of a card (URL preview, webpage that cannot be embedded): for a card
                 * with little to show, no picture and less than 300 characters of text.
                 * It is one block in the middle of its place (Resource/style.css, "A card with little to
                 * show"): the site, the title, the text and the address the card stands for. A card with more
                 * to show keeps its usual form: I then answer null and the type renders that. Everything in
                 * opts is data: text goes in as text, the address through linkURL, the icon through mediaURL;
                 * only html must have been made safe by the caller.
                 *
                 * @method renderSparseCard
                 * @param {Object} opts
                 *   image     the card's picture: a card with one is never sparse
                 *   icon      class of the glyph before the site, when there is no siteIcon
                 *   siteIcon  the site's icon, a PNG data URL (anything else is not shown)
                 *   site      the site's name (missing: the address's host)
                 *   title     (missing: the host)
                 *   subtitle  optional, below the title
                 *   text      plain text, or
                 *   html      HTML made safe by the caller
                 *   url       the address the card stands for, shown below the text
                 *   linkText  shown as the link instead of the address (which stays its title)
                 *   dir, lang of title, subtitle and text
                 * @return {HTMLElement|null} .resourceCard.sparse, or null
                 */
                renderSparseCard: function(opts) {

                    opts = opts || {};

                    if (opts.image) { return null; }

                    var make = function(tag, className, text) {
                        var element = document.createElement(tag);
                        if (className) { element.className = className; }
                        if (text) { element.textContent = text; }
                        return element;
                    };

                    var setLanguage = function(element) {
                        if (opts.dir) { element.setAttribute('dir', opts.dir); }
                        if (opts.lang) { element.setAttribute('lang', opts.lang); }
                        return element;
                    };

                    // The text, and whether there is little of it
                    var content = null;
                    if (opts.html || opts.text) {
                        content = setLanguage(make('div', 'sparseCardText'));
                        if (opts.html) {
                            content.innerHTML = opts.html;
                        } else {
                            content.appendChild(make('p', '', opts.text));
                        }
                        if (content.textContent.trim().length >= 300) { return null; }
                    }

                    var address = this.addressOf(opts.url),
                        host = address ? address.host : '';

                    var card = make('div', 'resourceCard sparse'),
                        body = make('div', 'sparseCardBody'),
                        head = make('div', 'sparseCardHead');

                    // Site, title, subtitle
                    var site = make('div', 'sparseCardSite'),
                        // Only the icon stored with the item (a PNG data URL, as the schema says): never an address,
                        // which would make every viewer ask the site for it
                        siteIcon = (typeof opts.siteIcon === 'string' && /^data:image\/png;base64,[A-Za-z0-9+\/]+=*$/.test(opts.siteIcon)) ? opts.siteIcon : '';
                    if (siteIcon) {
                        var iconImg = make('img', 'sparseCardSiteIcon');
                        iconImg.alt = '';
                        iconImg.addEventListener('error', function() { iconImg.remove(); });
                        iconImg.src = siteIcon;
                        site.appendChild(iconImg);
                    } else if (opts.icon) {
                        var glyph = make('span', 'sparseCardSiteGlyph');
                        glyph.appendChild(make('span', FrameTrailMarkup.classTokens(opts.icon)));
                        site.appendChild(glyph);
                    }
                    site.appendChild(make('span', 'sparseCardSiteName', opts.site || host));
                    head.appendChild(site);

                    var title = setLanguage(make('div', 'sparseCardTitle', opts.title || host));
                    title.setAttribute('role', 'heading');
                    title.setAttribute('aria-level', '3');
                    head.appendChild(title);

                    if (opts.subtitle) {
                        head.appendChild(setLanguage(make('div', 'sparseCardSubtitle', opts.subtitle)));
                    }
                    body.appendChild(head);

                    if (content) { body.appendChild(content); }

                    // The address: host, then path, query and fragment, cut with an ellipsis; the whole of it
                    // as the link's title.
                    if (address) {
                        var anchor = make('a', 'sparseCardLink');
                        anchor.href = address.href;
                        anchor.target = '_blank';
                        anchor.rel = 'noopener';
                        anchor.title = address.full;
                        anchor.appendChild(make('span', 'sparseCardHost', opts.linkText || address.host));
                        if (address.path && !opts.linkText) { anchor.appendChild(make('span', 'sparseCardPath', address.path)); }
                        anchor.appendChild(make('span', 'sparseCardLinkIcon icon-link-ext'));
                        body.appendChild(anchor);
                    }

                    card.appendChild(body);
                    return card;

                },

                /**
                 * I build the shared .resourceOptions bar that appears below resource content.
                 * Handles license info, Open in New Tab, download, and jump-to-time buttons.
                 *
                 * @method buildResourceOptions
                 * @param {Object} opts  { openInNewTabUrl, downloadUrl, licenseType, licenseAttribution }
                 * @return HTMLElement   .resourceOptions div
                 */
                buildResourceOptions: function(opts) {

                    opts = opts || {};

                    // Build license string
                    var licenseString = '';
                    if (opts.licenseType || opts.licenseAttribution) {
                        var licenseDisplay = (opts.licenseType === 'CC-BY-SA' || opts.licenseType === 'CC-BY-SA-3.0')
                            ? '<a href="https://creativecommons.org/licenses/by-sa/3.0/" title="License: ' + FrameTrailMarkup.escapeAttribute(opts.licenseType) + '" target="_blank" rel="noopener"><span class="cc-by-sa-bg-image"></span></a>'
                            : FrameTrailMarkup.escapeText(opts.licenseType || '');
                        // The attribution may hold links and emphasis: only those are kept.
                        var rawAttr = (typeof opts.licenseAttribution === 'string') ? opts.licenseAttribution : '',
                            attribution = FrameTrailMarkup.sanitizeInline(rawAttr);
                        licenseString = (rawAttr && rawAttr.indexOf('<') !== -1)
                            ? attribution
                            : (licenseDisplay ? licenseDisplay + (rawAttr ? ' - ' + attribution : '') : attribution);
                    }

                    var fragment = document.createDocumentFragment();

                    var licenseDiv = document.createElement('div');
                    licenseDiv.className = 'licenseInformation';
                    licenseDiv.innerHTML = licenseString;
                    fragment.appendChild(licenseDiv);

                    var buttonsDiv = document.createElement('div');
                    buttonsDiv.className = 'resourceButtons';
                    // Content-level action buttons: style their tooltips like the resource
                    // titles, not like the app UI-hint tooltips (see Tooltip module).
                    buttonsDiv.setAttribute('data-tooltip-variant', 'resourceTitle');

                    var openInNewTabUrl = FrameTrailMarkup.linkURL(opts.openInNewTabUrl),
                        downloadUrl     = FrameTrailMarkup.safeURL(opts.downloadUrl, { schemes: ['http', 'https', 'blob', 'file'] });

                    if (openInNewTabUrl) {
                        var openLink = document.createElement('a');
                        openLink.className = 'button';
                        openLink.href = openInNewTabUrl;
                        openLink.target = '_blank';
                        openLink.rel = 'noopener';
                        openLink.setAttribute('data-tooltip-bottom-right', this.labels['ResourceOpenInNewTab']);
                        openLink.innerHTML = '<span class="icon-link-ext"></span>';
                        buttonsDiv.appendChild(openLink);
                    }

                    if (downloadUrl && opts.licenseType !== 'Copyright') {
                        var downloadLink = document.createElement('a');
                        downloadLink.setAttribute('download', '');
                        downloadLink.className = 'button';
                        downloadLink.href = downloadUrl;
                        downloadLink.setAttribute('data-tooltip-bottom-right', this.labels['GenericDownload']);
                        downloadLink.innerHTML = '<span class="icon-download"></span>';
                        buttonsDiv.appendChild(downloadLink);
                    }

                    if (this.resourceData && this.resourceData.start) {
                        var jumpButton = document.createElement('button');
                        jumpButton.type = 'button';
                        jumpButton.className = 'button btn btn-sm resourcePlayFromHereButton';
                        jumpButton.setAttribute('data-start', this.resourceData.start);
                        jumpButton.setAttribute('data-end', this.resourceData.end);
                        jumpButton.setAttribute('data-tooltip-bottom-right', this.labels['ResourcePlayFromHere'] || 'Play from here');
                        jumpButton.innerHTML = '<span class="icon-play-1"></span>';
                        jumpButton.addEventListener('click', function() {
                            FrameTrail.module('HypervideoController').currentTime = parseFloat(this.getAttribute('data-start'));
                        });
                        buttonsDiv.appendChild(jumpButton);
                    }

                    fragment.appendChild(buttonsDiv);
                    return fragment;

                }



            }


        }
    }

);
