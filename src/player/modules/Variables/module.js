/**
 * @module Player
 */


/**
 * I am the Variables module. I hold the viewer's variables: what the library declares
 * (hypervideos/_index.json → variables, read by the Database), and the value each has for the
 * viewer of this page. The rules are FrameTrailVariables (pure); docs/DATA-MODEL.md describes the
 * data.
 *
 * An item with a condition (frametrail:condition) is shown only while the condition holds for
 * these values: every place that decides by time what is active asks shows(item.data) as well.
 * While editing (every edit mode but the Preview) all items are shown, whatever their condition,
 * unless the editor asks to see only what one viewer gets (filtering, the "Viewing as" button of
 * the timelines): then the overlays, annotations and transcripts modes show what the conditions
 * say for the editor's own values. The other edit modes keep showing everything.
 *
 * Values are set by what the viewer does (set(): a quiz that is decided, a hotspot that is
 * clicked), by event code, extensions and the page. When one changes I
 *
 * * keep the remembered ones in the browser's storage, so they are there at the next visit
 *   (per data folder, or per library id where the data has no address; per signed-in user on a
 *   server). Storage that is missing, full or forbidden keeps nothing, and everything else works;
 * * write the declared ones as attributes on the player's element (data-var-<name>), for style
 *   sheets;
 * * fire the event "variableChanged";
 * * tell the paired phones, which show the same values (PairingHost);
 * * have the open hypervideo show what its conditions say now, also while it is paused.
 *
 * On a paired phone the values are the player's: they come over the link, and set() does nothing.
 *
 * While someone edits (any edit mode, the Preview too) the values are the editor's own: they start
 * as a new viewer's (the defaults), what is set goes to them, and nothing of them is stored. So an
 * editor tries every variant ("Viewing as", the answers of a question in the Preview) without
 * changing what the browser remembers for them as a viewer, and never sees the film by that.
 *
 * I outlive a change of hypervideo: the values last across the hypervideos of the library.
 *
 * @class Variables
 * @static
 */


FrameTrail.defineModule('Variables', function(FrameTrail){

    var Rules = window.FrameTrailVariables;

    var declared  = { id: null, variables: {} },
        values    = {},
        // While someone edits: the editor's own values, never stored. null otherwise.
        preview   = null,
        // While someone edits: only what a viewer with the editor's own values gets is shown (in FILTER_MODES).
        filtering = false,
        // The values were read (defaults, storage, the page's own): from then on they are mine.
        started   = false,
        // The key the values are kept under now; it changes when someone signs in or out on a server.
        key       = null,
        // The attributes I put on the player's element.
        exposed   = [],
        listeners = [],
        // A phone: the link's unsubscribe function.
        unlink    = null,
        // Values in content: the observer that fills content as it is rendered, whether I am writing into it
        // myself, and the minute the clock last showed.
        observer   = null,
        filling    = false,
        lastMinute = null;


    // The edit modes that have the "Viewing as" button, and so can show one viewer's variant.
    var FILTER_MODES = ['overlays', 'annotations', 'transcripts'];


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    // Whether everything is shown whatever its condition: while editing, but not in the Preview, and not where
    // the editor asked for one viewer's variant.
    function showsAll(editMode) {
        return !!editMode && editMode !== 'preview' && !(filtering && FILTER_MODES.indexOf(editMode) !== -1);
    }

    function link() {
        return FrameTrail.getState('companion') || null;
    }

    // The values that count now: the editor's own while editing, else the viewer's.
    function current() {
        return preview || values;
    }

    function language() {
        var Localization = FrameTrail.module('Localization');
        return (Localization && Localization.language) || 'en';
    }

    // What conditions and content see: the values FrameTrail knows by itself (the time, the language, whether
    // phones are paired), and over them the values that count now. A value set under such a name wins.
    function lookup() {
        var known   = Rules.builtins(new Date(), language()),
            pairing = FrameTrail.getState('pairing');
        if (pairing && pairing.connected > 0) { known['paired'] = 'yes'; }
        return Object.assign(known, current());
    }

    function element() {
        var target = FrameTrail.getState('target');
        try { return (typeof target === 'string') ? document.querySelector(target) : (target || null); }
        catch (e) { return null; }
    }


    /* ------------------------------------------------------------------ */
    /*  Remembering                                                       */
    /* ------------------------------------------------------------------ */

    // Whose values these are (FrameTrailVariables.storageKey): the data folder's address on a server and a
    // static host; elsewhere the library's id, the folder's address of data that was loaded from one, or the
    // page's address for data given inline. On a server per signed-in user.
    function storageKey(forEveryone) {

        var mode   = FrameTrail.getState('storageMode'),
            Users  = FrameTrail.module('UserManagement'),
            scope  = {},
            folder = '';

        try {
            folder = new URL(FrameTrail.module('RouteNavigation').resolveDataURL(''), window.location.href).href;
        } catch (e) {
            folder = '';
        }

        scope.page = window.location.origin + window.location.pathname;

        if (mode === 'server' || mode === 'static') {
            scope.folder = folder || scope.page;
        } else if (declared.id) {
            scope.project = declared.id;
        } else if (!FrameTrail.getState('contents') && folder) {
            scope.folder = folder;
        }

        if (!forEveryone && mode === 'server' && Users && FrameTrail.getState('loggedIn') && !Users.isGuestMode() && Users.userID) {
            scope.user = Users.userID;
        }

        return Rules.storageKey(scope);

    }

    function storageProblem(e) {
        console.warn('FrameTrail: the viewer\'s variables cannot be kept on this device.', e);
    }

    // What is kept under a key (mine, when none is given); null where nothing is.
    function readStored(under) {
        try {
            var text = window.localStorage.getItem(under || key);
            return text ? Rules.readRecord(text, declared.variables) : null;
        } catch (e) {
            return null;
        }
    }

    // An account that has no values yet starts with what this browser keeps for everyone: what the viewer
    // chose before signing in is not lost by signing in.
    function readStoredOrEveryones() {
        var stored = readStored();
        if (stored === null && key.indexOf('#user:') !== -1) { stored = readStored(storageKey(true)); }
        return stored || {};
    }

    function store() {
        if (link() || !key) { return; }
        try {
            var record = Rules.record(values, declared.variables);
            if (record) {
                window.localStorage.setItem(key, record);
            } else {
                window.localStorage.removeItem(key);
            }
        } catch (e) {
            storageProblem(e);
        }
    }


    /* ------------------------------------------------------------------ */
    /*  Declarations and first values                                     */
    /* ------------------------------------------------------------------ */

    // The values a viewer has before doing anything: the defaults, over them what was remembered, over that
    // what the page says (the variableValues init option).
    function firstValues() {
        var first = Rules.defaults(declared.variables);
        first = Rules.apply(first, readStoredOrEveryones(), declared.variables).values;
        first = Rules.apply(first, FrameTrail.getState('variableValues'), declared.variables).values;
        return first;
    }

    // Values a declared variable can no longer have are gone.
    function withoutDisallowed(current) {
        var kept = {};
        Object.keys(current).forEach(function(name) {
            if (Rules.allowed(declared.variables[name], current[name])) { kept[name] = current[name]; }
        });
        return kept;
    }

    /**
     * The Database read the library's index (again): I take its declarations. The first time I
     * also read the viewer's values.
     *
     * @method declarationsChanged
     */
    function declarationsChanged() {

        var Database = FrameTrail.module('Database'),
            before   = Object.keys(declared.variables);

        declared = Rules.declarationsOf(Database ? Database.library : null);

        // A variable that is no longer declared loses its value: it was this declaration's.
        before.forEach(function(name) {
            if (Object.prototype.hasOwnProperty.call(declared.variables, name)) { return; }
            delete values[name];
            if (preview) { delete preview[name]; }
        });

        if (link()) {
            adoptLinked();
            return;
        }

        if (!started) {
            started = true;
            key     = storageKey();
            values  = firstValues();
        } else {
            // A variable declared since then starts with its default.
            var defaults = Rules.defaults(declared.variables);
            values = withoutDisallowed(values);
            Object.keys(defaults).forEach(function(name) {
                if (!Object.prototype.hasOwnProperty.call(values, name)) { values[name] = defaults[name]; }
            });
            if (preview) {
                preview = withoutDisallowed(preview);
                Object.keys(defaults).forEach(function(name) {
                    if (!Object.prototype.hasOwnProperty.call(preview, name)) { preview[name] = defaults[name]; }
                });
            }
        }

        changed([]);

    }

    // Someone signed in or out on a server: the values are that person's now. An account that has none yet
    // keeps what the viewer chose so far; signing out goes back to what this browser keeps for everyone.
    function userChanged() {

        if (!started || link()) { return; }

        var next = storageKey();
        if (next === key) { return; }

        var before = values,
            signedIn = next.indexOf('#user:') !== -1;

        key = next;
        var stored = readStored();

        if (signedIn && stored === null) {
            store();
            return;
        }

        stored = stored || {};

        values = Rules.apply(Rules.defaults(declared.variables), stored, declared.variables).values;
        changed(differences(before, values));

    }

    function differences(before, after) {
        var list = [];
        Object.keys(before).concat(Object.keys(after)).forEach(function(name, index, all) {
            if (all.indexOf(name) !== index) { return; }
            var oldValue = Object.prototype.hasOwnProperty.call(before, name) ? before[name] : null,
                value    = Object.prototype.hasOwnProperty.call(after, name) ? after[name] : null;
            if (oldValue !== value) { list.push({ name: name, value: value, oldValue: oldValue }); }
        });
        return list;
    }


    /* ------------------------------------------------------------------ */
    /*  A phone                                                           */
    /* ------------------------------------------------------------------ */

    // On a paired phone the values are the player's.
    function adoptLinked() {
        var companion = link(),
            before    = values;
        values = isObject(companion.variables) ? Object.assign({}, companion.variables) : {};
        started = true;
        if (!unlink && typeof companion.subscribe === 'function') {
            unlink = companion.subscribe(function(event) {
                if (event && event.type === 'variables') { adoptLinked(); }
            });
        }
        changed(differences(before, values), true);
    }


    /* ------------------------------------------------------------------ */
    /*  After a change                                                    */
    /* ------------------------------------------------------------------ */

    // The declared variables with a value, as attributes of the player's element.
    function expose() {
        var target = element(),
            next   = [];
        if (!target) { return; }
        Object.keys(declared.variables).forEach(function(name) {
            var shown = current(),
                value = Object.prototype.hasOwnProperty.call(shown, name) ? Rules.valueOf(shown[name]) : null;
            if (value === null) { return; }
            var attribute = Rules.attributeName(name);
            target.setAttribute(attribute, String(value));
            next.push(attribute);
        });
        exposed.forEach(function(attribute) {
            if (next.indexOf(attribute) === -1) { target.removeAttribute(attribute); }
        });
        exposed = next;
    }

    /* ------------------------------------------------------------------ */
    /*  Values in content                                                 */
    /* ------------------------------------------------------------------ */

    function editing() {
        var editMode = FrameTrail.getState('editMode');
        return !!editMode && editMode !== 'preview';
    }

    /**
     * I give an overlay's content the values its bindings name (frametrail:bindings: an
     * attribute takes a variable's value while it has one), and render it again when they
     * changed. The stored attributes stay as they are: the content is rendered from a view of
     * the overlay's data that has the bound attributes over them. While editing the stored
     * attributes are shown, and it is those that the editor changes.
     *
     * @method applyBindings
     * @param {Overlay} overlay
     */
    function applyBindings(overlay) {

        if (!overlay || !overlay.data || !overlay.data.bindings || !overlay.resourceItem) { return; }

        var bound     = editing() ? {} : Rules.bound(overlay.data.bindings, lookup()),
            signature = JSON.stringify(bound);

        if ((overlay.boundSignature || '{}') === signature) { return; }
        overlay.boundSignature = signature;

        if (Object.keys(bound).length) {
            var view = Object.create(overlay.data);
            view.attributes = Object.assign({}, overlay.data.attributes, bound);
            overlay.resourceItem.resourceData = view;
        } else {
            overlay.resourceItem.resourceData = overlay.data;
        }

        try { overlay.rerenderContent(); } catch (e) { console.warn('FrameTrail: an overlay could not show its bound values.', e); }

    }

    /**
     * I fill the elements that show a variable's value in a text: data-var="<name>", with an
     * optional data-var-format (FrameTrailVariables.format). An element whose variable has no
     * value shows its own content, the fallback it was written with. While editing the fallback
     * is shown, so that an editor never saves a viewer's value as the text.
     *
     * @method fill
     * @param {HTMLElement} root
     */
    function fill(root) {

        if (!root || !root.querySelectorAll) { return; }

        var known   = null,
            written = editing(),
            list    = root.querySelectorAll('[data-var]');

        if (!list.length && !(root.matches && root.matches('[data-var]'))) { return; }

        filling = true;
        Array.prototype.forEach.call((root.matches && root.matches('[data-var]')) ? [root].concat(Array.prototype.slice.call(list)) : list, function(el) {
            var name = el.getAttribute('data-var');
            if (el.ftFallback === undefined) { el.ftFallback = el.textContent; }
            known = known || lookup();
            var value = (!written && Object.prototype.hasOwnProperty.call(known, name)) ? Rules.valueOf(known[name]) : null,
                text  = (value === null) ? el.ftFallback : Rules.format(value, el.getAttribute('data-var-format'), language());
            if (el.textContent !== text) { el.textContent = text; }
        });
        filling = false;

    }

    // Content that is rendered later (a list made again, an overlay rendered anew) is filled as it arrives.
    function watch() {
        var target = element();
        if (observer || !target || !window.MutationObserver) { return; }
        observer = new MutationObserver(function(records) {
            if (filling) { return; }
            for (var i = 0; i < records.length; i++) {
                var added = records[i].addedNodes;
                for (var j = 0; j < added.length; j++) {
                    if (added[j].nodeType === 1) { fill(added[j]); }
                }
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    // The time is a value too: when the minute changes, what shows it follows (asked while the video's time moves,
    // and whenever something else changes; a paused player's clock stands still until then).
    function tick() {
        var minute = Rules.builtins(new Date(), 'en')['now.time'];
        if (minute === lastMinute) { return; }
        var first = (lastMinute === null);
        lastMinute = minute;
        if (!first) { refresh(); }
    }

    /**
     * I have the open hypervideo show what its items' conditions say now: the overlays, the
     * lists of the content views, the code snippets, the subtitles. Also while it is paused.
     *
     * @method refresh
     */
    function refresh() {

        if (FrameTrail.getState('viewMode') !== 'video') { return; }

        var Controller = FrameTrail.module('HypervideoController'),
            Model      = FrameTrail.module('HypervideoModel');
        if (!Controller || !Model) { return; }

        var time;
        try { time = Controller.currentTime; } catch (e) { return; }
        if (typeof time !== 'number' || isNaN(time)) { return; }

        var ViewLayout = FrameTrail.module('ViewLayout'),
            Overlays   = FrameTrail.module('OverlaysController'),
            Snippets   = FrameTrail.module('CodeSnippetsController'),
            Subtitles  = FrameTrail.module('SubtitlesController'),
            Animator   = FrameTrail.module('OverlayAnimator');

        try {
            if (ViewLayout && ViewLayout.conditionsChanged) { ViewLayout.conditionsChanged(); }
            if (Overlays && Overlays.updateBindings) { Overlays.updateBindings(); }
            if (Overlays && Overlays.updateStatesOfOverlays) { Overlays.updateStatesOfOverlays(time); }
            if (Snippets && Snippets.updateStatesOfCodeSnippets) { Snippets.updateStatesOfCodeSnippets(time); }
            if (ViewLayout && ViewLayout.updateTimedStateOfContentViews) { ViewLayout.updateTimedStateOfContentViews(time); }
            if (Subtitles && Subtitles.conditionsChanged) { Subtitles.conditionsChanged(); }
            if (Subtitles && Subtitles.updateStatesOfSubtitles) { Subtitles.updateStatesOfSubtitles(time); }
            if (Animator && Animator.syncAll) { Animator.syncAll(); }
            // The editing timelines and the list of cues leave out what the editor's values hide
            var Timelines   = FrameTrail.module('TimelineController'),
                Transcripts = FrameTrail.module('TranscriptsEditor');
            if (Timelines && Timelines.conditionsChanged) { Timelines.conditionsChanged(); }
            if (Transcripts && Transcripts.conditionsChanged) { Transcripts.conditionsChanged(); }
        } catch (e) {
            // A hypervideo that is still being built shows its conditions once it is there.
        }

        fill(element());

    }

    // What follows from a change of values or declarations. list: [{ name, value, oldValue }]. The viewer's
    // values are stored, unless they are not mine to keep (keep false: a phone's, an editor's own).
    function changed(list, fromPlayer) {

        if (!fromPlayer && !preview) { store(); }
        expose();

        list.forEach(function(change) {
            FrameTrail.triggerEvent('variableChanged', {
                name:     change.name,
                value:    change.value,
                oldValue: change.oldValue
            });
        });

        listeners.slice().forEach(function(listener) {
            try { listener(list); } catch (e) { console.error('Variables listener:', e); }
        });

        var Host = FrameTrail.module('PairingHost');
        if (!link() && Host && Host.variablesChanged) { Host.variablesChanged(); }

        refresh();

    }


    /* ------------------------------------------------------------------ */
    /*  Public                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * I give variables values: set('region', 'north') or set({ region: 'north', level: null }).
     * null takes a value away. A value its variable cannot have is not set. On a paired phone
     * nothing is set: the values are the player's.
     *
     * @method set
     * @param {String|Object} nameOrChanges
     * @param {*} [value]
     * @return {Array} what changed: [{ name, value, oldValue }]
     */
    function set(nameOrChanges, value) {

        var changes = nameOrChanges;
        if (typeof nameOrChanges === 'string') {
            changes = {};
            changes[nameOrChanges] = (value === undefined) ? null : value;
        }

        if (link() || !Rules.setOf(changes)) { return []; }

        if (!started) { declarationsChanged(); }

        var result = Rules.apply(current(), changes, declared.variables);
        if (!result.changed.length) { return []; }

        if (preview) { preview = result.values; } else { values = result.values; }
        changed(result.changed);

        return result.changed;

    }

    /**
     * I take every value away, and the variables are as for a new viewer (their defaults).
     *
     * @method clear
     * @return {Array} what changed
     */
    function clear() {
        if (link()) { return []; }
        var before = current(),
            fresh  = Rules.defaults(declared.variables);
        if (preview) { preview = fresh; } else { values = fresh; }
        var list = differences(before, fresh);
        if (list.length) { changed(list); }
        return list;
    }

    /**
     * @method get
     * @param {String} name
     * @return {String|Number|Boolean|null} the variable's value, null for none
     */
    function get(name) {
        var shown = lookup();
        return Object.prototype.hasOwnProperty.call(shown, name) ? Rules.valueOf(shown[name]) : null;
    }

    /**
     * @method all
     * @return {Object} a copy of the values, { <name>: value }; variables without a value are left out
     */
    function all() {
        return Object.assign({}, current());
    }

    /**
     * I say whether a condition holds for the viewer's values.
     *
     * @method holds
     * @param {Object} condition
     * @return {Boolean}
     */
    function holds(condition) {
        return Rules.holds(condition, lookup());
    }

    /**
     * I say whether an item is shown as far as its condition goes: always while editing (every
     * edit mode but the Preview; with filtering on, not in the overlays, annotations and
     * transcripts modes either), else while its condition holds. data is the item's data (an
     * overlay's, an annotation's, a code snippet's), with its condition as data.condition.
     *
     * @method shows
     * @param {Object} data
     * @return {Boolean}
     */
    function shows(data) {
        if (!data || !data.condition) { return true; }
        if (showsAll(FrameTrail.getState('editMode'))) { return true; }
        return Rules.holds(data.condition, lookup());
    }

    /**
     * I say whether a subtitle cue is shown as far as its condition goes: a cue whose WebVTT
     * identifier is a JSON object carries it as its condition (FrameTrailVariables.cueCondition).
     * cue is anything with the identifier as "id" (a VTTCue, a cue of FrameTrailWebVTT). While
     * editing every cue is shown, as shows() says.
     *
     * @method showsCue
     * @param {Object} cue
     * @return {Boolean}
     */
    function showsCue(cue) {
        if (!cue || typeof cue.id !== 'string' || cue.id.indexOf('{') === -1) { return true; }
        return shows({ condition: Rules.cueCondition(cue.id) });
    }

    /**
     * I switch on or off that an editor sees only what a viewer with the editor's own values
     * gets (in the overlays, annotations and transcripts modes: see shows()). It lasts until
     * editing ends and is never stored.
     *
     * @method setFiltering
     * @param {Boolean} on
     */
    function setFiltering(on) {
        on = !!on && !!preview;
        if (on === filtering) { return; }
        filtering = on;
        refresh();
    }

    /**
     * I return the value FrameTrail knows by itself under a name (the time of day, the language,
     * whether phones are paired), whatever was set under it; null for any other name.
     *
     * @method automatic
     * @param {String} name
     * @return {String|Number|null}
     */
    function automatic(name) {
        if (Rules.BUILTIN_NAMES.indexOf(name) === -1) { return null; }
        if (name === 'paired') {
            var pairing = FrameTrail.getState('pairing');
            return (pairing && pairing.connected > 0) ? 'yes' : null;
        }
        var known = Rules.builtins(new Date(), language());
        return Object.prototype.hasOwnProperty.call(known, name) ? known[name] : null;
    }

    /**
     * I list the conditions of the open hypervideo: those of its overlays, annotations and code
     * snippets, and of the cues of its transcripts.
     *
     * @method conditionsInUse
     * @return {Array}
     */
    function conditionsInUse() {

        var Model      = FrameTrail.module('HypervideoModel'),
            Database   = FrameTrail.module('Database'),
            conditions = [];

        if (Model) {
            ['overlays', 'annotations', 'codeSnippets'].forEach(function(kind) {
                var items;
                try { items = Model[kind]; } catch (e) { items = null; }
                (items || []).forEach(function(item) {
                    if (item && item.data && item.data.condition) { conditions.push(item.data.condition); }
                });
            });
        }

        var subtitles = (Database && Database.subtitles) || {};
        Object.keys(subtitles).forEach(function(language) {
            var cues = (subtitles[language] && subtitles[language].cues) || [];
            for (var i = 0; i < cues.length; i++) {
                if (typeof cues[i].id !== 'string' || cues[i].id.indexOf('{') === -1) { continue; }
                var condition = Rules.cueCondition(cues[i].id);
                if (condition) { conditions.push(condition); }
            }
        });

        return conditions;

    }

    /**
     * I call fn(changes) after every change of values or declarations; I return the function
     * that ends it.
     *
     * @method subscribe
     * @param {Function} fn
     * @return {Function}
     */
    function subscribe(fn) {
        listeners.push(fn);
        return function() {
            var index = listeners.indexOf(fn);
            if (index >= 0) { listeners.splice(index, 1); }
        };
    }

    /* ------------------------------------------------------------------ */
    /*  Declaring                                                         */
    /* ------------------------------------------------------------------ */

    // A failure as callers see it: { code, message }.
    function failure(code, message) {
        return { code: code, message: message || code };
    }

    /**
     * Whether the user may declare a variable: whoever may add a tag (anyone who can edit; on a
     * server a signed-in account).
     *
     * @method canDeclare
     * @return {Boolean}
     */
    function canDeclare() {
        var TagModel = FrameTrail.module('TagModel');
        return !link() && !!TagModel && TagModel.canCreate();
    }

    /**
     * Whether the user may change and delete declarations: admins.
     *
     * @method canManage
     * @return {Boolean}
     */
    function canManage() {
        var TagModel = FrameTrail.module('TagModel');
        return !link() && !!TagModel && TagModel.canManage();
    }

    // The declarations as they are stored (not as I read them): what is written is made from these.
    function storedDeclarations() {
        var stored = FrameTrail.module('Database').library.variables;
        return isObject(stored) ? JSON.parse(JSON.stringify(stored)) : {};
    }

    // On a server: one of the variable actions (src/_server/variables.php).
    function serverWrite(params) {
        return FrameTrail.module('StorageManager').serverPost(new URLSearchParams(params)).then(function(json) {
            json = json || {};
            if (String(json.code) === '0' || String(json.code) === '5') {
                FrameTrail.module('Database').adoptLibrary(json.response || {}, true);
            }
            if (String(json.code) === '0') { return; }
            throw failure({ '1': 'notAllowed', '3': 'nameInvalid', '4': 'entryInvalid', '5': 'exists' }[String(json.code)] || 'server', json.string);
        });
    }

    // Elsewhere: the index is changed by change(variables) → variables. It may run more than once (a local
    // folder's or a project file's index is read again when something else wrote it meanwhile), so it does
    // nothing but that. A library that declares its first variable gets its id.
    function localWrite(change) {

        var Database = FrameTrail.module('Database'),
            mode     = FrameTrail.getState('storageMode'),
            id       = Database.library.id || Rules.newId();

        if (mode === 'local' || mode === 'file') {
            return FrameTrail.module('StorageManager').getAdapter().updateJSON('hypervideos/_index.json', function(index) {
                index = isObject(index) ? index : { 'hypervideo-increment': 0, 'hypervideos': {} };
                index.variables = change(isObject(index.variables) ? index.variables : {});
                if (!index.id && Object.keys(index.variables).length) { index.id = id; }
                return index;
            }).then(function(index) {
                Database.adoptLibrary(index, true);
            });
        }

        // In memory: what I make of them is the truth, and leaves with Export.
        var next = change(storedDeclarations());
        Database.adoptLibrary({ id: Object.keys(next).length ? id : Database.library.id, variables: next }, true);
        return Promise.resolve();

    }

    /**
     * I declare a variable: declare('region', { label, description, values, default, remember })
     * (FrameTrailVariables.storedEntry says how an entry is stored). Never changes one that is
     * declared. The promise rejects with { code, message }: notAllowed, nameInvalid, labelEmpty,
     * exists.
     *
     * @method declare
     * @param {String} name
     * @param {Object} entry
     * @return {Promise}
     */
    function declare(name, entry) {
        if (!canDeclare()) { return Promise.reject(failure('notAllowed')); }
        if (!Rules.isName(name)) { return Promise.reject(failure('nameInvalid')); }
        var stored = Rules.storedEntry(entry);
        if (!stored) { return Promise.reject(failure('labelEmpty')); }
        if (Object.prototype.hasOwnProperty.call(storedDeclarations(), name)) { return Promise.reject(failure('exists')); }
        if (FrameTrail.getState('storageMode') === 'server') {
            return serverWrite({ a: 'variableAdd', name: name, entry: JSON.stringify(stored) });
        }
        return localWrite(function(variables) {
            if (!Object.prototype.hasOwnProperty.call(variables, name)) { variables[name] = stored; }
            return variables;
        });
    }

    /**
     * I change a variable's declaration (admins): its label, description, values, default and
     * whether it is remembered. Its name stays: conditions and sets name it. What the stored
     * entry holds beyond these keys is kept. Rejects with notAllowed, nameInvalid, labelEmpty.
     *
     * @method redeclare
     * @param {String} name
     * @param {Object} entry
     * @return {Promise}
     */
    function redeclare(name, entry) {
        if (!canManage()) { return Promise.reject(failure('notAllowed')); }
        if (!Rules.isName(name)) { return Promise.reject(failure('nameInvalid')); }
        var stored = Rules.storedEntry(entry, storedDeclarations()[name]);
        if (!stored) { return Promise.reject(failure('labelEmpty')); }
        if (FrameTrail.getState('storageMode') === 'server') {
            return serverWrite({ a: 'variableSet', name: name, entry: JSON.stringify(stored) });
        }
        return localWrite(function(variables) {
            variables[name] = stored;
            return variables;
        });
    }

    /**
     * I take a variable's declaration away (admins). Conditions and sets that name it stay as
     * they are; the variable is then one nobody declared. Rejects with notAllowed, notFound.
     *
     * @method undeclare
     * @param {String} name
     * @return {Promise}
     */
    function undeclare(name) {
        if (!canManage()) { return Promise.reject(failure('notAllowed')); }
        if (!Object.prototype.hasOwnProperty.call(storedDeclarations(), name)) { return Promise.reject(failure('notFound')); }
        if (FrameTrail.getState('storageMode') === 'server') {
            return serverWrite({ a: 'variableDelete', name: name });
        }
        return localWrite(function(variables) {
            delete variables[name];
            return variables;
        });
    }

    function unload() {
        if (observer) { observer.disconnect(); observer = null; }
        FrameTrail.removeEventListener('timeupdate', tick);
        var target = element();
        if (target) { exposed.forEach(function(attribute) { target.removeAttribute(attribute); }); }
        exposed = [];
        listeners = [];
        if (unlink) { unlink(); unlink = null; }
    }


    watch();
    tick();
    FrameTrail.addEventListener('timeupdate', tick);


    return {

        set:        set,
        clear:      clear,
        get:        get,
        all:        all,
        holds:      holds,
        shows:      shows,
        showsCue:   showsCue,
        applyBindings: applyBindings,
        fill:       fill,
        subscribe:  subscribe,
        refresh:    refresh,

        setFiltering:    setFiltering,
        automatic:       automatic,
        conditionsInUse: conditionsInUse,

        declarationsChanged: declarationsChanged,

        canDeclare: canDeclare,
        canManage:  canManage,
        declare:    declare,
        redeclare:  redeclare,
        undeclare:  undeclare,

        /**
         * The declared variables, as FrameTrailVariables.declarationsOf() reads them:
         * { <name>: { label, description, values, default, remember } }.
         * @attribute declared
         * @type Object
         * @readOnly
         */
        get declared() { return declared.variables; },

        /**
         * Whether the values are an editor's own (see the head of this file): true while editing.
         * @attribute previewing
         * @type Boolean
         * @readOnly
         */
        get previewing() { return !!preview; },

        /**
         * Whether an editor sees only what a viewer with the editor's own values gets (see
         * setFiltering()).
         * @attribute filtering
         * @type Boolean
         * @readOnly
         */
        get filtering() { return filtering; },

        onChange: {
            loggedIn: userChanged,
            // "paired" is a value conditions can ask for
            pairing: function(pairing, before) {
                if (!!(pairing && pairing.connected > 0) !== !!(before && before.connected > 0)) { refresh(); }
            },
            editMode: function(editMode, oldEditMode) {

                // An editor has values of their own, from the first edit mode to the last (see the head of this file)
                if (!link() && !!editMode !== !!preview) {
                    var before = current();
                    preview = editMode ? Rules.defaults(declared.variables) : null;
                    // One viewer's variant is asked for per editing session
                    filtering = false;
                    changed(differences(before, current()), true);
                    return;
                }

                // Editing shows every item, the Preview and the player what the conditions say; so do the modes
                // that show one viewer's variant while the editor asks for it.
                if (showsAll(oldEditMode) !== showsAll(editMode)) { refresh(); }

            }
        },

        onUnload: unload

    };

});
