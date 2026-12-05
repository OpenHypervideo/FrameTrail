/**
 * @module Shared
 */

/**
 * I am the TagPicker: the tags of something as chips, and a field to add
 * more. Typing filters the defined tags; "Create tag …" adds a new one for
 * whoever may (TagModel.canCreate), and admins find "Manage tags…" at the
 * bottom of the list. A tag that is no longer defined shows as its id,
 * marked, so it can be seen and removed.
 *
 * A tag that is a value of a group shows as "Group · value", and a tag
 * drawn in a colour (its own, or its group's palette: TagModel.colorOf)
 * has a dot of it.
 *
 * The same picker chooses from a fixed list (createList: the types or users
 * of a content view's filter), without creating or managing anything.
 *
 * I change nothing myself: onAdd and onRemove do, and I draw the list I was
 * given again afterwards.
 *
 * The list is a popover in the top layer, so neither the edit panel nor a
 * dialog clips it.
 *
 * @class TagPicker
 * @static
 */

FrameTrail.defineModule('TagPicker', function(FrameTrail){

    var labels  = FrameTrail.module('Localization').labels,
        counter = 0;


    // Text as it is compared while searching: without case and accents
    function fold(text) {
        return String(text == null ? '' : text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    }

    // A tag as the picker names it: with its group in front, if it is a value of one
    function tagText(tag) {
        return tag.groupLabel ? tag.groupLabel + ' \u00b7 ' + tag.label : tag.label;
    }

    // The dot before a chip or a choice in its tag's colour (from data: a custom property, which only colours it)
    function colorDot(color) {
        var dot = document.createElement('span');
        dot.className = 'tagPickerDot';
        dot.style.setProperty('--tag-color', color);
        return dot;
    }


    /**
     * @method create
     * @param {Object} options
     * @param {Array|Function} options.selected  the tag ids shown as chips, or a function returning them; read on every redraw
     * @param {Function} options.onAdd     (id) when a tag is chosen or created
     * @param {Function} options.onRemove  (id) when a chip's × is clicked
     * @param {String}   [options.placeholder] the field's text while it is empty, where "Add tag …" does not fit (a filter)
     * @param {Boolean}  [options.framed]  chips and field in one frame, drawn as a text field (beside other fields: a filter)
     * @return {Object} { element, refresh }
     */
    function create(options) {

        var TagModel = FrameTrail.module('TagModel');

        return picker(options, {
            chipClass: 'tagItem',
            dataKey: 'tag',
            placeholder: labels['TagPickerPlaceholder'],
            removeLabel: labels['TagRemove'],
            chip: function(id) {
                var tag = TagModel.getTag(id);
                return { id: tag.id, label: tagText(tag), known: tag.known, title: tag.known ? (tag.description || tagText(tag)) : labels['TagUnknown'], color: tag.known ? TagModel.colorOf(tag.id) : '' };
            },
            choices: function(query, have) {
                return TagModel.listTags().filter(function(tag) {
                    return have.indexOf(tag.id) === -1 && TagModel.matches(tag, query);
                }).map(function(tag) {
                    return { id: tag.id, label: tagText(tag), title: tag.description, color: TagModel.colorOf(tag.id) };
                }).sort(function(a, b) {
                    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
                });
            },
            exact: function(query) { return !!TagModel.findByLabel(query); },
            canCreate: function() { return TagModel.canCreate(); },
            create: function(label) { return TagModel.addTag(label); },
            createLabel: labels['TagPickerCreate'],
            createFailed: labels['TagErrorCreateFailed'],
            noMatch: labels['TagPickerNoMatch'],
            alreadyAdded: labels['TagPickerAlreadyAdded'],
            empty: function() {
                if (TagModel.listTags().length) return '';
                return TagModel.canCreate() ? labels['TagPickerNoTagsCreate'] : labels['TagNoTagsDefined'];
            },
            manage: function() {
                var ManageTagsDialog = FrameTrail.module('ManageTagsDialog');
                return (ManageTagsDialog && TagModel.canManage()) ? { label: labels['TagPickerManage'], open: function() { ManageTagsDialog.open(); } } : null;
            },
            // Labels change when the definitions do, here or in another picker.
            subscribe: function(fn) { return TagModel.subscribe(fn); }
        });

    }


    /**
     * The same picker for a fixed list of choices, such as the types or the users a content view's filter names:
     * typing filters the list, nothing is created or managed. A chip whose id is not in the list (a user this
     * instance does not have) shows the label options.label gives it, marked.
     *
     * @method createList
     * @param {Object} options  as create(), and:
     * @param {Function} options.items     () → [{ id, label, title? }], read whenever the list is drawn
     * @param {Function} [options.label]   (id) → the label of a chip whose id the items do not have
     * @param {String}   [options.chipClass] the class of the chips (typeItem, userItem); tagItem without
     * @return {Object} { element, refresh }
     */
    function createList(options) {

        function find(id) {
            var items = options.items() || [];
            for (var i = 0; i < items.length; i++) {
                if (String(items[i].id) === String(id)) return items[i];
            }
            return null;
        }

        return picker(options, {
            chipClass: options.chipClass || 'tagItem',
            placeholder: '',
            removeLabel: labels['GenericRemove'],
            chip: function(id) {
                var item = find(id);
                return item
                    ? { id: id, label: item.label, known: true, title: item.title || '' }
                    : { id: id, label: options.label ? options.label(id) : String(id), known: false, title: '' };
            },
            choices: function(query, have) {
                var q    = fold(query).trim(),
                    ids  = have.map(String);
                return (options.items() || []).filter(function(item) {
                    return ids.indexOf(String(item.id)) === -1
                        && (!q || [item.label, item.title, item.id].some(function(text) { return fold(text).indexOf(q) !== -1; }));
                });
            },
            exact: function(query) {
                var q = fold(query).trim();
                return (options.items() || []).some(function(item) { return fold(item.label).trim() === q; });
            },
            canCreate: function() { return false; },
            noMatch: labels['GenericNoMatch'],
            alreadyAdded: labels['GenericNoMatch'],
            empty: function() { return ''; },
            manage: function() { return null; },
            subscribe: null
        });

    }


    function picker(options, source) {

        var uid      = 'tagPicker' + (++counter),
            element  = document.createElement('div'),
            input    = document.createElement('input'),
            list     = document.createElement('div'),
            choices  = [],
            focused  = -1,
            busy     = false,
            problem  = '',
            seenConnected = false,
            placeholder = options.placeholder || source.placeholder;

        element.className = 'tagPicker' + (options.framed ? ' framed' : '');

        input.type = 'text';
        input.className = 'tagPickerInput';
        input.placeholder = placeholder;
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', uid + '-list');
        if (placeholder) input.setAttribute('aria-label', placeholder);
        input.autocomplete = 'off';

        list.id = uid + '-list';
        list.className = 'ft-menu ft-menu-list tagPickerList';
        list.setAttribute('popover', 'manual');
        list.setAttribute('role', 'listbox');

        element.appendChild(input);
        element.appendChild(list);

        // A framed picker is one field: a press on its frame, between its chips, goes to the field
        if (options.framed) {
            element.addEventListener('mousedown', function(evt) {
                if (evt.target === element) {
                    evt.preventDefault();
                    input.focus();
                }
            });
        }


        function selected() {
            var list = (typeof options.selected === 'function') ? options.selected() : options.selected;
            return Array.isArray(list) ? list : [];
        }

        function isOpen() {
            return list.matches(':popover-open');
        }

        function renderChips() {

            element.querySelectorAll(':scope > .tagPickerChip').forEach(function(chip) { chip.remove(); });

            selected().forEach(function(id) {

                var entry  = source.chip(id),
                    chip   = document.createElement('div'),
                    remove = document.createElement('div');

                chip.className = source.chipClass + ' tagPickerChip' + (entry.known ? '' : ' unknown');
                chip.dataset[source.dataKey || 'id'] = entry.id;
                chip.textContent = entry.label;
                if (entry.color) chip.insertBefore(colorDot(entry.color), chip.firstChild);
                if (entry.title) chip.title = entry.title;

                remove.className = 'deleteItem';
                remove.setAttribute('role', 'button');
                remove.setAttribute('aria-label', source.removeLabel + ': ' + entry.label);
                remove.innerHTML = '<span class="icon-cancel"></span>';
                remove.addEventListener('click', function() {
                    options.onRemove(entry.id);
                    refresh();
                });

                chip.appendChild(remove);
                element.insertBefore(chip, input);

            });

        }

        function option(className, text, choose) {
            var row = document.createElement('div');
            row.className = className + ' ft-menu-item';
            row.id = uid + '-option-' + choices.length;
            row.setAttribute('role', 'option');
            row.textContent = text;
            // Keep the focus in the field: a click on the list must not end it.
            row.addEventListener('mousedown', function(evt) { evt.preventDefault(); });
            row.addEventListener('click', function() { choose(); });
            choices.push({ element: row, choose: choose });
            list.appendChild(row);
            return row;
        }

        function hint(text) {
            var row = document.createElement('div');
            row.className = 'tagPickerHint ft-menu-note';
            row.textContent = text;
            row.addEventListener('mousedown', function(evt) { evt.preventDefault(); });
            list.appendChild(row);
        }

        function renderList() {

            var query   = input.value.trim(),
                exact   = query ? source.exact(query) : false,
                matches = source.choices(query, selected());

            list.innerHTML = '';
            choices = [];

            matches.forEach(function(item) {
                var row = option('tagPickerOption', item.label, function() { choose(item.id); });
                if (item.color) row.insertBefore(colorDot(item.color), row.firstChild);
                if (item.title) row.title = item.title;
            });

            if (query && !exact && source.canCreate()) {
                option('tagPickerOption tagPickerCreate', source.createLabel.replace('{label}', query), function() { createItem(query); });
            }

            if (problem) {
                hint(problem);
            } else if (!choices.length) {
                if (exact) {
                    hint(source.alreadyAdded);
                } else if (query) {
                    hint(source.noMatch);
                } else if (source.empty()) {
                    hint(source.empty());
                }
            }

            var manage = source.manage();
            if (manage) {
                var separator = document.createElement('div');
                separator.className = 'ft-menu-separator';
                list.appendChild(separator);
                option('tagPickerOption tagPickerManage', manage.label, function() {
                    close();
                    manage.open();
                });
            }

            // What Enter takes: the first match while typing, nothing before.
            setFocused(query && choices.length ? 0 : -1);

        }

        function setFocused(index) {
            focused = index;
            choices.forEach(function(choice, i) { choice.element.classList.toggle('focused', i === index); });
            if (index >= 0 && choices[index]) {
                input.setAttribute('aria-activedescendant', choices[index].element.id);
                choices[index].element.scrollIntoView({ block: 'nearest' });
            } else {
                input.removeAttribute('aria-activedescendant');
            }
        }

        function place() {

            if (!isOpen()) return;

            // Below the frame of a framed picker, else below the field
            var rect   = (options.framed ? element : input).getBoundingClientRect(),
                height = list.offsetHeight,
                top    = rect.bottom + 2;

            list.style.minWidth = Math.max(170, rect.width) + 'px';
            if (top + height > window.innerHeight - 4 && rect.top - height - 2 > 4) {
                top = rect.top - height - 2;
            }
            list.style.left = Math.max(4, Math.min(window.innerWidth - list.offsetWidth - 4, rect.left)) + 'px';
            list.style.top  = Math.max(4, top) + 'px';

        }

        function open() {
            if (!element.isConnected || busy) return;
            renderList();
            // Nothing to offer (everything added, and no way to make or manage more).
            if (!list.children.length) { close(); return; }
            if (!isOpen()) {
                list.showPopover();
                input.setAttribute('aria-expanded', 'true');
                window.addEventListener('scroll', place, true);
                window.addEventListener('resize', place);
            }
            place();
        }

        function close() {
            if (isOpen()) list.hidePopover();
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
            problem = '';
        }

        function choose(id) {
            input.value = '';
            problem = '';
            if (selected().map(String).indexOf(String(id)) === -1) options.onAdd(id);
            refresh();
            if (document.activeElement === input) open();
        }

        function createItem(label) {
            busy = true;
            input.disabled = true;
            close();
            source.create(label).then(function(id) {
                busy = false;
                input.disabled = false;
                input.focus();
                choose(id);
            }, function(error) {
                busy = false;
                input.disabled = false;
                input.focus();
                console.warn('FrameTrail: the tag could not be created:', error && error.message);
                problem = source.createFailed;
                open();
            });
        }

        function refresh() {
            renderChips();
            if (isOpen()) {
                renderList();
                if (list.children.length) { place(); } else { close(); }
            }
        }


        input.addEventListener('focus', open);
        input.addEventListener('click', open);
        input.addEventListener('input', function() { problem = ''; open(); });
        input.addEventListener('blur', function() {
            // After a click on the list, which keeps the focus here.
            setTimeout(function() { if (document.activeElement !== input) close(); }, 0);
        });

        input.addEventListener('keydown', function(evt) {

            switch (evt.key) {
                case 'ArrowDown':
                case 'ArrowUp':
                    evt.preventDefault();
                    if (!isOpen()) { open(); return; }
                    if (!choices.length) return;
                    var step = (evt.key === 'ArrowDown') ? 1 : -1;
                    setFocused(focused < 0 ? (step > 0 ? 0 : choices.length - 1) : (focused + step + choices.length) % choices.length);
                    break;
                case 'Enter':
                    evt.preventDefault();
                    if (isOpen() && focused >= 0 && choices[focused]) choices[focused].choose();
                    break;
                case 'Escape':
                    // Closes the list, not the dialog around it.
                    if (isOpen() || input.value) {
                        evt.preventDefault();
                        evt.stopPropagation();
                        input.value = '';
                        close();
                    }
                    break;
                case 'Backspace':
                    if (!input.value && selected().length) {
                        evt.preventDefault();
                        options.onRemove(selected()[selected().length - 1]);
                        refresh();
                    }
                    break;
                case 'Tab':
                    close();
                    break;
            }

        });

        if (source.subscribe) {
            var unsubscribe = source.subscribe(function() {
                if (!element.isConnected) {
                    if (seenConnected) { close(); unsubscribe(); }
                    return;
                }
                seenConnected = true;
                refresh();
            });
        }

        renderChips();

        return { element: element, refresh: refresh };

    }


    return {
        create:     create,
        createList: createList
    };

});
