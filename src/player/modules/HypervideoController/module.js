/**
 * @module Player
 */


/**
 * I am the HypervideoController.
 *
 * I am the central controller module of the application. I control the interactions between the UI elements of the hypervideo and its data model.
 *
 * My two most important jobs are:
 *   * I init the video element, all its UI controls, and my sub-controllers (for annotations, overlays, codeSnippets)
 *   * I control the playback und the update handlers to show time-based contents
 *
 * @class HypervideoController
 * @static
 */


FrameTrail.defineModule('HypervideoController', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;
    
    var HypervideoModel        = FrameTrail.module('HypervideoModel'),
        ViewVideo              = FrameTrail.module('ViewVideo'),

        AnnotationsController  = FrameTrail.initModule('AnnotationsController'),
        // The list of annotations in the annotations edit mode (the AnnotationsController drives it)
        AnnotationsList        = FrameTrail.initModule('AnnotationsList'),
        // Before the OverlaysController: overlays attach to it when they render
        OverlayAnimator        = FrameTrail.initModule('OverlayAnimator'),
        OverlaysController     = FrameTrail.initModule('OverlaysController'),
        CodeSnippetsController = FrameTrail.initModule('CodeSnippetsController'),
        ChaptersController     = FrameTrail.initModule('ChaptersController'),
        SubtitlesController    = FrameTrail.initModule('SubtitlesController'),
        TranscriptsEditor      = FrameTrail.initModule('TranscriptsEditor'),
        ViewLayout             = FrameTrail.initModule('ViewLayout'),

        InteractionController  = FrameTrail.initModule('InteractionController'),


        isPlaying              = false,
        isStalled              = false,
        isBuffering            = false,
        stallRequestedBy       = [],
        // The next pause / play event of the video comes from a stall (playbackStalled), not from somebody: no indicator for it
        quietPause             = false,
        quietPlay              = false,
        currentTime            = 0,
        previousTime           = 0,
        nullVideoStartDate     = 0,

        sliderHandle           = null,
        sliderRange            = null,
        sliderMax              = 0,
        sliderDragging         = false,
        ytSeekPending          = null,

        // A Vimeo embed plays only when play() asks for it (vimeoPlayRequested), and a seek before its first play would
        // start it (Vimeo's setCurrentTime does): until it has played (vimeoStarted) the time waits in vimeoSeekPending.
        vimeoPlayRequested     = false,
        vimeoStarted           = false,
        vimeoSeekPending       = null,

        // The end was reached and reported (reachedEnd): not again until the playhead is moved before it.
        endReported            = false,

        highPriorityInterval   = 25,
        lowPriorityInterval    = 150,
        nullVideoInterval      = 25,

        highPriorityIntervalID = null,
        lowPriorityIntervalID  = null,
        nullVideoIntervalID    = null,

        highPriorityUpdater    = null,
        lowPriorityUpdater     = null,

        // On a paired phone: the link to the desktop whose playback I follow (docs/PAIRING.md).
        companion              = FrameTrail.getState('companion'),
        stopFollowing          = null,

        videoElement           = ViewVideo.Video,

        // While the video loads (initVideo): what to do when its file cannot be loaded.
        mediaFailed            = null;

    // Media URLs come from data (an import can bring any): only those a video may load (FrameTrailMarkup.mediaURL).
    function appendVideoSource(url) {
        var source = document.createElement('source'),
            src    = FrameTrailMarkup.mediaURL(url);
        if (src) { source.setAttribute('src', src); }
        source.setAttribute('type', 'video/mp4');
        videoElement.appendChild(source);
    }

    /**
     * The video's file cannot be loaded (missing, refused, a format the browser cannot play): said at once
     * rather than after initVideo's wait. The error of a <source> does not bubble, so it is heard on its
     * way down (capture). An aborted load is no failure (a hypervideo that is left lets go of its media),
     * nor is an element that is no longer in the page, nor a <source> after which the element tries another.
     *
     * @method onMediaError
     * @private
     */
    function onMediaError(evt) {

        if (!mediaFailed || !videoElement.isConnected) { return; }

        if (evt.target === videoElement) {
            if (videoElement.error && videoElement.error.code === 1) { return; }
        } else {
            var next = evt.target.nextElementSibling;
            while (next && next.tagName !== 'SOURCE') { next = next.nextElementSibling; }
            if (next) { return; }
        }

        mediaFailed();

    }

    /**
     * I initialize the Controller.
     *
     * I check, wether there are playable video source files, and append the right &lt;source&gt; nodes to the video element.
     * Otherwise I prepare the "Null Player", meaning a simulated playback machine, which serves as a timer for update functions.
     *
     * After the video has sufficiently loaded (or the "Null Player" is ready), I initalize the UI control (play button and progress bar).
     *
     * @method initController
     * @param {Function} callback
     * @param {Function} failCallback
     * @param {Boolean} update
     */
    function initController(callback, failCallback, update) {

        var RouteNavigation = FrameTrail.module('RouteNavigation'),
            hypervideoID    = RouteNavigation.hypervideoID;

        HypervideoModel     = FrameTrail.module('HypervideoModel');

        endReported = false;

        if (!window.player_youtube) {
            window.player_youtube = {};
        }
        if (!window.player_vimeo) {
            window.player_vimeo = {};
        }

        updateDescriptions();

        videoElement.style.width = '1920px';
        videoElement.style.height = '1080px';

        if (HypervideoModel.videoType == 'native') {

            highPriorityUpdater = highPriorityUpdater_HTML5;
            lowPriorityUpdater  = lowPriorityUpdater_HTML5;

            FrameTrail.changeState('videoWorking', true);

            videoElement.addEventListener('error', onMediaError, true);

            if (HypervideoModel.sourcePath.indexOf('.m3u8') != -1) {
                if(Hls.isSupported()) {
                    var hls = new Hls();
                    hls.loadSource(FrameTrail.module('RouteNavigation').getResourceURL(HypervideoModel.sourcePath));
                    hls.attachMedia(videoElement);

                    // A stream that cannot be loaded (hls.js gives up): as a file that cannot be loaded.
                    hls.on(Hls.Events.ERROR, function(evt, data) {
                        if (data && data.fatal && mediaFailed && videoElement.isConnected) {
                            mediaFailed();
                        }
                    });

                    hls.on(Hls.Events.LEVEL_LOADED,function(evt, data) {
                        if (data.details.live && !FrameTrail.module('HypervideoModel').livestream) {
                            FrameTrail.module('HypervideoModel').livestream = true;
                            FrameTrail.changeState('livestream', true);
                        }
                    });
                    

                }
                // hls.js is not supported on platforms that do not have Media Source Extensions (MSE) enabled.
                // When the browser has built-in HLS support (check using `canPlayType`), we can provide an HLS manifest (i.e. .m3u8 URL) directly to the video element throught the `src` property.
                // This is using the built-in support of the plain video element, without using hls.js.
                // Note: it would be more normal to wait on the 'canplay' event below however on Safari (where you are most likely to find built-in HLS support) the video.src URL must be on the user-driven
                // white-list before a 'canplay' event will be emitted; the last video event that can be reliably listened-for when the URL is not on the white-list is 'loadedmetadata'.
                else if (videoElement.canPlayType('application/vnd.apple.mpegurl')) {
                    appendVideoSource(FrameTrail.module('RouteNavigation').getResourceURL(HypervideoModel.sourcePath));
                    /*
                    videoElement.addEventListener('loadedmetadata',function() {
                        //videoElement.play();
                    });
                    */
                }
            } else {
                appendVideoSource(FrameTrail.module('RouteNavigation').getResourceURL(HypervideoModel.sourcePath));
            }

            videoElement.addEventListener('play',  _play);
            videoElement.addEventListener('pause', _pause);

            videoElement.addEventListener('seeking', function() {
                FrameTrail.changeState('videoWorking', true);
            });

            videoElement.addEventListener('waiting', function() {
                FrameTrail.changeState('videoWorking', true);
                // While buffering the video time stands still: so do the overlay animations
                isBuffering = true;
                OverlayAnimator.syncAll();
            });

            videoElement.addEventListener('playing', function() {
                if (isBuffering) {
                    isBuffering = false;
                    OverlayAnimator.syncAll();
                }
            });

            videoElement.addEventListener('ratechange', function() {
                OverlayAnimator.syncAll();
            });

            videoElement.addEventListener('canplaythrough', function() {
                FrameTrail.changeState('videoWorking', false);
            });

            videoElement.addEventListener('seeked', function() {
                FrameTrail.changeState('videoWorking', false);
            });

            videoElement.addEventListener('ended', function() {

                reachedEnd();

            });

            var posterURL = HypervideoModel.posterFrame ? FrameTrailMarkup.mediaURL(RouteNavigation.getResourceURL(HypervideoModel.posterFrame)) : '';
            if (posterURL) {
                videoElement.setAttribute('poster', posterURL);
            } else {
                videoElement.removeAttribute('poster');
            }

            videoElement.setAttribute('preload', 'metadata');
            videoElement.load();

            initVideo(
                function(){
                    HypervideoModel.offsetOut = (HypervideoModel.offsetOut) ? HypervideoModel.offsetOut : videoElement.duration;
                    HypervideoModel.durationFull = videoElement.duration;
                    HypervideoModel.duration = HypervideoModel.offsetOut - HypervideoModel.offsetIn;

                    if (update) {
                        AnnotationsController.updateController();
                    } else {
                        AnnotationsController.initController();
                    }

                    OverlaysController.initController();
                    CodeSnippetsController.initController();
                    ChaptersController.initController();
                    SubtitlesController.initController();

                    // A mute chosen before outlives the change of hypervideo: it goes to the new player and the new overlay media.
                    // (Only then: a video element that came muted from the page stays as it is.)
                    if (FrameTrail.getState('muted')) { applyMuted(); }

                    initPlayButton();
                    initProgressBar();

                    InteractionController.initController();

                    FrameTrail.triggerEvent('ready', {});

                    if (HypervideoModel.events.onReady) {
                        try {
                            var readyEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onReady);
                            readyEvent(FrameTrail, FrameTrail.module('HypervideoController'));
                        } catch (exception) {
                            // could not parse and compile JS code!
                            console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                        }
                    }

                    if (RouteNavigation.hashTime) {
                        setCurrentTime(RouteNavigation.hashTime);
                    } else {
                        setCurrentTime(HypervideoModel.offsetIn);
                    }

                    FrameTrail.changeState('viewSize', FrameTrail.getState('viewSize'));

                    callback.call();

                },
                failCallback
            );

        } else if (HypervideoModel.videoType == 'youtube') {

            highPriorityUpdater = highPriorityUpdater_HTML5;
            lowPriorityUpdater  = lowPriorityUpdater_HTML5;

            FrameTrail.changeState('videoWorking', true);
            var lastYoutubePlayerID = 'yt_' + Date.now();
            FrameTrail.changeState('lastYoutubePlayerID', lastYoutubePlayerID);
            if (window.location.protocol === 'file:') {
                FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorYouTubeRequiresHTTP'], { retry: false });
                return;
            }
            var yt_options = 'autoplay=0&controls=0&rel=0&disablekb=1&enablejsapi=1&fs=0&modestbranding=1&playsinline=1&color=white&cc_load_policy=0&iv_load_policy=3&origin='+ window.location.origin;
            var yt_iframe = document.createElement('iframe');
            yt_iframe.id = lastYoutubePlayerID;
            yt_iframe.className = 'player_youtube';
            yt_iframe.setAttribute('type', 'text/html');
            yt_iframe.width = '720';
            yt_iframe.height = '405';
            var yt_id_match = /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([^\&\?\/]+)/.exec(HypervideoModel.sourcePath);
            yt_iframe.src = 'https://www.youtube.com/embed/' + (yt_id_match ? yt_id_match[1] : HypervideoModel.sourcePath) + '?' + yt_options;
            yt_iframe.setAttribute('frameborder', '0');
            yt_iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
            yt_iframe.allowFullscreen = true;
            videoElement.insertAdjacentElement('afterend', yt_iframe);

            // Per-instance init closure (captures this instance's FrameTrail, callbacks, etc.)
            var initThisPlayer = function() {
                var YouTubePlayerID = FrameTrail.getState('lastYoutubePlayerID');
                window.player_youtube[YouTubePlayerID] = new window.YT.Player(YouTubePlayerID, {
                    events: {
                        'onReady': onPlayerReady,
                        'onStateChange': onPlayerStateChange,
                        'onError': onError
                    }
                });
                
                /**
                 * YouTube renders its own captions and annotations inside the iframe.
                 * We never want them: the iframe's own controls are hidden (controls=0),
                 * so the viewer would have no way to switch them off again.
                 * cc_load_policy=0 is not honoured reliably (YouTube falls back to the
                 * viewer's account/device preference), so unload the captions module too.
                 * YouTube can re-load it when playback starts, hence this runs on every play.
                 */
                function disableYoutubeCaptions(player) {
                    try {
                        player.unloadModule('captions'); // HTML5 player
                        player.unloadModule('cc');       // legacy module name
                    } catch (exception) {
                        // no captions module present – nothing to unload
                    }
                }

                function onPlayerReady(event) {

                    disableYoutubeCaptions(event.target);

                    var HypervideoModel = FrameTrail.module('HypervideoModel');
                    HypervideoModel.offsetOut = (HypervideoModel.offsetOut) ? HypervideoModel.offsetOut : event.target.getDuration();
                    HypervideoModel.durationFull = event.target.getDuration();
                    HypervideoModel.duration = HypervideoModel.offsetOut - HypervideoModel.offsetIn;

                    if (update) {
                        AnnotationsController.updateController();
                    } else {
                        AnnotationsController.initController();
                    }

                    OverlaysController.initController();
                    CodeSnippetsController.initController();
                    ChaptersController.initController();
                    SubtitlesController.initController();

                    // A mute chosen before outlives the change of hypervideo: it goes to the new player and the new overlay media.
                    // (Only then: a video element that came muted from the page stays as it is.)
                    if (FrameTrail.getState('muted')) { applyMuted(); }

                    initPlayButton();
                    initProgressBar();

                    InteractionController.initController();

                    FrameTrail.triggerEvent('ready', {});

                    if (HypervideoModel.events.onReady) {
                        try {
                            var readyEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onReady);
                            readyEvent(FrameTrail, FrameTrail.module('HypervideoController'));
                        } catch (exception) {
                            // could not parse and compile JS code!
                            console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                        }
                    }

                    if (RouteNavigation.hashTime) {
                        setCurrentTime(RouteNavigation.hashTime);
                    } else {
                        setCurrentTime(HypervideoModel.offsetIn);
                    }

                    // Ensure video is paused after initial seek (prevent YouTube auto-play)
                    event.target.pauseVideo();

                    FrameTrail.changeState('viewSize', FrameTrail.getState('viewSize'));

                    FrameTrail.changeState('videoWorking', false);

                    callback.call();
                }

                function onPlayerStateChange(event) {
                    switch(event.data) {
                        case -1:
                            // unstarted
                            break;
                        case 0:
                            // ended
                            _pause(true);
                            reachedEnd();
                            break;
                        case 1:
                            // playing
                            // Under the cover of a transition nothing plays yet (the first seek can start the player).
                            if (FrameTrail.module('HypervideoTransition') && FrameTrail.module('HypervideoTransition').holding) {
                                event.target.pauseVideo();
                                break;
                            }
                            disableYoutubeCaptions(event.target);
                            _play();
                            onPlaySuccess();
                            FrameTrail.changeState('videoWorking', false);
                            break;
                        case 2:
                            // paused
                            _pause();
                            break;
                        case 3:
                            // buffering
                            FrameTrail.changeState('videoWorking', true);
                            break;
                        case 5:
                            // video cued
                            break;
                        default:
                        // default
                    } 
                }

                // The video says why it cannot be played; trying again helps only with a failure of the player.
                function onError(event) {
                    switch(event.data) {
                        case 2:
                            // invalid parameter value
                            FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorInvalidParameterValue'], { retry: false });
                            break;
                        case 5:
                            // error in HTML5 player
                            FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorPlaybackError']);
                            break;
                        case 100:
                            // video has not been found (private?)
                            FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoNotFoundOrPrivate'], { retry: false });
                            break;
                        case 101:
                        case 150:
                            // owner does not allow embedding
                            FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorOwnerDoesNotAllowEmbed'], { retry: false });
                            break;
                        default:
                        // default
                    }
                }
            };

            // Queue-based YouTube API initialization to support multiple instances
            if (!window.YT || !window.YT.Player) {
                // API not loaded yet — queue this instance's init
                if (!window._ftYouTubeQueue) {
                    window._ftYouTubeQueue = [];
                }
                window._ftYouTubeQueue.push(initThisPlayer);

                // Load the API script only once
                if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
                    var tag = document.createElement('script');
                    tag.src = "https://www.youtube.com/iframe_api";
                    var firstScriptTag = document.getElementsByTagName('script')[0];
                    firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
                }

                // Set the global callback to flush the queue
                window.onYouTubeIframeAPIReady = function() {
                    var queue = window._ftYouTubeQueue.splice(0);
                    for (var q = 0; q < queue.length; q++) {
                        queue[q]();
                    }
                };
            } else {
                // API already loaded — init immediately
                initThisPlayer();
            }

        } else if (HypervideoModel.videoType == 'vimeo') {

            highPriorityUpdater = highPriorityUpdater_HTML5;
            lowPriorityUpdater  = lowPriorityUpdater_HTML5;

            FrameTrail.changeState('videoWorking', true);

            var lastVimeoPlayerID = 'vm_' + Date.now();
            FrameTrail.changeState('lastVimeoPlayerID', lastVimeoPlayerID);
            vimeoPlayRequested = false;
            vimeoStarted       = false;
            vimeoSeekPending   = null;
            // No autoplay: the embed starts when play() asks for it (allow="autoplay" lets the page's click cover that).
            var vm_options = 'color=ffffff&portrait=0&byline=0&title=0&badge=0&controls=0&autopause=0&dnt=1';
            var vm_iframe = document.createElement('iframe');
            vm_iframe.id = lastVimeoPlayerID;
            vm_iframe.className = 'player_vimeo';
            vm_iframe.setAttribute('type', 'text/html');
            vm_iframe.width = '720';
            vm_iframe.height = '405';
            var vm_id_match = /vimeo\.com\/(?:video\/)?([0-9]+)/.exec(HypervideoModel.sourcePath);
            vm_iframe.src = 'https://player.vimeo.com/video/' + (vm_id_match ? vm_id_match[1] : HypervideoModel.sourcePath) + '?' + vm_options;
            vm_iframe.setAttribute('frameborder', '0');
            vm_iframe.allowFullscreen = true;
            vm_iframe.allow = 'autoplay';
            videoElement.insertAdjacentElement('afterend', vm_iframe);

            if (!window.Vimeo) {
                var tag = document.createElement('script');
                tag.src = "https://player.vimeo.com/api/player.js";
                var firstScriptTag = document.getElementsByTagName('script')[0];
                firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
                tag.onload = function() {
                    initVimeo();
                }
            } else {
                initVimeo();
            }

            function initVimeo() {
                
                var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID');

                window.player_vimeo[lastVimeoPlayerID] = new Vimeo.Player(vm_iframe, {
                    controls: false,
                    responsive: false,
                    autopause: false
                });

                window.player_vimeo[lastVimeoPlayerID].on('play', function() {
                    // FrameTrail controls the embed: a start play() did not ask for is taken back, and under the cover
                    // of a transition nothing plays yet.
                    if (!vimeoPlayRequested || (FrameTrail.module('HypervideoTransition') && FrameTrail.module('HypervideoTransition').holding)) {
                        window.player_vimeo[lastVimeoPlayerID].pause();
                    } else {
                        _play();
                    }
                });
                window.player_vimeo[lastVimeoPlayerID].on('pause', function() {
                    _pause();
                });

                window.player_vimeo[lastVimeoPlayerID].on('seeking', function() {
                    FrameTrail.changeState('videoWorking', true);
                });

                window.player_vimeo[lastVimeoPlayerID].on('bufferstart', function() {
                    FrameTrail.changeState('videoWorking', true);
                });

                window.player_vimeo[lastVimeoPlayerID].on('bufferend', function() {
                    FrameTrail.changeState('videoWorking', false);
                });

                window.player_vimeo[lastVimeoPlayerID].on('waiting', function() {
                    FrameTrail.changeState('videoWorking', true);
                });

                window.player_vimeo[lastVimeoPlayerID].on('seeked', function() {
                    FrameTrail.changeState('videoWorking', false);
                });

                window.player_vimeo[lastVimeoPlayerID].on('loaded', function() {
                    //console.log('LOADED');
                    window.player_vimeo[lastVimeoPlayerID].pause().then(function() {
                        // The video is paused
                    }).catch(function(error) {
                        switch (error.name) {
                            case 'PasswordError':
                                // The video is password-protected
                                FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoIsPasswordProtected'], { retry: false });
                                ViewVideo.VideoStartOverlay.classList.add('inactive'); ViewVideo.VideoStartOverlay.style.display = 'none';
                                ViewVideo.OverlayContainer.style.display = 'none';
                                FrameTrail.changeState('videoWorking', false);
                            break;

                            case 'PrivacyError':
                                // The video is private
                                FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoNotFoundOrPrivate'], { retry: false });
                                ViewVideo.VideoStartOverlay.classList.add('inactive'); ViewVideo.VideoStartOverlay.style.display = 'none';
                                ViewVideo.OverlayContainer.style.display = 'none';
                                FrameTrail.changeState('videoWorking', false);
                            break;

                            default:
                                // Some other error occurred
                                console.log(error);
                            break;
                        }
                    });
                });

                window.player_vimeo[lastVimeoPlayerID].on('ended', function() {

                    vimeoPlayRequested = false;
                    _pause(true);
                    reachedEnd();

                });

                window.player_vimeo[lastVimeoPlayerID].ready().then(function() {

                    var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID');
                    //console.log(window.player_vimeo, lastVimeoPlayerID);

                    if (window.player_vimeo[lastVimeoPlayerID]) {
                        window.player_vimeo[lastVimeoPlayerID].pause().then(function() {
                            // The video is paused
                        }).catch(function(error) {
                            switch (error.name) {
                                case 'PasswordError':
                                    // The video is password-protected
                                    FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoIsPasswordProtected'], { retry: false });
                                    ViewVideo.VideoStartOverlay.classList.add('inactive'); ViewVideo.VideoStartOverlay.style.display = 'none';
                                    ViewVideo.OverlayContainer.style.display = 'none';
                                    FrameTrail.changeState('videoWorking', false);
                                break;

                                case 'PrivacyError':
                                    // The video is private
                                    FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoNotFoundOrPrivate'], { retry: false });
                                    ViewVideo.VideoStartOverlay.classList.add('inactive'); ViewVideo.VideoStartOverlay.style.display = 'none';
                                    ViewVideo.OverlayContainer.style.display = 'none';
                                    FrameTrail.changeState('videoWorking', false);
                                break;

                                default:
                                    // Some other error occurred
                                    console.log(error);
                                break;
                            }
                        });
                    }

                    window.player_vimeo[lastVimeoPlayerID].getDuration().then(function(vimeo_duration) {
                        //console.log('Player READY', vimeo_duration);
                        initVimeoDuration(vimeo_duration);
                    });
                });
            }

            function initVimeoDuration(vimeo_duration) {
                var HypervideoModel = FrameTrail.module('HypervideoModel');
                HypervideoModel.offsetOut = (HypervideoModel.offsetOut) ? HypervideoModel.offsetOut : vimeo_duration;
                HypervideoModel.durationFull = vimeo_duration;
                HypervideoModel.duration = HypervideoModel.offsetOut - HypervideoModel.offsetIn;

                if (update) {
                    AnnotationsController.updateController();
                } else {
                    AnnotationsController.initController();
                }

                OverlaysController.initController();
                CodeSnippetsController.initController();
                ChaptersController.initController();
                SubtitlesController.initController();

                // A mute chosen before outlives the change of hypervideo: it goes to the new player and the new overlay media.
                // (Only then: a video element that came muted from the page stays as it is.)
                if (FrameTrail.getState('muted')) { applyMuted(); }

                initPlayButton();
                initProgressBar();

                InteractionController.initController();

                FrameTrail.triggerEvent('ready', {});

                if (HypervideoModel.events.onReady) {
                    try {
                        var readyEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onReady);
                        readyEvent(FrameTrail, FrameTrail.module('HypervideoController'));
                    } catch (exception) {
                        // could not parse and compile JS code!
                        console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                    }
                }

                if (RouteNavigation.hashTime) {
                    setCurrentTime(RouteNavigation.hashTime);
                } else {
                    setCurrentTime(HypervideoModel.offsetIn);
                }

                FrameTrail.changeState('viewSize', FrameTrail.getState('viewSize'));
                FrameTrail.changeState('videoWorking', false);

                callback.call();
            }


        } else {

            FrameTrail.changeState('videoWorking', true);

            highPriorityUpdater = highPriorityUpdater_NullVideo;
            lowPriorityUpdater  = lowPriorityUpdater_NullVideo;

            /*
            var HypervideoModel = FrameTrail.module('HypervideoModel');
            HypervideoModel.offsetOut = (HypervideoModel.offsetOut) ? HypervideoModel.offsetOut : HypervideoModel.duration;
            HypervideoModel.durationFull = HypervideoModel.duration;
            HypervideoModel.duration = HypervideoModel.offsetOut - HypervideoModel.offsetIn;

            console.log(HypervideoModel.durationFull);
            console.log(HypervideoModel.duration);
            console.log(HypervideoModel.offsetIn, HypervideoModel.offsetOut);
            */

            window.setTimeout(function() {
                
                if (update) {
                    AnnotationsController.updateController();
                } else {
                    AnnotationsController.initController();
                }

                OverlaysController.initController();
                CodeSnippetsController.initController();
                ChaptersController.initController();
                SubtitlesController.initController();

                // A mute chosen before outlives the change of hypervideo: it goes to the new player and the new overlay media.
                // (Only then: a video element that came muted from the page stays as it is.)
                if (FrameTrail.getState('muted')) { applyMuted(); }

                initPlayButton();
                initProgressBar();

                InteractionController.initController();

                FrameTrail.triggerEvent('ready', {});
                if (HypervideoModel.events.onReady) {
                    try {
                        var readyEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onReady);
                        readyEvent(FrameTrail, FrameTrail.module('HypervideoController'));
                    } catch (exception) {
                        // could not parse and compile JS code!
                        console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                    }
                }

                FrameTrail.changeState('viewSize', FrameTrail.getState('viewSize'));
                FrameTrail.changeState('videoWorking', false);

                if (companion) {
                    followCompanion();
                } else if (RouteNavigation.hashTime) {
                    setCurrentTime(RouteNavigation.hashTime);
                } else {
                    setCurrentTime(HypervideoModel.offsetIn);
                }

                callback.call();
            }, 0);

        }

        FrameTrail.module('RouteNavigation').onHashTimeChange = function() {
            previousTime = currentTime;

            setCurrentTime(RouteNavigation.hashTime);

            FrameTrail.triggerEvent('userAction', {
                action: 'VideoJumpTime',
                fromTime: previousTime,
                toTime: RouteNavigation.hashTime
            });
        };


    };


    /**
     * I delay the execution of callback until enough data from the video source file has loaded.
     *
     * readyState == 0 means, that metadata is loaded. This is needed to know the __duration__ of the video.
     *
     * @method initVideo
     * @param {Function} callback
     * @param {Function} failCallback
     * @private
     */
    function initVideo(callback, failCallback) {

        var waitingInterval = 500,  // milliseconds
            counter         = 50,   // 25 seconds waiting time
            settled         = false;

        // Ready as soon as the metadata are there; a file that cannot be loaded fails at once (onMediaError);
        // the polling is the net for a load that neither comes nor fails.
        function succeed() {
            if (settled) { return; }
            settled     = true;
            mediaFailed = null;
            videoElement.removeEventListener('loadedmetadata', succeed);
            callback();
        }

        function fail(message) {
            if (settled) { return; }
            settled     = true;
            mediaFailed = null;
            videoElement.removeEventListener('loadedmetadata', succeed);
            failCallback(message);
        }

        mediaFailed = function() {
            fail(labels['ErrorVideoFileUnavailable']);
        };

        videoElement.addEventListener('loadedmetadata', succeed);

        function checkReadyState() {

            if (settled) { return; }

            if (videoElement.readyState > 0){

                succeed();

            } else {

                if (--counter) {

                    window.setTimeout(checkReadyState, waitingInterval);

                } else {

                    fail(labels['ErrorVideoPlayerReceivedNoData'].replace('%s', Math.round(waitingInterval * 50 / 1000)));

                }

            }

        }

        checkReadyState();

    };


    /**
     * I init the UI of the play button and connect it with the play/pause functions.
     *
     * @method initPlayButton
     * @private
     */
    function initPlayButton(){

        var ViewVideo = FrameTrail.module('ViewVideo');

        ViewVideo.PlayButton.onclick = function(){
            if ( isPlaying ) {
                pause();
            } else {
                play();
            }
        };

        ViewVideo.OverlayContainer.onclick = function(evt){
            if (evt.target.classList.contains('overlayContainer')) {
                // While editing overlays, a click on empty space first clears the selection
                var OverlaysController = FrameTrail.module('OverlaysController');
                if (FrameTrail.getState('editMode') === 'overlays' && OverlaysController && OverlaysController.overlayInFocus) {
                    OverlaysController.overlayInFocus = null;
                    return;
                }
                if ( isPlaying ) {
                    pause();
                } else {
                    play();
                }
            }
        };

        ViewVideo.VideoStartOverlay.onclick = function(){
            if ( !isPlaying ) {
                play();
            }
        };

    };



    /**
     * I initialize the UI elements of the progress bar.
     *
     * This depends on the duration of the video already being known.
     *
     * I make the DOM element a jQuery UI Slider, and attach its event listeners.
     *
     * @method initProgressBar
     * @private
     */
    function initProgressBar() {

        var HypervideoModel = FrameTrail.module('HypervideoModel');
        var ViewVideo = FrameTrail.module('ViewVideo');

        ViewVideo.duration = formatTime(HypervideoModel.duration);
        ViewVideo.durationFull = formatTime(HypervideoModel.durationFull, true);

        sliderMax     = HypervideoModel.duration;
        sliderDragging = false;

        var progressEl = ViewVideo.PlayerProgress;
        sliderHandle = progressEl.querySelector('.ui-slider-handle');
        sliderRange  = progressEl.querySelector('.ui-slider-range');
        progressEl.setAttribute('aria-valuemax', sliderMax);

        // Initialize visual position
        sliderHandle.style.left = '0%';
        sliderRange.style.width = '0%';

        function valueFromPointer(evt) {
            var rect  = progressEl.getBoundingClientRect();
            var ratio = (evt.clientX - rect.left) / rect.width;
            var raw   = Math.max(0, Math.min(sliderMax, ratio * sliderMax));
            // Snap to step of 0.01
            return Math.round(raw * 100) / 100;
        }

        progressEl.addEventListener('pointerdown', function(evt) {
            progressEl.setPointerCapture(evt.pointerId);
            sliderDragging = true;
            previousTime = currentTime;
            var val = valueFromPointer(evt);
            updateProgressBar(val, true);
            setCurrentTime(HypervideoModel.offsetIn + val);
        });

        progressEl.addEventListener('pointermove', function(evt) {
            if (!sliderDragging) { return; }
            var val = valueFromPointer(evt);
            updateProgressBar(val, true);
            setCurrentTime(HypervideoModel.offsetIn + val);
        });

        progressEl.addEventListener('pointerup', function(evt) {
            if (!sliderDragging) { return; }
            sliderDragging = false;
            var val = valueFromPointer(evt);
            setCurrentTime(HypervideoModel.offsetIn + val);
            FrameTrail.triggerEvent('userAction', {
                action: 'VideoJumpTime',
                fromTime: previousTime,
                toTime: val
            });
        });

        ViewVideo.adjustLayout();
        ViewVideo.adjustHypervideo();

        // The probe first: it forgets the last hypervideo's sprite, so the chapter menu and the Chapters views are
        // not built with its pictures. They get this one's when the probe answers.
        initScrubPreview();
        updateChapterDisplay();

    };


    var scrubPreviewElement = null,
        scrubSprite         = null,
        scrubSpriteFailed   = false;

    /**
     * I resolve the URL of this hypervideo's scrub sprite, or return null when
     * there cannot be one.
     *
     * The video clip may carry a `scrubSprite` override (HypervideoModel.scrubSprite):
     * a string URL is used directly; `false`/`null` disables the preview. When
     * unset I fall back to the naming convention, but only when the derived
     * sprite URL is same-origin as the page — server-generated sprites only ever
     * live next to same-origin (uploaded) videos, so probing an externally hosted
     * video would just fire a guaranteed cross-origin 404.
     *
     * @method resolveScrubSpriteUrl
     * @private
     * @return {String|null}
     */
    function resolveScrubSpriteUrl() {

        var HypervideoModel = FrameTrail.module('HypervideoModel');

        if (HypervideoModel.videoType !== 'native' || !HypervideoModel.sourcePath) { return null; }
        if (/\.m3u8/.test(HypervideoModel.sourcePath)) { return null; }

        var scrubOverride = HypervideoModel.scrubSprite;

        if (typeof scrubOverride === 'string' && scrubOverride.length) {
            // Explicit sprite URL set on the clip — use it as-is, if it is one a picture may load from.
            return FrameTrailMarkup.mediaURL(FrameTrail.module('RouteNavigation').getResourceURL(scrubOverride)) || null;
        }

        if (scrubOverride === false || scrubOverride === null) {
            // Explicitly disabled for this clip.
            return null;
        }

        // Auto-probe by naming convention, but only when same-origin.
        var spriteUrl = FrameTrail.module('RouteNavigation').getResourceURL(
            HypervideoModel.sourcePath.replace(/\.[^.\/]+$/, '') + '_scrub.jpg'
        );

        var spriteOrigin;
        try {
            spriteOrigin = new URL(spriteUrl, window.location.href).origin;
        } catch (e) {
            spriteOrigin = null;
        }
        if (spriteOrigin !== window.location.origin) { return null; }

        return spriteUrl;

    };

    /**
     * I probe for a scrub preview sprite ({videoBasename}_scrub.jpg next to the
     * video file, 25 frames tiled 5x5 at 160x90 — see generateScrubSprite() in
     * _server/files.php) and, when present, show frame previews while hovering
     * or dragging the progress bar. Without a sprite nothing changes.
     *
     * On a successful probe I also publish the sprite's geometry via
     * getScrubSprite(), so other views (e.g. a Chapters ContentView) can cut
     * their own thumbnails out of it without probing a second time.
     *
     * @method initScrubPreview
     * @private
     */
    function initScrubPreview() {

        var HypervideoModel = FrameTrail.module('HypervideoModel');

        if (scrubPreviewElement) {
            scrubPreviewElement.remove();
            scrubPreviewElement = null;
        }

        scrubSprite = null;
        scrubSpriteFailed = false;

        // The grid is the sprite's contract; the tiles' pixel size deliberately is
        // not, so that a sheet generated at any resolution renders correctly (see
        // the percentage positioning below).
        var TILE_COLUMNS  = 5,
            TILE_ROWS     = 5,
            TILE_COUNT    = 25,
            // Width of the .scrubPreview element itself (see ViewVideo/style.css),
            // used only to keep it inside the progress bar.
            PREVIEW_WIDTH = 160;

        var spriteUrl = resolveScrubSpriteUrl();

        if (!spriteUrl) { return; }

        var probeImage = new Image();
        probeImage.onload = function() {

            var progressEl = ViewVideo.PlayerProgress;

            scrubSprite = {
                url:     spriteUrl,
                columns: TILE_COLUMNS,
                rows:    TILE_ROWS,
                count:   TILE_COUNT
            };

            scrubPreviewElement = document.createElement('div');
            scrubPreviewElement.className = 'scrubPreview';
            scrubPreviewElement.style.backgroundImage = FrameTrailMarkup.cssURL(spriteUrl);
            // Scale the sheet to the grid rather than assuming a tile pixel size:
            // one tile then fills this element exactly, whatever resolution the
            // sprite was generated at. That is what keeps sprites written before
            // the tiles were raised to 320x180 working unchanged.
            scrubPreviewElement.style.backgroundSize =
                (TILE_COLUMNS * 100) + '% ' + (TILE_ROWS * 100) + '%';
            scrubPreviewElement.innerHTML = '<div class="scrubPreviewChapter"></div><div class="scrubPreviewTime"></div>';
            progressEl.appendChild(scrubPreviewElement);

            var updatePreview = function(evt) {
                if (!scrubPreviewElement) { return; }
                var rect = progressEl.getBoundingClientRect();
                if (!rect.width) { return; }
                var ratio = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width));
                scrubPreviewElement.style.backgroundPosition = scrubTilePosition(HypervideoModel.offsetIn + ratio * HypervideoModel.duration);
                scrubPreviewElement.style.left = Math.max(PREVIEW_WIDTH / 2, Math.min(rect.width - PREVIEW_WIDTH / 2, evt.clientX - rect.left)) + 'px';

                var previewTime = ratio * HypervideoModel.duration;
                scrubPreviewElement.querySelector('.scrubPreviewTime').textContent = formatTime(previewTime);

                var chapterElement = scrubPreviewElement.querySelector('.scrubPreviewChapter');
                var chapterIndex = getChapterIndexAtTime(HypervideoModel.offsetIn + previewTime);
                if (chapterIndex >= 0) {
                    chapterElement.textContent = HypervideoModel.chapters[chapterIndex].data.title;
                    chapterElement.classList.add('active');
                } else {
                    chapterElement.textContent = '';
                    chapterElement.classList.remove('active');
                }

                scrubPreviewElement.classList.add('active');
            };

            var hidePreview = function() {
                if (!scrubPreviewElement) { return; }
                scrubPreviewElement.classList.remove('active');
            };

            progressEl.addEventListener('pointermove', updatePreview);
            progressEl.addEventListener('pointerleave', hidePreview);
            progressEl.addEventListener('pointerup', hidePreview);

            // The probe is async, so the chapter menu and any Chapters ContentView
            // have already rendered without thumbnails — let them pick them up now.
            renderChapterMenu();
            refreshChaptersContentViews();

        };
        // No sprite beside the video after all: the Chapters ContentViews kept room for thumbnails (see expectsScrubSprite)
        probeImage.onerror = function() {
            scrubSpriteFailed = true;
            refreshChaptersContentViews();
        };
        probeImage.src = spriteUrl;

    };


    /**
     * Whether this hypervideo has, or may still get, a scrub sprite: one is loaded, or its video could have one and
     * the probe has not failed. A Chapters ContentView keeps room for its thumbnails while this is true, so that it
     * does not change its size when they arrive; a video that cannot have a sprite (YouTube, Vimeo, an external or
     * streamed file) answers false from the start.
     *
     * @method expectsScrubSprite
     * @return {Boolean}
     */
    function expectsScrubSprite() {
        return !!scrubSprite || (!scrubSpriteFailed && !!resolveScrubSpriteUrl());
    };


    /**
     * Which tile of the scrub sprite shows a time, as the background-position of an element whose background-size is
     * the sprite's grid (columns × 100 %, rows × 100 %); null while there is no sprite. The one rule for the hover
     * preview, the chapter menu and the Chapters views' thumbnails: the sprite shows the whole media, so a clip's time
     * is placed in it by the media's duration (by the clip's while that is unknown).
     *
     * @method scrubTilePosition
     * @param {Number} absoluteTime  Time in seconds (absolute, i.e. including offsetIn)
     * @return {String|null}
     */
    function scrubTilePosition(absoluteTime) {

        if (!scrubSprite) { return null; }

        var HypervideoModel = FrameTrail.module('HypervideoModel'),
            full            = HypervideoModel.durationFull || 0,
            duration        = HypervideoModel.duration || 0,
            ratio           = (full > 0) ? absoluteTime / full
                            : (duration > 0) ? (absoluteTime - HypervideoModel.offsetIn) / duration
                            : 0;

        ratio = Math.max(0, Math.min(1, ratio || 0));

        var tileIndex = Math.min(scrubSprite.count - 1, Math.floor(ratio * scrubSprite.count));

        return ((tileIndex % scrubSprite.columns) * 100 / (scrubSprite.columns - 1)) + '% '
             + (Math.floor(tileIndex / scrubSprite.columns) * 100 / (scrubSprite.rows - 1)) + '%';

    };


    /**
     * I ask the ViewLayout to re-render any Chapters ContentViews.
     *
     * @method refreshChaptersContentViews
     * @private
     */
    function refreshChaptersContentViews() {

        var ViewLayout = FrameTrail.module('ViewLayout');

        if (ViewLayout && ViewLayout.updateChaptersContentViews) {
            ViewLayout.updateChaptersContentViews();
        }

    };


    /**
     * I render the chapter markers on the progress bar and fill the chapter
     * navigation menu. I hide the chapter button when there are no chapters.
     *
     * @method updateChapterDisplay
     */
    function updateChapterDisplay() {

        var HypervideoModel = FrameTrail.module('HypervideoModel'),
            chapters = HypervideoModel.chapters || [],
            progressEl = ViewVideo.PlayerProgress,
            chapterButton = ViewVideo.ChapterButton;

        progressEl.querySelectorAll('.chapterMarker').forEach(function(el) { el.remove(); });

        renderChapterMenu();

        if (!chapters.length) {
            chapterButton.style.display = 'none';
            // Deleting the last chapter lands here, so the Chapters ContentViews
            // have to be told on this path too — otherwise they keep showing the
            // cards of chapters that no longer exist.
            refreshChaptersContentViews();
            return;
        }

        chapterButton.style.display = '';

        chapters.forEach(function(chapter) {

            var positionLeft = 100 * ((chapter.data.start - HypervideoModel.offsetIn) / HypervideoModel.duration);

            // Only draw a progress-bar marker when the chapter falls within the
            // visible range; the menu lists every chapter regardless.
            if (positionLeft >= 0 && positionLeft <= 100) {
                var marker = document.createElement('div');
                marker.className = 'chapterMarker';
                marker.style.left = positionLeft + '%';
                marker.setAttribute('title', chapter.data.title);
                progressEl.appendChild(marker);
            }

        });

        // I am the funnel every chapter mutation passes through (add, delete,
        // start change, drag end), so this is where Chapters ContentViews learn
        // that the chapter set has changed.
        refreshChaptersContentViews();

    };

    /**
     * I fill the chapter menu of the control bar: a row per chapter with its start time, title and description, and
     * a picture of its start from the scrub sprite while one is loaded (`.withThumbs`, the time then lies on the
     * picture). Called with the chapters and again when the sprite has loaded.
     *
     * @method renderChapterMenu
     * @private
     */
    function renderChapterMenu() {

        var HypervideoModel = FrameTrail.module('HypervideoModel'),
            chapters        = HypervideoModel.chapters || [],
            chapterList     = ViewVideo.ChapterSelectList,
            withThumbs      = !!scrubSprite;

        if (!chapterList) { return; }

        chapterList.innerHTML = '';
        chapterList.classList.toggle('withThumbs', withThumbs);

        chapters.forEach(function(chapter) {

            var entry       = document.createElement('div'),
                time        = document.createElement('span'),
                text        = document.createElement('span'),
                title       = document.createElement('span'),
                description = chapter.data.description;

            entry.className = 'chapterSelect ft-menu-item';

            // Chapter starts are absolute times; the player clock and the
            // progress markers are both relative to the clip's in-point, so
            // this has to be too.
            time.className   = 'chapterSelectTime';
            time.textContent = formatTime(chapter.data.start - HypervideoModel.offsetIn);

            if (withThumbs) {
                var thumb = document.createElement('span');
                thumb.className = 'chapterSelectThumb';
                thumb.style.backgroundImage    = FrameTrailMarkup.cssURL(scrubSprite.url);
                thumb.style.backgroundSize     = (scrubSprite.columns * 100) + '% ' + (scrubSprite.rows * 100) + '%';
                thumb.style.backgroundPosition = scrubTilePosition(chapter.data.start);
                thumb.appendChild(time);
                entry.appendChild(thumb);
            } else {
                entry.appendChild(time);
            }

            text.className    = 'chapterSelectText';
            title.className   = 'chapterSelectTitle';
            title.textContent = chapter.data.title || labels['ChapterUntitled'];
            text.appendChild(title);

            if (typeof description === 'string' && description) {
                var descriptionElement = document.createElement('span');
                descriptionElement.className   = 'chapterSelectDescription';
                descriptionElement.textContent = description;
                text.appendChild(descriptionElement);
            }

            entry.appendChild(text);

            entry.addEventListener('click', function() {
                setCurrentTime(chapter.data.start);
            });

            chapterList.appendChild(entry);

        });

        updateCurrentChapter();

    };

    /**
     * I return the index (into HypervideoModel.chapters) of the chapter that
     * contains the given absolute time, or -1 when the time lies before the
     * first chapter (or when there are no chapters). I do not assume the
     * chapters to be sorted.
     *
     * @method getChapterIndexAtTime
     * @private
     * @param {Number} absoluteTime  Time in seconds (absolute, i.e. including offsetIn)
     * @return {Number}
     */
    function getChapterIndexAtTime(absoluteTime) {

        var chapters = FrameTrail.module('HypervideoModel').chapters || [],
            bestIndex = -1,
            bestStart = -Infinity;

        for (var i = 0; i < chapters.length; i++) {
            if (chapters[i].data.start <= absoluteTime && chapters[i].data.start >= bestStart) {
                bestStart = chapters[i].data.start;
                bestIndex = i;
            }
        }

        return bestIndex;

    };

    /**
     * I highlight the chapter navigation entry which corresponds to the current
     * playback time. The list entries are rendered in the same order as the
     * chapters array (see updateChapterDisplay), so their child index maps
     * directly to the chapter index.
     *
     * @method updateCurrentChapter
     * @private
     */
    function updateCurrentChapter() {

        var chapterList = ViewVideo.ChapterSelectList;
        if (!chapterList) { return; }

        var entries = chapterList.children;
        if (!entries.length) { return; }

        var currentIndex = getChapterIndexAtTime(currentTime);

        for (var i = 0; i < entries.length; i++) {
            entries[i].classList.toggle('current', i === currentIndex);
        }

    };

    /**
     * I update the visual position of the progress bar slider.
     *
     * Called during video playback (from the high-priority updaters) and directly
     * during user drag (force=true bypasses the drag guard).
     *
     * @method updateProgressBar
     * @private
     * @param {Number} value  Time value in seconds (relative to offsetIn)
     * @param {Boolean} force  If true, update even while dragging
     */
    function updateProgressBar(value, force) {
        if (!sliderHandle) { return; }
        if (sliderDragging && !force) { return; }
        var pct = sliderMax > 0 ? (value / sliderMax) * 100 : 0;
        pct = Math.max(0, Math.min(100, pct));
        sliderHandle.style.left = pct + '%';
        sliderRange.style.width = pct + '%';
        if (sliderHandle.parentElement) {
            sliderHandle.parentElement.setAttribute('aria-valuenow', Math.round(value * 100) / 100);
        }
        // The progress bar around the video, while the circular area shows a ring.
        ViewVideo.updateCircularProgress(pct / 100);
    };

    /**
     * I show the progress bars at the end, when the video has ended: the last time update can come a little before
     * it (a YouTube player reports the end before its time reaches the duration), which would leave them short.
     *
     * @method showEnd
     * @private
     */
    function showEnd() {
        updateProgressBar(sliderMax);
    };

    /**
     * I say whether a time is at the hypervideo's end: its clip's out point, or the end of its media
     * when the clip has none (offsetOut is then the media's duration, once it is known).
     *
     * @method atOutPoint
     * @param {Number} time
     * @return {Boolean}
     * @private
     */
    function atOutPoint(time) {
        return !!HypervideoModel.offsetOut && time >= HypervideoModel.offsetOut;
    }

    /**
     * Playback has reached the hypervideo's end: the clip's out point, or the media's own end. Every
     * kind of video comes here (the updaters at the out point, the media's ended event, the end of a
     * hypervideo without a video), and the end is reported once per arrival: the progress bar shows
     * it, and the "ended" event and the onEnded code follow (reportEnded). It is reported again only
     * after the playhead was moved before the end (seekTo), or in another hypervideo.
     *
     * @method reachedEnd
     * @private
     */
    function reachedEnd() {
        showEnd();
        if (endReported) { return; }
        endReported = true;
        reportEnded();
    };


    /**
     * I update the title of the hypervideo in the titlebar.
     * @method updateDescriptions
     */
    function updateDescriptions() {

        FrameTrail.module('Titlebar').title = HypervideoModel.hypervideoName;

    };





    /**
     * I am the high priority update function, when there is a HTML5 video element present.
     *
     * I am called from the browser runtime environment via its window.setInterval mechanism. The interval is defined in the
     * {{#crossLink "HypervideoController/_play:method"}}_play method{{/crossLink}}, and the interval length is set to 40 milliseconds.
     *
     * I fetch the currentTime attribute from the video element and store it in {{#crossLink "HypervideoController/currentTime:attribute"}}.
     *
     * I update the slider position of the progress bar.
     *
     * @method highPriorityUpdater_HTML5
     * @private
     */
    function highPriorityUpdater_HTML5() {

        var ViewVideo = FrameTrail.module('ViewVideo');

        if (HypervideoModel.videoType == 'youtube') {
            var lastYoutubePlayerID = FrameTrail.getState('lastYoutubePlayerID');
            var ytReportedTime = window.player_youtube[lastYoutubePlayerID].getCurrentTime();

            if (ytSeekPending !== null) {
                if (Math.abs(ytReportedTime - ytSeekPending) < 1.0) {
                    // YouTube caught up to our seek target
                    ytSeekPending = null;
                    currentTime = ytReportedTime;
                } else {
                    // Still pending — use the seek target
                    currentTime = ytSeekPending;
                }
            } else {
                currentTime = ytReportedTime;
            }

            // The clip's out point is the end, as for a video file (the embed itself would play on to the media's end)
            if (ytSeekPending === null && atOutPoint(currentTime)) {
                currentTime = HypervideoModel.offsetOut;
                pause();
                reachedEnd();
            }

            updateProgressBar(currentTime - HypervideoModel.offsetIn);

            FrameTrail.triggerEvent('timeupdate', {});

            OverlaysController.checkMediaSynchronization();
            OverlayAnimator.checkSync();
        } else if (HypervideoModel.videoType == 'vimeo') {
            var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID');
            var vimeoTimeUpdate = function() {
                updateProgressBar(currentTime - HypervideoModel.offsetIn);

                FrameTrail.triggerEvent('timeupdate', {});

                OverlaysController.checkMediaSynchronization();
                OverlayAnimator.checkSync();
            };
            if (!vimeoStarted || vimeoSeekPending !== null) {
                // Before its first play (and until the seek kept for it has landed) the embed is still at its start:
                // the time is FrameTrail's own.
                vimeoTimeUpdate();
            } else if (window.player_vimeo[lastVimeoPlayerID]) {
                window.player_vimeo[lastVimeoPlayerID].getCurrentTime().then(function(vimeo_currentTime) {
                    if (vimeoSeekPending !== null) { return; }
                    currentTime = vimeo_currentTime;
                    // The clip's out point is the end, as for a video file (the embed itself would play on to the media's end)
                    if (isPlaying && atOutPoint(currentTime)) {
                        currentTime = HypervideoModel.offsetOut;
                        pause();
                        reachedEnd();
                    }
                    vimeoTimeUpdate();
                });
            }
        } else {
            currentTime = videoElement.currentTime;

            // The clip's out point (the media's end when it has none) is the end, also before the media says so
            if (atOutPoint(currentTime)) {
                currentTime = HypervideoModel.offsetOut;
                videoElement.currentTime = currentTime;
                pause();
                reachedEnd();
            }

            updateProgressBar(currentTime - HypervideoModel.offsetIn);

            FrameTrail.triggerEvent('timeupdate', {});

            OverlaysController.checkMediaSynchronization();
            OverlayAnimator.checkSync();
        }

    };

    /**
     * I am the low priority update function, when there is a HTML5 video element present.
     *
     * I am called from the browser runtime environment via its window.setInterval mechanism. The interval is defined in the
     * {{#crossLink "HypervideoController/_play:method"}}_play method{{/crossLink}}, and the interval length is set to 180 milliseconds.
     *
     * I perform the following tasks:
     *
     * * Display the currentTime in the UI (numeric display in progress bar)
     * * Call all sub-controllers ({{#crossLink "OverlaysController"}}OverlaysController{{/crossLink}}, {{#crossLink "VideosController"}}VideosController{{/crossLink}}, {{#crossLink "AnnotationsController"}}AnnotationsController{{/crossLink}}), to update the state for which they are responsible for.
     *
     * @method lowPriorityUpdater_HTML5
     * @private
     */
    function lowPriorityUpdater_HTML5() {

        //console.log('CURRENTTIME: '+currentTime);
        //console.log('CURRENTTIMEOFFSET: ', HypervideoModel.offsetIn);

        var ViewVideo = FrameTrail.module('ViewVideo');
        
        ViewVideo.currentTime = formatTime(currentTime-HypervideoModel.offsetIn);
        ViewVideo.currentTimeFull = formatTime(currentTime, true);

        OverlaysController.updateStatesOfOverlays(currentTime);
        CodeSnippetsController.updateStatesOfCodeSnippets(currentTime);
        //AnnotationsController.updateStatesOfAnnotations(currentTime);
        ViewLayout.updateTimedStateOfContentViews(currentTime);
        SubtitlesController.updateStatesOfSubtitles(currentTime);
        TranscriptsEditor.updateActiveCue(currentTime);
        AnnotationsList.updateActive(currentTime);
        updateCurrentChapter();

        // Last: it may pause at an item's start.
        FrameTrail.module('PauseController').update(currentTime);

    };



    /**
     * I am the high priority update function, when there is no HTML5 video element ("Null Player").
     *
     * I am called from the browser runtime environment via its window.setInterval mechanism. The interval is defined in the
     * {{#crossLink "HypervideoController/_play:method"}}_play method{{/crossLink}}, and the interval length is set to 40 milliseconds.
     *
     * I update the slider position of the progress bar.
     *
     * @method highPriorityUpdater_NullVideo
     * @private
     */
    function highPriorityUpdater_NullVideo() {

        updateProgressBar(currentTime - HypervideoModel.offsetIn);

        FrameTrail.triggerEvent('timeupdate', {});

        OverlaysController.checkMediaSynchronization();
        OverlayAnimator.checkSync();

    };

    /**
     * I am the low priority update function, when there is no HTML5 video element ("Null Player").
     *
     * I am called from the browser runtime environment via its window.setInterval mechanism. The interval is defined in the
     * {{#crossLink "HypervideoController/_play:method"}}_play method{{/crossLink}}, and the interval length is set to 180 milliseconds.
     *
     * I perform the following tasks:
     *
     * * Display the currentTime in the UI (numeric display in progress bar)
     * * Call all sub-controllers ({{#crossLink "OverlaysController"}}OverlaysController{{/crossLink}}, {{#crossLink "VideosController"}}VideosController{{/crossLink}}, {{#crossLink "AnnotationsController"}}AnnotationsController{{/crossLink}}), to update the state for which they are responsible for.
     *
     * @method lowPriorityUpdater_NullVideo
     * @private
     */
    function lowPriorityUpdater_NullVideo() {

        ViewVideo.currentTime = formatTime(currentTime-HypervideoModel.offsetIn);
        ViewVideo.currentTimeFull = formatTime(currentTime, true);

        OverlaysController.updateStatesOfOverlays(currentTime);
        CodeSnippetsController.updateStatesOfCodeSnippets(currentTime);
        //AnnotationsController.updateStatesOfAnnotations(currentTime);
        ViewLayout.updateTimedStateOfContentViews(currentTime);
        SubtitlesController.updateStatesOfSubtitles(currentTime);
        TranscriptsEditor.updateActiveCue(currentTime);
        AnnotationsList.updateActive(currentTime);
        updateCurrentChapter();

        // Last: it may pause at an item's start.
        FrameTrail.module('PauseController').update(currentTime);

    };


    /**
     * I am the update function of the "Null Player", which sets the {{#crossLink "HypervideoController/currentTime:attribute"}}.
     *
     * When the currentTime reaches the duration of the null video, I stop playback.
     *
     * @method nullVideoUpdater
     * @private
     */
    function nullVideoUpdater() {

        // A paired phone's clock is the desktop's, extrapolated; the desktop decides when it ends.
        if (companion) {
            currentTime = Math.min(Math.max(companion.time(), HypervideoModel.offsetIn), HypervideoModel.offsetIn + HypervideoModel.duration);
            return;
        }

        currentTime = (Date.now() - nullVideoStartDate) / 1000;

        if (currentTime >= HypervideoModel.offsetIn+HypervideoModel.duration) {
            currentTime = HypervideoModel.offsetIn+HypervideoModel.duration;
            pause();
        }

    };



    /**
     * I report that the hypervideo has ended: the public "ended" event, then the hypervideo's own onEnded code.
     * Every kind of video comes here through reachedEnd(), once per arrival at the end.
     *
     * @method reportEnded
     * @private
     */
    function reportEnded() {

        // A hypervideo being left by a transition plays on under the cover, but the viewer has gone:
        // its end is not reported, so its onEnded code cannot lead somewhere else than the viewer chose.
        if (FrameTrail.module('HypervideoTransition') && FrameTrail.module('HypervideoTransition').leaving) {
            return;
        }

        FrameTrail.triggerEvent('ended', {});

        if (HypervideoModel.events.onEnded) {
            try {
                var endedEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onEnded);
                endedEvent(FrameTrail, FrameTrail.module('HypervideoController'));
            } catch (exception) {
                // could not parse and compile JS code!
                console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
            }
        }

    };


    /**
     * I am the function, which starts the playback of the hypervideo.
     *
     * When there is a HTML5 video present, i simply call its .play() method,
     * which in turn triggers the "play" event of the &lt;video&gt; element;
     * The {{#crossLink "HypervideoController/_play:method"}}_play(){{/crossLink}} method is set as event handler for this event.
     *
     * When there is no HTML5 video ("Null player"), then I do two things:
     * * I check if the currentTime reached the end of the "null video", and reset it to 0 if necessary.
     * * I store the computer's current system clock time in the module var nullVideoStartDate (from this number the {{#crossLink "HypervideoController/nullVideoUpdater:method"}}nullVideoUpdater(){{/crossLink}}) can calculate the new currentTime.
     *
     * @method play
     */
    function play() {

        // A paired phone asks the desktop, which plays and tells it so.
        if (companion) {
            companion.request('play');
            return;
        }

        // A quiz waiting for answers is called off, a decided one goes on (here, not at the play event, which comes later).
        if (FrameTrail.module('QuizController')) {
            FrameTrail.module('QuizController').playRequested();
        }

        // Under the cover of a transition between hypervideos the hypervideo is changing or not shown yet:
        // the play() is kept and carried out when the cover is gone. (After the quiz's turn: it can start the change itself.)
        if (FrameTrail.module('HypervideoTransition') && FrameTrail.module('HypervideoTransition').holdPlay()) {
            return;
        }

        FrameTrail.changeState('videoWorking', false);

        if (HypervideoModel.videoType == 'native') {

            var promise = videoElement.play();
            
            if (promise !== undefined) {

                promise.then(function(_) {
                    onPlaySuccess();
                }).catch(function(error) {
                    // play error (most likely autoplay prevented)
                    // A change of hypervideo hid the start button; when the browser refuses to play, it is the way to start.
                    if (error && error.name === 'NotAllowedError' && !FrameTrail.getState('editMode')) {
                        ViewVideo.VideoStartOverlay.classList.remove('inactive');
                        ViewVideo.VideoStartOverlay.style.display = '';
                    }
                });

            }

        } else if (HypervideoModel.videoType == 'youtube') {

            var lastYoutubePlayerID = FrameTrail.getState('lastYoutubePlayerID');

            window.player_youtube[lastYoutubePlayerID].playVideo();
            _play();
            onPlaySuccess();

        } else if (HypervideoModel.videoType == 'vimeo') {

            var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID'),
                vimeoPlayer       = window.player_vimeo[lastVimeoPlayerID];

            // The embed gets the sound the mute state says.
            applyMuted();

            vimeoPlayRequested = true;

            // Before the first play the embed is still at its start: the time FrameTrail moved to goes with the play
            // (sent first, in the same task, so that both come from the viewer's click).
            if (!vimeoStarted && vimeoSeekPending === 0) { vimeoSeekPending = null; }
            var vimeoSeekSent = vimeoSeekPending;
            if (vimeoSeekSent !== null) { sendVimeoSeek(vimeoPlayer, vimeoSeekSent); }

            vimeoPlayer.play().then(function() {
                vimeoStarted = true;
                // A seek made while the play was on its way.
                if (vimeoSeekPending !== null && vimeoSeekPending !== vimeoSeekSent) {
                    sendVimeoSeek(vimeoPlayer, vimeoSeekPending);
                }
                applyMuted();
                _play();
                onPlaySuccess();
            }).catch(function(error) {
                vimeoPlayRequested = false;
                switch (error.name) {
                    case 'PasswordError':
                        FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoIsPasswordProtected'], { retry: false });
                    break;
                    case 'PrivacyError':
                        FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorVideoNotFoundOrPrivate'], { retry: false });
                    break;
                    case 'NotAllowedError':
                        // The browser refuses to play without a click (autoplay): the viewer presses play.
                        // A change of hypervideo hid the start button; it is the way to start.
                        if (!FrameTrail.getState('editMode')) {
                            ViewVideo.VideoStartOverlay.classList.remove('inactive');
                            ViewVideo.VideoStartOverlay.style.display = '';
                        }
                    break;
                    default:
                        // Some other error occurred
                        FrameTrail.module('InterfaceModal').showVideoError(labels['ErrorPlaybackError'] + ' (' + error.name + ')');
                    break;
                }
            });

        } else {

            if (!isPlaying){

                // At the end it plays again from the start (the time is absolute), and that end is reported again
                if (currentTime >= HypervideoModel.offsetIn + HypervideoModel.duration) {
                    currentTime = HypervideoModel.offsetIn;
                    endReported = false;
                }

                nullVideoStartDate = Date.now() - (currentTime * 1000)
                _play();

                onPlaySuccess();

            }

        }

    };


    /**
     * I pause the playback of the hypervideo.
     *
     * When there is a HTML5 video present, i call its .pause() method,
     * which in turn triggers the "pause" event of the &lt;video&gt; element;
     * The {{#crossLink "HypervideoController/_pause:method"}}_pause(){{/crossLink}} method is set as event handler for the pause event.
     *
     * When there is no HTML5 video ("null player") I directly call the {{#crossLink "HypervideoController/_pause:method"}}_pause(){{/crossLink}} method.
     *
     * @method pause
     */
    function pause() {

        if (companion) {
            companion.request('pause');
            return;
        }

        // A play() kept for the end of a transition between hypervideos is taken back.
        if (FrameTrail.module('HypervideoTransition')) {
            FrameTrail.module('HypervideoTransition').forgetPlay();
        }

        if (HypervideoModel.videoType == 'native') {

            videoElement.pause();

        } else if (HypervideoModel.videoType == 'youtube') {

            var lastYoutubePlayerID = FrameTrail.getState('lastYoutubePlayerID');

            if (window.player_youtube[lastYoutubePlayerID]) {
                window.player_youtube[lastYoutubePlayerID].pauseVideo();
            }
            _pause();

        } else if (HypervideoModel.videoType == 'vimeo') {

            var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID');

            vimeoPlayRequested = false;
            if (window.player_vimeo[lastVimeoPlayerID]) {
                window.player_vimeo[lastVimeoPlayerID].pause();
            }
            _pause();

        } else {

            _pause();

        }

        // Pausing at the end is the end, which is reported as such and not as a pause (the time is absolute)
        if (currentTime < HypervideoModel.offsetIn + HypervideoModel.duration) {

            FrameTrail.triggerEvent('pause', {});

            if (HypervideoModel.events.onPause) {
                try {
                    var pauseEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onPause);
                    pauseEvent(FrameTrail, FrameTrail.module('HypervideoController'));
                } catch (exception) {
                    // could not parse and compile JS code!
                    console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
                }
            }

        } else if (HypervideoModel.videoType == 'canvas') {

            // A hypervideo without a video has no "ended" of its own: pausing at its end is its end.
            reachedEnd();

        }

    };


    /**
     * After playback has started, we need to do several things:
     * * Register interval functions (highPriorityUpdater and highPriorityInterval; if necessary: nullVideoUpdater)
     * * Change play button into a pause button
     * * Tell the {{#crossLink "OverlaysController/syncMedia:method"}}OverlaysController to synchronize media{{/crossLink}}.
     * * Show the play indicator on the video, when playback really starts (not again for a second report, not after a stall)
     *
     * @method _play
     * @private
     */
    function _play() {

        var ViewVideo  = FrameTrail.module('ViewVideo'),
            wasPlaying = isPlaying,
            quiet      = quietPlay;

        quietPlay = false;

        // Clear existing intervals to prevent duplicates (e.g. YouTube state change re-entry)
        window.clearInterval(highPriorityIntervalID);
        window.clearInterval(lowPriorityIntervalID);

        highPriorityIntervalID = window.setInterval(highPriorityUpdater, highPriorityInterval);
        lowPriorityIntervalID  = window.setInterval(lowPriorityUpdater,  lowPriorityInterval);

        if (HypervideoModel.videoType == 'canvas') {
            nullVideoIntervalID = window.setInterval(nullVideoUpdater,  nullVideoInterval);
        }

        ViewVideo.PlayButton.classList.add('playing');

        isPlaying = true;

        // The first play: the start button goes now, not only once the video runs (onPlaySuccess, which a slow start delays),
        // and the indicator takes over from it in the same frame. A play the browser refuses never gets here.
        var fromStart = !ViewVideo.VideoStartOverlay.classList.contains('inactive');
        if (fromStart) {
            hideStartButton(ViewVideo);
        }
        if (!wasPlaying && !quiet) {
            ViewVideo.showPlaybackIndicator(true, fromStart);
        }

        // Text edited on the video ends when the video plays (a text annotation edited in its card goes on:
        // notes are written while watching)
        var TextInlineEditor = FrameTrail.module('TextInlineEditor');
        if (TextInlineEditor) {
            TextInlineEditor.stop({ playback: true });
        }

        OverlaysController.syncMedia();
        OverlayAnimator.syncAll();

    };


    /**
     * After playback has paused, we need to do several things:
     * * Clear the interval functions (highPriorityUpdater and highPriorityInterval; if necessary: nullVideoUpdater)
     * * Change pause button back into play button
     * * Tell the {{#crossLink "OverlaysController/syncMedia:method"}}OverlaysController to synchronize media{{/crossLink}}
     * * Show the pause indicator on the video, when playback really stops (not at the end, which is no pause, and not for a stall)
     *
     * @method _pause
     * @param {Boolean} ended The media has ended (YouTube, Vimeo); the native listener passes its event
     * @private
     */
    function _pause(ended) {

        var ViewVideo  = FrameTrail.module('ViewVideo'),
            wasPlaying = isPlaying,
            quiet      = quietPause,
            atEnd      = ended === true
                      || (HypervideoModel.videoType == 'native' && videoElement.ended)
                      || currentTime >= HypervideoModel.offsetIn + HypervideoModel.duration;

        quietPause = false;

        window.clearInterval(highPriorityIntervalID);
        window.clearInterval(lowPriorityIntervalID);

        if (HypervideoModel.videoType == 'canvas') {
            window.clearInterval(nullVideoIntervalID);
        }

        ViewVideo.PlayButton.classList.remove('playing');

        isPlaying = false;
        ytSeekPending = null;
        isBuffering = false;

        if (wasPlaying && !quiet && !atEnd) {
            ViewVideo.showPlaybackIndicator(false);
        }

        OverlaysController.syncMedia();
        OverlayAnimator.syncAll();

    };


    /**
     * The start button on the video goes (the first play, or a playback that started it).
     *
     * @method hideStartButton
     * @param {Object} view The ViewVideo module
     * @private
     */
    function hideStartButton(view) {
        if ( !view.VideoStartOverlay.classList.contains('inactive') ) {
            view.VideoStartOverlay.classList.add('inactive');
            view.VideoStartOverlay.style.display = 'none';
        }
    };


    /**
     * I am called when playback successfully starts.
     * I hide the video start overlay and trigger play events.
     *
     * @method onPlaySuccess
     * @private
     */
    function onPlaySuccess() {
        hideStartButton(ViewVideo);

        FrameTrail.triggerEvent('play', {});

        if (HypervideoModel.events.onPlay) {
            try {
                var playEvent = new Function('FrameTrail', 'hypervideo', HypervideoModel.events.onPlay);
                playEvent(FrameTrail, FrameTrail.module('HypervideoController'));
            } catch (exception) {
                // could not parse and compile JS code!
                console.warn(labels['MessageEventHandlerContainsErrors'] +': '+ exception.message);
            }
        }
    };


    /**
     * Some media types may request to stall the playback of the main video (for buffering, etc.)
     *
     * @method _pause
     * @param {Boolean} aBoolean
     * @param {Overlay} syncMediaRequestingStall
     */
    function playbackStalled(aBoolean, syncMediaRequestingStall) {

        if (aBoolean) {

            if (stallRequestedBy.indexOf(syncMediaRequestingStall) < 0) {
                stallRequestedBy.push(syncMediaRequestingStall);
            }


            if (!isStalled) {

                FrameTrail.changeState('videoWorking', true);

                if (HypervideoModel.videoType == 'native') {
                    // Its pause event comes later: it shows no indicator (only a pause that fires one says so)
                    if (!videoElement.paused) { quietPause = true; }
                    videoElement.pause();
                } else {
                    window.clearInterval(nullVideoIntervalID);
                }

                window.clearInterval(highPriorityIntervalID);
                window.clearInterval(lowPriorityIntervalID);

                isStalled = aBoolean;

                OverlayAnimator.syncAll();

            }

        } else {

            var idx = stallRequestedBy.indexOf(syncMediaRequestingStall);
            if (idx >= 0) {
                stallRequestedBy.splice(idx, 1);
            }

            if (stallRequestedBy.length === 0) {

                FrameTrail.changeState('videoWorking', false);

                if (isStalled) {

                    if (HypervideoModel.videoType == 'native') {
                        if (videoElement.paused) { quietPlay = true; }
                        var promise = videoElement.play();
                        if (promise) {
                            promise.catch(function(){ videoElement.play() });
                        }
                    } else {
                        if (currentTime === HypervideoModel.duration) {
                            currentTime = 0;
                        }
                        nullVideoStartDate = Date.now() - (currentTime * 1000);
                        nullVideoIntervalID = window.setInterval(nullVideoUpdater,  nullVideoInterval);
                    }

                    highPriorityIntervalID = window.setInterval(highPriorityUpdater, highPriorityInterval);
                    lowPriorityIntervalID  = window.setInterval(lowPriorityUpdater,  lowPriorityInterval);

                }

                isStalled = aBoolean;

                OverlayAnimator.syncAll();

            }

        }

    };


    /**
     * The HypervideoController stores the {{#crossLink "HypervideoController/currentTime:attribute"}}currentTime{{/crossLink}}.
     * When this property is being set, several things have to happen:
     * * The currentTime of the &lt;video&gt; element has to be updated...
     * * or – when there is no video source file – the nullVideoStartDate has to be updated
     * * The update functions have to be called (highPriorityUpdater and lowPriorityUpdater)
     * * The OverlaysController has to {{#crossLink "OverlaysController/syncMedia:method"}}synchronize media{{/crossLink}}
     *
     * @method setCurrentTime
     * @param {Number} aNumber
     * @return Number
     * @private
     */
    function setCurrentTime(aNumber) {

        // A paired phone asks the desktop to seek; the new time comes back with its state.
        if (companion) {
            if (!isNaN(parseFloat(aNumber))) { companion.request('seek', parseFloat(aNumber)); }
            return;
        }

        return seekTo(aNumber);

    };


    /**
     * I move the playhead here, as setCurrentTime does where there is no desktop to ask.
     *
     * @method seekTo
     * @param {Number} aNumber
     * @return Number
     * @private
     */
    function seekTo(aNumber) {

        var aNumberAsFloat = parseFloat(aNumber);

        if ( isNaN(aNumberAsFloat) ) {
            return;
        }

        // Clamp the time to valid range
        var minTime = HypervideoModel.offsetIn;
        var maxTime = HypervideoModel.offsetIn + HypervideoModel.duration;
        if (aNumberAsFloat < minTime) {
            aNumberAsFloat = minTime;
        } else if (aNumberAsFloat > maxTime) {
            aNumberAsFloat = maxTime;
        }

        // Before the end again: the next arrival there is reported (reachedEnd)
        if (aNumberAsFloat < maxTime) {
            endReported = false;
        }

        if (HypervideoModel.videoType == 'native') {

            videoElement.currentTime = currentTime = aNumberAsFloat;

        } else if (HypervideoModel.videoType == 'youtube') {

            var lastYoutubePlayerID = FrameTrail.getState('lastYoutubePlayerID');

            currentTime = aNumberAsFloat;
            ytSeekPending = aNumberAsFloat;
            window.player_youtube[lastYoutubePlayerID].seekTo(currentTime, true);

        } else if (HypervideoModel.videoType == 'vimeo') {

            var lastVimeoPlayerID = FrameTrail.getState('lastVimeoPlayerID');

            currentTime = aNumberAsFloat;
            if (!vimeoStarted) {
                // Vimeo starts playing when it is told a time before its first play: the time waits for play().
                vimeoSeekPending = aNumberAsFloat;
            } else {
                vimeoSeekPending = null;
                window.player_vimeo[lastVimeoPlayerID].setCurrentTime(currentTime).then(function(vimeo_currentTime) {
                    // `vimeo_currentTime` indicates the actual time that the player seeks to
                }).catch(function(error) {
                    switch (error.name) {
                        case 'RangeError':
                            // The time is less than 0 or greater than the video's duration
                        break;
                        default:
                            // Some other error occurred
                        break;
                    }
                });
            }

        } else {

            currentTime = aNumberAsFloat;
            nullVideoStartDate = Date.now() - (currentTime * 1000)

        }

        // Before the updaters: a start right where the seek lands counts as reached.
        FrameTrail.module('PauseController').seeked(aNumberAsFloat);

        highPriorityUpdater();
        lowPriorityUpdater();

        OverlaysController.syncMedia();
        OverlayAnimator.syncAll();

        return aNumberAsFloat;

    };


    /**
     * I send a Vimeo embed the time that waited for its first play (vimeoSeekPending). Until the embed has it,
     * the time stays FrameTrail's own (see highPriorityUpdater_HTML5).
     *
     * @method sendVimeoSeek
     * @param {Object} player
     * @param {Number} time
     * @private
     */
    function sendVimeoSeek(player, time) {

        var done = function() {
            if (vimeoSeekPending === time) { vimeoSeekPending = null; }
        };

        player.setCurrentTime(time).then(done, done);

    };


    /**
     * On a paired phone (the companion state, docs/PAIRING.md) I play nothing myself: I follow the desktop.
     * Its states move my clock (nullVideoUpdater reads it); what the person does here — play, pause, a seek —
     * goes to the desktop as a request (see play, pause, setCurrentTime) and comes back as its new state.
     *
     * @method followCompanion
     * @private
     */
    function followCompanion() {

        if (stopFollowing) { stopFollowing(); }

        stopFollowing = companion.subscribe(function(event) {
            if (event.type === 'state') {
                applyCompanionState(event.moved);
            } else if (event.type === 'control') {
                showCompanionControl();
            }
        });

        showCompanionControl();
        applyCompanionState(true);

    };

    // The desktop's state: playing or not, and the playhead when it moved (a seek, a start, a stop).
    function applyCompanionState(moved) {

        var state = companion.state;

        if (!state) { return; }

        FrameTrail.changeState('videoWorking', !!(state.playing && state.waiting));

        if (state.playing && !isPlaying) {
            _play();
            onPlaySuccess();
        } else if (!state.playing && isPlaying) {
            _pause();
            FrameTrail.triggerEvent('pause', {});
        }

        if (moved) {
            seekTo(Math.min(Math.max(companion.time(), HypervideoModel.offsetIn), HypervideoModel.offsetIn + HypervideoModel.duration));
        }

    };

    // A phone that may not control the desktop shows its playback, but offers no controls (also in the dialogs, which live in <body>).
    function showCompanionControl() {

        var target = document.querySelector(FrameTrail.getState('target'));

        if (target) {
            target.classList.toggle('companionNoControl', !companion.canControl);
        }
        document.body.classList.toggle('companionNoControl', !companion.canControl);

    };


    /**
     * Whether the sound is off is a state of the instance ("muted"), not of this module:
     * the module is made again for every hypervideo, and the mute must outlive that.
     * I only change the state; {{#crossLink "HypervideoController/applyMuted:method"}}applyMuted(){{/crossLink}} hears it.
     *
     * @method setMuted
     * @param {Boolean} aBoolean
     * @private
     */
    function setMuted(aBoolean) {

        FrameTrail.changeState('muted', !!aBoolean);

    };


    /**
     * I give the "muted" state to the video (element or embedded player) and to the overlays' media.
     * I am called when the state changes and when a hypervideo is ready, so a new player starts as the last one was left.
     *
     * @method applyMuted
     * @private
     */
    function applyMuted() {

        var muted = !!FrameTrail.getState('muted');

        if (HypervideoModel.videoType == 'native') {

            if (videoElement) { videoElement.muted = muted; }

        } else if (HypervideoModel.videoType == 'youtube') {

            var youtubePlayer = window.player_youtube && window.player_youtube[FrameTrail.getState('lastYoutubePlayerID')];

            if (youtubePlayer && typeof youtubePlayer.mute === 'function') {
                if (muted) {
                    youtubePlayer.mute();
                } else {
                    youtubePlayer.unMute();
                }
            }

        } else if (HypervideoModel.videoType == 'vimeo') {

            var vimeoPlayer = window.player_vimeo && window.player_vimeo[FrameTrail.getState('lastVimeoPlayerID')];

            if (vimeoPlayer && typeof vimeoPlayer.setVolume === 'function') {
                vimeoPlayer.setVolume(muted ? 0 : 1);
            }

        }

        OverlaysController.muteMedia(muted);

    };


    /**
     * I take a number, which represents a time in seconds,
     * and return a formatted string like HH:MM:SS
     *
     * @method formatTime
     * @param {Number} aNumber
     * @param {Boolean} forceHourDisplay
     * @return String
     */
    function formatTime(aNumber, forceHourDisplay) {

        var hours, minutes, seconds, hourValue;

        // A time before the clip's in-point (e.g. a chapter that starts ahead of
        // it) is negative once made relative, and would format as "0-1:0-1".
        // Seeking there clamps to the in-point, so 0 is what it actually means.
        if (!(aNumber > 0)) { aNumber = 0; }

        seconds     = Math.ceil(aNumber);
        hours       = Math.floor(seconds / (60 * 60));
        hours       = (hours >= 10) ? hours : '0' + hours;
        minutes     = Math.floor(seconds % (60*60) / 60);
        minutes     = (minutes >= 10) ? minutes : '0' + minutes;
        seconds     = Math.ceil(seconds % (60*60) % 60);
        seconds     = (seconds >= 10) ? seconds : '0' + seconds;

        if (hours >= 1 || forceHourDisplay == true) {
            hourValue = hours + ':';
        } else {
            hourValue = '';
        }

        return hourValue + minutes + ':' + seconds;

    };


    /**
     * Cancel all currently running intervals
     *
     * @method clearIntervals
     * @private
     */
    function clearIntervals() {

        window.clearInterval(highPriorityIntervalID);
        window.clearInterval(lowPriorityIntervalID);

        // A video element the page adopted goes on to the next hypervideo: its load is not mine any more.
        mediaFailed = null;
        videoElement.removeEventListener('error', onMediaError, true);

        if (HypervideoModel.videoType == 'canvas') {
            window.clearInterval(nullVideoIntervalID);
        }

        // Only called when the hypervideo is torn down
        OverlayAnimator.stop();

    };

    /**
     * I return the playback rate of the main video (1 for embedded players).
     *
     * @method getPlaybackRate
     * @private
     */
    function getPlaybackRate() {

        if (HypervideoModel.videoType == 'native' && videoElement) {
            return videoElement.playbackRate || 1;
        }
        if (HypervideoModel.videoType == 'youtube') {
            var player = window.player_youtube && window.player_youtube[FrameTrail.getState('lastYoutubePlayerID')];
            if (player && player.getPlaybackRate) {
                return player.getPlaybackRate() || 1;
            }
        }
        return 1;

    };


    return {

        onChange: {
            muted: applyMuted
        },

        initController: initController,

        play: play,
        pause: pause,

        /**
         * I open a layout area (top, bottom, left, right or circular). Event code gets me as
         * "hypervideo", so an overlay's onStart can say hypervideo.openLayoutArea('right').
         * Nothing happens while editing (the areas are hidden there, Preview shows it), for an
         * area without views and for one that is open already.
         *
         * @method openLayoutArea
         * @param {String} name
         * @return {Boolean} whether the area changed
         */
        openLayoutArea:   function(name) { return FrameTrail.module('ViewVideo').setLayoutAreaOpen(name, true); },

        /**
         * I close a layout area: see {{#crossLink "HypervideoController/openLayoutArea:method"}}openLayoutArea{{/crossLink}}.
         *
         * @method closeLayoutArea
         * @param {String} name
         * @return {Boolean} whether the area changed
         */
        closeLayoutArea:  function(name) { return FrameTrail.module('ViewVideo').setLayoutAreaOpen(name, false); },

        /**
         * I open a closed layout area and close an open one.
         *
         * @method toggleLayoutArea
         * @param {String} name
         * @return {Boolean} whether the area changed
         */
        toggleLayoutArea: function(name) { return FrameTrail.module('ViewVideo').setLayoutAreaOpen(name); },

        playbackStalled: playbackStalled,

        updateDescriptions: updateDescriptions,
        updateChapterDisplay: updateChapterDisplay,
        getChapterIndexAtTime: getChapterIndexAtTime,
        getScrubSprite:     function() { return scrubSprite; },
        expectsScrubSprite: expectsScrubSprite,
        scrubTilePosition:  scrubTilePosition,
        formatTime:         formatTime,
        clearIntervals:     clearIntervals,


        /**
         * This read-only attribute tells if the hypervideo is playing or not.
         * It is set by {{#crossLink "HypervideoController/_play:method"}}_play(){{/crossLink}} and {{#crossLink "HypervideoController/_pause:method"}}_pause(){{/crossLink}}
         *
         * @attribute isPlaying
         * @readOnly
         */
        get isPlaying()          { return isPlaying               },

        /**
         * These read-only attributes tell whether playback is held up: by synced media
         * requesting a stall (isStalled) or by the native video buffering (isBuffering).
         *
         * @attribute isStalled
         * @readOnly
         */
        get isStalled()          { return isStalled               },
        get isBuffering()        { return isBuffering             },

        /**
         * The exact current time: for a native video read straight from the element
         * (currentTime is only refreshed on the update tick), otherwise currentTime.
         *
         * @attribute preciseTime
         * @readOnly
         */
        get preciseTime()        {
            if (HypervideoModel.videoType == 'native' && videoElement && !videoElement.seeking) {
                var t = videoElement.currentTime;
                if (HypervideoModel.offsetOut && t > HypervideoModel.offsetOut) { t = HypervideoModel.offsetOut; }
                return t;
            }
            return currentTime;
        },

        /**
         * The playback rate of the main video (1 for embedded players without one).
         *
         * @attribute playbackRate
         * @readOnly
         */
        get playbackRate()       { return getPlaybackRate()       },



        /**
         * This attributes stores the currentTime of the hypervideo.
         *
         * When this attribute is being read, it returns the value, which was automatically updated by {{#crossLink "HypervideoController/highPriorityUpdater_HTML5:method"}}highPriorityUpdater_HTML5(){{/crossLink}} or respectively {{#crossLink "HypervideoController/nullVideoUpdater:method"}}nullVideoUpdater(){{/crossLink}}.
         *
         * When the attribute is being set, like this:
         *
         *     FrameTrail.module('HypervideoController').currentTime = 3
         *
         * then the {{#crossLink "HypervideoController/setCurrentTime:method"}}setCurrentTime(){{/crossLink}} is called.
         *
         * @attribute currentTime
         */
        get currentTime()                       { return currentTime             },
        set currentTime(aNumber)                { return setCurrentTime(aNumber) },

        /**
         * Whether the sound is off: the instance's "muted" state, which outlives a change of hypervideo.
         *
         * It is set like this:
         *
         *     FrameTrail.module('HypervideoController').muted = true
         *
         * then the {{#crossLink "HypervideoController/setMuted:method"}}setMuted(){{/crossLink}} is called.
         *
         * @attribute muted
         */
        get muted()              { return !!FrameTrail.getState('muted') },
        set muted(aBoolean)      { return setMuted(aBoolean)      }

    }



});
