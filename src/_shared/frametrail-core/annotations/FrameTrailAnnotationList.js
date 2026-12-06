/**
 * @module Shared
 */


/**
 * I am FrameTrailAnnotationList: the rules of the list of annotations in the annotations edit mode. I touch neither the DOM nor any FrameTrail instance, so I run in the browser as a plain script (window.FrameTrailAnnotationList) and in Node under require(), for tools and tests. The AnnotationsList module draws the list, the AnnotationsController adds the annotations.
 *
 * * The list is in time order: by start, and annotations that start together by when they were made (compare). created is unique among one creator's annotations, so the order is total and does not depend on the order of the model's array.
 * * An annotation added from the list gets its time from its place there (slot): below a row it starts where that row's annotation ends, above the first row it ends where that one starts. It is LENGTH seconds long, or as long as the gap it is put into.
 * * An annotation added at a time (a drop onto the timeline, an empty list) starts there (at).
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


    return {

        LENGTH:     LENGTH,
        MIN_LENGTH: MIN_LENGTH,

        compare:    compare,
        at:         at,
        slot:       slot

    };

});
