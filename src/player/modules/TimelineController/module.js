/**
 * @module Player
 */

/**
 * I am the TimelineController.
 * I manage shared timeline functionality including zoom, scroll synchronization,
 * time ruler, and minimap across all timeline types (overlays, annotations, chapters, transcripts).
 *
 * @class TimelineController
 * @static
 */

FrameTrail.defineModule('TimelineController', function(FrameTrail) {

    var labels = FrameTrail.module('Localization').labels;

    // State
    var zoomLevel = 1,
        scrollPosition = 0,
        initialized = false,
        registeredTimelines = [],
        followerTimelines = [],
        controlsContainer = null,
        timeRulerElement = null,
        minimapElement = null,
        minimapViewport = null,
        playheadElements = [],
        rulerPlayhead = null,
        duration = 0,
        containerWidth = 0,
        isPlaying = false,
        timeUpdateHandler = null;

    // Filters of the timelines of overlays and annotations. Never stored: they last while editing, for one hypervideo.
    // The types that are unchecked, per timeline; the items seen so far (one that appears under an unchecked type
    // checks it again: somebody just asked for it); the tags chosen (annotations only: FrameTrailAnnotationList.passesTags);
    // the open menu and which button opened it.
    var hiddenTypes    = { overlays: {}, annotations: {} },
        seenItems      = new WeakSet(),
        tagFilter      = { tags: [], untagged: false },
        unsubscribeTags = null,
        filterMenu     = null,
        filterPanel    = null,
        filterOpen     = null,
        filterWasOpen  = null;

    // Constants
    var ZOOM_PRESETS = [1, 2, 4, 8];
    var MIN_ZOOM = 1;
    var MAX_ZOOM = 16;

    // A stacked timeline that has no room for all its rows keeps at least two of them (and never
    // less than an empty editable timeline's height); the rest scrolls.
    var STACK_MIN_HEIGHT   = 64,
        STACK_EMPTY_HEIGHT = 20;

    // The minimap never grows beyond this: more rows than fit are drawn thinner and closer together.
    var MINIMAP_MAX_HEIGHT = 48,
        MINIMAP_PADDING    = 5;


    /*
     * Time inside this module is always *relative* to the clip's in-point, i.e.
     * it runs from 0 to `duration`, because that is the span the timelines draw.
     * HypervideoController.currentTime and every item's data.start/data.end are
     * *absolute* times (they include offsetIn). The two helpers below are the
     * only sanctioned conversion between the two, and every boundary with the
     * outside world has to go through one of them — on a clipped video
     * (offsetIn > 0) mixing them up shifts the playhead, the scrub target and
     * every item by the in-point.
     */

    /**
     * @method toRelative
     * @private
     * @param {Number} absoluteTime
     * @return {Number}
     */
    function toRelative(absoluteTime) {
        return absoluteTime - FrameTrail.module('HypervideoModel').offsetIn;
    }

    /**
     * @method toAbsolute
     * @private
     * @param {Number} relativeTime
     * @return {Number}
     */
    function toAbsolute(relativeTime) {
        return FrameTrail.module('HypervideoModel').offsetIn + relativeTime;
    }


    /**
     * Get the width of the first visible registered timeline.
     * Hidden timelines (display:none) report width 0, so we skip them.
     * @method getVisibleContainerWidth
     * @return {Number}
     */
    function getVisibleContainerWidth() {
        for (var i = 0; i < registeredTimelines.length; i++) {
            var el = registeredTimelines[i].element;
            if (el.offsetParent !== null && getComputedStyle(el).display !== 'none') {
                return el.offsetWidth;
            }
        }
        return containerWidth;
    }


    /**
     * Initialize all edit timelines at once.
     * Called when entering ANY edit mode for the first time.
     * @method initEditTimelines
     */
    function initEditTimelines() {
        if (initialized) return;

        var ViewVideo = FrameTrail.module('ViewVideo');
        duration = FrameTrail.module('HypervideoModel').duration;

        // Register all timelines
        registerTimeline(ViewVideo.OverlayTimeline);
        registerTimeline(ViewVideo.AnnotationTimeline);
        registerTimeline(ViewVideo.ChapterTimeline);
        registerTimeline(ViewVideo.TranscriptTimeline);

        // Create shared controls container
        controlsContainer = document.createElement('div');
        controlsContainer.className = 'timelineControlsContainer';

        // DOM order in playerContainer is:
        //   chapterTimeline > transcriptTimeline > overlayTimeline > playerProgress > controls > annotationTimeline
        // Insert before chapterTimeline so controls appear above all timelines
        ViewVideo.ChapterTimeline.insertAdjacentElement('beforebegin', controlsContainer);

        // Create UI elements
        createZoomControls();
        createMinimap();
        createTimeRuler();

        // Set initial container width
        if (registeredTimelines.length > 0) {
            containerWidth = getVisibleContainerWidth();
        }

        // Register timeupdate listener for playhead sync
        timeUpdateHandler = onTimeUpdate;
        FrameTrail.addEventListener('timeupdate', timeUpdateHandler);

        // A change of the tag definitions (a tag's group) changes what the tag filter lets through
        var TagModel = FrameTrail.module('TagModel');
        if (TagModel && TagModel.subscribe && !unsubscribeTags) { unsubscribeTags = TagModel.subscribe(tagsChanged); }

        initialized = true;
    }


    /**
     * Clean up when leaving edit mode entirely.
     * @method destroyEditTimelines
     */
    function destroyEditTimelines() {
        if (!initialized) return;

        // Remove any detached preview popup still on body
        document.querySelectorAll('body > .timelineElement.previewPopupWrapper').forEach(function(el) { el.remove(); });

        // Clean up timelines: remove playheads, unwrap children from scroller back to timeline
        registeredTimelines.forEach(function(t) {
            t.element.removeEventListener('scroll', t._scrollHandler);
            t.element.removeEventListener('dragstart', t._dragstartHandler);
            if (t._previewHandlers) {
                t.element.removeEventListener('mousedown', t._previewHandlers.mousedown);
                t.element.removeEventListener('mouseover', t._previewHandlers.mouseover);
                t.element.removeEventListener('mouseout', t._previewHandlers.mouseout);
            }
            if (t.playhead) {
                t.playhead.remove();
            }
            // The rows' thumb is a child of the timeline itself: it must not stay behind as an item
            forgetRows(t.element);
            if (t.scroller) {
                t.scroller.removeEventListener('pointerdown', t._scrubStart);
                t.scroller.removeEventListener('pointermove', t._scrubMove);
                t.scroller.removeEventListener('pointerup', t._scrubEnd);
                t.scroller.removeEventListener('pointercancel', t._scrubEnd);
                Array.from(t.scroller.children).forEach(function(c) { t.element.appendChild(c); });
                t.scroller.remove();
            }
        });
        registeredTimelines = [];

        // Clean up follower timelines
        followerTimelines.forEach(function(f) {
            f.wrapper.removeEventListener('scroll', f._scrollHandler);
            if (f._previewHandlers) {
                f.wrapper.removeEventListener('mousedown', f._previewHandlers.mousedown);
                f.wrapper.removeEventListener('mouseover', f._previewHandlers.mouseover);
                f.wrapper.removeEventListener('mouseout', f._previewHandlers.mouseout);
            }
        });
        followerTimelines = [];

        // Remove controls
        closeFilterMenus();
        if (controlsContainer) {
            controlsContainer.remove();
            controlsContainer = null;
        }

        // The filters end with the editing
        hiddenTypes = { overlays: {}, annotations: {} };
        seenItems   = new WeakSet();
        tagFilter   = { tags: [], untagged: false };
        if (unsubscribeTags) { unsubscribeTags(); unsubscribeTags = null; }

        timeRulerElement = null;
        minimapElement = null;
        minimapViewport = null;
        playheadElements = [];
        rulerPlayhead = null;

        // Remove timeupdate listener
        if (timeUpdateHandler) {
            FrameTrail.removeEventListener('timeupdate', timeUpdateHandler);
            timeUpdateHandler = null;
        }

        // Reset state
        zoomLevel = 1;
        scrollPosition = 0;
        initialized = false;
        isPlaying = false;
    }


    /**
     * The playhead position in percent of the timeline width. Playheads are
     * created at this position: timeupdate only fires on seeks and while
     * playing, so a playhead created while paused would otherwise sit at 0.
     * @method getPlayheadPercent
     * @private
     * @return {Number}
     */
    function getPlayheadPercent() {
        if (!duration) return 0;
        return (toRelative(FrameTrail.module('HypervideoController').currentTime) / duration) * 100;
    }


    /**
     * Handle timeupdate event to sync playhead positions.
     * @method onTimeUpdate
     * @private
     */
    function onTimeUpdate() {
        if (!initialized || registeredTimelines.length === 0 || duration === 0) return;

        var currentTime = toRelative(FrameTrail.module('HypervideoController').currentTime);
        var playheadPercent = getPlayheadPercent();

        // Update playhead positions on all timelines (percentage of scroller width)
        playheadElements.forEach(function(playhead) {
            playhead.style.left = playheadPercent + '%';
        });

        // Update ruler playhead
        if (rulerPlayhead) {
            rulerPlayhead.style.left = playheadPercent + '%';
        }

        // Auto-scroll to keep playhead visible when zoomed in
        if (zoomLevel > 1) {
            var scrollerWidth = containerWidth * zoomLevel;
            var playheadPixel = (playheadPercent / 100) * scrollerWidth;
            var visibleStart = scrollPosition;
            var visibleEnd = scrollPosition + containerWidth;
            var margin = containerWidth * 0.1;

            if (playheadPixel < visibleStart + margin ||
                playheadPixel > visibleEnd - margin) {
                scrollToTime(currentTime, false);
            }
        }
    }


    // The colours a detached preview copies from its bar: on the page's body it would have the default palette,
    // so in a Timelines view of the player it takes the view's (the theme's ground and content colours), and in
    // the editor's timelines the default palette they have themselves
    var PREVIEW_COLOURS = [
        '--primary-bg-color', '--secondary-bg-color', '--primary-fg-color', '--secondary-fg-color',
        '--semi-transparent-bg-color', '--semi-transparent-fg-color', '--semi-transparent-fg-highlight-color',
        '--text-color', '--accent-color', '--on-accent-color',
        '--thumb-title-bg', '--thumb-title-color', '--thumb-title-shadow', '--thumb-icon-color', '--thumb-icon-shadow'
    ];


    /**
     * Return a detached preview popup to its original element.
     * @method returnPreviewToElement
     * @param {HTMLElement} el - The element that should receive the preview
     */
    function returnPreviewToElement(el) {
        if (el.dataset.previewDetached) {
            var wrapper = document.querySelector('body > .timelineElement.previewPopupWrapper');
            if (wrapper) {
                var preview = wrapper.querySelector('.previewWrapper');
                if (preview) {
                    preview.style.position = '';
                    preview.style.top = '';
                    preview.style.left = '';
                    preview.style.marginLeft = '';
                    preview.style.display = '';
                    preview.style.zIndex = '';
                    el.appendChild(preview);
                }
                wrapper.remove();
            }
            delete el.dataset.previewDetached;
        }
    }


    /**
     * Set up preview popup behavior on a container: on hover, move .previewWrapper
     * to body to escape overflow clipping, and return it on mouseleave.
     * @method setupPreviewPopup
     * @param {HTMLElement} container - The parent element to listen on
     * @param {String} childSelector - CSS selector for the hoverable child elements
     * @return {Object} handlers object for later cleanup
     */
    function setupPreviewPopup(container, childSelector) {

        // Track the element whose preview is currently detached to body.
        // Needed because mouseenter on a new element can fire before mouseleave
        // on the previous one (fast mouse movement), which would leave two
        // previewPopupWrapper elements on the body simultaneously.
        var currentDetachedEl = null;

        // Dismiss preview before interact.js takes control of the pointer on mousedown.
        // mouseleave does not reliably fire once interact.js captures pointer events,
        // so without this the preview can stay visible for the entire drag.
        var mousedownHandler = function(e) {
            var target = e.target.closest(childSelector);
            if (!target) return;
            returnPreviewToElement(target);
            currentDetachedEl = null;
        };

        var mouseoverHandler = function(e) {
            var el = e.target.closest(childSelector);
            if (!el) return;
            // Simulate mouseenter: only fire when entering from outside the element
            if (e.relatedTarget && el.contains(e.relatedTarget)) return;

            // A bar that makes its preview when it is first needed (Annotation.renderCompareTimelineItem)
            if (typeof el._buildPreview === 'function' && !el.dataset.previewDetached) { el._buildPreview(); }

            var preview = el.querySelector('.previewWrapper');
            if (!preview || !preview.children.length) return;

            // If a different element's preview is still detached, return it first
            if (currentDetachedEl && currentDetachedEl !== el) {
                returnPreviewToElement(currentDetachedEl);
                currentDetachedEl = null;
            }

            // Already showing this element's preview — nothing to do
            if (el.dataset.previewDetached) return;

            var rect = el.getBoundingClientRect();
            var previewWidth = 80;
            var previewHeight = 60;
            var left = rect.left + (rect.width / 2) - (previewWidth / 2);
            var top = rect.top - previewHeight - 8;

            // Clamp to container (or viewport as fallback)
            var targetEl = document.querySelector(FrameTrail.getState('target'));
            var containerRect = targetEl ? targetEl.getBoundingClientRect() : { left: 0, right: window.innerWidth };
            if (left < containerRect.left + 4) left = containerRect.left + 4;
            if (left + previewWidth > containerRect.right - 4) left = containerRect.right - 4 - previewWidth;
            if (top < 4) {
                top = rect.bottom + 8;
            }

            // Create wrapper with .timelineElement class so body > .timelineElement .previewWrapper CSS applies
            var wrapper = document.createElement('div');
            wrapper.className = 'timelineElement previewPopupWrapper';
            wrapper.style.position = 'fixed';
            wrapper.style.top = top + 'px';
            wrapper.style.left = left + 'px';
            wrapper.style.width = previewWidth + 'px';
            wrapper.style.height = previewHeight + 'px';
            wrapper.style.zIndex = '200000';
            wrapper.style.pointerEvents = 'none';

            var barStyle = getComputedStyle(el);
            PREVIEW_COLOURS.forEach(function(name) {
                var value = barStyle.getPropertyValue(name).trim();
                if (value) { wrapper.style.setProperty(name, value); }
            });

            preview.style.display = 'block';
            preview.style.position = 'static';
            preview.style.width = '100%';
            preview.style.height = '100%';
            preview.style.left = 'auto';
            preview.style.top = 'auto';
            preview.style.marginLeft = '0';

            wrapper.appendChild(preview);
            document.body.appendChild(wrapper);

            el.dataset.previewDetached = '1';
            currentDetachedEl = el;
        };

        var mouseoutHandler = function(e) {
            var el = e.target.closest(childSelector);
            if (!el) return;
            // Simulate mouseleave: only fire when leaving the element entirely
            if (e.relatedTarget && el.contains(e.relatedTarget)) return;
            returnPreviewToElement(el);
            currentDetachedEl = null;
        };

        container.addEventListener('mousedown', mousedownHandler);
        container.addEventListener('mouseover', mouseoverHandler);
        container.addEventListener('mouseout', mouseoutHandler);

        return { mousedown: mousedownHandler, mouseover: mouseoverHandler, mouseout: mouseoutHandler };
    }


    /**
     * Register a timeline element to be managed.
     * @method registerTimeline
     * @param {jQuery|HTMLElement} timelineElement
     */
    function registerTimeline(timelineElement) {
        var el = timelineElement;

        // Ensure timeline has scroller wrapper
        var scroller = el.querySelector('.timelineScroller');
        if (!scroller) {
            scroller = document.createElement('div');
            scroller.className = 'timelineScroller';
            Array.from(el.children).forEach(function(c) { scroller.appendChild(c); });
            el.appendChild(scroller);
        }

        // Add playhead indicator inside scroller (positioned absolutely within it)
        var playhead = document.createElement('div');
        playhead.className = 'timelinePlayhead';
        playhead.style.left = getPlayheadPercent() + '%';
        scroller.appendChild(playhead);
        playheadElements.push(playhead);

        // Set up scroll synchronization
        var scrollHandler = function() {
            if (!el.dataset.programmaticScroll) {
                onTimelineScroll(el.scrollLeft);
            }
            rememberRows(el);
            positionRowsThumb(el);
        };
        el.addEventListener('scroll', scrollHandler);

        // Drag-to-scrub on timeline (works for both click and drag, mouse + touch)
        var scrubbing = false;
        var scrubSeek = function(e) {
            var scrollerWidth = scroller.offsetWidth;
            if (scrollerWidth === 0 || duration === 0) return;
            var rect = scroller.getBoundingClientRect();
            var x = e.clientX - rect.left;
            // Clamp in relative space, then hand an absolute time to the controller
            var seekTime = Math.max(0, Math.min((x / scrollerWidth) * duration, duration));
            FrameTrail.module('HypervideoController').currentTime = toAbsolute(seekTime);
        };
        var scrubStartX = 0, scrubMoved = false;
        var scrubStart = function(e) {
            if (e.target.closest('.timelineElement')) return;
            if (e.button !== undefined && e.button !== 0) return;
            scrubbing = true;
            scrubStartX = e.clientX;
            scrubMoved = false;
            scroller.setPointerCapture(e.pointerId);
            scrubSeek(e);
        };
        var scrubMove = function(e) {
            if (!scrubbing) return;
            if (Math.abs(e.clientX - scrubStartX) > 3) scrubMoved = true;
            scrubSeek(e);
        };
        var scrubEnd = function() {
            // A scrub is not a click on empty space: it keeps the editor's selection
            if (scrubbing && scrubMoved) FrameTrail.module('ViewVideo').swallowNextClick();
            scrubbing = false;
        };
        scroller.addEventListener('pointerdown', scrubStart);
        scroller.addEventListener('pointermove', scrubMove);
        scroller.addEventListener('pointerup', scrubEnd);
        scroller.addEventListener('pointercancel', scrubEnd);

        // Preview popup for main timeline elements
        var previewHandlers = setupPreviewPopup(el, '.timelineElement');

        // Return preview when drag starts
        var dragstartHandler = function(e) {
            var target = e.target.closest('.timelineElement');
            if (!target) return;
            returnPreviewToElement(target);
        };
        el.addEventListener('dragstart', dragstartHandler);

        var timelineData = {
            element: el,
            scroller: scroller,
            playhead: playhead,
            _scrollHandler: scrollHandler,
            _scrubStart: scrubStart,
            _scrubMove: scrubMove,
            _scrubEnd: scrubEnd,
            _dragstartHandler: dragstartHandler,
            _previewHandlers: previewHandlers
        };

        registeredTimelines.push(timelineData);

        // Apply current zoom
        applyZoomToTimeline(timelineData);
    }


    /**
     * Register a follower timeline that syncs zoom and scroll with the main timelines,
     * but without playhead, click-to-seek, or preview popups.
     * The element should contain a child scroller that will be width-scaled.
     * @method registerFollowerTimeline
     * @param {jQuery|HTMLElement} wrapperElement - The scrollable wrapper element
     * @param {jQuery|HTMLElement} scrollerElement - The inner element to scale width on
     */
    function registerFollowerTimeline(wrapperElement, scrollerElement) {
        var wrapper = wrapperElement;
        var scroller = scrollerElement;

        // Sync scroll from follower to main timelines
        var scrollHandler = function() {
            if (!wrapper.dataset.programmaticScroll) {
                onTimelineScroll(wrapper.scrollLeft);
            }
        };
        wrapper.addEventListener('scroll', scrollHandler);

        var followerData = {
            wrapper: wrapper,
            scroller: scroller,
            _scrollHandler: scrollHandler
        };

        followerTimelines.push(followerData);

        // Apply current zoom and scroll
        scroller.style.width = (zoomLevel * 100) + '%';
        wrapper.dataset.programmaticScroll = '1';
        wrapper.scrollLeft = scrollPosition;
        delete wrapper.dataset.programmaticScroll;
    }


    /**
     * Handle scroll event from any timeline.
     * @method onTimelineScroll
     * @param {Number} newScrollLeft
     */
    function onTimelineScroll(newScrollLeft) {
        scrollPosition = newScrollLeft;

        // Sync other timelines
        registeredTimelines.forEach(function(t) {
            if (t.element.scrollLeft !== scrollPosition) {
                t.element.dataset.programmaticScroll = '1';
                t.element.scrollLeft = scrollPosition;
                delete t.element.dataset.programmaticScroll;
            }
        });

        // Sync follower timelines
        followerTimelines.forEach(function(f) {
            if (f.wrapper.scrollLeft !== scrollPosition) {
                f.wrapper.dataset.programmaticScroll = '1';
                f.wrapper.scrollLeft = scrollPosition;
                delete f.wrapper.dataset.programmaticScroll;
            }
        });

        // Sync time ruler
        if (timeRulerElement) {
            timeRulerElement.scrollLeft = scrollPosition;
        }

        updateMinimapViewport();
    }


    /**
     * Apply current scroll position to all timelines.
     * Useful after a timeline becomes visible again.
     * @method syncScroll
     */
    function syncScroll() {
        registeredTimelines.forEach(function(t) {
            t.element.dataset.programmaticScroll = '1';
            t.element.scrollLeft = scrollPosition;
            delete t.element.dataset.programmaticScroll;
        });

        followerTimelines.forEach(function(f) {
            f.wrapper.dataset.programmaticScroll = '1';
            f.wrapper.scrollLeft = scrollPosition;
            delete f.wrapper.dataset.programmaticScroll;
        });

        if (timeRulerElement) {
            timeRulerElement.scrollLeft = scrollPosition;
        }

        updateMinimapViewport();
    }


    /**
     * Set zoom level.
     * @method setZoom
     * @param {Number} level
     * @param {Number} focusTime - Time to keep centered, *relative* to the clip's in-point (optional, defaults to playhead)
     */
    function setZoom(level, focusTime) {
        level = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));

        if (level === zoomLevel) return;

        // Default focus to current playhead position (focusTime is relative)
        if (focusTime === undefined) {
            focusTime = toRelative(FrameTrail.module('HypervideoController').currentTime);
        }

        // Update container width reference
        if (registeredTimelines.length > 0) {
            containerWidth = getVisibleContainerWidth();
        }

        // Calculate new scroll position to maintain focus point
        var scrollerWidth = containerWidth * level;
        var focusPixel = (focusTime / duration) * scrollerWidth;
        var newScroll = focusPixel - (containerWidth / 2);

        // Clamp scroll position
        newScroll = Math.max(0, Math.min(newScroll, scrollerWidth - containerWidth));

        zoomLevel = level;

        // Apply to all timelines
        registeredTimelines.forEach(function(t) {
            applyZoomToTimeline(t);
        });

        // Apply to follower timelines
        followerTimelines.forEach(function(f) {
            f.scroller.style.width = (zoomLevel * 100) + '%';
        });

        // Update scroll
        scrollPosition = newScroll;
        syncScroll();

        // Update UI
        updateTimeRuler();
        updateMinimapViewport();
        updateZoomControlsActive();

        // Reposition playheads for new scroller width
        onTimeUpdate();
    }


    /**
     * Apply zoom to a specific timeline.
     * @method applyZoomToTimeline
     * @param {Object} timelineData
     */
    function applyZoomToTimeline(timelineData) {
        var widthPercent = zoomLevel * 100;
        timelineData.scroller.style.width = widthPercent + '%';
    }


    /**
     * I stack the elements of a timeline in rows, so that none lies over another, and give the
     * timeline the height of its rows.
     *
     * The timeline may get less than that: while editing, the video and the edit panel keep a
     * minimum height (ViewVideo/style.css), and the timeline takes what is left. Its rows then
     * scroll, with a thumb of our own at its right edge (a native scrollbar takes width where
     * scrollbars are always shown, and the timeline would no longer line up with the ruler).
     *
     * Row 0 is the bottom row, so the distance from the bottom is what stays the same when a row
     * is added above: I keep that across a restack, and a timeline stacked for the first time
     * opens at its bottom.
     *
     * @method stackTimeline
     * @param {HTMLElement} el The timeline
     */
    function stackTimeline(el) {

        var scroller = el.querySelector(':scope > .timelineScroller');

        // What the filters leave out takes no row
        applyFilters(el);

        if (!scroller) {
            CollisionDetection(el, { spacing: 0, includeVerticalMargins: true });
            return;
        }

        var fromBottom = el._ftStacked ? (el._ftRowsFromBottom || 0) : 0;

        // Reset inline heights first so elements resolve to their CSS-defined height
        // (avoids circular dependency: elements height:100% → scroller min-height:100% → inflated)
        scroller.style.height = ''; scroller.style.flexBasis = '';
        el.style.height = ''; el.style.minHeight = ''; el.style.flexBasis = ''; el.style.flexShrink = '';

        CollisionDetection(scroller, { spacing: 0, includeVerticalMargins: true, exclude: '.timelinePlayhead, .filteredOut', containerPadding: 4 });

        // Read the inline value CollisionDetection just wrote (not getComputedStyle which is affected by CSS min-height:100%)
        var stackedHeight = scroller.style.height,
            rowsHeight    = parseFloat(stackedHeight) || 0;

        el.style.height    = stackedHeight;
        el.style.flexBasis = stackedHeight;
        el.style.minHeight = Math.max(STACK_EMPTY_HEIGHT, Math.min(rowsHeight, STACK_MIN_HEIGHT)) + 'px';
        el._ftStacked = true;

        // The minimap's height is part of what is left for the rows
        if (initialized) { renderMinimapItems(); }

        el._ftRowsFromBottom = fromBottom;
        keepRowsFromBottom(el);

        watchRows(el);
        updateRowsBar(el);

    }


    /**
     * I take a timeline's rows back: its elements and the timeline get their CSS layout again.
     *
     * @method unstackTimeline
     * @param {HTMLElement} el The timeline
     */
    function unstackTimeline(el) {

        var scroller = el.querySelector(':scope > .timelineScroller');

        el.style.height = ''; el.style.minHeight = ''; el.style.flexBasis = ''; el.style.flexShrink = '';
        if (scroller) {
            scroller.style.height = ''; scroller.style.flexBasis = '';
        }
        (scroller || el).querySelectorAll('.timelineElement').forEach(function(item) {
            item.style.top = ''; item.style.right = ''; item.style.bottom = ''; item.style.height = '';
            item.classList.remove('filteredOut', 'filterExempt');
        });

        forgetRows(el);

    }


    /* ------------------------------------------------------------------ */
    /*  Filters                                                           */
    /* ------------------------------------------------------------------ */

    // The timelines of overlays and annotations can be filtered: by type (the "Types" button of the zoom row), the
    // annotations by tag ("Tags") and both by what one viewer gets (the "Viewing as" button: Variables.filtering,
    // which the video and the captions follow too). What a filter leaves out is hidden (.filteredOut) and takes no row; the selected item stays,
    // marked (.filterExempt), until it is deselected. Everything goes through applyFilters(), which
    // stackTimeline() calls first: so every place that restacks a timeline filters it.

    // The kind of items the edit mode's own timeline holds: "overlays", "annotations" or null.
    function currentKind() {
        var mode = FrameTrail.getState('editMode');
        return (mode === 'overlays' || mode === 'annotations') ? mode : null;
    }

    function timelineOf(kind) {
        var ViewVideo = FrameTrail.module('ViewVideo');
        return (kind === 'overlays') ? ViewVideo.OverlayTimeline : ViewVideo.AnnotationTimeline;
    }

    function controllerOf(kind) {
        return FrameTrail.module(kind === 'overlays' ? 'OverlaysController' : 'AnnotationsController');
    }

    // The items of a timeline: all overlays, or the annotations of whoever is signed in.
    function itemsOf(kind) {
        if (kind === 'overlays') { return FrameTrail.module('HypervideoModel').overlays || []; }
        var Annotations = FrameTrail.module('AnnotationsController');
        return (Annotations && Annotations.ownAnnotations) ? Annotations.ownAnnotations() : [];
    }

    function focusOf(kind) {
        var controller = controllerOf(kind);
        if (!controller) { return null; }
        return (kind === 'overlays') ? controller.overlayInFocus : controller.annotationInFocus;
    }

    // The bars of the other users' annotations (annotations mode): each holds its annotation's data.
    function otherUsersBars() {
        var container = FrameTrail.module('ViewVideo').OtherUsersContainer;
        return container ? Array.from(container.querySelectorAll('.compareTimelineElement')) : [];
    }

    // Whether the filters leave an item's data out, whether or not it is selected.
    function leavesOut(data, kind) {
        var Variables = FrameTrail.module('Variables');
        return !!hiddenTypes[kind][data.type]
            || (kind === 'annotations' && tagFilterOn() && !window.FrameTrailAnnotationList.passesTags(data.tags, tagFilter, tagScheme()))
            || !!(Variables && !Variables.shows(data));
    }

    // Whether tags are chosen in the filter of the annotations' timeline.
    function tagFilterOn() {
        return tagFilter.tags.length > 0 || tagFilter.untagged;
    }

    function tagScheme() {
        var TagModel = FrameTrail.module('TagModel');
        return TagModel ? TagModel.getScheme() : null;
    }

    /**
     * I say whether the filters leave an item (an Overlay or Annotation) out of its timeline. The selected item
     * is never left out. Whoever else shows a timeline's items (the list of annotations) asks me.
     *
     * @method isFilteredOut
     * @param {Object} item
     * @param {String} kind "overlays" or "annotations"
     * @return {Boolean}
     */
    function isFilteredOut(item, kind) {
        return item !== focusOf(kind) && leavesOut(item.data, kind);
    }

    /**
     * I say whether a filter is on for a kind of items ("overlays" or "annotations").
     *
     * @method filtersActive
     * @param {String} kind
     * @return {Boolean}
     */
    function filtersActive(kind) {
        var Variables = FrameTrail.module('Variables');
        return !!hiddenTypes[kind] && (Object.keys(hiddenTypes[kind]).length > 0 || (kind === 'annotations' && tagFilterOn()) || !!(Variables && Variables.filtering));
    }

    // I mark what the filters leave out of a timeline. Only the timeline of the edit mode is filtered: any other
    // one loses its marks.
    function applyFilters(el) {

        var kind = currentKind();

        if (!kind || el !== timelineOf(kind)) {
            el.querySelectorAll('.timelineElement.filteredOut, .timelineElement.filterExempt').forEach(function(item) {
                item.classList.remove('filteredOut', 'filterExempt');
            });
            return;
        }

        var items = itemsOf(kind),
            focus = focusOf(kind);

        items.forEach(function(item) {
            if (seenItems.has(item)) { return; }
            seenItems.add(item);
            delete hiddenTypes[kind][item.data.type];
        });

        items.forEach(function(item) {
            if (!item.timelineElement) { return; }
            var out = leavesOut(item.data, kind);
            item.timelineElement.classList.toggle('filteredOut', out && item !== focus);
            item.timelineElement.classList.toggle('filterExempt', out && item === focus);
        });

        if (kind === 'annotations') {
            otherUsersBars().forEach(function(bar) {
                bar.classList.toggle('filteredOut', !!bar._originResourceData && leavesOut(bar._originResourceData, kind));
            });
        }

        updateFilterControls();

    }

    // I stack the edit mode's own timeline again, through its controller (which also keeps the selected item in view).
    function restackCurrent() {
        var kind = currentKind(),
            el   = kind && timelineOf(kind);
        if (el && el._ftStacked && controllerOf(kind)) {
            controllerOf(kind).stackTimelineView();
            return true;
        }
        return false;
    }

    /**
     * The controllers tell me when another item is selected: the selected item is never left out,
     * so the rows change when the filters would hide the one that was, or the one that is now.
     *
     * @method selectionChanged
     * @param {String} kind "overlays" or "annotations"
     * @param {Object} before the item selected before, or null
     * @param {Object} after the item selected now, or null
     */
    function selectionChanged(kind, before, after) {
        if (before === after || currentKind() !== kind) { return; }
        if ((before && leavesOut(before.data, kind)) || (after && leavesOut(after.data, kind))) {
            restackCurrent();
        }
    }

    /**
     * I have the timelines show what the items' conditions say now: Variables calls me when a
     * value, a condition or "Viewing as" changed.
     *
     * @method conditionsChanged
     */
    function conditionsChanged() {
        if (!initialized) { return; }
        if (!restackCurrent()) {
            renderMinimapItems();
            updateFilterControls();
        }
    }

    /**
     * I have the annotations' timeline (and the list of annotations) show what the tag filter lets through now:
     * the annotation panel calls me when an annotation's tags change (also by undo and redo), and TagModel when the
     * definitions change (a group's values). Without tags chosen only the button's counts change.
     *
     * @method tagsChanged
     */
    function tagsChanged() {
        if (!initialized) { return; }
        if (!(currentKind() === 'annotations' && tagFilterOn() && restackCurrent())) { updateFilterControls(); }
    }

    /**
     * I switch every filter off (a change of hypervideo).
     *
     * @method resetFilters
     */
    function resetFilters() {
        hiddenTypes = { overlays: {}, annotations: {} };
        seenItems   = new WeakSet();
        tagFilter   = { tags: [], untagged: false };
        closeFilterMenus();
        updateFilterControls();
    }

    // "Show all": every type checked again, no tag chosen, and every viewer's variant shown.
    function showAll() {
        var Variables = FrameTrail.module('Variables'),
            kind      = currentKind();
        if (kind) { hiddenTypes[kind] = {}; }
        tagFilter = { tags: [], untagged: false };
        if (Variables && Variables.filtering) {
            // Variables tells me (and the transcripts editor) through conditionsChanged()
            Variables.setFiltering(false);
        } else if (!restackCurrent()) {
            updateFilterControls();
        }
        if (filterOpen === 'types') { renderTypesMenu(); }
        if (filterOpen === 'tags') { renderTagsMenu(); }
    }

    // The types of a timeline's items, each with how many there are: [{ type, name, icon, count, hidden }], by name.
    function typesOf(kind) {

        var counts = {},
            list   = itemsOf(kind).map(function(item) { return item.data; });

        if (kind === 'annotations') {
            otherUsersBars().forEach(function(bar) { if (bar._originResourceData) { list.push(bar._originResourceData); } });
        }

        list.forEach(function(data) {
            if (!data || !data.type) { return; }
            counts[data.type] = (counts[data.type] || 0) + 1;
        });

        var Localization = FrameTrail.module('Localization');

        return Object.keys(counts).map(function(type) {
            var typeClass = FrameTrail.types['Resource' + type.charAt(0).toUpperCase() + type.slice(1)],
                icon      = typeClass && typeClass.prototype && typeClass.prototype.iconClass;
            return {
                type:   type,
                name:   Localization.typeName ? Localization.typeName(type) : type,
                icon:   icon || 'icon-doc',
                count:  counts[type],
                hidden: !!hiddenTypes[kind][type]
            };
        }).sort(function(a, b) { return String(a.name).localeCompare(String(b.name)); });

    }

    // The tags of the annotations' timeline (the user's own and the other users' bars), for the menu:
    // { untagged, entries: [{ id, value, defined, count }] } (FrameTrailAnnotationList.tagEntries).
    function tagsOf() {
        var lists = itemsOf('annotations').map(function(item) { return item.data && item.data.tags; });
        otherUsersBars().forEach(function(bar) { if (bar._originResourceData) { lists.push(bar._originResourceData.tags); } });
        return window.FrameTrailAnnotationList.tagEntries(lists, tagScheme());
    }

    // How many items the filters hide in the timeline of the edit mode.
    function hiddenCount() {
        var mode = FrameTrail.getState('editMode'),
            kind = currentKind();
        if (mode === 'transcripts') {
            var Transcripts = FrameTrail.module('TranscriptsEditor');
            return (Transcripts && Transcripts.hiddenCount) ? Transcripts.hiddenCount() : 0;
        }
        if (!kind) { return 0; }
        var count = itemsOf(kind).filter(function(item) { return isFilteredOut(item, kind); }).length;
        if (kind === 'annotations') {
            count += otherUsersBars().filter(function(bar) { return bar.classList.contains('filteredOut'); }).length;
        }
        return count;
    }

    // The buttons say what is filtered: lit while their filter is on, the types as "shown/all", and beside them
    // how many items are hidden with the way back ("Show all").
    function updateFilterControls() {

        if (!controlsContainer) { return; }

        var filters = controlsContainer.querySelector('.timelineFilters');
        if (!filters) { return; }

        var mode      = FrameTrail.getState('editMode'),
            kind      = currentKind(),
            Variables = FrameTrail.module('Variables'),
            viewer    = !!Variables && (kind !== null || mode === 'transcripts'),
            filtering = viewer && !!Variables.filtering,
            types     = kind ? typesOf(kind) : [],
            unchecked = types.filter(function(entry) { return entry.hidden; }).length,
            tagsOn    = kind === 'annotations' && tagFilterOn(),
            chosen    = tagFilter.tags.length + (tagFilter.untagged ? 1 : 0);

        var typesButton  = filters.querySelector('.timelineFilterButton[data-filter="types"]'),
            tagsButton   = filters.querySelector('.timelineFilterButton[data-filter="tags"]'),
            viewerButton = filters.querySelector('.timelineFilterButton[data-filter="viewer"]'),
            status       = filters.querySelector('.timelineFilterStatus'),
            showAllBtn   = filters.querySelector('.timelineFilterShowAll');

        typesButton.hidden = !kind;
        typesButton.classList.toggle('active', unchecked > 0);
        typesButton.querySelector('.timelineFilterCount').textContent = unchecked > 0 ? ((types.length - unchecked) + '/' + types.length) : '';

        tagsButton.hidden = kind !== 'annotations';
        tagsButton.classList.toggle('active', tagsOn);
        tagsButton.querySelector('.timelineFilterCount').textContent = tagsOn ? String(chosen) : '';

        viewerButton.hidden = !viewer;
        viewerButton.classList.toggle('active', filtering);

        var hidden = (unchecked > 0 || tagsOn || filtering) ? hiddenCount() : 0;

        status.hidden = hidden === 0;
        status.textContent = hidden > 0 ? labels['TimelineFilterHidden'].replace('%s', String(hidden)) : '';
        showAllBtn.hidden = !(unchecked > 0 || tagsOn || filtering);

    }

    function closeFilterMenus() {
        [filterMenu, filterPanel].forEach(function(menu) {
            if (menu && menu.matches(':popover-open')) { menu.hidePopover(); }
        });
        filterOpen = null;
    }

    // A menu of the filters: a popover in the player's element (so it keeps the editor's typography), made once.
    function filterPopover(className) {
        var menu = document.createElement('div');
        menu.className = className;
        menu.setAttribute('popover', 'auto');
        menu.addEventListener('toggle', function(evt) {
            if (evt.newState === 'closed' && !(filterMenu && filterMenu.matches(':popover-open')) && !(filterPanel && filterPanel.matches(':popover-open'))) {
                filterOpen = null;
            }
        });
        var target = FrameTrail.getState('target');
        try { target = (typeof target === 'string') ? document.querySelector(target) : target; } catch (e) { target = null; }
        (target || document.body).appendChild(menu);
        return menu;
    }

    // Below the button, its right edge on the button's; above it where there is no room below.
    function placeFilterPopover(menu, anchor) {
        var rect = anchor.getBoundingClientRect(),
            left = Math.max(4, Math.min(window.innerWidth - menu.offsetWidth - 4, rect.right - menu.offsetWidth)),
            top  = rect.bottom + 4;
        if (top + menu.offsetHeight > window.innerHeight - 4) { top = rect.top - menu.offsetHeight - 4; }
        menu.style.left = left + 'px';
        menu.style.top  = Math.max(4, top) + 'px';
    }

    function renderTypesMenu() {

        var kind = currentKind();
        if (!filterMenu || !kind) { return; }

        filterMenu.innerHTML = '';

        typesOf(kind).forEach(function(entry) {
            var row   = document.createElement('div'),
                check = document.createElement('span'),
                icon  = document.createElement('span'),
                name  = document.createElement('span'),
                count = document.createElement('span');
            row.className = 'timelineFilterType ft-menu-item' + (entry.hidden ? '' : ' checked');
            row.setAttribute('role', 'menuitemcheckbox');
            row.setAttribute('aria-checked', entry.hidden ? 'false' : 'true');
            check.className = entry.hidden ? 'icon-check-empty' : 'icon-check';
            icon.className  = 'timelineFilterTypeIcon ' + FrameTrailMarkup.classTokens(entry.icon);
            name.className  = 'timelineFilterTypeName';
            name.textContent = entry.name;
            count.className = 'timelineFilterTypeCount';
            count.textContent = String(entry.count);
            row.appendChild(check); row.appendChild(icon); row.appendChild(name); row.appendChild(count);
            row.addEventListener('click', function() {
                if (hiddenTypes[kind][entry.type]) { delete hiddenTypes[kind][entry.type]; } else { hiddenTypes[kind][entry.type] = true; }
                if (!restackCurrent()) { updateFilterControls(); }
                renderTypesMenu();
            });
            filterMenu.appendChild(row);
        });

        var separator = document.createElement('div');
        separator.className = 'ft-menu-separator';
        filterMenu.appendChild(separator);

        var all = document.createElement('div');
        all.className = 'timelineFilterAll ft-menu-item';
        all.textContent = labels['TimelineFilterShowAll'];
        all.addEventListener('click', function() {
            hiddenTypes[kind] = {};
            if (!restackCurrent()) { updateFilterControls(); }
            renderTypesMenu();
        });
        filterMenu.appendChild(all);

    }

    function openTypesMenu(anchor) {
        if (!currentKind()) { return; }
        if (!filterMenu) { filterMenu = filterPopover('ft-menu ft-menu-list timelineFilterMenu'); }
        closeFilterMenus();
        renderTypesMenu();
        filterMenu.showPopover();
        filterOpen = 'types';
        placeFilterPopover(filterMenu, anchor);
    }

    // A row of the tags menu: the check, the tag's colour (where it has one: TagModel.colorOf), its label, the count.
    function tagRow(className, text, count, checked, toggle) {
        var row   = document.createElement('div'),
            check = document.createElement('span'),
            dot   = document.createElement('span'),
            name  = document.createElement('span'),
            num   = document.createElement('span');
        row.className = 'timelineFilterTag ft-menu-item' + (className ? ' ' + className : '') + (checked ? ' checked' : '');
        row.setAttribute('role', 'menuitemcheckbox');
        row.setAttribute('aria-checked', checked ? 'true' : 'false');
        check.className = checked ? 'icon-check' : 'icon-check-empty';
        dot.className = 'timelineFilterTagDot';
        name.className = 'timelineFilterTagName';
        name.textContent = text;
        num.className = 'timelineFilterTagCount';
        num.textContent = String(count);
        row.appendChild(check); row.appendChild(dot); row.appendChild(name); row.appendChild(num);
        row.addEventListener('click', function() {
            toggle();
            if (!restackCurrent()) { updateFilterControls(); }
            renderTagsMenu();
        });
        return row;
    }

    // The tags of the annotations' timeline: "Without tags", then the tags in the order of the scheme, a group's
    // values beneath it, the tags nobody defines (any more) last. Chosen ones are checked; nothing checked is no filter.
    function renderTagsMenu() {

        if (!filterMenu || currentKind() !== 'annotations') { return; }

        filterMenu.innerHTML = '';

        var TagModel = FrameTrail.module('TagModel'),
            tags     = tagsOf(),
            chosen   = tagFilter.tags;

        // No annotation has a tag: nothing to choose
        if (!tags.entries.length && !tagFilterOn()) {
            var none = document.createElement('div');
            none.className = 'ft-menu-note';
            none.textContent = labels['TimelineFilterNoTags'];
            filterMenu.appendChild(none);
            return;
        }

        if (tags.untagged > 0 || tagFilter.untagged) {
            filterMenu.appendChild(tagRow('untagged', labels['TimelineFilterUntagged'], tags.untagged, tagFilter.untagged, function() {
                tagFilter = { tags: tagFilter.tags, untagged: !tagFilter.untagged };
            }));
            var between = document.createElement('div');
            between.className = 'ft-menu-separator';
            filterMenu.appendChild(between);
        }

        // A tag chosen that no annotation has any more stays in the list, so it can be unchecked
        var entries = tags.entries.slice();
        chosen.forEach(function(id) {
            if (!entries.some(function(entry) { return entry.id === id; })) {
                entries.push({ id: id, value: false, count: 0 });
            }
        });

        entries.forEach(function(entry) {
            var tag   = TagModel ? TagModel.getTag(entry.id) : { label: entry.id, known: false },
                color = (TagModel && tag.known) ? TagModel.colorOf(entry.id) : '',
                row   = tagRow((entry.value ? 'value' : '') + (tag.known ? '' : ' unknown'), tag.label, entry.count, chosen.indexOf(entry.id) !== -1, function() {
                    var list = tagFilter.tags.slice(),
                        at   = list.indexOf(entry.id);
                    if (at === -1) { list.push(entry.id); } else { list.splice(at, 1); }
                    tagFilter = { tags: list, untagged: tagFilter.untagged };
                });
            if (color) {
                var dot = row.querySelector('.timelineFilterTagDot');
                dot.classList.add('tagPickerDot');
                dot.style.setProperty('--tag-color', color);
            }
            row.setAttribute('title', tag.known ? (tag.description || tag.label) : labels['TagUnknown']);
            filterMenu.appendChild(row);
        });

        var separator = document.createElement('div');
        separator.className = 'ft-menu-separator';
        filterMenu.appendChild(separator);

        var all = document.createElement('div');
        all.className = 'timelineFilterAll ft-menu-item';
        all.textContent = labels['TimelineFilterShowAll'];
        all.addEventListener('click', function() {
            tagFilter = { tags: [], untagged: false };
            if (!restackCurrent()) { updateFilterControls(); }
            renderTagsMenu();
        });
        filterMenu.appendChild(all);

    }

    function openTagsMenu(anchor) {
        if (currentKind() !== 'annotations') { return; }
        if (!filterMenu) { filterMenu = filterPopover('ft-menu ft-menu-list timelineFilterMenu'); }
        closeFilterMenus();
        renderTagsMenu();
        filterMenu.showPopover();
        filterOpen = 'tags';
        placeFilterPopover(filterMenu, anchor);
    }

    function openViewerMenu(anchor) {
        var Editor = FrameTrail.module('VariablesEditor');
        if (!Editor || !Editor.renderViewerFilter) { return; }
        if (!filterPanel) { filterPanel = filterPopover('ft-menu timelineFilterPanel'); }
        closeFilterMenus();
        // Made anew each time: the values may have changed elsewhere (the Preview, the variables dialog)
        filterPanel.innerHTML = '';
        var header = document.createElement('div'),
            body   = document.createElement('div');
        header.className = 'ft-menu-header';
        header.textContent = labels['VariablesViewingAs'];
        body.className = 'ft-menu-body';
        body.appendChild(Editor.renderViewerFilter({ close: closeFilterMenus }));
        filterPanel.appendChild(header);
        filterPanel.appendChild(body);
        filterPanel.showPopover();
        filterOpen = 'viewer';
        placeFilterPopover(filterPanel, anchor);
    }

    // The filters' part of the zoom row, at its right: how many items are hidden and "Show all", then the buttons.
    function createFilterControls(wrapper) {

        var filters = document.createElement('div');
        filters.className = 'timelineFilters';

        var status = document.createElement('span');
        status.className = 'timelineFilterStatus';
        status.hidden = true;

        var all = document.createElement('button');
        all.type = 'button';
        all.className = 'button timelineFilterShowAll';
        all.textContent = labels['TimelineFilterShowAll'];
        all.hidden = true;
        all.addEventListener('click', showAll);

        filters.appendChild(status);
        filters.appendChild(all);

        [
            { filter: 'types',  icon: 'icon-filter',            label: labels['TimelineFilterTypes'], open: openTypesMenu },
            { filter: 'tags',   icon: 'icon-tag',               label: labels['TimelineFilterTags'],  open: openTagsMenu },
            { filter: 'viewer', icon: 'icon-data-unstructured', label: labels['VariablesViewingAs'],  open: openViewerMenu }
        ].forEach(function(entry) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'button timelineFilterButton';
            button.setAttribute('data-filter', entry.filter);
            button.setAttribute('aria-haspopup', 'true');
            button.innerHTML = '<span class="' + entry.icon + '"></span><span class="timelineFilterLabel"></span><span class="timelineFilterCount"></span>';
            button.querySelector('.timelineFilterLabel').textContent = entry.label;
            // A press on the button of the open menu closes it (the press itself dismisses the popover): it must not open again
            button.addEventListener('pointerdown', function() { filterWasOpen = filterOpen; });
            button.addEventListener('click', function() {
                var was = filterWasOpen;
                filterWasOpen = null;
                if (was === entry.filter) { closeFilterMenus(); return; }
                entry.open(button);
            });
            filters.appendChild(button);
        });

        wrapper.appendChild(filters);

    }

    function unload() {
        if (unsubscribeTags) { unsubscribeTags(); unsubscribeTags = null; }
        closeFilterMenus();
        if (filterMenu)  { filterMenu.remove();  filterMenu = null; }
        if (filterPanel) { filterPanel.remove(); filterPanel = null; }
    }


    /**
     * I scroll a stacked timeline so that the row of one of its elements is visible.
     *
     * The row is read from the element's inline "bottom" (what the stacking wrote), not from
     * where it is drawn: elements move to a new row in a transition.
     *
     * @method revealRow
     * @param {HTMLElement} itemElement A timeline element
     */
    function revealRow(itemElement) {

        var scroller = itemElement && itemElement.parentElement,
            el       = scroller && scroller.parentElement;

        if (!el || !el._ftStacked || !scroller.classList.contains('timelineScroller')) { return; }

        var rowsHeight = parseFloat(scroller.style.height),
            bottom     = parseFloat(itemElement.style.bottom);

        if (!isFinite(rowsHeight) || !isFinite(bottom)) { return; }

        var style     = getComputedStyle(itemElement),
            rowBottom = rowsHeight - bottom,
            rowTop    = rowBottom - itemElement.offsetHeight - (parseFloat(style.marginTop) || 0) - (parseFloat(style.marginBottom) || 0),
            margin    = 4;

        if (rowTop - margin < el.scrollTop) {
            el.scrollTop = Math.max(0, rowTop - margin);
        } else if (rowBottom + margin > el.scrollTop + el.clientHeight) {
            el.scrollTop = rowBottom + margin - el.clientHeight;
        }

        rememberRows(el);
        positionRowsThumb(el);

    }


    // How far a stacked timeline is scrolled, as the distance from its bottom: what a restack and a
    // change of its height keep (scrollTop would move the rows that are shown).
    function rememberRows(el) {
        if (!el._ftStacked) { return; }
        el._ftRowsFromBottom = Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
    }

    function keepRowsFromBottom(el) {
        el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight - (el._ftRowsFromBottom || 0));
    }

    // A stacked timeline's height changes with everything around it (the window, the minimap, other
    // users' timelines): which rows it shows, whether they fit, and where the thumb is, follow its size.
    function watchRows(el) {
        if (el._ftRowsObserver || typeof ResizeObserver === 'undefined') { return; }
        el._ftRowsObserver = new ResizeObserver(function() {
            keepRowsFromBottom(el);
            updateRowsBar(el);
        });
        el._ftRowsObserver.observe(el);
    }

    function forgetRows(el) {
        if (el._ftRowsObserver) {
            el._ftRowsObserver.disconnect();
            el._ftRowsObserver = null;
        }
        var bar = el.querySelector(':scope > .timelineRowsBar');
        if (bar) { bar.remove(); }
        el.classList.remove('rowsOverflow');
        el._ftStacked = false;
        el._ftRowsFromBottom = 0;
        el.scrollTop = 0;
    }

    // The thumb exists only while the rows do not fit
    function updateRowsBar(el) {

        var overflows = !!el._ftStacked && (el.scrollHeight - el.clientHeight > 1),
            bar       = el.querySelector(':scope > .timelineRowsBar');

        el.classList.toggle('rowsOverflow', overflows);

        if (!overflows) {
            if (bar) { bar.remove(); }
            return;
        }

        if (!bar) { createRowsBar(el); }
        positionRowsThumb(el);

    }

    function positionRowsThumb(el) {

        var thumb = el.querySelector(':scope > .timelineRowsBar > .timelineRowsThumb');
        if (!thumb) { return; }

        var view   = el.clientHeight,
            track  = view - 4,
            range  = el.scrollHeight - view,
            height = Math.max(16, Math.round(track * view / el.scrollHeight));

        thumb.style.height = height + 'px';
        thumb.style.top    = (2 + (track - height) * (range > 0 ? el.scrollTop / range : 0)) + 'px';

    }

    // The bar is an anchor without height that sticks to the timeline's top left corner while its
    // contents scroll either way; the thumb hangs at its right end. It comes before the scroller
    // (after it, it would be below the rows and never stick to the top), and is made here, after
    // registerTimeline() wrapped the timeline's children into the scroller.
    function createRowsBar(el) {

        var bar   = document.createElement('div'),
            thumb = document.createElement('div'),
            drag  = null;

        bar.className   = 'timelineRowsBar';
        thumb.className = 'timelineRowsThumb';
        bar.appendChild(thumb);
        el.insertBefore(bar, el.firstChild);

        thumb.addEventListener('pointerdown', function(evt) {
            if (evt.button !== undefined && evt.button !== 0) { return; }
            evt.preventDefault();
            evt.stopPropagation();
            drag = { y: evt.clientY, top: el.scrollTop, moved: false };
            thumb.setPointerCapture(evt.pointerId);
            thumb.classList.add('dragging');
        });

        thumb.addEventListener('pointermove', function(evt) {
            if (!drag) { return; }
            var track = el.clientHeight - 4 - thumb.offsetHeight;
            if (track <= 0) { return; }
            if (Math.abs(evt.clientY - drag.y) > 3) { drag.moved = true; }
            el.scrollTop = drag.top + (evt.clientY - drag.y) * (el.scrollHeight - el.clientHeight) / track;
        });

        var dragEnd = function() {
            // A drag of the thumb is not a click on the timeline (which would deselect)
            if (drag && drag.moved) { FrameTrail.module('ViewVideo').swallowNextClick(); }
            drag = null;
            thumb.classList.remove('dragging');
        };
        thumb.addEventListener('pointerup', dragEnd);
        thumb.addEventListener('pointercancel', dragEnd);
        thumb.addEventListener('click', function(evt) { evt.stopPropagation(); });

        return bar;

    }


    /**
     * Zoom in to next preset level.
     * @method zoomIn
     */
    function zoomIn() {
        var nextPreset = null;
        for (var i = 0; i < ZOOM_PRESETS.length; i++) {
            if (ZOOM_PRESETS[i] > zoomLevel) {
                nextPreset = ZOOM_PRESETS[i];
                break;
            }
        }
        setZoom(nextPreset || Math.min(zoomLevel * 2, MAX_ZOOM));
    }


    /**
     * Zoom out to previous preset level.
     * @method zoomOut
     */
    function zoomOut() {
        var prevPreset = null;
        for (var i = ZOOM_PRESETS.length - 1; i >= 0; i--) {
            if (ZOOM_PRESETS[i] < zoomLevel) {
                prevPreset = ZOOM_PRESETS[i];
                break;
            }
        }
        setZoom(prevPreset || Math.max(zoomLevel / 2, MIN_ZOOM));
    }


    /**
     * Scroll to make a specific time visible.
     * @method scrollToTime
     * @param {Number} time - Time in seconds, *relative* to the clip's in-point (0..duration)
     * @param {Boolean} center - If true, center the time
     */
    function scrollToTime(time, center) {
        if (registeredTimelines.length === 0) return;

        containerWidth = getVisibleContainerWidth();
        var scrollerWidth = containerWidth * zoomLevel;
        var timePixel = (time / duration) * scrollerWidth;

        if (center) {
            scrollPosition = timePixel - (containerWidth / 2);
        } else {
            // Only scroll if time is outside visible area
            var visibleStart = scrollPosition;
            var visibleEnd = scrollPosition + containerWidth;
            var margin = containerWidth * 0.1;

            if (timePixel < visibleStart + margin) {
                scrollPosition = timePixel - margin;
            } else if (timePixel > visibleEnd - margin) {
                scrollPosition = timePixel - containerWidth + margin;
            } else {
                return; // Already visible
            }
        }

        // Clamp
        var maxScroll = scrollerWidth - containerWidth;
        scrollPosition = Math.max(0, Math.min(scrollPosition, maxScroll));

        syncScroll();
    }


    /**
     * Create zoom controls UI.
     * @method createZoomControls
     */
    function createZoomControls() {
        var wrapper = document.createElement('div');
        wrapper.className = 'timelineZoomControlsWrapper';
        var controls = document.createElement('div');
        controls.className = 'timelineZoomControls';

        ZOOM_PRESETS.forEach(function(preset) {
            var label = preset === 1 ? 'Fit' : preset + 'x';
            var btn = document.createElement('button');
            btn.className = 'button timelineZoomPreset';
            btn.setAttribute('data-zoom', preset);
            btn.textContent = label;
            if (preset === zoomLevel) btn.classList.add('active');
            controls.appendChild(btn);
        });

        controls.addEventListener('click', function(e) {
            var btn = e.target.closest('.timelineZoomPreset');
            if (!btn) return;
            setZoom(parseFloat(btn.getAttribute('data-zoom')));
        });

        wrapper.appendChild(controls);
        createFilterControls(wrapper);
        controlsContainer.appendChild(wrapper);
        updateFilterControls();
    }


    /**
     * Update active state of zoom control buttons.
     * @method updateZoomControlsActive
     */
    function updateZoomControlsActive() {
        if (!controlsContainer) return;

        controlsContainer.querySelectorAll('.timelineZoomPreset').forEach(function(btn) { btn.classList.remove('active'); });
        var activeBtn = controlsContainer.querySelector('.timelineZoomPreset[data-zoom="' + zoomLevel + '"]');
        if (activeBtn) activeBtn.classList.add('active');
    }


    /**
     * Create time ruler UI.
     * @method createTimeRuler
     */
    function createTimeRuler() {
        var wrapper = document.createElement('div');
        wrapper.className = 'timelineRulerWrapper';
        var _rw = document.createElement('div');
        _rw.innerHTML = '<div class="timelineRuler"><div class="timelineRulerScroller"></div></div>';
        timeRulerElement = _rw.firstElementChild;

        updateTimeRuler();

        // Drag-to-scrub on time ruler (mouse + touch)
        var rulerScrubbing = false;
        var rulerSeek = function(e) {
            var rect = timeRulerElement.getBoundingClientRect();
            var x = e.clientX - rect.left + timeRulerElement.scrollLeft;
            var scrollerWidth = containerWidth * zoomLevel;
            // Clamp in relative space, then hand an absolute time to the controller
            var seekTime = Math.max(0, Math.min((x / scrollerWidth) * duration, duration));
            FrameTrail.module('HypervideoController').currentTime = toAbsolute(seekTime);
        };
        timeRulerElement.addEventListener('pointerdown', function(e) {
            if (e.button !== undefined && e.button !== 0) return;
            rulerScrubbing = true;
            timeRulerElement.setPointerCapture(e.pointerId);
            rulerSeek(e);
        });
        timeRulerElement.addEventListener('pointermove', function(e) {
            if (!rulerScrubbing) return;
            rulerSeek(e);
        });
        timeRulerElement.addEventListener('pointerup', function() { rulerScrubbing = false; });
        timeRulerElement.addEventListener('pointercancel', function() { rulerScrubbing = false; });

        wrapper.appendChild(timeRulerElement);
        controlsContainer.appendChild(wrapper);
    }


    /**
     * Update time ruler markers.
     * @method updateTimeRuler
     */
    function updateTimeRuler() {
        if (!timeRulerElement) return;

        var scroller = timeRulerElement.querySelector('.timelineRulerScroller');
        scroller.innerHTML = '';
        scroller.style.width = (zoomLevel * 100) + '%';

        var interval = getTimeInterval();

        for (var t = 0; t <= duration; t += interval) {
            var leftPercent = (t / duration) * 100;
            var marker = document.createElement('div');
            marker.className = 'timelineRulerMarker';
            marker.style.left = leftPercent + '%';
            marker.innerHTML = '<span class="timelineRulerLabel">' + formatTime(t) + '</span>';
            scroller.appendChild(marker);
        }

        // Re-add playhead indicator to ruler (scroller was emptied above)
        rulerPlayhead = document.createElement('div');
        rulerPlayhead.className = 'timelinePlayhead';
        rulerPlayhead.style.left = getPlayheadPercent() + '%';
        scroller.appendChild(rulerPlayhead);

        // Sync scroll
        timeRulerElement.scrollLeft = scrollPosition;
    }


    /**
     * Get appropriate time interval for ruler based on zoom level.
     * @method getTimeInterval
     * @return {Number}
     */
    function getTimeInterval() {
        if (containerWidth === 0 || duration === 0) return 30;

        var pixelsPerSecond = (containerWidth * zoomLevel) / duration;
        var intervals = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

        // Aim for markers roughly every 60-100 pixels
        for (var i = 0; i < intervals.length; i++) {
            if (intervals[i] * pixelsPerSecond >= 60) {
                return intervals[i];
            }
        }
        return intervals[intervals.length - 1];
    }


    /**
     * Format time for display.
     * @method formatTime
     * @param {Number} seconds
     * @return {String}
     */
    function formatTime(seconds) {
        var m = Math.floor(seconds / 60);
        var s = Math.floor(seconds % 60);
        return m + ':' + (s < 10 ? '0' : '') + s;
    }


    /**
     * Create minimap UI.
     * @method createMinimap
     */
    function createMinimap() {
        var wrapper = document.createElement('div');
        wrapper.className = 'timelineMinimapWrapper';
        minimapElement = document.createElement('div');
        minimapElement.className = 'timelineMinimap';
        var track = document.createElement('div');
        track.className = 'timelineMinimapTrack';
        minimapViewport = document.createElement('div');
        minimapViewport.className = 'timelineMinimapViewport';

        renderMinimapItems(track);

        minimapElement.append(track, minimapViewport);

        // Make viewport draggable (interact.js, x-axis only)
        interact(minimapViewport).draggable({
            listeners: {
                start: function(e) {
                    e.target.dataset.ftX = parseFloat(e.target.style.left) || e.target.offsetLeft || 0;
                },
                move: function(e) {
                    var x = parseFloat(e.target.dataset.ftX) + e.dx;
                    var parentWidth = minimapElement.offsetWidth;
                    var viewportWidth = minimapViewport.offsetWidth;
                    var maxLeft = parentWidth - viewportWidth;
                    if (maxLeft < 0) { maxLeft = 0; }
                    x = Math.max(0, Math.min(maxLeft, x));
                    e.target.style.left = x + 'px';
                    e.target.dataset.ftX = x;
                    if (maxLeft <= 0) { return; }
                    var scrollPercent = x / maxLeft;
                    var scrollerWidth = containerWidth * zoomLevel;
                    var maxScroll = scrollerWidth - containerWidth;
                    scrollPosition = scrollPercent * maxScroll;
                    syncScroll();
                }
            }
        });

        // Click on minimap to jump
        minimapElement.addEventListener('click', function(e) {
            if (e.target.classList.contains('timelineMinimapViewport')) return;

            var rect = minimapElement.getBoundingClientRect();
            var clickPercent = (e.clientX - rect.left) / rect.width;
            var time = clickPercent * duration;

            // time is relative: absolute for the controller, relative for scrollToTime
            FrameTrail.module('HypervideoController').currentTime = toAbsolute(time);
            scrollToTime(time, true);
        });

        updateMinimapViewport();

        wrapper.appendChild(minimapElement);
        controlsContainer.appendChild(wrapper);
    }


    /**
     * Render minimap item indicators.
     * @method renderMinimapItems
     * @param {HTMLElement} track - Optional track element, otherwise finds existing
     */
    function renderMinimapItems(track) {
        if (!track) {
            if (!minimapElement) return;
            track = minimapElement.querySelector('.timelineMinimapTrack');
        }

        track.innerHTML = '';

        getMinimapRanges().forEach(function(range) {
            var leftPercent = (range.start / duration) * 100;
            var cssWidth = (range.end != null)
                ? Math.max(((range.end - range.start) / duration) * 100, 0.3) + '%'
                : '10px';

            var el = document.createElement('div');
            el.className = 'timelineMinimapItem';
            el.style.left = leftPercent + '%';
            el.style.width = cssWidth;
            track.appendChild(el);
        });

        // Use CollisionDetection to stack items (same mechanism as timelines)
        CollisionDetection(track, { spacing: 0, includeVerticalMargins: true, containerPadding: MINIMAP_PADDING });

        // CollisionDetection counts margin-bottom in height, which adds extra space
        // below the bottom row. Subtract it so top and bottom padding are equal.
        var firstItem = track.querySelector('.timelineMinimapItem');
        var itemMargin = 0;
        if (firstItem) {
            itemMargin = parseFloat(getComputedStyle(firstItem).marginBottom) || 0;
        }
        var trackHeight = Math.max(track.offsetHeight - itemMargin, 12);

        // More rows than fit: the same rows, thinner and closer together, so that the minimap
        // keeps its height however many items overlap (it took 210 px for 29 rows).
        if (trackHeight > MINIMAP_MAX_HEIGHT) {
            var items = Array.from(track.querySelectorAll('.timelineMinimapItem')),
                rows  = items.reduce(function(most, item) { return Math.max(most, (item._cdLevel || 0) + 1); }, 1),
                pitch = (MINIMAP_MAX_HEIGHT - 2 * MINIMAP_PADDING) / rows,
                thick = Math.max(1, Math.min(4, pitch - 1));

            items.forEach(function(item) {
                item.style.bottom       = (MINIMAP_PADDING + (item._cdLevel || 0) * pitch) + 'px';
                item.style.height       = thick + 'px';
                item.style.marginBottom = '0';
            });

            trackHeight = MINIMAP_MAX_HEIGHT;
            track.style.height = trackHeight + 'px';
        }

        minimapElement.style.height = trackHeight + 'px';
    }


    /**
     * Get all timeline items for minimap.
     * @method getAllItems
     * @return {Array}
     */
    function getAllItems() {
        var HypervideoModel = FrameTrail.module('HypervideoModel');
        var editMode = FrameTrail.getState('editMode');

        switch (editMode) {
            case 'overlays':
            case 'annotations':
                // What the timeline shows: all overlays, or the current user's annotations, without what the filters leave out
                return itemsOf(editMode).filter(function(item) { return !isFilteredOut(item, editMode); });
            case 'chapters':
                return HypervideoModel.chapters || [];
            default:
                // Another edit mode (an extension's): it has no timeline of its own
                return [];
        }
    }


    /**
     * Get the time spans the minimap should draw, in *relative* time.
     *
     * Chapters are the special case: they store only a start, and a chapter runs
     * up to the next one's start (the last to the end of the video), so their
     * extent has to be derived here — the same rule ChaptersController.layoutChapters
     * and Chapter.updateTimelineElement apply. Without this they would have no
     * end at all and get drawn as fixed-width stubs.
     *
     * @method getMinimapRanges
     * @private
     * @return {Array} array of { start, end } with end possibly null
     */
    function getMinimapRanges() {

        // Cues are not items: the transcripts editor hands over their spans (absolute times).
        if (FrameTrail.getState('editMode') === 'transcripts') {

            return FrameTrail.module('TranscriptsEditor').cueRanges().map(function(range) {
                return { start: toRelative(range.start), end: toRelative(range.end) };
            });

        }

        if (FrameTrail.getState('editMode') === 'chapters') {

            var sorted = FrameTrail.module('ChaptersController').getSortedChapters(),
                videoEnd = FrameTrail.module('HypervideoModel').offsetIn + duration;

            return sorted.map(function(chapter, index) {
                var nextStart = (index + 1 < sorted.length) ? sorted[index + 1].data.start : videoEnd;
                return {
                    start: toRelative(chapter.data.start),
                    end:   toRelative(nextStart)
                };
            });

        }

        return getAllItems().map(function(item) {
            return {
                start: toRelative(item.data.start),
                end:   (item.data.end != null) ? toRelative(item.data.end) : null
            };
        });

    }


    /**
     * Update minimap viewport position and size.
     * @method updateMinimapViewport
     */
    function updateMinimapViewport() {
        if (!minimapElement || !minimapViewport) return;

        var minimapWidth = minimapElement.offsetWidth;

        if (zoomLevel <= 1 || minimapWidth === 0) {
            minimapViewport.style.width = '100%';
            minimapViewport.style.left = '0';
            return;
        }

        var viewportWidthPercent = (1 / zoomLevel) * 100;
        var scrollerWidth = containerWidth * zoomLevel;
        var maxScroll = scrollerWidth - containerWidth;

        var scrollPercent = maxScroll > 0 ? scrollPosition / maxScroll : 0;
        var maxLeft = minimapWidth * (1 - (1 / zoomLevel));
        var viewportLeft = scrollPercent * maxLeft;

        minimapViewport.style.width = viewportWidthPercent + '%';
        minimapViewport.style.left = viewportLeft + 'px';
    }


    /**
     * Refresh minimap when items change.
     * @method refreshMinimap
     */
    function refreshMinimap() {
        renderMinimapItems();
        // Whoever changed the items says so here: the filters' count follows
        updateFilterControls();
    }


    /**
     * Handle window resize.
     * @method onViewSizeChanged
     */
    function onViewSizeChanged() {
        if (!initialized) return;

        if (registeredTimelines.length > 0) {
            containerWidth = getVisibleContainerWidth();
        }

        updateTimeRuler();
        updateMinimapViewport();
    }


    // Public interface
    return {

        // Note: init/destroy are called explicitly from ViewVideo.initEditMode()
        // and ViewVideo.leaveEditMode(). No onChange.editMode handler needed
        // (would cause double-destruction).
        onChange: {
            viewSizeChanged: onViewSizeChanged,
            editMode: function() {
                closeFilterMenus();
                if (initialized) { refreshMinimap(); updateFilterControls(); }
            }
        },

        onUnload: unload,

        initEditTimelines:      initEditTimelines,
        destroyEditTimelines:   destroyEditTimelines,

        setZoom:                setZoom,
        zoomIn:                 zoomIn,
        zoomOut:                zoomOut,

        syncScroll:             syncScroll,
        scrollToTime:           scrollToTime,
        registerFollowerTimeline: registerFollowerTimeline,

        refreshMinimap:         refreshMinimap,
        setupPreviewPopup:      setupPreviewPopup,

        stackTimeline:          stackTimeline,
        unstackTimeline:        unstackTimeline,
        revealRow:              revealRow,

        conditionsChanged:      conditionsChanged,
        selectionChanged:       selectionChanged,
        filtersActive:          filtersActive,
        isFilteredOut:          isFilteredOut,
        resetFilters:           resetFilters,
        tagsChanged:            tagsChanged,
        formatTime:             formatTime,

        /**
         * @attribute initialized
         * @type Boolean
         * @readOnly
         */
        get initialized()       { return initialized },

        /**
         * @attribute zoomLevel
         * @type Number
         * @readOnly
         */
        get zoomLevel()         { return zoomLevel },

        /**
         * @attribute ZOOM_PRESETS
         * @type Array
         * @readOnly
         */
        get ZOOM_PRESETS()      { return ZOOM_PRESETS }

    };

});
