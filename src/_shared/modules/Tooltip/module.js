/**
 * @module Shared
 */

/**
 * I am the Tooltip module.
 *
 * I provide a single, top-layer tooltip for any element carrying a `data-tooltip-*`
 * attribute. Because the tooltip element uses the HTML Popover API, it renders in the
 * browser top layer and is therefore never clipped by an ancestor's `overflow` and needs
 * no `z-index` management — which the previous pure-CSS (`::before`/`::after`) tooltip
 * could not achieve (it was clipped inside scroll containers such as the ContentView strip).
 *
 * The legacy attribute names are preserved, so existing call sites do not change:
 *   data-tooltip-left, data-tooltip-right,
 *   data-tooltip-bottom-left, data-tooltip-bottom-right,
 *   data-tooltip-left-left, data-tooltip-right-right
 * plus a new centered `data-tooltip-top` (used by the ContentView resource strip).
 *
 * I attach delegated hover/focus listeners to this FrameTrail instance's target container,
 * so multiple FrameTrail instances on one page stay isolated.
 *
 * @class Tooltip
 * @static
 */

FrameTrail.defineModule('Tooltip', function(FrameTrail){


    // Elements carrying one of these attributes get a tooltip.
    var SELECTOR = '[data-tooltip-left], [data-tooltip-right], '
                 + '[data-tooltip-bottom-right], [data-tooltip-bottom-left], '
                 + '[data-tooltip-left-left], [data-tooltip-right-right], '
                 + '[data-tooltip-top]';

    // Maps each attribute name to a placement keyword (drives positioning + arrow direction).
    // Checked in this order; the first attribute present on the element wins.
    var PLACEMENTS = [
        ['data-tooltip-top',          'top'],          // centered above
        ['data-tooltip-left',         'above-left'],   // above, left edge aligned to host left
        ['data-tooltip-right',        'above-right'],  // above, right edge aligned to host right
        ['data-tooltip-bottom-left',  'below-left'],   // below, left aligned
        ['data-tooltip-bottom-right', 'below-right'],  // below, right aligned
        ['data-tooltip-left-left',    'right'],        // to the right of the host
        ['data-tooltip-right-right',  'left']          // to the left of the host
    ];

    var GAP = 7,      // px between host and tooltip bubble
        MARGIN = 4;   // px minimum distance from the viewport edge


    var rootElement,          // this instance's target container (delegation root)
        tooltipElement,       // the single reused popover element
        currentHost = null,   // element whose tooltip is currently shown
        removalObserver = null, // watches for the current host disappearing (see onMutation)
        pointerStationary = false; // pointer has not really moved since the last press (see onOver)


    function getTooltipData(el) {
        for (var i = 0; i < PLACEMENTS.length; i++) {
            var attr = PLACEMENTS[i][0];
            if (el.hasAttribute(attr)) {
                var text = el.getAttribute(attr);
                return text ? { text: text, placement: PLACEMENTS[i][1] } : null;
            }
        }
        return null;
    }


    function position(hostRect, placement) {

        var t = tooltipElement.getBoundingClientRect(),
            top, left;

        switch (placement) {
            case 'top':
                top  = hostRect.top - t.height - GAP;
                left = hostRect.left + (hostRect.width / 2) - (t.width / 2);
                break;
            case 'above-left':
                top  = hostRect.top - t.height - GAP;
                left = hostRect.left;
                break;
            case 'above-right':
                top  = hostRect.top - t.height - GAP;
                left = hostRect.right - t.width;
                break;
            case 'below-left':
                top  = hostRect.bottom + GAP;
                left = hostRect.left;
                break;
            case 'below-right':
                top  = hostRect.bottom + GAP;
                left = hostRect.right - t.width;
                break;
            case 'right':
                top  = hostRect.top;
                left = hostRect.right + GAP;
                break;
            case 'left':
                top  = hostRect.top;
                left = hostRect.left - t.width - GAP;
                break;
        }

        // Keep the bubble inside the viewport.
        if (left < MARGIN) left = MARGIN;
        if (left + t.width > window.innerWidth - MARGIN) left = window.innerWidth - MARGIN - t.width;
        if (top < MARGIN) top = hostRect.bottom + GAP; // no room above → flip below
        if (top + t.height > window.innerHeight - MARGIN) top = window.innerHeight - MARGIN - t.height;

        tooltipElement.style.top  = top + 'px';
        tooltipElement.style.left = left + 'px';
    }


    function show(host) {

        var data = getTooltipData(host);
        if (!data) return;

        // A thumbnail's name is not said twice: where its title is shown (a small view's one-line rows in a narrow
        // player, ContentView/style.css), the thumbnail needs no tooltip.
        if (host.getAttribute('data-tooltip-variant') === 'resourceTitle') {
            var shownTitle = host.querySelector(':scope > .resourceTitle');
            if (shownTitle && shownTitle.offsetWidth > 0 && shownTitle.offsetHeight > 0) return;
        }

        currentHost = host;
        tooltipElement.textContent = data.text;
        tooltipElement.setAttribute('data-placement', data.placement);

        // Optional appearance variant (e.g. "resourceTitle" for content-level labels such
        // as the ContentView strip and .resourceButtons), so those tooltips keep their
        // former look instead of the app UI-hint style. The variant may be set on the host
        // itself or on any ancestor (e.g. the .resourceButtons container).
        var variantEl = host.closest('[data-tooltip-variant]'),
            variant = variantEl ? variantEl.getAttribute('data-tooltip-variant') : null;
        if (variant) {
            tooltipElement.setAttribute('data-variant', variant);
        } else {
            tooltipElement.removeAttribute('data-variant');
        }

        try {
            if (!tooltipElement.matches(':popover-open')) {
                tooltipElement.showPopover();
            }
        } catch (e) {
            // Popover unsupported or already open — ignore.
        }

        position(host.getBoundingClientRect(), data.placement);

        // While a bubble is visible, watch for its host being taken out of the DOM.
        if (!removalObserver) removalObserver = new MutationObserver(onMutation);
        removalObserver.observe(rootElement, { childList: true, subtree: true });
    }


    function hide() {
        currentHost = null;
        if (removalObserver) removalObserver.disconnect();
        try {
            if (tooltipElement.matches(':popover-open')) {
                tooltipElement.hidePopover();
            }
        } catch (e) {}
    }


    // mouseover, filtered to behave like mouseenter (ignore moves within the same host).
    function onOver(e) {
        // Only follow *real* pointer movement. The browser also synthesizes mouseover when
        // it recomputes hover without the pointer moving — most visibly when a modal dialog
        // closes and the button underneath becomes hoverable again, which would pop the
        // tooltip straight back up after the very click that opened the dialog.
        if (pointerStationary) return;
        var host = e.target.closest(SELECTOR);
        if (!host || !rootElement.contains(host)) return;
        if (e.relatedTarget && host.contains(e.relatedTarget)) return;
        show(host);
    }

    // mouseout, filtered to behave like mouseleave.
    function onOut(e) {
        var host = e.target.closest(SELECTOR);
        if (!host || host !== currentHost) return;
        if (e.relatedTarget && host.contains(e.relatedTarget)) return;
        hide();
    }

    // Keyboard accessibility: show on focus (an improvement over the old hover-only CSS).
    // Restricted to :focus-visible, because a mouse click focuses the button too — without
    // that filter the click below would re-show the very tooltip onPointerDown just dismissed.
    function onFocusIn(e) {
        var host = e.target.closest(SELECTOR);
        if (!host || !rootElement.contains(host)) return;
        try {
            if (!host.matches(':focus-visible')) return;
        } catch (err) {}
        show(host);
    }

    function onFocusOut(e) {
        var host = e.target.closest(SELECTOR);
        if (!host || host !== currentHost) return;
        hide();
    }

    // The bubble is positioned from viewport coordinates, which drift on scroll/resize.
    // Simplest correct behaviour for a transient hover label: dismiss it.
    function onScrollOrResize() {
        if (currentHost) hide();
    }

    // Any pointer press dismisses the tooltip. This is what keeps a bubble from getting
    // stuck: the two cases where no mouseout can ever arrive are a click that removes its
    // own host (a delete button) and a click that opens a modal dialog over it (the host
    // goes inert under the dialog's backdrop, and the pointer never moves off it).
    function onPointerDown() {
        pointerStationary = true;
        if (currentHost) hide();
    }

    // A mousemove is only ever dispatched for actual pointer motion, so it is what
    // re-arms hover after a press. Synthesized hover recomputes carry no mousemove.
    function onMouseMove() {
        pointerStationary = false;
    }

    // Same reasoning for anything that takes the pointer away without a mouseout:
    // window/tab switches, native alert()/confirm(), devtools.
    function onWindowBlur() {
        if (currentHost) hide();
    }

    // Fires only while a bubble is shown (see show()/hide()). A host that has been removed
    // from the document — deleted item, re-rendered list — can never emit mouseout itself.
    function onMutation() {
        if (currentHost && !currentHost.isConnected) hide();
    }


    function init() {

        rootElement = document.querySelector(FrameTrail.getState('target')) || document.body;

        tooltipElement = document.createElement('div');
        tooltipElement.className = 'ftTooltip';
        tooltipElement.setAttribute('popover', 'manual');
        rootElement.appendChild(tooltipElement);

        rootElement.addEventListener('mouseover', onOver);
        rootElement.addEventListener('mouseout', onOut);
        rootElement.addEventListener('focusin', onFocusIn);
        rootElement.addEventListener('focusout', onFocusOut);
        window.addEventListener('scroll', onScrollOrResize, true);
        window.addEventListener('resize', onScrollOrResize);
        // On document, capturing: a handler that stops propagation must not keep the
        // bubble alive, and the press may land outside this instance's root.
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('mousemove', onMouseMove, {capture: true, passive: true});
        window.addEventListener('blur', onWindowBlur);
    }


    function onUnload() {
        if (!rootElement) return;
        rootElement.removeEventListener('mouseover', onOver);
        rootElement.removeEventListener('mouseout', onOut);
        rootElement.removeEventListener('focusin', onFocusIn);
        rootElement.removeEventListener('focusout', onFocusOut);
        window.removeEventListener('scroll', onScrollOrResize, true);
        window.removeEventListener('resize', onScrollOrResize);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('mousemove', onMouseMove, true);
        window.removeEventListener('blur', onWindowBlur);
        hide();
        removalObserver = null;
        if (tooltipElement && tooltipElement.parentNode) {
            tooltipElement.parentNode.removeChild(tooltipElement);
        }
        tooltipElement = null;
        currentHost = null;
    }


    init();


    return {
        hide:     hide,
        onUnload: onUnload
    };


});
