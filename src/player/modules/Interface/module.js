/**
 * @module Player
 */


/**
 * I am the Interface module.
 *
 * I am the central place which inititalizes and coordinates all other interface-related modules.
 *
 * When this module is loaded, it loads also:
 * * {{#crossLink "Titlebar"}}Titlebar{{/crossLink}}
 * * {{#crossLink "Sidebar"}}Sidebar{{/crossLink}}
 * * {{#crossLink "ViewOverview"}}ViewOverview{{/crossLink}}
 * * {{#crossLink "ViewVideo"}}ViewVideo{{/crossLink}} (when there is a hypervideo present)
 * * {{#crossLink "ViewResources"}}ViewResources{{/crossLink}}
 *
 * @class Interface
 * @static
 */


FrameTrail.defineModule('Interface', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;

    FrameTrail.initModule('HypervideoSettingsDialog');
    FrameTrail.initModule('AdminSettingsDialog');
    FrameTrail.initModule('OverviewMapSettingsDialog');

    // Before Titlebar: it decides at construction time whether the user menu
    // offers a Manage Users entry, by asking whether the module resolves.
    FrameTrail.initModule('ManageUsersDialog');
    FrameTrail.initModule('ManageTagsDialog');
    FrameTrail.initModule('TagPicker');
    FrameTrail.initModule('ColorPicker');
    FrameTrail.initModule('SearchSelect');


    FrameTrail.initModule('Titlebar');
    FrameTrail.initModule('Sidebar');

    FrameTrail.initModule('ViewOverview');

    if (FrameTrail.module('RouteNavigation').hypervideoID) {
        FrameTrail.initModule('ViewVideo');
        FrameTrail.initModule('ViewLayout');
    }

    FrameTrail.initModule('ViewResources');

    var mainContainer = document.createElement('div');
    mainContainer.className = 'mainContainer';

    // What I add outside my own elements (listeners on window and document, the observer of my size) is taken away
    // again when the instance is destroyed (onUnload)
    var _cleanups = [];

    function listen(target, type, handler, options) {
        target.addEventListener(type, handler, options);
        _cleanups.push(function() { target.removeEventListener(type, handler, options); });
    }





    /**
     * I call the create method of all my sub-modules, and set the window resize event listener.
     *
     * @method create
     * @param {Function} callback
     */
    function create(callback) {

        // Check if window is in iFrame
        var iFrame;
        try {
            iFrame = (window.self !== window.top);
        } catch (e) {
            iFrame = true;
        }
        FrameTrail.changeState('embed', iFrame);

        // A paired phone (docs/PAIRING.md): the views, play/pause, the time; no video, no editing.
        document.querySelector(FrameTrail.getState('target')).classList.toggle('companionMode', !!FrameTrail.getState('companion'));

        FrameTrail.module('Titlebar').create();
        FrameTrail.module('Sidebar').create();


        document.querySelector(FrameTrail.getState('target')).append(mainContainer);

        // Extensions' slots go into the title bar, the sidebar and beside the
        // main container, so all three have to exist first.
        if (FrameTrail.module('Extensions')) {
            FrameTrail.module('Extensions').create();
        }


        FrameTrail.module('ViewOverview').create();

        if (FrameTrail.module('RouteNavigation').hypervideoID) {
            FrameTrail.module('ViewVideo').create();
            FrameTrail.module('ViewLayout').create();
        }

        FrameTrail.module('ViewResources').create();

        initWindowResizeHandler();
        initFullscreenHandler();

        callback.call();


    };


    /**
     * I set the event listener for the resize event of the window.
     *
     * This event triggers a change of the global state "viewSize", so all modules can react to this event.
     *
     * Also, after the .create() method of all interface modules has been called, I trigger once the resize event, to propagate a valid state "viewSize" throughout the app.
     *
     * @method initWindowResizeHandler
     */
    function initWindowResizeHandler() {

        var targetEl = document.querySelector(FrameTrail.getState('target')),
            resizeTimeout = false;

        function onResize() {
            var width   = targetEl.offsetWidth,
                height  = targetEl.offsetHeight;

            // Expose container dimensions as CSS custom properties so
            // stylesheets can use var(--ft-width) / var(--ft-height)
            // instead of viewport-relative vh / vw units.
            targetEl.style.setProperty('--ft-width', width + 'px');
            targetEl.style.setProperty('--ft-height', height + 'px');

            FrameTrail.changeState('viewSize', [width, height]);

            if ( resizeTimeout !== false ) {
                clearTimeout(resizeTimeout);
            }

            resizeTimeout = setTimeout(function() {
                FrameTrail.changeState('viewSizeChanged');
            }, 300);
        }

        // Primary: observe the target container itself so we detect size
        // changes even when the window does not resize (e.g. host page
        // layout changes, CSS transitions on the container).
        if (typeof ResizeObserver !== 'undefined') {
            var sizeObserver = new ResizeObserver(onResize);
            sizeObserver.observe(targetEl);
            _cleanups.push(function() { sizeObserver.disconnect(); });
        }

        // Fallback: still listen to window resize for older browsers.
        listen(window, 'resize', onResize);

        // Mobile orientation changes may not report new dimensions
        // immediately — re-fire after a short delay to settle.
        listen(window, 'orientationchange', function() {
            setTimeout(onResize, 100);
            setTimeout(onResize, 300);
        });

        // When the tab/window becomes visible (e.g. opened via "open in
        // new tab"), layout calculations done while hidden may be stale.
        // Re-measure once the page is actually shown.
        listen(document, 'visibilitychange', function() {
            if (!document.hidden) {
                onResize();
            }
        });

        // Also handle the pageshow event for bfcache restores.
        listen(window, 'pageshow', function() {
            onResize();
        });

        _cleanups.push(function() { clearTimeout(resizeTimeout); });

        // Initial measurement.
        onResize();

    };


    /**
     * I set the event listeners which keep the global state "fullscreen" in sync
     * with the browser's native fullscreen state.
     *
     * These live here, and not in ViewVideo, because the fullscreen controls exist
     * in both views: ViewVideo is only initialized when there is a hypervideo to
     * show, while I am initialized exactly once per launch. Registering them here
     * also means they are not re-registered every time a hypervideo is opened,
     * which re-runs the ViewVideo module definition.
     *
     * @method initFullscreenHandler
     */
    function initFullscreenHandler() {

        listen(document, 'fullscreenchange', syncFullscreenState, false);
        listen(document, 'webkitfullscreenchange', syncFullscreenState, false);
        listen(document, 'mozfullscreenchange', syncFullscreenState, false);

    };


    /**
     * I tell whether the browser is currently in native fullscreen mode.
     *
     * @method isNativeFullscreen
     * @return {Boolean}
     */
    function isNativeFullscreen() {

        return !!(document.fullscreenElement
               || document.webkitFullscreenElement
               || document.mozFullScreenElement);

    };


    /**
     * I enter or leave native fullscreen mode.
     *
     * Without a forceState I toggle, otherwise I open or close explicitly.
     *
     * @method toggleNativeFullscreenState
     * @param {Event} evt (unused, so the method can be used directly as a click handler)
     * @param {String} forceState Either 'open' or 'close'
     */
    function toggleNativeFullscreenState(evt, forceState) {

        var element = document.querySelector(FrameTrail.getState('fullscreenTarget') || FrameTrail.getState('target')),
            isFullscreen = isNativeFullscreen();

        if (element.requestFullscreen) {
            if ((!forceState && !isFullscreen) || (forceState && forceState == 'open')) {
                element.requestFullscreen().catch(function(err) {
                    console.warn('Fullscreen request denied:', err.message);
                });
            } else if (!forceState || forceState == 'close') {
                document.exitFullscreen();
            }
        } else if (element.mozRequestFullScreen) {
            if ((!forceState && !isFullscreen) || (forceState && forceState == 'open')) {
                element.mozRequestFullScreen();
            } else if (!forceState || forceState == 'close') {
                document.mozCancelFullScreen();
            }
        } else if (element.webkitRequestFullScreen) {
            if ((!forceState && !isFullscreen) || (forceState && forceState == 'open')) {
                element.webkitRequestFullScreen();
            } else if (!forceState || forceState == 'close') {
                document.webkitCancelFullScreen();
            }
        }

    };


    /**
     * I propagate the browser's native fullscreen state into the global state
     * "fullscreen", so that the fullscreen controls in all views reflect it —
     * including when the user leaves fullscreen with Esc or F11.
     *
     * @method syncFullscreenState
     */
    function syncFullscreenState() {

        FrameTrail.changeState('fullscreen', isNativeFullscreen());

        // Some browsers settle the fullscreen viewport well after the event fires.
        setTimeout(function() {
            window.dispatchEvent(new Event('resize'));
        }, 1000);

    };


    /**
     * I react to a change in the global state "fullscreen" by marking the target
     * element, which is what the stylesheets key their fullscreen layout off.
     *
     * The individual fullscreen buttons mark themselves — see
     * {{#crossLink "ViewVideo/toggleFullscreen:method"}}ViewVideo.toggleFullscreen{{/crossLink}}
     * and {{#crossLink "ViewOverview/toggleFullscreen:method"}}ViewOverview.toggleFullscreen{{/crossLink}}.
     *
     * @method toggleFullscreen
     * @param {Boolean} aBoolean
     */
    function toggleFullscreen(aBoolean) {

        var targetElement = document.querySelector(FrameTrail.getState('target'));

        if (aBoolean) {
            targetElement.classList.add('inFullscreen');
        } else {
            targetElement.classList.remove('inFullscreen');
        }

    };


    /**
     * When the global state "sidebarOpen" changes, I react to it.
     *
     * Most importantly, I assure that the &lt;div id="MainContainer"&gt; is resized __before__ the {{#crossLink "ViewVideo/toggleSidebarOpen:method"}}ViewVideo.toggleSidebarOpen{{/crossLink}} is called.
     *
     * @method toggleSidebarOpen
     * @param {Boolean} opened
     */
    function toggleSidebarOpen(opened) {

        if (opened) {
            mainContainer.classList.add('sidebarOpen');
        } else {
            mainContainer.classList.remove('sidebarOpen');
        }

        var ViewVideo = FrameTrail.module('ViewVideo');

        if (ViewVideo) {
            ViewVideo.toggleSidebarOpen(opened);
        }


    };


    /**
     * I react to a change in the global state "editMode"
     * @method toggleEditMode
     * @param {String} editMode
     * @param {String} oldEditMode
     */
    function toggleEditMode(editMode, oldEditMode){

        var Extensions = FrameTrail.module('Extensions'),
            Sidebar    = FrameTrail.module('Sidebar');

        if (editMode) {

            document.querySelector(FrameTrail.getState('target')).classList.add('editActive');
            mainContainer.classList.add('editActive');
            mainContainer.dataset.editMode = editMode;

        } else {

            document.querySelector(FrameTrail.getState('target')).classList.remove('editActive');
            mainContainer.classList.remove('editActive');
            mainContainer.removeAttribute('data-edit-mode');

        }

        // The stylesheets name the built-in modes; an extension's mode, whose
        // name they cannot know, is told apart by class. lockGated covers both.
        mainContainer.classList.toggle('extensionEditMode', !!(editMode && Extensions && Extensions.hasEditPanel(editMode)));
        mainContainer.classList.toggle('lockGated', !!(editMode && Sidebar && Sidebar.isLockGatedMode(editMode)));

        // Entering a mode while the lock is already held must apply at once,
        // rather than waiting for the next poll to broadcast collabState.
        reflectCollaborationLock();

    };


    /**
     * I mirror "someone else holds the edit lock" onto the main container, so
     * CSS alone can make the regions that write to the shared hypervideo.json
     * inert. Annotations are exempt — they are per-user files and stay
     * concurrently editable — which the stylesheets express via the
     * lockGated class set above.
     *
     * @method reflectCollaborationLock
     */
    function reflectCollaborationLock() {

        var Collaboration = FrameTrail.module('Collaboration');

        mainContainer.classList.toggle('collabLocked',
            !!(Collaboration && Collaboration.isLockedByOther()));

    };


    /**
     * I mirror "a transaction of the edit API is changing the hypervideo" onto the main container, so CSS can make the editing regions inert while it runs; watching and playback stay. A field being edited loses the focus, so typing cannot go on either.
     *
     * @method reflectEditBusy
     * @param {Object|Boolean} editBusy
     */
    function reflectEditBusy(editBusy) {

        mainContainer.classList.toggle('editBusy', !!editBusy);

        var focused = document.activeElement;
        if (editBusy && focused && focused !== document.body && mainContainer.contains(focused)
                && !focused.closest('.sidePanel, .controls, .playerProgress')) {
            focused.blur();
        }

    };





    return {

        create: create,

        // The instance is destroyed (FrameTrail's destroy())
        onUnload: function() {
            _cleanups.splice(0).forEach(function(cleanup) { cleanup(); });
        },

        toggleNativeFullscreenState: toggleNativeFullscreenState,

        onChange: {
            sidebarOpen:    toggleSidebarOpen,
            editMode:       toggleEditMode,
            fullscreen:     toggleFullscreen,
            collabState:    reflectCollaborationLock,
            editBusy:       reflectEditBusy
        }

    };

});
