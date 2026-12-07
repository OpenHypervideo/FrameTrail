/**
 * @module Player
 */


/**
 * I am the ViewVideo. I am the most important user interface component. I contain
 * all the visual elements of the hypervideo player, like the main &lt;video&gt; element,
 * the containers for overlays and annotations, their respective timelines
 * and the player control elements.
 *
 * When I am initialized, I prepare all DOM elements and set up their event listeners.
 *
 * @class ViewVideo
 * @static
 */



FrameTrail.defineModule('ViewVideo', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;

    var _dvv = document.createElement('div');
    _dvv.innerHTML = '<div class="viewVideo">'
                        + '    <div class="slideArea">'
                        + '        <div class="areaTopDetails layoutAreaDetails" data-area="areaTop"></div>'
                        + '        <div class="areaTopContainer layoutArea" data-area="areaTop">'
                        + '            <div class="layoutAreaTabs"></div>'
                        + '            <div class="layoutAreaContent"></div>'
                        + '        </div>'
                        + '        <div class="playerContainer">'
                        + '            <div class="hypervideoContainer">'
                        + '                <div class="areaLeftContainer layoutArea" data-area="areaLeft">'
                        + '                    <div class="layoutAreaTabs"></div>'
                        + '                    <div class="layoutAreaContent"></div>'
                        + '                </div>'
                        + '                <div class="videoContainer">'
                        // The circular area: a ring of thumbnails around the video, in the space the video gets (see adjustHypervideo).
                        + '                    <div class="circularVideoBackdrop"></div>'
                        + '                    <svg class="circularProgress" aria-hidden="true">'
                        + '                        <path class="circularProgressTrack"></path>'
                        + '                        <path class="circularProgressRange"></path>'
                        + '                    </svg>'
                        + '                    <div class="areaCircularContainer layoutArea" data-area="areaCircular">'
                        + '                        <div class="layoutAreaTabs"></div>'
                        + '                        <div class="layoutAreaContent"></div>'
                        + '                    </div>'
                        + '                    <div class="hypervideo">'
                        + '                        <video class="video nocolor" '+ ((!!document.fullscreenEnabled) ? 'playsinline webkit-playsinline' : '') +' disablePictureInPicture></video>'
                        + '                        <div class="overlayContainer"></div>'
                        + '                        <div class="captionContainer"></div>'
                        + '                    </div>'
                        + '                    <div class="videoStartOverlay">'
                        + '                        <div class="playButtonBig"><span class="icon-play-1"></span></div>'
                        + '                    </div>'
                        // A sign at every play and pause (showPlaybackIndicator): it only shows, clicks go through it
                        + '                    <div class="playbackIndicator" aria-hidden="true"><span class="icon-play-1"></span></div>'
                        + '                    <div class="expandButton">'
                        + '                        <div class="expandLabel"><span class="icon-resize-full-1"></span></div>'
                        + '                    </div>'
                        + '                    <div class="workingIndicator">'
                        + '                        <div class="workingSpinner ring"></div>'
                        + '                    </div>'
                        + '                </div>'
                        + '                <div class="areaRightContainer layoutArea" data-area="areaRight">'
                        + '                    <div class="layoutAreaTabs"></div>'
                        + '                    <div class="layoutAreaContent"></div>'
                        + '                </div>'
                        + '                <div class="infoAreaRight">'
                        + '                    <div class="infoAreaRightTabBar">'
                        + '                        <div class="infoAreaRightTab" data-tab="list" style="display: none;"><span class="icon-list-bullet"></span> '+ labels['GenericAnnotationCollection'] +'</div>'
                        + '                        <div class="infoAreaRightTab active" data-tab="add"><span class="icon-plus"></span> '+ labels['GenericAdd'] +'</div>'
                        + '                        <div class="infoAreaRightTab" data-tab="properties"><span class="icon-list"></span> '+ labels['GenericProperties'] +'</div>'
                        + '                    </div>'
                        + '                    <div class="infoAreaRightTabContent" data-tab="list">'
                        + '                        <div class="editingList"></div>'
                        + '                    </div>'
                        + '                    <div class="infoAreaRightTabContent active" data-tab="add">'
                        + '                        <div class="editingOptions"></div>'
                        + '                    </div>'
                        + '                    <div class="infoAreaRightTabContent" data-tab="properties">'
                        + '                        <div class="editPropertiesContainer"></div>'
                        + '                    </div>'
                        + '                </div>'
                        + '            </div>'
                        + '            <div class="chapterTimeline timeline"></div>'
                        + '            <div class="transcriptTimeline timeline"></div>'
                        + '            <div class="overlayTimeline timeline"></div>'
                        + '            <div class="playerProgress" role="slider" aria-valuemin="0" aria-valuenow="0">'
                        + '                <div class="ui-slider-range"></div>'
                        + '                <div class="ui-slider-handle"><div class="ui-slider-handle-circle"><div class="ui-slider-handle-circle-inner"></div></div></div>'
                        + '            </div>'
                        + '            <div class="controlMenuBackdrop"></div>'
                        + '            <div class="controls">'
                        + '                <div class="leftControlPanel">'
                        + '                    <div class="playButton playerControl"><span class="icon-play-1"></span></div>'
                        + '                    <div class="timeDisplay playerControl">'
                        + '                        <div class="currentTime">00:00</div>'
                        + '                        <div class="totalDuration">00:00</div>'
                        + '                    </div>'
                        + '                    <div class="timeDisplayFull playerControl">'
                        + '                        <div class="currentTimeFull">00:00</div>'
                        + '                        <div class="totalDurationFull">00:00</div>'
                        + '                    </div>'
                        + '                    <div class="chapterButton playerControl" style="display:none">'
                        + '                        <span class="icon-list-bullet"></span>'
                        + '                        <div class="chapterSelectContainer ft-menu ft-menu-player">'
                        + '                            <div class="ft-menu-header">'+ labels['GenericChapters'] +'</div>'
                        + '                            <div class="chapterSelectList ft-menu-list"></div>'
                        + '                        </div>'
                        + '                    </div>'
                        + '                </div>'
                        + '                <div class="rightControlPanel">'
                        + '                    <div class="pairingButton playerControl" style="display:none"><span class="icon-mobile-1"></span></div>'
                        + '                    <div class="sharingWidget playerControl"><span class="icon-share"></span></div>'
                        + '                    <div class="layoutAreasButton playerControl" style="display:none">'
                        + '                        <span class="icon-th-large-1"></span>'
                        + '                        <div class="layoutAreasPanel ft-menu ft-menu-player">'
                        + '                            <div class="ft-menu-header">'+ labels['GenericLayoutAreas'] +'</div>'
                        + '                            <div class="layoutAreasDiagram ft-menu-body"></div>'
                        + '                        </div>'
                        + '                    </div>'
                        + '                    <div class="captionsButton playerControl">'
                        + '                        <span class="icon-captions-off"></span>'
                        + '                        <div class="captionSelectContainer ft-menu ft-menu-player">'
                        + '                            <div class="ft-menu-header">'+ labels['GenericSubtitles'] +'</div>'
                        + '                            <div class="ft-menu-list">'
                        + '                                <div class="captionSelect ft-menu-item none" data-lang="" data-config="hv_config_captionsVisible">'+ labels['GenericNone'] +'</div>'
                        + '                                <div class="captionSelectList"></div>'
                        + '                            </div>'
                        + '                        </div>'
                        + '                    </div>'
                        + '                    <div class="volumeButton playerControl"><span class="icon-volume-up"></span></div>'
                        + '                    <div class="fullscreenButton playerControl"><span class="icon-resize-full-alt"></span></div>'
                        + '                </div>'
                        + '            </div>'
                        + '            <div class="annotationTimeline timeline"></div>'
                        + '            <div class="otherUsersContainer"></div>'
                        + '        </div>'
                        + '        <div class="areaBottomContainer layoutArea" data-area="areaBottom">'
                        + '            <div class="layoutAreaTabs"></div>'
                        + '            <div class="layoutAreaContent"></div>'
                        + '        </div>'
                        + '        <div class="areaBottomDetails layoutAreaDetails" data-area="areaBottom"></div>'
                        + '    </div>'
                        + '    <div class="hypervideoLayoutContainer"></div>'
                        // The views of a paired phone (layoutArea.areaCompanion): never shown here, but made like the others so the layout editor can edit them.
                        + '    <div class="areaCompanionContainer layoutArea" data-area="areaCompanion" style="display: none">'
                        + '        <div class="layoutAreaTabs"></div>'
                        + '        <div class="layoutAreaContent"></div>'
                        + '    </div>'
                        + '    <div class="collabBlocker"></div>'
                        + '</div>';
    var domElement = _dvv.firstElementChild,


        slideArea                   = domElement.querySelector('.slideArea'),

        PlayerContainer             = domElement.querySelector('.playerContainer'),
        HypervideoContainer         = domElement.querySelector('.hypervideoContainer'),
        VideoContainer              = domElement.querySelector('.videoContainer'),
        Hypervideo                  = domElement.querySelector('.hypervideo'),
        CaptionContainer            = domElement.querySelector('.captionContainer'),

        AreaTopDetails              = domElement.querySelector('.areaTopDetails'),
        AreaTopContainer            = domElement.querySelector('.areaTopContainer'),

        AreaBottomDetails           = domElement.querySelector('.areaBottomDetails'),
        AreaBottomContainer         = domElement.querySelector('.areaBottomContainer'),

        AreaLeftContainer           = domElement.querySelector('.areaLeftContainer'),

        AreaRightContainer          = domElement.querySelector('.areaRightContainer'),

        // On a phone (the companion state) the companion area's views are all there is, laid out in the right area's place.
        AreaCompanionContainer      = FrameTrail.getState('companion') ? AreaRightContainer : domElement.querySelector('.areaCompanionContainer'),

        AreaCircularContainer       = domElement.querySelector('.areaCircularContainer'),
        CircularVideoBackdrop       = domElement.querySelector('.circularVideoBackdrop'),
        CircularProgress            = domElement.querySelector('.circularProgress'),

        AnnotationTimeline          = domElement.querySelector('.annotationTimeline'),

        OverlayTimeline             = domElement.querySelector('.overlayTimeline'),
        OverlayContainer            = domElement.querySelector('.overlayContainer'),

        ChapterTimeline             = domElement.querySelector('.chapterTimeline'),

        TranscriptTimeline          = domElement.querySelector('.transcriptTimeline'),

        Controls                    = domElement.querySelector('.controls'),
        ControlMenuBackdrop         = domElement.querySelector('.controlMenuBackdrop'),
        SharingWidget               = domElement.querySelector('.sharingWidget'),
        PairingButton               = domElement.querySelector('.pairingButton'),
        InfoAreaRight               = domElement.querySelector('.infoAreaRight'),
        EditingOptions              = domElement.querySelector('.editingOptions'),
        EditingList                 = domElement.querySelector('.editingList'),
        OtherUsersContainer         = domElement.querySelector('.otherUsersContainer'),
        HypervideoLayoutContainer   = domElement.querySelector('.hypervideoLayoutContainer'),


        CurrentTime                 = domElement.querySelector('.currentTime'),
        TotalDuration               = domElement.querySelector('.totalDuration'),
        CurrentTimeFull             = domElement.querySelector('.currentTimeFull'),
        TotalDurationFull           = domElement.querySelector('.totalDurationFull'),
        PlayButton                  = domElement.querySelector('.playButton'),
        VideoStartOverlay           = domElement.querySelector('.videoStartOverlay'),
        PlaybackIndicator           = domElement.querySelector('.playbackIndicator'),
        VolumeButton                = domElement.querySelector('.volumeButton'),
        FullscreenButton            = domElement.querySelector('.fullscreenButton'),

        PlayerProgress              = domElement.querySelector('.playerProgress'),

        Video                       = domElement.querySelector('.video'),

        EditPropertiesContainer     = domElement.querySelector('.editPropertiesContainer'),

        ExpandButton                = domElement.querySelector('.expandButton'),

        WorkingIndicator            = VideoContainer.querySelector('.workingIndicator'),

        shownDetails                = null;


    // Adopt existing <video> element when videoElement init option is set (Scenario A).
    // The element was created/owned by the page author; we move it into the player
    // structure and strip browser-native controls so FrameTrail controls take over.
    (function () {
        var _videoElOpt = FrameTrail.getState('videoElement');
        if (!_videoElOpt) { return; }

        var _existingEl = (typeof _videoElOpt === 'string')
            ? document.querySelector(_videoElOpt)
            : _videoElOpt;

        if (!_existingEl) { return; }

        _existingEl.removeAttribute('controls');
        _existingEl.setAttribute('playsinline', '');
        _existingEl.setAttribute('disablePictureInPicture', '');
        _existingEl.classList.add('video');

        // Replace the template <video> inside .hypervideo with the existing element.
        // jQuery's replaceWith moves the DOM node, so the element ends up inside
        // the player structure and is removed from its original position.
        Hypervideo.querySelector('video.video').replaceWith(_existingEl);

        // Point the Video reference at the adopted element
        Video = _existingEl;
    })();


    // Timer reference for the deferred layout correction in changeSlidePosition.
    // Kept here so resize handlers can cancel it before it fires with transitions on.
    var _pendingAdjust = null;

    // Retry handle for adjustHypervideo when VideoContainer has no height yet
    // (e.g. during edit-mode transition layout flux).
    var _pendingHypervideo = null;

    // The size of the video's container at the last fit (adjustHypervideo), and the observer that has the video fitted again when that size changes (followVideoContainer).
    var _fittedWidth            = null,
        _fittedHeight           = null,
        _videoContainerObserver = null;

    // The video gliding to a new place (glideVideo): whether one is about to start, the one that runs, and whether the viewer asked for less motion.
    var GLIDE_DURATION   = 200,
        _glidePending    = false,
        _glideAnimation  = null,
        _reducedMotion   = (window.matchMedia) ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    // The play / pause sign on the video (showPlaybackIndicator): the times it takes to come, to stay and to go, and its animation.
    var INDICATOR_IN             = 200,
        INDICATOR_HOLD           = 1200,
        INDICATOR_OUT            = 400,
        _indicatorAnimation      = null;

    // A resource preview on the video (previewBox): the share of the video as seen that it may take at most, and the size below which it is not shown on the video.
    var PREVIEW_SHARE      = 0.92,
        PREVIEW_MIN_WIDTH  = 480,
        PREVIEW_MIN_HEIGHT = 270;

    // When true, changeSlidePosition will NOT add the is-sliding class.
    // Used by leaveEditMode to prevent slide animations during the restore sequence,
    // which internally triggers FrameTrail.changeState('slidePosition', 'middle')
    // via toggleConfig_areaTopVisible / toggleConfig_areaBottomVisible — those calls arrive
    // with a real oldState and would otherwise trigger a CSS transition.
    var _suppressSlideAnimation = false;

    /**
     * Instantly freeze CSS transitions on the given elements by pinning transitionDuration to 0ms.
     * @method disableTransitions
     * @param {Array} elements
     */
    function disableTransitions(elements) {
        elements.forEach(function(el) {
            el.style.transitionDuration = '0ms';
            el.style.MozTransitionDuration = '0ms';
            el.style.webkitTransitionDuration = '0ms';
            el.style.OTransitionDuration = '0ms';
        });
    }

    /**
     * Restore transitions to whatever CSS specifies by clearing the inline override.
     * @method restoreTransitions
     * @param {Array} elements
     */
    function restoreTransitions(elements) {
        elements.forEach(function(el) {
            el.style.transitionDuration = '';
            el.style.MozTransitionDuration = '';
            el.style.webkitTransitionDuration = '';
            el.style.OTransitionDuration = '';
        });
    }

    // The hidden home of the companion area's views is not needed where they are shown (see AreaCompanionContainer).
    if (FrameTrail.getState('companion')) {
        domElement.querySelector('.areaCompanionContainer').remove();
    }

    // Sharing Widget: hide when running from file:// or with multiple instances
    if (window.location.protocol === 'file:' || window.FrameTrail.instances.length > 1) {
        SharingWidget.style.display = 'none';
    }

    SharingWidget.addEventListener('click', function() {
        if (window.FrameTrail.instances.length > 1) { return; }
        openShareDialog();
    });

    /**
     * I open Share / Embed: the link to the open hypervideo and the code that embeds it, both starting at a time
     * when "Start at" is on. The time is filled in with the playhead's, as the viewer sees it (from the clip's
     * start); the address takes it in absolute seconds (#t=, what RouteNavigation seeks to). In a library of
     * more than one hypervideo there is a link to the overview, too (the title bar's rule for its overview button,
     * Titlebar.updateViewModeVisibility(), without the exception for editing).
     *
     * @method openShareDialog
     * @private
     */
    function openShareDialog() {

        var RouteNavigation    = FrameTrail.module('RouteNavigation'),
            HypervideoModel    = FrameTrail.module('HypervideoModel'),
            FormBuilder        = FrameTrail.module('HypervideoFormBuilder'),
            hypervideoID       = (FrameTrail.getState('viewMode') == 'video') ? RouteNavigation.hypervideoID : null,
            pageURL            = window.location.href.split('#')[0].split('?')[0],
            offsetIn           = HypervideoModel.offsetIn || 0,
            duration           = HypervideoModel.duration || 0,
            playhead           = Math.floor(FrameTrail.module('HypervideoController').currentTime - offsetIn) || 0,
            lastSecond         = Math.floor(duration),
            startTime          = Math.max(0, lastSecond ? Math.min(playhead, lastSecond) : playhead),
            title              = (hypervideoID && HypervideoModel.hypervideoName) || document.title || 'FrameTrail',
            hasOverview        = Object.keys(FrameTrail.module('Database').hypervideos).length > 1;

        var _sdWrapper = document.createElement('div');
        _sdWrapper.innerHTML = '<div class="shareDialog">'
                        + '    <div class="checkboxRow shareStartRow">'
                        + '        <label class="switch"><input type="checkbox" id="shareStartAt"><span class="slider round"></span></label>'
                        + '        <label for="shareStartAt">'+ labels['ShareStartAt'] +'</label>'
                        + '        <input type="time" class="shareStartTime" step="1" min="00:00:00"'+ (lastSecond ? ' max="'+ FormBuilder.secondsToTimeString(lastSecond) +'"' : '') +' aria-label="'+ labels['ShareStartAt'] +'"/>'
                        + '    </div>'
                        + '    <label for="shareLink">'+ labels['ShareLink'] +'</label>'
                        + '    <div class="shareField">'
                        + '        <input type="text" id="shareLink" readonly/>'
                        + '        <button type="button" class="shareCopyButton">'+ labels['GenericCopy'] +'</button>'
                        + '    </div>'
                        + '    <label for="shareEmbedCode">'+ labels['ShareEmbedCode'] +'</label>'
                        + '    <div class="shareField">'
                        + '        <textarea id="shareEmbedCode" readonly></textarea>'
                        + '        <button type="button" class="shareCopyButton">'+ labels['GenericCopy'] +'</button>'
                        + '    </div>'
                        + (hasOverview
                            ? '    <label for="shareOverviewLink">'+ labels['ShareOverviewLink'] +'</label>'
                            + '    <div class="shareField">'
                            + '        <input type="text" id="shareOverviewLink" readonly value="'+ FrameTrailMarkup.escapeAttribute(pageURL + '#overview') +'"/>'
                            + '        <button type="button" class="shareCopyButton">'+ labels['GenericCopy'] +'</button>'
                            + '    </div>'
                            : '')
                        + '</div>';
        var shareDialog = _sdWrapper.firstElementChild,
            startSwitch = shareDialog.querySelector('#shareStartAt'),
            timeField   = shareDialog.querySelector('.shareStartTime'),
            linkField   = shareDialog.querySelector('#shareLink'),
            embedField  = shareDialog.querySelector('#shareEmbedCode'),
            copyButtons = shareDialog.querySelectorAll('.shareCopyButton');

        timeField.value = FormBuilder.secondsToTimeString(startTime);

        function update() {
            var hash = hypervideoID ? 'hypervideo=' + hypervideoID : '';
            if (hypervideoID && startSwitch.checked && startTime > 0) {
                hash += '&t=' + parseFloat((offsetIn + startTime).toFixed(3));
            }
            var url = pageURL + '#' + hash;
            linkField.value = url;
            // The embed code is HTML shown as text (its attributes escaped for the code). The size attributes are
            // for hosts that strip the style; the style makes it as wide as its column. allow: FrameTrail's own
            // fullscreen and copy buttons, and what the videos and embeds it plays in frames of their own need
            // (a permission a frame does not have, a frame inside it cannot have either).
            embedField.value = '<iframe src="'+ FrameTrailMarkup.escapeAttribute(url) +'"'
                + ' title="'+ FrameTrailMarkup.escapeAttribute(title) +'"'
                + ' width="800" height="600" style="width: 100%; height: auto; aspect-ratio: 4 / 3; border: 0;"'
                + ' allow="autoplay; fullscreen; encrypted-media; clipboard-write" allowfullscreen loading="lazy"></iframe>';
            copyButtons.forEach(function(button) { button.textContent = labels['GenericCopy']; });
        }

        // The time input of an empty video's duration (HH:MM:SS). A changed time counts at once and switches
        // "Start at" on; one past the end is the end, and a field left incomplete gets the last time back.
        timeField.addEventListener('input', function() {
            if (!timeField.value) { return; }
            var seconds = FormBuilder.timeStringToSeconds(timeField.value);
            startTime = lastSecond ? Math.min(seconds, lastSecond) : seconds;
            startSwitch.checked = true;
            update();
        });
        timeField.addEventListener('change', function() {
            timeField.value = FormBuilder.secondsToTimeString(startTime);
        });
        startSwitch.addEventListener('change', update);

        shareDialog.querySelectorAll('.shareField').forEach(function(row) {
            var field  = row.querySelector('input, textarea'),
                button = row.querySelector('.shareCopyButton');
            field.addEventListener('click', function() {
                this.focus();
                this.select();
            });
            button.addEventListener('click', function() {
                copyShareText(field, function() { button.textContent = labels['GenericCopied']; });
            });
        });

        update();

        var shareDialogCtrl = Dialog({
            title:     labels['GenericShareEmbed'],
            icon:      'icon-share',
            content:   shareDialog,
            inheritTheme: SharingWidget,
            classes:   'playerDialog',
            modal:     true,
            resizable: false,
            width:     500,
            height:    "auto",
            close: function() {
                shareDialogCtrl.destroy();
            }
        });

    }

    /**
     * I copy a field's text to the clipboard (in a secure context through the Clipboard API, else as the selection).
     *
     * @method copyShareText
     * @param {HTMLInputElement|HTMLTextAreaElement} field
     * @param {Function} done
     * @private
     */
    function copyShareText(field, done) {
        field.focus();
        field.select();
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(field.value).then(done, function() {
                if (document.execCommand('copy')) { done(); }
            });
        } else if (document.execCommand('copy')) {
            done();
        }
    }

    PairingButton.addEventListener('click', function() {
        FrameTrail.module('PairingDialog').open(PairingButton);
    });

    /**
     * I show the pairing button (docs/PAIRING.md) where it belongs: in the video view of a computer (not a phone
     * or tablet), when the instance has a pairing broker and wants the button (config.pairingButtonVisible), and
     * not on a phone's own player. In edit mode only while a phone is paired, so the connections can be seen and
     * ended. Marked active while one is.
     *
     * @method updatePairingButton
     */
    function updatePairingButton() {

        var config  = FrameTrail.module('Database').config || {},
            pairing = FrameTrail.getState('pairing') || {},
            paired  = (pairing.connected || 0) > 0,
            show    = FrameTrail.getState('viewMode') === 'video'
                   && !FrameTrail.isTouchPrimary()
                   && config.pairingButtonVisible === true
                   && !!String(config.pairingBrokerURL || '').trim()
                   && !FrameTrail.getState('companion')
                   && !!FrameTrail.module('PairingDialog')
                   && (!FrameTrail.getState('editMode') || paired);

        PairingButton.style.display = show ? '' : 'none';
        PairingButton.classList.toggle('active', paired);

    }

    ExpandButton.addEventListener('click', function() {
        showDetails(false);
    });

    InfoAreaRight.addEventListener('click', function(e) {
        var tab = e.target.closest('.infoAreaRightTab');
        if (!tab) return;
        var tabName = tab.dataset.tab;
        switchInfoTab(tabName);
    });

    /**
     * I switch the active tab in the infoAreaRight panel. The list of annotations ('list') is a tab of the
     * annotations edit mode only: elsewhere I show 'add' for it.
     * @method switchInfoTab
     * @param {String} tabName - 'list', 'add' or 'properties'
     */
    function switchInfoTab(tabName) {

        if (tabName === 'list' && InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="list"]').style.display === 'none') {
            tabName = 'add';
        }

        InfoAreaRight.querySelectorAll('.infoAreaRightTab').forEach(function(el) { el.classList.remove('active'); });
        InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="'+ tabName +'"]').classList.add('active');
        InfoAreaRight.querySelectorAll('.infoAreaRightTabContent').forEach(function(el) { el.classList.remove('active'); });
        InfoAreaRight.querySelector('.infoAreaRightTabContent[data-tab="'+ tabName +'"]').classList.add('active');
        var _tabs = EditingOptions.querySelector('.ui-tabs');
        if (_tabs) { FTTabs(_tabs, 'refresh'); } // Phase 2 bridge

        // Show/hide properties tab button based on whether properties content is active
        var propertiesTab = InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="properties"]');
        if (tabName === 'properties') {
            propertiesTab.style.visibility = '';
            // Controls rendered while their tab was not shown had no size to measure
            var cm6Wrapper = EditPropertiesContainer.querySelector('.cm6-wrapper');
            if (cm6Wrapper && cm6Wrapper._cm6view) { cm6Wrapper._cm6view.requestMeasure(); }
        } else {
            propertiesTab.style.visibility = EditPropertiesContainer.classList.contains('active') ? '' : 'hidden';
        }

        // The annotations editor ends what belongs to a tab that is left (choosing what to add), and shows the
        // selected annotation's row when its list comes back
        var AnnotationsController = FrameTrail.module('AnnotationsController');
        if (AnnotationsController && AnnotationsController.infoTabChanged) {
            AnnotationsController.infoTabChanged(tabName);
        }

    }

    /**
     * I return the name of the tab shown in the infoAreaRight panel.
     * @method getInfoTab
     * @return {String} 'list', 'add' or 'properties'
     */
    function getInfoTab() {
        var tab = InfoAreaRight.querySelector('.infoAreaRightTab.active');
        return tab ? tab.dataset.tab : 'add';
    }

    /**
     * I leave the properties tab when it is the one shown (its item was deselected): for the list of annotations
     * in the annotations edit mode, for 'add' elsewhere. Another tab stays as it is, and the properties tab's
     * button goes with the properties.
     * @method closePropertiesTab
     */
    function closePropertiesTab() {
        var shown = getInfoTab();
        switchInfoTab(shown === 'properties' ? 'list' : shown);
    }

    var layoutAreasButton = Controls.querySelector('.layoutAreasButton');
    var layoutAreasPanel   = layoutAreasButton.querySelector('.layoutAreasPanel'),
        layoutAreasDiagramEl = layoutAreasPanel.querySelector('.layoutAreasDiagram');
    layoutAreasButton.style.display = 'none';

    layoutAreasButton.addEventListener('click', function(evt) {
        evt.stopPropagation();

        if (openMenu !== layoutAreasPanel) {
            updateLayoutAreasPanel();
        }
        if (toggleControlMenu(layoutAreasPanel)) {
            fitControlMenu(layoutAreasPanel, layoutAreasButton, true);
        }

    });

    layoutAreasPanel.addEventListener('click', function(evt) {
        evt.stopPropagation();
    });

    // The areas that can be opened and closed, by the names scripts and the Edit API use
    var layoutAreaContainers = {
            top:      AreaTopContainer,
            bottom:   AreaBottomContainer,
            left:     AreaLeftContainer,
            right:    AreaRightContainer,
            circular: AreaCircularContainer
        },
        layoutAreasDiagram    = null,
        layoutAreaAdjustTimer = null;

    // The layout areas as the player has them, with their views (ViewLayout.renderLayoutDiagram): a click on an area
    // opens or closes it. The ring around the video is toggled on its band.
    function updateLayoutAreasPanel() {

        var diagram = FrameTrail.module('ViewLayout').renderLayoutDiagram({ unused: 'hide', live: true });

        Object.keys(diagram.areas).forEach(function(name) {
            var areaEl = diagram.areas[name];

            areaEl.classList.toggle('active', !layoutAreaContainers[name].classList.contains('closed'));
            areaEl.addEventListener('click', function() {
                setLayoutAreaOpen(name);
            });
        });

        layoutAreasDiagram = diagram.areas;
        layoutAreasDiagramEl.replaceChildren(diagram.element);

    }

    /**
     * I open or close a layout area. The layout areas panel, the arrow in an area's tabs and event
     * code (hypervideo.openLayoutArea() and its siblings on the HypervideoController) all come here.
     *
     * Nothing happens (and false comes back)
     * * for an area without views, and for one that already is as asked: an overlay's onStart runs on
     *   every activation, and the slide position's reset below would close open details each time;
     * * in the editing modes other than Preview: the areas are hidden there, and a change made
     *   unseen would show up in the player afterwards;
     * * on a phone, which has no areas to open.
     *
     * An area that is open only while an annotation is active (a collection view's openWhenActive, see ViewLayout.updateAreaOpening) comes here too, as automatic. What is done here by hand or by event code stays until that area's annotations want something else.
     *
     * @method setLayoutAreaOpen
     * @param {String} name top, bottom, left, right or circular (areaTop … as well)
     * @param {Boolean} [open] true opens, false closes, missing toggles
     * @param {Boolean} [automatic] the area's annotations ask, not the viewer or event code
     * @return {Boolean} whether the area changed
     */
    function setLayoutAreaOpen(name, open, automatic) {

        var key       = String(name || '').replace(/^area/i, '').toLowerCase(),
            container = Object.prototype.hasOwnProperty.call(layoutAreaContainers, key) ? layoutAreaContainers[key] : null,
            editMode  = FrameTrail.getState('editMode');

        if (!container || FrameTrail.getState('companion')) { return false; }
        if (editMode && editMode !== 'preview') { return false; }
        if (!FrameTrail.getState('hv_config_area' + key.charAt(0).toUpperCase() + key.slice(1) + 'Visible')) { return false; }

        var isOpen = !container.classList.contains('closed');

        open = (open === undefined || open === null) ? !isOpen : !!open;
        if (open === isOpen) { return false; }

        // The ring comes or goes in one step, and the video with it: it glides
        if (key === 'circular') {
            glideVideo();
        }

        container.classList.toggle('closed', !open);

        // An area that opens for its annotations leaves details alone that the viewer has slid open
        if (key !== 'circular' && !(automatic && FrameTrail.getState('slidePosition') !== 'middle')) {
            FrameTrail.changeState('slidePosition', 'middle');
        }

        if (layoutAreasDiagram && layoutAreasDiagram[key] && layoutAreasPanel.classList.contains('active')) {
            layoutAreasDiagram[key].classList.toggle('active', open);
        }

        // The ring has no transition to wait for: the video takes or gives its room at once
        if (key === 'circular') {
            adjustHypervideo();
        }

        // The video follows the area's transition by itself (followVideoContainer). Once more when it is over, however many areas an action opens and closes: a net for a browser without ResizeObserver, and for an area whose change leaves the video's container as it is
        window.clearTimeout(layoutAreaAdjustTimer);
        layoutAreaAdjustTimer = window.setTimeout(function() { adjustHypervideo(); }, 250);

        return true;

    }

    function updateLayoutAreasButtonVisibility() {
        var hasAny = FrameTrail.getState('hv_config_areaTopVisible')
                  || FrameTrail.getState('hv_config_areaBottomVisible')
                  || FrameTrail.getState('hv_config_areaLeftVisible')
                  || FrameTrail.getState('hv_config_areaRightVisible')
                  || FrameTrail.getState('hv_config_areaCircularVisible');
        layoutAreasButton.style.display = hasAny ? '' : 'none';
    }

    var captionsButton = Controls.querySelector('.captionsButton');
    var captionContainer = captionsButton.querySelector('.captionSelectContainer');

    captionsButton.addEventListener('click', function(evt) {
        evt.stopPropagation();

        if (toggleControlMenu(captionContainer)) {
            fitControlMenu(captionContainer, captionsButton, true);
        }

    });

    captionContainer.addEventListener('click', function(evt) {
        evt.stopPropagation();
    });

    var chapterButton = Controls.querySelector('.chapterButton');
    var chapterContainer = chapterButton.querySelector('.chapterSelectContainer');

    chapterButton.addEventListener('click', function(evt) {

        // A chapter is chosen (its row seeks): the menu has done its work
        if (evt.target.closest('.chapterSelectContainer')) {
            if (evt.target.closest('.chapterSelect')) {
                closeControlMenus();
            }
            return;
        }

        evt.stopPropagation();

        if (toggleControlMenu(chapterContainer)) {
            fitControlMenu(chapterContainer, chapterButton, false);
        }

    });

    // The menu of the control bar that is open (chapters, captions or layout areas), or null
    var openMenu = null;

    /**
     * I open a menu of the control bar (chapters, captions, layout areas), or close it when it is the one open. One is
     * open at a time. While it is, the rest of the player is dimmed behind the control bar, as behind a dialog
     * (.controlMenuOpen on the player container: its stylesheet shows .controlMenuBackdrop), and a click or tap outside
     * the menu, Escape (InteractionController), leaving the video view and entering an edit mode close it. A click on
     * the backdrop does nothing else.
     *
     * Nothing else of the control bar is touched: .active on its buttons is state (fullscreen, muted, captions shown,
     * phones paired), and clearing it showed the wrong icons.
     *
     * @method toggleControlMenu
     * @private
     * @param {HTMLElement} menu
     * @return {Boolean} whether it opened
     */
    function toggleControlMenu(menu) {

        var wasOpen = (openMenu === menu);

        closeControlMenus();

        if (wasOpen) { return false; }

        menu.classList.add('active');
        openMenu = menu;
        PlayerContainer.classList.add('controlMenuOpen');
        document.addEventListener('click', closeOnClickOutside);

        return true;

    }

    /**
     * I close the open menu of the control bar.
     *
     * @method closeControlMenus
     * @return {Boolean} whether a menu was open
     */
    function closeControlMenus() {

        if (!openMenu) { return false; }

        openMenu.classList.remove('active');
        openMenu = null;
        PlayerContainer.classList.remove('controlMenuOpen');
        document.removeEventListener('click', closeOnClickOutside);

        // The controls stayed while the menu was open (toggleUserActive): they hide now if the viewer is inactive
        if (FrameTrail.getState('userActive') === false) {
            toggleUserActive(false);
        }

        return true;

    }

    function closeOnClickOutside(evt) {
        if (openMenu && openMenu.contains(evt.target)) { return; }
        closeControlMenus();
    }

    ControlMenuBackdrop.addEventListener('click', function(evt) {
        evt.stopPropagation();
        closeControlMenus();
    });

    /**
     * I fit a menu of the control bar that has just opened into the player: how high and wide it may grow
     * (`--menu-room-y`, `--menu-room-x`, read by its stylesheet) is the room between its button and the top of the
     * player, and between the button and the player's far side; then the row that is chosen (the current chapter, the
     * shown language) is scrolled to the middle of its list.
     *
     * @method fitControlMenu
     * @private
     * @param {HTMLElement} menu
     * @param {HTMLElement} button
     * @param {Boolean} fromRight  The menu is aligned to the right of its button and grows to the left
     */
    function fitControlMenu(menu, button, fromRight) {

        var area   = domElement.getBoundingClientRect(),
            anchor = button.getBoundingClientRect();

        menu.style.setProperty('--menu-room-y', Math.max(120, Math.floor(anchor.top - area.top - 24)) + 'px');
        menu.style.setProperty('--menu-room-x', Math.max(160, Math.floor((fromRight ? anchor.right - area.left : area.right - anchor.left) - 16)) + 'px');

        var list   = menu.querySelector('.ft-menu-list'),
            chosen = list && list.querySelector('.ft-menu-item.current, .ft-menu-item.active');

        if (list) {
            list.scrollTop = chosen ? chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2 : 0;
        }

    }

    Controls.querySelector('.captionSelect.none').addEventListener('click', function() {
        FrameTrail.changeState('hv_config_captionsVisible', false);
    });

    // The button shows the "muted" state, which outlives a change of hypervideo (this view is made again for each).
    VolumeButton.classList.toggle('active', !!FrameTrail.getState('muted'));

    VolumeButton.addEventListener('click', function() {

        FrameTrail.module('HypervideoController').muted = !FrameTrail.getState('muted');

    });

    AreaTopContainer.addEventListener('click', function(evt) {

        //

    });

    AreaBottomContainer.addEventListener('click', function(evt) {

        if ( FrameTrail.module('AnnotationsController').openedAnnotation && evt.target.classList.contains('areaBottomContainer') ) {
            FrameTrail.module('AnnotationsController').openedAnnotation = null;
        }

    });

    Controls.querySelector('.fullscreenButton').addEventListener('click', toggleNativeFullscreenState);


    /**
     * I am called from {{#crossLink "Interface/create:method"}}Interface/create(){{/crossLink}}.
     * I update my local state from the global state variables and append my elements in the DOM tree.
     * @method create
     */
    function create() {
        
        document.querySelector(FrameTrail.getState('target')).querySelector('.mainContainer').appendChild(domElement);

        if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
            fixGoddamnSafariBug();
        };

        if (FrameTrail.getState('hv_config_clipTimeVisible')) {
            Controls.querySelector('.timeDisplayFull').style.display = 'block';
        }

        toggleViewMode(FrameTrail.getState('viewMode'));

        attachSnapSuppressionListeners();

        toggleConfig_captionsVisible(FrameTrail.getState('hv_config_captionsVisible'));

        FrameTrail.changeState('hv_config_overlaysVisible', true);

        changeSlidePosition('middle');

        updatePairingButton();

        followVideoContainer();

    }


    /**
     * I say whether a resource preview opened from the player (a collection view, an overlay's code: openPreview(…, { onVideo: true })) belongs to the video: in the video view, not in the editing modes other than Preview, not on a phone. Such a preview pauses the video while it is open, wherever it is shown (on the video where previewBox() has room, else in the middle of the window).
     *
     * @method previewFromPlayer
     * @return {Boolean}
     */
    function previewFromPlayer() {

        var editMode = FrameTrail.getState('editMode');

        return !FrameTrail.getState('companion') && FrameTrail.getState('viewMode') == 'video' && !(editMode && editMode != 'preview');

    }


    /**
     * I say where a resource preview opened from the player is shown: centred on the video, at its own size (maxWidth × maxHeight, the size of the preview dialog everywhere else) where the video is larger, and made smaller to stay inside the video, with a little of it showing around, where the video is smaller. Never larger than its own size: a large video does not make a large preview. The one rule for it: Resource.openPreview() asks me at opening and while the preview is open.
     *
     * Nothing (null) where the preview does not belong to the video (previewFromPlayer()), and where the video is too small for a preview on it (a narrow player, a small block inside the ring): the preview is then the dialog in the middle of the window.
     *
     * @method previewBox
     * @param {Number} maxWidth
     * @param {Number} maxHeight
     * @return {Object|null} { left, top, width, height } in pixels of the viewport
     */
    function previewBox(maxWidth, maxHeight) {

        if (!previewFromPlayer()) { return null; }

        // The video as seen: what the container shows of it (videoFit: cover reaches beyond it), inside the window.
        var video  = Hypervideo.getBoundingClientRect(),
            room   = VideoContainer.getBoundingClientRect(),
            left   = Math.max(video.left, room.left, 0),
            top    = Math.max(video.top, room.top, 0),
            right  = Math.min(video.right, room.right, document.documentElement.clientWidth),
            bottom = Math.min(video.bottom, room.bottom, document.documentElement.clientHeight),
            width  = Math.min(maxWidth, (right - left) * PREVIEW_SHARE),
            height = Math.min(maxHeight, (bottom - top) * PREVIEW_SHARE);

        if (width < PREVIEW_MIN_WIDTH || height < PREVIEW_MIN_HEIGHT) { return null; }

        return {
            left:   Math.round((left + right - width) / 2),
            top:    Math.round((top + bottom - height) / 2),
            width:  Math.round(width),
            height: Math.round(height)
        };

    }


    /**
     * I keep the video fitted to its container. Much of what changes the room the video has takes several frames: a layout area that opens or closes (its CSS transition), the sidebar and an extension's side panel sliding in, the areas easing to a new window size. I have the video fitted again in every frame that shows the container at another size, so the video moves with it. Before, the video kept its old size until a timer adjusted it when the transition was over, and jumped.
     *
     * A ResizeObserver reports after the layout of a frame and before it is painted, so no frame shows the video at a stale size. What I fit does not change the container's size, so nothing loops.
     *
     * @method followVideoContainer
     */
    function followVideoContainer() {

        if (_videoContainerObserver || typeof ResizeObserver === 'undefined' || FrameTrail.getState('companion')) { return; }

        _videoContainerObserver = new ResizeObserver(function(entries, observer) {

            // A hypervideo that was left: its view is gone, a new one has its own observer
            if (!VideoContainer.isConnected) {
                observer.disconnect();
                return;
            }

            // Not before the first fit, not while the video view is hidden, and only for a change
            if (_fittedWidth === null || FrameTrail.getState('viewMode') != 'video') { return; }
            if (VideoContainer.offsetWidth === _fittedWidth && VideoContainer.offsetHeight === _fittedHeight) { return; }

            // The ring is laid out in whole cells: while its container moves, it can change to another arrangement in one step, and the video's block with it (more than the container moved). When that happens while the video glides (editing stops: the ring comes back and the sidebar slides away), the glide goes on to the new block instead of jumping in its middle. Without a glide the video follows as it is: a window that is dragged must not start one.
            var shown    = (_glideAnimation && VideoContainer.classList.contains('hasCircularArea')) ? Hypervideo.getBoundingClientRect() : null,
                widthWas = Hypervideo.offsetWidth,
                moved    = Math.abs(VideoContainer.offsetWidth - _fittedWidth) + Math.abs(VideoContainer.offsetHeight - _fittedHeight);

            adjustHypervideo(false, true);

            if (shown && Math.abs(Hypervideo.offsetWidth - widthWas) > moved + 16) {
                glideVideo(shown);
            }

        });

        _videoContainerObserver.observe(VideoContainer);

    }


    /**
     * I let the video glide to where a change of the layout is about to put it. Some changes move the video in one step: another edit mode (the areas go, the edit panel and the timelines come), the ring appearing or going, details opening or closing. Call me right before such a change.
     *
     * I note where the video is shown now. When the change is done (after the code that is running, before anything is painted), I look where the video is laid out and show it at its old place, from where it moves to the new one in 200 ms. It is a transform on .hypervideo that plays over the finished layout: the layout is the new one from the first frame on, the fit is not touched, and the panels that came lie over what is outside the video's container. A change that takes several frames itself (a layout area, the sidebar) needs no glide: there the video follows its container, see followVideoContainer.
     *
     * Not for viewers who asked for less motion, not on a phone, not while the video view is hidden.
     *
     * @method glideVideo
     * @param {DOMRect} [shown] where the video was shown before a change that is already made (Hypervideo.getBoundingClientRect() taken then)
     */
    function glideVideo(shown) {

        if (_glidePending || typeof Hypervideo.animate !== 'function' || !VideoContainer.isConnected || document.hidden
            || FrameTrail.getState('companion') || FrameTrail.getState('viewMode') != 'video'
            || (_reducedMotion && _reducedMotion.matches)) { return; }

        // Where it is seen now: with the transform of a glide that still runs, so that the next one goes on from there
        var from = shown || Hypervideo.getBoundingClientRect();

        if (from.width < 1 || from.height < 1) { return; }

        _glidePending = true;

        Promise.resolve().then(function() {

            _glidePending = false;

            if (_glideAnimation) {
                _glideAnimation.cancel();
                _glideAnimation = null;
            }

            if (!VideoContainer.isConnected || FrameTrail.getState('viewMode') != 'video') { return; }

            var to = Hypervideo.getBoundingClientRect();

            if (to.width < 1 || to.height < 1) { return; }

            var moveX  = (from.left + from.width / 2) - (to.left + to.width / 2),
                moveY  = (from.top + from.height / 2) - (to.top + to.height / 2),
                scaleX = from.width / to.width,
                scaleY = from.height / to.height;

            if (Math.abs(moveX) < 1 && Math.abs(moveY) < 1 && Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1) { return; }

            // .hypervideo is centred by translate(-50%, -50%) in its stylesheet: the glide comes on top of that
            var animation = Hypervideo.animate([
                { transform: 'translate(-50%, -50%) translate(' + moveX + 'px, ' + moveY + 'px) scale(' + scaleX + ', ' + scaleY + ')' },
                { transform: 'translate(-50%, -50%)' }
            ], { duration: GLIDE_DURATION, easing: 'ease' });

            _glideAnimation = animation;
            animation.onfinish = animation.oncancel = function() {
                if (_glideAnimation === animation) { _glideAnimation = null; }
            };

        });

    }

    function fixGoddamnSafariBug() {

        var _t = document.querySelector(FrameTrail.getState('target'));
        ['.sidebar', '.mainContainer', '.viewVideo', '.slideArea'].forEach(function(sel) {
            var el = _t.querySelector(sel);
            if (!el) return;
            el.style.transitionDuration = '0ms';
            el.style.MozTransitionDuration = '0ms';
            el.style.webkitTransitionDuration = '0ms';
            el.style.OTransitionDuration = '0ms';
        });

        window.setTimeout(function() {

            slidePositionDown();
            showDetails(false);

            //alert('Safari tests are still ongoing. To avoid problems, please switch to any other browser for now.');

            /*
            window.setTimeout(function() {
                slideArea.css({
                    'transition-duration': '',
                    '-moz-transition-duration': '',
                    '-webkit-transition-duration': '',
                    '-o-transition-duration': ''
                });
            }, 300);
            */

        }, 6000);
    }

    /**
     * I am called when the global state "sidebarOpen" changes.
     * @method toggleSidebarOpen
     * @param {Boolean} opened
     */
    function toggleSidebarOpen(opened) {

        adjustHypervideo(true);

    };


    /**
     * I am called when the global state "viewSize" changes (which it does after a window resize,
     * and one time during app start, after all create methods of interface modules have been called).
     * @method changeViewSize
     * @param {Array} arrayWidthAndHeight
     */
    function changeViewSize(arrayWidthAndHeight) {

        // Cancel any pending deferred layout correction from changeSlidePosition —
        // it would fire with transitions active and cause a wobble mid-resize.
        clearTimeout(_pendingAdjust);
        _pendingAdjust = null;

        // Disable the slideArea margin-top transition for the duration of this resize
        // by ensuring the is-sliding class is absent (CSS drives the transition).
        slideArea.classList.remove('is-sliding');

        adjustLayout();
        adjustHypervideo();

    };


    /**
     * I react to changes in the global state viewSizeChanged.
     * The state changes after a window resize event
     * and is meant to be used for performance-heavy operations.
     *
     * @method onViewSizeChanged
     * @private
     */
    function onViewSizeChanged() {

        // Same as changeViewSize: cancel deferred slide adjustments and ensure
        // no margin-top transition fires during the post-resize recalculation.
        clearTimeout(_pendingAdjust);
        _pendingAdjust = null;
        slideArea.classList.remove('is-sliding');

        adjustLayout();
        adjustHypervideo();
        FrameTrail.module('ViewLayout').adjustContentViewLayout();

        domElement.querySelectorAll('.resourceDetail[data-type="location"]').forEach(function(el) {
            if (el._leafletMap) {
                el._leafletMap.invalidateSize();
            }
        });

        var editMode = FrameTrail.getState('editMode');
        if ((editMode == 'overlays' || editMode == 'annotations')) {
            var _tabs = EditPropertiesContainer.querySelector('.ui-tabs');
            if (_tabs) { FTTabs(_tabs, 'refresh'); } // Phase 2 bridge
        }

    };



    /**
     * I am a central method of the ViewVideo. I rearrange all my child elements.
     * Their position is defined by the global state "editMode" and by the various
     * "hv_config_[...]" states, as well as the current width and height of the display area.
     *
     * I am called from many places, whenever one of the defining variables (see above) changes.
     *
     * @method adjustLayout
     */
    function adjustLayout() {

        var mainContainer = document.querySelector(FrameTrail.getState('target') + ' .mainContainer');
        if (!mainContainer || FrameTrail.getState('companion')) { return; }

        var editMode            = FrameTrail.getState('editMode'),
            inEditMode          = (editMode != false && editMode != 'preview' && editMode != 'layout'),
            playerMargin        = parseInt(getComputedStyle(PlayerContainer).marginTop),
            editBorder          = (editMode != false) ? 20 : 0,
            slidePosition       = (editMode == 'layout') ? 'middle' : FrameTrail.getState('slidePosition'),

            areaTopVisible      = ( inEditMode ? false : FrameTrail.getState('hv_config_areaTopVisible') ),
            areaBottomVisible   = ( inEditMode ? false : FrameTrail.getState('hv_config_areaBottomVisible') ),
            areaLeftVisible     = ( inEditMode ? false : FrameTrail.getState('hv_config_areaLeftVisible') ),
            areaRightVisible    = ( inEditMode ? false : FrameTrail.getState('hv_config_areaRightVisible') );

        // Details opened in the top or bottom area (slidePosition, only with config.openAnnotations 'dynamic') lie
        // between their area and the video: the slide area moves up so that they are in view, and the video makes room.
        if ( slidePosition == 'top' ) {

            slideArea.style.marginTop = (
                - (inEditMode ? playerMargin : 0)
            ) + 'px';
            slideArea.style.minHeight = (
                mainContainer.offsetHeight
                + (areaBottomVisible ? AreaBottomDetails.offsetHeight + AreaBottomContainer.offsetHeight : 0)
                + playerMargin
                - editBorder
            ) + 'px';

        } else if ( slidePosition == 'bottom' ) {

            slideArea.style.marginTop = (
                - (areaTopVisible ? AreaTopDetails.offsetHeight + AreaTopContainer.offsetHeight : 0)
                - playerMargin
            ) + 'px';
            slideArea.style.minHeight = (
                mainContainer.offsetHeight
                + (areaTopVisible ? AreaTopDetails.offsetHeight + AreaTopContainer.offsetHeight : 0)
                - editBorder
            ) + 'px';

        } else {

            var topMargin = areaTopVisible ? AreaTopDetails.offsetHeight : playerMargin;

            slideArea.style.marginTop = - topMargin + 'px';
            slideArea.style.minHeight = (
                mainContainer.offsetHeight
                + (areaTopVisible ? AreaTopDetails.offsetHeight : playerMargin)
                + (areaBottomVisible ? AreaBottomDetails.offsetHeight : playerMargin)
                - editBorder
            ) + 'px';

        }

        if ( editMode != false && editMode != 'preview' ) {
            slideArea.style.minHeight = '';
            PlayerContainer.style.marginBottom = '0';
            var _tabs2 = EditingOptions.querySelector('.ui-tabs');
            if (_tabs2) { FTTabs(_tabs2, 'refresh'); } // Phase 2 bridge
        } else {
            PlayerContainer.style.marginBottom = '';
        }


    };



    // The progress bar around the video while the ring is shown: along the inner edge of the video's block,
    // clockwise from its bottom-left corner, as the ring's slots run (FrameTrailRingLayout.progressTrack). Its
    // line is an open path: Firefox draws a closed four-sided path as a rectangle, whose dashes start at its
    // top-left corner.
    var CIRCULAR_PROGRESS_THICKNESS = 2,
        circularProgressLength      = 0,
        circularProgressFraction    = 0;

    /**
     * I place the progress bar around the video for a ring (ViewLayout.circularGeometry, mode 'ring'), or hide
     * it (null: no ring, or the strip).
     *
     * @method placeCircularProgress
     * @param {Object|null} ring
     */
    function placeCircularProgress(ring) {

        CircularProgress.classList.toggle('active', !!ring);
        if (!ring) { return; }

        var thickness = CIRCULAR_PROGRESS_THICKNESS,
            track     = window.FrameTrailRingLayout.progressTrack(ring.box, thickness),
            pad       = thickness / 2,
            // The last side runs on by half the thickness, to fill the corner where the bar starts.
            path      = 'M ' + pad + ' ' + (pad + track.h) + ' V ' + pad + ' H ' + (pad + track.w) + ' V ' + (pad + track.h) + ' H ' + (pad - thickness / 2);

        circularProgressLength = 2 * (track.w + track.h) + thickness / 2;
        CircularProgress.style.left   = (track.x - pad) + 'px';
        CircularProgress.style.top    = (track.y - pad) + 'px';
        CircularProgress.style.width  = (track.w + 2 * pad) + 'px';
        CircularProgress.style.height = (track.h + 2 * pad) + 'px';
        CircularProgress.querySelectorAll('path').forEach(function(element) {
            element.setAttribute('d', path);
            element.style.strokeWidth = thickness + 'px';
        });
        CircularProgress.querySelector('.circularProgressRange').style.strokeDasharray = circularProgressLength + 'px ' + circularProgressLength + 'px';
        updateCircularProgress(circularProgressFraction);

    }

    /**
     * I fill the progress bar around the video up to a fraction of the video's time (0 to 1). Called with the
     * progress bar below the video (HypervideoController.updateProgressBar).
     *
     * @method updateCircularProgress
     * @param {Number} fraction
     */
    function updateCircularProgress(fraction) {
        circularProgressFraction = Math.max(0, Math.min(1, fraction || 0));
        CircularProgress.querySelector('.circularProgressRange').style.strokeDashoffset = (circularProgressLength * (1 - circularProgressFraction)) + 'px';
    }


    /**
     * I re-adjust the CSS of the main video and its container (without surrounding elements).
     * I try to fill the available space to fit the video elements.
     *
     * Whoever changes the room of the video calls me at once. While that room goes on changing (a transition of an area, the sidebar or a side panel), followVideoContainer() calls me for every frame, as following.
     *
     * @method adjustHypervideo
     * @param {Boolean} animate the container's own width transition runs (the sidebar, a side panel); the video follows it frame by frame
     * @param {Boolean} [following] the container changed size by itself
     */
    function adjustHypervideo(animate, following) {

        // A paired phone has no video to fit.
        if (FrameTrail.getState('companion')) { return; }

        var _target = document.querySelector(FrameTrail.getState('target'));
        var _titlebar = _target && _target.querySelector('.titlebar');
        if (!_titlebar) { return; }

        var isMobileWidth = (_target.offsetWidth <= 768),
            inEditMode = (FrameTrail.getState('editMode') != false && FrameTrail.getState('editMode') != 'preview' && FrameTrail.getState('editMode') != 'layout'),
            autohideTitlebar = (FrameTrail.getState('hv_config_autohideControls') && FrameTrail.getState('editMode') == false),
            editBorder = (FrameTrail.getState('editMode') != false) ? (parseInt(getComputedStyle(domElement).borderTopWidth)*2) : 0,
            mainContainerWidth  = _target.offsetWidth
                                    - ((FrameTrail.getState('sidebarOpen') && !FrameTrail.getState('fullscreen')) ? FrameTrail.module('Sidebar').width : 0)
                                    - (FrameTrail.module('Extensions') ? FrameTrail.module('Extensions').sidePanelWidth : 0)
                                    - editBorder,
            mainContainerHeight = _target.offsetHeight
                                    - (autohideTitlebar ? 0 : _titlebar.offsetHeight)
                                    - editBorder,
            _video              = Video,
            videoFit            = (FrameTrail.module('Database').config.videoFit) ? FrameTrail.module('Database').config.videoFit : 'contain';

        // A fit that follows the container leaves its transitions as the last caller set them
        if (!following) {
            if (animate) {
                restoreTransitions([VideoContainer, Hypervideo]);
            } else {
                disableTransitions([VideoContainer, Hypervideo]);
            }
        }

        var widthAuto = (_video.style.width == 'auto');
        var heightAuto = (_video.style.height == 'auto');

        var videoContainerWidth;

        if ( inEditMode ) {
            videoContainerWidth = mainContainerWidth - InfoAreaRight.offsetWidth;
        } else {
            videoContainerWidth = mainContainerWidth
            - ((FrameTrail.getState('hv_config_areaLeftVisible') && !isMobileWidth) ? AreaLeftContainer.offsetWidth : 0)
            - ((FrameTrail.getState('hv_config_areaRightVisible') && !isMobileWidth) ? AreaRightContainer.offsetWidth : 0);
        }

        VideoContainer.style.width = videoContainerWidth + 'px';

        var videoWidth = (_video.videoWidth) ? _video.videoWidth : 1920;
        var videoHeight = (_video.videoHeight) ? _video.videoHeight : 1080;

        // In a narrow player the video's container is no higher than the video at its full width, where left and right
        // areas are stacked with it (style.css, "Narrow container layout"): that height, resolved by the stylesheet in the
        // same layout (100cqw is the main container's width, less the frame of Preview), so it never feeds back through
        // followVideoContainer. Not in the edit modes but Preview, and not with a ring, whose strip lies below the video.
        if (!inEditMode && FrameTrail.getState('editMode') != 'layout' && !FrameTrail.getState('hv_config_areaCircularVisible')) {
            VideoContainer.style.setProperty('--ft-video-height', 'calc((100cqw - ' + editBorder + 'px) * ' + (videoHeight / videoWidth) + ')');
        } else {
            VideoContainer.style.removeProperty('--ft-video-height');
        }

        var _vcH = VideoContainer.offsetHeight;

        if (_vcH < 10) {
            // VideoContainer has no height — layout is in a transient state.
            // Bail out and retry to pick up the correct height once layout settles.
            clearTimeout(_pendingHypervideo);
            _pendingHypervideo = window.setTimeout(function() {
                _pendingHypervideo = null;
                adjustHypervideo();
            }, 50);
            return;
        }

        // What the video is fitted to now (see followVideoContainer)
        _fittedWidth  = VideoContainer.offsetWidth;
        _fittedHeight = _vcH;

        //if ( (_video.height() < VideoContainer.height() && widthAuto) || (_video.width() < videoContainerWidth && heightAuto) ) {
        if ( (_video.offsetHeight < _vcH) || (_video.offsetWidth < videoContainerWidth) ) {
            _video.style.height = FrameTrail.getState('viewSize')[1] + 'px';
            _video.style.width = FrameTrail.getState('viewSize')[0] + 'px';
        }

        // The ring around the video (the circular area) fills the space; the video goes into the block it leaves.
        // Controls that hide themselves lie over the bottom of the player, so there the ring ends above them.
        var ringHeight = _vcH;
        if (FrameTrail.getState('hv_config_autohideControls') && !inEditMode && FrameTrail.getState('editMode') != 'layout') {
            [PlayerProgress, Controls].forEach(function(element) {
                if (!element.offsetHeight) { return; }
                ringHeight = Math.min(ringHeight, element.getBoundingClientRect().top - VideoContainer.getBoundingClientRect().top);
            });
        }
        var ring = FrameTrail.module('ViewLayout')
            ? FrameTrail.module('ViewLayout').circularGeometry(VideoContainer.offsetWidth, ringHeight, videoWidth / videoHeight, isMobileWidth)
            : null;

        var scaledWidth, scaledHeight, ratio;

        if (ring) {

            // The ring's letterbox: 'cover' would push the video under the thumbnails.
            ratio = Math.min(ring.box.w / videoWidth, ring.box.h / videoHeight);
            scaledWidth = videoWidth * ratio;
            scaledHeight = videoHeight * ratio;

        } else if (videoFit == 'cover') {

            ratio = Math.max(VideoContainer.offsetWidth / videoWidth, _vcH / videoHeight);
            scaledWidth = videoWidth * ratio;
            scaledHeight = videoHeight * ratio;

        } else {

            // Use the actual rendered width (after flexbox constraints) so the
            // video never overflows VideoContainer at narrow viewports where
            // isMobileWidth skips subtracting the side-area widths from
            // videoContainerWidth but those areas still occupy flex space.
            ratio = Math.min(VideoContainer.offsetWidth / videoWidth, _vcH / videoHeight);
            // A container as high as the video at its width (a narrow player) has a height rounded to whole pixels:
            // within a pixel the video takes the whole width, rather than leaving a hairline at either side
            if (Math.abs(_vcH - VideoContainer.offsetWidth * videoHeight / videoWidth) < 1) {
                ratio = VideoContainer.offsetWidth / videoWidth;
            }
            scaledWidth = videoWidth * ratio;
            scaledHeight = videoHeight * ratio;

        }

        _video.style.height = scaledHeight + 'px';
        _video.style.width = scaledWidth + 'px';

        // With a ring the video sits in the middle of its block (in a strip, above the thumbnails), and only that
        // block takes the video's background colour; the ring is on the layout areas' background.
        var strip = !!ring && ring.mode == 'strip';
        if (ring) {
            Hypervideo.style.left = (ring.video.x + ring.video.w / 2) + 'px';
            Hypervideo.style.top  = (ring.video.y + ring.video.h / 2) + 'px';
            CircularVideoBackdrop.style.left   = ring.box.x + 'px';
            CircularVideoBackdrop.style.top    = ring.box.y + 'px';
            CircularVideoBackdrop.style.width  = ring.box.w + 'px';
            CircularVideoBackdrop.style.height = ring.box.h + 'px';
        } else {
            Hypervideo.style.left = '';
            Hypervideo.style.top  = '';
        }
        AreaCircularContainer.style.left   = strip ? ring.strip.x + 'px' : '';
        AreaCircularContainer.style.top    = strip ? ring.strip.y + 'px' : '';
        AreaCircularContainer.style.width  = strip ? ring.strip.w + 'px' : '';
        AreaCircularContainer.style.height = strip ? ring.strip.h + 'px' : '';
        placeCircularProgress((ring && !strip) ? ring : null);
        VideoContainer.classList.toggle('hasCircularArea', !!ring);

        // Captions are player chrome, not video-anchored content, so they must
        // stay inside the visible container even when 'cover' scales .hypervideo
        // past its edges — anchored at bottom:0 of that overflowing box they
        // would otherwise sit below the clipped area and vanish. Overlays are
        // deliberately not treated this way: they belong to video coordinates
        // and are meant to crop along with the video. Both overhangs are 0 under
        // 'contain', so this single path serves both fits.
        if (CaptionContainer) {

            var captionOverhangX = Math.max(0, (scaledWidth - VideoContainer.offsetWidth) / 2),
                captionOverhangY = Math.max(0, (scaledHeight - _vcH) / 2);

            CaptionContainer.style.bottom = captionOverhangY + 'px';
            CaptionContainer.style.left   = captionOverhangX + 'px';
            CaptionContainer.style.right  = captionOverhangX + 'px';
            CaptionContainer.style.width  = 'auto';

        }

        if (animate) {
            window.setTimeout(function() {
                FrameTrail.module('OverlaysController').rescaleOverlays();
                FrameTrail.module('ViewLayout').adjustContentViewLayout();
            }, 220);
        } else {
            FrameTrail.module('OverlaysController').rescaleOverlays();
            FrameTrail.module('ViewLayout').adjustContentViewLayout();
        }

    };


    /**
     * I react to a change of the global state "fullscreen" by marking my own
     * fullscreen button. The target element is marked by
     * {{#crossLink "Interface/toggleFullscreen:method"}}Interface.toggleFullscreen{{/crossLink}},
     * because the overview has a fullscreen button, too.
     *
     * @method toggleFullscreen
     * @param {Boolean} aBoolean
     */
    function toggleFullscreen(aBoolean) {

        if (aBoolean) {
            FullscreenButton.classList.add('active');
        } else {
            FullscreenButton.classList.remove('active');
        }

    };


    /**
     * I react to a change of the global state "unsavedChanges".
     * @method toogleUnsavedChanges
     * @param {Boolean} aBoolean
     */
    function toogleUnsavedChanges(aBoolean) {


    };


    /**
     * I react to a change in the global state "viewMode".
     * @method toggleViewMode
     * @param {String} viewMode
     */
    function toggleViewMode(viewMode) {

        if (viewMode === 'video') {
            domElement.classList.add('active');
            FrameTrail.module('Titlebar').title = FrameTrail.module('HypervideoModel').hypervideoName;
            // The areas that are as large as their content: measured now that they are shown, before the layout goes by their sizes
            var ViewLayout = FrameTrail.module('ViewLayout');
            if (ViewLayout && ViewLayout.fitAreas) { ViewLayout.fitAreas(true); }
            adjustLayout();
            adjustHypervideo();
        } else if (viewMode != 'resources') {
            domElement.classList.remove('active');
            var HypervideoController = FrameTrail.module('HypervideoController');
            if (viewMode === 'overview' && HypervideoController && HypervideoController.isPlaying) {
                HypervideoController.pause();
            }
        }

    };


    /**
     * I react to a change in the global state "editMode".
     * @method toggleEditMode
     * @param {} editMode
     * @param {} oldEditMode
     * @return
     */
    function toggleEditMode(editMode, oldEditMode) {

        // The video takes another place at once: it glides there. Not from or into the Layout Editor, which covers it.
        if (editMode !== 'layout' && oldEditMode !== 'layout') {
            glideVideo();
        }

        resetEditMode();

        switch (editMode) {
            case false:
                leaveEditMode();
                break;
            case 'preview':
                leaveEditMode();
                enterPreviewMode();
                break;
            case 'layout':
                enterLayoutMode();
                break;
            case 'overlays':
                enterOverlayMode();
                break;
            case 'audio':
                enterAudioMode();
                break;
            case 'chapters':
                enterChapterMode();
                break;
            case 'transcripts':
                enterTranscriptMode();
                break;
            case 'annotations':
                enterAnnotationMode();
                break;
            default:
                if (FrameTrail.module('Extensions') && FrameTrail.module('Extensions').hasEditPanel(editMode)) {
                    enterExtensionMode(editMode);
                }
                break;
        }

        // Hide sharing widget during editing, show when leaving
        if (editMode) {
            SharingWidget.style.display = 'none';
        } else {
            SharingWidget.style.display = (window.FrameTrail.instances.length > 1) ? 'none' : '';
        }

        if ( editMode && !VideoStartOverlay.classList.contains('inactive') ) {
            VideoStartOverlay.classList.add('inactive');
            VideoStartOverlay.style.display = 'none';
        }


        window.setTimeout(function() {
            FrameTrail.changeState('viewSizeChanged');
        }, 300);

    };

    /**
     * I am called, whenever the editMode changes, to restore the default timeline.
     * @method resetEditMode
     */
    function resetEditMode() {
        domElement.querySelectorAll('.timeline').forEach(function(el) { el.classList.remove('editable'); el.style.flexBasis = ''; el.style.display = ''; });
        InfoAreaRight.classList.remove('active');
        OtherUsersContainer.innerHTML = ''; OtherUsersContainer.classList.remove('active');
        HypervideoLayoutContainer.innerHTML = ''; HypervideoLayoutContainer.classList.remove('active');
    }

    /**
     * I prepare the several UI elements, when one of the editMode is started.
     * @method initEditMode
     */
    function initEditMode() {

        ExpandButton.style.display = 'none';

        VideoContainer.style.opacity = '1';

        InfoAreaRight.style.opacity = '1';

        AreaTopContainer.style.display = 'none';
        AreaTopDetails.style.display = 'none';
        AreaBottomContainer.style.display = 'none';
        AreaBottomDetails.style.display = 'none';
        AreaLeftContainer.style.display = 'none';
        AreaRightContainer.style.display = 'none';
        AreaCircularContainer.style.display = 'none';

        layoutAreasButton.style.display = 'none';
        closeControlMenus();

        // Timeline visibility is handled by CSS rules based on .editActive[data-edit-mode]
        // Don't use .show() here as it sets inline display:block that persists after leaving edit mode

        InfoAreaRight.classList.add('active');
        EditPropertiesContainer.style.display = 'flex';
        InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="properties"]').style.visibility = 'hidden';
        // The list of annotations is the annotations mode's tab (enterAnnotationMode shows it)
        InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="list"]').style.display = 'none';
        switchInfoTab('add');

        // Initialize timeline controls (shared across all edit modes)
        FrameTrail.module('TimelineController').initEditTimelines();

    }

    /**
     * I restore the UI elements to the view mode with no editing features activated.
     * @method leaveEditMode
     */
    function leaveEditMode() {

        // Clean up timeline controls
        FrameTrail.module('TimelineController').destroyEditTimelines();

        // Remove editable class and clear inline display from all timelines
        domElement.querySelectorAll('.timeline').forEach(function(el) { el.classList.remove('editable'); el.style.display = ''; });

        HypervideoLayoutContainer.innerHTML = ''; HypervideoLayoutContainer.classList.remove('active');
        EditPropertiesContainer.removeAttribute('data-editmode'); EditPropertiesContainer.style.display = 'none';

        // Suppress slide animations for the entire restore sequence.
        // toggleConfig_areaTopVisible / toggleConfig_areaBottomVisible /
        // the reset of the slide position below may call FrameTrail.changeState('slidePosition', 'middle')
        // which would otherwise fire onChange with a real oldState, causing is-sliding
        // to be added and producing an unwanted CSS transition during exit.
        _suppressSlideAnimation = true;

        toggleConfig_areaTopVisible(FrameTrail.getState('hv_config_areaTopVisible'));
        toggleConfig_areaBottomVisible(FrameTrail.getState('hv_config_areaBottomVisible'));
        toggleConfig_areaLeftVisible(FrameTrail.getState('hv_config_areaLeftVisible'));
        toggleConfig_areaRightVisible(FrameTrail.getState('hv_config_areaRightVisible'));
        toggleConfig_areaCircularVisible(FrameTrail.getState('hv_config_areaCircularVisible'));

        toggleConfig_overlaysVisible(FrameTrail.getState('hv_config_overlaysVisible'));

        if ( FrameTrail.getState('slidePosition') != 'middle' ) {
            FrameTrail.changeState('slidePosition', 'middle');
        }

        changeSlidePosition(FrameTrail.getState('slidePosition'));

        _suppressSlideAnimation = false;

        Controls.querySelector('.rightControlPanel').style.display = '';

        FrameTrail.module('ViewLayout').updateContentInContentViews();
    }

    /**
     * I am called when the app enters the editMode "preview"
     * @method enterPreviewMode
     */
    function enterPreviewMode() {
        FrameTrail.module('ViewLayout').updateContentInContentViews();
    }


    /**
     * I am called when the app enters the editMode "layout"
     * @method enterLayoutMode
     */
    function enterLayoutMode() {

        AreaTopDetails.style.display = 'none';
        AreaBottomDetails.style.display = 'none';
        
        FrameTrail.module('ViewLayout').initLayoutEditor();
        HypervideoLayoutContainer.classList.add('active');

    }

    /**
     * I am called when the app enters the editMode "overlays"
     * @method enterOverlayMode
     */
    function enterOverlayMode() {
        initEditMode();
        OverlayTimeline.classList.add('editable');
        toggleConfig_overlaysVisible(true);

        EditPropertiesContainer.setAttribute('data-editmode', 'overlays');
    }

    /**
     * I am called when the app enters the editMode "audio"
     * @method enterAudioMode
     */
    function enterAudioMode() {
        initEditMode();
    }

    /**
     * I am called when the app enters the editMode "chapters"
     * @method enterChapterMode
     */
    function enterChapterMode() {
        initEditMode();
        ChapterTimeline.classList.add('editable');

        EditPropertiesContainer.setAttribute('data-editmode', 'chapters');
    }

    /**
     * I am called when the app enters the editMode "transcripts". The TranscriptsEditor fills the panel and the
     * transcript timeline (the cues of the language it shows).
     * @method enterTranscriptMode
     */
    function enterTranscriptMode() {
        initEditMode();
        TranscriptTimeline.classList.add('editable');

        EditPropertiesContainer.setAttribute('data-editmode', 'transcripts');
    }

    /**
     * I am called when the app enters the editMode "annotations"
     * @method enterAnnotationMode
     */
    function enterAnnotationMode() {
        initEditMode();
        AnnotationTimeline.classList.add('editable');

        // The mode opens with the list of annotations. Set here and not by the AnnotationsController: the order
        // in which the modules hear of an edit mode is not theirs to rely on.
        InfoAreaRight.querySelector('.infoAreaRightTab[data-tab="list"]').style.display = '';
        switchInfoTab('list');

        EditPropertiesContainer.setAttribute('data-editmode', 'annotations');
    }

    /**
     * I am called when the app enters the edit mode of an extension. The
     * extension fills the edit panel itself (see the Extensions module).
     * @method enterExtensionMode
     * @param {String} editMode
     */
    function enterExtensionMode(editMode) {
        initEditMode();

        EditPropertiesContainer.setAttribute('data-editmode', editMode);
    }

    /**
     * Whether an editing mode hides a layout area now: the modes other than Preview hide the areas (initEditMode), the
     * Layout Editor, which lies over them, their details. A change of an area's visibility (a view added by the Edit
     * API, a phone that pairs while views make way for it) shows none there; leaveEditMode shows them as their states say.
     *
     * @method hiddenWhileEditing
     * @private
     * @param {Boolean} [isDetails] the details of the top or bottom area
     * @return {Boolean}
     */
    function hiddenWhileEditing(isDetails) {
        var editMode = FrameTrail.getState('editMode');
        return !!editMode && editMode !== 'preview' && (editMode !== 'layout' || !!isDetails);
    }

    /**
     * I am called when the global state "hv_config_areaTopVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_areaTopVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_areaTopVisible(newState, oldState) {
        domElement.querySelectorAll('.areaTopContainer, .areaTopDetails').forEach(function(el) {
            el.style.display = (newState == true && !hiddenWhileEditing(el.classList.contains('areaTopDetails'))) ? '' : 'none';
        });
        if ( FrameTrail.getState('slidePosition') != 'middle' ) {
            FrameTrail.changeState('slidePosition', 'middle');
        }
        updateLayoutAreasButtonVisibility();
    };

    /**
     * I am called when the global state "hv_config_areaBottomVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_areaBottomVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_areaBottomVisible(newState, oldState) {
        domElement.querySelectorAll('.areaBottomContainer, .areaBottomDetails').forEach(function(el) {
            el.style.display = (newState == true && !hiddenWhileEditing(el.classList.contains('areaBottomDetails'))) ? '' : 'none';
        });
        if ( FrameTrail.getState('slidePosition') != 'middle' ) {
            FrameTrail.changeState('slidePosition', 'middle');
        }
        updateLayoutAreasButtonVisibility();
    };

    /**
     * I am called when the global state "hv_config_areaLeftVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_areaLeftVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_areaLeftVisible(newState, oldState) {
        AreaLeftContainer.style.display = (newState == true && !hiddenWhileEditing()) ? '' : 'none';
        updateLayoutAreasButtonVisibility();
    };

    /**
     * I am called when the global state "hv_config_areaRightVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_areaRightVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_areaRightVisible(newState, oldState) {
        AreaRightContainer.style.display = (newState == true && !hiddenWhileEditing()) ? '' : 'none';
        updateLayoutAreasButtonVisibility();
    };

    /**
     * I am called when the global state "hv_config_areaCircularVisible" changes: whether there is a ring of
     * thumbnails around the video (see ViewLayout.circularGeometry). It changes the room the video has.
     *
     * @method toggleConfig_areaCircularVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_areaCircularVisible(newState, oldState) {
        // A ring that got its view, or lost it, while it is seen (not the call that restores the areas after editing: the edit mode's own glide covers that)
        if (oldState !== undefined && newState !== oldState) {
            glideVideo();
        }
        AreaCircularContainer.style.display = (newState == true && !hiddenWhileEditing()) ? '' : 'none';
        updateLayoutAreasButtonVisibility();
        if (FrameTrail.getState('viewMode') == 'video') {
            adjustHypervideo();
        }
    };

    /**
     * I am called when the global state "hv_config_overlaysVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_overlaysVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_overlaysVisible(newState, oldState) {
        if (newState == true) {
            OverlayContainer.style.display = '';
        } else {
            OverlayContainer.style.display = 'none';
        }
    };

    /**
     * I am called when the global state "hv_config_autohideControls" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_autohideControls
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_autohideControls(newState, oldState) {

        var _target = document.querySelector(FrameTrail.getState('target'));
        if (newState) {
            _target.classList.add('autohideControls');
        } else {
            _target.classList.remove('autohideControls');
            _target.classList.remove('userinactive');
        }

        adjustHypervideo();

    };


    /**
     * I close the details of the top and bottom area, if they are open, and place the video again.
     *
     * @method closeDetails
     */
    function closeDetails() {

        [AreaTopContainer, AreaBottomContainer, AreaTopDetails, AreaBottomDetails].forEach(function(area) {
            area.querySelectorAll('.collectionElement.open').forEach(function(element) { element.classList.remove('open'); });
        });

        if ( FrameTrail.getState('slidePosition') != 'middle' ) {
            FrameTrail.changeState('slidePosition', 'middle');
        }

        adjustLayout();
        adjustHypervideo();

    };


    /**
     * I am called when the global state "hv_config_openAnnotations" changes.
     *
     * This is a configuration option (hypervideo.json → config.openAnnotations): how an annotation of the top and
     * bottom areas opens when the viewer clicks it. 'dynamic': its details open in the layout and the video makes
     * room (slidePosition); 'preview': in the preview window on the video, as in the left and right areas and the
     * ring (ContentView asks at the click). Details that are open belong to the setting that was: they close.
     *
     * @method toggleConfig_openAnnotations
     * @param {String} newState
     * @param {String} oldState
     */
    function toggleConfig_openAnnotations(newState, oldState) {

        if ( newState === oldState ) { return; }

        closeDetails();

    };


    /**
     * I am called when the global state "hv_config_captionsVisible" changes.
     *
     * This is a configuration option (saved in the hypervideo's index.json entry).
     *
     * @method toggleConfig_captionsVisible
     * @param {Boolean} newState
     * @param {Boolean} oldState
     */
    function toggleConfig_captionsVisible(newState, oldState) {
        var _cb = Controls.querySelector('.captionsButton');
        if (newState == true && _cb.querySelector('.captionSelect[data-lang="'+ CSS.escape(String(FrameTrail.module('HypervideoModel').selectedLang)) +'"]') !== null ) {
            _cb.classList.add('active');
            _cb.querySelectorAll('.captionSelect').forEach(function(el) { el.classList.remove('active'); });
            _cb.querySelector('.captionSelect[data-lang="'+ CSS.escape(String(FrameTrail.module('HypervideoModel').selectedLang)) +'"]').classList.add('active');
            CaptionContainer.style.display = '';
        } else {
            _cb.classList.remove('active');
            _cb.querySelectorAll('.captionSelect').forEach(function(el) { el.classList.remove('active'); });
            _cb.querySelector('.captionSelect.none').classList.add('active');
            CaptionContainer.style.display = 'none';
        }
    };


    /**
     * I am called when the global state "slidePosition" changes.
     *
     * This state is either "top", "middle" or "bottom", and indicates, which area has the most visual weight.
     * The Hypervideocontainer is always displayed in the middle (in different sizes).
     *
     * @method changeSlidePosition
     * @param {String} newState
     * @param {String} oldState
     */
    function changeSlidePosition(newState, oldState) {
        // Update slide-pos classes on the viewVideo element.
        // CSS uses these to control visibility of areaTopDetails / areaBottomDetails,
        // keeping them invisible (and flicker-free) whenever they're off-screen.
        domElement.classList.toggle('slide-pos-top',    newState === 'top');
        domElement.classList.toggle('slide-pos-bottom', newState === 'bottom');

        // Only animate the slideArea when the state genuinely changes through the
        // state system (onChange passes both oldState and newState), and animation
        // has not been suppressed (e.g. during the leaveEditMode restore sequence).
        if (!_suppressSlideAnimation && newState !== oldState && oldState !== undefined) {
            slideArea.classList.add('is-sliding');
            // Details that open or close give the video another size at once: it glides there while the areas slide
            glideVideo();
        } else {
            // Direct call or suppressed: ensure no stale is-sliding from a prior animation.
            slideArea.classList.remove('is-sliding');
        }

        adjustLayout();
        adjustHypervideo();

        // A second pass 300 ms later, as a net: the video follows its container frame by frame
        // (followVideoContainer), and this finds it fitted.
        // Store the ref so resize handlers can cancel it.
        // Also removes is-sliding so subsequent adjustLayout calls (e.g. from resize)
        // don't accidentally animate.
        clearTimeout(_pendingAdjust);
        _pendingAdjust = window.setTimeout(function() {
            _pendingAdjust = null;
            slideArea.classList.remove('is-sliding');
            adjustLayout();
            adjustHypervideo();
        }, 300);

        if ( FrameTrail.getState('editMode') && FrameTrail.getState('editMode') != 'preview' ) return;

        if ( newState != 'middle' ) {
            ExpandButton.style.display = 'block';
        } else {
            ExpandButton.style.display = 'none';
        }

        if ( newState == 'bottom' ) {
            shownDetails = 'bottom';
        } else if ( newState != 'middle' ) {
            shownDetails = 'top';
        } else {
            shownDetails = null;
        }

    };

    /**
     * This method changes the global state "slidePosition" from "bottom" to "middle"
     * or from "middle" to "top".
     * @method slidePositionUp
     */
    function slidePositionUp() {

        var slidePosition = FrameTrail.getState('slidePosition');

        if ( slidePosition == 'middle' && FrameTrail.getState('hv_config_areaTopVisible') ) {
            FrameTrail.changeState('slidePosition', 'top');
        } else if ( slidePosition == 'bottom' ) {
            FrameTrail.changeState('slidePosition', 'middle')
        }

    };

    /**
     * This method changes the global state "slidePosition" from "top" to "middle"
     * or from "middle" to "bottom".
     * @method slidePositionDown
     */
    function slidePositionDown() {

        var slidePosition = FrameTrail.getState('slidePosition');

        if ( slidePosition == 'top' ) {
            FrameTrail.changeState('slidePosition', 'middle');
        } else if ( slidePosition == 'middle' && FrameTrail.getState('hv_config_areaBottomVisible') ) {
            FrameTrail.changeState('slidePosition', 'bottom');
        }

    };


    /**
     * This method is used to show the details (aka the content) of either the LayoutArea top or bottom.
     *
     * @method showDetails
     * @param {String} area
     */
    function showDetails(area) {

        shownDetails = area;

        if (!area) {
            FrameTrail.changeState('slidePosition', 'middle');
        } else if ( area == 'top' && FrameTrail.getState('hv_config_areaTopVisible') ) {
                FrameTrail.changeState('slidePosition', 'top');
        } else if ( area == 'bottom' && FrameTrail.getState('hv_config_areaBottomVisible') ) {
            FrameTrail.changeState('slidePosition', 'bottom');
        }

    };


    /**
     * Toggles the working (loading) indicator. It comes only when the video waits for more than
     * half a second (a CSS transition delay), so a quick seek shows nothing.
     *
     * @method toggleVideoWorking
     * @param {Boolean} working
     */
    function toggleVideoWorking(working) {

        WorkingIndicator.classList.toggle('active', !!working);

    };


    /**
     * Shows that playback started or stopped: a small, translucent disc fades in while it grows, stays for
     * a little over a second, then fades out while it shrinks. As in YouTube's player it shows what the
     * control bar's button shows now: the pause sign when playback started, the play sign when it stopped.
     * HypervideoController calls it whenever playback really starts or stops, whatever started or stopped
     * it. It only shows: clicks go through it.
     *
     * The first play from the start button begins at the button as it is (its size, ground and ring; its
     * triangle turns into the pause sign) and becomes the sign, so the button seems to go out that way.
     * A call while a sign is shown goes on from where that one is, without a blink. With reduced motion
     * it only fades.
     *
     * @method showPlaybackIndicator
     * @param {Boolean} playing
     * @param {Boolean} fromStart The start button is the one that goes
     */
    function showPlaybackIndicator(playing, fromStart) {

        var still   = !!(_reducedMotion && _reducedMotion.matches),
            small   = still ? 1 : 0.6,
            from    = { opacity: 0, scale: small },
            own     = null,
            current = null;

        // A sign still shown: where it is now (read before it is cancelled)
        if (_indicatorAnimation) {
            var shownStyle = getComputedStyle(PlaybackIndicator);
            current = { opacity: parseFloat(shownStyle.opacity) || 0, scale: still ? 1 : (parseFloat(shownStyle.scale) || small) };
            _indicatorAnimation.cancel();
            _indicatorAnimation = null;
        }

        var startButton = fromStart && VideoStartOverlay.querySelector('.playButtonBig');
        if (startButton) {
            // The start button's look, which the sign takes over and changes into its own (the stylesheet's) while it comes
            var startStyle = getComputedStyle(startButton),
                ownStyle   = getComputedStyle(PlaybackIndicator),
                ratio      = parseFloat(startStyle.width) / parseFloat(ownStyle.width);
            from = { opacity: 1, scale: still ? 1 : (ratio || 1) * (parseFloat(startStyle.scale) || 1), backgroundColor: startStyle.backgroundColor, boxShadow: startStyle.boxShadow };
            own  = { backgroundColor: ownStyle.backgroundColor, boxShadow: ownStyle.boxShadow };
        } else if (current) {
            from = current;
        }

        PlaybackIndicator.firstElementChild.className = playing ? 'icon-pause-1' : 'icon-play-1';

        if (typeof PlaybackIndicator.animate !== 'function') { return; }

        var total  = INDICATOR_IN + INDICATOR_HOLD + INDICATOR_OUT,
            first  = Object.assign({ easing: 'ease-out' }, from),
            shown  = Object.assign({ opacity: 1, scale: 1, offset: INDICATOR_IN / total }, own);

        var animation = PlaybackIndicator.animate([
                first,
                shown,
                { opacity: 1, scale: 1, offset: (INDICATOR_IN + INDICATOR_HOLD) / total, easing: 'ease-in' },
                { opacity: 0, scale: small }
            ], { duration: total });

        _indicatorAnimation = animation;
        animation.finished.then(function() {
            if (_indicatorAnimation === animation) { _indicatorAnimation = null; }
        }, function() {});

    };


    /**
     * The video cannot be loaded: a card on it says why (InterfaceModal.showVideoError), in the
     * theme's colours, with "Try again" when retry is given. The start button goes, so a click
     * beside the card does not try to play.
     *
     * @method showVideoError
     * @param {String} heading
     * @param {String} detail
     * @param {Function} retry (optional)
     */
    function showVideoError(heading, detail, retry) {

        hideVideoError();

        var card     = document.createElement('div'),
            icon     = document.createElement('span'),
            title    = document.createElement('div'),
            text     = document.createElement('p');

        card.className = 'videoError';
        card.setAttribute('role', 'alert');
        icon.className = 'videoErrorIcon icon-attention';
        icon.setAttribute('aria-hidden', 'true');
        title.className = 'videoErrorTitle';
        title.textContent = heading;
        text.className = 'videoErrorDetail';
        text.textContent = detail || '';

        card.append(icon, title, text);

        if (typeof retry === 'function') {
            var button = document.createElement('button');
            button.type = 'button';
            button.innerHTML = '<span class="icon-arrows-cw"></span> ';
            button.appendChild(document.createTextNode(labels['GenericTryAgain']));
            button.addEventListener('click', function(evt) {
                evt.stopPropagation();
                retry();
            });
            card.appendChild(button);
        }

        // Clicks on the card stay on it (the video beneath would toggle playback)
        card.addEventListener('click', function(evt) { evt.stopPropagation(); });

        VideoStartOverlay.classList.add('inactive');
        VideoStartOverlay.style.display = 'none';
        VideoContainer.classList.add('hasVideoError');
        VideoContainer.appendChild(card);

    }


    /**
     * @method hideVideoError
     */
    function hideVideoError() {

        VideoContainer.querySelectorAll(':scope > .videoError').forEach(function(card) { card.remove(); });
        VideoContainer.classList.remove('hasVideoError');

    }

    /**
     * I return the closest element from a given position {top: XX, left: XX} in a collection.
     *
     * @method closestToOffset
     * @param {Object} collection
     * @param {Object} position
     */
    function closestToOffset(collection, position) {
        var el = null, elOffset, x = position.left, y = position.top, distance, dx, dy, minDistance;
        var items = Array.from(collection);
        for (var i = 0; i < items.length; i++) {
            var item = items[i];
            elOffset = { left: item.offsetLeft, top: item.offsetTop, right: item.offsetLeft + item.offsetWidth, bottom: item.offsetTop + item.offsetHeight };

            if (
            (x >= elOffset.left)  && (x <= elOffset.right) &&
            (y >= elOffset.top)   && (y <= elOffset.bottom)
            ) {
                el = item;
                break;
            }

            var offsets = [[elOffset.left, elOffset.top], [elOffset.right, elOffset.top], [elOffset.left, elOffset.bottom], [elOffset.right, elOffset.bottom]];
            for (var off in offsets) {
                dx = offsets[off][0] - x;
                dy = offsets[off][1] - y;
                distance = Math.sqrt((dx*dx) + (dy*dy));
                if (minDistance === undefined || distance < minDistance) {
                    minDistance = distance;
                    el = item;
                }
            }
        }
        return el;
    };


    /**
     * While the Alt/Option key is held, all snapping (timeline and canvas) is
     * suppressed, so the user can position/resize freely without snapping. The
     * flag is kept up to date by the key listeners attached in
     * attachSnapSuppressionListeners(), which run once.
     */
    var _snapSuppressed = false,
        _snapKeyListenersAttached = false;

    function attachSnapSuppressionListeners() {

        if (_snapKeyListenersAttached) { return; }
        _snapKeyListenersAttached = true;

        document.addEventListener('keydown', noteSnapKey, true);
        document.addEventListener('keyup',   noteSnapKey, true);
        window.addEventListener('blur',      forgetSnapKey);

    };

    function noteSnapKey(evt) { _snapSuppressed = evt.altKey; }
    function forgetSnapKey()  { _snapSuppressed = false; }

    // The instance is destroyed (onUnload): the listeners go
    function detachSnapSuppressionListeners() {

        if (!_snapKeyListenersAttached) { return; }
        _snapKeyListenersAttached = false;

        document.removeEventListener('keydown', noteSnapKey, true);
        document.removeEventListener('keyup',   noteSnapKey, true);
        window.removeEventListener('blur',      forgetSnapKey);

    };


    /**
     * I return the closest value from an array of snap target positions,
     * or null when no target is within the given tolerance. I return null
     * unconditionally while snapping is suppressed (Alt/Option held down).
     *
     * @method closestSnapTarget
     * @param {Number} value
     * @param {Array} targets
     * @param {Number} tolerance
     * @return Number or null
     */
    function closestSnapTarget(value, targets, tolerance) {

        if (_snapSuppressed) { return null; }

        var best = null,
            bestDistance = tolerance + 1;

        for (var i = 0; i < targets.length; i++) {
            var distance = Math.abs(targets[i] - value);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = targets[i];
            }
        }

        return (best !== null && bestDistance <= tolerance) ? best : null;

    };


    /**
     * I collect the snap target positions for timeline dragging/resizing:
     * the start and end edges of the other timeline elements in the *same*
     * timeline as the dragged element. I do NOT snap across the three timelines
     * (that snapped to elements the user could not see and felt random), and I
     * deliberately do NOT include the playhead: the drag handlers move the
     * playhead to the dragged element's own start on every frame, so snapping to
     * it made the element snap to itself and crawl along in tolerance-sized steps.
     * Off-screen targets (outside the visible timeline width) are dropped. All
     * positions are px values relative to the left edge of the given reference
     * parent (the dragged element's container).
     *
     * @method getTimelineSnapTargets
     * @param {HTMLElement} referenceParent
     * @param {HTMLElement} excludeElement
     * @return Array
     */
    function getTimelineSnapTargets(referenceParent, excludeElement) {

        var refRect = referenceParent.getBoundingClientRect(),
            refLeft = refRect.left,
            visibleWidth = referenceParent.clientWidth || refRect.width,
            targets = [];

        var inView = function(x) { return x >= -1 && x <= visibleWidth + 1; };

        referenceParent.querySelectorAll('.timelineElement').forEach(function(el) {
            if (el === excludeElement) { return; }
            var rect = el.getBoundingClientRect(),
                left = rect.left - refLeft,
                right = rect.right - refLeft;
            if (inView(left))  { targets.push(left); }
            if (inView(right)) { targets.push(right); }
        });

        return targets;

    };


    /**
     * I compute the snap-adjusted rect for a timeline element occupying
     * [left, left+width] (px, relative to referenceParent), considering which
     * edges are eligible (both edges for a drag, one edge for a resize). I return
     * { left, width, indicator }, where indicator is the px position of the snap
     * guide line (or null when nothing is within tolerance).
     *
     * This is used in a *snap-on-release* fashion: the drag/resize move handlers
     * call me only to show the guide line and never pin the element (so movement
     * stays free and never gets stuck in a chain of nearby snap targets), and the
     * end handlers call me to snap the final drop position. While the Alt/Option
     * key is held, closestSnapTarget returns null, so nothing snaps.
     *
     * @method computeTimelineSnap
     * @param {HTMLElement} referenceParent
     * @param {HTMLElement} excludeElement
     * @param {Number} left
     * @param {Number} width
     * @param {Number} tolerance
     * @param {Object} edges  { left: Boolean, right: Boolean }
     * @return {Object} { left, width, indicator }
     */
    function computeTimelineSnap(referenceParent, excludeElement, left, width, tolerance, edges) {

        var targets = getTimelineSnapTargets(referenceParent, excludeElement);
        edges = edges || { left: true, right: true };

        var sLeft  = edges.left  ? closestSnapTarget(left, targets, tolerance) : null,
            sRight = edges.right ? closestSnapTarget(left + width, targets, tolerance) : null;

        if (edges.left && edges.right) {
            // Drag: the whole element moves, width stays — snap whichever edge is closer.
            if (sLeft !== null && (sRight === null || Math.abs(sLeft - left) <= Math.abs(sRight - (left + width)))) {
                return { left: sLeft, width: width, indicator: sLeft };
            } else if (sRight !== null) {
                return { left: sRight - width, width: width, indicator: sRight };
            }
        } else if (edges.left && sLeft !== null) {
            // Resize left edge: left moves, right edge stays.
            return { left: sLeft, width: width + (left - sLeft), indicator: sLeft };
        } else if (edges.right && sRight !== null) {
            // Resize right edge: right edge moves, left stays.
            return { left: left, width: sRight - left, indicator: sRight };
        }

        return { left: left, width: width, indicator: null };

    };


    var _timelineSnapIndicator = null;

    /**
     * I show an ephemeral vertical snap indicator line at the given px position
     * inside the given timeline container. See also hideTimelineSnapIndicator().
     *
     * @method showTimelineSnapIndicator
     * @param {HTMLElement} container
     * @param {Number} x
     */
    function showTimelineSnapIndicator(container, x) {

        if (!_timelineSnapIndicator) {
            _timelineSnapIndicator = document.createElement('div');
            _timelineSnapIndicator.className = 'timelineSnapIndicator';
        }

        if (_timelineSnapIndicator.parentElement !== container) {
            container.appendChild(_timelineSnapIndicator);
        }

        _timelineSnapIndicator.style.left = x + 'px';

    };


    /**
     * I remove the timeline snap indicator from the DOM (if present).
     * @method hideTimelineSnapIndicator
     */
    function hideTimelineSnapIndicator() {

        if (_timelineSnapIndicator && _timelineSnapIndicator.parentElement) {
            _timelineSnapIndicator.remove();
        }

    };


    /**
     * A drag or resize gesture ends with a native click on whatever lies under
     * the pointer. Called from the end of every editing gesture, I swallow that
     * click, so it neither changes the selection nor toggles playback.
     * @method swallowNextClick
     */
    function swallowNextClick() {

        var swallow = function(evt) {
            evt.stopPropagation();
            evt.preventDefault();
        };

        window.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(function() {
            window.removeEventListener('click', swallow, { capture: true });
        }, 50);

    };

    /**
     *  Toggle (Enter / Exit) native Fullscreen State
     *
     *  The implementation lives in the {{#crossLink "Interface"}}Interface{{/crossLink}}
     *  module, because the overview has a fullscreen button, too, and I am only
     *  initialized when there is a hypervideo to show. I stay as the entry point
     *  my existing callers know.
     *
     * @method toggleNativeFullscreenState
     * @param {Object} evt
     * @param {String} forceState
     */
    function toggleNativeFullscreenState(evt, forceState) {

        FrameTrail.module('Interface').toggleNativeFullscreenState(evt, forceState);

    }

    /**
     * Toggles the visibility of the controls.
     * (applied to the body element to simplify third party integrations)
     *
     * @method toggleUserActive
     * @param {Boolean} activeState
     */
    function toggleUserActive(activeState) {

        if (FrameTrail.getState('hv_config_autohideControls')) {
            var _target = document.querySelector(FrameTrail.getState('target'));
            if (activeState) {
                _target.classList.remove('userinactive');
            } else if (!openMenu) {
                // An open menu keeps the controls: hidden, it would leave the player dimmed without it (closeControlMenus hides them)
                _target.classList.add('userinactive');
            }
        }

    }

    /**
     * Toggles the livestream controls.
     *
     * @method toggleLivestream
     * @param {Boolean} activeState
     */
    function toggleLivestream(activeState) {
        if (activeState) {
            PlayerContainer.classList.add('livestream');
        } else {
            PlayerContainer.classList.remove('livestream');
        }
    }


    return {

        onUnload: function() {
            closeControlMenus();
            detachSnapSuppressionListeners();
            if (_indicatorAnimation) {
                _indicatorAnimation.cancel();
                _indicatorAnimation = null;
            }
            if (_videoContainerObserver) {
                _videoContainerObserver.disconnect();
                _videoContainerObserver = null;
            }
        },

        onChange: {

            viewSize:        changeViewSize,
            viewSizeChanged: onViewSizeChanged,
            fullscreen:      toggleFullscreen,
            viewMode:        function(viewMode) { if (viewMode !== 'video') { closeControlMenus(); } toggleViewMode(viewMode); updatePairingButton(); },
            editMode:        function(editMode, oldEditMode) { toggleEditMode(editMode, oldEditMode); updatePairingButton(); },
            config:          updatePairingButton,
            pairing:         updatePairingButton,
            slidePosition:   changeSlidePosition,
            videoWorking:    toggleVideoWorking,
            userActive:      toggleUserActive,
            livestream:      toggleLivestream,
            muted:           function(muted) { VolumeButton.classList.toggle('active', !!muted); },

            hv_config_areaTopVisible:               toggleConfig_areaTopVisible,
            hv_config_areaBottomVisible:            toggleConfig_areaBottomVisible,
            hv_config_areaLeftVisible:              toggleConfig_areaLeftVisible,
            hv_config_areaRightVisible:             toggleConfig_areaRightVisible,
            hv_config_areaCircularVisible:          toggleConfig_areaCircularVisible,
            hv_config_autohideControls:             toggleConfig_autohideControls,
            hv_config_overlaysVisible:              toggleConfig_overlaysVisible,
            hv_config_openAnnotations:              toggleConfig_openAnnotations,
            hv_config_captionsVisible:              toggleConfig_captionsVisible
        },


        create:                         create,
        toggleSidebarOpen:              toggleSidebarOpen,
        adjustLayout:                   adjustLayout,
        adjustHypervideo:               adjustHypervideo,
        setLayoutAreaOpen:              setLayoutAreaOpen,
        glideVideo:                     glideVideo,
        closeControlMenus:              closeControlMenus,
        updateCircularProgress:         updateCircularProgress,
        toggleNativeFullscreenState:    toggleNativeFullscreenState,
        switchInfoTab:                  switchInfoTab,
        closePropertiesTab:             closePropertiesTab,

        slidePositionUp:         slidePositionUp,
        slidePositionDown:       slidePositionDown,
        closestToOffset:         closestToOffset,
        closestSnapTarget:       closestSnapTarget,
        getTimelineSnapTargets:  getTimelineSnapTargets,
        computeTimelineSnap:     computeTimelineSnap,
        showTimelineSnapIndicator: showTimelineSnapIndicator,
        hideTimelineSnapIndicator: hideTimelineSnapIndicator,
        swallowNextClick:        swallowNextClick,

        /**
         * I display a (formated time) string in an area of the progress bar.
         * @attribute currentTime
         * @type String
         */
        set currentTime(aString) { CurrentTime.textContent = aString; },
        /**
         * I display a (formated time) string in an area of the progress bar.
         * @attribute duration
         * @type String
         */
        set duration(aString)    { TotalDuration.textContent = aString; },

        /**
         * I display a (formated time) string in an area of the progress bar.
         * @attribute currentTimeFull
         * @type String
         */
        set currentTimeFull(aString) { CurrentTimeFull.textContent = aString; },
        /**
         * I display a (formated time) string in an area of the progress bar.
         * @attribute durationFull
         * @type String
         */
        set durationFull(aString)    { TotalDurationFull.textContent = aString; },

        /**
         * I contain the HypervideoContainer element.
         * @attribute HypervideoContainer
         * @type HTMLElement
         */
        get HypervideoContainer() { return HypervideoContainer },

        /**
         * I contain the Video element.
         * @attribute Video
         * @type HTMLElement
         */
        get Video()             { return Video          },
        /**
         * I contain the element around the video, its overlays and captions (.hypervideo).
         * @attribute Hypervideo
         * @type HTMLElement
         */
        get Hypervideo()        { return Hypervideo     },
        /**
         * Whether a resource preview opened from the player belongs to the video (and pauses it).
         * @method previewFromPlayer
         */
        previewFromPlayer: previewFromPlayer,
        /**
         * Where a resource preview is shown on the video, or null.
         * @method previewBox
         */
        previewBox: previewBox,
        /**
         * A card on the video that says why it cannot be loaded (see InterfaceModal.showVideoError).
         * @method showVideoError
         */
        showVideoError: showVideoError,
        hideVideoError: hideVideoError,
        /**
         * The play / pause sign on the video (HypervideoController calls it whenever playback starts or stops).
         * @method showPlaybackIndicator
         */
        showPlaybackIndicator: showPlaybackIndicator,
        /**
         * I contain the CaptionContainer element.
         * @attribute CaptionContainer
         * @type HTMLElement
         */
        get CaptionContainer()  { return CaptionContainer },
        /**
         * I contain the progress bar element.
         * @attribute PlayerProgress
         * @type HTMLElement
         */
        get PlayerProgress()    { return PlayerProgress },
        get ChapterButton()     { return chapterButton },
        get ChapterSelectList() { return chapterContainer.querySelector('.chapterSelectList') },
        /**
         * I contain the play button element.
         * @attribute PlayButton
         * @type HTMLElement
         */
        get PlayButton()        { return PlayButton     },
        /**
         * I contain the start overlay element (containing the big play button).
         * @attribute VideoStartOverlay
         * @type HTMLElement
         */
        get VideoStartOverlay() { return VideoStartOverlay },
        /**
         * I contain the EditingOptions element (where e.g. the ResourcePicker is rendered).
         * @attribute EditingOptions
         * @type HTMLElement
         */
        get EditingOptions()    { return EditingOptions },
        /**
         * I contain the EditingList element (the list of annotations in the annotations edit mode).
         * @attribute EditingList
         * @type HTMLElement
         */
        get EditingList()       { return EditingList },
        /**
         * The name of the tab shown in the edit panel: 'list', 'add' or 'properties'.
         * @attribute infoTab
         * @type String
         */
        get infoTab()           { return getInfoTab() },
        /**
         * I contain the HypervideoLayoutContainer element.
         * @attribute HypervideoLayoutContainer
         * @type HTMLElement
         */
        get HypervideoLayoutContainer()    { return HypervideoLayoutContainer },
        get OtherUsersContainer()          { return OtherUsersContainer },
        /**
         * I contain the OverlayContainer element.
         * @attribute OverlayContainer
         * @type HTMLElement
         */
        get OverlayContainer()  { return OverlayContainer },
        /**
         * I contain the OverlayTimeline element.
         * @attribute OverlayTimeline
         * @type HTMLElement
         */
        get OverlayTimeline()   { return OverlayTimeline  },

        get ChapterTimeline()      { return ChapterTimeline      },
        get TranscriptTimeline()   { return TranscriptTimeline   },

        /**
         * I contain the AreaTopDetails element.
         * @attribute AreaTopDetails
         * @type HTMLElement
         */
        get AreaTopDetails() { return AreaTopDetails },
        /**
         * I contain the AreaTopContainer element.
         * @attribute AreaTopContainer
         * @type HTMLElement
         */
        get AreaTopContainer()     { return AreaTopContainer     },

        /**
         * I contain the AreaBottomDetails element.
         * @attribute AreaBottomDetails
         * @type HTMLElement
         */
        get AreaBottomDetails() { return AreaBottomDetails    },
        /**
         * I contain the AreaBottomContainer element.
         * @attribute AreaBottomContainer
         * @type HTMLElement
         */
        get AreaBottomContainer()     { return AreaBottomContainer     },

        /**
         * I contain the AreaLeftContainer element.
         * @attribute AreaLeftContainer
         * @type HTMLElement
         */
        get AreaLeftContainer()     { return AreaLeftContainer     },

        /**
         * I contain the AreaRightContainer element.
         * @attribute AreaRightContainer
         * @type HTMLElement
         */
        get AreaRightContainer()     { return AreaRightContainer     },

        /**
         * I contain the AreaCompanionContainer element: the hidden home of the companion area's views (on a phone, the right area's container).
         * @attribute AreaCompanionContainer
         * @type HTMLElement
         */
        get AreaCompanionContainer() { return AreaCompanionContainer },

        /**
         * I contain the AreaCircularContainer element: the ring of thumbnails around the video, inside the VideoContainer.
         * @attribute AreaCircularContainer
         * @type HTMLElement
         */
        get AreaCircularContainer()  { return AreaCircularContainer },

        /**
         * I contain the AnnotationTimeline element.
         * @attribute AnnotationTimeline
         * @type HTMLElement
         */
        get AnnotationTimeline()  { return AnnotationTimeline  },

        /**
         * I contain the EditPropertiesContainer element (where properties of an overlay/annotation can be viewed and – in the case ov overlays – changed).
         * @attribute EditPropertiesContainer
         * @type HTMLElement
         */
        get EditPropertiesContainer() { return EditPropertiesContainer },


        /**
         * This attribute controls wether the view places its visual weight on "annotations" or "videolinks", or none of the both (null).
         * @attribute shownDetails
         * @type String or null
         */
        get shownDetails()     { return shownDetails },
        set shownDetails(mode) { return showDetails(mode) },


        /**
         * I contain the ExpandButton element.
         * @attribute ExpandButton
         * @type HTMLElement
         */
        get ExpandButton() { return ExpandButton },

        /**
         * I contain the CaptionsButton element, including the list of available subtitles.
         * @attribute CaptionsButton
         * @type HTMLElement
         */
        get CaptionsButton() { return Controls.querySelector('.captionsButton') }

    };

});
