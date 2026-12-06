/**
 * @module Player
 */

/**
 * I am the PlayerLauncher.
 * I am the entry point to the application and i am called from __index.html__ with
 *
 *     $(document).ready( function() {
 *
 *          FrameTrail.start('PlayerLauncher', {
 *              // initial global state
 *          });
 *
 *      } );
 *
 * I initialize all main modules, and then start their init process in the right order.
 * When I am finished, the Application is either up and running, or displays a meaningful
 * error message, why loading has failed.
 * I am a "one-pass" module, this is: I don't export any public methods or properties, and
 * my sole purpose is to start other modules, after which I am discarded.
 *
 * @class PlayerLauncher
 * @static
 * @main
 */

 FrameTrail.defineModule('PlayerLauncher', function(FrameTrail){

    // ─── Bundle pre-processing ──────────────────────────────────────────────
    // A hypervideo or project bundle (the bundle init option, which is how
    // FrameTrail.autoInit plays the portable HTML format) is turned into the
    // init options the loaders know: contents with the hypervideos' own ids,
    // their annotations and subtitle texts, the resources, tag definitions,
    // overview map and global CSS. The playback settings of a project come
    // first, the page's own config overrides them. Like the shorthand below,
    // this runs before RouteNavigation captures startID.
    var _bundle = FrameTrail.getState('bundle');

    if (_bundle && !FrameTrail.getState('contents')) {

        var _bundleEntry = function(id, hypervideoBundle) {
            var files       = (hypervideoBundle.annotations && hypervideoBundle.annotations.files) || {},
                annotations = [];
            Object.keys(files).forEach(function(fileID) {
                if (Array.isArray(files[fileID])) { annotations = annotations.concat(files[fileID]); }
            });
            return {
                id:          String(id),
                hypervideo:  hypervideoBundle.hypervideo,
                annotations: annotations,
                subtitles:   hypervideoBundle.subtitles || {}
            };
        };

        if (_bundle.bundle === 'project') {

            FrameTrail.changeState('contents', Object.keys(_bundle.hypervideos || {}).map(function(id) {
                return _bundleEntry(id, _bundle.hypervideos[id]);
            }));
            if (_bundle.resources && _bundle.resources.resources) {
                FrameTrail.changeState('resources', [{ label: 'Bundle', type: 'frametrail', data: _bundle.resources.resources }]);
            }
            if (_bundle.hypervideosIndex && _bundle.hypervideosIndex.overviewMap) {
                FrameTrail.changeState('overviewMap', _bundle.hypervideosIndex.overviewMap);
            }
            // What the library declares for its viewers: its variables, and the id their values are kept under.
            if (_bundle.hypervideosIndex && _bundle.hypervideosIndex.variables && !FrameTrail.getState('variables')) {
                FrameTrail.changeState('variables', _bundle.hypervideosIndex.variables);
            }
            if (_bundle.hypervideosIndex && typeof _bundle.hypervideosIndex.id === 'string') {
                FrameTrail.changeState('libraryID', _bundle.hypervideosIndex.id);
            }
            if (typeof _bundle.customCSS === 'string') {
                // The global CSS (custom.css), in the element the settings dialog
                // edits and exports read it from.
                FrameTrail.changeState('customCSS', _bundle.customCSS);
                var _globalCSS = document.head.querySelector('style.FrameTrailGlobalCustomCSS');
                if (!_globalCSS) {
                    _globalCSS = document.createElement('style');
                    _globalCSS.className = 'FrameTrailGlobalCustomCSS';
                    document.head.appendChild(_globalCSS);
                }
                _globalCSS.textContent = _bundle.customCSS;
            }

        } else {

            var _bundleID = (_bundle.id != null && _bundle.id !== '') ? String(_bundle.id) : '0';

            FrameTrail.changeState('contents', [_bundleEntry(_bundleID, _bundle)]);
            if (_bundle.resources) {
                FrameTrail.changeState('resources', [{ label: 'Bundle', type: 'frametrail', data: _bundle.resources }]);
            }
            if (FrameTrail.getState('startID') === undefined) {
                FrameTrail.changeState('startID', _bundleID);
            }

        }

        // A project carries all tag definitions, a hypervideo those its items name.
        if (_bundle.tagdefinitions && !FrameTrail.getState('tagdefinitions')) {
            FrameTrail.changeState('tagdefinitions', _bundle.tagdefinitions);
        }
        // A hypervideo bundle carries the declarations of the variables its items name.
        if (_bundle.bundle !== 'project' && _bundle.variables && !FrameTrail.getState('variables')) {
            FrameTrail.changeState('variables', _bundle.variables);
        }

        // Each on its own first, so that the page's settings in the former form still override the bundle's.
        var _normalizeConfig = window.FrameTrailSerializer.normalizeConfig;
        FrameTrail.changeState('config', Object.assign({},
            _normalizeConfig(Object.assign({}, _bundle.config || {})),
            _normalizeConfig(Object.assign({}, FrameTrail.getState('config') || {}))));

    }
    // ─── end bundle pre-processing ───────────────────────────────────────────


    // ─── Simple init shorthand pre-processing ───────────────────────────────
    // Must run BEFORE RouteNavigation.initModule so that `startID: 0` is in
    // state when RouteNavigation captures it into its `hypervideoID` closure.
    // If the caller used the shorthand API (videoElement / videoSource +
    // annotations) instead of the full `contents` array, synthesize a minimal
    // single-hypervideo contents array here so the rest of the init chain
    // works without modification.
    if (!FrameTrail.getState('contents')) {

        var _videoSrc    = null;
        var _videoElOpt  = FrameTrail.getState('videoElement');
        var _videoSrcOpt = FrameTrail.getState('videoSource');
        var _annoOpt     = FrameTrail.getState('annotations');

        if (_videoElOpt) {
            // Scenario A — adopt existing <video> element
            var _el = (typeof _videoElOpt === 'string')
                ? document.querySelector(_videoElOpt)
                : _videoElOpt;
            if (_el) {
                _videoSrc = _el.getAttribute('src') || _el.currentSrc || '';
            }
        } else if (_videoSrcOpt) {
            // Scenario B — explicit target container + video URL
            _videoSrc = _videoSrcOpt;
        }

        if (_videoSrc !== null) {
            var _annotations = !_annoOpt      ? []
                : Array.isArray(_annoOpt)     ? _annoOpt
                : [_annoOpt];

            FrameTrail.changeState('contents', [{
                hypervideo: {
                    meta: {
                        name:        'Video',
                        description: '',
                        thumb:       null,
                        creator:     'guest',
                        creatorId:   'guest',
                        created:     Date.now(),
                        lastchanged: Date.now()
                    },
                    config: {
                        openAnnotations:   'dynamic',
                        autohideControls:  false,
                        captionsVisible:   false,
                        clipTimeVisible:   false,
                        layoutArea: {
                            areaTop:    [],
                            areaBottom: [],
                            areaLeft:   [],
                            areaRight:  []
                        }
                    },
                    clips: [{
                        src:        _videoSrc,
                        duration:   0,
                        in:         0,
                        out:        0,
                        resourceId: null
                    }],
                    contents:     [],
                    subtitles:    [],
                    globalEvents: {},
                    customCSS:    ''
                },
                annotations: _annotations
            }]);

            FrameTrail.changeState('startID', '0');
        }
    }
    // ─── end simple init shorthand pre-processing ────────────────────────────


    // Set up Localization
    FrameTrail.initModule('Localization');
    var labels = FrameTrail.module('Localization').labels;

    // Set by handleAuthMarkers() when the platform sent word on the way back,
    // and acted on once the interface exists to act on it with.
    var authNoticeOnBoot = null;

    // Set up Tooltips (top-layer via Popover API — escapes overflow clipping)
    FrameTrail.initModule('Tooltip');

    // Set up Overlay interface
    FrameTrail.initModule('InterfaceModal');
    FrameTrail.initModule('SignInWall');

    // Set up the various data models
    FrameTrail.initModule('RouteNavigation');

    // The start screen's line follows the load (InterfaceModal.progress): its steps are reached below,
    // the data's own by Database.loadData's onStep, and the run is done when the video is ready.
    var Progress = FrameTrail.module('InterfaceModal').progress,
        bootRun  = Progress.start(FrameTrail.module('RouteNavigation').hypervideoID ? 'video' : 'overview');
    FrameTrail.initModule('StorageManager');
    FrameTrail.initModule('UserManagement');
    FrameTrail.initModule('AnimationLibrary');
    FrameTrail.initModule('Database');
    FrameTrail.initModule('TagModel');
    // The viewer's variables, before the data is read: the Database hands me the library's declarations
    FrameTrail.initModule('Variables');
    FrameTrail.initModule('ResourceManager');
    FrameTrail.initModule('HypervideoFormBuilder');
    FrameTrail.initModule('HypervideoModel');

    // Set up Timeline Controller
    FrameTrail.initModule('TimelineController');

    // Set up User Traces
    FrameTrail.initModule('UserTraces');

    // Set up Undo Manager
    FrameTrail.initModule('UndoManager');
    FrameTrail.initModule('Collaboration');

    // Set up the overlay animation editor (Animation / Motion tabs)
    FrameTrail.initModule('OverlayAnimationEditor');

    // Set up the on-video editor of freeform hotspot outlines
    FrameTrail.initModule('FreeformShapeEditor');

    // Set up the on-video editor of text overlays
    FrameTrail.initModule('TextInlineEditor');

    // Set up pausing at the start of items (frametrail:pause), and asking quizzes (also on a paired phone)
    FrameTrail.initModule('PauseController');
    FrameTrail.initModule('QuizController');

    // What the editor shows of viewer variables: an item's "Shown when", an action's "Set variable"
    FrameTrail.initModule('VariablesEditor');

    // Set up the edit API (instance.edit), before the extensions that use it
    FrameTrail.initModule('EditAPI');

    // Set up export (the Export dialog, instance.export) and import
    FrameTrail.initModule('BundleExport');
    FrameTrail.initModule('ImportDialog');
    FrameTrail.initModule('ExportDialog');

    // Set up the loader of extensions (they are loaded once the config is known)
    FrameTrail.initModule('Extensions');

    // Set up transitions between hypervideos and autoplay (config.json → hypervideoTransition, a hypervideo's config.autoplay); a phone follows its player
    if (!FrameTrail.getState('companion')) {
        FrameTrail.initModule('HypervideoTransition');
    }

    // Set up pairing with a phone (docs/PAIRING.md); not on the phone's own player
    if (!FrameTrail.getState('companion')) {
        FrameTrail.initModule('PairingHost');
        FrameTrail.initModule('PairingDialog');
    }


    // Initialize storage, then start the actual init process

    FrameTrail.module('StorageManager').init().then(function() {

        var storageMode = FrameTrail.getState('storageMode');

        Progress.reach('storage', bootRun);

        if (storageMode === 'needsFolder') {
            // File System Access API available but no folder selected — prompt user
            showFolderPrompt();
            return;
        }

        if (storageMode === 'download' && window.location.protocol === 'file:' && FrameTrail.getState('config') === null) {
            // Browser opened the file directly but doesn't support the File System Access API
            // (e.g. Firefox, Safari). There is no way to load persistent data in this context.
            // Only applies when no inline config was provided — examples with inline data work fine.
            FrameTrail.module('InterfaceModal').startupFailed(labels['ErrorBrowserFileProtocol'], { reload: false });
            return;
        }

        applyDataFolderCSS();

        // Sync login state now that storageMode is known.
        // UserManagement.isLoggedIn() ran at module-init time before storageMode
        // was set, so loggedIn may be stale (false) for local/download modes.
        FrameTrail.module('UserManagement').isLoggedIn(function(loggedIn) {

            handleAuthMarkers();

            // Ask the platform, once, before deciding anything. A project and
            // the platform keep separate sessions, so arriving here without one
            // says nothing about whether there is one next door — and there
            // usually is, for anybody who got here by following a link from it.
            //
            // Asking costs a request and answers invisibly; not asking costs a
            // whole page: either a redirect out to the platform and back, or a
            // wall shown to somebody who did not need to see it. So the probe
            // runs first, and everything downstream gets to assume the login
            // state it sees is the true one.
            if (loggedIn || !shouldProbeOnBoot()) {
                continueLoading();
                return;
            }

            FrameTrail.module('UserManagement').silentRenew(function() {
                // The result needs no inspection: isLoggedIn() inside the probe
                // has already put the state and the interface where they belong,
                // whichever way it went.
                continueLoading();
            });

        });

    });


    /**
     * I finish what a sign-in interrupted.
     *
     * Two loose ends, both of them things the person already decided and should
     * not have to decide again: a notice the platform asked us to show, and an
     * intention that was formed before the page had to be given up.
     *
     * Taking it back is a one-shot read — an intention that survived into a
     * second load has stopped describing anything anybody remembers wanting.
     *
     * @method resumeAfterAuth
     * @private
     */
    function resumeAfterAuth() {

        if (authNoticeOnBoot === 'signedout') {
            authNoticeOnBoot = null;
            FrameTrail.module('InterfaceModal').showNotice(labels['SignInWallSignedOut']);
        }

        var intent = FrameTrail.module('UserManagement').consumeAuthIntent();

        if (intent === 'edit' && FrameTrail.getState('loggedIn')) {

            FrameTrail.changeState('editMode', 'preview');

            FrameTrail.triggerEvent('userAction', {
                action: 'EditStart'
            });

        }

    }


    /**
     * Whether it is worth asking the platform before drawing anything.
     *
     * Only on a server instance that defers to a platform which offered a way
     * to ask. Everywhere else — local folders, downloads, a plain FrameTrail
     * with its own passwords — there is nothing on the other end and the probe
     * would be a request into the dark.
     *
     * @method shouldProbeOnBoot
     * @return {Boolean}
     * @private
     */
    function shouldProbeOnBoot() {

        if (FrameTrail.getState('storageMode') !== 'server') {
            return false;
        }

        var externalAuth = FrameTrail.module('UserManagement').externalAuth();

        return !!(externalAuth && externalAuth.renewUrl);

    }


    /**
     * I act on what the platform said on the way back here, then forget it.
     *
     * The platform cannot draw anything on this domain, so when it has to
     * report something about a project — you are signed out, that account
     * cannot open this one — it says so in the URL and lets the project say it
     * properly. Both markers are cleared with replaceState immediately: a
     * reload, or a link somebody shares, should not replay a message about a
     * moment that has passed.
     *
     * @method handleAuthMarkers
     * @private
     */
    function handleAuthMarkers() {

        var params = new URLSearchParams(window.location.search),
            denied = params.has('ft_denied'),
            signedOut = params.has('ft_signedout');

        if (!denied && !signedOut) {
            return;
        }

        params.delete('ft_denied');
        params.delete('ft_signedout');

        var query = params.toString();

        window.history.replaceState({}, '', window.location.pathname
            + (query ? '?' + query : '')
            + window.location.hash);

        if (denied) {
            FrameTrail.module('SignInWall').show('denied');
            return;
        }

        authNoticeOnBoot = 'signedout';

    }

    function continueLoading() {

        // A wall is an answer, not a wait. Loading on underneath it would only
        // produce requests that are going to be refused, and a line arguing
        // with the question on screen.
        if (FrameTrail.module('SignInWall').isVisible) {
            return;
        }

        // The start screen's line: a load that was given up (a wall, the folder
        // dialog) starts again; one that waited for somebody goes on.
        if (!Progress.active) {
            bootRun = Progress.start(FrameTrail.module('RouteNavigation').hypervideoID ? 'video' : 'overview');
        }
        Progress.resume();
        Progress.reach('session', bootRun);

        // Private server instance (config.alwaysForceLogin): the _data files are
        // gated behind a valid session, so we must authenticate BEFORE loading
        // any data. The privacy flag comes from the server's userCheckLogin
        // response (available before Database.config is loaded). After a
        // successful login the session cookie is set and continueLoading() reruns
        // — this time loggedIn is true, so it proceeds to load.
        //
        // By the time this runs the platform has already been asked, so being
        // here means there genuinely is no session and somebody has to be told.
        // ensureAuthenticated() draws the wall rather than navigating; what used
        // to happen — becoming the platform's login page without a word — is
        // the thing this whole path exists to stop.
        if (FrameTrail.getState('storageMode') === 'server'
                && FrameTrail.module('UserManagement').isForceLogin()
                && !FrameTrail.getState('loggedIn')) {
            FrameTrail.module('InterfaceModal').hideMessage();

            if (authNoticeOnBoot === 'signedout') {
                authNoticeOnBoot = null;
                FrameTrail.module('SignInWall').show('signedout');
                return;
            }

            Progress.hold();
            FrameTrail.module('UserManagement').ensureAuthenticated(function() {
                continueLoading();
            }, function() {}, true);
            return;
        }

        if (FrameTrail.module('RouteNavigation').hypervideoID) {

            var hypervideoID = FrameTrail.module('RouteNavigation').hypervideoID;

            FrameTrail.module('Database').loadData(

                function () {

                    // Apply config language before any UI is rendered
                    var configLang = (FrameTrail.module('Database').config || {}).defaultLanguage;
                    if (configLang) { FrameTrail.module('Localization').setLanguage(configLang); }

                    // Extensions are named in the config, which is known only now,
                    // and their places in the interface are made as it is built.
                    FrameTrail.module('Extensions').load(initVideoInterface);

                    function initVideoInterface() {

                        Progress.reach('extensions', bootRun);

                        // Initialize UI modules after language is set so labels are correct
                        FrameTrail.initModule('Interface');
                        FrameTrail.initModule('HypervideoController');

                        FrameTrail.module('UserTraces').initTraces();

                        if (FrameTrail.module('Database').config.alwaysForceLogin) {
                            FrameTrail.module('InterfaceModal').hideMessage();
                            Progress.hold();
                            FrameTrail.module('UserManagement').ensureAuthenticated(function() {
                                Progress.resume();
                                initHypervideo();
                            }, function() {}, true);
                        } else {
                            initHypervideo();
                        }

                        function initHypervideo() {

                            FrameTrail.module('TagModel').initTagModel(

                                function () {
                                    try {

                                    Progress.reach('tags', bootRun);
                                    Progress.title(FrameTrail.module('Database').hypervideo.name);

                                    FrameTrail.module('HypervideoModel').initModel(function(){

                                        Progress.reach('model', bootRun);

                                        FrameTrail.module('Interface').create(function(){

                                            Progress.reach('interface', bootRun);

                                            FrameTrail.module('HypervideoController').initController(

                                                function(){

                                                    // Finished: the start screen goes once the video is ready
                                                    // (or has gone already, at its cap).
                                                    Progress.done(bootRun);

                                                    var hvVid = document.querySelector(FrameTrail.getState('target') + ' .hypervideo video.video');
                                                    if (hvVid) { hvVid.classList.remove('nocolor', 'dark'); }

                                                    FrameTrail.module('Extensions').ready();
                                                    FrameTrail.module('Extensions').hypervideoChanged(FrameTrail.module('RouteNavigation').hypervideoID);

                                                    if (FrameTrail.module('PairingHost')) {
                                                        FrameTrail.module('PairingHost').hypervideoChanged(FrameTrail.module('RouteNavigation').hypervideoID);
                                                    }

                                                    resumeAfterAuth();

                                                },

                                                function(errorMsg){

                                                    // Fail: the video did not come. The rest of the
                                                    // hypervideo is there: the video says why.
                                                    FrameTrail.module('InterfaceModal').showVideoError(errorMsg);

                                                }

                                            );

                                        });


                                    });

                                    } catch (e) {
                                        console.error('FrameTrail init error:', e);
                                        FrameTrail.module('InterfaceModal').startupFailed(labels['ErrorGeneric'] + ': ' + e.message);
                                    }

                                },

                                function (errorMsg) {
                                    console.error('FrameTrail TagModel init error:', errorMsg);
                                    FrameTrail.module('InterfaceModal').startupFailed(errorMsg || labels['ErrorCouldNotInitTagModel']);
                                }

                            );

                        }

                    }

                },

                function(errorMsg){

                    // Fail: Init was aborted with:
                    // A hypervideo that does not exist does not come with a reload: the overview may
                    if (FrameTrail.module('StorageManager').isLocal()) {
                        showFolderPrompt(errorMsg);
                    } else {
                        FrameTrail.module('InterfaceModal').startupFailed(errorMsg, {
                            reload:  errorMsg !== labels['ErrorHypervideoDoesNotExist'],
                            actions: overviewAction()
                        });
                    }

                },

                function(step) {

                    Progress.reach(step, bootRun);

                    // The hypervideo's name is known with the index
                    if (step === 'hypervideos') {
                        var known = FrameTrail.module('Database').hypervideos[hypervideoID];
                        if (known && known.name) { Progress.title(known.name); }
                    }

                }

            );

        } else {

            FrameTrail.changeState('viewMode', 'overview');

            FrameTrail.module('Database').loadData(

                function(){

                    // Auto-open if there is exactly one hypervideo and no explicit ID was requested.
                    // "#overview" is such a request, in the other direction: somebody linked to the
                    // overview and must land there, however few hypervideos it holds.
                    var hvIDs = Object.keys(FrameTrail.module('Database').hypervideos);
                    if (hvIDs.length === 1 && !FrameTrail.module('RouteNavigation').overviewRequested) {
                        FrameTrail.module('RouteNavigation').hypervideoID = hvIDs[0];
                        FrameTrail.changeState('viewMode', 'video');
                        // The line goes on from where it is, through the steps of a hypervideo
                        bootRun = Progress.start('video', { replan: true });
                        continueLoading();
                        return;
                    }

                    // Apply config language before any UI is rendered
                    var configLang = (FrameTrail.module('Database').config || {}).defaultLanguage;
                    if (configLang) { FrameTrail.module('Localization').setLanguage(configLang); }

                    FrameTrail.module('Extensions').load(initOverviewInterface);

                    function initOverviewInterface() {

                        Progress.reach('extensions', bootRun);

                        // Initialize UI modules after language is set so labels are correct
                        FrameTrail.initModule('Interface');

                        FrameTrail.module('UserTraces').initTraces();

                        if (FrameTrail.module('Database').config.alwaysForceLogin) {
                            FrameTrail.module('InterfaceModal').hideMessage();
                            Progress.hold();
                            FrameTrail.module('UserManagement').ensureAuthenticated(function() {
                                Progress.resume();
                                initOverview();
                            }, function() {}, true);
                        } else {
                            initOverview();
                        }

                        function initOverview() {

                            Progress.title(FrameTrail.module('Database').overviewTitle);

                            FrameTrail.module('Interface').create(function(){

                                // Finished
                                Progress.reach('interface', bootRun);
                                Progress.done(bootRun);

                                FrameTrail.module('Extensions').ready();

                            });

                        }

                    }

                },

                function(errorMsg){

                    // Fail: Init was aborted with:
                    if (FrameTrail.module('StorageManager').isLocal()) {
                        showFolderPrompt(errorMsg);
                    } else {
                        FrameTrail.module('InterfaceModal').startupFailed(errorMsg);
                    }

                },

                function(step) {

                    Progress.reach(step, bootRun);

                    // The title once it is known: the one hypervideo's, when it opens by itself
                    if (step === 'hypervideos') {
                        var hypervideos = FrameTrail.module('Database').hypervideos || {},
                            ids         = Object.keys(hypervideos);
                        if (ids.length === 1 && !FrameTrail.module('RouteNavigation').overviewRequested) {
                            Progress.title(hypervideos[ids[0]].name);
                        } else {
                            Progress.title(FrameTrail.module('Database').overviewTitle);
                        }
                    }

                }

            );

        }

    }


    /**
     * Where a hypervideo could not be opened, the overview may still be: a way there
     * for the start screen's failure (InterfaceModal.startupFailed).
     *
     * @method overviewAction
     * @return {Array}
     * @private
     */
    function overviewAction() {

        return [{
            label: labels['GenericOverview'],
            icon:  'icon-th-large',
            run:   function() {
                window.history.replaceState(null, '', window.location.pathname + window.location.search + '#overview');
                window.location.reload();
            }
        }];

    }


    /**
     * Ask where the project is: a local folder or a project file (see
     * StorageManager.openStorageDialog), then load it. The start screen's
     * ground stays under the dialog, its title and line make way; a problem
     * with the folder that was open is said in the dialog.
     *
     * @method showFolderPrompt
     * @param {String} problem (optional)
     * @private
     */
    function showFolderPrompt(problem) {
        Progress.hold();
        FrameTrail.module('InterfaceModal').hideMessage();

        FrameTrail.module('StorageManager').openStorageDialog({ closable: false, problem: problem }).then(function() {
            // Clear hypervideo hash — old ID likely doesn't exist in new folder
            if (window.location.hash) {
                window.location.hash = '';
                window.location.reload();
                return;
            }
            // Another folder: its load starts from the beginning
            bootRun = Progress.start(FrameTrail.module('RouteNavigation').hypervideoID ? 'video' : 'overview');
            Progress.reach('storage', bootRun);
            applyDataFolderCSS();
            continueLoading();
        });
    }


    // The global CSS element when I made it (globalCSSElement), removed with the instance;
    // a read that answers after that makes none
    var madeGlobalCSS = null,
        unloaded      = false;

    /**
     * The global CSS of the data folder (custom.css) goes into the element
     * the settings dialog edits and exports read:
     *
     * - a local folder or project file: always, instead of the stylesheet
     *   the page links to (index.html's _data/custom.css, which is not the
     *   project's);
     * - static mode: only when no stylesheet of the page is the folder's
     *   custom.css, as for a page whose dataPath is a folder elsewhere (on
     *   another site). A page beside its _data links it itself, styled from
     *   the first paint; that link stays, and so do the page's other links.
     *   A folder without the file adds nothing.
     *
     * @method applyDataFolderCSS
     * @private
     */
    function applyDataFolderCSS() {

        var StorageManager = FrameTrail.module('StorageManager');

        if (StorageManager.isLocal()) {
            StorageManager.getAdapter().readText('custom.css').catch(function() {
                return '';
            }).then(function(css) {
                if (unloaded) { return; }
                var link = document.head.querySelector('link[href$="custom.css"]');
                if (link) { link.remove(); }
                globalCSSElement().textContent = css;
            });
            return;
        }

        if (FrameTrail.getState('storageMode') !== 'static' || pageLinksDataFolderCSS()
            || document.head.querySelector('style.FrameTrailGlobalCustomCSS')) {
            return;
        }
        StorageManager.getAdapter().readText('custom.css').then(function(css) {
            if (!unloaded) { globalCSSElement().textContent = css; }
        }, function() {});

    }

    /**
     * Whether a stylesheet the page links is the data folder's custom.css
     * (compared as absolute addresses, without query and fragment).
     *
     * @method pageLinksDataFolderCSS
     * @private
     * @return {Boolean}
     */
    function pageLinksDataFolderCSS() {

        var bare = function(url) { return String(url).split('#')[0].split('?')[0]; },
            folderCSS = bare(FrameTrail.module('RouteNavigation').resolveDataURL('custom.css'));

        return Array.prototype.some.call(document.querySelectorAll('link[rel~="stylesheet"][href]'), function(link) {
            return bare(link.href) === folderCSS;
        });

    }

    /**
     * The element that holds the global CSS (made when missing).
     *
     * @method globalCSSElement
     * @private
     * @return {HTMLStyleElement}
     */
    function globalCSSElement() {

        var styleEl = document.head.querySelector('style.FrameTrailGlobalCustomCSS');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.className = 'FrameTrailGlobalCustomCSS';
            document.head.appendChild(styleEl);
            madeGlobalCSS = styleEl;
        }
        return styleEl;

    }


    /**
     * The browser asks before the page is left with unsaved changes (the tab
     * closed, a reload, a link away), in every storage mode. One listener per
     * instance, here because I run once (HypervideoModel is made again with
     * every hypervideo), and removed with the instance.
     *
     * Only preventDefault() and returnValue make the browser ask; what a
     * listener returns is ignored, and the text is the browser's own.
     *
     * @method beforeUnload
     * @param {BeforeUnloadEvent} evt
     * @private
     */
    function beforeUnload(evt) {
        var Database = FrameTrail.module('Database');
        if (FrameTrail.getState('unsavedChanges') || (Database && Database.hasUnexportedOverviewMap())) {
            evt.preventDefault();
            evt.returnValue = '';
        }
    }

    window.addEventListener('beforeunload', beforeUnload);


    return {
        onUnload: function() {
            window.removeEventListener('beforeunload', beforeUnload);
            // The global CSS element I made (applyDataFolderCSS) goes with the instance
            unloaded = true;
            if (madeGlobalCSS) { madeGlobalCSS.remove(); madeGlobalCSS = null; }
        }
    };

});
