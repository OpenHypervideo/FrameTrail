/**
 * @module Shared
 */


/**
 * I am FrameTrailLint: checks of FrameTrail data that its JSON Schemas cannot
 * express. The schemas say whether each file is well-formed; I say whether
 * the data makes sense as a whole.
 *
 * Rules (RULES) look at one hypervideo: items outside the video, overlays
 * covering each other, items missing what their type needs, chapters out of
 * order, subtitles that belong to another video, references to resources
 * that are not in the library, and the tags its items use where they form a
 * scheme of codes (groups that do not count, ordinal scales without ranks).
 *
 *     var parts  = FrameTrailLint.partsOf(bundle, { hypervideoId: '1', duration: 600 });
 *     var result = FrameTrailLint.run(parts);                       // every rule
 *     FrameTrailLint.run(parts, { rules: ['chapter-order'] });     // some
 *     // → { errors, warnings, findings: [{ rule, severity, kind, ref, creator?, related?, message }] }
 *
 * RESULT_SCHEMA describes the result, in the schema subset of schemas/.
 *
 * checkFolder(files) looks at a whole _data folder (the serializer's folder
 * format): files that do not agree with each other, such as an annotation
 * file without its entry in the annotations index or a subtitle file no
 * hypervideo lists, and the files no schema describes: JSON given as text,
 * and subtitles the player cannot read (checkVTT(text) checks one WebVTT
 * text).
 *
 * The rules and their messages are specified by the fixtures in
 * tests/fixtures/lint/ and the rules in tests/README.md. Every finding is
 * written for a person reading it: what is wrong and why it matters.
 *
 * I touch neither the DOM nor any FrameTrail instance, so I run in the
 * browser as a plain script (window.FrameTrailLint) and in Node under
 * require().
 *
 * @class FrameTrailLint
 * @static
 */

(function(factory) {

    var Serializer = (typeof window !== 'undefined' && window.FrameTrailSerializer)
                  || (typeof require === 'function' ? require('./FrameTrailSerializer.js') : null),
        Variables  = (typeof window !== 'undefined' && window.FrameTrailVariables)
                  || (typeof require === 'function' ? require('../variables/FrameTrailVariables.js') : null),
        api        = factory(Serializer, Variables);

    if (typeof window !== 'undefined') {
        window.FrameTrailLint = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function(Serializer, Variables) {


    /**
     * The rules: id, severity ("error": the data does not do what it is
     * meant to; "warning": it may not) and what each finds.
     */
    var RULES = [
        {
            "id": "item-outside-video",
            "severity": "error",
            "description": "An overlay, annotation, code snippet or chapter that the player never reaches: it starts at or after the end of the video, or it lies before the video's start (its clip's in point). Without a known end only the start is checked."
        },
        {
            "id": "item-partly-outside",
            "severity": "warning",
            "description": "An overlay or annotation that runs past the end of the video or begins before its start: the part outside is never shown."
        },
        {
            "id": "overlay-overlap",
            "severity": "warning",
            "description": "Two overlays cover the same area at the same time, by their boxes (with box motion: the area they move in). Hotspots and cursors are left out: they are meant to lie over other overlays. Reported on the later of the two in stored order, with the other as related."
        },
        {
            "id": "unknown-resource",
            "severity": "warning",
            "description": "The clip or an item names a resource (resourceId, frametrail:resourceId) that is not in the resources index. An item keeps a copy of the resource it was made from, so it still shows; a clip that names its video only by the resource has no video. Checked only where the resources are known."
        },
        {
            "id": "empty-required",
            "severity": "error",
            "description": "An overlay, annotation or code snippet lacks what its type needs: a source (embedded media, pages, files), text (text: text or title, or a shape with a fill or an outline), HTML (html), a question and answers (quiz; answers for multipleChoice and multiSelect, each with text), a position (location: lat and lon), data (chart), the target of an action (a hotspot's, a quiz answer's, a quiz's onAnswered), code (code snippet)."
        },
        {
            "id": "missing-license",
            "severity": "warning",
            "description": "An overlay made from a library resource (frametrail:resourceId) or showing a media file (image, video, audio, pdf) has no license type (body frametrail:licenseType)."
        },
        {
            "id": "chapter-order",
            "severity": "warning",
            "description": "The chapters are not stored in order of their start, or two start at the same time. FrameTrail keeps them sorted, each start once; a file edited by hand may not."
        },
        {
            "id": "cue-outside-video",
            "severity": "warning",
            "description": "Subtitle cues start at or after the end of the video: the subtitles may belong to another video. Reported once per language. Checked only for a clip without an out point (a trimmed video's subtitles go on after the out point)."
        },
        {
            "id": "circular-view-unshown",
            "severity": "warning",
            "description": "The circular area (config.layoutArea.areaCircular) holds a view that is not shown as stored: only one collection (TimedContent) is shown there. A view of another type is ignored, and a large one is shown as medium."
        },
        {
            "id": "quiz-defaults",
            "severity": "warning",
            "description": "A quiz marks more than one answer as default (the answer decided on a tie or when nobody answers). Only the first counts."
        },
        {
            "id": "quiz-results-empty",
            "severity": "warning",
            "description": "The layout has a Quiz Results view (QuizResults), but the hypervideo has no question for it to list: no quiz overlay, and no quiz annotation together with a collection view (TimedContent) that could show it. The view stays empty."
        },
        {
            "id": "open-when-active-unused",
            "severity": "warning",
            "description": "A collection view (TimedContent) opens its layout area only while one of its annotations is active (openWhenActive), but that never happens or does nothing: the hypervideo has no annotations, so the area stays closed, or the view is in the area for paired phones (areaCompanion), where there is no area to open. Which annotations a view's filter lets through is not looked at."
        },
        {
            "id": "hide-when-paired-unused",
            "severity": "warning",
            "description": "A view in the area for paired phones (areaCompanion) is set to be hidden while a phone is paired (hideWhenPaired). That does nothing there: the setting is for the player's views, which make way for what the phones show."
        },
        {
            "id": "keyframe-points-uneven",
            "severity": "error",
            "description": "A freeform hotspot has outlines on its keyframes (points in frametrail:keyframes) that do not fit together: a keyframe has none, they have different numbers of points, or fewer than three. The outline then does not change over time: the player shows the outline of the attributes (points) all the time."
        },
        {
            "id": "keyframe-points-unused",
            "severity": "warning",
            "description": "Keyframes carry outlines (points in frametrail:keyframes) on an overlay that is not a freeform hotspot. Only a freeform hotspot has an outline; the points are kept and ignored."
        },
        {
            "id": "theme-color-unknown",
            "severity": "warning",
            "description": "A colour of an item (its type's colours, the hover style's, an animation's) names a theme colour that does not exist: a value starting with theme: other than theme:accent, theme:background and theme:text. Nothing is drawn with it: the type's default is used (a location's marker takes the theme's colour)."
        },
        {
            "id": "tag-group-unknown",
            "severity": "warning",
            "description": "A tag the hypervideo's items use is a value of a group (its group in tagdefinitions.json) that is not defined. It counts as a tag without a group: a Timelines view by tags gives it a row of its own. Checked only where the tag definitions are known."
        },
        {
            "id": "tag-group-nested",
            "severity": "warning",
            "description": "A tag the hypervideo's items use is a value of a group that is itself a value of a group (or names itself as its group). Groups have one level: the tag counts as a tag without a group. Checked only where the tag definitions are known."
        },
        {
            "id": "tag-rank-missing",
            "severity": "warning",
            "description": "A group whose values the hypervideo's items use is an ordinal scale (scale ordinal), but some of its values have no rank: they come after the ranked ones, by label, which may not be their place on the scale (their height in a Timelines view by tags). Checked only where the tag definitions are known."
        },
        {
            "id": "tag-relation-unused",
            "severity": "warning",
            "description": "An annotation says how the values of a group relate (frametrail:tagRelation evolving or contrasting), but it has no two tags that are values of one group: the setting does nothing. Checked only where the tag definitions are known."
        },
        {
            "id": "timelines-tags-empty",
            "severity": "warning",
            "description": "A Timelines view has a row per tag (filterAspect tags), but no annotation has a tag for it (one of the tags its collectionFilter.tags names, or one of their values; without such tags, any tag): the view stays empty. Which annotations its other filters let through is not looked at."
        },
        {
            "id": "condition-invalid",
            "severity": "error",
            "description": "A condition (frametrail:condition of an item, or a subtitle cue's identifier written as JSON) that cannot be read as meant: a clause under a name that cannot name a variable, or a clause that is none of the forms (a value, null, a list of them, or { \"not\": … }). Such a clause never holds, so the item is never shown; a clause on null under a name that cannot be one always holds."
        },
        {
            "id": "variable-unknown",
            "severity": "warning",
            "description": "A condition, what a hotspot or a quiz sets, or an overlay's binding (frametrail:bindings) names a viewer variable that is not declared (hypervideos/_index.json → variables), or a value its variable cannot have. A variable that is not declared is never remembered and only code or an extension can know of it; a value the variable cannot have is never set, and a condition on it never holds. Checked only where the declarations are known (a project bundle, a hypervideo bundle with variables)."
        }
    ];

    // The theme colours a colour field can name (FrameTrailMarkup.THEME_COLORS), and the colour fields of each type and
    // of every overlay, as paths in its attributes
    var THEME_COLOR_NAMES = ['theme:accent', 'theme:background', 'theme:text'],
        COMMON_COLOR_FIELDS = ['hoverStyle.borderColor', 'hoverStyle.backgroundColor',
                               'animation.in.params.color', 'animation.emphasis.params.color', 'animation.out.params.color', 'animation.text.params.color'],
        COLOR_FIELDS = {
            text:     ['box.background', 'box.textColor', 'box.titleColor', 'box.borderColor'],
            hotspot:  ['color', 'backgroundColor', 'textColor'],
            chart:    ['color', 'textColor'],
            counter:  ['color'],
            cursor:   ['color', 'outlineColor'],
            location: ['marker.color']
        };

    /**
     * What run() gives back, as a JSON Schema in the subset of schemas/:
     * FrameTrailSchema.create([RESULT_SCHEMA]).validate('lint-result.schema.json', result).
     */
    var RESULT_SCHEMA = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://frametrail.org/schemas/1/lint-result.schema.json",
        "title": "FrameTrailLint result",
        "description": "The findings of FrameTrailLint.run() for one hypervideo.",
        "type": "object",
        "required": ["errors", "warnings", "findings"],
        "properties": {
            "errors":   { "description": "How many findings have the severity error.", "type": "integer", "minimum": 0 },
            "warnings": { "description": "How many findings have the severity warning.", "type": "integer", "minimum": 0 },
            "findings": {
                "description": "By rule, in the order of FrameTrailLint.RULES; within a rule as the items are listed.",
                "type": "array",
                "items": { "$ref": "#/$defs/finding" }
            }
        },
        "$defs": {
            "finding": {
                "description": "One problem with one item, the subtitles of one language, or the hypervideo.",
                "type": "object",
                "required": ["rule", "severity", "kind", "message"],
                "properties": {
                    "rule":     { "description": "The rule's id.", "type": "string" },
                    "severity": { "description": "The rule's severity.", "type": "string", "enum": ["error", "warning"] },
                    "kind":     { "description": "What it is about: a kind of item, the subtitles, a tag (its definition), or the hypervideo itself.", "type": "string", "enum": ["overlays", "annotations", "codeSnippets", "chapters", "subtitles", "tags", "hypervideo"] },
                    "ref":      { "description": "Which one: an item's created (as stored), a chapter's start, the subtitles' language, a tag's id. Missing for the hypervideo.", "type": ["string", "number"] },
                    "creator":  { "description": "Annotations: the id of their creator, which together with created identifies an annotation across the users' files.", "type": "string" },
                    "related":  {
                        "description": "The other item it concerns (overlay-overlap).",
                        "type": "object",
                        "required": ["kind", "ref"],
                        "properties": {
                            "kind": { "description": "The other item's kind.", "type": "string" },
                            "ref":  { "description": "The other item's created.", "type": ["string", "number"] }
                        }
                    },
                    "message":  { "description": "What is wrong and why it matters, in a sentence.", "type": "string" }
                }
            }
        }
    };

    // Overlays that are meant to lie over others.
    var OVERLAPPING_TYPES = ['hotspot', 'cursor'];

    // Body types that show a source: a URL, a page, a file.
    var SOURCE_TYPES = ['image', 'video', 'audio', 'pdf', 'youtube', 'vimeo', 'wistia', 'loom', 'twitch', 'soundcloud',
                        'spotify', 'webpage', 'wikipedia', 'mastodon', 'codepen', 'figma', 'urlpreview'];

    // Body types that show a media file.
    var MEDIA_TYPES = ['image', 'video', 'audio', 'pdf'];

    // Hotspot actions that need a target.
    var TARGETED_ACTIONS = ['openUrl', 'jumpToTime', 'jumpToHypervideo'];


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }


    /* ------------------------------------------------------------------ */
    /*  Numbers and Media Fragments                                       */
    /* ------------------------------------------------------------------ */

    // Seconds as written into selectors and shown: rounded to the millisecond.
    function seconds(value) {
        return Math.round(value * 1000) / 1000;
    }

    /**
     * I read the time of a Media Fragments value: "t=12.5,20&…" →
     * { start: 12.5, end: 20 }; end is start for a point ("t=12.5"), and
     * both are 0 without a time.
     *
     * @method timeSpan
     * @param {String} value
     * @return {Object}
     */
    function timeSpan(value) {
        var m = /(?:^|&)t=([0-9.eE+-]+)(?:,([0-9.eE+-]+))?/.exec(value || '');
        if (!m) { return { start: 0, end: 0 }; }
        var start = parseFloat(m[1]),
            end   = (m[2] !== undefined) ? parseFloat(m[2]) : start;
        return { start: isFinite(start) ? start : 0, end: isFinite(end) ? end : 0 };
    }

    /**
     * I read the box of a Media Fragments value: "…&xywh=percent:10,20,30,40"
     * → { left, top, width, height }, or null without one.
     *
     * @method box
     * @param {String} value
     * @return {Object|null}
     */
    function box(value) {
        var n = '(-?[0-9.]+(?:[eE][-+]?[0-9]+)?)',
            m = new RegExp('xywh=percent:' + n + ',' + n + ',' + n + ',' + n).exec(value || '');
        return m
            ? { left: parseFloat(m[1]), top: parseFloat(m[2]), width: parseFloat(m[3]), height: parseFloat(m[4]) }
            : null;
    }

    /**
     * I return where a hypervideo's time begins (its clip's in point) and how
     * long it is: from the clip's out point, else the media's duration as
     * given (mediaDuration), else the clip's duration; null when none says.
     *
     * @method clipSpan
     * @param {Array} clips hypervideo.json → clips
     * @param {Number} [mediaDuration] seconds, as the media file tells it
     * @return {Object} { start, duration }
     */
    function clipSpan(clips, mediaDuration) {

        var clip   = (Array.isArray(clips) && isObject(clips[0])) ? clips[0] : {},
            inTime = (typeof clip['in'] === 'number') ? clip['in'] : 0,
            media  = (typeof mediaDuration === 'number' && mediaDuration > 0)
                ? mediaDuration
                : ((typeof clip.duration === 'number' && clip.duration > 0) ? clip.duration : null),
            out    = (typeof clip.out === 'number' && clip.out > 0) ? clip.out : media;

        return {
            start:    inTime,
            duration: (out !== null && out > inTime) ? seconds(out - inTime) : null
        };

    }


    /* ------------------------------------------------------------------ */
    /*  Text                                                              */
    /* ------------------------------------------------------------------ */

    var ENTITIES = { 'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': '\'', 'nbsp': ' ' };

    // A tag (a letter after < or </) or a comment; "a < b" is text.
    var TAG = /<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>/g;

    // These character references only (tests/README.md, plain text).
    function decodeEntities(text) {
        return text.replace(/&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]+);/g, function(all, name) {
            if (name.charAt(0) === '#') {
                var code = (name.charAt(1) === 'x' || name.charAt(1) === 'X') ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return (code > 0 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF)) ? String.fromCodePoint(code) : all;
            }
            var lower = name.toLowerCase();
            return Object.prototype.hasOwnProperty.call(ENTITIES, lower) ? ENTITIES[lower] : all;
        });
    }

    /**
     * I make plain text of HTML, also of HTML stored escaped (the text
     * attributes of text and html items): character references decoded, tags
     * and comments removed, decoded again, white space collapsed.
     *
     * @method plainText
     * @param {String} html
     * @return {String}
     */
    function plainText(html) {
        if (typeof html !== 'string') { return ''; }
        var text = decodeEntities(decodeEntities(html).replace(TAG, ' '));
        return text.replace(/\s+/g, ' ').trim();
    }


    /* ------------------------------------------------------------------ */
    /*  WebVTT                                                            */
    /* ------------------------------------------------------------------ */

    var TIMESTAMP = '((?:[0-9]+:)?[0-9]{1,2}:[0-9]{2}[.,][0-9]{1,3})',
        TIMING    = new RegExp('^\\s*' + TIMESTAMP + '\\s+-->\\s+' + TIMESTAMP);

    function vttSeconds(stamp) {
        var parts = stamp.replace(',', '.').split(':'),
            total = 0;
        parts.forEach(function(part) { total = total * 60 + parseFloat(part); });
        return seconds(total);
    }

    /**
     * I read the cues of a WebVTT text: { start, end, text } in seconds, text
     * as plain text on one line. Blocks are separated by empty lines; a block
     * whose first or second line is a timing line is a cue, everything else
     * (header, NOTE, STYLE, REGION) is skipped, and so is a cue without text.
     *
     * @method cues
     * @param {String} vtt
     * @return {Array}
     */
    function cues(vtt) {

        if (typeof vtt !== 'string') { return []; }

        var lines  = vtt.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n'),
            blocks = [],
            block  = [];

        lines.forEach(function(line) {
            if (line.trim() === '') {
                if (block.length) { blocks.push(block); block = []; }
            } else {
                block.push(line);
            }
        });
        if (block.length) { blocks.push(block); }

        var result = [];

        blocks.forEach(function(lines) {
            var at = TIMING.test(lines[0]) ? 0 : ((lines.length > 1 && TIMING.test(lines[1])) ? 1 : -1);
            if (at < 0) { return; }
            var timing = TIMING.exec(lines[at]),
                text   = plainText(lines.slice(at + 1).join('\n'));
            if (text === '') { return; }
            result.push({ start: vttSeconds(timing[1]), end: vttSeconds(timing[2]), text: text });
        });

        return result;

    }

    // A time stamp as the player's WebVTT parser reads it, in seconds, or null:
    // (hours:)minutes:seconds.milliseconds, minutes and seconds 00–59, a dot
    // and exactly three digits.
    function strictVttSeconds(stamp) {
        var m = /^(?:([0-9]+):)?([0-5][0-9]):([0-5][0-9])\.([0-9]{3})$/.exec(stamp);
        return m ? (parseInt(m[1] || '0', 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + parseInt(m[4], 10) / 1000) : null;
    }

    /**
     * I check a WebVTT text as the player reads it, which is stricter than
     * cues(): the first line is "WEBVTT" (after a byte order mark, and
     * optionally followed by a space or tab and more text); every line with
     * "-->" is a cue timing of two time stamps (strictVttSeconds) and
     * optional settings; a cue ends after it starts. [{ line, message }],
     * line counted from 1.
     *
     * @method checkVTT
     * @param {String} vtt
     * @return {Array}
     */
    function checkVTT(vtt) {

        var lines    = String(vtt).replace(/\r\n?/g, '\n').split('\n'),
            problems = [];

        if (lines[0].charCodeAt(0) === 0xFEFF) { lines[0] = lines[0].slice(1); }

        if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[0])) {
            problems.push({ line: 1, message: 'Does not start with the line "WEBVTT"; the player reads no subtitles from it.' });
        }

        lines.forEach(function(line, i) {
            if (line.indexOf('-->') < 0) { return; }
            var m     = /^\s*(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t].*)?$/.exec(line),
                start = m ? strictVttSeconds(m[1]) : null,
                end   = m ? strictVttSeconds(m[2]) : null;
            if (start === null || end === null) {
                problems.push({ line: i + 1, message: 'The cue timing "' + line.trim() + '" is not mm:ss.ttt --> mm:ss.ttt or hh:mm:ss.ttt --> hh:mm:ss.ttt (a dot before exactly three digits); the player skips such a cue or shows it at another time.' });
            } else if (end <= start) {
                problems.push({ line: i + 1, message: 'The cue ends at or before its start (' + m[1] + ' --> ' + m[2] + '); it is never shown.' });
            }
        });

        return problems;

    }


    /* ------------------------------------------------------------------ */
    /*  Items                                                             */
    /* ------------------------------------------------------------------ */

    // The cues of a WebVTT text whose identifier (the line above the timing line) begins like a condition written
    // as JSON: [{ start, condition }], condition null where it is no JSON object (FrameTrailVariables.cueCondition).
    function conditionalCues(vtt) {
        var found = [];
        if (typeof vtt !== 'string') { return found; }
        vtt.replace(/^\uFEFF/, '').split(/\r?\n(?:[ \t]*\r?\n)+/).forEach(function(block) {
            var lines = block.split(/\r?\n/);
            if (lines.length < 2 || lines[0].trim().charAt(0) !== '{' || lines[1].indexOf('-->') < 0) { return; }
            var start = vttSeconds(lines[1].split('-->')[0].trim());
            if (start === null) { return; }
            found.push({ start: start, condition: Variables.cueCondition(lines[0]) });
        });
        return found;
    }

    function bodyOf(item) {
        var body = Array.isArray(item.body) ? item.body[0] : item.body;
        return isObject(body) ? body : {};
    }

    function attributesOf(body) {
        return isObject(body['frametrail:attributes']) ? body['frametrail:attributes'] : {};
    }

    function selectorValue(item) {
        return (isObject(item.target) && isObject(item.target.selector)) ? item.target.selector.value : undefined;
    }

    function nonEmpty(value) {
        return typeof value === 'string' && value.trim() !== '';
    }

    function isFreeformHotspot(item) {
        var body = bodyOf(item);
        return body['frametrail:type'] === 'hotspot' && attributesOf(body).shape === 'freeform';
    }

    // The outlines on an overlay's keyframes: for each keyframe the number of
    // its points, null where it has no outline that can be read (no points, or
    // not a list of points with numbers for x and y). Null when no keyframe
    // has points at all.
    function keyframeOutlines(item) {

        var selector  = (isObject(item.target) && isObject(item.target.selector)) ? item.target.selector : {},
            keyframes = Array.isArray(selector['frametrail:keyframes']) ? selector['frametrail:keyframes'].filter(isObject) : [];

        if (!keyframes.some(function(kf) { return kf.points !== undefined; })) { return null; }

        return keyframes.map(function(kf) {
            var readable = Array.isArray(kf.points) && kf.points.every(function(p) {
                return isObject(p) && typeof p.x === 'number' && isFinite(p.x) && typeof p.y === 'number' && isFinite(p.y);
            });
            return readable ? kf.points.length : null;
        });

    }

    // A number as messages show it: seconds as stored.
    // A number of seconds in a message: to the millisecond, as FrameTrail writes times.
    function n(value) {
        return String(seconds(value));
    }

    // Where the video's time lies, as messages show it.
    function rangeText(info) {
        return (info.end !== null) ? n(info.start) + ' s to ' + n(info.end) + ' s' : 'from ' + n(info.start) + ' s';
    }

    // Who an item is: kind and ref, and for annotations their creator.
    function about(kind, item) {
        var where = { kind: kind, ref: (kind === 'chapters') ? item.start : item.created };
        if (kind === 'annotations' && isObject(item.creator) && item.creator.id !== undefined) {
            where.creator = String(item.creator.id);
        }
        return where;
    }

    function firstClip(hypervideo) {
        return (Array.isArray(hypervideo.clips) && isObject(hypervideo.clips[0])) ? hypervideo.clips[0] : {};
    }

    function hasOwn(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    // The tags an item names (frametrail:tags), texts only.
    function tagsOf(item) {
        return (Array.isArray(item['frametrail:tags']) ? item['frametrail:tags'] : []).filter(function(tag) {
            return typeof tag === 'string' && tag.length > 0;
        });
    }

    // The defined tags the hypervideo's items name, in the order first named.
    function usedTags(data) {
        var used = [];
        data.items.forEach(function(entry) {
            tagsOf(entry.item).forEach(function(tag) {
                if (hasOwn(data.tags, tag) && used.indexOf(tag) < 0) { used.push(tag); }
            });
        });
        return used;
    }

    // The row of a Timelines view by tags a tag lies in: its group (where that counts), else itself.
    function tagRow(definitions, tag) {
        return (definitions && Serializer.tagGroup(definitions, tag)) || tag;
    }

    // Every view of a layout with the area it is in.
    function layoutViews(hypervideo) {
        var layout = isObject(hypervideo.config) && isObject(hypervideo.config.layoutArea) ? hypervideo.config.layoutArea : {},
            views  = [];
        Object.keys(layout).forEach(function(area) {
            objects(layout[area]).forEach(function(view) { views.push({ area: area, view: view }); });
        });
        return views;
    }


    /* ------------------------------------------------------------------ */
    /*  The rules                                                         */
    /* ------------------------------------------------------------------ */

    // Each rule: (data, report) where report(where, message) adds a finding.
    var CHECKS = {

        'item-outside-video': function(data, report) {

            var info = data.info;

            data.spans.forEach(function(entry) {
                var span = entry.span;
                if ((info.end !== null && span.start >= info.end) || (span.end <= info.start && span.start < info.start)) {
                    report(entry.where, 'Runs from ' + n(span.start) + ' s to ' + n(span.end) + ' s, outside the video (' + rangeText(info) + '); the player never shows it.');
                }
            });

            data.points.forEach(function(entry) {
                if ((info.end !== null && entry.start >= info.end) || entry.start < info.start) {
                    report(entry.where, 'Is at ' + n(entry.start) + ' s, outside the video (' + rangeText(info) + '); the player never reaches it.');
                }
            });

        },

        'item-partly-outside': function(data, report) {

            var info = data.info;

            data.spans.forEach(function(entry) {
                var span    = entry.span,
                    outside = (info.end !== null && span.start >= info.end) || (span.end <= info.start && span.start < info.start);
                if (!outside && ((info.end !== null && span.end > info.end) || span.start < info.start)) {
                    report(entry.where, 'Runs from ' + n(span.start) + ' s to ' + n(span.end) + ' s, partly outside the video (' + rangeText(info) + '); that part is never shown.');
                }
            });

        },

        'overlay-overlap': function(data, report) {

            var placed = data.overlays.filter(function(overlay) {
                var area = box(selectorValue(overlay));
                return OVERLAPPING_TYPES.indexOf(bodyOf(overlay)['frametrail:type']) < 0 && area && area.width > 0 && area.height > 0;
            }).map(function(overlay) {
                return { overlay: overlay, area: box(selectorValue(overlay)), span: timeSpan(selectorValue(overlay)) };
            });

            placed.forEach(function(b, j) {
                for (var i = 0; i < j; i++) {
                    var a = placed[i];
                    // Two overlays whose conditions cannot hold for the same viewer are never shown together
                    if (!Variables.mayCoincide(a.overlay['frametrail:condition'], b.overlay['frametrail:condition'], data.variables)) { continue; }
                    if (a.span.start < b.span.end && b.span.start < a.span.end
                            && a.area.left < b.area.left + b.area.width && b.area.left < a.area.left + a.area.width
                            && a.area.top < b.area.top + b.area.height && b.area.top < a.area.top + a.area.height) {
                        var where = about('overlays', b.overlay);
                        where.related = { kind: 'overlays', ref: a.overlay.created };
                        report(where, 'Covers the same area as overlay ' + a.overlay.created + ' from '
                            + n(Math.max(a.span.start, b.span.start)) + ' s to ' + n(Math.min(a.span.end, b.span.end)) + ' s.');
                    }
                }
            });

        },

        'unknown-resource': function(data, report) {

            if (!data.resources) { return; }

            var known = function(id) { return Object.prototype.hasOwnProperty.call(data.resources, String(id)); },
                named = function(id) { return id !== undefined && id !== null && id !== ''; };

            var clip = firstClip(data.hypervideo);
            if (named(clip.resourceId) && !known(clip.resourceId)) {
                report({ kind: 'hypervideo' }, 'Its video is resource ' + JSON.stringify(clip.resourceId) + ', which is not in the resources index'
                    + (nonEmpty(clip.src) ? '.' : '; without a src of its own the clip has no video.'));
            }

            data.items.forEach(function(entry) {
                var id = bodyOf(entry.item)['frametrail:resourceId'];
                if (named(id) && !known(id)) {
                    report(entry.where, 'Made from resource ' + JSON.stringify(id) + ', which is not in the resources index.');
                }
            });

        },

        'empty-required': function(data, report) {

            data.items.forEach(function(entry) {

                var body    = bodyOf(entry.item),
                    type    = body['frametrail:type'],
                    attrs   = attributesOf(body),
                    missing = [];

                if (entry.where.kind === 'codeSnippets') {
                    if (!nonEmpty(body.value)) { missing.push('no code'); }
                } else if (SOURCE_TYPES.indexOf(type) >= 0) {
                    if (!nonEmpty(body.source) && !nonEmpty(body.value)) { missing.push('no source'); }
                } else if (type === 'entity') {
                    if (!nonEmpty(body.source) && !nonEmpty(body.value) && !nonEmpty(entry.item['frametrail:uri'])) { missing.push('no source'); }
                } else if (type === 'location') {
                    if (!isFinite(parseFloat(attrs.lat)) || !isFinite(parseFloat(attrs.lon))) { missing.push('no position (lat, lon)'); }
                } else if (type === 'text') {
                    // A shape that shows (a fill or an outline) is complete without text
                    var box   = isObject(attrs.box) ? attrs.box : {},
                        shows = (nonEmpty(box.background) && box.background !== 'transparent') || box.borderWidth > 0;
                    if (plainText(attrs.text) === '' && plainText(attrs.title) === '' && !shows) { missing.push('no text'); }
                } else if (type === 'html') {
                    if (!nonEmpty(attrs.text)) { missing.push('no HTML'); }
                } else if (type === 'quiz') {
                    if (plainText(attrs.question) === '') { missing.push('no question'); }
                    if (attrs.questionType === undefined || attrs.questionType === 'multipleChoice' || attrs.questionType === 'multiSelect') {
                        var answers = Array.isArray(attrs.answers) ? attrs.answers : [];
                        if (!answers.length) {
                            missing.push('no answers');
                        } else if (answers.some(function(answer) { return !isObject(answer) || plainText(answer.text) === ''; })) {
                            missing.push('an answer without text');
                        }
                    }
                } else if (type === 'chart') {
                    if (!nonEmpty(attrs.data)) { missing.push('no data'); }
                }

                if (type === 'hotspot' || type === 'quiz') {
                    Serializer.actionHolders(attrs).forEach(function(holder) {
                        if (TARGETED_ACTIONS.indexOf(holder.action) >= 0
                                && (holder.actionTarget === undefined || holder.actionTarget === null || (typeof holder.actionTarget === 'string' && holder.actionTarget.trim() === ''))) {
                            var whose = (holder === attrs) ? 'its action' : (holder === attrs.onAnswered) ? 'the action after answering' : 'the action of answer ' + (attrs.answers.indexOf(holder) + 1);
                            missing.push('no target for ' + whose + ' ' + holder.action);
                        }
                    });
                }

                if (missing.length) {
                    report(entry.where, 'Is incomplete: ' + missing.join(', ') + '.');
                }

            });

        },

        'missing-license': function(data, report) {

            data.overlays.forEach(function(overlay) {
                var body       = bodyOf(overlay),
                    resourceId = body['frametrail:resourceId'],
                    backed     = (resourceId !== undefined && resourceId !== null && resourceId !== '')
                              || (MEDIA_TYPES.indexOf(body['frametrail:type']) >= 0 && nonEmpty(body.source));
                if (backed && !nonEmpty(body['frametrail:licenseType'])) {
                    report(about('overlays', overlay), 'Has no license type (body frametrail:licenseType) for the '
                        + ((resourceId !== undefined && resourceId !== null && resourceId !== '') ? 'resource it is made from.' : 'media it shows.'));
                }
            });

        },

        'chapter-order': function(data, report) {

            var chapters = (Array.isArray(data.hypervideo.chapters) ? data.hypervideo.chapters : []).filter(function(chapter) {
                return isObject(chapter) && typeof chapter.start === 'number';
            });

            chapters.forEach(function(chapter, i) {
                if (i === 0) { return; }
                var previous = chapters[i - 1].start;
                if (chapter.start === previous) {
                    report({ kind: 'chapters', ref: chapter.start }, 'Two chapters start at ' + n(chapter.start) + ' s; each start may be used once.');
                } else if (chapter.start < previous) {
                    report({ kind: 'chapters', ref: chapter.start }, 'The chapter at ' + n(chapter.start) + ' s is stored after the one at ' + n(previous) + ' s; chapters are kept in order of their start.');
                }
            });

        },

        'cue-outside-video': function(data, report) {

            var clip = firstClip(data.hypervideo);

            if (data.info.end === null || (typeof clip.out === 'number' && clip.out > 0)) { return; }

            data.subtitles.forEach(function(entry) {
                var late = cues(entry.vtt).filter(function(cue) { return cue.start >= data.info.end; });
                if (late.length) {
                    report({ kind: 'subtitles', ref: entry.lang }, ((late.length === 1) ? '1 cue starts' : late.length + ' cues start')
                        + ' at or after the end of the video (' + n(data.info.end) + ' s), the first at ' + n(late[0].start) + ' s.');
                }
            });

        },

        'quiz-defaults': function(data, report) {

            data.items.forEach(function(entry) {
                var body    = bodyOf(entry.item),
                    answers = (body['frametrail:type'] === 'quiz' && Array.isArray(attributesOf(body).answers)) ? attributesOf(body).answers : [],
                    marked  = [];
                answers.forEach(function(answer, i) { if (isObject(answer) && answer['default'] === true) { marked.push(i + 1); } });
                if (marked.length > 1) {
                    report(entry.where, 'Marks answers ' + marked.join(', ') + ' as default: on a tie, or when nobody answers, only the first of them (answer ' + marked[0] + ') is decided.');
                }
            });

        },

        'circular-view-unshown': function(data, report) {

            var layout = isObject(data.hypervideo.config) && isObject(data.hypervideo.config.layoutArea) ? data.hypervideo.config.layoutArea : {},
                view   = Array.isArray(layout.areaCircular) ? layout.areaCircular[0] : null;

            if (!isObject(view)) { return; }

            if (view.type !== undefined && view.type !== 'TimedContent') {
                report({ kind: 'hypervideo' }, 'The ring around the video holds a ' + view.type + ' view, which it does not show: only a collection of annotations (TimedContent) is shown there.');
            } else if (view.contentSize === 'large') {
                report({ kind: 'hypervideo' }, 'The ring around the video holds a large view; it is shown, and saved, as medium.');
            }

        },

        'quiz-results-empty': function(data, report) {

            var layout = isObject(data.hypervideo.config) && isObject(data.hypervideo.config.layoutArea) ? data.hypervideo.config.layoutArea : {},
                views  = [];

            Object.keys(layout).forEach(function(area) {
                Array.prototype.push.apply(views, objects(layout[area]));
            });

            if (!views.some(function(view) { return view.type === 'QuizResults'; })) { return; }

            var collection = views.some(function(view) { return view.type === 'TimedContent'; });

            // A quiz annotation is only asked where a collection view shows it; which annotations a view's
            // filter lets through is not looked at here.
            var hasQuestion = data.items.some(function(entry) {
                return bodyOf(entry.item)['frametrail:type'] === 'quiz'
                    && (entry.where.kind === 'overlays' || (entry.where.kind === 'annotations' && collection));
            });

            if (hasQuestion) { return; }

            report({ kind: 'hypervideo' }, 'The layout has a Quiz Results view, but there is no question for it to list: no quiz overlay, and no quiz annotation that a collection view (TimedContent) shows. The view stays empty.');

        },

        'open-when-active-unused': function(data, report) {

            var layout        = isObject(data.hypervideo.config) && isObject(data.hypervideo.config.layoutArea) ? data.hypervideo.config.layoutArea : {},
                places        = { areaTop: 'in the top area', areaBottom: 'in the bottom area', areaLeft: 'in the left area', areaRight: 'in the right area', areaCircular: 'in the ring around the video' },
                hasAnnotation = data.items.some(function(entry) { return entry.where.kind === 'annotations'; });

            Object.keys(layout).forEach(function(area) {
                objects(layout[area]).forEach(function(view) {

                    // A view without a type is a collection
                    if (view.openWhenActive !== true || (view.type !== undefined && view.type !== 'TimedContent')) { return; }

                    if (area === 'areaCompanion') {
                        report({ kind: 'hypervideo' }, 'A view for paired phones is set to open its area only while an annotation is active (openWhenActive). That does nothing there: a phone has no area to open.');
                    } else if (!hasAnnotation) {
                        report({ kind: 'hypervideo' }, 'A view ' + (places[area] || 'in ' + area) + ' opens its area only while one of its annotations is active (openWhenActive), but the hypervideo has no annotations: the area stays closed.');
                    }

                });
            });

        },

        'hide-when-paired-unused': function(data, report) {

            var layout = isObject(data.hypervideo.config) && isObject(data.hypervideo.config.layoutArea) ? data.hypervideo.config.layoutArea : {};

            objects(layout.areaCompanion).forEach(function(view) {
                if (view.hideWhenPaired === true) {
                    report({ kind: 'hypervideo' }, 'A view for paired phones is set to be hidden while a phone is paired (hideWhenPaired). That does nothing there: the setting is for the player\'s views, which make way for what the phones show.');
                }
            });

        },

        'keyframe-points-uneven': function(data, report) {

            var shown = ' The outline does not change over time: the player shows the outline of the attributes (points) all the time.';

            data.overlays.forEach(function(overlay) {

                var sizes = keyframeOutlines(overlay);

                if (!sizes || !isFreeformHotspot(overlay)) { return; }

                var without = sizes.filter(function(size) { return size === null; }).length,
                    counts  = sizes.filter(function(size, i) { return size !== null && sizes.indexOf(size) === i; });

                if (without) {
                    report(about('overlays', overlay), 'Only ' + (sizes.length - without) + ' of its ' + sizes.length + ' keyframes ' + (sizes.length - without === 1 ? 'has' : 'have')
                        + ' an outline (points); every keyframe needs one.' + shown);
                } else if (counts.length > 1) {
                    report(about('overlays', overlay), 'The outlines on its keyframes have different numbers of points (' + counts.join(', ')
                        + '); the points are matched by their place in the list, so every outline needs the same number.' + shown);
                } else if (counts[0] < 3) {
                    report(about('overlays', overlay), 'The outlines on its keyframes have ' + counts[0] + ' point' + (counts[0] === 1 ? '' : 's') + '; an outline needs at least three.' + shown);
                }

            });

        },

        'theme-color-unknown': function(data, report) {

            data.items.forEach(function(entry) {
                var body       = bodyOf(entry.item),
                    attributes = attributesOf(body);
                (COLOR_FIELDS[body['frametrail:type']] || []).concat(COMMON_COLOR_FIELDS).forEach(function(path) {
                    var value = path.split('.').reduce(function(object, key) { return isObject(object) ? object[key] : undefined; }, attributes);
                    if (typeof value === 'string' && /^theme:/.test(value) && THEME_COLOR_NAMES.indexOf(value) < 0) {
                        report(entry.where, 'Its colour ' + path + ' names the theme colour "' + value + '", which does not exist: there are '
                            + 'theme:accent, theme:background and theme:text. The type\'s default is drawn instead.');
                    }
                });
            });

        },

        'tag-group-unknown': function(data, report) {

            if (!data.tags) { return; }

            usedTags(data).forEach(function(tag) {
                var group = Serializer.tagFields(data.tags[tag]).group;
                if (group !== null && !hasOwn(data.tags, group)) {
                    report({ kind: 'tags', ref: tag }, 'It is a value of the group "' + group + '", which is not defined: it counts as a tag without a group, and a Timelines view by tags gives it a row of its own.');
                }
            });

        },

        'tag-group-nested': function(data, report) {

            if (!data.tags) { return; }

            usedTags(data).forEach(function(tag) {
                var group = Serializer.tagFields(data.tags[tag]).group;
                if (group === null || !hasOwn(data.tags, group)) { return; }
                if (group === tag) {
                    report({ kind: 'tags', ref: tag }, 'It names itself as its group. Groups have one level: it counts as a tag without a group.');
                    return;
                }
                var upper = Serializer.tagFields(data.tags[group]).group;
                if (upper !== null) {
                    report({ kind: 'tags', ref: tag }, 'It is a value of "' + group + '", which is itself a value of "' + upper + '". Groups have one level: "' + tag + '" counts as a tag without a group.');
                }
            });

        },

        'tag-rank-missing': function(data, report) {

            if (!data.tags) { return; }

            var scheme = Serializer.tagScheme(data.tags),
                groups = [];

            usedTags(data).forEach(function(tag) {
                var place = scheme.tags[tag];
                if (place && place.levels > 0 && groups.indexOf(place.row) < 0) { groups.push(place.row); }
            });

            groups.forEach(function(id) {
                var row = scheme.rows.filter(function(candidate) { return candidate.id === id; })[0];
                if (!row || row.scale !== 'ordinal') { return; }
                var without = row.values.filter(function(value) { return value.rank === null; }).map(function(value) { return value.id; });
                if (!without.length) { return; }
                report({ kind: 'tags', ref: id }, 'It is an ordinal scale, but ' + ((without.length === 1)
                    ? 'its value "' + without[0] + '" has no rank: it comes'
                    : 'its values "' + without.join('", "') + '" have no rank: they come')
                    + ' after the ranked ones, by label, which may not be their place on the scale.');
            });

        },

        'tag-relation-unused': function(data, report) {

            if (!data.tags) { return; }

            data.items.forEach(function(entry) {
                var relation = entry.item['frametrail:tagRelation'];
                if (entry.where.kind !== 'annotations' || (relation !== 'evolving' && relation !== 'contrasting')) { return; }
                var counted = {},
                    paired  = tagsOf(entry.item).some(function(tag) {
                        var group = Serializer.tagGroup(data.tags, tag);
                        if (group === null) { return false; }
                        counted[group] = (counted[group] || 0) + 1;
                        return counted[group] > 1;
                    });
                if (!paired) {
                    report(entry.where, 'Its values are set to be ' + relation + ' (frametrail:tagRelation), but it has no two tags that are values of one group: the setting does nothing.');
                }
            });

        },

        'timelines-tags-empty': function(data, report) {

            var places = { areaTop: 'in the top area', areaBottom: 'in the bottom area', areaLeft: 'in the left area', areaRight: 'in the right area', areaCompanion: 'for paired phones' };

            layoutViews(data.hypervideo).forEach(function(entry) {

                var view = entry.view;
                if (view.type !== 'Timelines' || view.filterAspect !== 'tags') { return; }

                var filter  = (isObject(view.collectionFilter) && Array.isArray(view.collectionFilter.tags))
                        ? view.collectionFilter.tags.filter(function(tag) { return typeof tag === 'string' && tag.length > 0; })
                        : [],
                    rows    = filter.map(function(tag) { return tagRow(data.tags, tag); }),
                    hasRow  = data.items.some(function(item) {
                        return item.where.kind === 'annotations' && tagsOf(item.item).some(function(tag) {
                            return !rows.length || rows.indexOf(tagRow(data.tags, tag)) >= 0;
                        });
                    });

                if (hasRow) { return; }

                report({ kind: 'hypervideo' }, 'A Timelines view ' + (places[entry.area] || 'in ' + entry.area) + ' has a row per tag (filterAspect tags), but '
                    + (rows.length ? 'no annotation has one of the tags "' + filter.join('", "') + '" or one of their values' : 'no annotation has a tag')
                    + ': the view stays empty.');

            });

        },

        'condition-invalid': function(data, report) {

            function problems(condition, where, what) {
                Variables.problemsOf(condition, null).forEach(function(problem) {
                    if (problem.problem === 'name') {
                        report(where, what + ' has a clause for ' + JSON.stringify(problem.name) + ', which cannot name a variable (lowercase letters and digits, in parts joined by a dot or a dash): nothing can give it a value.');
                    } else {
                        report(where, what + ' has a clause for "' + problem.name + '" that is none of the forms (a value, null, a list of them, or { "not": … }): it never holds'
                            + ((where.kind === 'subtitles') ? ', so the cue is never shown.' : ', so the item is never shown.'));
                    }
                });
            }

            data.items.forEach(function(entry) {
                var condition = entry.item['frametrail:condition'];
                if (condition === undefined) { return; }
                if (!isObject(condition)) {
                    report(entry.where, 'Its condition is not an object of clauses: it is ignored, and the item is shown to everyone.');
                    return;
                }
                problems(condition, entry.where, 'Its condition');
            });

            data.subtitles.forEach(function(entry) {
                conditionalCues(entry.vtt).forEach(function(cue) {
                    if (cue.condition === null) {
                        report({ kind: 'subtitles', ref: entry.lang }, 'The cue at ' + n(cue.start) + ' s has an identifier that begins like a condition but is not a JSON object: the cue is shown to everyone.');
                    } else {
                        problems(cue.condition, { kind: 'subtitles', ref: entry.lang }, 'The condition of the cue at ' + n(cue.start) + ' s');
                    }
                });
            });

        },

        'variable-unknown': function(data, report) {

            if (!data.variables) { return; }

            function values(name) {
                var entry = data.variables[name];
                return (entry && entry.values) ? entry.values.map(function(declared) { return declared.value; }).join(', ') : '';
            }

            function ofCondition(condition, where, what) {
                Variables.problemsOf(condition, data.variables).forEach(function(problem) {
                    if (problem.problem === 'unknown') {
                        report(where, what + ' names the variable "' + problem.name + '", which is not declared: only code or an extension can give it a value, and it is never remembered.');
                    } else if (problem.problem === 'value') {
                        report(where, what + ' names ' + JSON.stringify(problem.value) + ' as a value of "' + problem.name + '", which the variable cannot have (' + values(problem.name) + ').');
                    }
                });
            }

            function ofSet(set, where, what) {
                if (!isObject(set)) { return; }
                Object.keys(set).forEach(function(name) {
                    if (!Variables.isName(name)) {
                        report(where, what + ' sets ' + JSON.stringify(name) + ', which cannot name a variable (lowercase letters and digits, in parts joined by a dot or a dash): nothing is set.');
                    } else if (!hasOwn(data.variables, name)) {
                        report(where, what + ' sets the variable "' + name + '", which is not declared: its value lasts only as long as the page.');
                    } else if (!Variables.allowed(data.variables[name], set[name])) {
                        report(where, what + ' sets "' + name + '" to ' + JSON.stringify(set[name]) + ', which the variable cannot have (' + values(name) + '): nothing is set.');
                    }
                });
            }

            data.items.forEach(function(entry) {
                var condition  = entry.item['frametrail:condition'],
                    body       = bodyOf(entry.item),
                    attributes = attributesOf(body);
                if (isObject(condition)) { ofCondition(condition, entry.where, 'Its condition'); }
                var bindings = entry.item['frametrail:bindings'];
                if (isObject(bindings)) {
                    Object.keys(bindings).forEach(function(attribute) {
                        var name = bindings[attribute];
                        if (!Variables.isName(name)) {
                            report(entry.where, 'Its attribute "' + attribute + '" is bound to ' + JSON.stringify(name) + ', which cannot name a variable (lowercase letters and digits, in parts joined by a dot or a dash): the stored value is always shown.');
                        } else if (!hasOwn(data.variables, name) && Variables.BUILTIN_NAMES.indexOf(name) === -1) {
                            report(entry.where, 'Its attribute "' + attribute + '" is bound to the variable "' + name + '", which is not declared: only code or an extension can give it a value, and it is never remembered.');
                        }
                    });
                }
                if (body['frametrail:type'] === 'quiz') {
                    (Array.isArray(attributes.answers) ? attributes.answers : []).forEach(function(answer, i) {
                        if (isObject(answer)) { ofSet(answer.set, entry.where, 'Answer ' + (i + 1)); }
                    });
                    if (isObject(attributes.onAnswered)) { ofSet(attributes.onAnswered.set, entry.where, 'What happens after answering'); }
                } else {
                    ofSet(attributes.set, entry.where, 'A click');
                }
            });

            data.subtitles.forEach(function(entry) {
                conditionalCues(entry.vtt).forEach(function(cue) {
                    if (cue.condition) { ofCondition(cue.condition, { kind: 'subtitles', ref: entry.lang }, 'The condition of the cue at ' + n(cue.start) + ' s'); }
                });
            });

        },

        'keyframe-points-unused': function(data, report) {

            data.overlays.forEach(function(overlay) {

                if (!keyframeOutlines(overlay) || isFreeformHotspot(overlay)) { return; }

                var body = bodyOf(overlay),
                    what = (body['frametrail:type'] === 'hotspot')
                        ? 'a hotspot with the shape "' + (attributesOf(body).shape || 'circle') + '"'
                        : 'an overlay of the type "' + body['frametrail:type'] + '"';

                report(about('overlays', overlay), 'Its keyframes carry outlines (points), but it is ' + what + ': only a freeform hotspot has an outline. The points are ignored.');

            });

        }

    };


    /* ------------------------------------------------------------------ */
    /*  Running                                                           */
    /* ------------------------------------------------------------------ */

    function objects(value) {
        return Array.isArray(value) ? value.filter(isObject) : [];
    }

    // What the rules read, once.
    function collect(parts) {

        var given       = isObject(parts) ? parts : {},
            info        = isObject(given.info) ? given.info : {},
            overlays    = objects(given.overlays),
            annotations = objects(given.annotations),
            snippets    = objects(given.codeSnippets),
            chapters    = objects(given.chapters).filter(function(chapter) { return typeof chapter.start === 'number'; }),
            items       = [];

        overlays.forEach(function(item) { items.push({ item: item, where: about('overlays', item) }); });
        annotations.forEach(function(item) { items.push({ item: item, where: about('annotations', item) }); });
        snippets.forEach(function(item) { items.push({ item: item, where: about('codeSnippets', item) }); });

        return {
            hypervideo: isObject(given.hypervideo) ? given.hypervideo : {},
            info:       { start: (typeof info.start === 'number') ? info.start : 0, end: (typeof info.end === 'number') ? info.end : null },
            overlays:   overlays,
            items:      items,
            spans:      items.filter(function(entry) { return entry.where.kind !== 'codeSnippets'; }).map(function(entry) {
                            return { where: entry.where, span: timeSpan(selectorValue(entry.item)) };
                        }),
            points:     snippets.map(function(item) { return { where: about('codeSnippets', item), start: timeSpan(selectorValue(item)).start }; })
                            .concat(chapters.map(function(chapter) { return { where: about('chapters', chapter), start: chapter.start }; })),
            subtitles:  objects(given.subtitles).map(function(entry) {
                            return { lang: String(entry.lang), vtt: (typeof entry.vtt === 'string') ? entry.vtt : null };
                        }),
            resources:  isObject(given.resources) ? given.resources : null,
            tags:       isObject(given.tagdefinitions) ? given.tagdefinitions : null,
            // The declared viewer variables as FrameTrailVariables reads them, null when they are not known
            variables:  isObject(given.variables) ? Variables.declarationsOf({ variables: given.variables }).variables : null
        };

    }

    /**
     * I run the rules on one hypervideo and return what they find:
     *
     *     { errors, warnings, findings: [{ rule, severity, kind, ref, creator?, related?, message }] }
     *
     * parts is what the rules read (partsOf() makes it from a bundle):
     *
     * * hypervideo   – hypervideo.json; chapter-order reads its chapters in
     *   stored order, unknown-resource and cue-outside-video its first clip
     * * info         – { start, end }: where the video's time begins (the
     *   clip's in point) and ends, in seconds; end null when not known
     * * overlays, annotations, codeSnippets – the items as stored, the
     *   annotations of every user
     * * chapters     – { start, title, description? }, sorted by start
     * * subtitles    – [{ lang, vtt }], vtt null when the text is not at hand
     * * resources    – the resource library by id, null when it is not known
     *   (then unknown-resource finds nothing)
     * * tagdefinitions – tagdefinitions.json, null when it is not known (then
     *   the rules about tags' groups, ranks and relations find nothing; a
     *   Timelines view by tags then has a row per tag)
     * * variables    – the declared viewer variables (hypervideos/_index.json →
     *   variables), null when they are not known (then variable-unknown finds
     *   nothing, and overlay-overlap takes every variable to have any value)
     *
     * options.rules: the ids of the rules to run (default: all).
     *
     * @method run
     * @param {Object} parts
     * @param {Object} [options]
     * @return {Object}
     */
    function run(parts, options) {

        var only = (options && Array.isArray(options.rules)) ? options.rules : null;

        (only || []).forEach(function(id) {
            if (!CHECKS[id]) { throw new Error('Unknown lint rule: ' + id); }
        });

        var data     = collect(parts),
            findings = [];

        RULES.forEach(function(rule) {

            if (only && only.indexOf(rule.id) < 0) { return; }

            CHECKS[rule.id](data, function(where, message) {
                var finding = { rule: rule.id, severity: rule.severity, kind: where.kind };
                if (where.ref !== undefined)     { finding.ref = where.ref; }
                if (where.creator !== undefined) { finding.creator = where.creator; }
                if (where.related !== undefined) { finding.related = where.related; }
                finding.message = message;
                findings.push(finding);
            });

        });

        return {
            errors:   findings.filter(function(finding) { return finding.severity === 'error'; }).length,
            warnings: findings.filter(function(finding) { return finding.severity === 'warning'; }).length,
            findings: findings
        };

    }

    // The video every item targets, as the editor finds it (Database.sourcePathOf).
    function sourcePathOf(clips, resources) {

        var clip = (Array.isArray(clips) && isObject(clips[0])) ? clips[0] : {};

        if (clip.src && clip.src.length > 3) { return clip.src; }
        if (!clip.resourceId) { return ''; }

        var resource = (resources || {})[clip.resourceId];
        return resource ? resource.src : undefined;

    }

    /**
     * I make the parts run() reads from a hypervideo bundle or a project
     * bundle (schemas/hypervideo-bundle.schema.json, project-bundle.schema.json),
     * read as the editor reads it: hypervideo.json and every annotation file
     * through FrameTrailSerializer, so items are as it would write them
     * (created in ISO form, unique per collection; annotations per creator).
     * The bundle must follow its schema.
     *
     * options:
     * * hypervideoId – in a project bundle, the hypervideo (default: the
     *   first)
     * * duration     – the length of the video in seconds as the media tells
     *   it, for a clip that does not say (its duration 0, no out point);
     *   without it the end of such a video is unknown
     *
     * @method partsOf
     * @param {Object} bundle
     * @param {Object} [options]
     * @return {Object} parts
     */
    function partsOf(bundle, options) {

        options = options || {};

        var project = isObject(bundle) && bundle.bundle === 'project',
            id      = project
                ? String((options.hypervideoId != null) ? options.hypervideoId : Object.keys(isObject(bundle.hypervideos) ? bundle.hypervideos : {})[0])
                : null,
            single  = project ? (isObject(bundle.hypervideos) ? bundle.hypervideos[id] : undefined) : bundle;

        if (!isObject(single) || !isObject(single.hypervideo)) {
            throw new Error(project ? 'No hypervideo ' + JSON.stringify(id) + ' in this bundle' : 'Not a hypervideo bundle');
        }

        var resources = project
                ? ((isObject(bundle.resources) && isObject(bundle.resources.resources)) ? bundle.resources.resources : null)
                : (isObject(single.resources) ? single.resources : null),
            // A project bundle carries every tag's definition, a hypervideo bundle those its items use (and their
            // groups); PHP's [] for {} is none
            definitions = project ? bundle.tagdefinitions : single.tagdefinitions,
            // A project bundle's index declares every viewer variable (none where it has no such key); a hypervideo
            // bundle carries the declarations of those its items name, and says nothing where it has none
            declared    = project ? (isObject(bundle.hypervideosIndex) ? (bundle.hypervideosIndex.variables || {}) : null) : single.variables,
            model     = Serializer.parseHypervideo(single.hypervideo),
            context   = { sourcePath: sourcePathOf(model.clips, resources) },
            files     = (isObject(single.annotations) && isObject(single.annotations.files)) ? single.annotations.files : {},
            texts     = isObject(single.subtitles) ? single.subtitles : {},
            span      = clipSpan(model.clips, options.duration),
            annotations = [];

        Object.keys(files).forEach(function(fileId) {
            Array.prototype.push.apply(annotations, Serializer.parseAnnotationFile(files[fileId]));
        });
        Serializer.dedupeCreated(annotations, function(annotation) { return annotation.creatorId; });

        return {
            hypervideo:   Serializer.serializeHypervideo(model, context),
            info:         { start: span.start, end: (span.duration !== null) ? seconds(span.start + span.duration) : null },
            overlays:     model.overlays.map(function(overlay) { return Serializer.serializeOverlay(overlay, context); }),
            annotations:  annotations.map(function(annotation) { return Serializer.serializeAnnotation(annotation, context); }),
            codeSnippets: model.codeSnippets.map(function(snippet) { return Serializer.serializeCodeSnippet(snippet, context); }),
            chapters:     objects(model.chapters).filter(function(chapter) { return typeof chapter.start === 'number'; })
                              .sort(function(a, b) { return a.start - b.start; }),
            subtitles:    objects(model.subtitles).map(function(entry) {
                              return { lang: String(entry.srclang), vtt: (typeof texts[entry.srclang] === 'string') ? texts[entry.srclang] : null };
                          }),
            resources:    resources,
            tagdefinitions: isObject(definitions) ? definitions : (Array.isArray(definitions) && !definitions.length ? {} : null),
            variables:    isObject(declared) ? declared : (Array.isArray(declared) && !declared.length ? {} : null)
        };

    }


    /* ------------------------------------------------------------------ */
    /*  A whole folder                                                    */
    /* ------------------------------------------------------------------ */

    // The folder of a hypervideos index entry ("./9" → "hypervideos/9/"), or null when it is none inside the tree.
    function folderOf(rel) {
        var dir = String(rel).replace(/^\.\//, '').replace(/\/+$/, '');
        if (!dir || dir.charAt(0) === '/' || dir.split('/').indexOf('..') >= 0) { return null; }
        return 'hypervideos/' + dir + '/';
    }

    function has(files, path) {
        return Object.prototype.hasOwnProperty.call(files, path);
    }

    /**
     * I check that the files of a _data folder agree with each other, which
     * no schema of a single file can say. files is the serializer's folder
     * format: paths relative to _data/ → contents (parsed JSON or its text,
     * text for .vtt files). I report, sorted by path:
     *
     * * a .json file given as text that is not JSON;
     * * a .vtt file the player cannot read as it is meant (checkVTT), once
     *   per problem, its message starting "Line <n>: ";
     * * hypervideos/_index.json: an entry whose hypervideo.json is missing,
     *   and a hypervideo.json no entry lists;
     * * a hypervideo without annotations/_index.json;
     * * an annotation file without its entry in that index, and an entry
     *   whose file is missing;
     * * a subtitles entry of hypervideo.json without its .vtt file, and a
     *   .vtt file no entry lists.
     *
     * Each problem is { path, message }. Files with invalid JSON are left
     * out of the other checks.
     *
     * @method checkFolder
     * @param {Object} files
     * @return {Array}
     */
    function checkFolder(files) {

        var problems = [],
            json     = {};

        function report(path, message) {
            problems.push({ path: path, message: message });
        }

        if (!isObject(files)) { throw new Error('A folder is a map of paths to contents'); }

        Object.keys(files).forEach(function(path) {
            if (!/\.json$/.test(path)) { return; }
            var content = files[path];
            if (typeof content !== 'string') {
                json[path] = content;
                return;
            }
            try {
                json[path] = JSON.parse(content);
            } catch (e) {
                report(path, 'Is not valid JSON: ' + e.message);
            }
        });

        Object.keys(files).forEach(function(path) {
            if (!/\.vtt$/.test(path) || typeof files[path] !== 'string') { return; }
            checkVTT(files[path]).forEach(function(problem) {
                report(path, 'Line ' + problem.line + ': ' + problem.message);
            });
        });

        var index   = json['hypervideos/_index.json'],
            entries = (isObject(index) && isObject(index.hypervideos)) ? index.hypervideos : {},
            listed  = {};

        Object.keys(entries).forEach(function(id) {
            var dir = folderOf(entries[id]);
            if (!dir) {
                report('hypervideos/_index.json', 'Lists hypervideo ' + JSON.stringify(id) + ' in ' + JSON.stringify(entries[id]) + ', which is no folder inside hypervideos/.');
                return;
            }
            listed[dir] = true;
            if (!has(files, dir + 'hypervideo.json')) {
                report('hypervideos/_index.json', 'Lists hypervideo ' + JSON.stringify(id) + ' in ' + JSON.stringify(entries[id]) + ', but ' + dir + 'hypervideo.json is missing; FrameTrail cannot load it.');
            }
        });

        Object.keys(files).forEach(function(path) {

            var m = /^(hypervideos\/[^\/]+\/)hypervideo\.json$/.exec(path);
            if (!m) { return; }

            var dir = m[1];

            if (!listed[dir]) {
                report(path, 'Is not listed in hypervideos/_index.json; FrameTrail does not show this hypervideo.');
            }

            // Annotations: the index and the files.
            var indexPath = dir + 'annotations/_index.json',
                inFolder  = {};

            Object.keys(files).forEach(function(other) {
                var name = (other.indexOf(dir + 'annotations/') === 0) ? other.slice((dir + 'annotations/').length) : null;
                if (name && name !== '_index.json' && /^[^\/]+\.json$/.test(name)) {
                    inFolder[name.replace(/\.json$/, '')] = other;
                }
            });

            if (!has(files, indexPath)) {
                report(indexPath, 'Is missing; on a server FrameTrail then loads no hypervideo at all.');
            } else if (has(json, indexPath)) {
                var annotationFiles = Serializer.parseAnnotationIndex(json[indexPath]).annotationfiles;
                Object.keys(inFolder).forEach(function(fileId) {
                    if (!has(annotationFiles, fileId)) {
                        report(inFolder[fileId], 'Has no entry in annotations/_index.json; FrameTrail does not load these annotations.');
                    }
                });
                Object.keys(annotationFiles).forEach(function(fileId) {
                    if (!has(inFolder, fileId)) {
                        report(indexPath, 'Lists the annotation file ' + JSON.stringify(fileId) + ', but ' + dir + 'annotations/' + fileId + '.json is missing; FrameTrail cannot load the hypervideo.');
                    }
                });
            }

            // Subtitles: the list in hypervideo.json and the files.
            if (!isObject(json[path])) { return; }

            var subtitles = Array.isArray(json[path].subtitles) ? json[path].subtitles : [],
                named     = {};

            subtitles.forEach(function(entry) {
                if (!isObject(entry) || !entry.srclang) { return; }
                var file = dir + 'subtitles/' + (entry.src || entry.srclang + '.vtt');
                named[file] = true;
                if (!has(files, file)) {
                    report(path, 'Lists subtitles ' + JSON.stringify(entry.srclang) + ', but ' + file + ' is missing.');
                }
            });

            Object.keys(files).forEach(function(other) {
                if (other.indexOf(dir + 'subtitles/') === 0 && /\.vtt$/.test(other) && !named[other]) {
                    report(other, 'Is not listed in the subtitles of ' + path + '; FrameTrail does not show it.');
                }
            });

        });

        return problems.map(function(problem, i) { return { problem: problem, i: i }; }).sort(function(a, b) {
            return (a.problem.path < b.problem.path) ? -1 : (a.problem.path > b.problem.path) ? 1 : a.i - b.i;
        }).map(function(entry) { return entry.problem; });

    }


    /* ------------------------------------------------------------------ */

    return {

        RULES:         RULES,
        RESULT_SCHEMA: RESULT_SCHEMA,

        run:           run,
        partsOf:       partsOf,
        checkFolder:   checkFolder,
        checkVTT:      checkVTT,

        timeSpan:      timeSpan,
        box:           box,
        clipSpan:      clipSpan,
        plainText:     plainText,
        cues:          cues

    };

});
