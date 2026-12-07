/**
 * @module Shared
 */


/**
 * I am FrameTrailAnnotationList: the rules of the list of annotations in the annotations edit mode. I touch neither the DOM nor any FrameTrail instance, so I run in the browser as a plain script (window.FrameTrailAnnotationList) and in Node under require(), for tools and tests. The AnnotationsList module draws the list, the AnnotationsController adds the annotations.
 *
 * * The list is in time order: by start, and annotations that start together by when they were made (compare). created is unique among one creator's annotations, so the order is total and does not depend on the order of the model's array.
 * * An annotation added from the list gets its time from its place there (slot): below a row it starts where that row's annotation ends, above the first row it ends where that one starts. It is LENGTH seconds long, or as long as the gap it is put into.
 * * An annotation added at a time (a drop onto the timeline, an empty list) starts there (at).
 * * The timeline's tag filter shows only the annotations that have a tag chosen (or a value of a group chosen), and those without tags where that is chosen (passesTags). Its menu lists the tags the annotations have, in the order of the tag scheme (tagEntries).
 *
 * All times are absolute seconds of the media: a clip runs from range.start (its offsetIn) to range.end (offsetIn + duration).
 *
 * @class FrameTrailAnnotationList
 * @static
 */

(function(factory) {

    var api = factory();

    if (typeof window !== 'undefined') {
        window.FrameTrailAnnotationList = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function() {

    'use strict';

    // Seconds a new annotation lasts, and the least room a place needs to be used as it is: a new annotation in
    // a gap shorter than that would be a sliver nobody can grab in the timeline.
    var LENGTH     = 4,
        MIN_LENGTH = 1;


    function isNumber(value) {

        return typeof value === 'number' && isFinite(value);

    }


    // The clip's start and end, and the playhead inside it.
    function rangeOf(range) {

        var start = (range && isNumber(range.start)) ? range.start : 0,
            end   = (range && isNumber(range.end) && range.end > start) ? range.end : start,
            playhead = (range && isNumber(range.playhead)) ? range.playhead : start;

        return { start: start, end: end, playhead: Math.max(start, Math.min(end, playhead)) };

    }


    /**
     * I compare two annotations ({ start, created }) for the list: by their start, and those that start together by created (the earlier one first).
     *
     * @method compare
     * @param {Object} a
     * @param {Object} b
     * @return {Number}
     */
    function compare(a, b) {

        var byStart = (a.start || 0) - (b.start || 0);

        if (byStart) { return byStart; }

        if (isNumber(a.created) && isNumber(b.created)) { return a.created - b.created; }

        var first  = String(a.created === undefined ? '' : a.created),
            second = String(b.created === undefined ? '' : b.created);

        return (first < second) ? -1 : ((first > second) ? 1 : 0);

    }


    /**
     * I return the span of an annotation added at a time: it starts there (inside the clip) and lasts LENGTH seconds, less at the clip's end. With less than MIN_LENGTH left it is the clip's last LENGTH seconds.
     *
     * @method at
     * @param {Number} time
     * @param {Object} range { start, end }
     * @return {Object} { start, end }
     */
    function at(time, range) {

        var clip  = rangeOf(range),
            start = Math.max(clip.start, Math.min(clip.end, isNumber(time) ? time : clip.start)),
            end   = Math.min(start + LENGTH, clip.end);

        if (end - start < MIN_LENGTH) {
            start = Math.max(clip.start, clip.end - LENGTH);
            end   = clip.end;
        }

        return { start: start, end: end };

    }


    /**
     * I return the span of an annotation added between two rows of the list: above and below are the spans ({ start, end }) of the rows around the place, null where there is none (above the first row, below the last one, both in an empty list).
     *
     * * An empty list: at the playhead (range.playhead).
     * * Above the first row: it ends where that row starts, LENGTH seconds or the room there is. null with less than MIN_LENGTH of room: there is no such place.
     * * Between two rows with a gap of at least MIN_LENGTH: from the upper one's end, LENGTH seconds or up to the lower one's start.
     * * Between two rows without such a gap: from the middle between their starts, so it is listed between them, LENGTH seconds.
     * * Below the last row: from its end, LENGTH seconds or up to the clip's end; with less than MIN_LENGTH left, the clip's last LENGTH seconds, not before that row's start.
     *
     * A place that lies outside the clip (annotations stay where they are when a hypervideo is shortened) gives the span at() gives for its start.
     *
     * @method slot
     * @param {Object} above
     * @param {Object} below
     * @param {Object} range { start, end, playhead }
     * @return {Object} { start, end } or null
     */
    function slot(above, below, range) {

        var clip = rangeOf(range),
            start,
            end;

        if (!above && !below) {
            return at(clip.playhead, clip);
        }

        if (!above) {

            end   = Math.min(below.start, clip.end);
            start = Math.max(clip.start, end - LENGTH);

            return (end - start < MIN_LENGTH) ? null : { start: start, end: end };

        }

        if (!below) {

            start = above.end;
            end   = Math.min(start + LENGTH, clip.end);

            if (end - start < MIN_LENGTH) {
                end   = clip.end;
                start = Math.max(clip.start, clip.end - LENGTH, above.start);
            }

        } else if (below.start - above.end >= MIN_LENGTH) {

            start = above.end;
            end   = Math.min(start + LENGTH, below.start);

        } else {

            start = (above.start + below.start) / 2;
            end   = Math.min(start + LENGTH, clip.end);

        }

        if (start < clip.start || end > clip.end || end - start < MIN_LENGTH) {
            return at(start, clip);
        }

        return { start: start, end: end };

    }


    function has(object, key) {

        return !!object && Object.prototype.hasOwnProperty.call(object, key);

    }


    /**
     * I say whether an annotation's tags pass the timeline's tag filter. filter is { tags: [ids], untagged }; scheme is the tag scheme (FrameTrailSerializer.tagScheme, TagModel.getScheme()). With nothing chosen everything passes. An annotation without tags passes where untagged is chosen; one with tags where one of them is chosen, or is a value of a group that is chosen (as a content view's collectionFilter.tags lets a group's values through). A value chosen does not let its group through.
     *
     * @method passesTags
     * @param {Array} tags the annotation's tags
     * @param {Object} filter { tags, untagged }
     * @param {Object} scheme { rows, tags }
     * @return {Boolean}
     */
    function passesTags(tags, filter, scheme) {

        var chosen   = (filter && Array.isArray(filter.tags)) ? filter.tags.map(String) : [],
            untagged = !!(filter && filter.untagged),
            own      = Array.isArray(tags) ? tags : [],
            places   = scheme && scheme.tags;

        if (!chosen.length && !untagged) { return true; }
        if (!own.length) { return untagged; }

        return own.some(function(tag) {
            tag = String(tag);
            if (chosen.indexOf(tag) !== -1) { return true; }
            var place = has(places, tag) ? places[tag] : null;
            return !!place && place.level > 0 && chosen.indexOf(place.row) !== -1;
        });

    }


    /**
     * I return the entries of the tag filter's menu for the tags of some annotations (one list per annotation): how many have no tags, and every tag they have with how many have it, in the order of the scheme (FrameTrailSerializer.tagScheme): a group (a tag without a group of its own), then its values (value: true). A group counts the annotations that have it or one of its values, each once, so a group is listed where only its values are used. Tags that are not defined (defined: false) come last, by id.
     *
     * @method tagEntries
     * @param {Array} tagLists [[ids], …]
     * @param {Object} scheme { rows, tags }
     * @return {Object} { untagged, entries: [{ id, value, defined, count }] }
     */
    function tagEntries(tagLists, scheme) {

        var rows     = (scheme && Array.isArray(scheme.rows)) ? scheme.rows : [],
            places   = scheme && scheme.tags,
            counts   = Object.create(null),
            listed   = Object.create(null),
            entries  = [],
            untagged = 0;

        function count(id, seen) {
            if (seen[id]) { return; }
            seen[id] = true;
            counts[id] = (counts[id] || 0) + 1;
        }

        (Array.isArray(tagLists) ? tagLists : []).forEach(function(tags) {
            var list = Array.isArray(tags) ? tags : [],
                seen = Object.create(null);
            if (!list.length) { untagged++; return; }
            list.forEach(function(tag) {
                tag = String(tag);
                count(tag, seen);
                var place = has(places, tag) ? places[tag] : null;
                if (place && place.level > 0) { count(place.row, seen); }
            });
        });

        function add(id, value, defined) {
            listed[id] = true;
            entries.push({ id: id, value: value, defined: defined, count: counts[id] });
        }

        rows.forEach(function(row) {
            if (!counts[row.id]) { return; }
            add(row.id, false, true);
            (row.values || []).forEach(function(value) {
                if (counts[value.id]) { add(value.id, true, true); }
            });
        });

        Object.keys(counts).filter(function(id) { return !listed[id]; }).sort().forEach(function(id) {
            add(id, false, has(places, id));
        });

        return { untagged: untagged, entries: entries };

    }


    return {

        LENGTH:     LENGTH,
        MIN_LENGTH: MIN_LENGTH,

        compare:    compare,
        at:         at,
        slot:       slot,
        passesTags: passesTags,
        tagEntries: tagEntries

    };

});
