/**
 * @module Player
 */


/**
 * I am the InteractionController.
 *
 * I listen to key events which happen on window.document & and scroll events on the 'ViewVideo' element.
 * When the keycode is in the local map keyBindings, I call the bound method.
 *
 * @class InteractionController
 * @static
 */


FrameTrail.defineModule('InteractionController', function(FrameTrail){

    // Prevent accidental drag-selection of text within FrameTrail's own UI.
    // Uses pointer events to cover both mouse and touch input.
    // Double/triple-click word/line selection is still allowed via e.detail >= 2.
    //
    // Scope notes (important — this used to be a document-wide block):
    //  - The block only applies inside this FrameTrail instance's root element,
    //    so text on the surrounding host page (when FrameTrail is embedded) stays
    //    selectable.
    //  - Selectable content regions are exempted: the interactive transcript,
    //    form fields, contenteditable areas, and anything opting in via the
    //    .ft-selectable class. This lets users select transcript text while
    //    overlay/timeline/slider dragging is still protected.
    function guardSelection(e) {
        if (e.pointerType !== 'mouse') return; // touch/pen don't trigger selectstart
        if (e.detail >= 2) return;

        // Only guard within this instance's own UI; never touch host-page selection.
        var rootSelector = FrameTrail.getState('target');
        if (!rootSelector || !e.target.closest(rootSelector)) return;

        // Leave genuinely selectable regions alone.
        if (e.target.closest('[contenteditable], input, textarea, .transcriptContainer, .customhtmlContainer, .ft-selectable')) return;

        function onSelectStart(evt) {
            evt.preventDefault();
        }
        function onUp() {
            document.removeEventListener('selectstart', onSelectStart);
            document.removeEventListener('pointerup', onUp);
        }
        document.addEventListener('selectstart', onSelectStart);
        document.addEventListener('pointerup', onUp);
    }

    // Taken away again when the instance is destroyed (onUnload)
    document.addEventListener('pointerdown', guardSelection);


    var keyBindings = {

            "38": interfaceUp,
            "40": interfaceDown,

            "37": interfaceLeft,
            "39": interfaceRight,

            "32": spaceKey,

            "27": escapeKey


        },
        scrollThreshold = 10,
        scrollUpBlocked = false,
        scrollDownBlocked = false,
        scrollLeftBlocked = false,
        scrollRightBlocked = false;

    var activityCheck, inactivityTimeout;
    var _keydownHandler = null, _mousemoveHandler = null;


    /**
     * I set the event listener which triggers the appropriate event-handler.
     * @method initController
     * @return CallExpression or undefined
     */
    function initController() {

        scrollUpBlocked = false,
        scrollDownBlocked = false,
        scrollLeftBlocked = false,
        scrollRightBlocked = false;

        var targetEl = document.querySelector(FrameTrail.getState('target'));

        if (_keydownHandler) { document.removeEventListener('keydown', _keydownHandler); }
        _keydownHandler = function(evt){

            // Save when ctrl+s or command+s
            if ((evt.metaKey || evt.ctrlKey) && evt.keyCode == 83) {
                var saveTarget = FrameTrail.module('StorageManager').saveTarget();
                if (saveTarget === 'save') {
                    // Nothing changed, nothing to say.
                    if (FrameTrail.getState('unsavedChanges')) {
                        FrameTrail.module('HypervideoModel').save();
                    }
                } else if (saveTarget === 'pageFile' && FrameTrail.getState('editMode')) {
                    // A page opened from disk: into its own file, as the Save button does.
                    FrameTrail.module('HypervideoModel').saveToFile();
                } else {
                    FrameTrail.module('ExportDialog').open();
                }
                evt.preventDefault();
                return false;
            }

            // Undo/Redo when ctrl+z / ctrl+shift+z (or cmd on Mac)
            // Only when in edit mode and not focused on a text field (input, textarea,
            // contenteditable: Quill, CodeMirror), which has its own undo
            if ((evt.metaKey || evt.ctrlKey) && evt.keyCode == 90) {
                // Check if we're in edit mode and not in an editable element
                if (FrameTrail.getState('editMode') &&
                    evt.target.tagName !== 'INPUT' &&
                    evt.target.tagName !== 'TEXTAREA' &&
                    !evt.target.isContentEditable &&
                    !evt.target.closest('.cm-editor')) {

                    if (evt.shiftKey) {
                        // Redo: Ctrl+Shift+Z / Cmd+Shift+Z
                        FrameTrail.module('UndoManager').redo();
                    } else {
                        // Undo: Ctrl+Z / Cmd+Z
                        FrameTrail.module('UndoManager').undo();
                    }
                    evt.preventDefault();
                    return false;
                }
            }

            // Redo with Ctrl+Y (Windows convention)
            if ((evt.metaKey || evt.ctrlKey) && evt.keyCode == 89) {
                if (FrameTrail.getState('editMode') &&
                    evt.target.tagName !== 'INPUT' &&
                    evt.target.tagName !== 'TEXTAREA' &&
                    !evt.target.isContentEditable &&
                    !evt.target.closest('.cm-editor')) {

                    FrameTrail.module('UndoManager').redo();
                    evt.preventDefault();
                    return false;
                }
            }

            // Keys typed into a text field are text (space, arrows), not player keys
            if (    evt.target.tagName === 'INPUT'
                 || evt.target.tagName === 'TEXTAREA'
                 || evt.target.isContentEditable) {

                return;
            }

            return keyBindings[evt.keyCode] && keyBindings[evt.keyCode].call(this, evt);

        };
        document.addEventListener('keydown', _keydownHandler);

        if (_mousemoveHandler) {
            document.removeEventListener('mousemove', _mousemoveHandler);
            document.removeEventListener('pointermove', _mousemoveHandler);
        }
        _mousemoveHandler = function(evt){
            FrameTrail.changeState('userActivity', true);
        };
        document.addEventListener('mousemove', _mousemoveHandler);
        document.addEventListener('pointermove', _mousemoveHandler);

        initActivityCheck();

        /*
        $('body').off('mousewheel'+ namespace, '.viewVideo').on('mousewheel'+ namespace, '.viewVideo', function(evt) {

            if (evt.deltaY >= scrollThreshold && !scrollUpBlocked) {

                scrollUpBlocked = true;
                interfaceUp();
                window.setTimeout(function() {
                    scrollUpBlocked = false;
                }, 700);

            } else if (evt.deltaY <= - scrollThreshold && !scrollDownBlocked) {

                scrollDownBlocked = true;
                interfaceDown();
                window.setTimeout(function() {
                    scrollDownBlocked = false;
                }, 700);

            } else if (evt.deltaX >= scrollThreshold && !scrollRightBlocked) {

                scrollRightBlocked = true;
                interfaceRight();
                window.setTimeout(function() {
                    scrollRightBlocked = false;
                }, 500);

            } else if (evt.deltaX <= - scrollThreshold && !scrollLeftBlocked) {

                scrollLeftBlocked = true;
                interfaceLeft();
                window.setTimeout(function() {
                    scrollLeftBlocked = false;
                }, 500);

            }

        });
        */


    };


    /**
     * I {{#crossLink "ViewVideo/slidePositionUp:method"}}slide the video view up{{#crossLink}}.
     *
     * In case the annotation position is set to 'top' and no annotation has been opened before, I try to {{#crossLink "Annotation/openAnnotation:method"}}open the first annotation{{/crossLink}}.
     *
     * @method interfaceUp
     */
    function interfaceUp(evt) {

        var ViewVideo = FrameTrail.module('ViewVideo');

        // Details open only in the dynamic layout (config.openAnnotations): no key clicks a thumbnail into a preview
        if ( FrameTrail.getState('hv_config_openAnnotations') === 'preview' ) { return; }

        if ( FrameTrail.getState('slidePosition') == 'middle'
            && ViewVideo.AreaTopContainer.getAttribute('data-size') != 'large'
            && !!ViewVideo.AreaTopDetails.querySelector('.collectionElement') ) {

            var activeContentViewContainer = ViewVideo.AreaTopContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && !activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _first = activeContentViewContainer.querySelector('.collectionElement'); if (_first) _first.click();
            } else {
                ViewVideo.shownDetails = 'top';
            }

        } else if ( FrameTrail.getState('slidePosition') == 'bottom' ) {
            ViewVideo.shownDetails = null;
        }
        /*
        var currentAnnotation = FrameTrail.module('AnnotationsController').findTopMostActiveAnnotation();

        if (     FrameTrail.getState('hv_config_annotationsPosition') == 'top'
             &&  FrameTrail.getState('hv_config_annotationsVisible')
             &&  FrameTrail.getState('slidePosition') == 'middle'
             &&  currentAnnotation !== null) {

            currentAnnotation.openAnnotation();

        } else {

            FrameTrail.module('ViewVideo').slidePositionUp();

        }
        */

    };


    /**
     * I {{#crossLink "ViewVideo/slidePositionDown:method"}}slide the video view down{{#crossLink}}.
     *
     * In case the annotation position is set to 'bottom' and no annotation has been opened before, I try to {{#crossLink "Annotation/openAnnotation:method"}}open the first annotation{{/crossLink}}.
     * @method interfaceDown
     */
    function interfaceDown(evt) {

        var ViewVideo = FrameTrail.module('ViewVideo');

        // Details open only in the dynamic layout (config.openAnnotations): no key clicks a thumbnail into a preview
        if ( FrameTrail.getState('hv_config_openAnnotations') === 'preview' ) { return; }

        if ( FrameTrail.getState('slidePosition') == 'middle'
            && ViewVideo.AreaBottomContainer.getAttribute('data-size') != 'large'
            && !!ViewVideo.AreaBottomDetails.querySelector('.collectionElement') ) {

            var activeContentViewContainer = ViewVideo.AreaBottomContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && !activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _first = activeContentViewContainer.querySelector('.collectionElement'); if (_first) _first.click();
            } else {
                ViewVideo.shownDetails = 'bottom';
            }

        } else if ( FrameTrail.getState('slidePosition') == 'top' ) {
            ViewVideo.shownDetails = null;
        }
        /*
        var currentAnnotation = FrameTrail.module('AnnotationsController').findTopMostActiveAnnotation();

        if (     FrameTrail.getState('hv_config_annotationsPosition') == 'bottom'
             &&  FrameTrail.getState('hv_config_annotationsVisible')
             &&  FrameTrail.getState('slidePosition') == 'middle'
             &&  currentAnnotation !== null) {

            currentAnnotation.openAnnotation();

        } else {

            FrameTrail.module('ViewVideo').slidePositionDown();

        }
        */

    };


    /**
     * I try to {{#crossLink "Annotation/openAnnotation:method"}}open the annotation{{/crossLink}} to the left of the currently selected annotation.
     *
     * @method interfaceLeft
     */
    function interfaceLeft(evt) {

        var ViewVideo = FrameTrail.module('ViewVideo');

        if ( FrameTrail.getState('slidePosition') == 'top' ) {

            var activeContentViewContainer = ViewVideo.AreaTopContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _open = activeContentViewContainer.querySelector('.collectionElement.open');
                var prev = _open.previousElementSibling;
                while (prev && !prev.classList.contains('collectionElement')) { prev = prev.previousElementSibling; }
                if (prev) prev.click();
            }

        } else if ( FrameTrail.getState('slidePosition') == 'bottom' ) {

            var activeContentViewContainer = ViewVideo.AreaBottomContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _open = activeContentViewContainer.querySelector('.collectionElement.open');
                var prev = _open.previousElementSibling;
                while (prev && !prev.classList.contains('collectionElement')) { prev = prev.previousElementSibling; }
                if (prev) prev.click();
            }

        }
        /*
        if ( FrameTrail.module('ViewVideo').shownDetails == 'annotations' ) {

            var currentAnnotation   = FrameTrail.module('AnnotationsController').openedAnnotation,
                annotations         = FrameTrail.module('HypervideoModel').annotations,
                idx                 = annotations.indexOf(currentAnnotation);

            if (idx < 1) return;

            FrameTrail.module('HypervideoModel').annotations[idx-1].openAnnotation();

        }
        */


    };


    /**
     * I try to {{#crossLink "Annotation/openAnnotation:method"}}open the annotation{{/crossLink}} to the right of the currently selected annotation.
     *
     * @method interfaceRight
     */
    function interfaceRight(evt) {

        var ViewVideo = FrameTrail.module('ViewVideo');

        if ( FrameTrail.getState('slidePosition') == 'top' ) {

            var activeContentViewContainer = ViewVideo.AreaTopContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _open = activeContentViewContainer.querySelector('.collectionElement.open');
                var nxt = _open.nextElementSibling;
                while (nxt && !nxt.classList.contains('collectionElement')) { nxt = nxt.nextElementSibling; }
                if (nxt) nxt.click();
            }

        } else if ( FrameTrail.getState('slidePosition') == 'bottom' ) {

            var activeContentViewContainer = ViewVideo.AreaBottomContainer.querySelector('.contentViewContainer.active');
            if ( activeContentViewContainer && activeContentViewContainer.querySelector('.collectionElement.open') ) {
                var _open = activeContentViewContainer.querySelector('.collectionElement.open');
                var nxt = _open.nextElementSibling;
                while (nxt && !nxt.classList.contains('collectionElement')) { nxt = nxt.nextElementSibling; }
                if (nxt) nxt.click();
            }

        }
        /*
        if ( FrameTrail.module('ViewVideo').shownDetails == 'annotations' ) {

            var currentAnnotation   = FrameTrail.module('AnnotationsController').openedAnnotation,
                annotations         = FrameTrail.module('HypervideoModel').annotations,
                idx                 = annotations.indexOf(currentAnnotation);

            if (idx < 0 || idx >= annotations.length-1) return;

            FrameTrail.module('HypervideoModel').annotations[idx+1].openAnnotation();

        }
        */

    };


    /**
     * When the space key is pressed, I toggle play / pause in the player
     *
     * @method spaceKey
     */
    function spaceKey(evt) {

        var HypervideoController = FrameTrail.module('HypervideoController');

        if ( HypervideoController.isPlaying ) {
            HypervideoController.pause();
        } else {
            HypervideoController.play();
        }

    };

    /**
     * Escape clears the selection of the timeline that is being edited
     * (overlays, annotations or transcript cues), unless something else owns
     * the key: a text editor, an open dialog, the keyframe easing menu, the
     * freeform shape editor (drawing, or a selected point), or text being edited on
     * the video (which then ends).
     * @method escapeKey
     * @param {Event} evt
     */
    function escapeKey(evt) {

        var target = evt.target;
        if (   (target && target.isContentEditable)
            || (target && target.closest && target.closest('.cm-editor'))
            || document.querySelector('dialog[open]') ) {
            return;
        }

        // An open menu of the control bar closes first, as a dialog would
        var ViewVideo = FrameTrail.module('ViewVideo');
        if (ViewVideo && ViewVideo.closeControlMenus()) {
            return;
        }

        var OverlayAnimationEditor = FrameTrail.module('OverlayAnimationEditor');
        if (OverlayAnimationEditor && OverlayAnimationEditor.isKeyframeMenuOpen()) {
            return;
        }

        var TextInlineEditor = FrameTrail.module('TextInlineEditor');
        if (TextInlineEditor && TextInlineEditor.handleEscape()) {
            return;
        }

        var FreeformShapeEditor = FrameTrail.module('FreeformShapeEditor');
        if (FreeformShapeEditor && FreeformShapeEditor.handleEscape()) {
            return;
        }

        switch (FrameTrail.getState('editMode')) {
            case 'overlays':
                FrameTrail.module('OverlaysController').overlayInFocus = null;
                break;
            case 'annotations':
                // First what was begun (choosing what to add at a place of the list), then the selection
                if (FrameTrail.module('AnnotationsController').cancelPlacing()) {
                    FrameTrail.module('ViewVideo').switchInfoTab('list');
                } else {
                    FrameTrail.module('AnnotationsController').annotationInFocus = null;
                }
                break;
            case 'transcripts':
                FrameTrail.module('TranscriptsEditor').selectCue(null);
                break;
        }

    };



    function initActivityCheck() {
        
        if (!activityCheck) {
            activityCheck = setInterval(function() {

                // Check to see if the mouse has been moved
                if ( FrameTrail.getState('userActivity') || !FrameTrail.module('HypervideoController').isPlaying ) {

                    // Reset the activity tracker
                    FrameTrail.changeState('userActivity', false);

                    // If the user state was inactive, set the state to active
                    if (FrameTrail.getState('userActive') === false) {
                        FrameTrail.changeState('userActive', true);
                    }

                    // Clear any existing inactivity timeout to start the timer over
                    clearTimeout(inactivityTimeout);

                    // In X seconds, if no more activity has occurred 
                    // the user will be considered inactive
                    inactivityTimeout = setTimeout(function() {
                        // Protect against the case where the inactivity timeout can trigger
                        // before the next user activity is picked up  by the 
                        // activityCheck loop.

                        if (!FrameTrail.getState('userActivity')) {
                            FrameTrail.changeState('userActive', false);
                        }
                    }, 2000);
                }

            }, 250);
        }
        

    }


    return {

        // The instance is destroyed (FrameTrail's destroy()): the activity check stops, and the listeners on the
        // document (keys, pointer activity, the guard against selecting text while dragging) go.
        onUnload: function() {
            clearInterval(activityCheck);
            clearTimeout(inactivityTimeout);
            activityCheck = null;
            document.removeEventListener('pointerdown', guardSelection);
            if (_keydownHandler) { document.removeEventListener('keydown', _keydownHandler); _keydownHandler = null; }
            if (_mousemoveHandler) {
                document.removeEventListener('mousemove', _mousemoveHandler);
                document.removeEventListener('pointermove', _mousemoveHandler);
                _mousemoveHandler = null;
            }
        },

        onChange: {
            
        },

        initController: initController

    };

});
