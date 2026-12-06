/**
 * @module Player
 */


/**
 * I am the type definition of an Annotation. An annotation is a user-generated content
 * which is associated with start and end time of the main video.
 *
 * An annotation can hold any type of {{#crossLink "Resource"}}Resource{{/crossLink}}.
 *
 * Annotations are grouped in annotation sets, which are assigned to a user. Each user can have 0 or 1 annotation set.
 *
 * Annotations are managed by the {{#crossLink "AnnotationsController"}}AnnotationsController{{/crossLink}}.
 *
 * @class Annotation
 * @category TypeDefinition
 */



FrameTrail.defineType(

    'Annotation',

    function (FrameTrail) {
        return {
            constructor: function(data){

                this.labels = FrameTrail.module('Localization').labels;

                this.data = data;

                this.resourceItem = FrameTrail.newObject(
                    ('Resource' + data.type.charAt(0).toUpperCase() + data.type.slice(1)),
                    data
                )

                var _anWrapper = document.createElement('div');
                _anWrapper.innerHTML = '<div class="timelineElement" data-type="'+ FrameTrailMarkup.escapeAttribute(this.data.type) +'" data-uri="'+ FrameTrailMarkup.escapeAttribute(this.data.uri) +'"><div class="timelineElementIcon"></div><div class="timelineElementLabel"></div><div class="previewWrapper"></div></div>';
                this.timelineElement = _anWrapper.firstElementChild;
                this.contentViewElements = [];
                this.contentViewDetailElements = [];

            },
            prototype: {
                /** I hold the data object of an Annotation, which is stored in the {{#crossLink "Database"}}Database{{/crossLink}} and saved in one of the hypervideos's annotations files.
                 * @attribute data
                 * @type {}
                 */
                data:                   {},

                /**
                 * I hold the Resource object of the annotation.
                 * @attribute resourceItem
                 * @type Resource
                 */
                resourceItem:           {},

                /**
                 * I hold the timelineElement (a jquery-enabled HTMLElement), which indicates my start and end time.
                 * @attribute timelineElement
                 * @type HTMLElement
                 */
                timelineElement:        null,

                /**
                 * I store my state, wether I am "active" (this is, when my timelineElement is highlighted) or not.
                 * @attribute activeState
                 * @type Boolean
                 */
                activeState:            false,

                /**
                 * I store my state, wether I am "in focus" or not. See also:
                 * * {{#crossLink "Annotation/gotInFocus:method"}}Annotation/gotInFocus(){{/crossLink}}
                 * * {{#crossLink "Annotation/removedFromFocus:method"}}Annotation/removedFromFocus(){{/crossLink}}
                 * * {{#crossLink "AnnotationsController/overlayInFocus:attribute"}}AnnotationsController/overlayInFocus{{/crossLink}}
                 * @attribute permanentFocusState
                 * @type Boolean
                 */
                permanentFocusState:    false,



                /**
                 * I render my DOM elements into the DOM.
                 *
                 * I am called, when the Annotation is initialized. My counterpart ist {{#crossLink "Annotation/removeFromDOM:method"}}Annotation/removeFromDOM{{/crossLink}}.
                 *
                 * @method renderInDOM
                 */
                renderInDOM: function () {

                    var ViewVideo = FrameTrail.module('ViewVideo');

                    var timelineTarget = ViewVideo.AnnotationTimeline.querySelector('.timelineScroller');
                    (timelineTarget || ViewVideo.AnnotationTimeline).appendChild(this.timelineElement);

                    this.updateLabel();

                    this.updateTimelineElement();

                    /*
                    this.annotationElement.empty();
                    this.annotationElement.append( this.resourceItem.renderContent() );
                    ViewVideo.AreaBottomDetails.find('#AnnotationSlider').append(this.annotationElement);

                    this.previewElement.empty();
                    this.previewElement.append( this.resourceItem.renderContent() );
                    ViewVideo.AnnotationPreviewContainer.append(this.previewElement);
                    ViewVideo.AreaBottomTileSlider.append(this.tileElement);
                    */

                    if (this._brushInHandler)  { this.timelineElement.removeEventListener('mouseenter', this._brushInHandler); }
                    if (this._brushOutHandler) { this.timelineElement.removeEventListener('mouseleave', this._brushOutHandler); }
                    //this.tileElement.unbind('hover');
                    //this.tileElement.unbind('click')
                    this._brushInHandler  = this.brushIn.bind(this);
                    this._brushOutHandler = this.brushOut.bind(this);
                    this.timelineElement.addEventListener('mouseenter', this._brushInHandler);
                    this.timelineElement.addEventListener('mouseleave', this._brushOutHandler);
                    //this.tileElement.hover(this.brushIn.bind(this), this.brushOut.bind(this));

                    // self = this necessary as self can not be kept in anonymous handler function
                    var self = this;

                    /*
                    this.tileElement.click(function() {
                        if ( FrameTrail.module('AnnotationsController').openedAnnotation == self ) {
                            self.closeAnnotation();
                        } else {
                            self.openAnnotation();
                        }
                    };
                    this.timelineElement.addEventListener('click', this._annotationClickHandler);
                    */

                },


                /**
                 * I show my thumbnail, icon and label in my timelineElement.
                 *
                 * @method updateLabel
                 */
                updateLabel: function () {

                    // While hovered, the preview is shown from a popup on the body (TimelineController)
                    var _pw = this.timelineElement.querySelector('.previewWrapper')
                        || (this.timelineElement.dataset.previewDetached && document.querySelector('body > .previewPopupWrapper .previewWrapper'));
                    if (_pw) {
                        _pw.innerHTML = '';
                        _pw.append(this.resourceItem.renderThumb());
                    }

                    // Set icon from resourceItem
                    this.timelineElement.querySelector('.timelineElementIcon').innerHTML = '<span class="' + this.resourceItem.iconClass + '"></span>';

                    // Set label from resourceItem
                    this.timelineElement.querySelector('.timelineElementLabel').textContent = this.resourceItem.getDisplayLabel();

                    // My row in the list of annotations (the annotations edit mode) shows the same
                    if (this._listRow) {
                        FrameTrail.module('AnnotationsList').updateRow(this);
                    }

                },


                /**
                 * I take over new data — all of it; my type stays — and show it in my timelineElement. My data object stays the same one, since the Database and my resource item hold it.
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

                    this.timelineElement.setAttribute('data-uri', this.data.uri);
                    this.updateLabel();
                    this.updateTimelineElement();

                },


                /**
                 * I update the CSS of the {{#crossLink "Annotation/timelineElement:attribute"}}timelineElement{{/crossLink}}
                 * to its correct position within the timeline.
                 *
                 * @method updateTimelineElement
                 */
                updateTimelineElement: function () {

                    var HypervideoModel = FrameTrail.module('HypervideoModel'),
                        videoDuration   = HypervideoModel.duration,
                        positionLeft    = 100 * ((this.data.start - HypervideoModel.offsetIn) / videoDuration),
                        width           = 100 * ((this.data.end - this.data.start) / videoDuration);

                    this.timelineElement.style.top = '';
                    this.timelineElement.style.left = positionLeft + '%';
                    this.timelineElement.style.right = '';
                    this.timelineElement.style.width = width + '%';

                    this.timelineElement.classList.remove('previewPositionLeft', 'previewPositionRight');

                    if (positionLeft < 10 && width < 10) {
                        this.timelineElement.classList.add('previewPositionLeft');
                    } else if (positionLeft > 90) {
                        this.timelineElement.classList.add('previewPositionRight');
                    }

                    // My row in the list of annotations shows my time (it moves to its place when the timeline is
                    // stacked again, which every finished change of a time does)
                    if (this._listRow) {
                        FrameTrail.module('AnnotationsList').syncTime(this);
                    }

                },


                /**
                 * I remove my elements from the DOM.
                 *
                 * I am called when the Annotation is to be deleted.
                 *
                 * @method removeFromDOM
                 * @return
                 */
                removeFromDOM: function () {

                    this.timelineElement.remove();

                },


                /**
                 * I am called when the mouse pointer is hovering over one of my two DOM elements.
                 * @method brushIn
                 */
                brushIn: function () {
                    this.timelineElement.classList.add('brushed');
                },


                /**
                 * I am called when the mouse pointer is leaving the hovering area over my two DOM elements.
                 * @method brushOut
                 */
                brushOut: function () {
                    this.timelineElement.classList.remove('brushed');
                },


                /**
                 * When I am scheduled to be displayed, this is the method to be called.
                 * @method setActive
                 */
                setActive: function () {

                    this.activeState = true;
                    this.timelineElement.classList.add('active');

                },


                /**
                 * When I am scheduled to disappear, this is the method to be called.
                 * @method setInactive
                 */
                setInactive: function () {

                    this.activeState = false;
                    this.timelineElement.classList.remove('active');

                },


                /**
                 * An annotation can be "opened" and "closed".
                 *
                 * When I am called, I open the annotation, which means:
                 * * I set the current play position to my data.start value
                 * * I tell the {{#crossLink "AnnotationsController/openedAnnotation:attribute"}}AnnotationsController{{/crossLink}} to set me as the "openedAnnotation"
                 *
                 * @method openAnnotation
                 * @return
                 */
                openAnnotation: function () {

                    var ViewVideo = FrameTrail.module('ViewVideo');

                    //FrameTrail.module('HypervideoController').currentTime = this.data.start;

                    FrameTrail.module('AnnotationsController').openedAnnotation = this;

                    this.timelineElement.classList.add('open');

                    ViewVideo.ExpandButton.addEventListener('click', this.closeAnnotation.bind(this), { once: true });
                    
                },

                /**
                 * I tell the {{#crossLink "AnnotationsController/openedAnnotation:attribute"}}AnnotationsController{{/crossLink}} to set "openedAnnotation" to null.
                 * @method closeAnnotation
                 */
                closeAnnotation: function () {

                    FrameTrail.module('AnnotationsController').openedAnnotation = null;

                },


                /**
                 * I am called when the app switches to the editMode "annotations".
                 *
                 * I make sure
                 * * that my {{#crossLink "Annotation/timelineElement:attribute"}}timelineElement{{/crossLink}} is resizable and draggable
                 * * that my elements have click handlers for putting myself into focus.
                 *
                 * @method startEditing
                 */
                startEditing: function () {

                    var self = this,
                        AnnotationsController = FrameTrail.module('AnnotationsController');

                    window.setTimeout(function() {
                        self.makeTimelineElementDraggable();
                        self.makeTimelineElementResizeable();
                    }, 50);


                    // Clicking selects without moving the playhead; double-clicking jumps to my start.
                    this._annotationClickHandler = function(){
                        AnnotationsController.selectAnnotation(self);
                    };

                    this._dblClickHandler = function(evt){
                        if (evt.target.closest('.ui-resizable-handle')) { return; }
                        AnnotationsController.selectAnnotation(self);
                        FrameTrail.module('HypervideoController').currentTime = self.data.start;
                    };

                    this.timelineElement.addEventListener('click', this._annotationClickHandler);
                    this.timelineElement.addEventListener('dblclick', this._dblClickHandler);

                },

                /**
                 * When the global editMode leaves the state "annotations", I am called to
                 * stop the editing features of the annotations.
                 *
                 * @method stopEditing
                 */
                stopEditing: function () {

                    try { interact(this.timelineElement).unset(); } catch (ex) {}
                    this.timelineElement.classList.remove('ui-draggable', 'ui-draggable-dragging', 'ui-resizable');
                    this.timelineElement.querySelectorAll('.ui-resizable-handle').forEach(function(h) { h.remove(); });

                    if (this._annotationClickHandler) { this.timelineElement.removeEventListener('click', this._annotationClickHandler); this._annotationClickHandler = null; }
                    if (this._dblClickHandler) { this.timelineElement.removeEventListener('dblclick', this._dblClickHandler); this._dblClickHandler = null; }

                },


                /**
                 * I make my {{#crossLink "Overlay/timelineElement:attribute"}}timelineElement{{/crossLink}} draggable.
                 *
                 * The event handling changes my this.data.start and this.data.end attributes
                 * accordingly.
                 *
                 * @method makeTimelineElementDraggable
                 */
                makeTimelineElementDraggable: function () {

                    var self = this,
                        oldAnnotationData;

                    var el = this.timelineElement;
                    this.timelineElement.classList.add('ui-draggable');

                    interact(el).draggable({
                        ignoreFrom: '.ui-resizable-handle',
                        listeners: {
                            start: function(e) {

                                FrameTrail.module('AnnotationsController').selectAnnotation(self);

                                oldAnnotationData = Object.assign({}, self.data);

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
                                FrameTrail.module('AnnotationsController').updateControlsStart(newStartValue);
                                FrameTrail.module('AnnotationsController').updateControlsEnd(newEndValue);
                                FrameTrail.module('AnnotationsList').syncTime(self, newStartValue, newEndValue);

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

                                self.data.start = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                self.data.end   = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;

                                self.updateTimelineElement();

                                FrameTrail.module('AnnotationsController').stackTimelineView();

                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');

                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: self.data,
                                    changes: [
                                        {
                                            property: 'start',
                                            oldValue: oldAnnotationData.start,
                                            newValue: self.data.start
                                        },
                                        {
                                            property: 'end',
                                            oldValue: oldAnnotationData.end,
                                            newValue: self.data.end
                                        }
                                    ]
                                });

                                // Register undo command for timeline drag
                                (function(annotationId, capturedOldStart, capturedOldEnd, capturedNewStart, capturedNewEnd, labels) {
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
                                        description: labels['SidebarMyAnnotations'] + ' Move',
                                        undo: function() {
                                            var annotation = findAnnotation();
                                            if (!annotation) return;
                                            annotation.data.start = capturedOldStart;
                                            annotation.data.end = capturedOldEnd;
                                            annotation.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        },
                                        redo: function() {
                                            var annotation = findAnnotation();
                                            if (!annotation) return;
                                            annotation.data.start = capturedNewStart;
                                            annotation.data.end = capturedNewEnd;
                                            annotation.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        }
                                    });
                                })(self.data.created, oldAnnotationData.start, oldAnnotationData.end, self.data.start, self.data.end, self.labels);

                            }
                        }
                    });

                },

                /**
                 * I make my {{#crossLink "Annotation/timelineElement:attribute"}}timelineElement{{/crossLink}} resizable.
                 *
                 * The event handling changes my this.data.start and this.data.end attributes
                 * accordingly.
                 *
                 * @method makeTimelineElementResizeable
                 * @return
                 */
                makeTimelineElementResizeable: function () {

                    var self = this,
                        endHandleGrabbed,
                        oldAnnotationData;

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

                                FrameTrail.module('AnnotationsController').selectAnnotation(self);

                                oldAnnotationData = Object.assign({}, self.data);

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
                                    FrameTrail.module('AnnotationsController').updateControlsEnd(newValue);
                                    FrameTrail.module('AnnotationsList').syncTime(self, undefined, newValue);
                                } else {
                                    newValue = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                    FrameTrail.module('HypervideoController').currentTime = newValue;
                                    FrameTrail.module('AnnotationsController').updateControlsStart(newValue);
                                    FrameTrail.module('AnnotationsList').syncTime(self, newValue, undefined);
                                }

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

                                self.data.start = (leftPercent * (videoDuration / 100)) + HypervideoModel.offsetIn;
                                self.data.end   = ((leftPercent + widthPercent) * (videoDuration / 100)) + HypervideoModel.offsetIn;

                                self.updateTimelineElement();

                                FrameTrail.module('AnnotationsController').stackTimelineView();

                                FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');

                                FrameTrail.triggerEvent('userAction', {
                                    action: 'AnnotationChange',
                                    annotation: self.data,
                                    changes: [
                                        {
                                            property: 'start',
                                            oldValue: oldAnnotationData.start,
                                            newValue: self.data.start
                                        },
                                        {
                                            property: 'end',
                                            oldValue: oldAnnotationData.end,
                                            newValue: self.data.end
                                        }
                                    ]
                                });

                                // Register undo command for timeline resize
                                (function(annotationId, capturedOldStart, capturedOldEnd, capturedNewStart, capturedNewEnd, labels) {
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
                                        description: labels['SidebarMyAnnotations'] + ' Resize',
                                        undo: function() {
                                            var annotation = findAnnotation();
                                            if (!annotation) return;
                                            annotation.data.start = capturedOldStart;
                                            annotation.data.end = capturedOldEnd;
                                            annotation.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        },
                                        redo: function() {
                                            var annotation = findAnnotation();
                                            if (!annotation) return;
                                            annotation.data.start = capturedNewStart;
                                            annotation.data.end = capturedNewEnd;
                                            annotation.updateTimelineElement();
                                            FrameTrail.module('AnnotationsController').stackTimelineView();
                                            FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');
                                        }
                                    });
                                })(self.data.created, oldAnnotationData.start, oldAnnotationData.end, self.data.start, self.data.end, self.labels);

                            }
                        }
                    });

                },


                /**
                 * When I "got into focus" (which happens, when I become the referenced object in the AnnotationsController's
                 * {{#crossLink "AnnotationsController/annotationInFocus:attribute"}}annotationInFocus attribute{{/crossLink}}),
                 * then this method will be called.
                 *
                 * @method gotInFocus
                 */
                gotInFocus: function () {

                    FrameTrail.module('AnnotationsController').renderPropertiesControls(
                        this.resourceItem.renderTimeControls(this)
                    );

                    this.timelineElement.classList.add('highlighted');

                },


                /**
                 * See also: {{#crossLink "Annotation/gotIntoFocus:method"}}this.gotIntoFocus(){{/crossLink}}
                 *
                 * When I was "removed from focus" (which happens, when the AnnotationsController's
                 * {{#crossLink "AnnotationsController/annotationInFocus:attribute"}}annotationInFocus attribute{{/crossLink}}),
                 * is set either to null or to an other annotation than myself),
                 * then this method will be called.
                 *
                 * @method removedFromFocus
                 */
                removedFromFocus: function () {

                    this.timelineElement.classList.remove('highlighted');

                },


                /**
                 * When the global state editMode is "annotations", the user can also choose to create
                 * new annotations from other user's annotations (which makes a copy of that data and
                 * places a new annotation in the user's collection of his/her own annotations).
                 *
                 * These annotation timelines from other users are called "compare timelines" (in contrast to the user's own timeline),.
                 *
                 * For this purpose, I create a special, jquery-enabled HTMLElement, which carries
                 * all the necessary information to create a new annotation in its data attributes. The
                 * returned element is draggable, and ready to be
                 * {{#crossLink "AnnotationsController:makeTimelineDroppable:method"}}dropped onto the annotation timeline{{/crossLink}}.
                 *
                 * @method renderCompareTimelineItem
                 * @return HTMLElement
                 */
                renderCompareTimelineItem: function() {

                    var HypervideoModel = FrameTrail.module('HypervideoModel'),
                        Controller      = FrameTrail.module('HypervideoController'),
                        self            = this,
                        timeStart       = this.data.start - HypervideoModel.offsetIn,
                        videoDuration   = HypervideoModel.duration,
                        positionLeft    = 100 * (timeStart / videoDuration),
                        width           = 100 * ((this.data.end - this.data.start) / videoDuration),
                        tags            = (Array.isArray(this.data.tags) ? this.data.tags : []).filter(function(tag) {
                                              return typeof tag === 'string' && tag.length;
                                          }),
                        compareTimelineElement = document.createElement('div');

                    // Its tags as classes and in data-tags, as on thumbnails, for custom CSS (and the legends of a
                    // Timelines view by tags, which read _tagIds)
                    compareTimelineElement.className = 'compareTimelineElement';
                    FrameTrailMarkup.classTokens(tags).split(' ').forEach(function(name) {
                        if (name) { compareTimelineElement.classList.add(name); }
                    });
                    if (tags.length) { compareTimelineElement.setAttribute('data-tags', tags.join(' ')); }
                    compareTimelineElement._tagIds = tags;

                    compareTimelineElement.setAttribute('data-type', this.data.type);
                    compareTimelineElement.setAttribute('data-start', this.data.start);
                    compareTimelineElement.setAttribute('data-end', this.data.end);
                    compareTimelineElement.innerHTML = '<div class="previewWrapper"></div>'
                        + '<div class="compareTimelineElementTime">'
                        + '<div class="compareTimeStart">' + Controller.formatTime(this.data.start) + '</div>'
                        + '<div class="compareTimeEnd">' + Controller.formatTime(this.data.end) + '</div>'
                        + '</div>';

                    // Past the clip's out point (none, or the media's end not known yet: nothing to run past)
                    if (HypervideoModel.offsetOut && this.data.end > HypervideoModel.offsetOut) {
                        compareTimelineElement.classList.add('overlapRight');
                    }
                    if (HypervideoModel.offsetIn > this.data.start) {
                        compareTimelineElement.classList.add('overlapLeft');
                    }

                    compareTimelineElement.style.left = positionLeft + '%';
                    compareTimelineElement.style.width = width + '%';

                    if (positionLeft < 10 && width < 10) {
                        compareTimelineElement.classList.add('previewPositionLeft');
                    } else if (positionLeft > 90) {
                        compareTimelineElement.classList.add('previewPositionRight');
                    }

                    // The preview and the tooltip are made when the bar is first hovered (TimelineController's
                    // setupPreviewPopup): a hypervideo may have thousands of bars, most never looked at
                    compareTimelineElement._buildPreview = function() {
                        var wrapper = compareTimelineElement.querySelector('.previewWrapper');
                        if (wrapper && !wrapper.children.length) {
                            var thumb = self.resourceItem.renderThumb();
                            // In a Timelines view a thumbnail without a picture is marked as the views mark theirs
                            // (.noPicture), so it is drawn in the theme's colours (Annotation/style.css); the editor's
                            // rows of other users keep theirs
                            if (compareTimelineElement.closest('.layoutArea')) {
                                FrameTrail.type('ContentView').prototype._markThumb(thumb);
                            }
                            wrapper.appendChild(thumb);
                        }
                        if (!compareTimelineElement.hasAttribute('title') && (self.data.type == 'text' || self.data.type == 'html' || self.data.type == 'entity')) {
                            // Its text as plain text (AnnotationsController.plainTextOf: never parsed in this page, where an <img onerror> would load)
                            compareTimelineElement.setAttribute('title', FrameTrail.module('AnnotationsController').plainTextOf(self));
                        }
                    };

                    if (self.data.graphData) {
                        if (self.data.graphDataType == 'soundwave') {
                            compareTimelineElement.appendChild(self.renderSoundwave(self.data.graphData));
                        } else if (self.data.graphDataType == 'barchart') {
                            compareTimelineElement.appendChild(self.renderBarchart(self.data.graphData));
                        }
                    }

                    // Store origin data directly on element so drop handlers can read it. Dragging (in the editor's
                    // rows of other users only), and a click that goes to the start, are set up once for all the bars
                    // of a rendering (AnnotationsController.renderAnnotationTimelines).
                    compareTimelineElement._originResourceData = self.data;

                    return compareTimelineElement;

                },

                renderSoundwave: function(soundwaveDataString) {

                    var graphDataElem = document.createElement('div');
                    graphDataElem.className = 'graphDataContainer';

                    var width = 8000,
                        height = 60,
                        max_val = 100,
                        data = soundwaveDataString.split(" "),
                        canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;

                        graphDataElem.appendChild(canvas);

                        var bar_width = width / data.length;
                        var context = canvas.getContext("2d");

                        data.forEach(function(d, i) {
                            var scaled = d * height / max_val;
                            var thisY = height - Math.abs(scaled / 2) - height / 2 + 2;
                            var thisX = i * bar_width;
                            var thisHeight = Math.abs(scaled) + 2;

                            context.beginPath();
                            context.rect(thisX, thisY, bar_width, thisHeight);
                            context.fillStyle="#333333";
                            context.fill();
                            context.closePath();
                        });

                    return graphDataElem;
                },

                renderBarchart: function(barchartDataString) {

                    // One canvas, a pixel per value up to 8,000 values (at least 1,000 pixels wide); a longer series puts
                    // several values into a pixel and draws the highest of them. CSS scales it to the bar.
                    var graphDataElem = document.createElement('div');
                    graphDataElem.className = 'graphDataContainer';

                    var data    = String(barchartDataString).trim().split(/\s+/).map(function(value) {
                                      var n = parseFloat(value);
                                      return isFinite(n) ? n : 0;
                                  }),
                        height  = 60,
                        max_val = 100,
                        width   = Math.max(1000, Math.min(8000, data.length)),
                        canvas  = document.createElement('canvas'),
                        context;

                    canvas.width = width;
                    canvas.height = height;
                    graphDataElem.appendChild(canvas);

                    if (!data.length) { return graphDataElem; }

                    context = canvas.getContext('2d');
                    context.fillStyle = '#333333';

                    for (var x = 0; x < width; x++) {
                        var from = Math.floor(x * data.length / width),
                            to   = Math.max(from + 1, Math.floor((x + 1) * data.length / width)),
                            top  = 0;
                        for (var i = from; i < to && i < data.length; i++) {
                            if (Math.abs(data[i]) > top) { top = Math.abs(data[i]); }
                        }
                        var scaled = Math.min(top, max_val) * height / max_val;
                        if (scaled > 0) { context.fillRect(x, height - scaled, 1, scaled); }
                    }

                    return graphDataElem;
                },

                // TODO

                setActiveInContentView: function (contentView) {

                    // The DOM class is managed per group by the ContentView, so that
                    // consecutive same-resource annotations sharing one merged element
                    // hand the active state over seamlessly
                    if (typeof contentView.setContentItemActive === 'function') {
                        contentView.setContentItemActive(this);
                    }

                    this._activeStateInContentView.push(contentView);

                    contentView.scaleDetailElements();
                },


                setInactiveInContentView: function (contentView) {

                    if (typeof contentView.setContentItemInactive === 'function') {
                        contentView.setContentItemInactive(this);
                    }

                    this._activeStateInContentView = this._activeStateInContentView.filter(function (each) {
                        return each !== contentView;
                    })
                },

                _activeStateInContentView: null,
                activeStateInContentView: function (contentView) {
                    if (!this._activeStateInContentView) {
                        this._activeStateInContentView = [];
                    }

                    return this._activeStateInContentView.indexOf(contentView) != -1;
                }



            }


        }
    }


);
