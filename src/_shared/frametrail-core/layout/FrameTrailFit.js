/**
 * @module Shared
 */


/**
 * I am FrameTrailFit: how far content must shrink to fit its box. I touch neither the DOM nor any FrameTrail instance, so I run in the browser as a plain script (window.FrameTrailFit) and in Node under require(), for tools and tests. The caller lays the content out and measures it (Overlay.scaleOverlayElement() for a quiz, ResourceHotspot.fitLabel() for a hotspot's label).
 *
 * Content keeps its own size while it fits. When it does not, it is laid out larger by 1 / f and shown at f: the box gets more room in the content's own pixels, text wraps less, and everything is shown smaller by the same factor. I find the largest f at which it fits, with few layouts.
 *
 * @class FrameTrailFit
 * @static
 */

(function(factory) {

    var api = factory();

    if (typeof window !== 'undefined') {
        window.FrameTrailFit = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function() {

    'use strict';

    // Below this a shrunk content is no longer readable: it stays there and overflows.
    var DEFAULT_MIN = 0.25;

    // A step up smaller than this is not worth another layout.
    var MIN_STEP = 0.005;

    // Measured ratios have rounding in them.
    var EPSILON = 1e-9;


    function fits(ratio) {

        return !(ratio > 1 + EPSILON);

    }


    /**
     * I return the largest scale f (min to 1) at which content fits its box, and leave the content laid out at it.
     *
     * measure(f) lays the content out at scale f (larger by 1 / f, shown at f) and returns how much it overflows: what it
     * needs by what it has, the larger of height and width (1 or less fits; a tolerance for rounded pixels is the
     * caller's). Not a number counts as fitting.
     *
     * The first guess, 1 / ratio, fits whenever the content needs no more room when it is laid out wider, which is the
     * case for text (it wraps less) and for a word that is too long (it is as wide as before). Up to three steps up
     * follow, each kept only when it fits: at most six layouts.
     *
     * @method shrinkScale
     * @param {Function} measure  f → overflow ratio
     * @param {Object} [options]  { min: the smallest scale (default 0.25) }
     * @return {Number}
     */
    function shrinkScale(measure, options) {

        options = options || {};

        var min = (typeof options.min === 'number' && options.min > 0 && options.min <= 1) ? options.min : DEFAULT_MIN;

        var ratio = measure(1);
        if (fits(ratio)) { return 1; }

        var scale = Math.max(min, 1 / ratio);
        ratio = measure(scale);

        // Content that needs more room when it is wider (rare): step down until it fits or reaches the smallest scale
        var down = 0;
        while (!fits(ratio) && scale > min && down < 3) {
            scale = Math.max(min, scale / ratio * 0.98);
            ratio = measure(scale);
            down++;
        }
        if (!fits(ratio)) { return scale; }

        // Up while it still fits: the wider layout may have made room. After a step that does not fit, the next lies
        // between the largest scale that fits and it, where their ratios say 1 is (text that wraps in steps).
        var low = scale, lowRatio = ratio, high = null, highRatio = null, last = scale;
        for (var i = 0; i < 3; i++) {
            var next = (high === null)
                ? Math.min(1, low / Math.max(lowRatio, EPSILON))
                : low + (high - low) * Math.min(0.9, Math.max(0.1, (1 - lowRatio) / (highRatio - lowRatio)));
            if (next - low < MIN_STEP) { break; }
            var nextRatio = measure(next);
            last = next;
            if (fits(nextRatio)) {
                low = next;
                lowRatio = nextRatio;
            } else {
                high = next;
                highRatio = nextRatio;
            }
        }
        scale = low;

        if (last !== scale) { measure(scale); }

        return scale;

    }


    return {

        DEFAULT_MIN: DEFAULT_MIN,

        shrinkScale: shrinkScale

    };

});
