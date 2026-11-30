/**
 * @module Shared
 */

/**
 * I am the ColorPicker: one row for every colour FrameTrail asks for. A chip holds a colour of the author's own (a ring
 * of the rainbow around it; a click chooses it and opens the system's picker to change it), then come the theme's colours
 * (FrameTrailMarkup.THEME_COLORS: the value stored is theme:accent …, which follows the theme), and, where a colour may
 * be left out, None. The chosen one is marked; the row wraps where its column is narrow. The chip keeps the last colour
 * of the author's own, so after None or a theme colour one click brings it back.
 *
 * I change nothing myself: onInput and onChange do.
 *
 * The theme's colours are shown as the video shows them. The edit panels and dialogs are drawn in the default palette, so
 * I read the theme in the video's container, which has it in every mode.
 *
 * @class ColorPicker
 * @static
 */

FrameTrail.defineModule('ColorPicker', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels,
        TITLES = {
            'theme:accent':     'ThemeColorAccent',
            'theme:background': 'ThemeColorBackground',
            'theme:text':       'ThemeColorText'
        },
        canvas = null;


    /**
     * I return a stored colour as the browser draws it, as #rrggbb, or null for no colour: a theme colour as the theme
     * shown has it, any CSS colour as it is (without its transparency). A colour can be one the browser works out (a
     * theme's derived colours are oklch(from …)), so it is drawn on a probe and written as hex through a canvas.
     *
     * @method toHex
     * @param {String} value
     * @return {String|null}
     */
    function toHex(value) {

        var css = FrameTrailMarkup.cssColor(value);
        if (!css || css === 'transparent') { return null; }
        if (/^#[0-9a-fA-F]{6}$/.test(css)) { return css.toLowerCase(); }

        var target = FrameTrail.getState('target');
        if (typeof target === 'string') { target = document.querySelector(target); }
        var scope = (target && (target.querySelector('.hypervideoContainer') || target.querySelector('.mainContainer'))) || target || document.body,
            probe = document.createElement('span');

        probe.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden;';
        probe.style.color = css;
        if (!probe.style.color) { return null; }   // no colour the browser knows
        scope.appendChild(probe);
        var computed = window.getComputedStyle(probe).color;
        probe.remove();

        try {
            if (!canvas) {
                canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
            }
            var context = canvas.getContext('2d', { willReadFrequently: true });
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = '#000000';
            context.fillStyle = computed;
            context.fillRect(0, 0, 1, 1);
            var pixel = context.getImageData(0, 0, 1, 1).data;
            return '#' + [pixel[0], pixel[1], pixel[2]].map(function(channel) {
                return ('0' + channel.toString(16)).slice(-2);
            }).join('');
        } catch (e) {
            return null;
        }

    }


    /**
     * I return what a theme colour (theme:accent, theme:background, theme:text) is in the theme shown,
     * as #rrggbb, or null for any other value.
     *
     * @method themeColor
     * @param {String} value
     * @return {String|null}
     */
    function themeColor(value) {

        return FrameTrailMarkup.isThemeColor(value) ? toHex(value) : null;

    }


    /**
     * I return #rrggbb for a stored colour: a theme colour as it is in the theme shown, #rrggbb as it is, anything else
     * as the fallback.
     *
     * @method inputValue
     * @param {String} value
     * @param {String} fallback #rrggbb
     * @return {String}
     */
    function inputValue(value, fallback) {

        if (FrameTrailMarkup.isThemeColor(value)) {
            return themeColor(value) || fallback;
        }
        return (/^#[0-9a-fA-F]{6}$/.test(value || '')) ? value : fallback;

    }


    /**
     * I make a colour picker. The element has setValue(value) to show a value without calling back (undo), and input
     * (the chip's <input type="color">).
     *
     * @method create
     * @param {Object} options
     * @param {String|null} options.value  the stored colour: #rrggbb or another CSS colour, a theme colour, or null for None
     * @param {String} [options.fallback]  #rrggbb the chip starts with when the value is none of the author's own (default white)
     * @param {String} [options.custom]    the colour the chip starts with instead, when the value is None or a theme colour
     *                                     (a hotspot's fill starts as its outline)
     * @param {Boolean} [options.themes]   false leaves the theme's colours out
     * @param {Boolean} [options.none]     true offers None (the value null)
     * @param {String} [options.noneLabel] what None is called (default "None")
     * @param {String} [options.label]     names the row for screen readers (the visible label is the caller's)
     * @param {Function} [options.onInput] (color) while a colour is being chosen in the system's picker
     * @param {Function} options.onChange  (color or null) once a choice is made
     * @return {HTMLElement}
     */
    function create(options) {

        var element  = document.createElement('div'),
            chip     = document.createElement('span'),
            input    = document.createElement('input'),
            swatches = [],
            // The chip's colour: one of the author's own, or what the author saw last
            custom   = toHex(options.custom) || toHex(options.value) || options.fallback || '#ffffff';

        element.className = 'colorPicker';
        element.setAttribute('role', 'group');
        if (options.label) { element.setAttribute('aria-label', options.label); }

        chip.className = 'colorPickerCustom';
        chip.title = labels['ColorPickerCustom'];
        input.type = 'color';
        input.setAttribute('aria-label', labels['ColorPickerCustom']);
        chip.appendChild(input);
        element.appendChild(chip);

        // Shows what is chosen: a theme colour or None by its swatch, any other colour by the chip
        var show = function(value) {
            var chosen = (value === null || value === undefined || value === '') ? (options.none ? 'none' : null) : value;
            if (chosen !== null && chosen !== 'none' && !FrameTrailMarkup.isThemeColor(chosen)) {
                custom = toHex(chosen) || custom;
            }
            chip.style.setProperty('--color-picker-custom', custom);
            input.value = custom;
            chip.classList.toggle('selected', chosen !== null && chosen !== 'none' && !FrameTrailMarkup.isThemeColor(chosen));
            swatches.forEach(function(swatch) {
                var selected = swatch.dataset.color === chosen;
                swatch.classList.toggle('selected', selected);
                swatch.setAttribute('aria-pressed', selected ? 'true' : 'false');
                // The theme's colours are read whenever they are shown, so a theme changed meanwhile is right
                if (swatch.dataset.color !== 'none') {
                    swatch.style.backgroundColor = themeColor(swatch.dataset.color) || '';
                }
            });
        };

        var addSwatch = function(color, title, className) {
            var swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'colorPickerSwatch' + (className ? ' ' + className : '');
            swatch.dataset.color = color;
            swatch.title = title;
            swatch.setAttribute('aria-label', title);
            swatch.addEventListener('click', function() {
                var picked = (color === 'none') ? null : color;
                show(picked);
                options.onChange(picked);
            });
            element.appendChild(swatch);
            swatches.push(swatch);
        };

        if (options.themes !== false) {
            Object.keys(FrameTrailMarkup.THEME_COLORS).forEach(function(color) {
                addSwatch(color, labels[TITLES[color]]);
            });
        }
        if (options.none) {
            addSwatch('none', options.noneLabel || labels['GenericNone'], 'colorPickerNone');
        }

        // A click on the chip chooses its colour, and the system's picker opens to change it
        input.addEventListener('click', function() {
            if (chip.classList.contains('selected')) { return; }
            show(custom);
            options.onChange(custom);
        });
        input.addEventListener('input', function() {
            show(input.value);
            if (options.onInput) { options.onInput(input.value); }
        });
        input.addEventListener('change', function() {
            show(input.value);
            options.onChange(input.value);
        });

        element.input = input;
        element.setValue = show;

        show(options.value);

        return element;

    }


    return {
        create:     create,
        toHex:      toHex,
        themeColor: themeColor,
        inputValue: inputValue
    };

});
