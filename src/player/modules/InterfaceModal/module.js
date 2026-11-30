/**
 * @module Player
 */


/**
 * I am the InterfaceModal module.
 *
 * I tell the people in front of the player what is going on:
 * * the start screen: the title and a line that fills while FrameTrail and the video load,
 *   and, when that fails, why and what can be done (progress, startupFailed)
 * * a card on the video when the video cannot be loaded (showVideoError)
 * * short notices below the title bar (showNotice)
 * * the editor's status messages (showStatusMessage, showErrorMessage, showSuccessMessage, hideMessage)
 *
 * Nothing here runs on a timer: updateHypervideo() clears every timer on the page.
 * The line is moved in animation frames, everything else by CSS and Web Animations.
 *
 * @class InterfaceModal
 * @static
 */


FrameTrail.defineModule('InterfaceModal', function(FrameTrail){


    var labels    = FrameTrail.module('Localization').labels,
        targetEl  = document.querySelector(FrameTrail.getState('target')),
        companion = !!FrameTrail.getState('companion');


    /* ------------------------------------------------------------------ */
    /*  Elements                                                          */
    /* ------------------------------------------------------------------ */

    var loadingScreen = document.createElement('div');
    loadingScreen.className = 'loadingScreen';
    loadingScreen.innerHTML = '<div class="loadingStage">'
                            + '    <div class="loadingTitle"><span class="loadingTitleText"></span></div>'
                            + '    <div class="loadingLine" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="loadingLineFill"></div></div>'
                            + '    <div class="loadingProblem" hidden>'
                            + '        <p class="loadingMessage"></p>'
                            + '        <div class="loadingActions"></div>'
                            + '    </div>'
                            + '</div>';

    var stage       = loadingScreen.querySelector('.loadingStage'),
        titleText   = loadingScreen.querySelector('.loadingTitleText'),
        line        = loadingScreen.querySelector('.loadingLine'),
        lineFill    = loadingScreen.querySelector('.loadingLineFill'),
        problem     = loadingScreen.querySelector('.loadingProblem'),
        problemText = loadingScreen.querySelector('.loadingMessage'),
        problemActs = loadingScreen.querySelector('.loadingActions');

    var statusMessage = document.createElement('div');
    statusMessage.className = 'statusMessage message';

    var noticesEl = null;

    targetEl.append(loadingScreen);
    targetEl.append(statusMessage);

    // The ground is shown at once, so nothing of the page is seen before the start screen covers it.
    // A paired phone shows the screens of its CompanionLauncher instead.
    if (!companion) {
        loadingScreen.classList.add('open');
    }

    document.addEventListener('visibilitychange', onVisibilityChange);



    /* ------------------------------------------------------------------ */
    /*  The editor's status messages                                      */
    /* ------------------------------------------------------------------ */

    /**
     * I show a status message (the editor's; viewers are told with the start screen, showVideoError and showNotice).
     * @method showStatusMessage
     * @param {String} msg
     */
    function showStatusMessage(msg){
        statusMessage.textContent = msg;
        statusMessage.classList.add('active');
        statusMessage.classList.remove('error', 'success');
    }

    /**
     * I show a error message (the editor's).
     * @method showErrorMessage
     * @param {String} msg
     */
    function showErrorMessage(msg){
        // A hypervideo that does not come must not stay behind a transition's cover.
        transitionFailed();
        statusMessage.textContent = msg;
        statusMessage.classList.add('active', 'error');
        statusMessage.classList.remove('success');
    }

    /**
     * I show a success message (the editor's).
     * @method showSuccessMessage
     * @param {String} msg
     */
    function showSuccessMessage(msg){
        statusMessage.textContent = msg;
        statusMessage.classList.add('active', 'success');
        statusMessage.classList.remove('error');
    }


    /**
     * I hide all messages. I do this immediatly, unless a delay is set, in which case I remove the messages after the delay in milliseconds.
     * @method hideMessage
     * @param {Number} delay (optional)
     */
    function hideMessage(delay){

        if (typeof delay === 'number') {

            window.setTimeout(function() {
                statusMessage.textContent = '';
                statusMessage.classList.remove('active');
            }, delay);

        } else {

            statusMessage.textContent = '';
            statusMessage.classList.remove('active');

        }

    }


    function transitionFailed() {
        if (FrameTrail.module('HypervideoTransition')) {
            FrameTrail.module('HypervideoTransition').failed();
        }
    }



    /* ------------------------------------------------------------------ */
    /*  The line                                                          */
    /* ------------------------------------------------------------------ */

    // The steps of a load, in order: [name, weight, time constant of the creep in seconds, cap in ms].
    // A step ends where its weight says; reach(name) jumps there. Between steps the line creeps
    // towards CREEP of the step, more slowly the closer it gets, so it never stands still and never
    // gets ahead of what has been done. A step with a cap ends the run when it takes longer
    // (the video: the screen lifts, and the video's own indicator takes over).
    var PLANS = {
        video: [
            ['storage', 4, .4], ['session', 6, .6], ['config', 6, .4], ['resources', 8, .6], ['users', 4, .4],
            ['hypervideos', 16, 1.2], ['sequence', 2, .3], ['subtitles', 4, .5], ['contents', 4, .5], ['annotations', 6, .6],
            ['extensions', 5, .6], ['tags', 3, .3], ['model', 3, .3], ['interface', 9, .8], ['video', 20, 2.5, 8000]
        ],
        overview: [
            ['storage', 5, .4], ['session', 8, .6], ['config', 8, .4], ['resources', 12, .6], ['users', 6, .4],
            ['hypervideos', 28, 1.2], ['extensions', 8, .6], ['interface', 25, .8]
        ],
        'switch': [
            ['hypervideos', 22, 1.2], ['sequence', 3, .3], ['subtitles', 6, .5], ['contents', 6, .5], ['annotations', 9, .6],
            ['model', 4, .3], ['interface', 12, .8], ['video', 38, 2.5, 8000]
        ],
        work: [
            ['work', 1, 2.5]
        ]
    };

    var CREEP          = 0.92,  // how far into a step the line creeps by itself
        SHOWN_TAU      = 120,   // ms: how fast the drawn line follows
        MAX_FRAME_STEP = 250;   // ms: a longer gap between frames (a hidden tab) counts as this much

    var run        = null,   // the load being shown
        runCounter = 0,
        held       = false,
        frameID    = null,
        lastFrame  = null,
        screenGen  = 0,      // a closing that was overtaken leaves the screen alone
        screenAnims = [],
        stageFrom  = 0;      // when title and line are (or were) fully shown, performance.now()

    var STAGE_FADE = 250,    // ms: title and line fade in (style.css)
        MIN_SHOWN  = 450;    // ms: shown for less, title and line fade out with the screen instead of flying


    function makeRun(planName, base, shown) {

        var steps = PLANS[planName] || PLANS.work,
            total = steps.reduce(function(sum, s) { return sum + s[1]; }, 0),
            acc   = 0;

        return {
            id:      ++runCounter,
            steps:   steps.map(function(s) {
                var from = base + (1 - base) * acc / total;
                acc += s[1];
                return { name: s[0], from: from, to: base + (1 - base) * acc / total, tau: s[2] * 1000, cap: s[3] || 0 };
            }),
            index:   0,
            value:   base,
            shown:   shown,
            capTime: 0,
            finished: false,
            promise: null
        };

    }


    /**
     * I start showing a load: the start screen, and its line filling by the plan's steps.
     *
     * Where the screen is not shown already (a switch to another hypervideo), it comes only when the
     * load takes longer than the delay, so a quick one shows nothing; at boot the ground is there
     * from the start and only title and line wait. A hidden run (a transition's cover is over the
     * player) shows nothing until reveal().
     *
     * @method progress.start
     * @param {String} planName 'video', 'overview', 'switch' (anything else: one step)
     * @param {Object} options { title, delay (ms, 300), hidden, replan (go on from where the line is) }
     * @return {Number} the run, for reach() and done()
     */
    function start(planName, options) {

        options = options || {};

        var base  = 0,
            shown = 0;

        if (options.replan && run && !run.finished) {
            base  = run.value;
            shown = run.shown;
        }

        if (run) { run.finished = true; }

        run  = makeRun(planName, base, shown);
        held = false;

        if (companion) {
            run.finished = true;
            return run.id;
        }

        if (options.title !== undefined) {
            setTitle(options.title);
        }

        openScreen(options);
        drawLine(run.shown);
        startLoop();

        return run.id;

    }


    function openScreen(options) {

        var visible = isScreenShown();

        ++screenGen;
        cancelScreenAnimations();

        loadingScreen.classList.remove('failed', 'held', 'now', 'closing');
        problem.hidden = true;
        problemText.textContent = '';
        problemActs.innerHTML = '';

        var delay = (typeof options.delay === 'number') ? options.delay : 300;

        loadingScreen.style.setProperty('--ft-loading-delay', delay + 'ms');
        // (Title and line that are shown already stay: the load goes on under them)
        if (!(visible && loadingScreen.classList.contains('due'))) {
            stageFrom = options.hidden ? Infinity : performance.now() + delay + STAGE_FADE;
        }
        line.setAttribute('aria-label', labels['MessageStateLoading']);
        line.setAttribute('aria-valuenow', Math.round(run.value * 100));

        // Title and line come after the delay: their transition needs their style as it is now first.
        void getComputedStyle(stage).opacity;

        if (visible) {
            loadingScreen.classList.remove('later');
            loadingScreen.classList.add('open', 'due');
            return;
        }

        // Not shown (a switch): the whole screen comes after the delay, unless the load is hidden.
        loadingScreen.classList.remove('due');
        loadingScreen.classList.add('open', 'later');
        void getComputedStyle(loadingScreen).opacity;

        if (!options.hidden) {
            loadingScreen.classList.add('due');
        }

    }


    function isScreenShown() {

        if (!loadingScreen.classList.contains('open') || loadingScreen.classList.contains('closing')) {
            return false;
        }

        var cs = getComputedStyle(loadingScreen);

        return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05;

    }


    function isStageShown() {
        return isScreenShown() && parseFloat(getComputedStyle(stage).opacity) > 0.05;
    }


    /**
     * I set the title shown above the line.
     * @method progress.title
     * @param {String} text
     */
    function setTitle(text) {
        titleText.textContent = text || '';
    }


    /**
     * A step of the running load is done: the line goes to its end. Steps that are not in the plan,
     * or behind the line, change nothing; so does a run that is not the one being shown.
     *
     * @method progress.reach
     * @param {String} name
     * @param {Number} runId (optional)
     */
    function reach(name, runId) {

        var r = run;

        if (!r || r.finished || (runId !== undefined && runId !== r.id)) { return; }

        for (var i = r.index; i < r.steps.length; i++) {
            if (r.steps[i].name === name) {
                r.value   = Math.max(r.value, r.steps[i].to);
                r.index   = i + 1;
                r.capTime = 0;
                line.setAttribute('aria-valuenow', Math.round(r.value * 100));
                return;
            }
        }

    }


    function startLoop() {
        if (frameID === null) {
            lastFrame = null;
            frameID = window.requestAnimationFrame(frame);
        }
    }


    function stopLoop() {
        if (frameID !== null) {
            window.cancelAnimationFrame(frameID);
            frameID = null;
        }
    }


    function frame(now) {

        frameID = null;

        var r = run;

        if (!r || r.finished) { return; }

        var dt = (lastFrame === null) ? 16 : Math.min(MAX_FRAME_STEP, Math.max(0, now - lastFrame));
        lastFrame = now;

        if (!held) {

            var step = r.steps[r.index];

            if (step) {

                var goal = step.from + (step.to - step.from) * CREEP;

                if (r.value < goal) {
                    r.value += (goal - r.value) * (1 - Math.exp(-dt / step.tau));
                }

                if (step.cap) {
                    r.capTime += dt;
                    if (r.capTime >= step.cap) {
                        done(r.id);
                        return;
                    }
                }

            }

        }

        r.shown += (r.value - r.shown) * (1 - Math.exp(-dt / SHOWN_TAU));
        drawLine(r.shown);

        frameID = window.requestAnimationFrame(frame);

    }


    function drawLine(value) {
        lineFill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, value)).toFixed(4) + ')';
    }


    /**
     * Somebody has to answer something (the login box): the line stands still and the title and
     * line make way, until resume().
     *
     * @method progress.hold
     */
    function hold() {
        held = true;
        loadingScreen.classList.add('held');
    }


    /**
     * @method progress.resume
     */
    function resume() {
        if (held) {
            // Title and line come back after the delay (style.css)
            stageFrom = performance.now() + (parseFloat(loadingScreen.style.getPropertyValue('--ft-loading-delay')) || 300) + STAGE_FADE;
        }
        held = false;
        lastFrame = null;
        loadingScreen.classList.remove('held');
    }


    /**
     * A hidden run is shown now, without the delay (a transition's cover went away before the
     * hypervideo came). Answers whether there was one to show.
     *
     * @method progress.reveal
     * @return {Boolean}
     */
    function reveal() {

        if (!run || run.finished || !loadingScreen.classList.contains('open')) { return false; }

        loadingScreen.classList.add('due', 'now');
        stageFrom = performance.now() + STAGE_FADE;

        return true;

    }


    /**
     * The load is done: the line fills, the title moves into the title bar, and the screen rolls up.
     * Where title and line were never shown (a quick load) the ground only fades. Resolves when the
     * screen is gone; at once for a run that is not the one shown or that failed.
     *
     * @method progress.done
     * @param {Number} runId (optional)
     * @return {Promise}
     */
    function done(runId) {

        var r = run;

        if (!r || (runId !== undefined && runId !== r.id)) { return Promise.resolve(); }

        if (r.finished) { return r.promise || Promise.resolve(); }

        r.finished = true;
        stopLoop();

        r.promise = closeScreen(true);

        return r.promise;

    }


    /**
     * The screen goes without finishing the line (a wall that asks something, the folder dialog).
     *
     * @method progress.cancel
     */
    function cancel() {

        if (run) { run.finished = true; }
        stopLoop();
        held = false;

        return closeScreen(false);

    }


    function closeScreen(lift) {

        var gen = ++screenGen;

        cancelScreenAnimations();

        if (!loadingScreen.classList.contains('open')) { return Promise.resolve(); }

        var screenShown = isScreenShown(),
            stageShown  = screenShown && isStageShown();

        loadingScreen.classList.add('closing');

        if (!screenShown || document.hidden) {
            finishClose(gen);
            return Promise.resolve();
        }

        // Title and line that were up only for a moment go with the screen: flying would last longer than they were seen
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            brief   = performance.now() - stageFrom < MIN_SHOWN,
            flipTo  = (lift && stageShown && !reduced && !brief) ? flipTarget() : null,
            way;

        if (flipTo) {
            way = fillLine().then(function() {
                if (gen !== screenGen) { return; }
                return flipTitle(flipTo);
            }).then(function() {
                if (gen !== screenGen) { return; }
                return play(loadingScreen, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 380, easing: 'cubic-bezier(.4, 0, .6, 1)' });
            });
        } else if (lift && stageShown) {
            way = fillLine().then(function() {
                if (gen !== screenGen) { return; }
                return play(loadingScreen, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: 'ease' });
            });
        } else {
            way = play(loadingScreen, [{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease' });
        }

        return way.then(function() {
            if (gen === screenGen) { finishClose(gen); }
        }, function() {
            if (gen === screenGen) { finishClose(gen); }
        });

    }


    function finishClose(gen) {

        if (gen !== screenGen) { return; }

        cancelScreenAnimations();

        loadingScreen.classList.remove('open', 'later', 'due', 'now', 'held', 'failed', 'closing');
        problem.hidden = true;
        problemText.textContent = '';
        problemActs.innerHTML = '';
        drawLine(0);
        line.setAttribute('aria-valuenow', 0);

    }


    // A Web Animation that is cancelled with the screen; resolves when it is finished (or cancelled).
    function play(element, keyframes, options) {

        options.fill = 'forwards';

        var animation = element.animate(keyframes, options);

        screenAnims.push(animation);

        return animation.finished.catch(function() {});

    }


    function cancelScreenAnimations() {
        screenAnims.forEach(function(animation) {
            try { animation.cancel(); } catch (e) {}
        });
        screenAnims = [];
    }


    function fillLine() {

        var from = (run && typeof run.shown === 'number') ? run.shown : 0;

        line.setAttribute('aria-valuenow', 100);
        drawLine(1);

        return play(lineFill, [{ transform: 'scaleX(' + from.toFixed(4) + ')' }, { transform: 'scaleX(1)' }], { duration: Math.round(120 + 200 * (1 - from)), easing: 'ease-out' });

    }


    /**
     * The title in the title bar the start screen's title can fly onto: only where it is on screen,
     * the same text, on one line on both sides and not cut off, and the title bar in the theme
     * (not in an editing mode).
     */
    function flipTarget() {

        var text = titleText.textContent.trim();

        if (!text) { return null; }

        var titlebar = targetEl.querySelector(':scope > .titlebar'),
            span     = titlebar && titlebar.querySelector('.titlebarTitle > span:not(.localFolderIndicator)');

        if (!span || titlebar.classList.contains('editActive') || span.textContent.trim() !== text) { return null; }

        var barStyle = getComputedStyle(titlebar);

        if (titlebar.offsetHeight === 0 || barStyle.visibility === 'hidden' || parseFloat(barStyle.opacity) < 0.5 || barStyle.display === 'none') { return null; }

        if (span.scrollWidth > span.clientWidth + 1) { return null; }

        var rect       = span.getBoundingClientRect(),
            targetRect = targetEl.getBoundingClientRect();

        if (rect.width === 0 || rect.top < targetRect.top - 1 || rect.bottom > targetRect.top + titlebar.offsetHeight + 1) { return null; }

        var lineHeight = parseFloat(getComputedStyle(titleText).lineHeight) || 28;

        if (titleText.offsetHeight > lineHeight * 1.5) { return null; }

        return span;

    }


    function flipTitle(span) {

        var from      = titleText.getBoundingClientRect(),
            to        = span.getBoundingClientRect(),
            fromSize  = parseFloat(getComputedStyle(titleText).fontSize) || 22,
            toSize    = parseFloat(getComputedStyle(span).fontSize) || 14,
            dx        = (to.left + to.width / 2) - (from.left + from.width / 2),
            dy        = (to.top + to.height / 2) - (from.top + from.height / 2),
            timing    = { duration: 450, easing: 'cubic-bezier(.4, 0, .2, 1)' };

        play(line, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease' });

        return play(titleText, [
            { transform: 'translate(0, 0) scale(1)' },
            { transform: 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px) scale(' + (toSize / fromSize).toFixed(4) + ')' }
        ], timing);

    }


    function onVisibilityChange() {

        // A hidden page plays no animation to its end that anybody would see.
        if (!document.hidden) { return; }

        screenAnims.slice().forEach(function(animation) {
            try { animation.finish(); } catch (e) {}
        });

    }



    /* ------------------------------------------------------------------ */
    /*  Failures                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * FrameTrail could not be opened (the data did not load, the hypervideo does not exist, an
     * exception while it was built): the start screen stays and says so (role alert), with Reload
     * unless that cannot help, and other ways out the caller offers; the first is the main one.
     *
     * @method startupFailed
     * @param {String} msg
     * @param {Object} options { reload (default true), actions: [{ label, run }] }
     */
    function startupFailed(msg, options) {

        options = options || {};

        transitionFailed();

        if (companion) {
            console.error(msg);
            return;
        }

        hideMessage();

        if (run) { run.finished = true; }
        stopLoop();
        held = false;

        ++screenGen;
        cancelScreenAnimations();

        if (run) { drawLine(run.shown); }

        loadingScreen.classList.remove('held', 'later', 'closing');
        loadingScreen.classList.add('open', 'due', 'now', 'failed');

        problemText.textContent = msg || labels['ErrorGeneric'];
        problemActs.innerHTML = '';

        var actions = [];

        if (options.reload !== false) {
            actions.push({ label: labels['GenericReload'], icon: 'icon-arrows-cw', run: function() { window.location.reload(); } });
        }

        (options.actions || []).forEach(function(action) { actions.push(action); });

        actions.forEach(function(action) {
            var button = document.createElement('button');
            button.type = 'button';
            if (action.icon) {
                var icon = document.createElement('span');
                icon.className = action.icon;
                button.appendChild(icon);
                button.appendChild(document.createTextNode(' '));
            }
            button.appendChild(document.createTextNode(action.label));
            button.addEventListener('click', function() { action.run(); });
            problemActs.appendChild(button);
        });

        problem.hidden = false;

    }


    /**
     * The video cannot be loaded: the start screen goes (the rest of the hypervideo can be seen),
     * and the video says why. "Try again" opens the hypervideo again, after asking about unsaved
     * changes; offered unless it cannot help (a video that is private or not there).
     *
     * @method showVideoError
     * @param {String} msg
     * @param {Object} options { retry (default true) }
     */
    function showVideoError(msg, options) {

        options = options || {};

        transitionFailed();
        FrameTrail.changeState('videoWorking', false);

        if (companion) {
            console.error(msg);
            return;
        }

        hideMessage();

        if (run && !run.finished) {
            done(run.id);
        }

        var ViewVideo = FrameTrail.module('ViewVideo');

        if (ViewVideo && typeof ViewVideo.showVideoError === 'function') {
            ViewVideo.showVideoError(labels['ErrorVideoCouldNotLoad'], msg, (options.retry === false) ? null : retryHypervideo);
        } else {
            startupFailed(msg);
        }

    }


    function retryHypervideo() {

        var HypervideoModel = FrameTrail.module('HypervideoModel'),
            id              = FrameTrail.module('RouteNavigation').hypervideoID;

        HypervideoModel.confirmUnsaved({
            proceed: function() {
                // Editing goes on in the hypervideo opened again.
                var wasEditing = !!FrameTrail.getState('editMode');
                if (wasEditing) {
                    FrameTrail.changeState('editMode', false);
                }
                HypervideoModel.updateHypervideo(id, wasEditing, true);
            }
        });

    }



    /* ------------------------------------------------------------------ */
    /*  Notices                                                           */
    /* ------------------------------------------------------------------ */

    // The colours a notice copies from the title bar (as a dialog does with inheritTheme, dialog.js):
    // the theme's outside the editing modes, the default palette in them.
    var THEME_VARS = [
        '--primary-bg-color', '--secondary-bg-color', '--primary-fg-color', '--secondary-fg-color',
        '--text-color', '--accent-color', '--on-accent-color',
        '--label-font', '--label-transform', '--label-letter-spacing', '--frame-color', '--panel-radius', '--input-border-radius'
    ];

    /**
     * I show a short notice below the title bar, in the colours of the title bar. A notice fades
     * out after a few seconds (not while the pointer is on it); an error, or one with stay, stays
     * until closed (errors have a close button). The handle changes or closes it.
     *
     * @method showNotice
     * @param {String} msg
     * @param {Object} options { error, stay }
     * @return {Object} { update(msg, options), close() }
     */
    function showNotice(msg, options) {

        if (!noticesEl) {
            noticesEl = document.createElement('div');
            noticesEl.className = 'ftNotices';
            targetEl.appendChild(noticesEl);
        }

        var notice = document.createElement('div'),
            icon   = document.createElement('span'),
            text   = document.createElement('span'),
            closer = document.createElement('button'),
            gone   = false;

        notice.className = 'ftNotice';
        icon.className = 'ftNoticeIcon';
        icon.setAttribute('aria-hidden', 'true');
        text.className = 'ftNoticeText';
        closer.type = 'button';
        closer.className = 'ftNoticeClose';
        closer.setAttribute('aria-label', labels['GenericClose']);
        closer.innerHTML = '<span class="icon-cancel"></span>';
        closer.addEventListener('click', close);

        notice.append(icon, text, closer);

        notice.addEventListener('animationend', function(evt) {
            if (evt.animationName === 'ftNoticeOut') { close(); }
        });

        copyColours(notice);
        placeNotices();
        noticesEl.appendChild(notice);

        configure(msg, options);

        function configure(message, opts) {
            opts = opts || {};
            var error = !!opts.error;
            text.textContent = message;
            notice.classList.toggle('error', error);
            notice.classList.toggle('stay', error || !!opts.stay);
            notice.setAttribute('role', error ? 'alert' : 'status');
            icon.className = 'ftNoticeIcon ' + (error ? 'icon-attention' : 'icon-info-circled');
            closer.hidden = !error;
            // Start the fading again
            notice.style.animation = 'none';
            void notice.offsetWidth;
            notice.style.animation = '';
        }

        function close() {
            if (gone) { return; }
            gone = true;
            notice.remove();
        }

        return {
            update: function(message, opts) {
                if (!gone) { configure(message, opts); }
            },
            close: close
        };

    }


    function copyColours(element) {

        var titlebar = targetEl.querySelector(':scope > .titlebar'),
            source   = (titlebar && !loadingScreen.classList.contains('open')) ? titlebar : loadingScreen,
            styles   = getComputedStyle(source);

        THEME_VARS.forEach(function(name) {
            var value = styles.getPropertyValue(name).trim();
            if (value) { element.style.setProperty(name, value); }
        });

    }


    function placeNotices() {

        var titlebar = targetEl.querySelector(':scope > .titlebar'),
            top      = 8;

        if (titlebar && !loadingScreen.classList.contains('open') && getComputedStyle(titlebar).display !== 'none') {
            top += titlebar.offsetHeight;
        }

        noticesEl.style.top = top + 'px';

    }



    /* ------------------------------------------------------------------ */
    /*  Unload                                                            */
    /* ------------------------------------------------------------------ */

    function onUnload() {

        stopLoop();
        if (run) { run.finished = true; }
        ++screenGen;
        cancelScreenAnimations();
        document.removeEventListener('visibilitychange', onVisibilityChange);

    }



    /* ------------------------------------------------------------------ */
    /*  The names used before (extensions may still call them)            */
    /* ------------------------------------------------------------------ */

    /**
     * I show the start screen, with a line that creeps until progress.done() or hideLoadingScreen().
     * @method showLoadingScreen
     */
    function showLoadingScreen() {
        if (!run || run.finished) {
            start('work');
        }
    }

    /**
     * I take the start screen away (see progress.cancel).
     * @method hideLoadingScreen
     */
    function hideLoadingScreen() {
        cancel();
    }



    var progress = {
        start:  start,
        title:  setTitle,
        reach:  reach,
        hold:   hold,
        resume: resume,
        reveal: reveal,
        done:   done,
        cancel: cancel,
        get active() { return !!(run && !run.finished); }
    };


    return {

        onUnload:           onUnload,

        progress:           progress,
        startupFailed:      startupFailed,
        showVideoError:     showVideoError,
        showNotice:         showNotice,

        showStatusMessage:  showStatusMessage,
        showErrorMessage:   showErrorMessage,
        showSuccessMessage: showSuccessMessage,
        hideMessage:        hideMessage,

        showLoadingScreen:  showLoadingScreen,
        hideLoadingScreen:  hideLoadingScreen,
        setLoadingTitle:    setTitle

    };

});
