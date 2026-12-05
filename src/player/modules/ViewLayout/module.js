/**
 * @module Player
 */


/**
 * I am the ViewLayout. I manage the layout areas wich contain ContentViews.
 *
 * @class ViewLayout
 * @static
 */



FrameTrail.defineModule('ViewLayout', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels;

    /**
     * I build the schematic preview markup for a ContentView type.
     *
     * I am the single source of truth for these previews. Three callers render
     * through me: the type palette of the Layout Editor (below), the preview
     * element of a placed ContentView, and the type/size option cards in the
     * ContentView settings dialog. The latter two live in the ContentView type
     * and reach me via FrameTrail.module('ViewLayout').generateSchematic().
     *
     * @method generateSchematic
     * @param {String} type - ContentView type ('TimedContent', 'Transcript', 'Chapters', 'QuizResults', 'Timelines', 'CustomHTML')
     * @param {String} size - 'small', 'medium' or 'large'
     * @param {String} axis - 'x' for the top/bottom areas, 'y' for left/right, 'ring' for the circular area
     * @param {Boolean} thumbnail - Draw a single representative item instead of a full set
     * @param {Number} maxCards - Optional upper bound on the number of items drawn
     * @param {String} [variant] - How a Chapters view displays its chapters: 'steps' (dots on a line), anything else the cards;
     *                             a small collection's items: 'circle' draws them round (ContentView.itemShape);
     *                             a Quiz Results view's rows (quizRows): 'questions', anything else by chapters
     * @return {HTMLElement}
     */
    function generateSchematic(type, size, axis, thumbnail, maxCards, variant) {
        // Made-up shares of the running time for chapter cards drawn as wide as their chapters (flex-grow)
        function chapterSharesOf(i) {
            return [3, 2, 4, 2, 3, 2][i % 6];
        }
        var isHorizontal = (axis === 'x'),
            schematic = document.createElement('div');
        schematic.className = 'schematicPreview';

        // The ring is the point of the circular area, so it is drawn whole even as a thumbnail: the cells of a
        // grid's outer row and column around a video.
        var roundCards = (type === 'TimedContent' && size === 'small' && variant === 'circle');

        if (axis === 'ring' && type === 'TimedContent') {
            var ring = RING_SCHEMATIC[size] || RING_SCHEMATIC.medium;
            schematic.classList.add('schematicRing');
            schematic.setAttribute('data-size', size);
            schematic.style.gridTemplateColumns = 'repeat(' + ring.cols + ', 1fr)';
            schematic.style.gridTemplateRows = 'repeat(' + ring.rows + ', 1fr)';
            for (var r = 1; r <= ring.rows; r++) {
                for (var c = 1; c <= ring.cols; c++) {
                    if (r > 1 && r < ring.rows && c > 1 && c < ring.cols) { continue; }
                    var cell = document.createElement('div');
                    cell.className = 'schematicCard' + ((c === 1 && r === ring.rows - 1) ? ' active' : '') + (roundCards ? ' round' : '');
                    cell.setAttribute('data-size', size);
                    cell.style.gridArea = r + ' / ' + c;
                    cell.innerHTML = '<div class="schematicThumb"></div>';
                    schematic.appendChild(cell);
                }
            }
            var ringVideo = document.createElement('div');
            ringVideo.className = 'schematicRingVideo';
            ringVideo.style.gridArea = '2 / 2 / ' + ring.rows + ' / ' + ring.cols;
            schematic.appendChild(ringVideo);
            return schematic;
        }

        switch (type) {

            case 'TimedContent':
                var cardClass = ((thumbnail || !isHorizontal) ? 'schematicCard vertical' : 'schematicCard') + (roundCards ? ' round' : '');
                var cardCount = thumbnail ? 1 : (isHorizontal
                    ? ((size == 'small') ? 5 : (size == 'medium') ? 4 : 3)
                    : ((size == 'small') ? 5 : (size == 'medium') ? 3 : 1));
                if (maxCards) cardCount = Math.min(cardCount, maxCards);
                for (var i = 0; i < cardCount; i++) {
                    var card = document.createElement('div');
                    card.className = cardClass;
                    card.setAttribute('data-size', size);
                    card.insertAdjacentHTML('beforeend', '<div class="schematicThumb"></div>');
                    if (size == 'medium' || size == 'large') {
                        card.insertAdjacentHTML('beforeend', '<div class="schematicTitle"></div>');
                    }
                    if (size == 'large') {
                        card.insertAdjacentHTML('beforeend', '<div class="schematicBody"><div class="schematicLine"></div><div class="schematicLine short"></div></div>');
                    }
                    if (thumbnail || i === (isHorizontal ? 1 : 0)) card.classList.add('active');
                    schematic.appendChild(card);
                }
                break;

            case 'CustomHTML':
                var container = document.createElement('div');
                container.className = 'schematicCustomHTML';
                container.innerHTML = '<p>Custom HTML content area</p>'
                    + '<p><span class="schematicHighlight">time-based element</span> with interactive text</p>'
                    + '<p>Additional content goes here...</p>';
                schematic.appendChild(container);
                break;

            case 'Transcript':
                var container = document.createElement('div');
                container.className = 'schematicTranscript';
                container.innerHTML = '<span>Welcome</span> '
                    + '<span>to</span> '
                    + '<span>this</span> '
                    + '<span class="active">video.</span> '
                    + '<span class="active">Here</span> '
                    + '<span class="active">we</span> '
                    + '<span>explore</span> '
                    + '<span>the</span> '
                    + '<span>topic</span> '
                    + '<span>in</span> '
                    + '<span>detail.</span> '
                    + '<span>Each</span> '
                    + '<span>word</span> '
                    + '<span>syncs</span> '
                    + '<span>with</span> '
                    + '<span>the</span> '
                    + '<span>video</span> '
                    + '<span>timeline.</span>';
                schematic.appendChild(container);
                break;

            case 'Timelines':
                // One row per user. In the top and bottom areas the view shows as many rows as its size says
                // before it scrolls (ContentView.fitExtent: 2, 4, 8), which is what its sizes are drawn with;
                // at the sides, where the size is the view's width, and as the type's emblem a few rows.
                var container = document.createElement('div');
                container.className = 'schematicTimelines';
                var timelineBars = [
                        [['10%', '35%'], ['55%', '20%']],
                        [['5%', '25%'], ['40%', '40%']],
                        [['20%', '50%']],
                        [['8%', '18%'], ['48%', '30%']]
                    ],
                    timelineRows = maxCards ? Math.min(3, maxCards)
                                 : (isHorizontal ? ({ small: 2, medium: 4, large: 8 }[size] || 4) : 5);
                for (var t = 0; t < timelineRows; t++) {
                    var row = document.createElement('div');
                    row.className = 'schematicTimelineRow';
                    row.insertAdjacentHTML('beforeend', '<span class="schematicTimelineLabel">User ' + (t + 1) + '</span>');
                    row.insertAdjacentHTML('beforeend', '<div class="schematicTimelineTrack"></div>');
                    timelineBars[t % timelineBars.length].forEach(function(bar) {
                        row.querySelector('.schematicTimelineTrack').insertAdjacentHTML('beforeend',
                            '<div class="schematicTimelineBar" style="left:' + bar[0] + ';width:' + bar[1] + '"></div>'
                        );
                    });
                    container.appendChild(row);
                }
                schematic.appendChild(container);
                break;

            case 'Chapters':
                // As steps (a view's chapterStyle): dots on a line, each with its title, the line filled
                // up to the active one. Beside the dots in the vertical areas (dots alone at small),
                // below them in the horizontal ones.
                if (variant === 'steps') {
                    var stepCount = isHorizontal ? ((size == 'small') ? 5 : 4) : ((size == 'small') ? 6 : 5),
                        activeStep = 1;
                    if (thumbnail) { stepCount = 3; }
                    schematic.classList.add('schematicSteps', isHorizontal ? 'horizontal' : 'vertical');
                    schematic.setAttribute('data-size', size);
                    for (var stepIndex = 0; stepIndex < stepCount; stepIndex++) {
                        var step = document.createElement('div');
                        step.className = 'schematicStep' + (stepIndex < activeStep ? ' done' : '') + (stepIndex === activeStep ? ' active' : '');
                        step.innerHTML = '<div class="schematicStepDot"></div>'
                                       + '<div class="schematicStepText"><div class="schematicChapterTitle"></div>'
                                       + ((size == 'small') ? '' : '<div class="schematicStepDescription"></div>')
                                       + '</div>';
                        schematic.appendChild(step);
                    }
                    break;
                }
                // Two shapes, matching the real cards: a poster card (thumb above the
                // text) in the horizontal areas, a list row (thumb beside it) in the
                // vertical ones. "vertical" is the card's own box in the schematic
                // (full width rather than floated); "rowLayout" is its inner direction.
                // In the horizontal areas a small or medium card is as wide as its chapter's share of the running
                // time, so the cards fill the strip (schematicChapterStrip; a share per card, as flex-grow); a large
                // one is as wide as its thumbnail.
                var chapterClass = 'schematicChapterCard'
                    + ((thumbnail || !isHorizontal) ? ' vertical' : '')
                    + (isHorizontal ? '' : ' rowLayout');
                var chapterCount = thumbnail ? 1 : (isHorizontal
                    ? ((size == 'small') ? 6 : (size == 'medium') ? 5 : 6)
                    : ((size == 'small') ? 6 : (size == 'medium') ? 4 : 3));
                var chapterStrip  = isHorizontal && !thumbnail && size != 'large';
                if (maxCards) chapterCount = Math.min(chapterCount, maxCards);
                if (chapterStrip) schematic.classList.add('schematicChapterStrip');
                for (var i = 0; i < chapterCount; i++) {
                    var chapterCard = document.createElement('div');
                    chapterCard.className = chapterClass;
                    chapterCard.setAttribute('data-size', size);
                    if (chapterStrip) chapterCard.style.flexGrow = chapterSharesOf(i);
                    if (size == 'medium' || size == 'large') {
                        chapterCard.insertAdjacentHTML('beforeend', '<div class="schematicChapterThumb"></div>');
                    }
                    chapterCard.insertAdjacentHTML('beforeend',
                        '<div class="schematicChapterText">'
                      + '    <div class="schematicChapterTime"></div>'
                      + '    <div class="schematicChapterTitle"></div>'
                      + '</div>');
                    if (thumbnail || i === (isHorizontal ? 1 : 0)) chapterCard.classList.add('active');
                    schematic.appendChild(chapterCard);
                }
                break;

            case 'QuizResults':
                // The view as it looks: the Chapters view's rows without thumbnails, each with the state of
                // its question at its end, as the view draws it (ContentView._setQuizDotState): right, not
                // right yet, open. In the vertical areas and as a thumbnail these are full-width rows, in
                // the horizontal areas cards side by side (the state in a card's bottom right corner, at the
                // end of a small card's line) and the summary at the end of the strip: at small and medium
                // the rows fill the strip, by chapters as wide as their chapters' shares of the time (as the
                // Chapters view's), by questions all alike; large ones are as wide as a card. As the type's emblem (the palette's
                // tile and the settings' type card, which ask for maxCards) it is always the list of rows,
                // whatever the axis: that list with its marks is what tells the view from the others.
                var quizEmblem = !!maxCards && !thumbnail,
                    quizList   = thumbnail || !isHorizontal || quizEmblem,
                    quizShares = !quizList && size != 'large';
                var quizClass = 'schematicChapterCard schematicQuizRow'
                    + (quizList ? ' vertical rowLayout' : '');
                var quizCount = thumbnail ? 1 : (quizList
                    ? ((size == 'small') ? 6 : (size == 'medium') ? 4 : 3)
                    : ((size == 'small') ? 5 : (size == 'medium') ? 4 : 5));
                if (maxCards) quizCount = Math.min(quizCount, maxCards);
                if (quizEmblem) schematic.classList.add('schematicQuizEmblem');
                if (!quizList) schematic.classList.add('schematicChapterStrip', 'schematicQuizStrip');
                var quizStates = [
                    { state: 'right',   icon: 'icon-ok-circled' },
                    { state: 'wrong',   icon: 'icon-cancel-circled2' },
                    { state: 'open',    icon: 'icon-circle-empty' },
                    { state: 'retried', icon: 'icon-ok-circled2' },
                    { state: 'open',    icon: 'icon-circle-empty' },
                    { state: 'open',    icon: 'icon-circle-empty' }
                ];
                for (var i = 0; i < quizCount; i++) {
                    var quizRow   = document.createElement('div'),
                        quizState = quizStates[i % quizStates.length];
                    quizRow.className = quizClass;
                    quizRow.setAttribute('data-size', size);
                    quizRow.insertAdjacentHTML('beforeend',
                        '<div class="schematicChapterText">'
                      + '    <div class="schematicChapterTime"></div>'
                      + '    <div class="schematicChapterTitle"></div>'
                      + '</div>'
                      + '<span class="schematicQuizIcon ' + quizState.icon + '" data-state="' + quizState.state + '"></span>');
                    if (quizShares) {
                        quizRow.classList.add('shared');
                        quizRow.style.flexGrow = (variant === 'questions') ? 1 : chapterSharesOf(i);
                    }
                    if (thumbnail || i === ((isHorizontal && !quizList) ? 1 : 0)) quizRow.classList.add('active');
                    schematic.appendChild(quizRow);
                }
                // The summary: the score, and below it the legend where the size has room for it
                if (!quizList) {
                    var quizSummary = document.createElement('div');
                    quizSummary.className = 'schematicQuizSummary';
                    quizSummary.setAttribute('data-size', size);
                    quizSummary.innerHTML = '<div class="schematicQuizScore"></div>'
                        + ((size == 'small') ? '' : '<div class="schematicQuizScoreText"></div><div class="schematicQuizLegend">'
                            + '<span class="schematicQuizIcon icon-ok-circled" data-state="right"></span>'
                            + '<span class="schematicQuizIcon icon-ok-circled2" data-state="retried"></span>'
                            + '<span class="schematicQuizIcon icon-cancel-circled2" data-state="wrong"></span>'
                            + '</div>');
                    schematic.appendChild(quizSummary);
                }
                break;
        }

        return schematic;
    }

    // The layout areas: my name of each (a content view's whichArea), its key in config.layoutArea and its part of
    // ViewVideo's element names (Area<cap>Container). The companion area holds the views shown on a phone paired
    // with the player (see PairingHost); in the player its container stays hidden, the layout editor shows it as
    // a phone. On the phone (the companion state) it is the only area with views, and its container is the right
    // area's (ViewVideo.AreaCompanionContainer), so its views are laid out like the right area's. The circular
    // area shows one collection as a ring of thumbnails around the video (see circularGeometry); its container is
    // inside ViewVideo's .videoContainer, the space the video gets after the other areas. An optional area is
    // written only once it is stored or has a view (see getLayoutAreaData).
    var AREAS = [
        { name: 'top',       key: 'areaTop',       cap: 'Top'       },
        { name: 'bottom',    key: 'areaBottom',    cap: 'Bottom'    },
        { name: 'left',      key: 'areaLeft',      cap: 'Left'      },
        { name: 'right',     key: 'areaRight',     cap: 'Right'     },
        { name: 'companion', key: 'areaCompanion', cap: 'Companion', optional: true },
        { name: 'circular',  key: 'areaCircular',  cap: 'Circular',  optional: true }
    ];

    // The ring's schematic (generateSchematic): a grid of cols × rows cells per size. ViewLayout/style.css insets
    // the Layout Editor's video by one cell of the same grid (--ring-cols, --ring-rows).
    var RING_SCHEMATIC = {
        small:  { cols: 10, rows: 8 },
        medium: { cols: 6,  rows: 5 }
    };

    // The types of content view, in the order of the layout editor's palette: the icon and label they are shown
    // with (the palette, the Display tab of an annotation's properties) and the size the palette offers them in.
    var VIEW_TYPES = [
        { type: 'TimedContent', icon: 'icon-docs',        label: 'GenericAnnotationCollection', size: 'medium' },
        { type: 'Transcript',   icon: 'icon-doc-text',    label: 'GenericTextTranscript',       size: 'large'  },
        { type: 'Chapters',     icon: 'icon-list-bullet', label: 'SettingsChapters',            size: 'small'  },
        { type: 'QuizResults',  icon: 'icon-ok-circled',  label: 'GenericQuizResults',          size: 'medium' },
        { type: 'Timelines',    icon: 'icon-tasks',       label: 'GenericTimelines',            size: 'large'  },
        { type: 'CustomHTML',   icon: 'icon-file-code',   label: 'GenericCustomHTML',           size: 'medium' }
    ];

    var configLayoutArea,

        // The content views of each area, by its name.
        contentViews        = { top: [], bottom: [], left: [], right: [], companion: [], circular: [] },

        managedAnnotations  = [],
        managedOverlays     = [],

        HypervideoLayoutContainer = FrameTrail.module('ViewVideo').HypervideoLayoutContainer,
        Hypervideo = FrameTrail.module('Database').hypervideo;


    function areaByName(whichArea) {
        for (var i = 0; i < AREAS.length; i++) {
            if (AREAS[i].name === whichArea) { return AREAS[i]; }
        }
        throw new Error('whichArea is string top/bottom/left/right/companion/circular');
    }

    function allContentViews() {
        return AREAS.reduce(function(list, area) { return list.concat(contentViews[area.name]); }, []);
    }

    function viewTypeOf(type) {
        for (var i = 0; i < VIEW_TYPES.length; i++) {
            if (VIEW_TYPES[i].type === type) { return VIEW_TYPES[i]; }
        }
        return null;
    }

    /**
     * I say whether a layout area takes a view of a type that the Layout Editor drags into it (a tile of the palette,
     * or a view of another area). Only the ring refuses types: it shows one collection (TimedContent), and takes
     * nothing while it has a view. The settings dialog's type cards (ContentView.renderContentViewPreviewEditingUI)
     * and the Edit API's setLayout apply the same rule. Sizes are not asked here: a size the area does not offer
     * becomes medium (ContentView.offersSize / normalizeSize).
     *
     * @method areaTakes
     * @param {String} whichArea
     * @param {String} type
     * @return {Boolean}
     */
    function areaTakes(whichArea, type) {
        if (whichArea === 'circular') {
            return type === 'TimedContent' && !contentViews.circular.length;
        }
        return true;
    }

    // The phone is there when pairing is set up, and wherever there are views for it already.
    function showsCompanionArea() {
        var config = FrameTrail.module('Database').config;
        return !!(config && config.pairingBrokerURL) || contentViews.companion.length > 0;
    }

    // The view the ring around the video shows: the circular area's first, if it is a collection (TimedContent) and not hidden while a phone is paired.
    function circularView() {
        var view = contentViews.circular[0];
        return (view && view.contentViewData.type === 'TimedContent' && !hiddenWhilePaired(view)) ? view : null;
    }


    /* Views that make way for paired phones (a view's hideWhenPaired, ContentView.hidesWhenPaired) */

    // Whether a phone is connected to the player: the test of the pairing button and the PauseController. A phone whose connection dropped does not count.
    function phonesPaired() {
        var pairing = FrameTrail.getState('pairing');
        return !!pairing && pairing.connected > 0;
    }

    // Whether the player hides a view now
    function hiddenWhilePaired(contentView) {
        return contentView.hidesWhenPaired() && phonesPaired();
    }

    // The views of an area the player shows: all but those hidden while a phone is paired. The Layout Editor shows them all.
    function shownViews(whichArea) {
        return contentViews[whichArea].filter(function(contentView) { return !hiddenWhilePaired(contentView); });
    }


    /**
     * I return the geometry of the ring around the video for a space of width × height and a video of the aspect
     * ratio (width / height): FrameTrailRingLayout's, laid out by the circular view (ContentView.computeRingGeometry),
     * with mode 'ring', or 'strip' where the player is narrow or the thumbnails do not fit around the video. Null
     * when there is no ring: no circular collection, its area closed (the layout areas panel, "Start collapsed"),
     * no thumbnails, or an editing mode that hides the layout areas (the Preview and the Layout Editor keep it).
     *
     * @method circularGeometry
     * @param {Number} width
     * @param {Number} height
     * @param {Number} aspect
     * @param {Boolean} narrow
     * @return {Object|null}
     */
    function circularGeometry(width, height, aspect, narrow) {

        var view      = circularView(),
            container = FrameTrail.module('ViewVideo').AreaCircularContainer,
            editMode  = FrameTrail.getState('editMode'),
            shown     = view && container && !container.classList.contains('closed') && view.contentGroups.length > 0
                        && (!editMode || editMode === 'preview' || editMode === 'layout');

        if (!shown) {
            if (view) { view.clearRingGeometry(); }
            return null;
        }

        return view.computeRingGeometry(width, height, aspect, narrow);

    }

    // The top and bottom areas take a size at once, without their transition, while this counts something: see
    // withoutAreaTransitions.
    var areasFrozen = 0;

    function fittedAreaContainers() {
        var ViewVideo = FrameTrail.module('ViewVideo');
        return [ViewVideo.AreaTopContainer, ViewVideo.AreaBottomContainer].filter(Boolean);
    }

    function freezeAreas() {
        if (areasFrozen++ === 0) {
            fittedAreaContainers().forEach(function(el) { el.style.transitionDuration = '0ms'; });
        }
    }

    function thawAreas() {
        if (--areasFrozen === 0) {
            fittedAreaContainers().forEach(function(el) {
                // The sizes written meanwhile are taken before the transition is back
                void el.offsetHeight;
                el.style.transitionDuration = '';
            });
        }
    }

    /**
     * I run a change of the top and bottom areas' sizes that nobody is to see as a movement: the areas take their
     * new sizes at once, without their transition. For the sizes they are shown with first, or again: an area that
     * is as high as its content (ContentView.fitLayoutArea) is measured while it is laid out, which would otherwise
     * start its transition from the size it had a moment before, at the load of a hypervideo.
     *
     * @method withoutAreaTransitions
     * @param {Function} change
     */
    function withoutAreaTransitions(change) {
        freezeAreas();
        try { change(); } finally { thawAreas(); }
    }

    function create() {

        // The views are made, and the Quiz Results views render again at the end of this task (scheduleQuizResultViews):
        // until then the areas take their sizes at once
        freezeAreas();
        Promise.resolve().then(function() { return Promise.resolve(); }).then(thawAreas);

        configLayoutArea = FrameTrail.module('Database').hypervideo.config.layoutArea;

        var companion = !!FrameTrail.getState('companion');

        // A phone shows the companion area's views and nothing else; with none, nothing (what a phone shows is set on purpose).
        AREAS.forEach(function(area) {
            var views = (companion && area.name !== 'companion') ? [] : (configLayoutArea[area.key] || []);
            for (var i = 0; i < views.length; i++) {
                contentViews[area.name].push(new FrameTrail.newObject('ContentView', views[i], area.name));
            }
        });

        // Each view activates itself as it is appended, which leaves an area's last view shown: so it is in the player's areas, and an area that opens with its annotations follows that view until the viewer picks another tab (see activeView). A phone opens on its first view.
        if (contentViews.companion.length) {
            contentViews.companion[0].activateContentView();
        }
        // The ring shows the first view only (see circularView).
        if (contentViews.circular.length) {
            contentViews.circular[0].activateContentView();
        }

        // While a phone is paired, the views that make way for it are hidden from the start (this module is made again with each hypervideo: what it knew of the pairing starts here)
        pairedTabs   = {};
        pairedBefore = phonesPaired();
        syncPairedTabs();

        updateLayoutAreaVisibility();

        updateHiddenTabs();

        updateManagedContent();

        // The areas that are open only while an annotation is active start as the annotations say
        var controller = FrameTrail.module('HypervideoController'),
            model      = FrameTrail.module('HypervideoModel');
        updateAreaOpening(Math.max((controller && controller.currentTime) || 0, (model && model.offsetIn) || 0), true);

        // The views say whether the results of the hypervideo's questions are kept on this device
        var QuizController = FrameTrail.module('QuizController');
        if (QuizController && QuizController.loadResults) { QuizController.loadResults(); }

    }


    // Which layout areas the player shows: those with views it shows (see shownViews)
    function areaVisibility() {
        return {
            top:      shownViews('top').length != 0,
            bottom:   shownViews('bottom').length != 0,
            left:     shownViews('left').length != 0,
            // On the phone the right area's container holds the companion area's views.
            right:    shownViews('right').length != 0 || (!!FrameTrail.getState('companion') && contentViews.companion.length != 0),
            circular: !FrameTrail.getState('companion') && !!circularView()
        };
    }

    function updateLayoutAreaVisibility() {

        var visible = areaVisibility();

        FrameTrail.changeState('hv_config_areaTopVisible', visible.top);
        FrameTrail.changeState('hv_config_areaBottomVisible', visible.bottom);
        FrameTrail.changeState('hv_config_areaLeftVisible', visible.left);
        FrameTrail.changeState('hv_config_areaRightVisible', visible.right);
        FrameTrail.changeState('hv_config_areaCircularVisible', visible.circular);

    }


    function updateHiddenTabs() {

        var ViewVideo = FrameTrail.module('ViewVideo');

        // One view without name and icon has no tab bar: in the player of the views it shows (an area whose views are all hidden is hidden, and keeps its bar as it is with them), in the Layout Editor of all
        function oneBareView(views) {
            return views.length === 1 && !views[0].contentViewData.name && !views[0].contentViewData.icon;
        }

        AREAS.forEach(function(area) {
            var container = ViewVideo['Area' + area.cap + 'Container'],
                shown     = shownViews(area.name);

            if (container) {
                container.classList.toggle('hiddenTabs', oneBareView(shown.length ? shown : contentViews[area.name]));
            }

            // Also update layout editor preview area
            var previewArea = HypervideoLayoutContainer.querySelector('.layoutArea[data-area="' + area.key + '"]');
            if (previewArea) {
                previewArea.classList.toggle('hiddenTabs', oneBareView(contentViews[area.name]));
            }
        });

    }


    // Per area, the view whose tab was shown when the player hid it, and the view it shows instead: { view, instead }
    var pairedTabs = {};

    // The view in an area's shown tab, hidden or not (activeView leaves out a hidden one)
    function tabShownIn(whichArea) {
        var views = contentViews[whichArea];
        for (var i = 0; i < views.length; i++) {
            if (views[i].isActiveView()) { return views[i]; }
        }
        return null;
    }

    /**
     * I give the tabs of the player's areas to the views it shows (see shownViews): a hidden view's tab is hidden, and
     * where it was the tab shown, the tab beside it (before it, else after it, of those shown) is shown instead. When
     * the view is shown again, its tab is the one shown again, unless the viewer picked another tab meanwhile. In an
     * area whose views are all hidden the tab stays (the area is hidden). Not the phone's views, never hidden, and not
     * the ring, which has no tabs (circularView).
     *
     * @method syncPairedTabs
     * @private
     */
    function syncPairedTabs() {

        AREAS.forEach(function(area) {

            if (area.name === 'companion' || area.name === 'circular') { return; }

            var views  = contentViews[area.name],
                active = tabShownIn(area.name),
                memo   = pairedTabs[area.name];

            views.forEach(function(contentView) {
                if (contentView.contentViewTab) { contentView.contentViewTab.hidden = hiddenWhilePaired(contentView); }
            });

            if (active && hiddenWhilePaired(active)) {

                var index   = views.indexOf(active),
                    instead = null,
                    i;
                for (i = index - 1; i >= 0 && !instead; i--) {
                    if (!hiddenWhilePaired(views[i])) { instead = views[i]; }
                }
                for (i = index + 1; i < views.length && !instead; i++) {
                    if (!hiddenWhilePaired(views[i])) { instead = views[i]; }
                }

                pairedTabs[area.name] = { view: memo ? memo.view : active, instead: instead };

                if (instead) { instead.activateContentView(); }

            } else if (memo && !hiddenWhilePaired(memo.view)) {

                delete pairedTabs[area.name];

                if (active === memo.instead && views.indexOf(memo.view) >= 0) { memo.view.activateContentView(); }

            }

        });

    }

    /**
     * I hide the views of the player that make way for paired phones (ContentView.hidesWhenPaired) while a phone is
     * paired, and show them again once none is: their tabs (syncPairedTabs), and an area, or the ring, with no view
     * left that the player shows (an editing mode keeps the areas hidden all the same). The Layout Editor shows every view. Called when the pairing changes, and when a
     * view's setting changes (ContentView.updateContent); whoever makes or moves views calls syncPairedTabs.
     *
     * @method updatePairedViews
     * @param {Boolean} [glide] a change the viewer sees: the video glides where an area appears or goes
     */
    function updatePairedViews(glide) {

        var visible  = areaVisibility(),
            editMode = FrameTrail.getState('editMode'),
            changed  = ['Top', 'Bottom', 'Left', 'Right', 'Circular'].some(function(cap) {
                return !!FrameTrail.getState('hv_config_area' + cap + 'Visible') !== visible[cap.toLowerCase()];
            });

        // An area appears or goes at once (display): the video glides to its new place (ViewVideo.glideVideo)
        if (glide && changed && (!editMode || editMode === 'preview')) {
            FrameTrail.module('ViewVideo').glideVideo();
        }

        syncPairedTabs();

        // Only where an area changes: a change of these states also sends open details back (slidePosition)
        if (changed) { updateLayoutAreaVisibility(); }

        updateHiddenTabs();

    }

    // Whether a phone was paired when the views last followed the pairing state
    var pairedBefore = false;

    function onPairingChanged() {

        var paired = phonesPaired();

        if (paired === pairedBefore) { return; }

        pairedBefore = paired;

        if (FrameTrail.getState('companion') || !allContentViews().some(function(contentView) { return contentView.hidesWhenPaired(); })) { return; }

        updatePairedViews(true);

        // The areas that open with their annotations follow the tabs shown now, and what is on screen has changed (pauses, quizzes)
        var controller = FrameTrail.module('HypervideoController');
        if (controller) { updateTimedStateOfContentViews(controller.currentTime); }

    }


    // A view made or moved into an area activates itself: one that the player hides there while a phone is paired gives the tab back to the view shown before, and syncPairedTabs hides its tab.
    function keepShownTab(contentView, tabBefore) {
        if (hiddenWhilePaired(contentView) && tabBefore && tabBefore !== contentView && !hiddenWhilePaired(tabBefore)
            && contentViews[contentView.whichArea].indexOf(tabBefore) >= 0) {
            tabBefore.activateContentView();
        }
        syncPairedTabs();
    }


    function createContentView(whichArea, templateContentViewData, renderPreview, skipUndo) {

        cancelLayoutDrag();

        var area = areaByName(whichArea),
            arrayOfContentViews = contentViews[area.name],
            tabBefore = tabShownIn(area.name);

        var newContentView = new FrameTrail.newObject('ContentView', templateContentViewData, whichArea)

        arrayOfContentViews.push(newContentView);

        // A view the player hides while a phone is paired (an undo of a deletion) does not take the area's tab
        keepShownTab(newContentView, tabBefore);

        // The companion area is often not stored yet: its first view makes it.
        if (!Array.isArray(configLayoutArea[area.key])) {
            configLayoutArea[area.key] = [];
        }
        configLayoutArea[area.key].push(newContentView.contentViewData);

        updateManagedContent();

        if (renderPreview) {
            newContentView.renderContentViewPreview(true);
        }

        updateLayoutAreaVisibility();
        updateHiddenTabs();

        return newContentView;

    }


    /**
     * I take a view out of the tabs of its area, in the player and in the Layout Editor's preview, while it is still
     * in its area: where it is the tab shown, the tab beside it (before it, else after it) is to be shown instead, and
     * an area left without views says so at once. I return what is to be done once the view is out (for a view that is
     * removed or moved, by the delete button, an undo or a drag alike).
     *
     * @method leaveTabs
     * @private
     * @param {ContentView} contentView
     * @return {Function}
     */
    function leaveTabs(contentView) {

        var list           = contentViews[contentView.whichArea],
            index          = list.indexOf(contentView),
            // The Layout Editor shows every view; the player shows the tab of a view it does not hide while a phone is paired, if it has one (see shownViews)
            shownList      = list.filter(function(other) { return other === contentView || !hiddenWhilePaired(other); }),
            shownIndex     = shownList.indexOf(contentView),
            neighbour      = list[index - 1] || list[index + 1] || null,
            shownNeighbour = shownList[shownIndex - 1] || shownList[shownIndex + 1] || neighbour,
            shown          = contentView.isActiveView(),
            shownInPreview = !!(contentView.contentViewPreviewElement && contentView.contentViewPreviewElement.classList.contains('active'));

        if (!neighbour) {
            contentView.resizeLayoutArea(true, true);
            if (contentView.contentViewPreviewElement) { contentView.resizeLayoutAreaPreview(true); }
        }

        return function() {
            if (!neighbour) { return; }
            if (shown)          { shownNeighbour.activateContentView(); }
            if (shownInPreview) { neighbour.activateContentViewPreview(); }
        };

    }


    function removeContentView(contentViewToRemove, skipUndo) {

        cancelLayoutDrag();

        // Capture data before removal for undo
        var contentViewData = JSON.parse(JSON.stringify(contentViewToRemove.contentViewData)),
            whichArea = contentViewToRemove.whichArea,
            area = areaByName(whichArea);

        var layoutAreaToRemovefrom = contentViews[area.name];

        // Also remove from config
        var configIndex = (configLayoutArea[area.key] || []).indexOf(contentViewToRemove.contentViewData);
        if (configIndex > -1) {
            configLayoutArea[area.key].splice(configIndex, 1);
        }

        var afterLeaving = leaveTabs(contentViewToRemove);

        contentViewToRemove.contentCollection.forEach(function(contentItem) {
            contentViewToRemove.removeContentCollectionElements(contentItem);
        });
        contentViewToRemove.removeDOMElement();

        layoutAreaToRemovefrom.splice(
            layoutAreaToRemovefrom.indexOf(contentViewToRemove),
            1
        );

        afterLeaving();

        updateManagedContent();

        updateLayoutAreaVisibility();
        updateHiddenTabs();

        FrameTrail.module('HypervideoModel').newUnsavedChange('layout');

        // Register undo command
        if (!skipUndo) {
            var labels = FrameTrail.module('Localization').labels;
            FrameTrail.module('UndoManager').register({
                category: 'layout',
                description: labels['SidebarLayoutEditor'] + ' ' + labels['GenericDelete'],
                undo: function() {
                    var restoredContentView = createContentView(whichArea, contentViewData, true, true);
                    FrameTrail.module('HypervideoModel').newUnsavedChange('layout');
                },
                redo: function() {
                    // Find the content view by matching data
                    var contentViewsArray = contentViews[whichArea];
                    for (var i = 0; i < contentViewsArray.length; i++) {
                        if (JSON.stringify(contentViewsArray[i].contentViewData) === JSON.stringify(contentViewData)) {
                            removeContentView(contentViewsArray[i], true);
                            break;
                        }
                    }
                }
            });
        }

    }


    /**
     * I replace the content views of a layout area with new ones made from their data, and return the data of the ones I removed. In the layout editor the preview follows.
     *
     * @method setContentViews
     * @param {String} whichArea - top, bottom, left, right, companion or circular
     * @param {Array} contentViewsData
     * @return {Array}
     */
    function setContentViews(whichArea, contentViewsData) {

        cancelLayoutDrag();

        var arrayOfContentViews = contentViews[areaByName(whichArea).name];

        var previous = arrayOfContentViews.map(function(contentView) {
            return JSON.parse(JSON.stringify(contentView.contentViewData));
        });

        arrayOfContentViews.slice().forEach(function(contentView) {
            removeContentView(contentView, true);
        });

        contentViewsData.forEach(function(contentViewData) {
            createContentView(whichArea, JSON.parse(JSON.stringify(contentViewData)), false, true);
        });

        var editMode = FrameTrail.getState('editMode');

        // The other editing modes keep the areas hidden (ViewVideo's hv_config_area…Visible handlers)
        if (editMode === 'layout') {
            initLayoutEditor();
        }

        updateTimedStateOfContentViews(FrameTrail.module('HypervideoController').currentTime);

        FrameTrail.module('HypervideoModel').newUnsavedChange('layout');

        return previous;

    }


    /**
     * I put the elements of a layout area's views in the order of its views (contentViews): in the player's area
     * (tabs, containers, details) and, while the Layout Editor shows the area, in its preview (tabs, blocks).
     * appendChild moves what is there.
     *
     * @method orderAreaDOM
     * @param {String} whichArea
     */
    function orderAreaDOM(whichArea) {

        var area             = areaByName(whichArea),
            ViewVideo        = FrameTrail.module('ViewVideo'),
            areaContainer    = ViewVideo['Area' + area.cap + 'Container'],
            detailsContainer = ViewVideo['Area' + area.cap + 'Details'],
            tabs             = areaContainer && areaContainer.querySelector('.layoutAreaTabs'),
            contents         = areaContainer && areaContainer.querySelector('.layoutAreaContent'),
            previewArea      = HypervideoLayoutContainer.querySelector('.layoutEditor .layoutArea[data-area="' + area.key + '"]'),
            previewTabs      = previewArea && previewArea.querySelector('.layoutAreaTabs'),
            previewContents  = previewArea && previewArea.querySelector('.layoutAreaContent');

        contentViews[area.name].forEach(function(cv) {
            if (tabs && cv.contentViewTab)                                { tabs.appendChild(cv.contentViewTab); }
            if (contents && cv.contentViewContainer)                      { contents.appendChild(cv.contentViewContainer); }
            if (detailsContainer && cv.contentViewDetailsContainer)       { detailsContainer.appendChild(cv.contentViewDetailsContainer); }
            if (previewTabs && cv.contentViewPreviewTab)                  { previewTabs.appendChild(cv.contentViewPreviewTab); }
            if (previewContents && cv.contentViewPreviewElement)          { previewContents.appendChild(cv.contentViewPreviewElement); }
        });

    }


    // The stored layout follows the views of an area, in their order. An optional area that was never stored and has
    // no views stays so (see getLayoutAreaData).
    function syncConfig(whichArea) {
        var area = areaByName(whichArea);
        if (!configLayoutArea || (!Array.isArray(configLayoutArea[area.key]) && !contentViews[area.name].length)) { return; }
        configLayoutArea[area.key] = contentViews[area.name].map(function(contentView) { return contentView.contentViewData; });
    }


    /**
     * I move a view to another place in its layout area.
     *
     * @method reorderContentView
     * @param {String} whichArea
     * @param {Number} oldIndex
     * @param {Number} newIndex
     */
    function reorderContentView(whichArea, oldIndex, newIndex) {

        cancelLayoutDrag();

        var contentViewsArray = contentViews[areaByName(whichArea).name];

        newIndex = Math.max(0, Math.min(contentViewsArray.length - 1, newIndex));

        if (oldIndex === newIndex || !contentViewsArray[oldIndex]) { return; }

        contentViewsArray.splice(newIndex, 0, contentViewsArray.splice(oldIndex, 1)[0]);

        syncConfig(whichArea);
        orderAreaDOM(whichArea);

        FrameTrail.module('HypervideoModel').newUnsavedChange('layout');

    }


    /**
     * I move a view to a place (toIndex) in a layout area: within its own area, I reorder it; into another one, it is
     * the same view (ContentView.moveToArea), made again there, the active tab of its new area. Its old area shows the
     * tab beside it where it showed this one. With data, the view takes that data first (an undo gives back what it
     * was before). Nothing happens, and I answer false, for a view that is no longer in its area and for an area that
     * does not take it (areaTakes). Everything is done at once, in this call.
     *
     * @method moveContentView
     * @param {ContentView} contentView
     * @param {String} toArea
     * @param {Number} toIndex
     * @param {Object} [data]
     * @return {Boolean} whether anything changed
     */
    function moveContentView(contentView, toArea, toIndex, data) {

        cancelLayoutDrag();

        var fromArea  = contentView && contentView.whichArea,
            from      = fromArea ? contentViews[areaByName(fromArea).name] : null,
            fromIndex = from ? from.indexOf(contentView) : -1,
            to        = contentViews[areaByName(toArea).name],
            HypervideoModel = FrameTrail.module('HypervideoModel');

        if (fromIndex < 0) { return false; }

        if (fromArea === toArea) {
            toIndex = Math.max(0, Math.min(to.length - 1, toIndex));
            if (data) {
                contentView.contentViewData = contentView.normalizeSize(data);
                if (contentView.contentViewPreviewElement) { contentView.updateContentViewPreview(); }
                contentView.updateContent();
                syncConfig(fromArea);
                HypervideoModel.newUnsavedChange('layout');
            }
            if (toIndex !== fromIndex) {
                reorderContentView(fromArea, fromIndex, toIndex);
            }
            return toIndex !== fromIndex || !!data;
        }

        if (!areaTakes(toArea, (data || contentView.contentViewData).type)) { return false; }

        var ViewVideo     = FrameTrail.module('ViewVideo'),
            fromContainer = ViewVideo['Area' + areaByName(fromArea).cap + 'Container'],
            startsClosed  = function(view) { return !!view.contentViewData.initClosed && !view.opensWhenActive(); },
            closedByIt    = startsClosed(contentView),
            tabBefore     = tabShownIn(toArea),
            afterLeaving  = leaveTabs(contentView);

        from.splice(fromIndex, 1);

        if (data) { contentView.contentViewData = data; }
        contentView.moveToArea(toArea);

        to.splice(Math.max(0, Math.min(to.length, toIndex)), 0, contentView);

        // The Layout Editor shows the view in its new area, as its active tab; a phone it does not show yet (no
        // pairing set up, no views when it was opened) appears with the editor made again
        var rebuildEditor = false;
        if (FrameTrail.getState('editMode') === 'layout' && HypervideoLayoutContainer.querySelector('.layoutEditor')) {
            if (contentView.getLayoutAreaPreviewContainer()) {
                contentView.renderContentViewPreview();
            } else {
                rebuildEditor = true;
            }
        }

        orderAreaDOM(toArea);

        afterLeaving();

        // A view the player hides in its new area while a phone is paired (from the phone, say) leaves the area's tab as it was
        keepShownTab(contentView, tabBefore);

        // The area it left starts as its other views say, as after a reload ("Start collapsed")
        if (closedByIt && fromContainer && !from.some(startsClosed)) {
            fromContainer.classList.remove('closed');
        }

        syncConfig(fromArea);
        syncConfig(toArea);

        updateManagedContent();
        updateLayoutAreaVisibility();
        updateHiddenTabs();

        if (rebuildEditor) { initLayoutEditor(); }

        updateTimedStateOfContentViews(FrameTrail.module('HypervideoController').currentTime);

        HypervideoModel.newUnsavedChange('layout');

        return true;

    }


    /**
     * I register the undo step of a move (moveContentView) that has been done: the view, where it was and where it
     * is, and its data before and after (a size its new area does not offer has become medium). A view that is not
     * the same object any more (the Edit API replaces an area's views) is found by its data, as the undo steps of
     * adding and deleting a view find theirs.
     *
     * @method registerMoveUndo
     * @private
     */
    function registerMoveUndo(contentView, fromArea, fromIndex, toArea, toIndex, dataBefore) {

        var before = JSON.parse(JSON.stringify(dataBefore)),
            after  = JSON.parse(JSON.stringify(contentView.contentViewData)),
            labels = FrameTrail.module('Localization').labels;

        function find(whichArea, data) {
            var list = contentViews[whichArea];
            if (list.indexOf(contentView) >= 0) { return contentView; }
            var json = JSON.stringify(data);
            for (var i = 0; i < list.length; i++) {
                if (JSON.stringify(list[i].contentViewData) === json) { return list[i]; }
            }
            return null;
        }

        FrameTrail.module('UndoManager').register({
            category: 'layout',
            description: labels['SidebarLayoutEditor'] + ' ' + labels['GenericMove'],
            undo: function() {
                var view = find(toArea, after);
                if (view) { contentView = view; moveContentView(view, fromArea, fromIndex, JSON.parse(JSON.stringify(before))); }
            },
            redo: function() {
                var view = find(fromArea, before);
                if (view) { contentView = view; moveContentView(view, toArea, toIndex, JSON.parse(JSON.stringify(after))); }
            }
        });

    }


    function updateManagedContent() {

        managedAnnotations = [];
        managedOverlays    = [];

        allContentViews().forEach(function(contentView) {
            for (var k in contentView.contentCollection) {
                var item = contentView.contentCollection[k];
                if (item.overlayElement) {
                    managedOverlays.push([item, contentView]);
                } else {
                    managedAnnotations.push([item, contentView]);
                }
            }
        });

        // Which questions there are depends on what the collection views show
        scheduleQuizResultViews();

    }


    /* Quiz Results views */

    function quizResultViews() {
        return allContentViews().filter(function(contentView) { return contentView.contentViewData.type === 'QuizResults'; });
    }

    /**
     * I say whether a collection view (TimedContent) of the layout shows an annotation: around the video or on the
     * phones, on screen or not. A quiz annotation that none shows is never asked (see viewsShowing).
     *
     * @method isInCollectionView
     * @param {Annotation} annotation
     * @return {Boolean}
     */
    function isInCollectionView(annotation) {
        return managedAnnotations.some(function(pair) {
            return pair[0] === annotation && pair[1].contentViewData.type === 'TimedContent';
        });
    }

    /**
     * I say whether the results of the hypervideo's questions are kept on this device: when one of its Quiz Results
     * views says so (rememberQuizResults). The results are the hypervideo's, not a view's.
     *
     * @method quizResultsRemembered
     * @return {Boolean}
     */
    function quizResultsRemembered() {
        return quizResultViews().some(function(contentView) { return contentView.contentViewData.rememberQuizResults === true; });
    }

    /**
     * I let the Quiz Results views show a new result: only their dots and score change (QuizController).
     *
     * @method updateQuizResultViews
     */
    function updateQuizResultViews() {
        quizResultViews().forEach(function(contentView) { contentView.updateQuizResultStates(); });
    }

    // The Quiz Results views are rendered again once whatever changed the views, their contents or the chapters is
    // done: a view is made before it is in my lists, and before the views after it exist. Once, however many
    // changes come together. A microtask, not a timer: HypervideoModel.updateHypervideo() clears every timer.
    var quizResultsScheduled = false;

    function scheduleQuizResultViews() {

        if (quizResultsScheduled) { return; }
        quizResultsScheduled = true;

        Promise.resolve().then(function() {

            quizResultsScheduled = false;

            var views = quizResultViews();
            if (!views.length) { return; }

            views.forEach(function(contentView) { contentView.renderQuizResults(); });

            // A view's "remember" setting may be what changed
            var QuizController = FrameTrail.module('QuizController');
            if (QuizController && QuizController.storeResults) { QuizController.storeResults(); }

        });

    }


    function updateContentInContentViews() {

        allContentViews().forEach(function(contentView) {
            contentView.updateContent(true);
        });

        var currentTime = FrameTrail.module('HypervideoController').currentTime;
        updateTimedStateOfContentViews(currentTime);

        // The areas come back as large as their content is now (after an edit mode, which hides them)
        fitAreas(true);
    }


    /**
     * I make every layout area as large as its active view's content, for the views that are (see
     * ContentView.fitLayoutArea). With instant the areas take their sizes at once, without their transition: for
     * the moments in which they are shown for the first time or again (a hypervideo is opened, the video view comes
     * back, an edit mode is left), when nobody has seen them at another size.
     *
     * @method fitAreas
     * @param {Boolean} instant
     */
    function fitAreas(instant) {

        function fit() {
            AREAS.forEach(function(area) {
                for (var i = 0; i < contentViews[area.name].length; i++) {
                    if (contentViews[area.name][i].syncLayoutArea()) {
                        contentViews[area.name][i].fitLayoutArea();
                        break;
                    }
                }
            });
        }

        if (instant) { withoutAreaTransitions(fit); } else { fit(); }

    }


    /**
     * I re-render only the ContentViews of type "Chapters".
     *
     * Chapter edits funnel through HypervideoController.updateChapterDisplay(),
     * which fires on every add, delete, start change and drag end. Re-rendering
     * every ContentView there would rebuild all annotation collections on each
     * of those, so I narrow the refresh to the views that actually show chapters.
     *
     * @method updateChaptersContentViews
     */
    function updateChaptersContentViews() {

        var found = false;

        // A Quiz Results view lists its questions by chapter
        scheduleQuizResultViews();

        allContentViews().forEach(function(contentView) {
            if (contentView.contentViewData.type === 'Chapters') {
                contentView.updateContent(true);
                found = true;
            }
        });

        if (!found) { return; }

        updateTimedStateOfContentViews(FrameTrail.module('HypervideoController').currentTime);
    }


    /**
     * I re-render only the ContentViews of type "Transcript", after the subtitles of a language changed
     * (HypervideoModel.setSubtitles()). A view that names no transcript shows the first one, so a change of
     * any language can change what it shows.
     *
     * @method updateTranscriptContentViews
     */
    function updateTranscriptContentViews() {

        var found = false;

        allContentViews().forEach(function(contentView) {
            if (contentView.contentViewData.type === 'Transcript') {
                contentView.updateContent(true);
                found = true;
            }
        });

        if (!found) { return; }

        updateTimedStateOfContentViews(FrameTrail.module('HypervideoController').currentTime);
    }


    /**
     * The viewer's variables changed, or whether conditions count (editing or not): the lists of
     * annotations are made again, as an annotation with a condition is in them only while it holds.
     * Nothing happens for a hypervideo without such annotations.
     *
     * @method conditionsChanged
     */
    function conditionsChanged() {

        var annotations = FrameTrail.module('HypervideoModel').annotations || [],
            conditional = annotations.some(function(annotation) { return annotation.data && annotation.data.condition; }),
            // Subtitle cues carry their condition as their identifier, written as JSON
            subtitles   = FrameTrail.module('Database').subtitles || {},
            cues        = Object.keys(subtitles).some(function(language) {
                return (subtitles[language].cues || []).some(function(cue) { return typeof cue.id === 'string' && cue.id.charAt(0) === '{'; });
            });

        if (!conditional && !cues) { return; }

        allContentViews().forEach(function(contentView) {
            var type = contentView.contentViewData.type;
            if ((conditional && (type === 'TimedContent' || type === 'Timelines')) || (cues && type === 'Transcript')) {
                contentView.updateContent(true);
            }
        });

        fitAreas(false);

    }


    function updateTimedStateOfContentViews(currentTime) {

        var Variables = FrameTrail.module('Variables');

        for (var idx in managedAnnotations) {
            var annotation  = managedAnnotations[idx][0],
                contentView = managedAnnotations[idx][1];

            if (    annotation.data.start <= currentTime
                 && annotation.data.end   >= currentTime
                 && (!Variables || Variables.shows(annotation.data))) {

                if (!annotation.activeStateInContentView(contentView)) {
                    annotation.setActiveInContentView(contentView);
                }

            } else {

                if (annotation.activeStateInContentView(contentView)) {
                    annotation.setInactiveInContentView(contentView);
                }

            }

        }

        for (var idx in managedOverlays) {
            var overlay     = managedOverlays[idx][0],
                contentView = managedOverlays[idx][1];

            if (    overlay.data.start <= currentTime
                 && overlay.data.end   >= currentTime
                 && (!Variables || Variables.shows(overlay.data))) {

                if (!overlay.activeStateInContentView(contentView)) {
                    overlay.setActiveInContentView(contentView);
                }

            } else {

                if (overlay.activeStateInContentView(contentView)) {
                    overlay.setInactiveInContentView(contentView);
                }

            }

        }

        // Before the views follow the playback, and before the PauseController asks which annotations are shown
        updateAreaOpening(currentTime);

        allContentViews().forEach(function(contentView) {
            contentView.updateTimedStateOfContentViews(currentTime);
        });

    }


    /* Areas that are open only while an annotation is active (a collection view's openWhenActive) */

    // The areas that can be: all but the phones' (a phone has no area to open).
    var OPENING_AREAS = ['top', 'bottom', 'left', 'right', 'circular'],

        // What was decided for each of them (FrameTrailAreaOpening.step), by its name
        areaOpening      = {},
        // The areas I opened and closed for their annotations, also once their views have lost the option
        automaticAreas   = {},
        areaOpeningTimer = null;

    /**
     * I return the views of an area that open it only while one of their annotations is active. In the circular area only the view the ring shows counts.
     *
     * @method openingViews
     * @param {String} whichArea
     * @return {Array}
     */
    function openingViews(whichArea) {

        var views = (whichArea === 'circular') ? (circularView() ? [circularView()] : []) : shownViews(whichArea);

        return views.filter(function(contentView) { return contentView.opensWhenActive(); });

    }

    /**
     * I return the view in an area's active tab, or null: the view an area that opens with its annotations follows. In the circular area the view the ring shows.
     *
     * Only the viewer changes the tab. When a hypervideo is made, a player area shows its last view (each view activates itself as it is appended), a phone and the ring their first (see create).
     *
     * @method activeView
     * @param {String} whichArea
     * @return {ContentView|null}
     */
    function activeView(whichArea) {

        if (whichArea === 'circular') { return circularView(); }

        var view = tabShownIn(whichArea);

        // A view hidden while a phone is paired is the shown tab only where all of its area's views are, and the area is hidden
        return (view && !hiddenWhilePaired(view)) ? view : null;

    }

    // Whether the viewer uses an area right now: closing it waits for them.
    function viewerUsesArea(whichArea) {

        var ViewVideo = FrameTrail.module('ViewVideo'),
            area      = areaByName(whichArea);

        // Details slid open over the video: closing an area closes them
        if (ViewVideo.shownDetails) { return true; }

        // Somebody looks around in a view: the views stop following the playback for the same reason
        if (contentViews[whichArea].some(function(contentView) { return contentView.isMouseOver; })) { return true; }

        // On a touch device a tap leaves the browser thinking the pointer is still there
        if (FrameTrail.isTouchPrimary()) { return false; }

        return [ViewVideo['Area' + area.cap + 'Container'], ViewVideo['Area' + area.cap + 'Details']].some(function(element) {
            return !!element && element.matches(':hover');
        });

    }

    function setAreaOpen(whichArea, container, open, direct) {

        // While the hypervideo is made, and in the editing modes that hide the areas, only the class is set (as "Start collapsed" does); the layout follows when the areas are shown. The same where the call does nothing, as for an area that has just lost its last view.
        if (direct || !FrameTrail.module('ViewVideo').setLayoutAreaOpen(whichArea, open, true)) {
            container.classList.toggle('closed', !open);
        }

    }

    /**
     * I open and close the layout areas whose collection views say so (openWhenActive): an area is open while an annotation of the view in its active tab is active, across gaps up to that view's openGap. The views in the other tabs neither open it nor keep it open, and when the active tab's view does not have the option, I do nothing. I never change the tab. The rules are FrameTrailAreaOpening's.
     *
     * I only act when what the annotations want changes, so an area the viewer or event code opened or closed (ViewVideo.setLayoutAreaOpen) stays that way until the next change. A tab the viewer picks is such a change: its view's annotations count from then on. Closing waits while the viewer uses the area; a timer asks again then, as nothing else does while the video is paused.
     *
     * Not on a phone. Not in the editing modes other than Preview, which hide the areas: what was decided is forgotten there, so the areas are as their annotations say when they are shown again.
     *
     * @method updateAreaOpening
     * @param {Number} currentTime
     * @param {Boolean} [direct] the hypervideo is being made: set the areas' classes, the layout follows
     */
    function updateAreaOpening(currentTime, direct) {

        if (FrameTrail.getState('companion')) { return; }

        var ViewVideo = FrameTrail.module('ViewVideo'),
            Opening   = window.FrameTrailAreaOpening,
            editMode  = FrameTrail.getState('editMode'),
            editing   = !!editMode && editMode !== 'preview',
            held      = false;

        OPENING_AREAS.forEach(function(whichArea) {

            var container = ViewVideo['Area' + areaByName(whichArea).cap + 'Container'];

            if (!container) { return; }

            if (!openingViews(whichArea).length) {
                // The option is gone from the area: it is as its views start it again
                if (automaticAreas[whichArea]) {
                    delete automaticAreas[whichArea];
                    delete areaOpening[whichArea];
                    setAreaOpen(whichArea, container, !contentViews[whichArea].some(function(contentView) {
                        return !!contentView.contentViewData.initClosed;
                    }), direct || editing);
                }
                return;
            }

            automaticAreas[whichArea] = true;

            if (editing) {
                delete areaOpening[whichArea];
                return;
            }

            // The view in the active tab; one without the option is followed by nobody (view null)
            var active  = activeView(whichArea),
                follows = !!active && active.opensWhenActive(),
                facts   = follows ? Opening.at({
                    gap:   active.contentViewData.openGap,
                    spans: active.contentCollection.map(function(item) {
                        return { start: item.data.start, end: item.data.end };
                    })
                }, currentTime) : { window: null };

            facts.view = follows ? contentViews[whichArea].indexOf(active) : null;
            facts.busy = !container.classList.contains('closed') && viewerUsesArea(whichArea);

            var decision = Opening.step(areaOpening[whichArea], facts);

            areaOpening[whichArea] = decision.state;

            if (decision.open !== null) {
                setAreaOpen(whichArea, container, decision.open, direct);
            }

            held = held || decision.held;

        });

        if (held && !areaOpeningTimer) {
            areaOpeningTimer = window.setInterval(function() {
                updateTimedStateOfContentViews(FrameTrail.module('HypervideoController').currentTime);
            }, 500);
        } else if (!held && areaOpeningTimer) {
            window.clearInterval(areaOpeningTimer);
            areaOpeningTimer = null;
        }

    }

    /**
     * I return the collection views (TimedContent) that show an annotation: { player, companion }. A view of the
     * player counts while someone sees it: its area open and rendered, the view its area's active tab (in the circular
     * area, the ring's view). The views for a paired phone count as they are; whether a phone is paired is the
     * caller's question. Timelines views show a bar, not the annotation, and do not count.
     *
     * @method viewsShowing
     * @param {Annotation} annotation
     * @return {Object} { player: [ContentView], companion: [ContentView] }
     */
    function viewsShowing(annotation) {

        var shown = { player: [], companion: [] };

        managedAnnotations.forEach(function(pair) {
            var contentView = pair[1];
            if (pair[0] !== annotation || contentView.contentViewData.type !== 'TimedContent') { return; }
            if (contentView.whichArea === 'companion') {
                shown.companion.push(contentView);
            } else if (isOnScreen(contentView)) {
                shown.player.push(contentView);
            }
        });

        return shown;

    }

    function isOnScreen(contentView) {

        if (hiddenWhilePaired(contentView)) { return false; }

        if (contentView.whichArea === 'circular' && contentView !== circularView()) { return false; }

        var area = contentView.getLayoutAreaContainer();
        if (!area || area.classList.contains('closed') || !area.getClientRects().length) { return false; }

        return !contentView.contentViewContainer || contentView.contentViewContainer.classList.contains('active');

    }

    /* Dragging in the Layout Editor

       One drag at a time: a tile of the palette (a new view), or a view, by its tab or by its block (the preview of
       the view). interact.js follows the pointer; where the drag would go is worked out at every move from the
       editor as it is laid out then (targetAt), never from sizes measured before (the areas may still be moving
       after the last drop). Nothing changes while the drag runs: when it ends, it is cleaned up first and then
       done, through createContentView, moveContentView or reorderContentView, and the editor follows from
       contentViews. Any other change of the layout meanwhile (an undo, the Edit API, another edit mode) ends the
       drag without a change (cancelLayoutDrag), and so does a settings dialog that opens or is open. */

    var layoutDrag          = null,
        layoutInteractables = [],
        // A press moves this far before it is a drag: a click on a tab that moved a little still picks the tab
        DRAG_THRESHOLD      = 5,
        // How far beside a bar of tabs the pointer still drops between them
        TAB_BAND            = 8;

    function areaByKey(key) {
        for (var i = 0; i < AREAS.length; i++) {
            if (AREAS[i].key === key) { return AREAS[i]; }
        }
        return null;
    }

    // Whether a drag may start: one at a time, none while the edit API works or a settings dialog opens or is open
    function mayStartLayoutDrag() {
        return !layoutDrag && !FrameTrail.getState('editBusy') && FrameTrail.getState('editMode') === 'layout'
            && !allContentViews().some(function(contentView) { return contentView._settingsPending; });
    }

    // Whether the running drag can be dropped into an area. A view's own area takes it where it has other views to
    // move between (see targetAt).
    function layoutDragTakenBy(whichArea) {
        var drag = layoutDrag;
        if (drag.view && drag.view.whichArea === whichArea) {
            return contentViews[whichArea].length > 1;
        }
        return areaTakes(whichArea, drag.type);
    }

    // The tabs of a preview area between which a view can be dropped: those shown, without the dragged one and its ghost
    function previewTabsOf(areaElement) {
        if (areaElement.classList.contains('hiddenTabs')) { return []; }
        var bar = areaElement.querySelector(':scope > .layoutAreaTabs');
        if (!bar) { return []; }
        return Array.from(bar.children).filter(function(el) {
            return el.classList.contains('contentViewTab')
                && el !== (layoutDrag.view && layoutDrag.view.contentViewPreviewTab)
                && !el.classList.contains('layoutEditorDragGhost');
        });
    }

    /**
     * I work out where the running drag would be dropped at a point of the window: the area there, if it takes the
     * drag, and the place among its views. A tile goes after the area's views. A view goes between the tabs where the
     * pointer is beside them (the bars of the left and right areas are turned, their tabs run upwards), else after
     * the views of another area; in its own area only between the tabs. Null for nowhere, and for a place that
     * changes nothing.
     *
     * @method targetAt
     * @private
     * @param {Number} x
     * @param {Number} y
     * @return {Object|null} { area, element, index, tabs }
     */
    function targetAt(x, y) {

        var drag   = layoutDrag,
            hit    = document.elementFromPoint(x, y),
            areaEl = hit && hit.closest('.layoutEditor .layoutArea[data-area]'),
            area   = areaEl && HypervideoLayoutContainer.contains(areaEl) && areaByKey(areaEl.getAttribute('data-area'));

        if (!area || !layoutDragTakenBy(area.name)) { return null; }

        var target = { area: area.name, element: areaEl, index: contentViews[area.name].length, tabs: false };

        if (drag.kind === 'template') { return target; }

        var own      = drag.view.whichArea === area.name,
            tabs     = previewTabsOf(areaEl),
            vertical = (area.name === 'left' || area.name === 'right');

        if (tabs.length) {
            var rects = tabs.map(function(tab) { return tab.getBoundingClientRect(); }),
                low   = Math.min.apply(null, rects.map(function(r) { return vertical ? r.left : r.top; })) - TAB_BAND,
                high  = Math.max.apply(null, rects.map(function(r) { return vertical ? r.right : r.bottom; })) + TAB_BAND,
                cross = vertical ? x : y;
            if (cross >= low && cross <= high) {
                var along = vertical ? -y : x;
                target.index = rects.filter(function(r) {
                    return (vertical ? -(r.top + r.height / 2) : (r.left + r.width / 2)) < along;
                }).length;
                target.tabs = true;
            }
        }

        if (own) {
            if (!target.tabs || target.index === contentViews[area.name].indexOf(drag.view)) {
                // Its own place: shown there (the ghost) while over the tabs, else nowhere
                return target.tabs ? target : null;
            }
        }

        return target;

    }

    // I show where the running drag would go: the area that takes it, and for a view the place among the tabs (a
    // ghost of its tab, the tab itself hidden while its ghost is in its own bar).
    function showLayoutDragTarget(target) {

        var drag = layoutDrag;

        HypervideoLayoutContainer.querySelectorAll('.layoutAreaContent.droppableHover').forEach(function(el) {
            el.classList.remove('droppableHover');
        });
        if (target) {
            target.element.querySelector(':scope > .layoutAreaContent').classList.add('droppableHover');
        }

        if (drag.kind !== 'view') { return; }

        var sourceTab = drag.view.contentViewPreviewTab;

        if (target && target.tabs) {
            var tabs = previewTabsOf(target.element),
                bar  = target.element.querySelector(':scope > .layoutAreaTabs');
            if (!drag.ghost) {
                drag.ghost = sourceTab.cloneNode(true);
                drag.ghost.classList.remove('active');
                drag.ghost.classList.add('layoutEditorDragGhost');
            }
            var before = tabs[target.index] || null;
            if (drag.ghost.parentElement !== bar || drag.ghost.nextElementSibling !== before) {
                bar.insertBefore(drag.ghost, before);
            }
            sourceTab.classList.toggle('layoutEditorDragHidden', bar === sourceTab.parentElement);
        } else {
            if (drag.ghost) { drag.ghost.remove(); }
            sourceTab.classList.remove('layoutEditorDragHidden');
        }

    }

    // A copy of a palette tile that follows the pointer: the tile itself, or for a view the tile of its type, named as the view is
    function makeLayoutDragClone(tile, name) {

        var clone = tile.cloneNode(true),
            rect  = tile.getBoundingClientRect();

        clone.classList.add('layoutEditorDragClone');
        clone.style.cssText = 'position:fixed;z-index:1000;pointer-events:none;margin:0;width:' + rect.width + 'px;';
        if (name) {
            var label = clone.querySelector('.contentViewTemplateLabel > span');
            if (label) { label.textContent = name; }
        }

        // The theme's colours, from the editor, which the page's body does not have
        var editor = HypervideoLayoutContainer.querySelector('.layoutEditor');
        if (editor) {
            var cs = getComputedStyle(editor);
            ['--primary-bg-color', '--primary-fg-color', '--secondary-bg-color', '--secondary-fg-color',
             '--video-background-color', '--semi-transparent-fg-color', '--semi-transparent-fg-highlight-color'].forEach(function(v) {
                var val = cs.getPropertyValue(v).trim();
                if (val) { clone.style.setProperty(v, val); }
            });
        }

        document.body.appendChild(clone);
        return clone;

    }

    // I begin a drag once the press has moved far enough (see DRAG_THRESHOLD): the copy under the pointer, the dragged
    // view dimmed, the areas that take it marked.
    function beginLayoutDrag(drag, x, y) {

        var tile = drag.kind === 'template'
                ? drag.element
                : HypervideoLayoutContainer.querySelector('.contentViewTemplate[data-type="' + drag.type + '"]');

        drag.started = true;

        if (tile) {
            drag.clone = makeLayoutDragClone(tile, drag.view ? drag.view.contentViewData.name : '');
            // A tile is held where it was taken; a view's copy goes beside the pointer, which leaves the place
            // among the tabs where it would go (its ghost) in sight
            var rect = tile.getBoundingClientRect();
            drag.offsetX = (drag.kind === 'template') ? drag.startX - rect.left : -16;
            drag.offsetY = (drag.kind === 'template') ? drag.startY - rect.top  : -16;
        }

        if (drag.view) {
            [drag.view.contentViewPreviewTab, drag.view.contentViewPreviewElement].forEach(function(el) {
                if (el) { el.classList.add('layoutEditorDragSource'); }
            });
        }

        AREAS.forEach(function(area) {
            var areaEl = HypervideoLayoutContainer.querySelector('.layoutEditor .layoutArea[data-area="' + area.key + '"]');
            if (areaEl && layoutDragTakenBy(area.name)) {
                areaEl.querySelector(':scope > .layoutAreaContent').classList.add('droppableActive');
            }
        });

    }

    // I clean up after a drag: no copy, no ghost, no marks; the drag is over.
    function endLayoutDrag() {

        var drag = layoutDrag;
        layoutDrag = null;
        if (!drag) { return; }

        if (drag.clone) { drag.clone.remove(); }
        if (drag.ghost) { drag.ghost.remove(); }

        HypervideoLayoutContainer.querySelectorAll('.droppableActive, .droppableHover').forEach(function(el) {
            el.classList.remove('droppableActive', 'droppableHover');
        });
        HypervideoLayoutContainer.querySelectorAll('.layoutEditorDragSource, .layoutEditorDragHidden').forEach(function(el) {
            el.classList.remove('layoutEditorDragSource', 'layoutEditorDragHidden');
        });

    }

    /**
     * I end a running drag without a change: the layout is changed otherwise (an undo, the Edit API, the editor is
     * made again or left), so what the drag was aimed at may be gone. The pointer that is let go later does nothing.
     *
     * @method cancelLayoutDrag
     * @private
     */
    function cancelLayoutDrag() {
        if (!layoutDrag) { return; }
        var interaction = layoutDrag.interaction;
        endLayoutDrag();
        try { if (interaction && interaction.interacting()) { interaction.stop(); } } catch (e) {}
    }

    function onLayoutDragStart(event) {

        if (!mayStartLayoutDrag()) {
            event.interaction.stop();
            return;
        }

        var element = event.target,
            drag    = {
                interaction: event.interaction,
                element:     element,
                startX:      event.clientX0 !== undefined ? event.clientX0 : event.client.x,
                startY:      event.clientY0 !== undefined ? event.clientY0 : event.client.y,
                started:     false
            };

        if (element.classList.contains('contentViewTemplate')) {
            drag.kind = 'template';
            drag.type = element.dataset.type;
        } else {
            drag.kind = 'view';
            drag.view = allContentViews().filter(function(contentView) {
                return contentView.contentViewPreviewTab === element || contentView.contentViewPreviewElement === element;
            })[0];
            if (!drag.view) {
                event.interaction.stop();
                return;
            }
            drag.type = drag.view.contentViewData.type;
        }

        layoutDrag = drag;

    }

    function onLayoutDragMove(event) {

        var drag = layoutDrag;
        if (!drag || drag.interaction !== event.interaction) { return; }

        var x = event.client.x,
            y = event.client.y;

        if (!drag.started) {
            if (Math.hypot(x - drag.startX, y - drag.startY) < DRAG_THRESHOLD) { return; }
            beginLayoutDrag(drag, x, y);
        }

        if (drag.clone) {
            drag.clone.style.left = (x - drag.offsetX) + 'px';
            drag.clone.style.top  = (y - drag.offsetY) + 'px';
        }

        drag.target = targetAt(x, y);
        showLayoutDragTarget(drag.target);

    }

    function onLayoutDragEnd(event) {

        var drag = layoutDrag;
        if (!drag || drag.interaction !== event.interaction) { return; }

        // Where it ends, from the editor as it is now; then the drag is over, and only then is anything changed
        var target = drag.started ? targetAt(event.client.x, event.client.y) : null;

        endLayoutDrag();

        if (!target) { return; }

        if (drag.kind === 'template') {
            dropLayoutTemplate(drag.type, drag.element.dataset.size, target.area);
            return;
        }

        var view      = drag.view,
            fromArea  = view.whichArea,
            fromIndex = contentViews[fromArea].indexOf(view),
            before    = JSON.parse(JSON.stringify(view.contentViewData));

        if (fromIndex < 0) { return; }

        if (fromArea === target.area) {
            if (target.index === fromIndex) { return; }
            reorderContentView(fromArea, fromIndex, target.index);
            (function(area, fromIdx, toIdx) {
                FrameTrail.module('UndoManager').register({
                    category: 'layout',
                    description: labels['SidebarLayoutEditor'] + ' ' + labels['GenericReorder'],
                    undo: function() { reorderContentView(area, toIdx, fromIdx); },
                    redo: function() { reorderContentView(area, fromIdx, toIdx); }
                });
            })(fromArea, fromIndex, contentViews[fromArea].indexOf(view));
            return;
        }

        if (moveContentView(view, target.area, target.index)) {
            registerMoveUndo(view, fromArea, fromIndex, target.area, contentViews[target.area].indexOf(view), before);
        }

    }

    /**
     * I add a view of a type from the palette to a layout area, after its views, and open its settings (a drop of a
     * palette tile).
     *
     * @method dropLayoutTemplate
     * @private
     * @param {String} type
     * @param {String} size the palette's size of the type
     * @param {String} whichArea
     */
    function dropLayoutTemplate(type, size, whichArea) {

        var contentAxis = (whichArea == 'top' || whichArea == 'bottom') ? 'x' : 'y',
            templateContentViewData = {
                'type': type,
                'name': '',
                'description': '',
                'cssClass': '',
                'html': '',
                'collectionFilter': {
                    'tags': [],
                    'types': [],
                    'text': '',
                    'users': []
                },
                // A new Transcript view shows the first transcript (none yet: the first one made).
                'transcriptSource': (type === 'Transcript') ? FrameTrail.module('HypervideoModel').transcriptLanguage('') : '',
                'mode': 'slide',
                'axis': contentAxis,
                'contentSize': size || '',
                'autoSync': false,
                'onClickContentItem': ''
            };

        createContentView(whichArea, templateContentViewData, true);

        FrameTrail.module('HypervideoModel').newUnsavedChange('layout');

        // Register undo command for adding content view
        (function(areaName, viewData) {
            var findContentView = function() {
                var contentViewsArray = contentViews[areaName];
                for (var i = 0; i < contentViewsArray.length; i++) {
                    if (JSON.stringify(contentViewsArray[i].contentViewData) === JSON.stringify(viewData)) {
                        return contentViewsArray[i];
                    }
                }
                return null;
            };
            FrameTrail.module('UndoManager').register({
                category: 'layout',
                description: labels['SidebarLayoutEditor'] + ' ' + labels['GenericAdd'],
                undo: function() {
                    var contentView = findContentView();
                    if (contentView) {
                        removeContentView(contentView, true);
                    }
                },
                redo: function() {
                    createContentView(areaName, viewData, true, true);
                    FrameTrail.module('HypervideoModel').newUnsavedChange('layout');
                }
            });
        })(whichArea, JSON.parse(JSON.stringify(templateContentViewData)));

    }

    // The editor's draggables are made again with it, and gone when it is left
    function unsetLayoutInteractables() {
        layoutInteractables.forEach(function(interactable) {
            try { interactable.unset(); } catch (e) {}
        });
        layoutInteractables = [];
    }


    function initLayoutEditor() {

        cancelLayoutDrag();
        unsetLayoutInteractables();

        HypervideoLayoutContainer.innerHTML = '';

        var thisID = FrameTrail.module('RouteNavigation').hypervideoID;

        var showCompanion = showsCompanionArea();

        var _lmWrapper = document.createElement('div');
        _lmWrapper.innerHTML = '<div class="layoutEditorContainer">' +
            '    <div class="layoutEditorOptions">' +
            '        <div class="message active mb-0">'+ labels['MessageLayoutEditorDropContentViews'] +'</div>' +
            VIEW_TYPES.map(function(viewType) {
                return '        <div class="contentViewTemplate" data-type="'+ viewType.type +'" data-size="'+ viewType.size +'">' +
                       '            <div class="contentViewOptionThumb"></div>' +
                       '            <div class="contentViewTemplateLabel"><span class="'+ viewType.icon +'">'+ labels[viewType.label] +'</span></div>' +
                       '        </div>';
            }).join('') +
            '    </div>' +
            '    <div class="layoutEditorBody">' +
            '        <div class="layoutEditorMain">' +
            '            <div class="layoutEditor">' +
            '                <div data-area="areaTop" class="layoutArea">' +
            '                    <div class="layoutAreaTabs"></div>' +
            '                    <div class="layoutAreaContent"></div>' +
            '                </div>' +
            '                <div class="playerWrapper">' +
            '                    <div data-area="areaLeft" class="layoutArea">' +
            '                        <div class="layoutAreaTabs"></div>' +
            '                        <div class="layoutAreaContent"></div>' +
            '                    </div>' +
            '                    <div class="playerArea">' +
            '                        <div data-area="areaCircular" class="layoutArea circularLayoutArea">' +
            '                            <div class="layoutAreaTabs"></div>' +
            '                            <div class="layoutAreaContent" data-tooltip-top="'+ labels['MessageLayoutEditorCircular'] +'"></div>' +
            '                            <div class="schematicVideoArea">' +
            '                                <span class="icon-play-1"></span>' +
            '                            </div>' +
            '                        </div>' +
            '                        <div class="schematicPlayerProgress">' +
            '                            <div class="schematicPlayerProgressFill"></div>' +
            '                        </div>' +
            '                        <div class="schematicControls">' +
            '                            <div class="schematicControlsLeft">' +
            '                                <span class="icon-play-1"></span>' +
            '                                <div class="schematicTimeBar"></div>' +
            '                            </div>' +
            '                            <div class="schematicControlsRight">' +
            '                                <div class="schematicControlDot"></div>' +
            '                                <div class="schematicControlDot"></div>' +
            '                                <div class="schematicControlDot"></div>' +
            '                            </div>' +
            '                        </div>' +
            '                    </div>' +
            '                    <div data-area="areaRight" class="layoutArea">' +
            '                        <div class="layoutAreaTabs"></div>' +
            '                        <div class="layoutAreaContent"></div>' +
            '                    </div>' +
            '                </div>' +
            '                <div data-area="areaBottom" class="layoutArea">' +
            '                    <div class="layoutAreaTabs"></div>' +
            '                    <div class="layoutAreaContent"></div>' +
            '                </div>' +
            '            </div>' +
            '        </div>' +
            (showCompanion ?
            '        <div class="layoutEditor companionLayoutEditor">' +
            '            <div class="companionLayoutLabel" data-tooltip-bottom="'+ labels['MessageLayoutEditorCompanion'] +'"><span class="icon-mobile-1">'+ labels['LayoutAreaCompanionTitle'] +'</span></div>' +
            '            <div data-area="areaCompanion" class="layoutArea">' +
            '                <div class="layoutAreaTabs"></div>' +
            '                <div class="layoutAreaContent"></div>' +
            '            </div>' +
            '            <div class="schematicPlayerProgress">' +
            '                <div class="schematicPlayerProgressFill"></div>' +
            '            </div>' +
            '            <div class="schematicControls">' +
            '                <div class="schematicControlsLeft">' +
            '                    <span class="icon-play-1"></span>' +
            '                    <div class="schematicTimeBar"></div>' +
            '                </div>' +
            '                <div class="schematicControlsRight">' +
            '                    <div class="schematicControlDot"></div>' +
            '                </div>' +
            '            </div>' +
            '        </div>' : '') +
            '    </div>' +
            '</div>';
        var domElement = _lmWrapper.firstElementChild,
        LayoutEditor        = domElement.querySelector('.layoutEditor'),
        LayoutEditorOptions = domElement.querySelector('.layoutEditorOptions'),
        self = this;

        HypervideoLayoutContainer.append(domElement);

        // Populate template preview thumbnails
        LayoutEditorOptions.querySelectorAll('.contentViewTemplate').forEach(function(tmpl) {
            var thumb = tmpl.querySelector('.contentViewOptionThumb');
            if (thumb) {
                // maxCards 3 keeps the palette thumbnails as compact as they have always been
                thumb.appendChild(generateSchematic(tmpl.dataset.type, tmpl.dataset.size, 'x', false, 3));
            }
        });

        // Dragging: the palette's tiles, and the views by their tabs and their blocks (see targetAt). The views'
        // draggable is delegated, so the tabs and blocks made after a drop are draggable at once.
        var layoutDragListeners = { start: onLayoutDragStart, move: onLayoutDragMove, end: onLayoutDragEnd };
        LayoutEditorOptions.querySelectorAll('.contentViewTemplate').forEach(function(el) {
            layoutInteractables.push(interact(el).draggable({ listeners: layoutDragListeners }));
        });
        layoutInteractables.push(interact('.contentViewTab, .contentViewPreview', { context: domElement }).draggable({
            ignoreFrom: '.contentViewOptions',
            listeners:  layoutDragListeners
        }));

        AREAS.forEach(function(area) {
            initLayoutAreaPreview(contentViews[area.name]);
        });

        // The phone in the layout editor opens on its first view too, as the phone itself does (see create()).
        if (contentViews.companion.length) {
            contentViews.companion[0].activateContentViewPreview();
        }

        updateHiddenTabs();

    }


    /**
     * I make the button that opens the Layout Editor (edit mode "layout"), for the places that point to it. It is
     * disabled for those who may not use that mode (Sidebar.mayUseEditMode).
     *
     * @method renderOpenEditorButton
     * @return {HTMLElement}
     */
    function renderOpenEditorButton() {

        var Sidebar = FrameTrail.module('Sidebar'),
            button  = document.createElement('button');

        button.type = 'button';
        button.className = 'openLayoutEditorButton';
        button.innerHTML = '<span class="icon-website"></span> ' + labels['GenericOpenLayoutEditor'];
        button.disabled = !!(Sidebar && !Sidebar.mayUseEditMode('layout'));
        button.addEventListener('click', function() {
            FrameTrail.changeState('editMode', 'layout');
        });

        return button;

    }


    /**
     * I draw one area of the layout diagram (see renderLayoutDiagram): its views as chips, each an icon and a name,
     * the area as large as the player has it (the size of its active view, see ContentView.resizeLayoutArea), or a
     * thin strip (.empty) where it has no views. I call onView(contentView, viewElement, viewName, areaElement, area)
     * for every view, for the caller to mark it.
     *
     * @method renderDiagramArea
     * @param {String} name
     * @param {Function} onView
     * @return {HTMLElement}
     */
    function renderDiagramArea(name, onView, live) {

        var area   = areaByName(name),
            // The player as it is: without the views it hides while a phone is paired
            views  = live ? shownViews(name) : contentViews[name],
            areaEl = document.createElement('div');

        areaEl.className = 'layoutDiagramArea' + (views.length ? '' : ' empty');
        areaEl.setAttribute('data-area', name);

        if (views.length) {
            var container = FrameTrail.module('ViewVideo')['Area' + area.cap + 'Container'];
            areaEl.setAttribute('data-size', (container && container.getAttribute('data-size')) || views[0].contentViewData.contentSize);
            // Its type and style too: an area's size depends on what its view is
            ['data-view-type', 'data-view-style'].forEach(function(name) {
                var value = container && container.getAttribute(name);
                if (value) { areaEl.setAttribute(name, value); }
            });
        }

        views.forEach(function(contentView) {
            var data     = contentView.contentViewData,
                viewType = viewTypeOf(data.type),
                viewName = data.name || (viewType ? labels[viewType.label] : data.type),
                viewEl   = document.createElement('div'),
                iconEl   = document.createElement('span'),
                nameEl   = document.createElement('span');

            viewEl.className = 'layoutDiagramView';
            viewEl.title = viewName;
            iconEl.className = viewType ? viewType.icon : '';
            nameEl.className = 'layoutDiagramViewName';
            nameEl.textContent = viewName;
            viewEl.append(iconEl, nameEl);
            areaEl.appendChild(viewEl);

            if (onView) { onView(contentView, viewEl, viewName, areaEl, area); }
        });

        return areaEl;

    }


    /**
     * I draw the layout areas around the video as a diagram in 16:9: the top area, the left one, the video and the
     * right one, the bottom one, each in proportion to its size in a player of about 1600 × 900px, with its views as
     * chips (see renderDiagramArea). Where the circular area has a view, that view is the ring: a band around the
     * video as thick as in the player, its name in the top band; with options.live, the strip below the video where
     * the player shows one instead (where it is narrow, or the thumbnails do not fit around the video).
     *
     * The Display tab of an annotation's properties draws the areas without views as thin strips (options.unused
     * 'strip'), as the Layout Editor does; the layout areas panel in the player's controls, which opens and closes
     * the areas, leaves them out ('hide') and draws the player as it is (options.live). options.onView is passed on
     * to every area.
     *
     * @method renderLayoutDiagram
     * @param {Object} options { unused: 'strip' | 'hide', live: Boolean, onView: Function }
     * @return {Object} { element, areas }: the diagram, and the elements of its areas by name
     */
    function renderLayoutDiagram(options) {

        options = options || {};

        var areas   = {},
            diagram = document.createElement('div'),
            middle  = document.createElement('div'),
            video   = document.createElement('div');

        ['top', 'left', 'right', 'bottom', 'circular'].forEach(function(name) {
            var views = options.live ? shownViews(name) : contentViews[name];
            // No empty ring: it would only add a frame around the video.
            if (!views.length && (name === 'circular' || options.unused === 'hide')) { return; }
            areas[name] = renderDiagramArea(name, options.onView, options.live);
        });

        diagram.className = 'layoutDiagram';
        middle.className  = 'layoutDiagramMiddle';
        video.className   = 'layoutDiagramVideo';
        video.innerHTML   = '<span class="icon-play-1"></span>';

        if (areas.circular) {
            var ring = circularView();
            areas.circular.title = labels['LayoutAreaCircularTitle'];
            if (options.live && ring && (ring.isStrip() || FrameTrail.getState('viewSize')[0] <= 768)) {
                areas.circular.classList.add('strip');
            }
            areas.circular.appendChild(video);
        }

        middle.append.apply(middle, [areas.left, areas.circular || video, areas.right].filter(Boolean));
        diagram.append.apply(diagram, [areas.top, middle, areas.bottom].filter(Boolean));

        return { element: diagram, areas: areas };

    }


    /**
     * I make the Display tab of an annotation's properties: the layout diagram (see renderLayoutDiagram) with the
     * views that show the annotation marked, the paired phone beside it where the Layout Editor shows it, then which
     * views these are, or why it is shown nowhere, and the button to the Layout Editor. Editing hides the areas, so
     * this is where an author sees where an annotation will appear. refresh() draws it again, after a change of the
     * annotation's tags or of the layout.
     *
     * @method renderAnnotationDisplay
     * @param {Annotation} annotation
     * @return {Object} { element, refresh }
     */
    function renderAnnotationDisplay(annotation) {

        var element = document.createElement('div');
        element.className = 'annotationDisplay';

        function refresh() {

            var shownIn = [],
                canShow = false;   // whether any view shows annotations at all

            function onView(contentView, viewEl, viewName, areaEl, area) {
                var type = contentView.contentViewData.type;
                if (type === 'TimedContent' || type === 'Timelines') { canShow = true; }
                if (contentView.showsAnnotation(annotation)) {
                    viewEl.classList.add('shows');
                    areaEl.classList.add('shows');
                    shownIn.push(viewName + ' (' + labels['LayoutArea' + area.cap] + ')');
                }
            }

            var layout = document.createElement('div');
            layout.className = 'annotationDisplayLayout';
            layout.appendChild(renderLayoutDiagram({ unused: 'strip', onView: onView }).element);

            if (showsCompanionArea()) {
                var phone = document.createElement('div');
                phone.className = 'annotationDisplayPhone';
                phone.title = labels['LayoutAreaCompanionTitle'];
                phone.appendChild(renderDiagramArea('companion', onView));
                layout.appendChild(phone);
            }

            var info = document.createElement('div'),
                text = document.createElement('div');

            info.className = 'annotationDisplayInfo';

            if (shownIn.length) {
                text.className = 'annotationDisplayShownIn';
                text.textContent = labels['AnnotationDisplayShownIn'].replace('%s', function() { return shownIn.join(', '); });
            } else {
                text.className = 'message active';
                text.textContent = labels[canShow ? 'MessageAnnotationDisplayFiltered' : 'MessageAnnotationDisplayNoViews'];
            }

            info.append(text, renderOpenEditorButton());

            element.replaceChildren(layout, info);

        }

        refresh();

        return { element: element, refresh: refresh };

    }


    /**
     * I initialize a LayoutArea Preview and trigger initialization of its ContentViews.
     *
     * @method initLayoutAreaPreview
     * @param {Array} contentViews
     */
    function initLayoutAreaPreview(contentViews) {

        for (var i=0; i < contentViews.length; i++) {
            contentViews[i].renderContentViewPreview();
        }

    }


    /**
     * I return the data of all ContentViews in all LayoutAreas: what a save writes as config.layoutArea. An
     * optional area (the companion and the circular area) is there once it has been stored or has a view, so a
     * hypervideo that never had one is written as it was. Keys I do not know, such as the areas of a later
     * version, are carried over as they were stored.
     *
     * @method getLayoutAreaData
     * @return {Object} layoutAreaData
     */
    function getLayoutAreaData() {

        var stored = configLayoutArea || {},
            layoutAreaData = {};

        AREAS.forEach(function(area) {
            if (area.optional && !contentViews[area.name].length && !Array.isArray(stored[area.key])) {
                return;
            }
            layoutAreaData[area.key] = contentViews[area.name].map(function(contentView) {
                return contentView.contentViewData;
            });
        });

        Object.keys(stored).forEach(function(key) {
            var known = AREAS.some(function(area) { return area.key === key; });
            if (!known) { layoutAreaData[key] = stored[key]; }
        });

        return layoutAreaData;

    }


    /**
     * I am called when the global state "viewSize" changes (which it does after a window resize,
     * and one time during app start, after all create methods of interface modules have been called).
     * @method changeViewSize
     * @param {Array} arrayWidthAndHeight
     */
    function changeViewSize(arrayWidthAndHeight) {

        adjustContentViewLayout();

    }


    /**
     * I adjust the layout (sizes, positioning etc.) of all contentViews.
     * @method adjustContentViewLayout
     */
    function adjustContentViewLayout() {

        if ( FrameTrail.getState('viewMode') != 'video' ) {
            return;
        }

        var allAreas = AREAS.map(function(area) { return contentViews[area.name]; });

        for (var a = 0; a < allAreas.length; a++) {
            for (var i in allAreas[a]) {
                allAreas[a][i].updateLayout();
            }
            // The area is what its active view is (size, type, style)
            for (var i in allAreas[a]) {
                if (allAreas[a][i].syncLayoutArea()) {
                    break;
                }
            }
        }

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

        if ( FrameTrail.getState('viewMode') != 'video' ) {
            return;
        }

        //TODO: CHECK WHY THIS THROWS ERROR RIGHT AFTER DELETING A CONTENT VIEW
        var currentTime = FrameTrail.module('HypervideoController').currentTime;
        updateTimedStateOfContentViews(currentTime);

        // The most a top or bottom view may take follows the player's height, and a Timelines view shows the whole
        // rows that fit in it (ContentView.fitExtent): fitted again once the player has its new size
        fitAreas(false);

        if ( FrameTrail.module('ViewVideo').shownDetails == 'top' ) {
            for (var i in contentViews.top) {
                contentViews.top[i].updateCollectionSlider(true);
            }
        } else if ( FrameTrail.module('ViewVideo').shownDetails == 'bottom' ) {
            for (var i in contentViews.bottom) {
                contentViews.bottom[i].updateCollectionSlider(true);
            }
        }

    }


    /**
     * When the state of the sidebar changes, I have to re-arrange
     * the tileElements and the annotationElements, to fit the new
     * width of the #mainContainer.
     * @method toggleSidebarOpen
     * @private
     */
    function toggleSidebarOpen() {


        var maxSlideDuration = 280,
            interval;

        interval = window.setInterval(function(){
            changeViewSize(FrameTrail.getState('viewSize'));
        }, 40);

        window.setTimeout(function(){

            window.clearInterval(interval);

        }, maxSlideDuration);


    }


    /**
     * When we enter the viewMode 'video', we have to update the
     * distribution of tiles accoring to the current browser width.
     * @method toggleViewMode
     * @param {String} viewMode
     * @param {String} oldViewMode
     * @return
     */
    function toggleViewMode(viewMode, oldViewMode){

        if (viewMode === 'video' && oldViewMode !== 'video') {
            window.setTimeout(function() {
                changeViewSize(FrameTrail.getState('viewSize'));
            }, 300);
        }

    }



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
    function onChangeSlidePosition(newState, oldState) {

            if ( newState == 'middle' ) {
            var _targetEl = document.querySelector(FrameTrail.getState('target'));
            _targetEl.querySelectorAll('.viewVideo .collectionElement.open').forEach(function(el) {
                el.classList.remove('open');
            });
        };

    }



    return {

        onChange: {
            viewSize:        changeViewSize,
            viewSizeChanged: onViewSizeChanged,
            sidebarOpen:     toggleSidebarOpen,
            viewMode:        toggleViewMode,
            slidePosition:   onChangeSlidePosition,
            pairing:         onPairingChanged,
            // A drag in the Layout Editor ends with the editor, and when the edit API starts to change the hypervideo
            editMode:        function(editMode) {
                if (editMode !== 'layout') {
                    cancelLayoutDrag();
                    unsetLayoutInteractables();
                }
            },
            editBusy:        function(busy) {
                if (busy) { cancelLayoutDrag(); }
            }
        },

        // The instance is destroyed, or a change of hypervideo made me anew: the views of the layout I held let go
        // of what they hold outside themselves (the tag definitions they follow, their observers and timers), or
        // each of them, with the hypervideo it showed, would stay in memory.
        onUnload: function() {
            window.clearInterval(areaOpeningTimer);
            areaOpeningTimer = null;
            cancelLayoutDrag();
            unsetLayoutInteractables();
            Object.keys(contentViews).forEach(function(areaName) {
                (contentViews[areaName] || []).slice().forEach(function(contentView) {
                    try { contentView.removeDOMElement(); } catch (e) { /* half built */ }
                });
                contentViews[areaName] = [];
            });
        },

        create: create,

        createContentView: createContentView,
        removeContentView: removeContentView,
        setContentViews:   setContentViews,

        updateManagedContent: updateManagedContent,

        updateContentInContentViews: updateContentInContentViews,
        conditionsChanged: conditionsChanged,
        updateChaptersContentViews: updateChaptersContentViews,
        fitAreas:          fitAreas,
        withoutAreaTransitions: withoutAreaTransitions,
        areasFrozen:       function() { return areasFrozen > 0; },
        updateTranscriptContentViews: updateTranscriptContentViews,
        adjustContentViewLayout: adjustContentViewLayout,

        generateSchematic: generateSchematic,

        updateTimedStateOfContentViews: updateTimedStateOfContentViews,
        viewsShowing: viewsShowing,

        isInCollectionView:    isInCollectionView,
        quizResultsRemembered: quizResultsRemembered,
        updateQuizResultViews: updateQuizResultViews,

        initLayoutEditor: initLayoutEditor,

        renderOpenEditorButton:  renderOpenEditorButton,
        renderLayoutDiagram:     renderLayoutDiagram,
        renderAnnotationDisplay: renderAnnotationDisplay,

        reorderContentView:  reorderContentView,
        moveContentView:     moveContentView,
        areaTakes:           areaTakes,

        updateHiddenTabs: updateHiddenTabs,
        updatePairedViews: updatePairedViews,
        showsCompanionArea: showsCompanionArea,

        getLayoutAreaData: getLayoutAreaData,

        circularGeometry: circularGeometry,

    };

});
