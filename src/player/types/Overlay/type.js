/**
 * @module Player
 */


/**
 * I am the type definition of an Overlay.
 *
 * An Overlay displays the content of any type of {{#crossLink "Resource"}}Resource{{/crossLink}}
 * in a separate layer on top of the video.
 *
 * Overlays are managed by the {{#crossLink "OverlaysController"}}OverlaysController{{/crossLink}}.
 *
 * @class Overlay
 * @category TypeDefinition
 */



FrameTrail.defineType(

    'Overlay',

    function (FrameTrail) {
        return {
            constructor: function(data){

                this.labels = FrameTrail.module('Localization').labels;

                this.data = data;

                this.normalizeData();

                this.resourceItem = FrameTrail.newObject(
                    ('Resource' + data.type.charAt(0).toUpperCase() + data.type.slice(1)),
                    data
                )


                if ( (this.data.type == 'video' || this.data.type == 'audio') && this.data.attributes.autoPlay ) {

                    this.syncedMedia = true;

                }


                var _teWrapper = document.createElement('div');
                _teWrapper.innerHTML = '<div class="timelineElement" data-type="'+ FrameTrailMarkup.escapeAttribute(this.data.type) +'"><div class="timelineElementIcon"></div><div class="timelineElementLabel"></div><div class="previewWrapper"></div></div>';
                this.timelineElement = _teWrapper.firstElementChild;
                this.overlayElement = document.createElement('div');
                this.overlayElement.className = 'overlayElement';

                // Transitions animate this layer only, never the overlay box: the box
                // keeps its hover transform, selection outline and resize handles, and
                // .resourceDetail keeps the transform scaleOverlayElement() writes.
                this.animationLayer = document.createElement('div');
                this.animationLayer.className = 'overlayAnimationLayer';
                this.overlayElement.appendChild(this.animationLayer);


            },
            prototype: {
                /**
                 * I hold the data object of an Overlay, which is stored in the {{#crossLink "Database"}}Database{{/crossLink}} and saved in the hypervideos's overlays.json file.
                 * @attribute data
                 * @type {}
                 */
                data:                   {},

                /**
                 * I hold the Resource object of the overlay.
                 * @attribute resourceItem
                 * @type Resource
                 */
                resourceItem:           {},

                /**
                 * I signal wether the time-based content of myself should be played synchronized with the main video.
                 * I am set to true during construction, when my resource type is video and my data.attributes.autoPlay is also true.
                 * This can be changed later in the {{#crossLink "ResourceVideo/renderPropertiesControls:method"}}ResourceVideo/renderPropertiesControls{{/crossLink}}.
                 *
                 * Se also {{#crossLink "Overlay/setSyncedMedia:method"}}Overlay/setSyncedMedia(){{/crossLink}}
                 *
                 * @attribute syncedMedia
                 * @type Boolean
                 */
                syncedMedia:            false,

                /**
                 * I store my state, wether I am "active" (this is, when I am displayed and my timelineElement is highlighted) or not active (invisible).
                 * @attribute activeState
                 * @type Boolean
                 */
                activeState:            false,

                /**
                 * I store my state, wether I am "in focus" or not. See also:
                 * * {{#crossLink "Overlay/gotInFocus:method"}}Overlay/gotInFocus(){{/crossLink}}
                 * * {{#crossLink "Overlay/removedFromFocus:method"}}Overlay/removedFromFocus(){{/crossLink}}
                 * * {{#crossLink "OverlaysController/overlayInFocus:attribute"}}OverlaysController/overlayInFocus{{/crossLink}}
                 * @attribute permanentFocusState
                 * @type Boolean
                 */
                permanentFocusState:    false,

                /**
                 * I hold the timelineElement (a plain HTMLElement), which indicates my start and end time.
                 * @attribute timelineElement
                 * @type HTMLElement
                 */
                timelineElement:        null,

                /**
                 * I hold the overlayElement (a plain HTMLElement), which displays my content on top of the video.
                 * @attribute overlayElement
                 * @type HTMLElement
                 */
                overlayElement:         null,


                /**
                 * I bring my data into the shape the rest of me expects: events and attributes as objects, keyframes only when there are some, rotation as a number other than 0, or not at all.
                 *
                 * @method normalizeData
                 */
                normalizeData: function () {

                    // compatibility fix
                    if ( !this.data.events || Array.isArray(this.data.events) ) {
                        this.data.events = {};
                    }

                    if ( !this.data.attributes || Array.isArray(this.data.attributes) ) {
                        this.data.attributes = {};
                    }

                    if (!Array.isArray(this.data.keyframes) || !this.data.keyframes.length) {
                        delete this.data.keyframes;
                    }

                    if (!isFinite(parseFloat(this.data.rotation)) || parseFloat(this.data.rotation) === 0) {
                        delete this.data.rotation;
                    } else {
                        this.data.rotation = parseFloat(this.data.rotation);
                    }

                },


                /**
                 * I render my DOM elements ({{#crossLink "Overlay/timelineElement:attribute"}}Overlay/timelineElement{{/crossLink}}
                 * and {{#crossLink "Overlay/overlayElement:attribute"}}Overlay/overlayElement{{/crossLink}}) into the DOM.
                 *
                 * I am called, when the Overlay is initialized. My counterpart ist {{#crossLink "Overlay/removeFromDOM:method"}}Overlay/removeFromDOM{{/crossLink}}.
                 *
                 * @method renderInDOM
                 */
                renderInDOM: function () {

                    var ViewVideo = FrameTrail.module('ViewVideo');

                    var timelineScroller = ViewVideo.OverlayTimeline.querySelector('.timelineScroller');
                    (timelineScroller || ViewVideo.OverlayTimeline).appendChild(this.timelineElement);
                    ViewVideo.OverlayContainer.appendChild(this.overlayElement);

                    this.updateLabel();

                    var newOverlayContent = this.resourceItem.renderContent();
                    this.getContentHost().append(newOverlayContent);

                    this.updateTimelineElement();
                    this.updateOverlayElement();


                    if (this.syncedMedia) {
                        this.setSyncedMedia(true);
                    }

                    // newOverlayContent may be a DOM element — use querySelector
                    var newOverlayMediaElement = (newOverlayContent && typeof newOverlayContent.querySelector === 'function')
                        ? newOverlayContent.querySelector('video, audio')
                        : null;

                    if (   this.syncedMedia
                        && newOverlayMediaElement instanceof HTMLMediaElement) {

                        this.prepareSyncedHTML5Media(newOverlayMediaElement);

                    }



                    this._brushInHandler  = this.brushIn.bind(this);
                    this._brushOutHandler = this.brushOut.bind(this);
                    this.timelineElement.addEventListener('mouseenter', this._brushInHandler);
                    this.timelineElement.addEventListener('mouseleave', this._brushOutHandler);
                    this.overlayElement.addEventListener('mouseenter', this._brushInHandler);
                    this.overlayElement.addEventListener('mouseleave', this._brushOutHandler);

                    if (this.data.events.onReady) {
                        try {
                            var readyEvent = new Function('FrameTrail', 'hypervideo', this.data.events.onReady);
                            readyEvent.call(this, FrameTrail, FrameTrail.module('HypervideoController'));
                        } catch (exception) {
                            // could not parse and compile JS code!
                            console.warn(this.labels['MessageEventHandlerContainsErrors']+ ': '+ exception.message);
                        }
                    }

                    var _self = this;

                    this.updateHoverStyle();

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.attach(this);
                    }

                    // Scaled types follow their box when box motion animates its size
                    if (window.ResizeObserver && (this.isScaledType() || this.hasShrinkToFit())) {
                        this._resizeObserver = new ResizeObserver(function() {
                            _self.scaleOverlayElement();
                        });
                        this._resizeObserver.observe(this.overlayElement);
                    }

                    // Content that shrinks to fit is measured again once the fonts are there
                    if (this.hasShrinkToFit() && document.fonts && document.fonts.ready) {
                        document.fonts.ready.then(function() {
                            if (_self.overlayElement && _self.overlayElement.isConnected) { _self.scaleOverlayElement(); }
                        });
                    }

                    this.overlayElement.addEventListener('click', function(evt) {
                        var self = _self;
                        if (FrameTrail.getState('editMode') != 'overlays') {
                            FrameTrail.triggerEvent('overlayClick', {
                                name: self.data.name,
                                type: self.data.type,
                                start: self.data.start,
                                end: self.data.end
                            });
                        }
                        if (self.data.events.onClick && FrameTrail.getState('editMode') != 'overlays') {
                            try {
                                var clickEvent = new Function('FrameTrail', 'hypervideo', self.data.events.onClick);
                                clickEvent.call(self, FrameTrail, FrameTrail.module('HypervideoController'));
                            } catch (exception) {
                                // could not parse and compile JS code!
                                console.warn(self.labels['MessageEventHandlerContainsErrors']+ ': '+ exception.message);
                            }
                        }

                    });



                },


                /**
                 * I show my thumbnail, icon and label in my timelineElement.
                 *
                 * @method updateLabel
                 */
                updateLabel: function () {

                    // While hovered, the preview is shown from a popup on the body (TimelineController)
                    var previewWrapper = this.timelineElement.querySelector('.previewWrapper')
                        || (this.timelineElement.dataset.previewDetached && document.querySelector('body > .previewPopupWrapper .previewWrapper'));
                    if (previewWrapper) {
                        previewWrapper.innerHTML = '';
                        previewWrapper.append(this.resourceItem.renderThumb());
                    }

                    // Set icon from resourceItem
                    this.timelineElement.querySelector('.timelineElementIcon').innerHTML =
                        '<span class="' + this.resourceItem.iconClass + '"></span>';

                    // Set label from resourceItem
                    this.timelineElement.querySelector('.timelineElementLabel').textContent =
                        this.resourceItem.getDisplayLabel();

                },


                /**
                 * I take over new data — all of it; my type stays — and show it. My data object stays the same one, since the Database and my resource item hold it.
                 *
                 * @method replaceData
                 * @param {Object} data
                 */
                replaceData: function (data) {

                    var self = this;

                    Object.keys(this.data).forEach(function(key) { delete self.data[key]; });
                    Object.keys(data).forEach(function(key) {
                        if (data[key] !== undefined) {
                            self.data[key] = JSON.parse(JSON.stringify(data[key]));
                        }
                    });

                    this.normalizeData();

                    this.applyState({}, { rerender: true });
                    this.updateLabel();

                    // The content was rendered anew, and with it the media element I play in sync.
                    if (this.syncedMedia) {
                        this.setSyncedMedia(true);
                        if (this.mediaElement instanceof HTMLMediaElement) {
                            this.prepareSyncedHTML5Media(this.mediaElement);
                        }
                    }

                },


                /**
                 * I prepare the event listeners for a synced HTML5 video or audio used as overlay.
                 *
                 * @method prepareSyncedHTML5Media
                 * @param {HTMLMediaElement} newOverlayMedia
                 */
                prepareSyncedHTML5Media: function (newOverlayMedia) {

                    var self = this,
                        HypervideoController = FrameTrail.module('HypervideoController'),
                        timeout = null;

                    newOverlayMedia.addEventListener('loadstart', function(evt) {
                        // load start
                        //console.log('loadstart');
                    });

                    newOverlayMedia.addEventListener('loadedmetadata', function(evt) {
                        FrameTrail.changeState('videoWorking', false);
                        newOverlayMedia.addEventListener('waiting', checkForStall);
                        newOverlayMedia.addEventListener('seeking', function(evt) {
                            FrameTrail.changeState('videoWorking', true);
                        });
                        newOverlayMedia.addEventListener('seeked', function(evt) {
                            FrameTrail.changeState('videoWorking', false);
                        });
                        newOverlayMedia.addEventListener('play', function(evt) {
                            FrameTrail.changeState('videoWorking', false);
                        });
                        newOverlayMedia.addEventListener('pause', function(evt) {
                            FrameTrail.changeState('videoWorking', false);
                        });
                    });

                    newOverlayMedia.setAttribute('preload', 'none');
                    //newOverlayMedia.load();

                    function checkForStall() {

                        if (self.activeState) {

                            if (newOverlayMedia.readyState > 0) {
                                HypervideoController.playbackStalled(false, self);
                            } else {
                                HypervideoController.playbackStalled(true, self);
                                if (timeout) {
                                    window.clearTimeout(timeout);
                                }
                                timeout = window.setTimeout(checkForStall, 1000);
                            }

                        } else {
                            HypervideoController.playbackStalled(false, self);
                        }

                    }

                },


                /**
                 * I remove my DOM elements ({{#crossLink "Overlay/timelineElement:attribute"}}Overlay/timelineElement{{/crossLink}}
                 * and {{#crossLink "Overlay/overlayElement:attribute"}}Overlay/overlayElement{{/crossLink}}) from the DOM.
                 *
                 * I am called when the Overlay is to be deleted.
                 *
                 * @method removeFromDOM
                 */
                removeFromDOM: function () {

                    var TextInlineEditor = FrameTrail.module('TextInlineEditor');
                    if (TextInlineEditor && TextInlineEditor.isEditing(this)) {
                        TextInlineEditor.stop({ discard: true });
                    }

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.detach(this);
                    }

                    this.releaseObservers();

                    this.timelineElement.remove();
                    this.overlayElement.remove();

                },

                /**
                 * I let go of what watches my box and my content (the ResizeObservers
                 * of scaling and fitting, my type's own: an outline, a label, a map),
                 * when I am removed and when the OverlaysController is unloaded.
                 *
                 * @method releaseObservers
                 */
                releaseObservers: function () {

                    if (this._resizeObserver) {
                        this._resizeObserver.disconnect();
                        this._resizeObserver = null;
                    }
                    this.watchFitRoot(null);

                    var detail = this.overlayElement.querySelector('.resourceDetail');
                    if (detail && detail._ftCleanup) {
                        detail._ftCleanup();
                        detail._ftCleanup = null;
                    }

                },

                /**
                 * I return the element my content (.resourceDetail) lives in: the
                 * animation layer inside my overlayElement.
                 *
                 * @method getContentHost
                 * @return HTMLElement
                 */
                getContentHost: function () {

                    return this.animationLayer || this.overlayElement;

                },

                /**
                 * I tell the OverlayAnimator that my content was re-rendered or edited,
                 * so text reveals and content animations are rebuilt (debounced).
                 *
                 * @method contentChanged
                 */
                contentChanged: function () {

                    var self = this;

                    window.clearTimeout(this._contentChangedTimer);
                    this._contentChangedTimer = window.setTimeout(function() {
                        var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                        if (OverlayAnimator) {
                            OverlayAnimator.invalidate(self);
                        }
                    }, 100);

                },

                /**
                 * I replace my rendered content with a fresh render of my resource item,
                 * e.g. after an attribute changed that the content markup depends on.
                 *
                 * @method rerenderContent
                 */
                rerenderContent: function () {

                    var host = this.getContentHost(),
                        oldDetail = host.querySelector('.resourceDetail'),
                        newDetail = this.resourceItem.renderContent();

                    if (oldDetail) {
                        if (oldDetail._ftCleanup) { oldDetail._ftCleanup(); }
                        host.replaceChild(newDetail, oldDetail);
                    } else {
                        host.appendChild(newDetail);
                    }

                    this.updateOverlayElement();
                    this.scaleOverlayElement();

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.invalidate(this);
                    }

                    var FreeformShapeEditor = FrameTrail.module('FreeformShapeEditor');
                    if (FreeformShapeEditor) {
                        FreeformShapeEditor.refresh(this);
                    }

                },


                /* ---------------------------------------------------------- */
                /*  Box motion (keyframed position / size / rotation)         */
                /* ---------------------------------------------------------- */

                /**
                 * I tell whether my box moves (has keyframes).
                 * @method hasKeyframes
                 * @return {Boolean}
                 */
                hasKeyframes: function () {

                    return !!(this.data.keyframes && this.data.keyframes.length);

                },

                /**
                 * I return the current playhead time (absolute seconds).
                 * @method playheadTime
                 * @return {Number}
                 */
                playheadTime: function () {

                    var HypervideoController = FrameTrail.module('HypervideoController');
                    return HypervideoController ? HypervideoController.currentTime : this.data.start;

                },

                /**
                 * I return the time my box is edited at: the playhead, clamped to my
                 * span. Outside my span, where I am shown as a ghost, that is the
                 * nearest span edge, which is also where the ghost's box is sampled.
                 * @method editTime
                 * @return {Number}
                 */
                editTime: function () {

                    return Math.max(this.data.start, Math.min(this.data.end, this.playheadTime()));

                },

                /**
                 * I return the index of my keyframe at time t (within the 0.1 s a
                 * keyframe snaps to), or -1.
                 * @method keyframeIndexAt
                 * @param {Number} t
                 * @return {Number}
                 */
                keyframeIndexAt: function (t) {

                    var kfs = this.data.keyframes || [];
                    for (var i = 0; i < kfs.length; i++) {
                        if (Math.abs(kfs[i].t - t) <= 0.1) {
                            return i;
                        }
                    }
                    return -1;

                },

                /**
                 * I return my box at time t: sampled from my keyframes, or my position
                 * (and rotation).
                 * @method getRectAt
                 * @param {Number} t
                 * @return {Object} { top, left, width, height } in percent, rotation in degrees
                 */
                getRectAt: function (t) {

                    if (!this.hasKeyframes()) {
                        return {
                            top:      this.data.position.top,
                            left:     this.data.position.left,
                            width:    this.data.position.width,
                            height:   this.data.position.height,
                            rotation: this.data.rotation || 0
                        };
                    }

                    var Lib = FrameTrail.module('AnimationLibrary'),
                        box = Lib.sampleKeyframes(this.data.keyframes, t);
                    return { left: box[0], top: box[1], width: box[2], height: box[3], rotation: Lib.sampleRotation(this.data.keyframes, t) };

                },

                /**
                 * I return my rotation (degrees) at time t: sampled from my keyframes,
                 * or my static rotation.
                 * @method getRotationAt
                 * @param {Number} t
                 * @return {Number}
                 */
                getRotationAt: function (t) {

                    if (!this.hasKeyframes()) {
                        return this.data.rotation || 0;
                    }
                    return FrameTrail.module('AnimationLibrary').sampleRotation(this.data.keyframes, t);

                },

                /**
                 * While my box moves, my position is the union box of the track within
                 * my span (that is also what the FragmentSelector's xywh says).
                 * @method syncPositionFromKeyframes
                 */
                syncPositionFromKeyframes: function () {

                    if (!this.hasKeyframes()) { return; }

                    var union = FrameTrail.module('AnimationLibrary').unionBox(this.data.keyframes, this.data.start, this.data.end);
                    this.data.position.top    = union.top;
                    this.data.position.left   = union.left;
                    this.data.position.width  = union.width;
                    this.data.position.height = union.height;

                },

                /**
                 * I tell whether my outline changes with my keyframes: every keyframe
                 * carries an outline that fits the others (FrameTrailKeyframes.morphs).
                 * Only a freeform hotspot shows it.
                 * @method hasKeyframeOutlines
                 * @return {Boolean}
                 */
                hasKeyframeOutlines: function () {

                    return this.hasKeyframes() && FrameTrail.module('AnimationLibrary').morphs(this.data.keyframes);

                },

                /**
                 * While my outline changes with my keyframes, my attributes hold the
                 * outline of the first keyframe (the type writes it: points, and the
                 * path derived from them). It is to the outline what my position is to
                 * the box: what a consumer shows that does not know the keyframes.
                 * @method syncOutlineFromKeyframes
                 * @return {Boolean} whether my attributes changed
                 */
                syncOutlineFromKeyframes: function () {

                    if (!this.hasKeyframeOutlines() || !this.resourceItem || typeof this.resourceItem.setFreeformPoints !== 'function') {
                        return false;
                    }
                    return this.resourceItem.setFreeformPoints(this.data.attributes, this.data.keyframes[0].points);

                },

                /**
                 * I apply a new box. Without box motion it becomes my position; with box
                 * motion it becomes (or updates) the keyframe at the playhead (clamped to
                 * my span, see editTime). Without rect.rotation my rotation is kept.
                 * While my height follows my content, the height is measured anew.
                 * @method setRect
                 * @param {Object} rect { top, left, width, height } in percent, rotation? in degrees
                 */
                setRect: function (rect) {

                    if (rect.rotation === undefined || !isFinite(rect.rotation)) {
                        rect = Object.assign({}, rect, { rotation: this.getRotationAt(this.editTime()) });
                    }

                    if (this.hasKeyframes()) {
                        this.upsertKeyframe(this.editTime(), rect);
                    } else {
                        this.data.position.top    = rect.top;
                        this.data.position.left   = rect.left;
                        this.data.position.width  = rect.width;
                        this.data.position.height = rect.height;
                        this.setStaticRotation(rect.rotation);
                    }

                    this.updateOverlayElement();
                    this.scaleOverlayElement();
                    this.fitToContent();

                },

                /**
                 * I write a keyframe at time t, replacing one within 0.1 s.
                 * @method upsertKeyframe
                 * @param {Number} t
                 * @param {Object} rect
                 */
                upsertKeyframe: function (t, rect) {

                    var kfs  = (this.data.keyframes || []).slice(),
                        xywh = [rect.left, rect.top, rect.width, rect.height],
                        r    = (rect.rotation !== undefined) ? rect.rotation : this.getRotationAt(t),
                        idx  = this.keyframeIndexAt(t);

                    if (idx !== -1) {
                        // The rest of the keyframe stays: its easing, its outline
                        kfs[idx] = Object.assign({}, kfs[idx], { xywh: xywh, r: r });
                    } else {
                        // A new keyframe gets the outline of its time in setKeyframes()
                        kfs.push({ t: t, xywh: xywh, r: r });
                    }

                    this.setKeyframes(kfs);

                },

                /**
                 * I set my rotation while my box does not move (0 removes it).
                 * @method setStaticRotation
                 * @param {Number} rotation degrees
                 */
                setStaticRotation: function (rotation) {

                    rotation = Math.round(parseFloat(rotation) * 100) / 100;
                    if (isFinite(rotation) && rotation !== 0) {
                        this.data.rotation = rotation;
                    } else {
                        delete this.data.rotation;
                    }

                },

                /**
                 * I replace my keyframes (normalised), keep my position in sync and
                 * refresh markers and animation.
                 *
                 * While my outline changes with my keyframes (a freeform hotspot's:
                 * every keyframe has points, see FrameTrailKeyframes.morphs), a keyframe
                 * that comes without an outline gets the one of its time. So whoever
                 * makes a keyframe (a box change at the playhead, the keyframe toggle)
                 * or rebuilds one need not know about outlines, and the outline goes on
                 * changing. options.inherit === false leaves such keyframes as they are:
                 * that is how the outline stops changing (FreeformShapeEditor, Draw shape).
                 *
                 * @method setKeyframes
                 * @param {Array} kfs
                 * @param {Object} options (optional) { inherit: false }
                 */
                setKeyframes: function (kfs, options) {

                    var Lib = FrameTrail.module('AnimationLibrary');

                    if (kfs && !(options && options.inherit === false)) {
                        kfs = Lib.inheritPoints(kfs, this.data.keyframes);
                    }

                    var normalized = Lib.normalizeKeyframes(kfs);

                    if (normalized) {
                        this.data.keyframes = normalized;
                        this.syncPositionFromKeyframes();
                        this.syncOutlineFromKeyframes();
                    } else {
                        delete this.data.keyframes;
                    }

                    this.updateOverlayElement();
                    this.scaleOverlayElement();
                    this.renderKeyframeMarkers();

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.invalidate(this);
                    }

                },

                /**
                 * I switch box motion on (first keyframe at the playhead, clamped to my
                 * span, from my current position and rotation) or off (my position and
                 * rotation become the box at the playhead).
                 * @method setMotionEnabled
                 * @param {Boolean} enabled
                 */
                setMotionEnabled: function (enabled) {

                    var t = this.editTime();

                    if (enabled && !this.hasKeyframes()) {
                        var rotation = this.data.rotation || 0;
                        delete this.data.rotation;
                        this.setKeyframes([{
                            t: t,
                            xywh: [this.data.position.left, this.data.position.top, this.data.position.width, this.data.position.height],
                            r: rotation
                        }]);
                    } else if (!enabled && this.hasKeyframes()) {
                        var rect = this.getRectAt(t);
                        // An outline that changed with the keyframes stays as it is shown at
                        // this moment (written first: the animator goes back to my attributes)
                        if (this.hasKeyframeOutlines() && this.resourceItem && typeof this.resourceItem.setFreeformPoints === 'function') {
                            var outline = FrameTrail.module('AnimationLibrary').samplePoints(this.data.keyframes, t);
                            this.resourceItem.setFreeformPoints(this.data.attributes, (outline || []).map(function(p) {
                                var point = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
                                if (p.smooth) { point.smooth = true; }
                                return point;
                            }));
                        }
                        this.setKeyframes(null);
                        this.data.position.top    = rect.top;
                        this.data.position.left   = rect.left;
                        this.data.position.width  = rect.width;
                        this.data.position.height = rect.height;
                        this.setStaticRotation(rect.rotation);
                        this.updateOverlayElement();
                        this.scaleOverlayElement();
                    }

                },

                /**
                 * I render my keyframes as diamonds on my timelineElement (shown while
                 * editing): click jumps to the keyframe and opens its easing menu, drag
                 * retimes it.
                 * @method renderKeyframeMarkers
                 */
                renderKeyframeMarkers: function () {

                    var self = this,
                        el   = this.timelineElement;

                    el.querySelectorAll('.keyframeMarker').forEach(function(marker) {
                        try { interact(marker).unset(); } catch (e) {}
                        marker.remove();
                    });

                    if (!this.hasKeyframes()) { return; }

                    var span = this.data.end - this.data.start;
                    if (span <= 0) { return; }

                    var editing = el.classList.contains('ui-draggable'),
                        current = this.keyframeIndexAt(this.playheadTime());

                    this.data.keyframes.forEach(function(kf, idx) {

                        if (kf.t < self.data.start - 0.0005 || kf.t > self.data.end + 0.0005) { return; }

                        var marker = document.createElement('div');
                        marker.className = 'keyframeMarker';
                        marker.dataset.index = idx;
                        marker.style.left = (100 * (kf.t - self.data.start) / span) + '%';
                        marker.setAttribute('data-tooltip-top', self.labels['MessageKeyframeMarker']);
                        if (idx === current) {
                            marker.classList.add('current');
                        }

                        marker.addEventListener('click', function(evt) {
                            evt.stopPropagation();
                            FrameTrail.module('OverlaysController').selectOverlay(self);
                            FrameTrail.module('HypervideoController').currentTime = self.data.keyframes[idx].t;
                            FrameTrail.module('OverlayAnimationEditor').openKeyframeMenu(self, idx, marker);
                        });

                        if (editing) {
                            var before = null;
                            interact(marker).draggable({
                                listeners: {
                                    start: function() {
                                        before = self.snapshotState(['keyframes', 'position', 'rotation']);
                                        FrameTrail.module('OverlayAnimationEditor').closeKeyframeMenu();
                                    },
                                    move: function(e) {
                                        var width = el.offsetWidth,
                                            left  = parseFloat(marker.style.left) / 100 * width + e.dx,
                                            t     = self.data.start + Math.max(0, Math.min(width, left)) / width * span,
                                            kfs   = self.data.keyframes,
                                            prev  = kfs[idx - 1],
                                            next  = kfs[idx + 1];
                                        if (prev) { t = Math.max(t, prev.t + 0.01); }
                                        if (next) { t = Math.min(t, next.t - 0.01); }
                                        t = Math.max(self.data.start, Math.min(self.data.end, t));
                                        kfs[idx].t = t;
                                        marker.style.left = (100 * (t - self.data.start) / span) + '%';
                                        FrameTrail.module('HypervideoController').currentTime = t;
                                    },
                                    end: function() {
                                        FrameTrail.module('ViewVideo').swallowNextClick();
                                        self.setKeyframes(self.data.keyframes);
                                        FrameTrail.module('OverlaysController').registerStateUndo(self, self.labels['SettingsMotionMoveKeyframe'], before, self.snapshotState(['keyframes', 'position', 'rotation']));
                                        FrameTrail.module('OverlaysController').refreshMotionControls(self);
                                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                                    }
                                }
                            });
                        }

                        el.appendChild(marker);

                    });

                },

                /**
                 * I mark the keyframe marker at the playhead.
                 * @method updateKeyframeMarkerState
                 * @param {Number} t
                 */
                updateKeyframeMarkerState: function (t) {

                    if (!this.hasKeyframes()) { return; }

                    var current = this.keyframeIndexAt(t);
                    this.timelineElement.querySelectorAll('.keyframeMarker').forEach(function(marker) {
                        marker.classList.toggle('current', parseInt(marker.dataset.index, 10) === current);
                    });

                },

                /**
                 * I write my keyframes after a keyframe edit from the editing UI (the
                 * keyframe toggle on the video, the easing menu of a diamond) and
                 * register the undo step. Removing the last keyframe ends box motion,
                 * leaving the box where it is at the playhead.
                 * @method editKeyframes
                 * @param {String} description  undo description
                 * @param {Function} mutate     receives a copy of my keyframes, returns the new list
                 */
                editKeyframes: function (description, mutate) {

                    var before = this.snapshotState(['keyframes', 'position', 'rotation']),
                        kfs    = mutate((this.data.keyframes || []).map(function(kf) {
                            // The whole keyframe (with its outline, if it has one); a new one gets the outline of its time in setKeyframes()
                            return Object.assign({}, kf, { xywh: kf.xywh.slice() });
                        }));

                    if (kfs && kfs.length) {
                        this.setKeyframes(kfs);
                    } else {
                        this.setMotionEnabled(false);
                    }

                    var OverlaysController = FrameTrail.module('OverlaysController');
                    OverlaysController.registerStateUndo(this, this.labels['SidebarOverlays'] + ' ' + description, before, this.snapshotState(['keyframes', 'position', 'rotation']));
                    OverlaysController.refreshMotionControls(this);
                    FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                },

                /**
                 * I render the keyframe toggle (a diamond next to my box on the video,
                 * shown while I am selected and the playhead is inside my span). It sets
                 * or removes the keyframe at the playhead; once a keyframe exists, moving
                 * or resizing me sets keyframes at the playhead (see setRect).
                 * @method renderKeyframeToggle
                 */
                renderKeyframeToggle: function () {

                    var self = this;

                    if (this.keyframeToggle) {
                        this.keyframeToggle.remove();
                    }

                    var toggle = document.createElement('div');
                    toggle.className = 'keyframeToggle';
                    toggle.setAttribute('role', 'button');

                    toggle.addEventListener('pointerdown', function(evt) {
                        evt.stopPropagation();
                    });
                    toggle.addEventListener('dblclick', function(evt) {
                        evt.stopPropagation();
                    });
                    toggle.addEventListener('click', function(evt) {
                        evt.stopPropagation();
                        var t = self.playheadTime();
                        if (t < self.data.start || t > self.data.end) { return; }
                        var idx = self.keyframeIndexAt(t);
                        if (idx !== -1) {
                            self.editKeyframes(self.labels['SettingsMotionDeleteKeyframe'], function(kfs) {
                                kfs.splice(idx, 1);
                                return kfs;
                            });
                        } else {
                            var rect = self.getRectAt(t);
                            self.editKeyframes(self.labels['KeyframeAdd'], function(kfs) {
                                kfs.push({ t: t, xywh: [rect.left, rect.top, rect.width, rect.height], r: rect.rotation });
                                return kfs;
                            });
                        }
                    });

                    this.keyframeToggle = toggle;
                    this.overlayElement.appendChild(toggle);

                    this.updateKeyframeToggle(this.playheadTime());

                },

                /**
                 * I update the keyframe toggle for time t: available inside my span,
                 * filled when a keyframe sits at t, and placed where my box leaves room.
                 * @method updateKeyframeToggle
                 * @param {Number} t
                 */
                updateKeyframeToggle: function (t) {

                    var toggle = this.keyframeToggle;
                    if (!toggle) { return; }

                    var inSpan = t >= this.data.start && t <= this.data.end,
                        on     = inSpan && this.keyframeIndexAt(t) !== -1,
                        rect   = this.getRectAt(this.editTime()),
                        atTop  = rect.top < 6;

                    toggle.classList.toggle('available', inSpan);
                    toggle.classList.toggle('on', on);
                    toggle.classList.toggle('below', atTop && rect.top + rect.height <= 94);
                    toggle.classList.toggle('inside', atTop && rect.top + rect.height > 94);
                    toggle.setAttribute('data-tooltip-right', on ? this.labels['KeyframeRemove'] : this.labels['KeyframeAdd'] + ' – ' + this.labels['KeyframeAddHint']);

                },

                /**
                 * I render the rotate handle (below my box on the video, shown while I
                 * am selected). Dragging it turns me around my centre (snapping to
                 * right angles, in 15° steps with Shift), double-clicking resets the
                 * rotation. With box motion the rotation is keyed at the playhead
                 * (see setRect).
                 * @method renderRotateHandle
                 */
                renderRotateHandle: function () {

                    var self = this,
                        drag = null;

                    if (this.rotateHandle) {
                        this.rotateHandle.remove();
                    }

                    var handle = document.createElement('div');
                    handle.className = 'rotateHandle';
                    handle.setAttribute('role', 'button');
                    handle.setAttribute('data-tooltip-left-left', this.labels['MessageRotateHandle']);
                    handle.innerHTML = '<span class="icon-cw"></span>';

                    var angleAt = function(evt) {
                        return Math.atan2(evt.clientY - drag.cy, evt.clientX - drag.cx) * 180 / Math.PI;
                    };

                    var commit = function(before, rotation, description) {
                        var rect = self.getRectAt(self.editTime());
                        rect.rotation = rotation;
                        self.setRect(rect);
                        var OverlaysController = FrameTrail.module('OverlaysController');
                        OverlaysController.registerStateUndo(self, self.labels['SidebarOverlays'] + ' ' + description, before, self.snapshotState(['position', 'rotation', 'keyframes']));
                        OverlaysController.refreshMotionControls(self);
                        FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');
                    };

                    handle.addEventListener('pointerdown', function(evt) {
                        if (evt.button !== 0) { return; }
                        evt.stopPropagation();
                        evt.preventDefault();
                        FrameTrail.module('OverlaysController').selectOverlay(self);
                        var bounds = self.overlayElement.getBoundingClientRect();
                        drag = {
                            cx:     bounds.left + bounds.width  / 2,
                            cy:     bounds.top  + bounds.height / 2,
                            start:  self.getRotationAt(self.editTime()),
                            before: self.snapshotState(['position', 'rotation', 'keyframes']),
                            total:  0,
                            moved:  false
                        };
                        drag.last  = angleAt(evt);
                        drag.value = drag.start;
                        handle.setPointerCapture(evt.pointerId);
                        // The box animation must not fight the inline rotation below
                        FrameTrail.module('OverlayAnimator').suspendBox(self, true);
                    });

                    handle.addEventListener('pointermove', function(evt) {
                        if (!drag) { return; }
                        var angle = angleAt(evt),
                            delta = angle - drag.last;
                        if (delta > 180)  { delta -= 360; }
                        if (delta < -180) { delta += 360; }
                        drag.last   = angle;
                        drag.total += delta;
                        if (Math.abs(drag.total) > 0.5) { drag.moved = true; }
                        if (!drag.moved) { return; }
                        var value = drag.start + drag.total;
                        if (evt.shiftKey) {
                            value = Math.round(value / 15) * 15;
                        } else if (Math.abs(value - Math.round(value / 90) * 90) <= 3) {
                            value = Math.round(value / 90) * 90;
                        }
                        drag.value = Math.round(value * 10) / 10;
                        self.overlayElement.style.rotate = drag.value ? drag.value + 'deg' : '';
                        var rect = self.getRectAt(self.editTime());
                        rect.rotation = drag.value;
                        FrameTrail.module('OverlaysController').updateControlsDimensions(rect);
                    });

                    var end = function(evt) {
                        if (!drag) { return; }
                        var done = drag;
                        drag = null;
                        try { handle.releasePointerCapture(evt.pointerId); } catch (e) {}
                        if (done.moved) {
                            FrameTrail.module('ViewVideo').swallowNextClick();
                            commit(done.before, done.value, self.labels['GenericRotate']);
                        }
                        FrameTrail.module('OverlayAnimator').suspendBox(self, false);
                        self.updateOverlayElement();
                    };

                    handle.addEventListener('pointerup', end);
                    handle.addEventListener('pointercancel', end);
                    handle.addEventListener('click', function(evt) {
                        evt.stopPropagation();
                    });
                    handle.addEventListener('dblclick', function(evt) {
                        evt.stopPropagation();
                        if (!self.getRotationAt(self.editTime())) { return; }
                        commit(self.snapshotState(['position', 'rotation', 'keyframes']), 0, self.labels['GenericRotate']);
                    });

                    this.rotateHandle = handle;
                    this.overlayElement.appendChild(handle);

                    this.updateRotateHandle();

                },

                /**
                 * I place the rotate handle where my box leaves room: below it, above
                 * it at the bottom of the stage, inside it when it fills the height.
                 * @method updateRotateHandle
                 */
                updateRotateHandle: function () {

                    var handle = this.rotateHandle;
                    if (!handle) { return; }

                    var rect     = this.getRectAt(this.editTime()),
                        atBottom = rect.top + rect.height > 94;

                    handle.classList.toggle('above',  atBottom && rect.top >= 6);
                    handle.classList.toggle('inside', atBottom && rect.top < 6);

                },

                /**
                 * While I am selected but not shown at the playhead (outside my span and
                 * my transitions), I am a ghost: dimmed, still editable, showing my
                 * settled look with my box at the nearest span edge.
                 * @method setGhost
                 * @param {Boolean} ghost
                 */
                setGhost: function (ghost) {

                    ghost = !!ghost;
                    if (!!this.ghostState === ghost) { return; }

                    this.ghostState = ghost;
                    this.overlayElement.classList.toggle('ghost', ghost);

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.setGhost(this, ghost);
                    }

                },


                /* ---------------------------------------------------------- */
                /*  Box geometry in stage pixels (rotation aware)              */
                /* ---------------------------------------------------------- */

                /**
                 * I return the size of the stage my box lives in (the overlay
                 * container) in pixels.
                 * @method stageSize
                 * @return {Object} { width, height }
                 */
                stageSize: function () {

                    var container = FrameTrail.module('ViewVideo').OverlayContainer;
                    return { width: container.offsetWidth, height: container.offsetHeight };

                },

                /**
                 * I return my box at time t in stage pixels: centre, size and rotation.
                 * @method getBoxPx
                 * @param {Number} t
                 * @return {Object} { cx, cy, w, h, theta (radians) }
                 */
                getBoxPx: function (t) {

                    var stage = this.stageSize(),
                        rect  = this.getRectAt(t);

                    return {
                        cx:    (rect.left + rect.width  / 2) / 100 * stage.width,
                        cy:    (rect.top  + rect.height / 2) / 100 * stage.height,
                        w:     rect.width  / 100 * stage.width,
                        h:     rect.height / 100 * stage.height,
                        theta: (rect.rotation || 0) * Math.PI / 180
                    };

                },

                /**
                 * I map a point on the stage (pixels, relative to the overlay container)
                 * into my box at the edit time: 0..100 on both axes inside the box,
                 * in the box's own (rotated) frame.
                 * @method stageToLocal
                 * @param {Number} px
                 * @param {Number} py
                 * @return {Array} [u, v]
                 */
                stageToLocal: function (px, py) {

                    var box = this.getBoxPx(this.editTime()),
                        dx  = px - box.cx,
                        dy  = py - box.cy,
                        cos = Math.cos(box.theta),
                        sin = Math.sin(box.theta),
                        lx  =  dx * cos + dy * sin,
                        ly  = -dx * sin + dy * cos;

                    return [(lx / (box.w || 1) + 0.5) * 100, (ly / (box.h || 1) + 0.5) * 100];

                },

                /**
                 * I map a point of my box (0..100, see stageToLocal) onto the stage.
                 * @method localToStage
                 * @param {Number} u
                 * @param {Number} v
                 * @return {Array} [px, py]
                 */
                localToStage: function (u, v) {

                    var box = this.getBoxPx(this.editTime()),
                        lx  = (u / 100 - 0.5) * box.w,
                        ly  = (v / 100 - 0.5) * box.h,
                        cos = Math.cos(box.theta),
                        sin = Math.sin(box.theta);

                    return [box.cx + lx * cos - ly * sin, box.cy + lx * sin + ly * cos];

                },

                /**
                 * I make the region [u0..u1] x [v0..v1] of my box (0..100, may reach
                 * outside it) the whole box, keeping the rotation. With box motion
                 * every keyframe box is changed the same way, so the track keeps its
                 * shape.
                 * @method fitBoxToLocal
                 * @param {Number} u0
                 * @param {Number} v0
                 * @param {Number} u1
                 * @param {Number} v1
                 */
                fitBoxToLocal: function (u0, v0, u1, v1) {

                    var self  = this,
                        stage = this.stageSize();
                    if (!stage.width || !stage.height) { return; }

                    if (this.hasKeyframes()) {
                        this.setKeyframes(this.data.keyframes.map(function(kf) {
                            return Object.assign({}, kf, { xywh: self.fitRect(kf.xywh, kf.r, u0, v0, u1, v1) });
                        }));
                    } else {
                        var p   = this.data.position,
                            box = this.fitRect([p.left, p.top, p.width, p.height], this.data.rotation, u0, v0, u1, v1);
                        p.left   = box[0];
                        p.top    = box[1];
                        p.width  = box[2];
                        p.height = box[3];
                        this.updateOverlayElement();
                        this.scaleOverlayElement();
                    }

                },

                /**
                 * I return the box that the region [u0..u1] x [v0..v1] of a box is
                 * (0..100 in that box, may reach outside it), with the same rotation:
                 * what fitBoxToLocal makes of my box, for any box. A freeform hotspot
                 * whose outline changes with its keyframes fits each keyframe's box to
                 * that keyframe's outline with it.
                 * @method fitRect
                 * @param {Array} xywh [left, top, width, height] in percent of the stage
                 * @param {Number} rotation degrees
                 * @param {Number} u0
                 * @param {Number} v0
                 * @param {Number} u1
                 * @param {Number} v1
                 * @return {Array} [left, top, width, height]; the box given when the stage has no size
                 */
                fitRect: function (xywh, rotation, u0, v0, u1, v1) {

                    var stage = this.stageSize();
                    if (!stage.width || !stage.height) { return xywh.slice(); }

                    var round = function(v) { return Math.round(v * 10000) / 10000; },
                        w     = xywh[2] / 100 * stage.width,
                        h     = xywh[3] / 100 * stage.height,
                        cx    = (xywh[0] + xywh[2] / 2) / 100 * stage.width,
                        cy    = (xywh[1] + xywh[3] / 2) / 100 * stage.height,
                        theta = (rotation || 0) * Math.PI / 180,
                        ox    = ((u0 + u1) / 2 - 50) / 100 * w,
                        oy    = ((v0 + v1) / 2 - 50) / 100 * h,
                        nw    = w * (u1 - u0) / 100,
                        nh    = h * (v1 - v0) / 100,
                        ncx   = cx + ox * Math.cos(theta) - oy * Math.sin(theta),
                        ncy   = cy + ox * Math.sin(theta) + oy * Math.cos(theta);

                    return [
                        round((ncx - nw / 2) / stage.width  * 100),
                        round((ncy - nh / 2) / stage.height * 100),
                        round(nw / stage.width  * 100),
                        round(nh / stage.height * 100)
                    ];

                },


                /* ---------------------------------------------------------- */
                /*  Auto height (the box follows the content)                 */
                /* ---------------------------------------------------------- */

                /**
                 * I tell whether my height follows my content: attributes.autoSize
                 * "height", for types that say which element holds their content
                 * (getContentFitRoot).
                 * @method hasAutoHeight
                 * @return {Boolean}
                 */
                hasAutoHeight: function () {

                    return this.data.attributes.autoSize === 'height'
                        && this.isStageScaledType()
                        && typeof this.resourceItem.getContentFitRoot === 'function';

                },

                /**
                 * I return the height (percent of the stage) my content needs in a box
                 * widthPercent wide. My content is laid out on the virtual stage
                 * (getScaleBase() px wide), so that is independent of the player size:
                 * the box is widthPercent × scaleBase / 100 px wide there, and the
                 * stage is scaleBase × stageHeight / stageWidth px high.
                 * @method measureContentHeight
                 * @param {Number} widthPercent
                 * @return {Number|null} null when there is nothing to measure
                 */
                measureContentHeight: function (widthPercent) {

                    var detail = this.getContentHost().querySelector('.resourceDetail'),
                        root   = detail && this.resourceItem.getContentFitRoot(detail),
                        stage  = this.stageSize(),
                        base   = this.getScaleBase();

                    if (!root || !stage.width || !stage.height || !(widthPercent > 0)) { return null; }

                    this.overlayElement.classList.toggle('autoHeight', this.hasAutoHeight());

                    // A type may need more height than its content's (a circle around text)
                    var oldWidth = detail.style.width;
                    detail.style.width = (widthPercent * base / 100) + 'px';
                    var height = (typeof this.resourceItem.getContentFitHeight === 'function')
                        ? this.resourceItem.getContentFitHeight(root)
                        : root.offsetHeight;
                    detail.style.width = oldWidth;

                    return height / (base * stage.height / stage.width) * 100;

                },

                /**
                 * I make my box as high as my content (see measureContentHeight),
                 * keeping its top edge: on a rotated box the centre moves along the
                 * box's own y axis. A box that grows past the bottom of the stage moves
                 * up. With box motion every keyframe gets the height its own width
                 * needs. Only while my height follows my content (hasAutoHeight).
                 * @method fitToContent
                 * @return {Boolean} whether my box changed
                 */
                fitToContent: function () {

                    if (!this.hasAutoHeight()) { return false; }

                    var self    = this,
                        stage   = this.stageSize(),
                        changed = false;

                    if (!stage.width || !stage.height) { return false; }

                    var round = function(v) { return Math.round(v * 10000) / 10000; };

                    var fit = function(left, top, width, height, rotation, clamp) {
                        var measured = self.measureContentHeight(width);
                        if (measured === null) { return null; }
                        var h  = round(Math.min(100, measured)),
                            dh = h - height;
                        if (Math.abs(dh) < 0.0001) { return null; }
                        var theta = (rotation || 0) * Math.PI / 180,
                            shift = dh / 2 / 100 * stage.height,
                            cx    = (left + width  / 2) / 100 * stage.width  - Math.sin(theta) * shift,
                            cy    = (top  + height / 2) / 100 * stage.height + Math.cos(theta) * shift,
                            nl    = cx / stage.width  * 100 - width / 2,
                            nt    = cy / stage.height * 100 - h / 2;
                        if (clamp && !theta && dh > 0 && nt + h > 100) {
                            nt = Math.max(0, 100 - h);
                        }
                        return [round(nl), round(nt), width, h];
                    };

                    if (this.hasKeyframes()) {
                        var kfs = this.data.keyframes.map(function(kf) {
                            var box = fit(kf.xywh[0], kf.xywh[1], kf.xywh[2], kf.xywh[3], kf.r, false);
                            if (box) { changed = true; }
                            return Object.assign({}, kf, { xywh: box || kf.xywh.slice() });
                        });
                        if (changed) { this.setKeyframes(kfs); }
                    } else {
                        var p   = this.data.position,
                            box = fit(p.left, p.top, p.width, p.height, this.data.rotation, true);
                        if (box) {
                            changed  = true;
                            p.left   = box[0];
                            p.top    = box[1];
                            p.height = box[3];
                            this.updateOverlayElement();
                            this.scaleOverlayElement();
                        }
                    }

                    return changed;

                },


                /* ---------------------------------------------------------- */
                /*  Media aspect ratio (images, videos, embedded players)     */
                /* ---------------------------------------------------------- */

                /**
                 * I tell whether my content has a shape of its own (an image, a video,
                 * an embedded player) that my box keeps: on drop, on "Fit to media" and
                 * when a corner is dragged.
                 * @method hasMediaRatio
                 * @return {Boolean}
                 */
                hasMediaRatio: function () {

                    return typeof this.resourceItem.getIntrinsicRatio === 'function';

                },

                /**
                 * I find out the aspect ratio (width / height) of my media, from my
                 * rendered content. The callback gets null when it is not known within
                 * a few seconds (e.g. a video that loads no metadata).
                 * @method readMediaRatio
                 * @param {Function} callback
                 */
                readMediaRatio: function (callback) {

                    var detail   = this.getContentHost().querySelector('.resourceDetail'),
                        finished = false,
                        timer;

                    var finish = function(ratio) {
                        if (finished) { return; }
                        finished = true;
                        window.clearTimeout(timer);
                        callback((ratio > 0 && isFinite(ratio)) ? ratio : null);
                    };

                    if (!detail || !this.hasMediaRatio()) { finish(null); return; }

                    timer = window.setTimeout(function() { finish(null); }, 3000);
                    this.resourceItem.getIntrinsicRatio(detail, finish);

                },

                /**
                 * I give my box the aspect ratio of my media, keeping its width:
                 * anchored at its top left corner (a box just dropped) or at its centre
                 * (anything else, also with rotation). A box that would get higher than
                 * the stage gets narrower instead. With box motion every keyframe box
                 * is changed (around its centre).
                 * @method fitToRatio
                 * @param {Number} ratio width / height
                 * @param {String} anchor 'topLeft' or 'center'
                 * @return {Boolean} whether my box changed
                 */
                fitToRatio: function (ratio, anchor) {

                    var stage = this.stageSize();
                    if (!stage.width || !stage.height || !(ratio > 0)) { return false; }

                    var aspect = stage.width / stage.height,
                        round  = function(v) { return Math.round(v * 10000) / 10000; };

                    var fit = function(left, top, width, height, around) {
                        var w    = width,
                            h    = width * aspect / ratio,
                            maxH = (around === 'center') ? 100 : 100 - top;
                        if (h > maxH && maxH > 0) {
                            h = maxH;
                            w = h * ratio / aspect;
                        }
                        if (around === 'center') {
                            left += (width - w) / 2;
                            top  += (height - h) / 2;
                        }
                        return [round(left), round(top), round(w), round(h)];
                    };

                    var same = function(a, b) {
                        return a.every(function(v, i) { return Math.abs(v - b[i]) < 0.0001; });
                    };

                    if (this.hasKeyframes()) {
                        var changed = false,
                            kfs = this.data.keyframes.map(function(kf) {
                                var box = fit(kf.xywh[0], kf.xywh[1], kf.xywh[2], kf.xywh[3], 'center');
                                if (!same(box, kf.xywh)) { changed = true; }
                                return Object.assign({}, kf, { xywh: box });
                            });
                        if (changed) { this.setKeyframes(kfs); }
                        return changed;
                    }

                    var p   = this.data.position,
                        box = fit(p.left, p.top, p.width, p.height, (anchor === 'topLeft' && !this.data.rotation) ? 'topLeft' : 'center');

                    if (same(box, [p.left, p.top, p.width, p.height])) { return false; }

                    p.left   = box[0];
                    p.top    = box[1];
                    p.width  = box[2];
                    p.height = box[3];
                    this.updateOverlayElement();
                    this.scaleOverlayElement();
                    return true;

                },


                /* ---------------------------------------------------------- */
                /*  Undo snapshots                                            */
                /* ---------------------------------------------------------- */

                /**
                 * I return a deep copy of some of my data keys, for undo.
                 * @method snapshotState
                 * @param {Array} keys (default: start, end, position, rotation, keyframes, attributes)
                 * @return {Object}
                 */
                snapshotState: function (keys) {

                    var self  = this,
                        state = {};

                    (keys || ['start', 'end', 'position', 'rotation', 'keyframes', 'attributes']).forEach(function(key) {
                        state[key] = (self.data[key] === undefined) ? null : JSON.parse(JSON.stringify(self.data[key]));
                    });

                    return state;

                },

                /**
                 * I restore a snapshot taken by snapshotState() and refresh everything
                 * that depends on it.
                 * @method applyState
                 * @param {Object} state
                 * @param {Object} options { rerender: re-render my content }
                 */
                applyState: function (state, options) {

                    var self = this;

                    Object.keys(state).forEach(function(key) {
                        if (state[key] === null) {
                            delete self.data[key];
                        } else {
                            self.data[key] = JSON.parse(JSON.stringify(state[key]));
                        }
                    });

                    if (!this.data.attributes) { this.data.attributes = {}; }
                    if (!this.data.position)   { this.data.position = {}; }

                    // A snapshot of the keyframes alone brings back their outlines; my
                    // attributes follow the first one, as after every keyframe change
                    this.syncOutlineFromKeyframes();

                    if (options && options.rerender) {
                        this.rerenderContent();
                    } else {
                        this.updateOverlayElement();
                        this.scaleOverlayElement();
                    }

                    this.updateHoverStyle();
                    this.updateTimelineElement();

                    // A location's name follows its place
                    if ('name' in state) {
                        this.updateLabel();
                    }

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                    if (OverlayAnimator) {
                        OverlayAnimator.invalidate(this);
                    }

                    var FreeformShapeEditor = FrameTrail.module('FreeformShapeEditor');
                    if (FreeformShapeEditor) {
                        FreeformShapeEditor.refresh(this);
                    }

                },

                /**
                 * I update the CSS of the {{#crossLink "Overlay/timelineElement:attribute"}}timelineElement{{/crossLink}}
                 * to its correct position within the timeline.
                 *
                 * @method updateTimelineElement
                 */
                updateTimelineElement: function () {

                    var HypervideoModel = FrameTrail.module('HypervideoModel'),
                        videoDuration   = HypervideoModel.duration,
                        positionLeft    = 100 * ((this.data.start - HypervideoModel.offsetIn) / videoDuration),
                        width           = 100 * ((this.data.end - this.data.start) / videoDuration);

                    this.timelineElement.style.top   = '';
                    this.timelineElement.style.left  = positionLeft + '%';
                    this.timelineElement.style.right = '';
                    this.timelineElement.style.width = width + '%';

                    this.timelineElement.classList.remove('previewPositionLeft', 'previewPositionRight');

                    if (positionLeft < 10 && width < 10) {
                        this.timelineElement.classList.add('previewPositionLeft');
                    } else if (positionLeft > 90) {
                        this.timelineElement.classList.add('previewPositionRight');
                    }

                    this.updateTimelineTails();

                    // Every start/end mutation (drag, resize, inputs, undo) ends up here
                    var span = this.data.start + ',' + this.data.end;
                    if (this._lastSpan !== undefined && this._lastSpan !== span) {
                        if (this.hasKeyframes()) {
                            this.syncPositionFromKeyframes();
                        }
                        var OverlayAnimator = FrameTrail.module('OverlayAnimator');
                        if (OverlayAnimator) {
                            OverlayAnimator.invalidate(this);
                        }
                    }
                    this._lastSpan = span;

                    this.renderKeyframeMarkers();

                },

                /**
                 * I show the lead-in and trail-out of my transitions as faded tails
                 * left and right of my timelineElement.
                 *
                 * @method updateTimelineTails
                 */
                updateTimelineTails: function () {

                    var OverlayAnimator = FrameTrail.module('OverlayAnimator'),
                        win  = OverlayAnimator ? OverlayAnimator.getWindow(this) : null,
                        span = this.data.end - this.data.start;

                    if (!win || span <= 0) {
                        this.timelineElement.style.removeProperty('--ft-tail-in');
                        this.timelineElement.style.removeProperty('--ft-tail-out');
                        return;
                    }

                    this.timelineElement.style.setProperty('--ft-tail-in',  (win.leadInMs   / 1000 / span).toString());
                    this.timelineElement.style.setProperty('--ft-tail-out', (win.trailOutMs / 1000 / span).toString());

                },

                /**
                 * I update the CSS of the {{#crossLink "Overlay/overlayElement:attribute"}}overlayElement{{/crossLink}}
                 * to its correct position within the overlaysContainer.
                 *
                 * @method updateOverlayElement
                 */
                updateOverlayElement: function () {

                    // With box motion the box at the playhead is the truth; the box
                    // animation overrides it while the overlay is armed anyway.
                    var rect = this.hasKeyframes()
                        ? this.getRectAt(FrameTrail.module('HypervideoController') ? FrameTrail.module('HypervideoController').currentTime : this.data.start)
                        : this.data.position;

                    var rotation = this.hasKeyframes() ? rect.rotation : (this.data.rotation || 0);

                    this.overlayElement.style.top    = rect.top    + '%';
                    this.overlayElement.style.left   = rect.left   + '%';
                    this.overlayElement.style.width  = rect.width  + '%';
                    this.overlayElement.style.height = rect.height + '%';
                    this.overlayElement.style.rotate = rotation ? rotation + 'deg' : '';
                    this.overlayElement.style.zIndex = (this.data.attributes.zIndex != null) ? this.data.attributes.zIndex : '';
                    this.overlayElement.classList.toggle('autoHeight', this.hasAutoHeight());
                    this.updateClickThrough();

                    var _rdChild = this.overlayElement.querySelector('.resourceDetail');
                    if (_rdChild) {
                        _rdChild.style.opacity = (this.data.attributes.opacity != null) ? this.data.attributes.opacity : 1;
                    }

                    var _rd = this.overlayElement.querySelector('.resourceDetail');
                    if (_rd && _rd._leafletMap) {
                        _rd._leafletMap.invalidateSize();
                    }

                },


                /**
                 * I tell whether my content is rendered at a reading width and scaled
                 * to fit (see scaleOverlayElement).
                 * @method isScaledType
                 * @return {Boolean}
                 */
                isScaledType: function() {

                    return ['wikipedia', 'webpage', 'entity', 'text', 'html', 'quiz', 'mastodon', 'urlpreview'].indexOf(this.data.type) >= 0;

                },


                /**
                 * I tell whether my content shrinks when it does not fit my box: my
                 * type says which element must not overflow (getShrinkToFitRoot).
                 * @method hasShrinkToFit
                 * @return {Boolean}
                 */
                hasShrinkToFit: function() {

                    return !!this.resourceItem && typeof this.resourceItem.getShrinkToFitRoot === 'function';

                },


                /**
                 * I tell whether my content is laid out on a virtual stage of fixed
                 * width (text, html: getScaleBase() px wide, scaled to the real one),
                 * so that it looks the same at every player size.
                 * @method isStageScaledType
                 * @return {Boolean}
                 */
                isStageScaledType: function() {

                    return this.data.type == 'text' || this.data.type == 'html';

                },


                /**
                 * I return the reading width my content is rendered at (see
                 * scaleOverlayElement): the width of the virtual stage for text and
                 * html, the minimum width of the content for the other scaled types.
                 * @method getScaleBase
                 * @return {Number} pixels
                 */
                getScaleBase: function() {

                    return this.isStageScaledType() ? 800 : 400;

                },


                /**
                * I scale my content to my box. Text and html are laid out on the
                * virtual stage. The other scaled types keep their own size while my box
                * is at least as wide as their reading width (getScaleBase()), and are
                * laid out at that width and shown smaller in a narrower box. A type
                * that shrinks to fit (hasShrinkToFit) is then shown smaller still, as
                * far as it must so that nothing overflows (FrameTrailFit).
                * @method scaleOverlayElement
                */
                scaleOverlayElement: function() {

                    var fitted = this.hasShrinkToFit();

                    if (!this.isScaledType() && !fitted) { return; }

                    var elementToScale = this.overlayElement ? this.overlayElement.querySelector('.resourceDetail') : null,
                        wrapperElement = this.overlayElement,
                        scaleBase = this.getScaleBase();

                    if (!elementToScale) { return; }

                    // Text and html are laid out on the virtual stage: a box W % wide is
                    // W × scaleBase / 100 px there. Fractional widths keep that exact, so
                    // lines break where measureContentHeight() measured them.
                    if (this.isStageScaledType()) {
                        // The stage's width as it is laid out, not as it is shown: while the video glides to a new place (ViewVideo.glideVideo) it is shown scaled
                        var stage      = FrameTrail.module('ViewVideo').OverlayContainer,
                            stageWidth = stage.offsetWidth ? parseFloat(window.getComputedStyle(stage).width) : 0,
                            boxWidth   = parseFloat(window.getComputedStyle(wrapperElement).width);
                        if (!stageWidth || !(boxWidth >= 0)) { return; }
                        var stageScale = stageWidth / scaleBase;
                        elementToScale.style.top             = '50%';
                        elementToScale.style.left            = '50%';
                        elementToScale.style.width           = boxWidth / stageScale + 'px';
                        elementToScale.style.height          = wrapperElement.offsetHeight / stageScale + 'px';
                        elementToScale.style.minHeight       = '';
                        elementToScale.style.transformOrigin = '';
                        elementToScale.style.transform       = 'translate(-50%, -50%) scale(' + stageScale + ')';
                        return;
                    }

                    var root = fitted ? this.resourceItem.getShrinkToFitRoot(elementToScale) : null;
                    this.watchFitRoot(root);

                    var width  = wrapperElement.offsetWidth,
                        height = wrapperElement.offsetHeight;

                    if (!width || !height) { return; }

                    // Laid out at the reading width in a narrower box, else at the box's own size
                    var layoutWidth  = this.isScaledType() ? Math.max(width, scaleBase) : width,
                        baseScale    = width / layoutWidth,
                        layoutHeight = height / baseScale,
                        style        = elementToScale.style;

                    var layOut = function(f) {
                        if (f === 1 && baseScale === 1) {
                            style.top             = '';
                            style.left            = '';
                            style.height          = '';
                            style.minHeight       = '';
                            style.width           = '';
                            style.transform       = 'none';
                            style.transformOrigin = '';
                            return;
                        }
                        style.top             = '50%';
                        style.left            = '50%';
                        style.width           = layoutWidth / f + 'px';
                        style.height          = layoutHeight / f + 'px';
                        style.minHeight       = '';
                        style.transformOrigin = '';
                        style.transform       = 'translate(-50%, -50%) scale(' + (baseScale * f) + ')';
                    };

                    if (!root) {
                        layOut(1);
                        return;
                    }

                    // How much the content overflows at f (a pixel of rounding fits)
                    window.FrameTrailFit.shrinkScale(function(f) {
                        layOut(f);
                        if (!root.clientHeight || !root.clientWidth) { return NaN; }
                        return Math.max((root.scrollHeight - 1) / root.clientHeight, (root.scrollWidth - 1) / root.clientWidth);
                    });

                },


                /**
                 * I watch the content that must fit my box (getShrinkToFitRoot): when its
                 * parts change their size without my box (a status line, a result that
                 * appears), I scale again in the next frame. null stops watching.
                 * @method watchFitRoot
                 * @param {HTMLElement|null} root
                 */
                watchFitRoot: function(root) {

                    var self = this;

                    if (root === this._fitRoot) { return; }

                    if (this._fitObserver) { this._fitObserver.disconnect(); }
                    if (!root && this._fitFrame) {
                        window.cancelAnimationFrame(this._fitFrame);
                        this._fitFrame = null;
                    }
                    this._fitRoot = root || null;

                    if (!root || !window.ResizeObserver) { return; }

                    if (!this._fitObserver) {
                        this._fitObserver = new ResizeObserver(function() {
                            if (self._fitFrame) { return; }
                            self._fitFrame = window.requestAnimationFrame(function() {
                                self._fitFrame = null;
                                if (self.overlayElement && self.overlayElement.isConnected) { self.scaleOverlayElement(); }
                            });
                        });
                    }
                    root.querySelectorAll(':scope > *, :scope > * > *').forEach(function(part) {
                        self._fitObserver.observe(part);
                    });

                },


                /**
                 * I update my behavior, wether my time-based content (video or audio) should be synchronized with the main
                 * video or not.
                 *
                 * I control accordingly, wether the video / audio controls should be shown or not.
                 *
                 * I append dynamically an attribute to myself (this.mediaElement).
                 *
                 * Note: My attribute {{#crossLink "Overlay/syncedMedia:attribute"}}syncedMedia{{/crossLink}}
                 * is independent of this method and stores the current state for use in
                 * {{#crossLink "Overlays/setActive:method"}}this.setActive(){{/crossLink}} and
                 * {{#crossLink "Overlays/setInactive:method"}}this.setInactive(){{/crossLink}}.
                 *
                 * @method setSyncedMedia
                 * @param {Boolean} synced
                 */
                setSyncedMedia: function (synced) {

                    if (synced) {
                        var audioEl = this.overlayElement.querySelector('.resourceDetail audio');
                        if (audioEl !== null) {
                            this.mediaElement = audioEl;
                        } else {
                            this.mediaElement = this.overlayElement.querySelector('.resourceDetail video');
                        }

                        this.mediaElement.removeAttribute('controls');
                    } else {
                        this.mediaElement.setAttribute('controls', 'controls');
                        delete this.mediaElement;
                    }

                    // Without its controls, a video or audio only shows something
                    this.updateClickThrough();

                },

                /**
                 * I apply my hover style (data.attributes.hoverStyle) to the overlayElement
                 * as CSS custom properties. The actual :hover behavior is defined in my stylesheet.
                 * @method updateHoverStyle
                 */
                updateHoverStyle: function () {

                    var hoverStyle = this.data.attributes.hoverStyle,
                        el = this.overlayElement;

                    if (hoverStyle) {
                        // Colours as CSS: a theme colour is its custom property, so it follows the theme
                        var borderColor     = FrameTrailMarkup.cssColor(hoverStyle.borderColor),
                            backgroundColor = FrameTrailMarkup.cssColor(hoverStyle.backgroundColor);
                        el.classList.add('hasHoverStyle');
                        el.style.setProperty('--overlay-hover-opacity', (hoverStyle.opacity != null) ? hoverStyle.opacity : 1);
                        el.style.setProperty('--overlay-hover-scale', (hoverStyle.scale != null) ? hoverStyle.scale : 1);
                        el.style.setProperty('--overlay-hover-outline', borderColor ? '2px solid ' + borderColor : 'none');
                        el.style.setProperty('--overlay-hover-bg', backgroundColor || 'transparent');
                        // The bare colour, for a shape that draws the border itself (a freeform hotspot's stroke)
                        el.classList.toggle('hasHoverBorder', !!borderColor);
                        if (borderColor) {
                            el.style.setProperty('--overlay-hover-border-color', borderColor);
                        } else {
                            el.style.removeProperty('--overlay-hover-border-color');
                        }
                    } else {
                        el.classList.remove('hasHoverStyle', 'hasHoverBorder');
                        el.style.removeProperty('--overlay-hover-border-color');
                        el.style.removeProperty('--overlay-hover-opacity');
                        el.style.removeProperty('--overlay-hover-scale');
                        el.style.removeProperty('--overlay-hover-outline');
                        el.style.removeProperty('--overlay-hover-bg');
                    }

                    this.updateClickThrough();

                },

                /**
                 * I tell my overlayElement which of my parts take clicks outside the
                 * overlays edit mode (there the box is selected and dragged: my
                 * stylesheet's :not(.ui-draggable)).
                 * - .passClicks: none. An overlay that only shows something lets every
                 *   click through to what lies beneath (another overlay, or the video,
                 *   which then plays or pauses): its type says it takes no clicks (the
                 *   hook takesNoClicks(): an image, a text, an arrow without an
                 *   action …), and it has no onClick code and no hover style. Links in
                 *   a text still take theirs (ResourceText's stylesheet).
                 * - .shapeClicks: only my shape takes clicks, not my whole box (the hook
                 *   takesClicksInShapeOnly(): a freeform hotspot's outline).
                 * @method updateClickThrough
                 */
                updateClickThrough: function () {

                    var item   = this.resourceItem,
                        events = this.data.events || {},
                        passes = !!(item
                            && typeof item.takesNoClicks === 'function'
                            && !(events.onClick && String(events.onClick).trim())
                            && !this.data.attributes.hoverStyle
                            && item.takesNoClicks({ synced: !!this.syncedMedia }));

                    this.overlayElement.classList.toggle('passClicks', passes);
                    this.overlayElement.classList.toggle('shapeClicks', !passes && !!(item
                        && typeof item.takesClicksInShapeOnly === 'function' && item.takesClicksInShapeOnly()));

                },

                /**
                 * When I am scheduled to be displayed, this is the method to be called.
                 *
                 * Entrance and exit animations are not started here: the OverlayAnimator
                 * arms animated overlays ahead of their start and runs their transitions
                 * on the video clock. I only switch on visibility, interactivity, synced
                 * media and the onStart event, exactly at the activation tick.
                 *
                 * @method setActive
                 * @param {Boolean} onlyTimelineElement (optional)
                 */
                setActive: function (onlyTimelineElement) {

                    if (!onlyTimelineElement) {
                        if (!this.overlayElement.classList.contains('active')) {
                            this.overlayElement.style.opacity = '1';
                        }
                        this.overlayElement.classList.add('active');

                        var _rd = this.overlayElement.querySelector('.resourceDetail');
                        if (_rd && _rd._leafletMap) {
                            _rd._leafletMap.invalidateSize();
                        }

                        if (this.syncedMedia) {

                            FrameTrail.module('OverlaysController').addSyncedMedia(this);

                        }

                    }

                    this.timelineElement.classList.add('active');

                    // An onStart that only pauses is the legacy form of frametrail:pause: the PauseController pauses at the start.
                    if (this.data.events.onStart && !this.activeState && !this.permanentFocusState
                        && !window.FrameTrailSerializer.isPauseSnippet(this.data.events.onStart)) {
                        try {
                            var thisEvent = new Function('FrameTrail', 'hypervideo', this.data.events.onStart);
                            thisEvent.call(this, FrameTrail, FrameTrail.module('HypervideoController'));
                        } catch (exception) {
                            // could not parse and compile JS code!
                            console.warn(this.labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                        }
                    }

                    this.activeState = true;

                },

                /**
                 * When I am scheduled to disappear, this is the method to be called.
                 *
                 * An exit animation trails after my end time on the OverlayAnimator's
                 * timeline, so I stop being interactive right away; while the exit plays
                 * I stay visible through my 'present' state.
                 *
                 * @method setInactive
                 */
                setInactive: function () {

                    this.timelineElement.classList.remove('active');

                    if (!this.activeState) {
                        this.overlayElement.classList.remove('active');
                        return;
                    }

                    if (this.syncedMedia) {

                        FrameTrail.module('OverlaysController').removeSyncedMedia(this);

                    }

                    if (this.data.events.onEnd && this.activeState && !this.permanentFocusState) {
                        try {
                            var thisEvent = new Function('FrameTrail', 'hypervideo', this.data.events.onEnd);
                            thisEvent.call(this, FrameTrail, FrameTrail.module('HypervideoController'));
                        } catch (exception) {
                            // could not parse and compile JS code!
                            console.warn(this.labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                        }
                    }

                    this.overlayElement.classList.remove('active');
                    if (!this.overlayElement.classList.contains('present')) {
                        this.overlayElement.style.opacity = '';
                    }

                    this.activeState = false;

                },


                /**
                 * When I "got into focus" (which happens, when I become the referenced object in the OverlaysController's
                 * {{#crossLink "OverlaysController/overlayInFocus:attribute"}}overlayInFocus attribute{{/crossLink}}),
                 * then this method will be called.
                 *
                 * @method gotInFocus
                 */
                gotInFocus: function () {

                    this.timelineElement.classList.add('highlighted');
                    this.overlayElement.classList.add('highlighted');

                    FrameTrail.module('OverlaysController').renderPropertiesControls(
                        this.resourceItem.renderPropertiesControls(this)
                    );

                },

                /**
                 * See also: {{#crossLink "Overlay/gotIntoFocus:method"}}this.gotIntoFocus(){{/crossLink}}
                 *
                 * When I was "removed from focus" (which happens, when the OverlaysController's
                 * {{#crossLink "OverlaysController/overlayInFocus:attribute"}}overlayInFocus attribute{{/crossLink}}),
                 * is set either to null or to an other overlay than myself),
                 * then this method will be called.
                 *
                 * @method removedFromFocus
                 */
                removedFromFocus: function () {

                    this.timelineElement.classList.remove('highlighted');
                    this.overlayElement.classList.remove('highlighted');

                },

                /**
                 * I am called when the mouse pointer is hovering over one of my two DOM elements
                 * @method brushIn
                 */
                brushIn: function () {

                    this.timelineElement.classList.add('brushed');
                    this.overlayElement.classList.add('brushed');

                },

                /**
                 * I am called when the mouse pointer is leaving the hovering area over my two DOM elements
                 * @method brushOut
                 */
                brushOut: function () {

                    this.timelineElement.classList.remove('brushed');
                    this.overlayElement.classList.remove('brushed');

                },


                /**
                 * I am called when the app switches to the editMode "overlays".
                 *
                 * I make sure
                 * * that my {{#crossLink "Overlay/timelineElement:attribute"}}timelineElement{{/crossLink}} is resizable and draggable
                 * * that my {{#crossLink "Overlay/overlayElement:attribute"}}overlayElement{{/crossLink}} is resizable and draggable
                 * * that my elements have click handlers for putting myself into focus.
                 *
                 * @method startEditing
                 */
                startEditing: function () {

                    var self = this,
                        OverlaysController = FrameTrail.module('OverlaysController');

                    window.setTimeout(function() {
                        self.makeTimelineElementDraggable();
                        self.makeTimelineElementResizeable();

                        self.makeOverlayElementDraggable();
                        self.makeOverlayElementResizeable();
                    }, 50);

                    // Clicking selects without moving the playhead; double-clicking the
                    // timeline element (or my ghost on the video) jumps into my span.
                    // Double-clicking a text overlay on the video edits its text there.
                    this._editClickHandler = function select() {
                        OverlaysController.selectOverlay(self);
                    };

                    this._editDblClickHandlerTimeline = function jumpToStart(evt) {
                        if (evt.target.closest('.ui-resizable-handle, .keyframeMarker')) { return; }
                        OverlaysController.selectOverlay(self);
                        FrameTrail.module('HypervideoController').currentTime = self.data.start + 0.01;
                    };

                    this._editDblClickHandlerOverlay = function jumpFromGhost(evt) {
                        if (evt.target.closest('.ui-resizable-handle, .keyframeToggle, .rotateHandle, .freeformHandles')) { return; }
                        var TextInlineEditor = FrameTrail.module('TextInlineEditor');
                        if (self.data.type === 'text' && TextInlineEditor) {
                            TextInlineEditor.start(self, { point: { x: evt.clientX, y: evt.clientY } });
                            return;
                        }
                        if (!self.ghostState) { return; }
                        FrameTrail.module('HypervideoController').currentTime = self.data.start + 0.01;
                    };

                    this.timelineElement.addEventListener('click', this._editClickHandler);
                    this.overlayElement.addEventListener('click', this._editClickHandler);
                    this.timelineElement.addEventListener('dblclick', this._editDblClickHandlerTimeline);
                    this.overlayElement.addEventListener('dblclick', this._editDblClickHandlerOverlay);

                    this.renderKeyframeToggle();
                    this.renderRotateHandle();

                },

                /**
                 * When the global editMode leaves the state "overlays", I am called to
                 * stop the editing features of the overlay.
                 *
                 * @method stopEditing
                 */
                stopEditing: function () {

                    var TextInlineEditor = FrameTrail.module('TextInlineEditor');
                    if (TextInlineEditor && TextInlineEditor.isEditing(this)) {
                        TextInlineEditor.stop();
                    }

                    FrameTrail.module('ViewVideo').hideTimelineSnapIndicator();
                    FrameTrail.module('OverlaysController').clearCanvasSnapLines();

                    if (this.timelineElement) {
                        try { interact(this.timelineElement).unset(); } catch (ex) {}
                    }
                    this.timelineElement.classList.remove('ui-draggable', 'ui-draggable-dragging', 'ui-resizable');
                    this.timelineElement.querySelectorAll('.ui-resizable-handle').forEach(function(e) { e.remove(); });

                    if (this.overlayElement) {
                        try { interact(this.overlayElement).unset(); } catch (ex) {}
                    }
                    this.overlayElement.classList.remove('ui-draggable', 'ui-resizable');
                    this.overlayElement.querySelectorAll('.ui-resizable-handle').forEach(function(e) { e.remove(); });
                    // Its action, onClick code or hover style may have changed while it was edited
                    this.updateClickThrough();

                    this.timelineElement.removeEventListener('click', this._editClickHandler);
                    this.overlayElement.removeEventListener('click', this._editClickHandler);
                    this.timelineElement.removeEventListener('dblclick', this._editDblClickHandlerTimeline);
                    this.overlayElement.removeEventListener('dblclick', this._editDblClickHandlerOverlay);

                    if (this.keyframeToggle) {
                        this.keyframeToggle.remove();
                        this.keyframeToggle = null;
                    }
                    if (this.rotateHandle) {
                        this.rotateHandle.remove();
                        this.rotateHandle = null;
                    }
                    this.setGhost(false);

                },


                /**
                 * I make my {{#crossLink "Overlay/timelineElement:attribute"}}timelineElement{{/crossLink}} draggable.
                 *
                 * The event handling changes my this.data.start and this.data.end attributes
                 * accordingly. Also it updates the control elements of my
                 * {{#crossLink "Resource/renderBasicPropertiesControls:method"}}properties control interface{{/crossLink}}.
                 *
                 * @method makeTimelineElementDraggable
                 */
                makeTimelineElementDraggable: function () {

                    var self = this,
                        stateBefore;

                    var el = this.timelineElement;
                    this.timelineElement.classList.add('ui-draggable');

                    interact(el).draggable({
                        ignoreFrom: '.ui-resizable-handle, .keyframeMarker',
                        listeners: {
                            start: function(e) {

                                FrameTrail.module('OverlaysController').selectOverlay(self);

                                // Capture old values for undo
                                stateBefore = self.snapshotState(['start', 'end', 'position', 'rotation', 'keyframes']);

                                e.target.dataset.ftX    = e.target.offsetLeft;
                                e.target.dataset.ftRawX = e.target.offsetLeft;
                                e.target.style.left     = e.target.offsetLeft + 'px';
                                e.target.classList.add('ui-draggable-dragging');

                            },

                            move: function(e) {

                                var rawX = parseFloat(e.target.dataset.ftRawX) + e.dx;
                                e.target.dataset.ftRawX = rawX;
                                var parentWidth = e.target.parentElement.offsetWidth;
                                var elWidth     = e.target.offsetWidth;
                                // Follow the pointer 1:1 — no live snapping (snap only on release).
                                var x = Math.max(0, Math.min(parentWidth - elWidth, rawX));

                                var ViewVideo = FrameTrail.module('ViewVideo');
                                var snap = ViewVideo.computeTimelineSnap(e.target.parentElement, e.target, x, elWidth, 5, { left: true, right: true });
                                if (snap.indicator !== null) {
                                    ViewVideo.showTimelineSnapIndicator(e.target.parentElement, snap.indicator);
                                } else {
                                    ViewVideo.hideTimelineSnapIndicator();
                                }

                                e.target.style.left  = x + 'px';
                                e.target.dataset.ftX = x;

                                var HypervideoModel = FrameTrail.module('HypervideoModel'),
                                    videoDuration = HypervideoModel.duration,
                                    leftPercent   = 100 * (x / parentWidth),
                                    widthPercent  = 100 * (elWidth / parentWidth),
                                    newStartValue = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn,
                                    newEndValue   = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;

                                FrameTrail.module('HypervideoController').currentTime = newStartValue;
                                FrameTrail.module('OverlaysController').updateControlsStart(newStartValue);
                                FrameTrail.module('OverlaysController').updateControlsEnd(newEndValue);

                            },

                            end: function(e) {

                                // The click ending this gesture must not change the selection

                                FrameTrail.module('ViewVideo').swallowNextClick();

                                e.target.classList.remove('ui-draggable-dragging');

                                var ViewVideo   = FrameTrail.module('ViewVideo');
                                ViewVideo.hideTimelineSnapIndicator();

                                var parentWidth = e.target.parentElement.offsetWidth;
                                var elWidth     = e.target.offsetWidth;
                                var x           = parseFloat(e.target.dataset.ftX);

                                // Snap-on-release: snap the final drop position (if near a target).
                                var snap = ViewVideo.computeTimelineSnap(e.target.parentElement, e.target, x, elWidth, 5, { left: true, right: true });
                                x = Math.max(0, Math.min(parentWidth - elWidth, snap.left));
                                e.target.style.left = x + 'px';

                                var HypervideoModel = FrameTrail.module('HypervideoModel'),
                                    videoDuration = HypervideoModel.duration,
                                    leftPercent   = 100 * (x / parentWidth),
                                    widthPercent  = 100 * (elWidth / parentWidth);

                                var newStart = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                var newEnd   = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;

                                // Moving the whole overlay moves its box-motion keyframes along
                                var shift = newStart - stateBefore.start;
                                if (self.hasKeyframes() && shift !== 0) {
                                    self.data.keyframes.forEach(function(kf) { kf.t += shift; });
                                }

                                self.data.start = newStart;
                                self.data.end   = newEnd;

                                self.updateTimelineElement();

                                FrameTrail.module('OverlaysController').stackTimelineView();

                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                                FrameTrail.module('OverlaysController').registerStateUndo(
                                    self,
                                    self.labels['SidebarOverlays'] + ' Move',
                                    stateBefore,
                                    self.snapshotState(['start', 'end', 'position', 'rotation', 'keyframes'])
                                );

                            }
                        }
                    });

                },

                /**
                 * I make my {{#crossLink "Overlay/timelineElement:attribute"}}timelineElement{{/crossLink}} resizable.
                 *
                 * The event handling changes my this.data.start and this.data.end attributes
                 * accordingly. Also it updates the control elements of my
                 * {{#crossLink "Resource/renderBasicPropertiesControls:method"}}properties control interface{{/crossLink}}.
                 *
                 * @method makeTimelineElementResizeable
                 */
                makeTimelineElementResizeable: function () {

                    var self = this,
                        endHandleGrabbed,
                        stateBefore;

                    var el = this.timelineElement;

                    // Inject resize handles if not yet present
                    if (!el.querySelector('.ui-resizable-e')) {
                        var handleE = document.createElement('div');
                        handleE.className = 'ui-resizable-handle ui-resizable-e';
                        el.appendChild(handleE);
                    }
                    if (!el.querySelector('.ui-resizable-w')) {
                        var handleW = document.createElement('div');
                        handleW.className = 'ui-resizable-handle ui-resizable-w';
                        el.appendChild(handleW);
                    }
                    el.classList.add('ui-resizable');

                    interact(el).resizable({
                        edges: { left: '.ui-resizable-w', right: '.ui-resizable-e' },
                        listeners: {
                            start: function(e) {

                                endHandleGrabbed = !!e.edges.right;

                                FrameTrail.module('OverlaysController').selectOverlay(self);

                                // Capture old values for undo
                                stateBefore = self.snapshotState(['start', 'end', 'position', 'rotation', 'keyframes']);

                                e.target.dataset.ftLeft  = e.target.offsetLeft;
                                e.target.dataset.ftWidth = e.target.offsetWidth;
                                e.target.style.left      = e.target.offsetLeft + 'px';
                                e.target.style.width     = e.target.offsetWidth + 'px';

                            },

                            move: function(e) {

                                var newLeft    = parseFloat(e.target.dataset.ftLeft)  + e.deltaRect.left;
                                var newWidth   = parseFloat(e.target.dataset.ftWidth) + e.deltaRect.width;
                                var parentWidth = e.target.parentElement.offsetWidth;

                                // Clamp to parent — follow the pointer 1:1, no live snapping.
                                if (newLeft < 0)                      { newWidth += newLeft; newLeft = 0; }
                                if (newLeft + newWidth > parentWidth) { newWidth = parentWidth - newLeft; }
                                if (newWidth < 2)                     { newWidth = 2; }

                                var ViewVideo = FrameTrail.module('ViewVideo');
                                var snap = ViewVideo.computeTimelineSnap(e.target.parentElement, e.target, newLeft, newWidth, 5,
                                    endHandleGrabbed ? { left: false, right: true } : { left: true, right: false });
                                if (snap.indicator !== null) {
                                    ViewVideo.showTimelineSnapIndicator(e.target.parentElement, snap.indicator);
                                } else {
                                    ViewVideo.hideTimelineSnapIndicator();
                                }

                                e.target.style.left      = newLeft + 'px';
                                e.target.style.width     = newWidth + 'px';
                                e.target.dataset.ftLeft  = newLeft;
                                e.target.dataset.ftWidth = newWidth;

                                var HypervideoModel = FrameTrail.module('HypervideoModel'),
                                    videoDuration = HypervideoModel.duration,
                                    leftPercent   = 100 * (newLeft  / parentWidth),
                                    widthPercent  = 100 * (newWidth / parentWidth),
                                    newValue;

                                if (endHandleGrabbed) {
                                    newValue = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                    FrameTrail.module('HypervideoController').currentTime = newValue;
                                    FrameTrail.module('OverlaysController').updateControlsEnd(newValue);
                                } else {
                                    newValue = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                    FrameTrail.module('HypervideoController').currentTime = newValue;
                                    FrameTrail.module('OverlaysController').updateControlsStart(newValue);
                                }

                                self.scaleOverlayElement();

                            },

                            end: function(e) {

                                // The click ending this gesture must not change the selection

                                FrameTrail.module('ViewVideo').swallowNextClick();

                                var ViewVideo   = FrameTrail.module('ViewVideo');
                                ViewVideo.hideTimelineSnapIndicator();

                                var parentWidth = e.target.parentElement.offsetWidth;
                                var finalLeft   = parseFloat(e.target.dataset.ftLeft);
                                var finalWidth  = parseFloat(e.target.dataset.ftWidth);

                                // Snap-on-release: snap the moving edge to a nearby target, then re-clamp.
                                var snap = ViewVideo.computeTimelineSnap(e.target.parentElement, e.target, finalLeft, finalWidth, 5,
                                    endHandleGrabbed ? { left: false, right: true } : { left: true, right: false });
                                finalLeft  = snap.left;
                                finalWidth = snap.width;
                                if (finalLeft < 0)                      { finalWidth += finalLeft; finalLeft = 0; }
                                if (finalLeft + finalWidth > parentWidth) { finalWidth = parentWidth - finalLeft; }
                                if (finalWidth < 2)                     { finalWidth = 2; }
                                e.target.style.left  = finalLeft + 'px';
                                e.target.style.width = finalWidth + 'px';

                                var HypervideoModel = FrameTrail.module('HypervideoModel'),
                                    videoDuration = HypervideoModel.duration,
                                    leftPercent   = 100 * (finalLeft  / parentWidth),
                                    widthPercent  = 100 * (finalWidth / parentWidth);

                                var newStart = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                var newEnd   = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;

                                // Trimming leaves box-motion keyframes where they are
                                self.data.start = newStart;
                                self.data.end   = newEnd;

                                self.updateTimelineElement();

                                FrameTrail.module('OverlaysController').stackTimelineView();

                                self.scaleOverlayElement();

                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                                FrameTrail.module('OverlaysController').registerStateUndo(
                                    self,
                                    self.labels['SidebarOverlays'] + ' Resize',
                                    stateBefore,
                                    self.snapshotState(['start', 'end', 'position', 'rotation', 'keyframes'])
                                );

                            }
                        }
                    });

                },


                /**
                 * I make my {{#crossLink "Overlay/overlayElement:attribute"}}overlayElement{{/crossLink}} draggable.
                 *
                 * The event handling changes my this.data.position.[top|left|width|height] attributes
                 * accordingly. Also it updates the control elements of my
                 * {{#crossLink "Resource/renderBasicPropertiesControls:method"}}properties control interface{{/crossLink}}.
                 *
                 * @method makeOverlayElementDraggable
                 */
                makeOverlayElementDraggable: function () {

                    var self = this,
                        stateBefore,
                        rotation = 0;

                    // A rotated box is kept on the stage by its rotated bounding box
                    var clampPosition = function(target, x, y) {
                        var parent = target.parentElement,
                            w = target.offsetWidth,
                            h = target.offsetHeight,
                            theta = rotation * Math.PI / 180,
                            halfW = (Math.abs(w * Math.cos(theta)) + Math.abs(h * Math.sin(theta))) / 2,
                            halfH = (Math.abs(w * Math.sin(theta)) + Math.abs(h * Math.cos(theta))) / 2,
                            cx = Math.max(halfW, Math.min(parent.offsetWidth  - halfW, x + w / 2)),
                            cy = Math.max(halfH, Math.min(parent.offsetHeight - halfH, y + h / 2));
                        return { x: cx - w / 2, y: cy - h / 2 };
                    };

                    var el = this.overlayElement;
                    this.overlayElement.classList.add('ui-draggable');

                    interact(el).draggable({
                        ignoreFrom: '.ui-resizable-handle, .keyframeToggle, .rotateHandle, .freeformHandles, .inlineEditing .resourceDetail',
                        listeners: {
                            start: function(e) {

                                FrameTrail.module('OverlaysController').selectOverlay(self);

                                // Capture old state for undo
                                stateBefore = self.snapshotState(['position', 'rotation', 'keyframes']);
                                rotation    = self.getRotationAt(self.editTime());

                                // The box animation must not fight the inline position below
                                FrameTrail.module('OverlayAnimator').suspendBox(self, true);

                                // Convert % positioning to px for interaction
                                e.target.dataset.ftX = e.target.offsetLeft;
                                e.target.dataset.ftY = e.target.offsetTop;
                                e.target.style.left  = e.target.offsetLeft + 'px';
                                e.target.style.top   = e.target.offsetTop  + 'px';

                            },

                            move: function(e) {

                                var parent  = e.target.parentElement;
                                var clamped = clampPosition(e.target, parseFloat(e.target.dataset.ftX) + e.dx, parseFloat(e.target.dataset.ftY) + e.dy);
                                var x = clamped.x;
                                var y = clamped.y;

                                // Follow the pointer 1:1; only show the snap guide lines (snap on release).
                                FrameTrail.module('OverlaysController').snapCanvasDrag(e.target, x, y, rotation);

                                e.target.style.left  = x + 'px';
                                e.target.style.top   = y + 'px';
                                e.target.dataset.ftX = x;
                                e.target.dataset.ftY = y;

                                FrameTrail.module('OverlaysController').updateControlsDimensions({
                                    top:    y / parent.offsetHeight * 100,
                                    left:   x / parent.offsetWidth  * 100,
                                    width:  e.target.offsetWidth  / parent.offsetWidth  * 100,
                                    height: e.target.offsetHeight / parent.offsetHeight * 100
                                });

                            },

                            end: function(e) {

                                // The click ending this gesture must not change the selection

                                FrameTrail.module('ViewVideo').swallowNextClick();

                                var x = parseFloat(e.target.dataset.ftX);
                                var y = parseFloat(e.target.dataset.ftY);
                                var parent = e.target.parentElement;

                                // Snap-on-release: snap the final drop position (if near a guide).
                                var snapped = FrameTrail.module('OverlaysController').snapCanvasDrag(e.target, x, y, rotation);
                                snapped = clampPosition(e.target, snapped.x, snapped.y);
                                x = snapped.x;
                                y = snapped.y;
                                e.target.style.left = x + 'px';
                                e.target.style.top  = y + 'px';

                                FrameTrail.module('OverlaysController').clearCanvasSnapLines();

                                var newPosition = {
                                    top:    y / parent.offsetHeight * 100,
                                    left:   x / parent.offsetWidth  * 100,
                                    width:  e.target.offsetWidth  / parent.offsetWidth  * 100,
                                    height: e.target.offsetHeight / parent.offsetHeight * 100
                                };

                                // Position, or the keyframe at the playhead when the box moves
                                self.setRect(newPosition);
                                FrameTrail.module('OverlayAnimator').suspendBox(self, false);

                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                                FrameTrail.module('OverlaysController').registerStateUndo(
                                    self,
                                    self.labels['SidebarOverlays'] + ' Move',
                                    stateBefore,
                                    self.snapshotState(['position', 'rotation', 'keyframes'])
                                );
                                FrameTrail.module('OverlaysController').refreshMotionControls(self);

                            }
                        }
                    });

                },

                /**
                 * I make my {{#crossLink "Overlay/overlayElement:attribute"}}overlayElement{{/crossLink}} resizable.
                 *
                 * The event handling changes my this.data.position.[top|left|width|height] attributes
                 * accordingly. Also it updates the control elements of my
                 * {{#crossLink "Resource/renderBasicPropertiesControls:method"}}properties control interface{{/crossLink}}.
                 *
                 * @method makeOverlayElementResizeable
                 */
                makeOverlayElementResizeable: function () {

                    var self = this,
                        stateBefore,
                        resizeEdges,
                        rotated = null,
                        autoHeight = false,
                        mediaBox = null,
                        freeBox = null;

                    // A box with the shape of its media (hasMediaRatio) keeps it on corner
                    // drags, unless Shift is held: freeBox follows the pointer, and the box
                    // takes its size along the axis it grew most; the opposite corner stays.
                    var keepShape = function(edges, parent) {
                        var s     = mediaBox,
                            ratio = s.width / s.height,
                            w     = Math.max(5, freeBox.width),
                            h     = Math.max(5, freeBox.height);
                        if (w / h >= ratio) { h = w / ratio; } else { w = h * ratio; }
                        var maxW = edges.left ? s.left + s.width  : parent.offsetWidth  - s.left,
                            maxH = edges.top  ? s.top  + s.height : parent.offsetHeight - s.top;
                        if (w > maxW) { w = maxW; h = w / ratio; }
                        if (h > maxH) { h = maxH; w = h * ratio; }
                        return {
                            left:   edges.left ? s.left + s.width  - w : s.left,
                            top:    edges.top  ? s.top  + s.height - h : s.top,
                            width:  w,
                            height: h
                        };
                    };

                    // While the height follows the content, a drag changes the width only
                    // and the top edge stays: the height is measured for the new width.
                    var contentHeightPx = function(widthPx, parent) {
                        var h = self.measureContentHeight(widthPx / parent.offsetWidth * 100);
                        return (h === null) ? null : h / 100 * parent.offsetHeight;
                    };

                    // A rotated box is resized in its own frame: the pointer delta is
                    // turned into the box's axes and the opposite corner stays put.
                    var resizeRotated = function(target, edges, keepRatio) {
                        if (autoHeight) {
                            edges = { left: edges.left, right: edges.right, top: false, bottom: true };
                        }
                        var parent = target.parentElement,
                            theta  = rotated.theta,
                            cos    = Math.cos(theta),
                            sin    = Math.sin(theta),
                            lx     =  rotated.sumX * cos + rotated.sumY * sin,
                            ly     = -rotated.sumX * sin + rotated.sumY * cos,
                            w0     = rotated.width,
                            h0     = rotated.height,
                            w      = Math.max(5, w0 + (edges.right ? lx : (edges.left ? -lx : 0))),
                            h      = autoHeight
                                ? Math.max(5, contentHeightPx(w, parent) || h0)
                                : Math.max(5, h0 + (edges.bottom ? ly : (edges.top ? -ly : 0)));
                        if (keepRatio) {
                            if (w / h >= w0 / h0) { h = w * h0 / w0; } else { w = h * w0 / h0; }
                        }
                        // anchor: the corner opposite the dragged one, relative to the centre
                        var ax0    = edges.left ? w0 / 2 : -w0 / 2,
                            ay0    = edges.top  ? h0 / 2 : -h0 / 2,
                            ax     = edges.left ? w / 2  : -w / 2,
                            ay     = edges.top  ? h / 2  : -h / 2,
                            anchorX = rotated.cx + ax0 * cos - ay0 * sin,
                            anchorY = rotated.cy + ax0 * sin + ay0 * cos,
                            cx     = Math.max(0, Math.min(parent.offsetWidth,  anchorX - (ax * cos - ay * sin))),
                            cy     = Math.max(0, Math.min(parent.offsetHeight, anchorY - (ax * sin + ay * cos)));
                        return { left: cx - w / 2, top: cy - h / 2, width: w, height: h };
                    };

                    var el = this.overlayElement;
                    this.overlayElement.classList.add('ui-resizable');

                    // Inject corner handles if not yet present
                    ['ne', 'se', 'sw', 'nw'].forEach(function(dir) {
                        if (!el.querySelector('.ui-resizable-' + dir)) {
                            var h = document.createElement('div');
                            h.className = 'ui-resizable-handle ui-resizable-' + dir;
                            el.appendChild(h);
                        }
                    });

                    interact(el).resizable({
                        edges: {
                            top:    '.ui-resizable-nw, .ui-resizable-ne',
                            right:  '.ui-resizable-ne, .ui-resizable-se',
                            bottom: '.ui-resizable-se, .ui-resizable-sw',
                            left:   '.ui-resizable-sw, .ui-resizable-nw'
                        },
                        listeners: {
                            start: function(e) {

                                FrameTrail.module('OverlaysController').selectOverlay(self);

                                resizeEdges = e.edges;
                                autoHeight  = self.hasAutoHeight();

                                // Capture old state for undo
                                stateBefore = self.snapshotState(['position', 'rotation', 'keyframes']);

                                // The box animation must not fight the inline size below
                                FrameTrail.module('OverlayAnimator').suspendBox(self, true);

                                var rotation = ((self.getRotationAt(self.editTime()) % 360) + 360) % 360;
                                rotated = (rotation > 0.01 && rotation < 359.99) ? {
                                    theta:  rotation * Math.PI / 180,
                                    cx:     e.target.offsetLeft + e.target.offsetWidth  / 2,
                                    cy:     e.target.offsetTop  + e.target.offsetHeight / 2,
                                    width:  e.target.offsetWidth,
                                    height: e.target.offsetHeight,
                                    sumX:   0,
                                    sumY:   0
                                } : null;

                                mediaBox = (self.hasMediaRatio() && e.target.offsetWidth && e.target.offsetHeight) ? {
                                    left:   e.target.offsetLeft,
                                    top:    e.target.offsetTop,
                                    width:  e.target.offsetWidth,
                                    height: e.target.offsetHeight
                                } : null;
                                freeBox = mediaBox ? Object.assign({}, mediaBox) : null;

                                // Convert % positioning to px for interaction
                                e.target.dataset.ftLeft   = e.target.offsetLeft;
                                e.target.dataset.ftTop    = e.target.offsetTop;
                                e.target.dataset.ftWidth  = e.target.offsetWidth;
                                e.target.dataset.ftHeight = e.target.offsetHeight;
                                e.target.style.left   = e.target.offsetLeft   + 'px';
                                e.target.style.top    = e.target.offsetTop    + 'px';
                                e.target.style.width  = e.target.offsetWidth  + 'px';
                                e.target.style.height = e.target.offsetHeight + 'px';

                            },

                            move: function(e) {

                                var newLeft, newTop, newWidth, newHeight;
                                var parent = e.target.parentElement;

                                if (freeBox) {
                                    freeBox.left   += e.deltaRect.left;
                                    freeBox.top    += e.deltaRect.top;
                                    freeBox.width  += e.deltaRect.width;
                                    freeBox.height += e.deltaRect.height;
                                }

                                if (rotated) {

                                    rotated.sumX += e.dx;
                                    rotated.sumY += e.dy;
                                    var box = resizeRotated(e.target, resizeEdges || e.edges, !!mediaBox && !e.shiftKey);
                                    newLeft   = box.left;
                                    newTop    = box.top;
                                    newWidth  = box.width;
                                    newHeight = box.height;

                                } else if (mediaBox && !e.shiftKey) {

                                    var kept = keepShape(resizeEdges || e.edges, parent);
                                    newLeft   = kept.left;
                                    newTop    = kept.top;
                                    newWidth  = kept.width;
                                    newHeight = kept.height;

                                    FrameTrail.module('OverlaysController').snapCanvasResize(e.target, kept, resizeEdges || e.edges);

                                } else {

                                    newLeft   = parseFloat(e.target.dataset.ftLeft)   + e.deltaRect.left;
                                    newTop    = parseFloat(e.target.dataset.ftTop)    + (autoHeight ? 0 : e.deltaRect.top);
                                    newWidth  = parseFloat(e.target.dataset.ftWidth)  + e.deltaRect.width;
                                    newHeight = parseFloat(e.target.dataset.ftHeight) + (autoHeight ? 0 : e.deltaRect.height);

                                    // Clamp to parent — follow the pointer 1:1, no live snapping.
                                    if (newLeft < 0)                        { newWidth  += newLeft;  newLeft = 0; }
                                    if (newTop  < 0)                        { newHeight += newTop;   newTop  = 0; }
                                    if (newLeft + newWidth  > parent.offsetWidth)  { newWidth  = parent.offsetWidth  - newLeft; }
                                    if (newWidth  < 5) { newWidth  = 5; }
                                    if (autoHeight) {
                                        // As fitToContent() does: a box growing past the bottom moves up
                                        newHeight = Math.min(parent.offsetHeight, contentHeightPx(newWidth, parent) || newHeight);
                                        if (newTop + newHeight > parent.offsetHeight) { newTop = parent.offsetHeight - newHeight; }
                                    }
                                    if (newTop  + newHeight > parent.offsetHeight) { newHeight = parent.offsetHeight - newTop;  }
                                    if (newHeight < 5) { newHeight = 5; }

                                    // Only show the snap guide lines; snap the actual rect on release.
                                    FrameTrail.module('OverlaysController').snapCanvasResize(
                                        e.target,
                                        { left: newLeft, top: newTop, width: newWidth, height: newHeight },
                                        autoHeight ? { left: e.edges.left, right: e.edges.right } : e.edges
                                    );

                                }

                                e.target.style.left   = newLeft   + 'px';
                                e.target.style.top    = newTop    + 'px';
                                e.target.style.width  = newWidth  + 'px';
                                e.target.style.height = newHeight + 'px';
                                e.target.dataset.ftLeft   = newLeft;
                                e.target.dataset.ftTop    = newTop;
                                e.target.dataset.ftWidth  = newWidth;
                                e.target.dataset.ftHeight = newHeight;

                                FrameTrail.module('OverlaysController').updateControlsDimensions({
                                    top:    newTop    / parent.offsetHeight * 100,
                                    left:   newLeft   / parent.offsetWidth  * 100,
                                    width:  newWidth  / parent.offsetWidth  * 100,
                                    height: newHeight / parent.offsetHeight * 100
                                });

                                self.scaleOverlayElement();

                            },

                            end: function(e) {

                                // The click ending this gesture must not change the selection

                                FrameTrail.module('ViewVideo').swallowNextClick();

                                var parent      = e.target.parentElement;
                                var finalLeft   = parseFloat(e.target.dataset.ftLeft);
                                var finalTop    = parseFloat(e.target.dataset.ftTop);
                                var finalWidth  = parseFloat(e.target.dataset.ftWidth);
                                var finalHeight = parseFloat(e.target.dataset.ftHeight);

                                // Snap-on-release: snap the moving edges, then re-clamp to parent + min size.
                                // (Snap lines are axis aligned, so a rotated box is not snapped.)
                                // (With auto height only the side edges; setRect() measures the height.)
                                if (!rotated) {
                                    var snapEdges   = resizeEdges || e.edges || {},
                                        snappedRect = FrameTrail.module('OverlaysController').snapCanvasResize(
                                        e.target,
                                        { left: finalLeft, top: finalTop, width: finalWidth, height: finalHeight },
                                        autoHeight ? { left: snapEdges.left, right: snapEdges.right } : snapEdges
                                    );
                                    // A box keeping its shape takes the snapped size of one axis
                                    if (mediaBox && !e.shiftKey) {
                                        var ratio = mediaBox.width / mediaBox.height;
                                        if (Math.abs(snappedRect.width - finalWidth) > 0.5) {
                                            snappedRect.height = snappedRect.width / ratio;
                                        } else {
                                            snappedRect.width = snappedRect.height * ratio;
                                        }
                                        snappedRect.left = snapEdges.left ? finalLeft + finalWidth  - snappedRect.width  : finalLeft;
                                        snappedRect.top  = snapEdges.top  ? finalTop  + finalHeight - snappedRect.height : finalTop;
                                    }
                                    finalLeft   = snappedRect.left;
                                    finalTop    = snappedRect.top;
                                    finalWidth  = snappedRect.width;
                                    finalHeight = snappedRect.height;
                                    if (finalLeft < 0)                        { finalWidth  += finalLeft;  finalLeft = 0; }
                                    if (finalTop  < 0)                        { finalHeight += finalTop;   finalTop  = 0; }
                                    if (finalLeft + finalWidth  > parent.offsetWidth)  { finalWidth  = parent.offsetWidth  - finalLeft; }
                                    if (finalTop  + finalHeight > parent.offsetHeight) { finalHeight = parent.offsetHeight - finalTop;  }
                                    if (finalWidth  < 5) { finalWidth  = 5; }
                                    if (finalHeight < 5) { finalHeight = 5; }
                                }
                                e.target.style.left   = finalLeft   + 'px';
                                e.target.style.top    = finalTop    + 'px';
                                e.target.style.width  = finalWidth  + 'px';
                                e.target.style.height = finalHeight + 'px';

                                FrameTrail.module('OverlaysController').clearCanvasSnapLines();

                                var newPosition = {
                                    top:    finalTop    / parent.offsetHeight * 100,
                                    left:   finalLeft   / parent.offsetWidth  * 100,
                                    width:  finalWidth  / parent.offsetWidth  * 100,
                                    height: finalHeight / parent.offsetHeight * 100
                                };

                                // Position, or the keyframe at the playhead when the box moves
                                self.setRect(newPosition);
                                FrameTrail.module('OverlayAnimator').suspendBox(self, false);

                                FrameTrail.module('HypervideoModel').newUnsavedChange('overlays');

                                FrameTrail.module('OverlaysController').registerStateUndo(
                                    self,
                                    self.labels['SidebarOverlays'] + ' Resize',
                                    stateBefore,
                                    self.snapshotState(['position', 'rotation', 'keyframes'])
                                );
                                FrameTrail.module('OverlaysController').refreshMotionControls(self);

                            }
                        }
                    });

                },

                // TODO

                setActiveInContentView: function (contentView) {
                    //console.log(this, 'setActiveInContentView', contentView);


                    this._activeStateInContentView.push(contentView);
                },


                setInactiveInContentView: function (contentView) {
                    //console.log(this, 'setInactiveInContentView', contentView);

                    this._activeStateInContentView = this._activeStateInContentView.filter(function (each) {
                        return each !== contentView;
                    })
                },

                _activeStateInContentView: null,
                activeStateInContentView: function (contentView) {
                    if (!this._activeStateInContentView) {
                        this._activeStateInContentView = [];
                    }

                    return this._activeStateInContentView.indexOf(contentView) >= 0;
                }




            }


        }
    }


);
