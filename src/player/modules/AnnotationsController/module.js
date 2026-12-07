/**
 * @module Player
 */


/**
 * I am the AnnotationsController who mediates between the data model of
 * all {{#crossLink "Annotation"}}annotations{{/crossLink}} (stored in {{#crossLink "HypervideoModel"}}HypervideoModel{{/crossLink}})
 * and their various User Interface elements (e.g. in {{#crossLink "ViewVideo"}}ViewVideo{{/crossLink}})
 *
 * @class AnnotationsController
 * @static
 */

 FrameTrail.defineModule('AnnotationsController', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;
    
    var HypervideoModel   = FrameTrail.module('HypervideoModel'),
        ViewVideo         = FrameTrail.module('ViewVideo'),
        annotationInFocus = null,
        openedAnnotation  = null,

        annotations,
        updateControlsStart      = function(){},
        updateControlsEnd        = function(){},

        // While the author chooses what to add at a place of the list: { start, end, note, hint } (see startPlacing)
        placing           = null;




    /**
     * I initialize the AnnotationsController.
     * My init process has two tasks: connect the annotation menu in the Sidebar
     * with the data model (select current annotation set) and initialize
     * the annotations (instances of type {{#crossLink "Annotation"}}Annotation{{/crossLink}})
     *
     * @method initController
     */
    function initController() {

        annotations = HypervideoModel.annotations;

        initAnnotations();

    }


    /**
     * I update the AnnotationsController during runtime.
     * My update process has two tasks: refresh the annotation menu in the Sidebar
     * with the data model (select current annotation set) and initialize
     * the annotations (instances of type {{#crossLink "Annotation"}}Annotation{{/crossLink}})
     *
     * @method updateController
     */
    function updateController() {

        // update references
        annotations = FrameTrail.module('HypervideoModel').annotations;
        ViewVideo = FrameTrail.module('ViewVideo');

        initAnnotations();

    }


    /**
     * I return the annotations of whoever is signed in: what the annotation timeline holds while
     * they are edited. All of them, also those whose condition does not hold for the viewer the
     * editor is viewing as.
     *
     * @method ownAnnotations
     * @return {Array}
     */
    function ownAnnotations() {
        var userID = String(FrameTrail.module('UserManagement').userID || '');
        return (FrameTrail.module('HypervideoModel').annotations || []).filter(function(annotation) {
            return String(annotation.data.creatorId) === userID;
        });
    }


    /**
     * I first empty all DOM elements, and then ask all
     * annotations of the current data model, to append new DOM elements,
     * which I the arrange and prepare for view.
     *
     * @method initAnnotations
     * @private
     * @param {Array} annotationsSet
     */
    function initAnnotations(annotationSet) {

        // var annotationColor;
        //
        // if (!FrameTrail.module('Database').users[FrameTrail.module('HypervideoModel').annotationSet]) {
        //     annotationColor = '999999';
        // } else {
        //     annotationColor = FrameTrail.module('Database').users[FrameTrail.module('HypervideoModel').annotationSet].color;
        // }

        // update references
        
        annotations = FrameTrail.module('HypervideoModel').annotations;

        if (annotationSet) {
            var selectedAnnotations = annotationSet;    
        } else {
            var selectedAnnotations = annotations;
        }
        
        ViewVideo = FrameTrail.module('ViewVideo');

        // Remove only timeline elements, preserving the scroller and playhead
        var scrollerTarget = ViewVideo.AnnotationTimeline.querySelector('.timelineScroller');
        if (scrollerTarget) {
            scrollerTarget.querySelectorAll('.timelineElement').forEach(function(el) { el.remove(); });
        } else {
            ViewVideo.AnnotationTimeline.querySelectorAll('.timelineElement').forEach(function(el) { el.remove(); });
        }

        for (var i = 0; i < selectedAnnotations.length; i++) {
            selectedAnnotations[i].renderInDOM();
        }

    }


    /**
     * When the global state viewSize changes, I re-arrange
     * the annotationElements and tiles, to fit the new
     * width of the browser.
     *
     * @method changeViewSize
     * @private
     */
    function changeViewSize() {

    }


    /**
     * I react to changes in the global state viewSizeChanged.
     * The state changes after a window resize event
     * and is meant to be used for performance-heavy operations.
     *
     * @method onViewSizeChanged
     * @private
     */
    function onViewSizeChanged() {

    }


    /**
     * When we are in the editMode annotations, the timeline should
     * show all timeline elements stacked, which is what I do.
     * @method stackTimelineView
     */
    function stackTimelineView() {

        var TimelineController = FrameTrail.module('TimelineController');

        // Rows, the timeline's height (it scrolls when there is no room for all rows) and the minimap
        TimelineController.stackTimeline(ViewVideo.AnnotationTimeline);

        ViewVideo.adjustLayout();
        ViewVideo.adjustHypervideo();

        // The selected annotation stays in view, whichever row it is in now
        if (annotationInFocus) {
            TimelineController.revealRow(annotationInFocus.timelineElement);
        }

        // The properties of the selected annotation show its times, also after an undo or redo of a move, a
        // resize or a typed time, which only changed the data and the bar (the fields kept the times from before)
        if (annotationInFocus) {
            updateControlsStart(annotationInFocus.data.start);
            updateControlsEnd(annotationInFocus.data.end);
        }

        // The list of annotations shows what the timeline shows: every change of the annotations, their times
        // and the timeline's filters ends here (it does nothing outside the annotations edit mode)
        var AnnotationsList = FrameTrail.module('AnnotationsList');
        if (AnnotationsList) { AnnotationsList.refresh(); }

    }


    /**
     * When we are in the editMode annotations, the timeline should
     * show all timeline elements stacked. After leaving this mode,
     * I have to reset the timelineElements and the timeline to their normal
     * layout.
     * @method resetTimelineView
     * @private
     */
    function resetTimelineView() {

        FrameTrail.module('TimelineController').unstackTimeline(ViewVideo.AnnotationTimeline);

    }


    /**
     * I am a central method of the AnnotationsController.
     * I am called from the update functions inside the HypervideoController
     * and I set the activeState of the annotations according to the current time.
     * @method updateStatesOfAnnotations
     * @param {Number} currentTime
     */
    function updateStatesOfAnnotations(currentTime) {

        var annotation;

        for (var idx in annotations) {

            annotation = annotations[idx];

            if (    annotation.data.start <= currentTime
                 && annotation.data.end   >= currentTime
                 && (!FrameTrail.module('Variables') || FrameTrail.module('Variables').shows(annotation.data))) {

                if (!annotation.activeState) {

                    annotation.setActive();

                }

            } else {

                if (annotation.activeState) {

                    annotation.setInactive();

                }

            }

        }

        if (annotationInFocus && !annotationInFocus.activeState) {
            annotationInFocus.setActive();
        }


    }



    /**
     * I open the annotationElement of an annotation in the annotationContainer.
     * if my parameter is null, I close the annotationContainer.
     * Also, I add CSS classes to the opened annotationElement, and to its left and right
     * neighbour.
     * @method setOpenedAnnotation
     * @param {Annotation or null} annotation
     * @private
     */
    function setOpenedAnnotation(annotation) {

        var itemPosition, leftOffset;


        openedAnnotation = annotation;

        if (annotation) {
            FrameTrail.triggerEvent('annotationOpened', {
                name: annotation.data.name,
                type: annotation.data.type,
                start: annotation.data.start,
                end: annotation.data.end,
                creator: annotation.data.creator
            });
        }


        for (var idx in annotations) {

            if (annotations[idx].annotationElement) { annotations[idx].annotationElement.classList.remove('open', 'previous', 'next'); }
            annotations[idx].timelineElement.classList.remove('open');
            if (annotations[idx].tileElement) { annotations[idx].tileElement.classList.remove('open'); }

        }

        if (annotation) {

            if (annotation.annotationElement) {
                annotation.annotationElement.classList.add('open');
                if (annotation.annotationElement.previousElementSibling) { annotation.annotationElement.previousElementSibling.classList.add('previous'); }
                if (annotation.annotationElement.nextElementSibling) { annotation.annotationElement.nextElementSibling.classList.add('next'); }
            }

            updateAnnotationSlider();

            ViewVideo.shownDetails = 'bottom';

            if ( annotation.data.type == 'location' && annotation.annotationElement ) {
                var _rd = annotation.annotationElement.querySelector('.resourceDetail');
                if (_rd && _rd._leafletMap) { _rd._leafletMap.invalidateSize(); }
            }

        } else {

            ViewVideo.shownDetails = null;

        }

    }



    /**
     * I find the annotation which is active. If there are more than one active annotations,
     * I return the last one which has been activated. If there is no active annotation, I return null.
     * @method findTopMostActiveAnnotation
     */
    function findTopMostActiveAnnotation() {

        var currentTime = FrameTrail.module('HypervideoController').currentTime,
            annotations = FrameTrail.module('HypervideoModel').annotations;

        return (function(){

            var allActiveAnnotations = [];

            for (var idx in annotations) {

                if (   annotations[idx].data.start <= currentTime
                    && annotations[idx].data.end >= currentTime ) {

                    allActiveAnnotations.push(annotations[idx]);

                }

            }


            if (allActiveAnnotations.length === 0) {
                if (annotations.length === 0) {
                    return null
                } else {
                    return annotations[0]
                }
            } else {

                return allActiveAnnotations.sort(function(a,b){
                    if (a.data.start > b.data.start) {
                        return -1
                    } else {
                        return 1
                    }
                })[0];

            }

        }).call();
    }



    /**
     * When an annotation is set into focus, I have to tell
     * the old annotation in the var annotationInFocus, that it
     * is no longer in focus. Then I store the Annotation (or null)
     * from my parameter in the var annotationInFocus, and inform it
     * about it.
     * @method setAnnotationInFocus
     * @param {Annotation or null} annotation
     * @return Annotation or null
     * @private
     */
    function setAnnotationInFocus(annotation) {

        var before = annotationInFocus;

        // A text typed into in its card (the list of annotations) is done when the selection goes elsewhere
        var TextInlineEditor = FrameTrail.module('TextInlineEditor');
        if (TextInlineEditor && annotationInFocus && annotation !== annotationInFocus && TextInlineEditor.isEditing(annotationInFocus)) {
            TextInlineEditor.stop();
        }

        if (annotationInFocus) {

            annotationInFocus.permanentFocusState = false;
            annotationInFocus.removedFromFocus();

            // With another annotation selected next, the edit panel keeps its tab
            removePropertiesControls(!!annotation);
        }

        annotationInFocus = annotation;

        if (annotationInFocus) {
            annotationInFocus.gotInFocus();
            // Its row may be scrolled out of the timeline
            FrameTrail.module('TimelineController').revealRow(annotationInFocus.timelineElement);
        }

        // An annotation the timeline's filters leave out is in the timeline while it is selected
        FrameTrail.module('TimelineController').selectionChanged('annotations', before, annotationInFocus);

        updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);

        var AnnotationsList = FrameTrail.module('AnnotationsList');
        if (AnnotationsList) { AnnotationsList.select(annotationInFocus); }

        return annotation;


    }


    /**
     * I select an annotation for editing (it stays selected until something
     * else is selected or the selection is cleared). Selecting never moves the
     * playhead.
     * @method selectAnnotation
     * @param {Annotation} annotation
     */
    function selectAnnotation(annotation) {

        if (annotationInFocus !== annotation) {
            setAnnotationInFocus(annotation);
        }
        if (annotation) {
            annotation.permanentFocusState = true;
        }

    }

    /**
     * I select an annotation and show its properties (the pencil of its row in the list).
     * @method openProperties
     * @param {Annotation} annotation
     */
    function openProperties(annotation) {

        selectAnnotation(annotation);
        if (annotationInFocus === annotation) {
            ViewVideo.switchInfoTab('properties');
        }

    }

    /**
     * A click on empty space in the annotation timeline clears the selection.
     * @method onTimelineClick
     * @param {Event} evt
     * @private
     */
    function onTimelineClick(evt) {

        if (FrameTrail.getState('editMode') !== 'annotations' || evt.target.closest('.timelineElement')) {
            return;
        }
        setAnnotationInFocus(null);

    }


    /**
     * When an annotation got "into focus", its {{#crossLink "Annotation/gotInFocus:method"}}gotInFocus method{{/crossLink}}
     * calls this method, to do two jobs:
     * * first, append the properties controls elements to the respective DOM element.
     * * secondly, save references to the update functions of the control interface, so that the textual data values of the controls (like start and end time) can be updated, when they are changed directly by mouse interactions with the timeline element.
     *
     * @method renderPropertiesControls
     * @param {Object} propertiesControlsInterface
     */
    function renderPropertiesControls(propertiesControlsInterface) {

        ViewVideo.EditPropertiesContainer.innerHTML = '';
        ViewVideo.EditPropertiesContainer.classList.add('active');
        ViewVideo.EditPropertiesContainer.appendChild( propertiesControlsInterface.controlsContainer );

        updateControlsStart        = propertiesControlsInterface.changeStart;
        updateControlsEnd          = propertiesControlsInterface.changeEnd;

        // Selecting keeps the tab that is shown (the list, mostly): the properties are opened by the pencil of a
        // row or by their tab, whose button this shows.
        ViewVideo.switchInfoTab(ViewVideo.infoTab);
        if (propertiesControlsInterface.initTabs) { propertiesControlsInterface.initTabs(); }

        var cm6Wrapper = ViewVideo.EditPropertiesContainer.querySelector('.cm6-wrapper');
        if ( cm6Wrapper && cm6Wrapper._cm6view ) { cm6Wrapper._cm6view.requestMeasure(); }

    }


    /**
     * I am the counterpart of {{#crossLink "AnnotationsController/renderPropertiesControls:method"}}renderPropertiesControls method{{/crossLink}}.
     * I remove the DOM element and the update functions.
     * @method removePropertiesControls
     * @param {Boolean} keepTab - Another annotation's controls follow at once: the shown tab stays
     */
    function removePropertiesControls(keepTab) {


        updateControlsStart      = function(){};
        updateControlsEnd        = function(){};

        ViewVideo.EditPropertiesContainer.classList.remove('active'); ViewVideo.EditPropertiesContainer.innerHTML = '';

        // Nothing selected: from the properties back to the list; another tab stays
        if (!keepTab) {
            ViewVideo.closePropertiesTab();
        }

    }


    /**
     * Listens to global state 'editMode'.
     * The AnnotationsController has to react on a change of the
     * editMode.
     * First it checks, wether we are entering or leaving the edit mode
     * in general (editMode is false, when not the editor is not active, otherwise
     * it is a String indicating the editMode).
     * If the editor is active, the user's own annotation set has to be selected
     * an the select menu for annotations has to be hidden.
     * Secondly it checks wether the editMode we enter or leave is 'annotations'.
     * If so, we activate or deactivate the editing options for annotations.
     *
     * @method toggleEditMode
     * @param {String or false} editMode
     * @param {String or false} oldEditMode
     */
    function toggleEditMode(editMode, oldEditMode) {

        var HypervideoModel     = FrameTrail.module('HypervideoModel');

        if ( editMode === false && oldEditMode !== false ) {
            //console.log('SHOW SEARCH BUTTON');
        }


        if (editMode === 'annotations' && oldEditMode !== 'annotations') {

            // All of the user's own, whatever their conditions say: what the timeline's filters leave out is
            // hidden there, but every annotation is rendered and can be edited once the filter is off.
            var userAnnotations = ownAnnotations();

            initAnnotations(userAnnotations);

            for (var idx in userAnnotations) {

                userAnnotations[idx].startEditing();

            }

            stackTimelineView();
            initEditOptions();
            makeTimelineDroppable(true);
            FrameTrail.module('ViewVideo').AnnotationTimeline.addEventListener('click', onTimelineClick);

        } else if (oldEditMode === 'annotations' && editMode !== 'annotations') {

            //console.log(editMode, oldEditMode, annotations);
            for (var idx in annotations) {

                annotations[idx].stopEditing();

            }

            cancelPlacing();
            setAnnotationInFocus(null);
            resetTimelineView();
            makeTimelineDroppable(false);
            FrameTrail.module('ViewVideo').AnnotationTimeline.removeEventListener('click', onTimelineClick);
            if (FrameTrail.module('AnnotationsList')) { FrameTrail.module('AnnotationsList').clear(); }
            initAnnotations();

        }

        // just to be sure
        window.setTimeout(function() {
            stackTimelineView();
        }, 500);

    }




    /**
     * When the editMode 'annotations' was entered, the #EditingOptions area
     * should show two tabs: a ResourcePicker and a tab with the annotation timelines
     * of all other users, drag new items on the annotation timeline.
     * @method initEditOptions
     * @private
     */
    function initEditOptions() {

        ViewVideo.EditingOptions.innerHTML = '';

        placing = null;

        var _hint = document.createElement('div');
        _hint.className = 'message active annotationsDragHint';
        _hint.innerHTML = '<span class="icon-annotations"></span> ' + labels['MessageHintDragAnnotations'];
        ViewVideo.EditingOptions.appendChild(_hint);

        // Shown in place of the hint while the author chooses what to add at a place of the list (startPlacing)
        var _note = document.createElement('div');
        _note.className = 'message annotationsPlacingNote';
        _note.innerHTML = '<span class="icon-annotations"></span> <span class="annotationsPlacingText"></span> '
                        + '<button type="button" class="annotationsPlacingCancel">'+ labels['GenericCancel'] +'</button>';
        _note.querySelector('.annotationsPlacingCancel').addEventListener('click', function() {
            cancelPlacing();
            ViewVideo.switchInfoTab('list');
        });
        ViewVideo.EditingOptions.appendChild(_note);

        var _aew = document.createElement('div');
        _aew.innerHTML = '<div class="overlayEditingTabs">'
                       +   '    <ul>'
                       +   '        <li><a href="#ResourceList">'+ labels['ResourceChoose'] +'</a></li>'
                       +   '        <li><a href="#CustomAnnotation">'+ labels['ResourceAddCustomAnnotation'] +'</a></li>'
                       +   '    </ul>'
                       +   '    <div id="ResourceList"></div>'
                       +   '    <div id="CustomAnnotation"></div>'
                       +   '</div>';
        var annotationsEditingOptions = _aew.firstElementChild;
        FTTabs(annotationsEditingOptions, {
            heightStyle: "fill"
        }); // Phase 2 bridge



        ViewVideo.EditingOptions.appendChild(annotationsEditingOptions);

        // While a place of the list waits for its annotation, a click on a resource or a tile adds it there.
        // Delegated: the picker renders its thumbs again after an upload. The thumbs' own buttons (preview, edit)
        // stop their clicks, and a drag's last click is swallowed, so only a plain click gets here.
        annotationsEditingOptions.addEventListener('click', function(evt) {

            var thumb = evt.target.closest('.resourceThumb');

            if (!placing || !thumb || !annotationsEditingOptions.contains(thumb) || evt.target.closest('button')) {
                return;
            }

            addAt(thumb, placing.start, placing.end);

        });

        FrameTrail.module('ResourceManager').renderResourcePicker(
            annotationsEditingOptions.querySelector('#ResourceList')
        );

        /* The 'Add Custom Annotation' tab: annotations made here, not from the library.
           data-tile tells them from library thumbs and other users' annotations of the same type. */
        var customTile = function(type, icon, title) {
            var _tw = document.createElement('div');
            _tw.innerHTML = '<div class="resourceThumb" data-type="'+ type +'" data-tile="'+ type +'">'
                    + '                  <div class="resourceOverlay">'
                    + '                      <div class="resourceIcon">'+ (icon ? '<span class="'+ icon +'"></span>' : '') +'</div>'
                    + '                  </div>'
                    + '                  <div class="resourceTitle"></div>'
                    + '              </div>';
            var tile = _tw.firstElementChild;
            tile.querySelector('.resourceTitle').textContent = title;

            var dragClone = null;
            interact(tile).draggable({
                listeners: {
                    start: function(e) {
                        var rect = e.target.getBoundingClientRect();
                        dragClone = e.target.cloneNode(true);
                        dragClone.style.position = 'fixed';
                        dragClone.style.zIndex = '1000';
                        dragClone.style.pointerEvents = 'auto';
                        dragClone.style.boxSizing = 'border-box';
                        dragClone.style.width = rect.width + 'px';
                        dragClone.style.height = rect.height + 'px';
                        dragClone.style.left = rect.left + 'px';
                        dragClone.style.top = rect.top + 'px';
                        dragClone.classList.add('ft-drag-clone');
                        document.body.appendChild(dragClone);
                        e.target.classList.add('dragPlaceholder');
                        document.body.classList.add('ft-dragging');
                    },
                    move: function(e) {
                        if (dragClone) {
                            dragClone.style.left = (parseFloat(dragClone.style.left) + e.dx) + 'px';
                            dragClone.style.top  = (parseFloat(dragClone.style.top)  + e.dy) + 'px';
                        }
                    },
                    end: function(e) {
                        // The click that ends the drag is no click on the tile
                        ViewVideo.swallowNextClick();
                        e.target.classList.remove('dragPlaceholder');
                        if (dragClone) { dragClone.remove(); dragClone = null; }
                        document.body.classList.remove('ft-dragging');
                    }
                }
            });

            return tile;
        };

        annotationsEditingOptions.querySelector('#CustomAnnotation').append(
            customTile('text', 'icon-doc-text', labels['ResourceCustomTextHTML']),
            customTile('quiz', 'icon-question-circle-o', labels['ResourceTypeQuiz']),
            customTile('location', 'icon-location-2', labels['ResourceTypeLocation']),
            customTile('html', 'icon-file-code', labels['ResourceCustomHTML'])
        );

        /* Render other users' annotation timelines in the main view container */
        var otherUsersContainer = ViewVideo.OtherUsersContainer;
        otherUsersContainer.innerHTML = '';
        var currentUserID = FrameTrail.module('UserManagement').userID;
        var hasOtherUsersAnnotations = Object.values(annotations).some(function(anno) {
            return anno.data.creatorId !== currentUserID;
        });

        if (hasOtherUsersAnnotations) {
            otherUsersContainer.insertAdjacentHTML('beforeend',
                '<div class="message active">'+ labels['MessageDragAnnotationsIntoTimeline'] +'</div>'
            );
            var timelineList = document.createElement('div');
            timelineList.className = 'timelineList';
            timelineList.dataset.zoomLevel = '1';
            otherUsersContainer.appendChild(timelineList);
            renderAnnotationTimelines(annotations, timelineList, 'creatorId', 'label', false, null, true);

            // Register the timeline zoom wrapper as a follower to sync zoom/scroll with main timelines
            var timelineZoomWrapper = timelineList.querySelector('.timelineZoomWrapper');
            var timelineZoomScroller = timelineList.querySelector('.timelineZoomScroller');
            if (timelineZoomWrapper && timelineZoomScroller) {
                FrameTrail.module('TimelineController').registerFollowerTimeline(timelineZoomWrapper, timelineZoomScroller);
            }
            otherUsersContainer.classList.add('active');
        } else {
            otherUsersContainer.classList.remove('active');
        }

    }



    /**
     * When the editMode 'annotations' has been entered, the
     * annotation timeline should be droppable for new items
     * (from the ResourcePicker or from other users' timelines).
     * A drop event should trigger the process of creating a new annotation.
     * My parameter is true or false to activate or deactivate this behavior.
     * @method makeTimelineDroppable
     * @param {Boolean} droppable
     */
    function makeTimelineDroppable(droppable) {

        if (droppable) {

            interact(ViewVideo.AnnotationTimeline).dropzone({
                accept:    '.resourceThumb, .compareTimelineElement',
                overlap:   'pointer',
                ondropactivate:   function(e) { e.target.classList.add('droppableActive'); },
                ondropdeactivate: function(e) { e.target.classList.remove('droppableActive', 'droppableHover'); var _sh = ViewVideo.PlayerProgress.querySelector('.ui-slider-handle'); if (_sh) _sh.classList.remove('highlight'); },
                ondragenter:      function(e) { e.target.classList.add('droppableHover'); var _sh = ViewVideo.PlayerProgress.querySelector('.ui-slider-handle'); if (_sh) _sh.classList.add('highlight'); },
                ondragleave:      function(e) { e.target.classList.remove('droppableHover'); var _sh = ViewVideo.PlayerProgress.querySelector('.ui-slider-handle'); if (_sh) _sh.classList.remove('highlight'); },
                ondrop: function(e) {
                    var dragged = e.relatedTarget,
                        HypervideoModel = FrameTrail.module('HypervideoModel'),
                        span;

                    if (dragged.classList.contains('compareTimelineElement')) {
                        // Another user's annotation keeps its time
                        span = { start: parseFloat(dragged.getAttribute('data-start')), end: parseFloat(dragged.getAttribute('data-end')) };
                    } else {
                        span = window.FrameTrailAnnotationList.at(FrameTrail.module('HypervideoController').currentTime, {
                            start: HypervideoModel.offsetIn,
                            end:   HypervideoModel.offsetIn + HypervideoModel.duration
                        });
                    }

                    createAnnotation(dragged, span.start, span.end);

                    var _sh2 = ViewVideo.PlayerProgress.querySelector('.ui-slider-handle'); if (_sh2) _sh2.classList.remove('highlight');
                }
            });

        } else {

            interact(ViewVideo.AnnotationTimeline).unset();

        }

    }


    /**
     * I add an annotation of the user from what was dragged onto the timeline or clicked while a place of the
     * list waited for it: a thumb of the resource picker (data-resourceID), a tile of the custom annotations
     * (data-tile) or another user's annotation (its data in _originResourceData, copied); or from a custom tile's
     * name ('text': the list's text buttons). I show it ready for editing and register the undo step, unless
     * options.deferUndo: then whoever asked registers it (registerAddUndo), or deletes the annotation unseen.
     *
     * @method createAnnotation
     * @param {HTMLElement or String} source
     * @param {Number} startTime
     * @param {Number} endTime
     * @param {Object} options { deferUndo }
     * @return {Annotation}
     */
    function createAnnotation(source, startTime, endTime, options) {

        var isElement  = typeof source !== 'string',
            resourceID = isElement ? source.getAttribute('data-resourceID') : null,
            tile       = isElement ? source.getAttribute('data-tile') : source,
            newAnnotation;

        if (tile == 'text') {
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "name":       labels['ResourceCustomTextHTML'],
                "type":       'text',
                "start":      startTime,
                "end":        endTime,
                "attributes": { "text": "" }
            });
        } else if (tile == 'html') {
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "name":       labels['ResourceCustomHTML'],
                "type":       'html',
                "start":      startTime,
                "end":        endTime,
                "attributes": { "text": "" }
            });
        } else if (tile == 'quiz') {
            // Pauses at its start (ResourceQuiz.pauseByDefault): the question is asked there.
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "name":       labels['ResourceTypeQuiz'],
                "type":       'quiz',
                "start":      startTime,
                "end":        endTime,
                "attributes": window.FrameTrailQuiz.newAttributes({
                    question: labels['SettingsQuizDefaultQuestion'],
                    answer1:  labels['SettingsQuizDefaultAnswer1'],
                    answer2:  labels['SettingsQuizDefaultAnswer2'],
                    answer3:  labels['SettingsQuizDefaultAnswer3']
                })
            });
        } else if (tile == 'location') {
            // The place is chosen in its properties (search, map)
            var locationType = FrameTrail.type('ResourceLocation').prototype;
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "name":       locationType.defaultPlace.name,
                "type":       'location',
                "start":      startTime,
                "end":        endTime,
                "attributes": locationType.newAttributes()
            });
        } else if (!resourceID) {
            // A copy of another user's annotation: editing it must not change theirs
            var resourceData = source._originResourceData;
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "name":       resourceData.name,
                "type":       resourceData.type,
                "src":        resourceData.src,
                "thumb":      resourceData.thumb,
                "start":      startTime,
                "end":        endTime,
                "attributes": JSON.parse(JSON.stringify(resourceData.attributes || {})),
                "tags":       JSON.parse(JSON.stringify(resourceData.tags || [])),
                "tagRelation": resourceData.tagRelation || null
            });
        } else {
            newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation({
                "start":      startTime,
                "end":        endTime,
                "resourceId": resourceID
            });
        }

        newAnnotation.renderInDOM();
        newAnnotation.startEditing();
        updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);
        stackTimelineView();
        FrameTrail.module('TimelineController').refreshMinimap();

        if (!(options && options.deferUndo)) {
            registerAddUndo(newAnnotation);
        }

        return newAnnotation;

    }


    /**
     * I register the undo step of an annotation that was added, with its data as they are now (a text typed into
     * its card right after it was added is added with its text).
     *
     * @method registerAddUndo
     * @param {Annotation} newAnnotation
     */
    function registerAddUndo(newAnnotation) {

        (function(annotationData) {
            var findAnnotation = function() {
                var annotations = FrameTrail.module('HypervideoModel').annotations;
                for (var i = 0; i < annotations.length; i++) {
                    if (annotations[i].data.created === annotationData.created) {
                        return annotations[i];
                    }
                }
                return null;
            };
            FrameTrail.module('UndoManager').register({
                category: 'annotations',
                description: labels['SidebarMyAnnotations'] + ' ' + labels['GenericAdd'],
                undo: function() {
                    var annotation = findAnnotation();
                    if (annotation) { deleteAnnotation(annotation, true); }
                },
                redo: function() {
                    var restoredAnnotation = FrameTrail.module('HypervideoModel').newAnnotation(annotationData, true);
                    restoredAnnotation.renderInDOM();
                    restoredAnnotation.startEditing();
                    updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);
                    stackTimelineView();
                    FrameTrail.module('TimelineController').refreshMinimap();
                }
            });
        })(JSON.parse(JSON.stringify(newAnnotation.data)));

    }


    /**
     * I add an annotation at a place of the list (see createAnnotation for the source), select it, show the list
     * and seek to its start. A text is typed into in its card right away, as a Text overlay is on the video after
     * its drop: its undo step comes when the typing ends, and one left empty is deleted without a trace
     * (TextInlineEditor.finishCard).
     *
     * @method addAt
     * @param {HTMLElement or String} source
     * @param {Number} startTime
     * @param {Number} endTime
     * @return {Annotation}
     * @private
     */
    function addAt(source, startTime, endTime) {

        var TextInlineEditor = FrameTrail.module('TextInlineEditor'),
            tile             = (typeof source === 'string') ? source : source.getAttribute('data-tile'),
            typed            = tile === 'text' && !!TextInlineEditor,
            annotation       = createAnnotation(source, startTime, endTime, { deferUndo: typed });

        cancelPlacing();
        selectAnnotation(annotation);
        ViewVideo.switchInfoTab('list');
        FrameTrail.module('HypervideoController').currentTime = annotation.data.start;

        if (typed && !TextInlineEditor.startCard(annotation, { isNew: true })) {
            registerAddUndo(annotation);
        }

        return annotation;

    }


    /**
     * I add a text at a place of the list (its text buttons) and start typing into its card.
     *
     * @method addText
     * @param {Object} slot { start, end }, absolute seconds (FrameTrailAnnotationList.slot)
     */
    function addText(slot) {

        if (!slot || FrameTrail.getState('editMode') !== 'annotations') { return; }

        addAt('text', slot.start, slot.end);

    }


    /**
     * I start choosing what to add at a place of the list (its "+"): the Add tab opens and says so in place of
     * its hint, and the next click on a resource or a tile there adds the annotation at that time (see the click
     * listener in initEditOptions). Dragging onto the timeline works as ever meanwhile. cancelPlacing() ends it.
     *
     * @method startPlacing
     * @param {Object} slot { start, end }, absolute seconds (FrameTrailAnnotationList.slot)
     */
    function startPlacing(slot) {

        var note = ViewVideo.EditingOptions.querySelector('.annotationsPlacingNote'),
            hint = ViewVideo.EditingOptions.querySelector('.annotationsDragHint');

        if (!slot || !note || FrameTrail.getState('editMode') !== 'annotations') { return; }

        note.querySelector('.annotationsPlacingText').textContent = labels['AnnotationListPlacing'];
        note.classList.add('active');
        if (hint) { hint.classList.remove('active'); }

        // First the tab (leaving another tab ends a placing), then the place
        ViewVideo.switchInfoTab('add');
        placing = { start: slot.start, end: slot.end };

    }


    /**
     * I end choosing what to add at a place of the list, and say whether there was something to end. I do not
     * change the tab: whoever cancels by hand (the note's button, Esc) goes back to the list.
     *
     * @method cancelPlacing
     * @return {Boolean}
     */
    function cancelPlacing() {

        var wasPlacing = !!placing,
            note = ViewVideo.EditingOptions.querySelector('.annotationsPlacingNote'),
            hint = ViewVideo.EditingOptions.querySelector('.annotationsDragHint');

        placing = null;

        if (note) { note.classList.remove('active'); }
        if (hint) { hint.classList.add('active'); }

        return wasPlacing;

    }


    /**
     * ViewVideo tells me which tab of the edit panel is shown now (switchInfoTab): leaving the Add tab ends
     * choosing what to add, and the list that comes back shows the selected annotation's row.
     *
     * @method infoTabChanged
     * @param {String} tabName 'list', 'add' or 'properties'
     */
    function infoTabChanged(tabName) {

        if (FrameTrail.getState('editMode') !== 'annotations') { return; }

        if (tabName !== 'add') {
            cancelPlacing();
        }

        var AnnotationsList = FrameTrail.module('AnnotationsList');
        if (tabName === 'list' && AnnotationsList) {
            AnnotationsList.revealSelected();
        }

    }


    /**
     * I add an annotation from its data (as FrameTrailSerializer.parseAnnotation reads it, with created set) and show it — in the annotations editor ready for editing.
     * @method addAnnotation
     * @param {Object} data
     * @return {Annotation}
     */
    function addAnnotation(data) {

        var annotation = FrameTrail.module('HypervideoModel').newAnnotation(data, true);

        annotation.renderInDOM();

        if (FrameTrail.getState('editMode') === 'annotations') {
            annotation.startEditing();
            stackTimelineView();
        }

        updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);
        FrameTrail.module('TimelineController').refreshMinimap();

        return annotation;

    }


    /**
     * I replace all data of an annotation (its type stays) and show the change, also in its properties controls when it is selected.
     * @method replaceAnnotationData
     * @param {Annotation} annotation
     * @param {Object} data
     */
    function replaceAnnotationData(annotation, data) {

        annotation.replaceData(data);

        if (FrameTrail.getState('editMode') === 'annotations') {
            stackTimelineView();
        }

        if (annotationInFocus === annotation) {
            annotation.gotInFocus();
        }

        updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);
        FrameTrail.module('TimelineController').refreshMinimap();

        FrameTrail.module('HypervideoModel').newUnsavedChange('annotations');

    }


    /**
     * I am the starting point for the process of deleting
     * an annotation.
     * @method deleteAnnotation
     * @param {Annotation} annotation
     * @param {Boolean} skipUndo - If true, don't register undo command (used during undo/redo)
     */
    function deleteAnnotation(annotation, skipUndo) {

        // Capture data before deletion for undo
        var annotationData = JSON.parse(JSON.stringify(annotation.data));

        if (annotationInFocus === annotation) {
            setAnnotationInFocus(null);
        }
        annotation.removeFromDOM();
        //distributeTiles();
        FrameTrail.module('HypervideoModel').removeAnnotation(annotation);

        // Outside the annotations editor the timeline is not stacked.
        if (FrameTrail.getState('editMode') === 'annotations') {
            stackTimelineView();
        }
        FrameTrail.module('TimelineController').refreshMinimap();

        // Register undo command
        if (!skipUndo) {
            FrameTrail.module('UndoManager').register({
                category: 'annotations',
                description: labels['SidebarMyAnnotations'] + ' ' + labels['GenericDelete'],
                undo: function() {
                    // Recreate the annotation
                    var newAnnotation = FrameTrail.module('HypervideoModel').newAnnotation(annotationData, true);
                    newAnnotation.renderInDOM();
                    newAnnotation.startEditing();
                    updateStatesOfAnnotations(FrameTrail.module('HypervideoController').currentTime);
                    stackTimelineView();
                    FrameTrail.module('TimelineController').refreshMinimap();
                },
                redo: function() {
                    // Find the annotation by matching data and delete it again
                    var annotationsArray = FrameTrail.module('HypervideoModel').annotations;
                    for (var i = 0; i < annotationsArray.length; i++) {
                        if (annotationsArray[i].data.created === annotationData.created) {
                            deleteAnnotation(annotationsArray[i], true);
                            break;
                        }
                    }
                }
            });
        }

    }


    /**
     * I react to a change in the global state "userColor"
     * @method changeUserColor
     * @param {String} color
     */
    function changeUserColor(newColor) {

        // var annotationSets = HypervideoModel.annotationSets;
        //
        // for (var idx in annotationSets) {
        //
        //     if (annotationSets[idx].id == FrameTrail.module('UserManagement').userID && newColor.length > 1) {
        //         annotationSets[idx].color = newColor;
        //     }
        //
        // }
        //
        // if (newColor.length > 1) {
        //
        //     // REFRESH COLOR VALUES SOMEWHERE
        //
        // }

    }

    // Every rendering of timelines in this instance: { scroller, playhead, interactable, sortable }. Their playheads are
    // moved by one listener (a rendering does not add one of its own, which would stay behind after the rows are
    // gone); one that was in the page and is not any more is let go, and with it its bars' drag setup and its rows'
    // sorting (interact.js and Sortable each keep a list of what they were set up on, which holds the elements, and
    // through them the whole rendering, until it is taken off that list).
    var timelineRenders = [],
        playheadsListening = false;

    function releaseTimelineRender(render) {
        if (render.interactable) { render.interactable.unset(); render.interactable = null; }
        if (render.sortable) { render.sortable.destroy(); render.sortable = null; }
    }

    function pruneTimelineRenders() {
        timelineRenders = timelineRenders.filter(function(render) {
            if (render.scroller.isConnected) { render.wasConnected = true; return true; }
            if (!render.wasConnected) { return true; }
            releaseTimelineRender(render);
            return false;
        });
    }

    // The instance is destroyed (FrameTrail's destroy()): every rendering is let go, also one drawn into an element
    // outside the instance's own
    function releaseTimelineRenders() {
        timelineRenders.forEach(releaseTimelineRender);
        timelineRenders = [];
        if (playheadsListening) {
            playheadsListening = false;
            FrameTrail.removeEventListener('timeupdate', movePlayheads);
        }
    }

    function movePlayheads() {
        pruneTimelineRenders();
        var duration = FrameTrail.module('HypervideoModel').duration;
        if (!duration) return;
        var left = ((FrameTrail.module('HypervideoController').currentTime / duration) * 100) + '%';
        timelineRenders.forEach(function(render) { render.playhead.style.left = left; });
    }

    function addTimelineRender(render) {
        pruneTimelineRenders();
        timelineRenders.push(render);
        if (!playheadsListening) {
            playheadsListening = true;
            FrameTrail.addEventListener('timeupdate', movePlayheads);
        }
    }

    // The annotations of a collection: an array, or an object of them (the editor's)
    function collectionItems(collection) {
        return Object.keys(collection || {}).map(function(key) { return collection[key]; }).filter(function(item) {
            return item && item.data;
        });
    }

    /**
     * The rows of a Timelines rendering by a field of the annotations: creatorId (one per user, in the user's colour,
     * named by the user), type (one per type of annotation, named as the type filter names it, in the theme's accent
     * colour: a row's annotations can be by several users), or any other field (one per value it has). An annotation
     * without a value for the field has no row.
     *
     * @method rowsByField
     * @param {Array} annotations
     * @param {String} aspect
     * @param {String} sortBy a property of the rows (label)
     * @return {Array} [{ id, label, color, icon, userID, annotations }]
     */
    function rowsByField(annotations, aspect, sortBy) {

        var byId  = Object.create(null),
            list  = [],
            users = FrameTrail.module('Database').users || {};

        annotations.forEach(function(annotation) {

            var id = annotation.data[aspect];
            if (!id) return;

            if (!byId[id]) {
                var user = users[annotation.data.creatorId],
                    row  = { id: String(id), userID: annotation.data.creatorId, annotations: [] };
                if (aspect === 'type') {
                    row.label = FrameTrail.module('Localization').typeName(id);
                    row.color = 'var(--accent-color)';
                    row.icon  = 'icon-category';
                } else {
                    row.label = (aspect === 'creatorId') ? annotation.data.creator : String(id);
                    // The colour comes from data: set as a property, it can only be a colour
                    row.color = user ? '#' + user.color : '#444444';
                    row.icon  = (aspect === 'creatorId') ? 'icon-user' : 'icon-tag';
                }
                byId[id] = row;
                list.push(row);
            }

            byId[id].annotations.push(annotation);

        });

        list.sort(function(a, b) {
            var x = String(a[sortBy] == null ? '' : a[sortBy]),
                y = String(b[sortBy] == null ? '' : b[sortBy]);
            return (x < y) ? -1 : (x > y) ? 1 : ((a.label < b.label) ? -1 : (a.label > b.label) ? 1 : 0);
        });

        return list;

    }

    /**
     * The rows of a Timelines rendering by tags (filterAspect "tags"): one per tag without a group
     * (TagModel.getScheme: in order of rank, then label), then one per tag no definition names (by id). An annotation
     * lies in the row of each such tag it names, directly or through one of its values. With rowTags (a view's
     * collectionFilter.tags) only their rows: a value names the row of its group.
     *
     * @method rowsByTags
     * @param {Array} annotations
     * @param {Array} [rowTags]
     * @return {Array} [{ id, label, description, color, icon, scale, levels, values, annotations, known }]
     */
    function rowsByTags(annotations, rowTags) {

        var TagModel = FrameTrail.module('TagModel'),
            scheme   = TagModel.getScheme(),
            places   = scheme.tags,
            rowOf    = function(tag) { return places[tag] ? places[tag].row : String(tag); },
            only     = (Array.isArray(rowTags) && rowTags.length) ? rowTags.map(rowOf) : null,
            byId     = Object.create(null),
            list     = [];

        annotations.forEach(function(annotation) {
            var seen = [];
            (Array.isArray(annotation.data.tags) ? annotation.data.tags : []).forEach(function(tag) {
                if (typeof tag !== 'string' || !tag) return;
                var row = rowOf(tag);
                if (seen.indexOf(row) !== -1 || (only && only.indexOf(row) === -1)) return;
                seen.push(row);
                (byId[row] = byId[row] || []).push(annotation);
            });
        });

        var tagRow = function(row, rowAnnotations, known) {
            return {
                id:          row.id,
                label:       row.label,
                description: row.description,
                color:       TagModel.colorOf(row.id) || 'var(--accent-color)',
                icon:        'icon-tag',
                scale:       (row.values.length && row.scale === 'ordinal') ? 'ordinal' : 'nominal',
                levels:      row.values.length,
                values:      row.values,
                annotations: rowAnnotations,
                known:       known
            };
        };

        scheme.rows.forEach(function(row) {
            if (!byId[row.id]) return;
            list.push(tagRow(row, byId[row.id], true));
            delete byId[row.id];
        });

        Object.keys(byId).sort().forEach(function(id) {
            list.push(tagRow({ id: id, label: id, description: '', scale: 'nominal', values: [] }, byId[id], false));
        });

        return list;

    }

    /**
     * The values of a row an annotation names (tags that are values of the row's group), in their order in its tags,
     * and how they relate (frametrail:tagRelation: "evolving" or "contrasting", when it names two or more; else null).
     *
     * @method valuesInRow
     * @param {Object} annotation
     * @param {Object} row a row of rowsByTags
     * @return {Object} { values: [ids], relation }
     */
    function valuesInRow(annotation, row) {

        var places = FrameTrail.module('TagModel').getScheme().tags,
            values = [];

        (Array.isArray(annotation.data.tags) ? annotation.data.tags : []).forEach(function(tag) {
            var place = places[tag];
            if (place && place.row === row.id && place.level > 0 && values.indexOf(tag) === -1) { values.push(tag); }
        });

        var relation = annotation.data.tagRelation;

        return { values: values, relation: (values.length > 1 && (relation === 'evolving' || relation === 'contrasting')) ? relation : null };

    }

    /**
     * A CSS colour (a custom property of the theme, a colour mixed by the browser) as the browser draws it, for a canvas:
     * worked out on a probe in the player, where the theme's properties are.
     *
     * @method resolvedColor
     * @param {String} css
     * @return {String}
     */
    function resolvedColor(css) {
        var target = FrameTrail.getState('target');
        if (typeof target === 'string') { target = document.querySelector(target); }
        var scope = (target && (target.querySelector('.mainContainer') || target)) || document.body,
            probe = document.createElement('span');
        probe.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden;';
        probe.style.color = css;
        scope.appendChild(probe);
        var drawn = window.getComputedStyle(probe).color;
        probe.remove();
        return drawn || '#888888';
    }

    // A piece of a bar's drawing: from bottom, as high as height (percent of the row), in colour.
    function tagValuePiece(box, color, bottom, height) {
        var piece = document.createElement('div');
        piece.className = 'tagValue';
        piece.style.bottom = bottom + '%';
        piece.style.height = height + '%';
        if (color) piece.style.setProperty('--tag-color', color);
        box.appendChild(piece);
        return piece;
    }

    /**
     * I draw what an annotation's bar in a row by tags shows: its values in their colours (TagModel.colorOf; the
     * row's colour where it names only the group). On an ordinal scale a value is as high as its level among the
     * values. One value: a bar; several at once: equal shares one above the other (as high as the highest of them);
     * contrasting: on an ordinal scale bars of their own heights in front of each other (the lowest in front), else
     * shares with a line between them; evolving: one shape that goes from each value's height and colour to the next
     * (clip-path and a gradient).
     *
     * @method drawTagValues
     * @param {HTMLElement} element the bar (renderCompareTimelineItem)
     * @param {Object} annotation
     * @param {Object} row a row of rowsByTags
     */
    function drawTagValues(element, annotation, row) {

        var TagModel = FrameTrail.module('TagModel'),
            places   = TagModel.getScheme().tags,
            found    = valuesInRow(annotation, row),
            values   = found.values,
            relation = found.relation,
            ordinal  = row.scale === 'ordinal',
            height   = function(tag) { return ordinal ? (100 * places[tag].level / places[tag].levels) : 100; },
            color    = function(tag) { return TagModel.colorOf(tag) || row.color; },
            box      = document.createElement('div');

        box.className = 'tagValues';
        if (relation) { element.setAttribute('data-relation', relation); }

        // A graph (frametrail:graphdata) is drawn in the colour of its value, or its row, on the row's ground: as high
        // as each of its numbers, where a coloured bar behind it would show the opposite
        var graph = element.querySelector(':scope > .graphDataContainer');
        if (graph) {
            var ink = resolvedColor(values.length ? color(values[0]) : row.color);
            graph.querySelectorAll('canvas').forEach(function(canvas) {
                var context = canvas.getContext('2d');
                context.globalCompositeOperation = 'source-in';
                context.fillStyle = ink;
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.globalCompositeOperation = 'source-over';
            });
            return;
        }

        if (!values.length) {

            tagValuePiece(box, row.color, 0, 100);

        } else if (relation === 'evolving') {

            var shape  = tagValuePiece(box, null, 0, 100),
                points = values.map(function(tag, i) {
                    return (100 * i / (values.length - 1)) + '% ' + (100 - height(tag)) + '%';
                });
            shape.classList.add('evolving');
            shape.style.clipPath = 'polygon(' + points.join(', ') + ', 100% 100%, 0% 100%)';
            shape.style.background = 'linear-gradient(to right, ' + values.map(color).join(', ') + ')';

        } else if (relation === 'contrasting' && ordinal) {

            values.slice().sort(function(a, b) { return height(b) - height(a); }).forEach(function(tag) {
                tagValuePiece(box, color(tag), 0, height(tag)).classList.add('contrasting', 'overlapping');
            });

        } else {

            var top   = ordinal ? Math.max.apply(null, values.map(height)) : 100,
                share = top / values.length;
            values.forEach(function(tag, i) {
                var piece = tagValuePiece(box, color(tag), i * share, share);
                if (relation === 'contrasting') { piece.classList.add('contrasting'); }
            });

        }

        // Beneath a graph of the annotation (frametrail:graphdata), which is drawn over its values
        element.insertBefore(box, element.querySelector(':scope > .graphDataContainer'));

    }

    /**
     * I put the legend of a row by tags into its label: each value of the row's group that its annotations name, in
     * the group's order, with its colour (the description as tooltip), then "→" and "vs" where some of them evolve or
     * contrast. Hovering or focusing an entry fades the bars that do not have it (see legendHighlight).
     *
     * @method renderTagLegend
     * @param {HTMLElement} container
     * @param {Object} row a row of rowsByTags
     */
    function renderTagLegend(container, row) {

        var TagModel  = FrameTrail.module('TagModel'),
            used      = Object.create(null),
            relations = Object.create(null);

        row.annotations.forEach(function(annotation) {
            var found = valuesInRow(annotation, row);
            found.values.forEach(function(tag) { used[tag] = true; });
            if (found.relation) { relations[found.relation] = true; }
        });

        var entry = function(text, title, color, key, value) {
            var el = document.createElement('span');
            el.className = 'timelineLegendLabel';
            el.tabIndex = 0;
            el.setAttribute(key, value);
            if (title) { el.title = title; }
            var swatch = document.createElement('span');
            swatch.className = 'timelineLegendSwatch';
            if (color) { swatch.style.setProperty('--tag-color', color); }
            el.appendChild(swatch);
            el.appendChild(document.createTextNode(text));
            container.appendChild(el);
            return el;
        };

        row.values.forEach(function(value) {
            if (used[value.id]) { entry(value.label, value.description, TagModel.colorOf(value.id) || row.color, 'data-tag', value.id); }
        });
        if (relations.evolving) {
            entry('→', labels['TimelinesValuesEvolving'], null, 'data-relation', 'evolving').classList.add('relationEntry');
        }
        if (relations.contrasting) {
            entry('vs', labels['TimelinesValuesContrasting'], null, 'data-relation', 'contrasting').classList.add('relationEntry');
        }

    }

    /**
     * I let the legends of a rendering of timelines highlight what they name: while an entry is hovered or has the
     * focus, its row's bars that have the value (or the relation) stay and the others fade.
     *
     * @method legendHighlight
     * @param {HTMLElement} scroller the rendering's .timelineZoomScroller
     */
    function legendHighlight(scroller) {

        var on = function(entry) {
            var wrapper = entry.closest('.userTimelineWrapper');
            if (!wrapper) return;
            var tag      = entry.getAttribute('data-tag'),
                relation = entry.getAttribute('data-relation');
            wrapper.classList.add('legendFocus');
            entry.classList.add('active');
            wrapper.querySelectorAll('.compareTimelineElement').forEach(function(bar) {
                var match = tag ? (bar._tagIds || []).indexOf(tag) !== -1 : bar.getAttribute('data-relation') === relation;
                bar.classList.toggle('legendMatch', match);
            });
        };

        var off = function(entry) {
            var wrapper = entry.closest('.userTimelineWrapper');
            if (!wrapper) return;
            wrapper.classList.remove('legendFocus');
            entry.classList.remove('active');
            wrapper.querySelectorAll('.legendMatch').forEach(function(bar) { bar.classList.remove('legendMatch'); });
        };

        var crossing = function(evt, enter) {
            var entry = evt.target.closest('.timelineLegendLabel');
            if (!entry || (evt.relatedTarget && entry.contains(evt.relatedTarget))) return;
            if (enter) { on(entry); } else { off(entry); }
        };

        scroller.addEventListener('mouseover', function(evt) { crossing(evt, true); });
        scroller.addEventListener('mouseout',  function(evt) { crossing(evt, false); });
        scroller.addEventListener('focusin',   function(evt) { crossing(evt, true); });
        scroller.addEventListener('focusout',  function(evt) { crossing(evt, false); });

    }

    /**
     * I render a list of annotation timelines: a row of bars over the hypervideo's time per user, per type of
     * annotation, per tag or per value of another field of the annotations (filterAspect), with the row's name, a
     * CSV export of its annotations and, by tags, a legend; a playhead; rows that can be dragged into another order;
     * a preview on hovering a bar and a seek on clicking it. As the annotations edit mode's rows of other users
     * (editorRows) it leaves out the user's own row (theirs is the timeline they edit) and its bars can be dragged,
     * onto that timeline, which copies them; a Timelines view shows every user's row and has nothing to drop bars on.
     *
     * @method renderAnnotationTimelines
     * @param {Array|Object} annotationCollection
     * @param {HTMLElement} targetElement
     * @param {String} filterAspect creatorId (default), type, tags, or another field
     * @param {String} sortBy a property of the rows by a field (label); rows by tags keep their scheme's order
     * @param {Boolean} zoomControls
     * @param {Array} [rowTags] by tags: only these tags' rows (a view's collectionFilter.tags)
     * @param {Boolean} [editorRows] the annotations edit mode's rows of other users: no own row, bars copied by dragging
     */
    function renderAnnotationTimelines(annotationCollection, targetElement, filterAspect, sortBy, zoomControls, rowTags, editorRows) {

        var aspect      = filterAspect || 'creatorId',
            byTags      = aspect === 'tags',
            annotations = collectionItems(annotationCollection),
            rows        = byTags ? rowsByTags(annotations, rowTags) : rowsByField(annotations, aspect, sortBy || 'label'),
            ownUserID   = FrameTrail.module('UserManagement').userID;

        var timelineZoomWrapper = document.createElement('div');
        timelineZoomWrapper.className = 'timelineZoomWrapper';
        var timelineZoomScroller = document.createElement('div');
        timelineZoomScroller.className = 'timelineZoomScroller';

        timelineZoomWrapper.appendChild(timelineZoomScroller);
        targetElement.classList.toggle('rowsByTags', byTags);
        targetElement.classList.toggle('copyableBars', !!editorRows);

        // Keep userLabels visible when scrolling horizontally
        timelineZoomWrapper.addEventListener('scroll', function(evt) {
            var scrollLeftVal = this.scrollLeft;
            this.querySelectorAll('.userLabel').forEach(function(el) { el.style.left = scrollLeftVal + 'px'; });
        });

        if (zoomControls) {

            var ZOOM_PRESETS = [1, 2, 4, 8];

            var zoomControlsWrapper = document.createElement('div');
            zoomControlsWrapper.className = 'zoomControlsWrapper';
            var zoomControlsInner = document.createElement('div');
            zoomControlsInner.className = 'timelineZoomControls';

            ZOOM_PRESETS.forEach(function(preset) {
                var label = preset === 1 ? 'Fit' : preset + 'x';
                var btn = document.createElement('button');
                btn.className = 'button timelineZoomPreset';
                btn.setAttribute('data-zoom', preset);
                btn.textContent = label;
                if (preset === 1) btn.classList.add('active');
                zoomControlsInner.appendChild(btn);
            });

            zoomControlsInner.addEventListener('click', function(e) {
                var btn = e.target.closest('.timelineZoomPreset');
                if (!btn) return;
                var newLevel = parseFloat(btn.getAttribute('data-zoom'));
                zoomTimelines(timelineZoomWrapper, newLevel);
                // Update active state
                zoomControlsInner.querySelectorAll('.timelineZoomPreset').forEach(function(b) { b.classList.remove('active'); });
                btn.classList.add('active');
            });

            zoomControlsWrapper.appendChild(zoomControlsInner);
            targetElement.appendChild(zoomControlsWrapper);
        }

        var movieTitle = String(FrameTrail.module('HypervideoModel').hypervideoName || '').replace(/<\/?[^>]+(>|$)/g, "");

        rows.forEach(function(row) {

            if (editorRows && aspect === 'creatorId' && row.userID === ownUserID) {
                return;
            }

            var exportFileName = movieTitle + '_' + row.label;
            if (aspect === 'creatorId') {
                exportFileName += '_' + row.userID;
            }
            exportFileName = exportFileName.replace(/[\s:]/g, '-').replace(/[|&;:$%@<>()+,]/g, '').replace(/__/g, '_').replace(/--/g, '-');

            var _utw = document.createElement('div');
            _utw.innerHTML = '<div class="userTimelineWrapper">'
                            +   '    <div class="userLabel">'
                            +   '        <span class="'+ row.icon +'"></span>'
                            +   '        <span class="userLabelText"></span>'
                            +   '        <div class="timelineValues"></div>'
                            +   '        <a class="exportTimelineDataButton" href="#" title="'+ labels['MessageAnnotationExportAsCSV'] +'" download="'+ FrameTrailMarkup.escapeAttribute(exportFileName) +'.csv">'+ labels['GenericExportData'] +' (CSV)</a>'
                            +   '    </div>'
                            +   '    <div class="userTimeline"></div>'
                            +   '</div>';
            var userTimelineWrapper = _utw.firstElementChild,
                labelElement        = userTimelineWrapper.querySelector('.userLabel'),
                legendContainer     = userTimelineWrapper.querySelector('.timelineValues'),
                userTimeline        = userTimelineWrapper.querySelector('.userTimeline');

            labelElement.querySelector('.userLabelText').textContent = row.label;
            if (row.description) { labelElement.querySelector('.userLabelText').title = row.description; }

            // The colour comes from data (a user's, a tag's): set as a property, it can only be a colour. A tag's colour is chosen for its bars, not for text on the theme's ground (a yellow cannot be read on white): a row by tags keeps the theme's text colour and shows its colour in its icon
            if (byTags) {
                labelElement.firstElementChild.style.color = row.color;
            } else {
                labelElement.style.color = row.color;
            }

            userTimelineWrapper._row = row;
            userTimelineWrapper.dataset.rowId = row.id;

            if (byTags) {
                renderTagLegend(legendContainer, row);
                userTimelineWrapper.style.setProperty('--tag-row-color', row.color);
                if (row.scale === 'ordinal') {
                    userTimeline.classList.add('ordinalRow');
                    userTimeline.style.setProperty('--tag-levels', String(row.levels));
                }
            }

            var overlapLeft = false,
                overlapRight = false;

            row.annotations.forEach(function(annotation) {
                var compareTimelineItem = annotation.renderCompareTimelineItem();
                if (compareTimelineItem.classList.contains('overlapLeft')) overlapLeft = true;
                if (compareTimelineItem.classList.contains('overlapRight')) overlapRight = true;
                if (byTags) {
                    drawTagValues(compareTimelineItem, annotation, row);
                } else {
                    compareTimelineItem.style.backgroundColor = row.color;
                }
                userTimeline.appendChild(compareTimelineItem);
            });

            if (overlapLeft) {
                userTimeline.insertAdjacentHTML('beforeend', '<div class="overlapIndicatorLeft"><span class="icon-angle-double-left"></span></div>');
            }
            if (overlapRight) {
                userTimeline.insertAdjacentHTML('beforeend', '<div class="overlapIndicatorRight"><span class="icon-angle-double-right"></span></div>');
            }

            timelineZoomScroller.appendChild(userTimelineWrapper);

        });

        // Add playhead indicator
        var playhead = document.createElement('div');
        playhead.className = 'timelinePlayhead';
        timelineZoomScroller.appendChild(playhead);

        // A row's CSV is made when it is asked for, as a file the link then downloads
        timelineZoomScroller.addEventListener('click', function(evt) {
            var link = evt.target.closest('.exportTimelineDataButton');
            if (!link) return;
            var wrapper = link.closest('.userTimelineWrapper');
            if (!wrapper || !wrapper._row) { evt.preventDefault(); return; }
            if (link._objectURL) { URL.revokeObjectURL(link._objectURL); }
            link._objectURL = getAnnotationDataAsCSV(wrapper._row.annotations, byTags ? wrapper._row : null);
            link.href = link._objectURL;
        });

        // A click on a bar goes to its start
        timelineZoomScroller.addEventListener('click', function(evt) {
            var bar = evt.target.closest('.compareTimelineElement');
            if (!bar || !timelineZoomScroller.contains(bar)) return;
            FrameTrail.module('HypervideoController').currentTime = parseFloat(bar.getAttribute('data-start')) + 0.05;
        });

        if (byTags) {
            legendHighlight(timelineZoomScroller);
        }

        targetElement.appendChild(timelineZoomWrapper);

        addTimelineRender({ scroller: timelineZoomScroller, playhead: playhead, interactable: editorRows ? makeTimelineItemsDraggable(timelineZoomScroller) : null,
                            sortable: makeTimelinesSortable(timelineZoomScroller) });

        // Set up preview popup (detach to body on hover to escape overflow clipping)
        FrameTrail.module('TimelineController').setupPreviewPopup(timelineZoomWrapper, '.compareTimelineElement');

    }

    /**
     * I let the bars of a rendering of timelines be dragged, all through one setup: a copy of the bar follows the
     * pointer up and down, and the editor's annotation timeline takes it as a copy of the annotation (see
     * makeTimelineDroppable).
     *
     * @method makeTimelineItemsDraggable
     * @param {HTMLElement} scroller
     * @return {Object} the interactable (unset once the rows are gone)
     */
    function makeTimelineItemsDraggable(scroller) {

        var dragClone = null;

        return interact('.compareTimelineElement', { context: scroller }).draggable({
            listeners: {
                start: function(e) {
                    var rect = e.target.getBoundingClientRect();
                    dragClone = e.target.cloneNode(true);
                    dragClone.style.position = 'fixed';
                    dragClone.style.zIndex = '1000';
                    dragClone.style.pointerEvents = 'auto';
                    dragClone.style.boxSizing = 'border-box';
                    dragClone.style.width = rect.width + 'px';
                    dragClone.style.height = rect.height + 'px';
                    dragClone.style.left = rect.left + 'px';
                    dragClone.style.top = rect.top + 'px';
                    dragClone.classList.add('ft-drag-clone');
                    document.body.appendChild(dragClone);
                    e.target.classList.add('dragPlaceholder');
                    document.body.classList.add('ft-dragging');
                },
                move: function(e) {
                    if (dragClone) {
                        dragClone.style.top = (parseFloat(dragClone.style.top) + e.dy) + 'px';
                    }
                },
                end: function(e) {
                    e.target.classList.remove('dragPlaceholder');
                    if (dragClone) { dragClone.remove(); dragClone = null; }
                    document.body.classList.remove('ft-dragging');
                }
            }
        });

    }

    /**
     * The text of a text, HTML or entity annotation as plain text: its HTML (stored escaped: getTextHTML), parsed in a
     * document of its own, where nothing of it loads or runs.
     *
     * @method plainTextOf
     * @param {Object} annotation
     * @return {String}
     */
    function plainTextOf(annotation) {
        var item = annotation.resourceItem,
            html = (item && typeof item.getTextHTML === 'function') ? item.getTextHTML() : ((annotation.data.attributes && annotation.data.attributes.text) || '');
        return new DOMParser().parseFromString(html || '', 'text/html').body.textContent;
    }

    // A field of a tab-separated line: its tabs and line breaks as spaces.
    function csvField(value) {
        return String(value == null ? '' : value).replace(/[\t\r\n]+/g, ' ');
    }

    /**
     * I prepare the annotationData for the CSV File Export: start, end and what each annotation says (its name, or
     * the text of a text or HTML annotation), separated by tabs. For a row by tags also its values there, joined by
     * "→" where they evolve, "vs" where they contrast, "," otherwise.
     *
     * @method getAnnotationDataAsCSV
     * @param {Array} annotationData
     * @param {Object} [tagRow] a row of rowsByTags
     * @return {String} an object URL of the file
     */
    function getAnnotationDataAsCSV(annotationData, tagRow) {

        var TagModel  = FrameTrail.module('TagModel'),
            csvString = tagRow ? 'StartTime\tEndTime\tValue\tText\n' : 'StartTime\tEndTime\tValue\n';

        for (var i = 0; i < annotationData.length; i++) {
            var data = annotationData[i].data,
                annotationContent = (data.type == 'text' || data.type == 'html') ? plainTextOf(annotationData[i]) : data.name;
            var line = [data.start, data.end];
            if (tagRow) {
                var found = valuesInRow(annotationData[i], tagRow),
                    joint = (found.relation === 'evolving') ? ' → ' : (found.relation === 'contrasting') ? ' vs ' : ', ';
                line.push(found.values.map(function(tag) { return TagModel.getTag(tag).label; }).join(joint));
            }
            line.push(annotationContent);
            csvString += line.map(csvField).join('\t') + '\n';
        }

        var csvBlob = new Blob([csvString], { type: "text/csv;charset=utf-8" });

        // return ObjectURL
        return URL.createObjectURL(csvBlob);
    }

    /**
     * I control the zoom level of all timelines which are children of the targetElement.
     * @method zoomTimelines
     * @param {HTMLElement} targetElement
     * @param {Float} zoomLevel
     */
    function zoomTimelines(targetElement, zoomLevel) {

        if (zoomLevel < 1) {
            zoomLevel = 1;
        }

        var zoomPercent = zoomLevel*100,
            currentLeft = parseInt(targetElement.scrollLeft),
            currentWidth = targetElement.querySelector('.timelineZoomScroller').offsetWidth,
            focusPoint = 2,
            positionLeft = (targetElement.offsetWidth * (zoomLevel/focusPoint)) + (targetElement.offsetWidth/focusPoint),
            currentOffset = currentLeft + (currentLeft + currentWidth - targetElement.offsetWidth);

        /*
        console.log('Left: '+ currentLeft);
        console.log('Right: '+ (currentLeft + currentWidth - targetElement.width()));
        console.log('Offset: '+ currentOffset / zoomLevel);
        */

        positionLeft = (positionLeft + (currentOffset / zoomLevel));

        if (positionLeft > 0 || zoomLevel == 1) {
            positionLeft = 0;
        }

        if ( (targetElement.offsetWidth*zoomLevel) - targetElement.offsetWidth + currentOffset < 0  ) {
            positionLeft = (targetElement.offsetWidth*zoomLevel) - targetElement.offsetWidth;
        }

        targetElement.querySelector('.timelineZoomScroller').style.width = zoomPercent + '%';

        //TODO: FIX POSITIONING
        //targetElement.scrollLeft(positionLeft);

        targetElement.parentElement.dataset.zoomLevel = zoomLevel;

    }

    /**
     * I make all timelines inside the containerElement sortable.
     * @method makeTimelinesSortable
     * @param {HTMLElement} containerElement
     * @return {Sortable} to be destroyed with the rendering (see timelineRenders)
     */
    function makeTimelinesSortable(containerElement) {
        return Sortable.create(containerElement, {
            draggable:        '.userTimelineWrapper',
            ghostClass:       'sortable-placeholder',
            filter:           '.compareTimelineElement',
            animation:        100,
            delay:            150,
            delayOnTouchOnly: true
        });
    }


    return {

        onUnload: releaseTimelineRenders,

        onChange: {
            editMode:        toggleEditMode,
            viewSize:        changeViewSize,
            viewSizeChanged: onViewSizeChanged,
            userColor:       changeUserColor,
        },

        initController:             initController,
        updateController:           updateController,
        updateStatesOfAnnotations:  updateStatesOfAnnotations,
        stackTimelineView:          stackTimelineView,

        addAnnotation:              addAnnotation,
        replaceAnnotationData:      replaceAnnotationData,
        deleteAnnotation:           deleteAnnotation,

        findTopMostActiveAnnotation: findTopMostActiveAnnotation,
        renderPropertiesControls:    renderPropertiesControls,
        renderAnnotationTimelines:   renderAnnotationTimelines,
        plainTextOf:                 plainTextOf,
        selectAnnotation:            selectAnnotation,
        openProperties:              openProperties,
        ownAnnotations:              ownAnnotations,
        startPlacing:                startPlacing,
        addText:                     addText,
        registerAddUndo:             registerAddUndo,
        cancelPlacing:               cancelPlacing,
        infoTabChanged:              infoTabChanged,

        /**
         * An annotation can be selected to be
         * the annotationInFocus (either by clicking or dragging/resizing).
         * The annotation then displays additional controls in the #EditPropertiesControls
         * element of {{#crossLink "ViewVideo"}}ViewVideo{{/crossLink}}
         * @attribute annotationInFocus
         * @type Annotation or null
         */
        set annotationInFocus(annotation) { return setAnnotationInFocus(annotation) },
        get annotationInFocus()           { return annotationInFocus                },

        /**
         * I hold the callback function for start time (annotation.data.start) of the properties controls interface
         * (see {{#crossLink "AnnotationsController/renderPropertiesControls:method"}}renderPropertiesControls{{/crossLink}}).
         *
         * I am called from the "drag" event handler in {{#crossLink "Annotation/makeTimelineElementDraggable:method"}}Annotation/makeTimelineElementDraggable(){{/crossLink}}
         * and from the "resize" event handler in {{#crossLink "Annotation/makeTimelineElementResizeable:method"}}Annotation/makeTimelineElementResizeable(){{/crossLink}}.
         *
         * @attribute updateControlsStart
         * @type Function
         * @readOnly
         */
        get updateControlsStart()      {  return updateControlsStart     },
        /**
         * I hold the callback function for end time (annotation.data.end) of the properties controls interface
         * (see {{#crossLink "AnnotationsController/renderPropertiesControls:method"}}renderPropertiesControls{{/crossLink}}).
         *
         * I am called from the "drag" event handler in {{#crossLink "Annotation/makeTimelineElementDraggable:method"}}Annotation/makeTimelineElementDraggable(){{/crossLink}}
         * and from the "resize" event handler in {{#crossLink "Annotation/makeTimelineElementResizeable:method"}}Annotation/makeTimelineElementResizeable(){{/crossLink}}.
         *
         * @attribute updateControlsEnd
         * @type Function
         * @readOnly
         */
        get updateControlsEnd()        {  return updateControlsEnd       },


        /**
         * An annotation can be opened.
         * This means it opens the AnnotationsConatiner, where it has
         * already rendered its content (the annotationElement) into.
         * @attribute openedAnnotation
         * @type Annotation or null
         */
        get openedAnnotation()           { return openedAnnotation                },
        set openedAnnotation(annotation) { return setOpenedAnnotation(annotation) }

    };

});
