/**
 * @module Shared
 */

/**
 * I am the TagModel.
 * I hold the instance's tag definitions (tagdefinitions.json: a label and a
 * description per tag id), add, change and delete them, and tell where tags
 * are used.
 *
 * Tags may form a scheme of codes: a tag whose group names another tag is a
 * value of that group (one level), placed among its values by rank, and a
 * group may be an ordinal scale. scheme() gives the rows and values in their
 * order (FrameTrailSerializer.tagScheme), colorOf() the colour a tag is drawn
 * in. A label is unique among the values of its group, and among the tags
 * without a group.
 *
 * Any user who can edit may add a tag (canCreate); only admins change and
 * delete them (canManage). An id never changes: items name tags by id, and
 * annotation thumbnails carry the ids as class names. A new tag's id is made
 * from its label (FrameTrailSerializer.tagID).
 *
 * I also filter the annotations of the open hypervideo for content views
 * (getContentCollection).
 *
 * @class TagModel
 * @static
 */

 FrameTrail.defineModule('TagModel', function(FrameTrail){

    var Serializer = window.FrameTrailSerializer;

    var tags      = {},
        config    = {},
        // Written on this page: the init option no longer says what the
        // definitions are, and in memory (download, static) nothing else does.
        written   = false,
        listeners = [],
        // tagScheme of the definitions, made when first asked for after they changed
        scheme    = null;


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function storageMode() {
        return FrameTrail.getState('storageMode');
    }

    // Read and written through the adapter: a local folder or a project file.
    function throughAdapter() {
        return ['local', 'file'].indexOf(storageMode()) !== -1;
    }

    // In memory only: download and static mode.
    function inMemory() {
        return ['download', 'static'].indexOf(storageMode()) !== -1;
    }

    function language() {
        return FrameTrail.module('Localization').language;
    }

    // PHP writes an empty object as [].
    function definitionsOf(data) {
        return isObject(data) ? data : {};
    }

    function setTags(data) {
        tags = definitionsOf(data);
        scheme = null;
        listeners.slice().forEach(function(listener) {
            try { listener(); } catch (e) { console.error('TagModel listener:', e); }
        });
    }

    // A failure as callers see it: { code, message, usage? }.
    function failure(code, message, extra) {
        return Object.assign({ code: code, message: message || code }, extra || {});
    }

    function serverPost(params) {
        return FrameTrail.module('StorageManager').serverPost(new URLSearchParams(params)).then(function(json) {
            return json || {};
        });
    }


    function initTagModel (success, fail) {

        config = FrameTrail.getState('config');
        updateTagModel(success, fail);

    }

    /**
     * I read the definitions again. Tags are not needed to play anything, so
     * a missing or unreadable file means no tags, never a failed load.
     *
     * @method updateTagModel
     * @param {Function} success
     * @param {Function} [fail] kept for callers; not called
     */
    function updateTagModel (success, fail) {

        var done = function(data) { setTags(data); if (success) success(); };

        // A project file is the only source of its tags (see Database.loadConfigData).
        var initOption = (storageMode() === 'file' || written) ? null : FrameTrail.getState('tagdefinitions');

        if (isObject(initOption)) {
            return done(initOption);
        }

        if (inMemory() && written) {
            return done(tags);
        }

        if (throughAdapter() || inMemory()) {
            FrameTrail.module('StorageManager').getAdapter().readJSON('tagdefinitions.json').then(done).catch(function() {
                done({});
            });
            return;
        }

        var tagUrl = typeof initOption === 'string'
            ? initOption
            : FrameTrail.module('RouteNavigation').resolveDataURL('tagdefinitions.json');
        // After a write here a cached copy would be older than what was written.
        fetch(tagUrl, { cache: (config && config.allowCaching && !written) ? 'default' : 'no-cache' })
            .then(function(r) {
                if (r.status === 404) return {};
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(done)
            .catch(function(error) {
                console.warn('FrameTrail: tag definitions could not be read (' + error.message + ')');
                done({});
            });

    }


    /**
     * @method subscribe
     * @param {Function} listener called whenever the definitions were read or written
     * @return {Function} unsubscribe
     */
    function subscribe(listener) {
        listeners.push(listener);
        return function() {
            var at = listeners.indexOf(listener);
            if (at !== -1) listeners.splice(at, 1);
        };
    }


    function has(definitions, id) {
        return Object.prototype.hasOwnProperty.call(definitions, id);
    }

    /**
     * The definitions as a scheme: { rows, tags } (FrameTrailSerializer.tagScheme), in the interface language.
     *
     * @method getScheme
     * @return {Object}
     */
    function getScheme() {
        var lang = language();
        if (!scheme || scheme.language !== lang) {
            scheme = Serializer.tagScheme(tags, lang);
            scheme.language = lang;
        }
        return scheme;
    }

    /**
     * A tag as the interface shows it. A tag that is not defined (any more)
     * has its id as label and known false. group is the group the tag counts
     * as a value of (FrameTrailSerializer.tagGroup), groupLabel its label;
     * color the colour as stored (colorOf gives the one drawn); scale and rank
     * as stored (scale "nominal" when not "ordinal"); hasValues whether other
     * tags are values of this one.
     *
     * @method getTag
     * @param {String} id
     * @return {Object} { id, label, description, known, color, group, groupLabel, scale, rank, hasValues }
     */
    function getTag(id) {

        var entry  = has(tags, id) ? tags[id] : undefined,
            lang   = language(),
            text   = Serializer.tagEntry(entry, id, lang),
            fields = Serializer.tagFields(entry),
            group  = Serializer.tagGroup(tags, id),
            place  = getScheme().tags[id];

        return {
            id:          String(id),
            label:       text.label,
            description: text.description,
            known:       entry !== undefined,
            color:       fields.color,
            group:       group,
            groupLabel:  (group !== null) ? Serializer.tagEntry(tags[group], group, lang).label : null,
            scale:       fields.scale,
            rank:        fields.rank,
            hasValues:   !!(place && place.level === 0 && place.levels > 0)
        };

    }

    /**
     * The colour of the theme's palette for tags at a value's place in its group: on an ordinal scale one of the
     * twelve steps --tag-scale-1 to --tag-scale-12, spread over the levels (the first value the lowest step, the
     * last the highest); otherwise --tag-palette-1 to --tag-palette-12 in turn.
     *
     * @method paletteColor
     * @param {String} scale  "ordinal" or "nominal"
     * @param {Number} level  1 to levels
     * @param {Number} levels
     * @return {String} a CSS value
     */
    function paletteColor(scale, level, levels) {
        if (scale === 'ordinal') {
            var step = (levels > 1) ? 1 + Math.round(11 * (level - 1) / (levels - 1)) : 12;
            return 'var(--tag-scale-' + step + ')';
        }
        return 'var(--tag-palette-' + (((Math.max(1, level) - 1) % 12) + 1) + ')';
    }

    /**
     * The colour a tag is drawn in: its own (a CSS colour or a theme colour, FrameTrailMarkup.colorValue), else
     * for a value of a group the palette's colour at its place (paletteColor), else '' (a tag without a group and
     * without a colour of its own: the caller's default).
     *
     * @method colorOf
     * @param {String} id
     * @return {String} a CSS value, or ''
     */
    function colorOf(id) {

        var own = has(tags, id) ? window.FrameTrailMarkup.colorValue(Serializer.tagFields(tags[id]).color) : '';
        if (own) return own;

        var s     = getScheme(),
            place = s.tags[id];
        if (!place || place.level === 0) return '';

        var row = null;
        for (var i = 0; i < s.rows.length; i++) {
            if (s.rows[i].id === place.row) { row = s.rows[i]; break; }
        }

        return paletteColor(row ? row.scale : 'nominal', place.level, place.levels);

    }

    /**
     * @method listTags
     * @return {Array} every defined tag (see getTag), sorted by label
     */
    function listTags() {

        var lang = language();

        return Object.keys(tags).map(getTag).sort(function(a, b) {
            return a.label.localeCompare(b.label, lang, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
        });

    }

    // The tag of definitions with this label among the values of group (null or missing: among the tags without a
    // group), other than exceptId.
    function findIn(definitions, label, exceptId, group) {

        var defs  = definitionsOf(definitions),
            key   = Serializer.tagLabelKey(label),
            lang  = language(),
            ids   = Object.keys(defs),
            among = (group === undefined) ? null : group;

        for (var i = 0; i < ids.length; i++) {
            if (ids[i] === exceptId) continue;
            if (Serializer.tagGroup(defs, ids[i]) !== among) continue;
            if (Serializer.tagLabelKey(Serializer.tagEntry(defs[ids[i]], ids[i], lang).label) === key) {
                return ids[i];
            }
        }

        return null;

    }

    /**
     * @method findByLabel
     * @param {String} label
     * @param {String} [group] among the values of this group (default: the tags without a group)
     * @return {Object|null} the tag with this label (case and white space do not matter)
     */
    function findByLabel(label, group) {
        var id = findIn(tags, label, undefined, group);
        return (id === null) ? null : getTag(id);
    }

    function fold(text) {
        return String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    }

    /**
     * Whether a tag matches what someone typed to find it: in its label,
     * description or id, without regard to case and accents.
     *
     * @method matches
     * @param {Object} tag   see getTag
     * @param {String} query
     * @return {Boolean}
     */
    function matches(tag, query) {
        var q = fold(query).trim();
        if (!q) return true;
        return [tag.label, tag.description, tag.id, tag.groupLabel].some(function(text) { return fold(text).indexOf(q) !== -1; });
    }


    /**
     * Whether the user may add tags: anyone who can edit, except where the
     * server would refuse (no account).
     *
     * @method canCreate
     * @return {Boolean}
     */
    function canCreate() {
        var UserManagement = FrameTrail.module('UserManagement');
        if (!UserManagement || !UserManagement.userID) return false;
        if (storageMode() === 'server') {
            return !!FrameTrail.getState('loggedIn') && !UserManagement.isGuestMode();
        }
        return true;
    }

    /**
     * Whether the user may change and delete tags: admins.
     *
     * @method canManage
     * @return {Boolean}
     */
    function canManage() {
        return canCreate() && FrameTrail.module('UserManagement').userRole === 'admin';
    }


    // tagdefinitions.json changed by change(definitions) → definitions, which
    // may run more than once (updateJSON runs it again when another tab or
    // program wrote the file in between) and so must not do anything else.
    function change(fn) {

        if (throughAdapter()) {
            return FrameTrail.module('StorageManager').getAdapter().updateJSON('tagdefinitions.json', function(data) {
                return fn(definitionsOf(data));
            }).then(function(data) {
                written = true;
                setTags(data);
            });
        }

        var next = fn(JSON.parse(JSON.stringify(tags)));
        written = true;
        setTags(next);
        var adapter = FrameTrail.module('StorageManager').getAdapter();
        return (adapter && adapter.writeJSON) ? adapter.writeJSON('tagdefinitions.json', next).catch(function() {}) : Promise.resolve();

    }

    function cleanText(label, description) {
        return { label: String(label || '').trim(), description: String(description || '').trim() };
    }

    function checkLabel(label) {
        if (!label) return failure('labelEmpty');
        if (label.length > 80) return failure('labelTooLong');
        return null;
    }

    /**
     * The fields of a tag beyond its text, as a change: { color, group, scale, rank }, each key only when it is to
     * change (undefined: kept), null to remove it. scale "nominal" is the default and removes it too; a rank is a
     * number (also given as text). Gives { change } or { failure } (colorInvalid, scaleInvalid, rankInvalid).
     */
    function cleanFields(fields) {

        var change = {},
            given  = isObject(fields) ? fields : {},
            blank  = function(value) { return value === null || (typeof value === 'string' && !value.trim()); };

        if (given.color !== undefined) {
            if (blank(given.color)) {
                change.color = null;
            } else if (typeof given.color === 'string' && given.color.trim().length <= 100 && window.FrameTrailMarkup.colorValue(given.color)) {
                change.color = given.color.trim();
            } else {
                return { failure: failure('colorInvalid') };
            }
        }

        if (given.group !== undefined) {
            change.group = blank(given.group) ? null : String(given.group);
        }

        if (given.scale !== undefined) {
            if (blank(given.scale) || given.scale === 'nominal') {
                change.scale = null;
            } else if (given.scale === 'ordinal') {
                change.scale = 'ordinal';
            } else {
                return { failure: failure('scaleInvalid') };
            }
        }

        if (given.rank !== undefined) {
            var rank = (typeof given.rank === 'string') ? given.rank.trim() : given.rank;
            if (blank(rank)) {
                change.rank = null;
            } else if (isFinite(Number(rank)) && (typeof rank === 'number' || /^[-+]?(\d+\.?\d*|\.\d+)$/.test(rank))) {
                change.rank = Number(rank);
            } else {
                return { failure: failure('rankInvalid') };
            }
        }

        return { change: change };

    }

    // The group a tag would be a value of after change: the change's (null: none), else the one it has.
    function groupAfter(definitions, id, change) {
        return has(change, 'group') ? change.group : Serializer.tagGroup(definitions, id);
    }

    // Why id cannot be a value of group in definitions (groupInvalid), or null when it can: a group is another
    // defined tag without a group of its own, and a tag that has values cannot become a value itself.
    function groupProblem(definitions, id, group) {
        if (group === null) return null;
        var defs = definitionsOf(definitions);
        if (group === id || !has(defs, group) || Serializer.tagFields(defs[group]).group !== null) return failure('groupInvalid');
        if (id !== null && Object.keys(defs).some(function(other) { return other !== id && Serializer.tagGroup(defs, other) === id; })) {
            return failure('groupInvalid');
        }
        return null;
    }

    // The entry a tag has after a change: what was stored (a one-label entry; a legacy one is replaced) with the new
    // text and fields, its other keys kept.
    function entryAfter(old, text, change) {
        var entry = (isObject(old) && typeof old.label === 'string') ? Object.assign({}, old) : {};
        entry.label = text.label;
        entry.description = text.description;
        Object.keys(change).forEach(function(key) {
            if (change[key] === null) { delete entry[key]; } else { entry[key] = change[key]; }
        });
        return entry;
    }

    // The fields of a change as parameters of tagAdd and tagSet: '' removes one, a missing one is kept.
    function fieldParams(params, change) {
        ['color', 'group', 'scale', 'rank'].forEach(function(key) {
            if (has(change, key)) { params[key] = (change[key] === null) ? '' : String(change[key]); }
        });
        return params;
    }


    /**
     * I add a tag with this label, or give the one that has it already
     * (among the values of the group fields name, or the tags without one).
     *
     * @method addTag
     * @param {String} label
     * @param {String} [description]
     * @param {Object} [fields] { color, group, scale, rank } (see setTag)
     * @return {Promise} the tag's id; rejects with { code, message }
     */
    function addTag(label, description, fields) {

        var text    = cleanText(label, description),
            invalid = checkLabel(text.label),
            cleaned = cleanFields(fields);

        if (invalid) return Promise.reject(invalid);
        if (cleaned.failure) return Promise.reject(cleaned.failure);
        if (!canCreate()) return Promise.reject(failure('notAllowed'));

        var extra = cleaned.change,
            group = has(extra, 'group') ? extra.group : null,
            wrong = groupProblem(tags, null, group);

        if (wrong) return Promise.reject(wrong);

        var existing = findIn(tags, text.label, undefined, group);
        if (existing !== null) return Promise.resolve(existing);

        if (storageMode() !== 'server') {
            var id;
            return change(function(data) {
                var found = findIn(data, text.label, undefined, group);
                if (found !== null) { id = found; return data; }
                id = Serializer.tagID(text.label, data);
                data[id] = entryAfter(undefined, text, extra);
                return data;
            }).then(function() { return id; });
        }

        // The server never adds over an id that is taken (code 5), and then
        // answers with the definitions as they are: use the tag if it is the
        // one meant, else make another id from them once more.
        var attempt = function(retry) {
            var id = Serializer.tagID(text.label, tags);
            return serverPost(fieldParams({ a: 'tagAdd', tagName: id, label: text.label, description: text.description }, extra)).then(function(json) {
                if (String(json.code) === '0') {
                    written = true;
                    setTags(json.response);
                    return id;
                }
                if (String(json.code) === '5') {
                    setTags(json.response);
                    var found = findIn(tags, text.label, undefined, group);
                    if (found !== null) return found;
                    if (retry) return attempt(false);
                }
                throw failure(String(json.code) === '1' ? 'notAllowed' : 'failed', json.string);
            });
        };

        return attempt(true);

    }

    /**
     * I add a tag with exactly this id, if there is none (an import keeping
     * the ids its items name). An existing tag is kept as it is.
     *
     * @method ensureTag
     * @param {String} id
     * @param {String} label
     * @param {String} [description]
     * @param {Object} [fields] { color, group, scale, rank } as the imported definition has them; what is not valid
     *                          is left out
     * @return {Promise} rejects with { code, message }
     */
    function ensureTag(id, label, description, fields) {

        var text  = cleanText(label || id, description),
            extra = {};

        if (has(tags, id)) return Promise.resolve();

        // Each field on its own: an imported definition with one field that is no good keeps the others
        ['color', 'group', 'scale', 'rank'].forEach(function(key) {
            if (!isObject(fields) || fields[key] === undefined || fields[key] === null) return;
            var one = {};
            one[key] = fields[key];
            var cleaned = cleanFields(one);
            if (!cleaned.failure) Object.assign(extra, cleaned.change);
        });
        if (extra.group === null) delete extra.group;

        if (storageMode() !== 'server') {
            return change(function(data) {
                if (!has(data, id)) {
                    data[id] = entryAfter(undefined, text, extra);
                    Object.keys(data[id]).forEach(function(key) { if (data[id][key] === null) delete data[id][key]; });
                }
                return data;
            });
        }

        return serverPost(fieldParams({ a: 'tagAdd', tagName: id, label: text.label, description: text.description }, extra)).then(function(json) {
            if (String(json.code) === '0' || String(json.code) === '5') {
                written = true;
                setTags(json.response);
                return;
            }
            throw failure('failed', json.string);
        });

    }

    /**
     * I set a tag's label and description, and those of its other fields
     * that fields names, defining the id when it is not (yet, or any more).
     * Everything else the tag's entry holds is kept. A tag with a label per
     * language gets the one-label form. Admins only.
     *
     * fields: { color, group, scale, rank }, each only when it changes
     * (undefined keeps it, null or '' removes it): a colour (CSS or a theme
     * colour), the id of the group it is a value of (another tag without a
     * group; a tag that has values cannot get one), "ordinal" or "nominal",
     * a number.
     *
     * @method setTag
     * @param {String} id
     * @param {String} label
     * @param {String} [description]
     * @param {Object} [fields]
     * @return {Promise} rejects with { code } labelEmpty, labelTooLong, labelTaken, groupInvalid, colorInvalid,
     *                   scaleInvalid, rankInvalid, notAllowed, failed
     */
    function setTag(id, label, description, fields) {

        var text    = cleanText(label, description),
            invalid = checkLabel(text.label),
            cleaned = cleanFields(fields);

        if (invalid) return Promise.reject(invalid);
        if (cleaned.failure) return Promise.reject(cleaned.failure);
        if (!canManage()) return Promise.reject(failure('notAllowed'));

        var extra = cleaned.change,
            group = groupAfter(tags, id, extra),
            wrong = groupProblem(tags, id, group);

        if (wrong) return Promise.reject(wrong);
        if (findIn(tags, text.label, id, group) !== null) return Promise.reject(failure('labelTaken'));

        if (storageMode() !== 'server') {
            return change(function(data) {
                data[id] = entryAfter(data[id], text, extra);
                return data;
            });
        }

        return serverPost(fieldParams({ a: 'tagSet', tagName: id, label: text.label, description: text.description }, extra)).then(function(json) {
            if (String(json.code) !== '0') {
                throw failure(String(json.code) === '1' ? 'notAllowed' : 'failed', json.string);
            }
            written = true;
            setTags(json.response);
        });

    }

    /**
     * I delete a tag's definition. Items that name it keep it, shown as a tag
     * that is no longer defined. Admins only. Without force the server refuses
     * a tag in use ({ code: 'inUse', usage }); elsewhere nothing is checked.
     *
     * @method deleteTag
     * @param {String} id
     * @param {Boolean} [force]
     * @return {Promise}
     */
    function deleteTag(id, force) {

        if (!canManage()) return Promise.reject(failure('notAllowed'));

        if (storageMode() !== 'server') {
            return change(function(data) {
                delete data[id];
                return data;
            });
        }

        return serverPost({ a: 'tagDelete', tagName: id, force: force ? '1' : '' }).then(function(json) {
            if (String(json.code) === '5') {
                throw failure('inUse', json.string, { usage: json.response });
            }
            if (String(json.code) !== '0') {
                throw failure(String(json.code) === '1' ? 'notAllowed' : 'failed', json.string);
            }
            written = true;
            setTags(json.response);
        });

    }


    // { id: { count, hypervideos } } of the items in a _data folder map.
    function usageInFolder(files) {

        var usage = {},
            index = isObject(files['hypervideos/_index.json']) ? files['hypervideos/_index.json'].hypervideos : null;

        Object.keys(isObject(index) ? index : {}).forEach(function(hypervideoID) {

            var dir   = 'hypervideos/' + String(index[hypervideoID]).replace(/^\.\//, '') + '/',
                hv    = files[dir + 'hypervideo.json'],
                items = (isObject(hv) && Array.isArray(hv.contents)) ? hv.contents.slice() : [];

            Object.keys(files).forEach(function(path) {
                if (path.indexOf(dir + 'annotations/') === 0 && /\/[^\/]+\.json$/.test(path)
                        && !/\/_index\.json$/.test(path) && Array.isArray(files[path])) {
                    items = items.concat(files[path]);
                }
            });

            items.forEach(function(item) {
                var named = (isObject(item) && Array.isArray(item['frametrail:tags'])) ? item['frametrail:tags'] : [];
                named.filter(function(tag, at) { return typeof tag === 'string' && named.indexOf(tag) === at; }).forEach(function(tag) {
                    usage[tag] = usage[tag] || { count: 0, hypervideos: [] };
                    usage[tag].count++;
                    if (usage[tag].hypervideos.indexOf(String(hypervideoID)) === -1) {
                        usage[tag].hypervideos.push(String(hypervideoID));
                    }
                });
            });

        });

        return usage;

    }

    /**
     * Where tags are used: every id an overlay, code snippet or annotation of
     * any hypervideo names, defined or not. On a server what is saved (the
     * server counts); elsewhere also the open hypervideo as it is now.
     *
     * @method usage
     * @return {Promise} { id: { count, hypervideos: [ids] } }
     */
    function usage() {

        if (storageMode() === 'server') {
            return serverPost({ a: 'tagUsage' }).then(function(json) {
                if (String(json.code) !== '0') throw failure('failed', json.string);
                return definitionsOf(json.response);
            });
        }

        var BundleExport = FrameTrail.module('BundleExport');
        if (!BundleExport) return Promise.resolve({});

        return BundleExport.collectFolder('project').then(usageInFolder);

    }


    function getAllTags() {
        return tags;
    }


    /**
     * Tag ids with the values of every group among them (after them, in the scheme's order).
     *
     * @method withValues
     * @param {Array} ids
     * @return {Array}
     */
    function withValues(ids) {
        if (!ids.length) return ids;
        var out = ids.map(String);
        getScheme().rows.forEach(function(row) {
            if (out.indexOf(row.id) === -1) return;
            row.values.forEach(function(value) { if (out.indexOf(value.id) === -1) out.push(value.id); });
        });
        return out;
    }


    function getContentCollection (
        arrayOfTagnames, // if empty, collect all items regardless of tagname
        overlays, // unused: only annotations are collected
        annotations, // bool
        arrayOfUserIDsForAnnotations,
        searchText,
        arrayOfContentTypes // frametrail:type
    ) {

        // "_currentUser" stands for whoever is signed in (nobody: it matches no one). Resolved into a list of my
        // own: the one given is a view's stored filter, which must keep saying "_currentUser".
        var currentUserID = String(FrameTrail.module('UserManagement').userID || ''),
            userIDs = (arrayOfUserIDsForAnnotations || []).map(function(id) {
                return (id === '_currentUser' && currentUserID.length > 0) ? currentUserID : String(id);
            });

        // A group named lets its values through too
        var wanted = withValues(arrayOfTagnames || []);

        // An annotation with a condition is collected only for viewers for whom it holds (while editing: for everyone).
        var Variables = FrameTrail.module('Variables');

        return FrameTrail.module('HypervideoModel').annotations.filter(function (annotationItem) {

            var match = false,
                annotationData = annotationItem.data;

            if (Variables && !Variables.shows(annotationData)) {
                return false;
            }

            if (wanted.length === 0) {
                match = true
            } else {
                for (var i in annotationData.tags) {
                    if (wanted.indexOf( annotationData.tags[i] ) > -1) {
                        match = true;
                        break;
                    }
                }
            }

            // no user ids means no filtering by user
            if (userIDs.length > 0 && userIDs.indexOf(String(annotationData.creatorId)) < 0) {
                match = false;
            }

            // empty arrayOfContentTypes means no filtering by content types
            if (arrayOfContentTypes.length > 0) {
                if (arrayOfContentTypes.indexOf(annotationData.type) < 0) {
                    match = false;
                }
            }

            // empty searchText string means no filtering by search text
            if (searchText.length > 0) {
                if (annotationData.name.toLowerCase().indexOf(searchText.toLowerCase()) < 0) {
                    match = false;
                }
            }

            return match;

        });

    }




    return {
        initTagModel: initTagModel,
        updateTagModel: updateTagModel,
        subscribe: subscribe,

        getAllTags: getAllTags,
        getScheme: getScheme,
        getTag: getTag,
        colorOf: colorOf,
        paletteColor: paletteColor,
        withValues: withValues,
        listTags: listTags,
        findByLabel: findByLabel,
        matches: matches,

        canCreate: canCreate,
        canManage: canManage,

        addTag: addTag,
        ensureTag: ensureTag,
        setTag: setTag,
        deleteTag: deleteTag,
        usage: usage,

        getContentCollection: getContentCollection,
    }

});
