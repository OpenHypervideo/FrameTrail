/**
 * @module Shared
 */

/**
 * I am the SearchSelect: a dropdown that can be searched, for a choice from a long list (a language). A field drawn
 * as a select (.custom-select, generic.css) shows the chosen entry; a click opens the list of all entries, typing
 * filters it (names and ids, without case and accents; an exact id first, then names that start with the text), the
 * arrow keys move, Enter, Tab or a click chooses, Esc closes the list and puts the chosen entry back. Text that chose
 * nothing is put back when the field is left.
 *
 * Where a value the list does not have may be typed (any language code), options.typed is asked about text that no
 * entry matches exactly: it offers an entry for it (after the matches, unless one of them is it), or a note why it
 * cannot be taken (above the matches).
 *
 * The list is a menu (.ft-menu) in the top layer, so neither the edit panel nor a dialog clips it.
 *
 * @class SearchSelect
 * @static
 */

FrameTrail.defineModule('SearchSelect', function(FrameTrail){

    var labels  = FrameTrail.module('Localization').labels,
        counter = 0;


    // Text as it is compared while searching: without case and accents
    function fold(text) {
        return String(text == null ? '' : text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    }


    /**
     * @method create
     * @param {Object}         options
     * @param {Array|Function} options.items        [{ id, label, title? }] in the order shown, or a function returning them (read whenever the list is drawn)
     * @param {String}         [options.value]      the id chosen at the start
     * @param {String}         [options.placeholder] the field's text while nothing is chosen
     * @param {String}         [options.label]      the field's accessible name (the placeholder without)
     * @param {String}         [options.id]         the field's id, for a <label for>
     * @param {Function}       [options.typed]      (text) → { id, label } for text typed that no entry matches exactly, a note (String) why it cannot be taken, or null
     * @param {String}         [options.noMatch]    the note when nothing matches
     * @param {Function}       options.onChange     (id) after a choice
     * @return {Object} { element, input, value(), focus() }
     */
    function create(options) {

        var uid       = 'searchSelect' + (++counter),
            element   = document.createElement('div'),
            input     = document.createElement('input'),
            list      = document.createElement('div'),
            choices   = [],
            focused   = -1,
            filtering = false,      // whether the field holds text typed to search (else the chosen entry)
            chosen    = null;       // { id, label }

        element.className = 'custom-select searchSelect';

        input.type = 'text';
        input.autocomplete = 'off';
        input.spellcheck = false;
        if (options.id) input.id = options.id;
        if (options.placeholder) input.placeholder = options.placeholder;
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', uid + '-list');
        if (options.label || options.placeholder) input.setAttribute('aria-label', options.label || options.placeholder);

        list.id = uid + '-list';
        list.className = 'ft-menu ft-menu-list searchSelectList';
        list.setAttribute('popover', 'manual');
        list.setAttribute('role', 'listbox');

        element.appendChild(input);
        element.appendChild(list);


        function items() {
            var all = (typeof options.items === 'function') ? options.items() : options.items;
            return Array.isArray(all) ? all : [];
        }

        function isOpen() {
            return list.matches(':popover-open');
        }

        // The entries that match the text typed: an exact id or name first, then names (or a word of them) that start
        // with it, then the rest that contain it; in the list's order within each. ranked[0]: the exact ones.
        function matches(query) {

            var q      = fold(query),
                ranked = [[], [], []];

            if (!q) { ranked[2] = items(); return ranked; }


            items().forEach(function(item) {
                var id    = fold(item.id),
                    label = fold(item.label);
                if (id === q || label === q) {
                    ranked[0].push(item);
                } else if (label.indexOf(q) === 0 || label.split(/[\s(]+/).some(function(word) { return word.indexOf(q) === 0; })) {
                    ranked[1].push(item);
                } else if (label.indexOf(q) !== -1 || id.indexOf(q) !== -1 || (item.title && fold(item.title).indexOf(q) !== -1)) {
                    ranked[2].push(item);
                }
            });

            return ranked;

        }

        function option(item) {
            var row = document.createElement('div');
            row.className = 'ft-menu-item' + (chosen && String(chosen.id) === String(item.id) ? ' current' : '');
            row.id = uid + '-option-' + choices.length;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', chosen && String(chosen.id) === String(item.id) ? 'true' : 'false');
            row.textContent = item.label;
            if (item.title) row.title = item.title;
            // Keep the focus in the field: a click on the list must not end it.
            row.addEventListener('mousedown', function(evt) { evt.preventDefault(); });
            row.addEventListener('click', function() { choose(item); });
            choices.push({ element: row, item: item });
            list.appendChild(row);
        }

        function note(text) {
            var row = document.createElement('div');
            row.className = 'ft-menu-note';
            row.textContent = text;
            row.addEventListener('mousedown', function(evt) { evt.preventDefault(); });
            list.appendChild(row);
        }

        function renderList() {

            var query  = filtering ? input.value.trim() : '',
                ranked = matches(query),
                found  = ranked[0].concat(ranked[1], ranked[2]),
                offer  = (query && !ranked[0].length && options.typed) ? options.typed(query) : null;

            list.innerHTML = '';
            choices = [];

            if (typeof offer === 'string' && offer) { note(offer); }

            found.forEach(option);

            if (offer && typeof offer === 'object' && !found.some(function(item) { return String(item.id) === String(offer.id); })) {
                option(offer);
            }

            if (!list.children.length) { note(options.noMatch || labels['GenericNoMatch']); }

            // What Enter takes: the first match while searching, else the chosen entry.
            var current = -1;
            if (!filtering && chosen) {
                choices.forEach(function(choice, i) { if (String(choice.item.id) === String(chosen.id)) current = i; });
            }
            setFocused(filtering ? (choices.length ? 0 : -1) : current);

        }

        function setFocused(index) {
            focused = index;
            choices.forEach(function(choice, i) { choice.element.classList.toggle('focused', i === index); });
            if (index >= 0 && choices[index]) {
                input.setAttribute('aria-activedescendant', choices[index].element.id);
                // The list's own scroll only: scrollIntoView would scroll the panel around the field, too.
                var row = choices[index].element;
                if (row.offsetTop < list.scrollTop) {
                    list.scrollTop = row.offsetTop;
                } else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
                    list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
                }
            } else {
                input.removeAttribute('aria-activedescendant');
            }
        }

        // Below the field, or above it where there is more room; as wide as the field at least
        function place() {

            if (!element.isConnected) { close(); return; }
            if (!isOpen()) return;

            var rect  = input.getBoundingClientRect(),
                below = window.innerHeight - rect.bottom - 6,
                above = rect.top - 6,
                up    = below < 200 && above > below;

            list.style.minWidth  = Math.max(180, rect.width) + 'px';
            list.style.maxHeight = Math.max(80, Math.min(320, up ? above : below)) + 'px';
            list.style.left      = Math.max(4, Math.min(window.innerWidth - list.offsetWidth - 4, rect.left)) + 'px';
            list.style.top       = (up ? rect.top - 2 - list.offsetHeight : rect.bottom + 2) + 'px';

        }

        function open() {
            if (!element.isConnected || input.disabled) return;
            // The chosen entry's text is selected: typing replaces it and searches.
            if (!filtering) input.select();
            if (!isOpen()) {
                list.showPopover();
                input.setAttribute('aria-expanded', 'true');
                window.addEventListener('scroll', place, true);
                window.addEventListener('resize', place);
            }
            renderList();
            place();
            // The chosen entry in the middle of the list (after placing: before, the list has no height of its own)
            if (!filtering && focused >= 0 && choices[focused]) {
                var row = choices[focused].element;
                list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
            }
        }

        function close() {
            if (isOpen()) list.hidePopover();
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
        }

        // The field shows the chosen entry again (or nothing): text typed that chose nothing is gone.
        function restore() {
            filtering = false;
            input.value = chosen ? chosen.label : '';
        }

        function choose(item) {
            var changed = !chosen || String(chosen.id) !== String(item.id);
            chosen = { id: item.id, label: item.label };
            restore();
            close();
            if (document.activeElement === input) input.select();
            if (changed) options.onChange(item.id);
        }


        var keepSelection = false;

        input.addEventListener('mousedown', function() {
            if (document.activeElement !== input) {
                // The click that focuses the field (which opens the list): its mouseup would put the caret where the
                // text was selected.
                keepSelection = true;
            } else if (isOpen() && !filtering) {
                // A click on the field while the list is open closes it, as a select's would.
                close();
            } else {
                keepSelection = !filtering;
                open();
            }
        });
        input.addEventListener('mouseup', function(evt) {
            if (keepSelection) {
                keepSelection = false;
                evt.preventDefault();
            }
        });
        input.addEventListener('focus', open);
        input.addEventListener('input', function() {
            filtering = true;
            open();
        });
        input.addEventListener('blur', function() {
            close();
            restore();
        });

        input.addEventListener('keydown', function(evt) {

            switch (evt.key) {
                case 'ArrowDown':
                case 'ArrowUp':
                    evt.preventDefault();
                    if (!isOpen()) { open(); return; }
                    if (!choices.length) return;
                    var step = (evt.key === 'ArrowDown') ? 1 : -1;
                    setFocused(focused < 0 ? (step > 0 ? 0 : choices.length - 1) : Math.max(0, Math.min(choices.length - 1, focused + step)));
                    break;
                case 'Enter':
                    evt.preventDefault();
                    if (isOpen() && focused >= 0 && choices[focused]) {
                        choose(choices[focused].item);
                    } else if (!isOpen()) {
                        open();
                    }
                    break;
                case 'Escape':
                    // Closes the list, not the dialog or the selection around it.
                    if (isOpen() || filtering) {
                        evt.preventDefault();
                        evt.stopPropagation();
                        close();
                        restore();
                        input.select();
                    }
                    break;
                case 'Tab':
                    // Takes what was searched for, as Enter would; the focus goes on.
                    if (isOpen() && filtering && focused >= 0 && choices[focused]) {
                        choose(choices[focused].item);
                    }
                    close();
                    break;
            }

        });


        if (options.value != null && options.value !== '') {
            var start = items().filter(function(item) { return String(item.id) === String(options.value); })[0]
                || (options.typed ? options.typed(String(options.value)) : null);
            if (start && typeof start === 'object') {
                chosen = { id: start.id, label: start.label };
                input.value = start.label;
            }
        }

        return {
            element: element,
            input:   input,
            value:   function() { return chosen ? chosen.id : null; },
            focus:   function() { input.focus(); }
        };

    }


    return {
        create: create
    };

});
