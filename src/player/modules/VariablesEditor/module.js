/**
 * @module Player
 */


/**
 * I am the VariablesEditor: what the editor shows of viewer variables (docs/DATA-MODEL.md,
 * "Viewer variables"; the Variables module holds them).
 *
 * * editCondition(item, onChange): the dialog "Shown when" of an overlay or annotation, which
 *   writes its condition (frametrail:condition, item.data.condition). One row per variable:
 *   is / is not one of some values, has no value, has any value. A clause written by hand in
 *   another form is shown as it is and kept.
 * * renderSetControl(holder, options): the row "Set variable" of an action (a hotspot's
 *   attributes, a quiz answer, a quiz's onAnswered), which writes holder.set.
 * * manage(): the dialog of the library's variables. Whoever may add a tag declares a variable,
 *   admins change and delete them (Variables.declare / redeclare / undeclare). Its "Viewing as"
 *   column sets the editor's own values, which the Preview shows the film for.
 *
 * @class VariablesEditor
 * @static
 */


FrameTrail.defineModule('VariablesEditor', function(FrameTrail){

    var labels = FrameTrail.module('Localization').labels,
        Rules  = window.FrameTrailVariables;

    var manageDialog = null;


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function Variables() {
        return FrameTrail.module('Variables');
    }

    function element(tag, className, text) {
        var el = document.createElement(tag);
        if (className) { el.className = className; }
        if (text !== undefined) { el.textContent = text; }
        return el;
    }

    // A <select> in the wrapper generic.css styles; options: [{ value, label }].
    function select(options, selected, className) {
        var wrapper = element('div', 'custom-select' + (className ? ' ' + className : '')),
            control = element('select');
        options.forEach(function(option) {
            var entry = element('option', '', option.label);
            entry.value = option.value;
            control.appendChild(entry);
        });
        control.value = selected;
        wrapper.appendChild(control);
        return { wrapper: wrapper, control: control };
    }

    // The variables to choose from: the declared ones, and those the data names without a declaration.
    function variableOptions(alsoNamed) {
        var declared = Variables().declared,
            options  = Object.keys(declared).map(function(name) {
                return { value: name, label: (declared[name].label !== name) ? declared[name].label + ' (' + name + ')' : name };
            });
        (alsoNamed || []).forEach(function(name) {
            if (name && !Object.prototype.hasOwnProperty.call(declared, name)) { options.push({ value: name, label: name }); }
        });
        return options;
    }

    function declaredValues(name) {
        var entry = Variables().declared[name];
        return (entry && entry.values) ? entry.values : null;
    }

    function messageOf(failure) {
        var byCode = {
            notAllowed:   labels['VariablesErrorNotAllowed'],
            nameInvalid:  labels['VariablesErrorName'],
            labelEmpty:   labels['VariablesErrorLabel'],
            exists:       labels['VariablesErrorExists'],
            entryInvalid: labels['VariablesErrorLabel']
        };
        return byCode[failure && failure.code] || (failure && failure.message) || labels['ErrorGeneric'];
    }


    /* ------------------------------------------------------------------ */
    /*  Conditions                                                        */
    /* ------------------------------------------------------------------ */

    // A clause as a row: { name, mode, values, orNone } with mode "is", "isNot", "none" or "any"; or
    // { name, raw } for a clause of another form, which is kept as it is.
    function rowOf(name, clause) {
        var scalar = function(value) { return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'; };
        if (clause === null) { return { name: name, mode: 'none', values: [] }; }
        if (scalar(clause)) { return { name: name, mode: 'is', values: [String(clause)] }; }
        if (Array.isArray(clause) && clause.every(function(value) { return value === null || scalar(value); })) {
            return { name: name, mode: 'is', values: clause.filter(scalar).map(String), orNone: clause.indexOf(null) !== -1 };
        }
        if (isObject(clause) && Object.keys(clause).length === 1 && Object.prototype.hasOwnProperty.call(clause, 'not')) {
            var not = clause.not;
            if (not === null) { return { name: name, mode: 'any', values: [] }; }
            if (scalar(not)) { return { name: name, mode: 'isNot', values: [String(not)] }; }
            if (Array.isArray(not) && not.every(scalar)) { return { name: name, mode: 'isNot', values: not.map(String) }; }
        }
        return { name: name, raw: clause };
    }

    // … and back. null for a row that says nothing yet (no variable, no value).
    function clauseOf(row) {
        if (Object.prototype.hasOwnProperty.call(row, 'raw')) { return { clause: row.raw }; }
        if (!row.name) { return null; }
        if (row.mode === 'none') { return { clause: null }; }
        if (row.mode === 'any')  { return { clause: { not: null } }; }
        if (!row.values.length)  { return null; }
        if (row.mode === 'isNot') { return { clause: { not: (row.values.length === 1) ? row.values[0] : row.values.slice() } }; }
        if (row.orNone) { return { clause: row.values.concat([null]) }; }
        return { clause: (row.values.length === 1) ? row.values[0] : row.values.slice() };
    }

    function conditionOfRows(rows) {
        var condition = {};
        rows.forEach(function(row) {
            var made = clauseOf(row);
            if (made) { condition[row.name] = made.clause; }
        });
        return Object.keys(condition).length ? condition : undefined;
    }

    /**
     * I say an item's condition in a line, for a tooltip: "Shown when Region is north", or that
     * it is shown to everyone.
     *
     * @method describe
     * @param {Object} condition
     * @return {String}
     */
    function describe(condition) {
        condition = Rules.conditionOf(condition);
        if (!condition) { return labels['VariablesShownToEveryone']; }
        var declared = Variables().declared;
        return labels['VariablesShownWhen'] + ' ' + Object.keys(condition).map(function(name) {
            var row   = rowOf(name, condition[name]),
                label = declared[name] ? declared[name].label : name;
            if (Object.prototype.hasOwnProperty.call(row, 'raw')) { return label + ' …'; }
            if (row.mode === 'none') { return label + ' ' + labels['VariablesNoValue']; }
            if (row.mode === 'any')  { return label + ' ' + labels['VariablesAnyValue']; }
            return label + ' ' + labels[row.mode === 'is' ? 'VariablesIs' : 'VariablesIsNot'] + ' ' + row.values.join(', ')
                + (row.orNone ? ' ' + labels['VariablesOrNoValue'] : '');
        }).join('; ');
    }

    // The control of a row's values: boxes to tick for a variable with declared values, else a field (commas between values).
    function valuesControl(row, onChange) {

        var holder   = element('div', 'variableValues'),
            declared = declaredValues(row.name);

        if (declared) {
            declared.forEach(function(entry) {
                var label = element('label', 'variableValueChoice'),
                    box   = element('input');
                box.type    = 'checkbox';
                box.checked = row.values.indexOf(entry.value) !== -1;
                box.addEventListener('change', function() {
                    row.values = row.values.filter(function(value) { return value !== entry.value; });
                    if (box.checked) { row.values.push(entry.value); }
                    onChange();
                });
                label.appendChild(box);
                label.appendChild(document.createTextNode(' ' + entry.label));
                holder.appendChild(label);
            });
        } else {
            var field = element('input', 'variableValuesInput');
            field.type        = 'text';
            field.value       = row.values.join(', ');
            field.placeholder = labels['VariablesValue'];
            field.setAttribute('aria-label', labels['VariablesValue']);
            field.addEventListener('input', function() {
                row.values = field.value.split(',').map(function(value) { return value.trim(); }).filter(Boolean);
                onChange();
            });
            holder.appendChild(field);
        }

        if (row.mode === 'is') {
            var orNone = element('label', 'variableValueChoice variableOrNone'),
                noneBox = element('input');
            noneBox.type    = 'checkbox';
            noneBox.checked = !!row.orNone;
            noneBox.addEventListener('change', function() { row.orNone = noneBox.checked; onChange(); });
            orNone.appendChild(noneBox);
            orNone.appendChild(document.createTextNode(' ' + labels['VariablesOrNoValue']));
            holder.appendChild(orNone);
        }

        return holder;

    }

    /**
     * I open the dialog "Shown when" for a condition, whatever carries it (an item's data, a
     * subtitle cue's identifier). When it is applied with a change, options.onApply(after,
     * before) is called with the condition as edited and as it was (undefined for none): the
     * caller writes it and registers the undo step.
     *
     * @method openConditionDialog
     * @param {Object} condition
     * @param {Object} options { onApply }
     */
    function openConditionDialog(condition, options) {

        var before   = Rules.conditionOf(condition) ? JSON.parse(JSON.stringify(condition)) : undefined,
            rows     = Object.keys(before || {}).map(function(name) { return rowOf(name, before[name]); }),
            content  = element('div', 'variablesConditionEditor'),
            list     = element('div', 'variableConditionRows'),
            dialog;

        var MODES = [
            { value: 'is',    label: labels['VariablesIs'] },
            { value: 'isNot', label: labels['VariablesIsNot'] },
            { value: 'none',  label: labels['VariablesNoValue'] },
            { value: 'any',   label: labels['VariablesAnyValue'] }
        ];

        function render() {

            list.innerHTML = '';

            // Nothing to choose from until a variable is declared ("Viewer variables" beside it).
            add.disabled = !Object.keys(Variables().declared).length;

            if (!rows.length) {
                list.appendChild(element('p', 'message active variablesEmpty', labels['VariablesShownToEveryone']));
            }

            rows.forEach(function(row, index) {

                var line   = element('div', 'variableConditionRow'),
                    remove = element('button', 'button variableRowRemove');
                remove.type = 'button';
                remove.innerHTML = '<span class="icon-cancel"></span>';
                remove.setAttribute('aria-label', labels['GenericDelete']);
                remove.addEventListener('click', function() { rows.splice(index, 1); render(); });

                if (Object.prototype.hasOwnProperty.call(row, 'raw')) {
                    line.appendChild(element('code', 'variableRawName', row.name));
                    line.appendChild(element('span', 'variableRaw', JSON.stringify(row.raw) + ' — ' + labels['VariablesNotEditable']));
                    line.appendChild(remove);
                    list.appendChild(line);
                    return;
                }

                var names = select([{ value: '', label: '–' }].concat(variableOptions(rows.map(function(other) { return other.name; }))), row.name, 'variableNameSelect'),
                    modes = select(MODES, row.mode, 'variableModeSelect');

                names.control.setAttribute('aria-label', labels['VariablesName']);
                names.control.addEventListener('change', function() { row.name = names.control.value; row.values = []; render(); });
                modes.control.addEventListener('change', function() { row.mode = modes.control.value; if (row.mode !== 'is') { row.orNone = false; } render(); });

                line.appendChild(names.wrapper);
                line.appendChild(modes.wrapper);
                if (row.name && (row.mode === 'is' || row.mode === 'isNot')) {
                    line.appendChild(valuesControl(row, function() {}));
                } else {
                    line.appendChild(element('div', 'variableValues'));
                }
                line.appendChild(remove);
                list.appendChild(line);

            });

        }

        var hint = element('p', 'variablesHint', labels['VariablesConditionHint']),
            add  = element('button', 'button variableConditionAdd'),
            vars = element('button', 'button variableManageButton'),
            bar  = element('div', 'variablesEditorBar');
        add.type = 'button';
        add.innerHTML = '<span class="icon-plus"></span> ';
        add.appendChild(document.createTextNode(labels['VariablesAddCondition']));
        add.addEventListener('click', function() { rows.push({ name: '', mode: 'is', values: [] }); render(); });
        vars.type = 'button';
        vars.innerHTML = '<span class="icon-sliders"></span> ';
        vars.appendChild(document.createTextNode(labels['VariablesManage']));
        vars.addEventListener('click', function() { manage({ onChanged: render }); });
        bar.appendChild(add);
        bar.appendChild(vars);

        content.appendChild(hint);
        content.appendChild(list);
        content.appendChild(bar);
        render();

        dialog = Dialog({
            title:     labels['VariablesShownWhen'],
            icon:      'icon-data-unstructured',
            content:   content,
            modal:     true,
            resizable: false,
            width:     620,
            classes:   'variablesDialog',
            buttons: [
                { text: labels['GenericApply'], click: function() {
                    var after = conditionOfRows(rows);
                    if (JSON.stringify(after) !== JSON.stringify(before) && options && options.onApply) {
                        options.onApply(after, before);
                    }
                    dialog.close();
                } },
                { text: labels['GenericCancel'], click: function() { dialog.close(); } }
            ],
            close: function() { dialog.destroy(); }
        });

    }

    /**
     * I open the dialog "Shown when" of an overlay or annotation and write its condition when it
     * is applied: item.data.condition, as one undo step. onChange() is called after a change
     * (also after its undo and redo).
     *
     * @method editCondition
     * @param {Overlay|Annotation} item
     * @param {Function} [onChange]
     */
    function editCondition(item, onChange) {

        var category = item.overlayElement ? 'overlays' : 'annotations',
            itemId   = item.data.created,
            creator  = item.data.creatorId;

        // Undo may run when another item is shown, or none.
        function findItem() {
            var items = FrameTrail.module('HypervideoModel')[category] || [];
            for (var i = 0; i < items.length; i++) {
                if (items[i].data.created === itemId && String(items[i].data.creatorId) === String(creator)) { return items[i]; }
            }
            return null;
        }

        function write(condition) {
            var target = findItem();
            if (!target) { return; }
            if (condition) { target.data.condition = JSON.parse(JSON.stringify(condition)); } else { delete target.data.condition; }
            FrameTrail.module('HypervideoModel').newUnsavedChange(category);
            Variables().refresh();
            if (onChange) { onChange(); }
        }

        openConditionDialog(item.data.condition, {
            onApply: function(after, before) {
                write(after);
                FrameTrail.module('UndoManager').register({
                    category:    category,
                    description: labels['VariablesShownWhen'],
                    undo: function() { write(before); },
                    redo: function() { write(after); }
                });
            }
        });

    }


    /* ------------------------------------------------------------------ */
    /*  What an action sets                                               */
    /* ------------------------------------------------------------------ */

    /**
     * I render the row "Set variable" of an action: which variable the holder (a hotspot's
     * attributes, a quiz answer, a quiz's onAnswered) gives which value, as holder.set. One
     * variable is edited here; others the holder sets are kept. options.beforeChange is called
     * before a change, options.onChange after it.
     *
     * @method renderSetControl
     * @param {Object} holder
     * @param {Object} [options] { beforeChange, onChange }
     * @return HTMLElement
     */
    function renderSetControl(holder, options) {

        options = options || {};

        var row     = element('div', 'layoutRow variableSetRow'),
            left    = element('div', 'column-5'),
            right   = element('div', 'column-7');

        row.appendChild(left);
        row.appendChild(right);

        function current() {
            var set   = isObject(holder.set) ? holder.set : {},
                names = Object.keys(set);
            return { name: names[0] || '', value: names.length ? set[names[0]] : null, more: Math.max(0, names.length - 1) };
        }

        function write(name, value, oldName) {
            if (options.beforeChange) { options.beforeChange(); }
            var set = isObject(holder.set) ? Object.assign({}, holder.set) : {};
            if (oldName && oldName !== name) { delete set[oldName]; }
            if (name) { set[name] = value; }
            if (Object.keys(set).length) { holder.set = set; } else { delete holder.set; }
            if (options.onChange) { options.onChange(); }
        }

        function render() {

            var now   = current(),
                names = select([{ value: '', label: labels['GenericNone'] }].concat(variableOptions([now.name])), now.name);

            left.innerHTML = '';
            right.innerHTML = '';

            left.appendChild(element('label', '', labels['VariablesSet']));
            left.appendChild(names.wrapper);
            names.control.addEventListener('change', function() {
                var declared = declaredValues(names.control.value);
                write(names.control.value, declared ? declared[0].value : '', now.name);
                render();
            });

            if (!now.name) { return; }

            right.appendChild(element('label', '', labels['VariablesValue']));

            var declared = declaredValues(now.name);

            if (declared) {
                var values = select(declared.map(function(entry) { return { value: entry.value, label: entry.label }; })
                                    .concat([{ value: '\u0000', label: labels['VariablesSetNoValue'] }]),
                                    (now.value === null) ? '\u0000' : String(now.value));
                values.control.addEventListener('change', function() {
                    write(now.name, (values.control.value === '\u0000') ? null : values.control.value, now.name);
                    now = current();
                });
                right.appendChild(values.wrapper);
            } else {
                var field = element('input', 'variableSetValue');
                field.type        = 'text';
                field.value       = (now.value === null) ? '' : String(now.value);
                field.placeholder = labels['VariablesSetNoValue'];
                field.addEventListener('change', function() {
                    write(now.name, field.value.trim() ? field.value.trim() : null, now.name);
                    now = current();
                });
                right.appendChild(field);
            }

            if (now.more) {
                right.appendChild(element('p', 'variablesHint', labels['VariablesSetMore']));
            }

        }

        render();

        return row;

    }


    /* ------------------------------------------------------------------ */
    /*  The library's variables                                           */
    /* ------------------------------------------------------------------ */

    // "north, harbour" (or "north = North Coast") → values as a declaration takes them
    function valuesOfText(text, entry) {
        var known = {};
        ((entry && entry.values) || []).forEach(function(declared) { known[declared.value] = declared.label; });
        return String(text || '').split(',').map(function(part) { return part.trim(); }).filter(Boolean).map(function(part) {
            var at = part.indexOf('='),
                value = (at > 0) ? part.slice(0, at).trim() : part,
                label = (at > 0) ? part.slice(at + 1).trim() : (known[value] || value);
            return { value: value, label: label || value };
        });
    }

    function textOfValues(entry) {
        return ((entry && entry.values) || []).map(function(declared) {
            return (declared.label !== declared.value) ? declared.value + ' = ' + declared.label : declared.value;
        }).join(', ');
    }

    /* ------------------------------------------------------------------ */
    /*  Viewing as                                                        */
    /* ------------------------------------------------------------------ */

    // The values FrameTrail knows by itself that are one of a few.
    var BUILTIN_VALUES = {
        'now.daypart': ['morning', 'afternoon', 'evening', 'night'],
        'paired':      ['yes']
    };

    // The control of the editor's own value of a variable ("Viewing as"): a select of the values to choose from
    // ([{ value, label }]) with "no value" first, or a field where there are none. A value FrameTrail knows by
    // itself (the time of day) is what it is while none is set: the first option says so.
    function viewingAsControl(name, values) {

        var set      = Variables().all(),
            current  = Object.prototype.hasOwnProperty.call(set, name) ? String(set[name]) : null,
            known    = Variables().automatic ? Variables().automatic(name) : null,
            builtin  = Rules.BUILTIN_NAMES.indexOf(name) !== -1,
            choices  = (values || []).map(function(entry) { return { value: String(entry.value), label: entry.label }; });

        (BUILTIN_VALUES[name] || []).forEach(function(value) {
            if (!choices.some(function(choice) { return choice.value === value; })) { choices.push({ value: value, label: value }); }
        });

        if (!choices.length) {
            var field = element('input');
            field.type = 'text';
            field.value = (current === null) ? '' : current;
            if (builtin && known !== null) { field.placeholder = labels['VariablesAsNow'].replace('%s', String(known)); }
            field.setAttribute('aria-label', labels['VariablesViewingAs']);
            field.addEventListener('change', function() { Variables().set(name, field.value.trim() ? field.value.trim() : null); });
            field.addEventListener('keydown', function(evt) { if (evt.key === 'Enter') { evt.preventDefault(); field.blur(); } });
            return field;
        }

        if (current !== null && !choices.some(function(choice) { return choice.value === current; })) {
            choices.push({ value: current, label: current });
        }

        var none = (builtin && known !== null) ? labels['VariablesAsNow'].replace('%s', String(known)) : '–',
            as   = select([{ value: '\u0000', label: none }].concat(choices), (current === null) ? '\u0000' : current);
        as.control.setAttribute('aria-label', labels['VariablesViewingAs']);
        as.control.addEventListener('change', function() {
            Variables().set(name, (as.control.value === '\u0000') ? null : as.control.value);
        });
        return as.wrapper;

    }

    /**
     * I render what the "Viewing as" button of the timelines opens: the switch that shows only
     * what one viewer gets (Variables.filtering), and for every variable the hypervideo's
     * conditions ask for the editor's own value. options.close() closes what holds me (before
     * the dialog of the variables opens).
     *
     * @method renderViewerFilter
     * @param {Object} [options] { close }
     * @return HTMLElement
     */
    function renderViewerFilter(options) {

        var holder  = element('div', 'viewerFilter'),
            only    = element('div', 'viewerFilterOnly'),
            toggle  = element('label', 'switch'),
            box     = element('input'),
            used    = Rules.valuesInUse(Variables().conditionsInUse(), Variables().declared);

        box.type = 'checkbox';
        box.checked = !!Variables().filtering;
        box.addEventListener('change', function() { Variables().setFiltering(box.checked); });
        toggle.appendChild(box);
        toggle.appendChild(element('span', 'slider round'));
        only.appendChild(element('span', 'viewerFilterOnlyLabel', labels['TimelineFilterViewer']));
        only.appendChild(toggle);
        holder.appendChild(only);

        if (!used.length) {
            holder.appendChild(element('p', 'viewerFilterEmpty', labels['VariablesNoConditions']));
        }

        used.forEach(function(entry) {
            var row   = element('div', 'viewerFilterRow'),
                label = element('label', '', entry.label);
            if (entry.label !== entry.name) { label.title = entry.name; }
            row.appendChild(label);
            row.appendChild(viewingAsControl(entry.name, entry.values));
            holder.appendChild(row);
        });

        var vars = element('button', 'button viewerFilterManage');
        vars.type = 'button';
        vars.innerHTML = '<span class="icon-sliders"></span> ';
        vars.appendChild(document.createTextNode(labels['VariablesManage']));
        vars.addEventListener('click', function() {
            if (options && options.close) { options.close(); }
            manage();
        });
        holder.appendChild(vars);

        return holder;

    }


    /**
     * I open the dialog of the library's viewer variables: declare one, change or delete one
     * (admins), and set the values the editor views the film as. options.onChanged is called
     * when the dialog closes after a change.
     *
     * @method manage
     * @param {Object} [options] { onChanged }
     */
    function manage(options) {

        if (manageDialog) { return; }

        var changedHere = false,
            content     = element('div', 'variablesManager'),
            list        = element('div', 'variablesList'),
            notice      = element('p', 'message error variablesNotice'),
            unsubscribe = null;

        function fail(failure) {
            notice.textContent = messageOf(failure);
            notice.classList.add('active');
        }

        function done() {
            changedHere = true;
            notice.classList.remove('active');
        }

        function render() {

            var declared  = Variables().declared,
                names     = Object.keys(declared),
                mayManage = Variables().canManage(),
                mayAdd    = Variables().canDeclare();

            list.innerHTML = '';

            if (!names.length) {
                list.appendChild(element('p', 'message active variablesEmpty', labels['VariablesNone']));
            }

            names.forEach(function(name) {

                var entry = declared[name],
                    row   = element('div', 'variableRow'),
                    head  = element('div', 'variableRowHead'),
                    body  = element('div', 'variableRowBody'),
                    label = element('input', 'variableLabelInput'),
                    values = element('input', 'variableValuesText'),
                    remember = element('input'),
                    rememberLabel = element('label', 'variableRemember');

                head.appendChild(element('code', 'variableName', name));

                label.type = 'text';
                label.value = entry.label;
                label.disabled = !mayManage;
                label.setAttribute('aria-label', labels['VariablesLabel']);
                head.appendChild(label);

                values.type = 'text';
                values.value = textOfValues(entry);
                values.placeholder = labels['VariablesValues'];
                values.title = labels['VariablesValues'];
                values.disabled = !mayManage;
                values.setAttribute('aria-label', labels['VariablesValues']);
                body.appendChild(values);

                remember.type = 'checkbox';
                remember.checked = entry.remember;
                remember.disabled = !mayManage;
                rememberLabel.appendChild(remember);
                rememberLabel.appendChild(document.createTextNode(' ' + labels['VariablesRemember']));
                body.appendChild(rememberLabel);

                function save() {
                    Variables().redeclare(name, { label: label.value, description: entry.description, values: valuesOfText(values.value, entry),
                                                  default: entry.default, remember: remember.checked }).then(done, fail);
                }
                [label, values].forEach(function(field) {
                    field.addEventListener('change', save);
                    field.addEventListener('keydown', function(evt) { if (evt.key === 'Enter') { evt.preventDefault(); field.blur(); } });
                });
                remember.addEventListener('change', save);

                // Viewing as: the editor's own value of this variable (the Preview shows the film for it)
                var viewing = element('div', 'variableViewingAs');
                viewing.appendChild(element('label', '', labels['VariablesViewingAs']));
                viewing.appendChild(viewingAsControl(name, entry.values));
                body.appendChild(viewing);

                if (mayManage) {
                    var remove = element('button', 'button variableDelete');
                    remove.type = 'button';
                    remove.innerHTML = '<span class="icon-trash"></span>';
                    remove.setAttribute('aria-label', labels['GenericDelete']);
                    remove.setAttribute('data-tooltip-bottom-right', labels['GenericDelete']);
                    remove.addEventListener('click', function() { Variables().undeclare(name).then(done, fail); });
                    head.appendChild(remove);
                }

                row.appendChild(head);
                row.appendChild(body);
                list.appendChild(row);

            });

            if (mayAdd) {
                var adder   = element('div', 'variableRow variableNewRow'),
                    newName = element('input', 'variableNewName'),
                    newLabel = element('input', 'variableNewLabel'),
                    addButton = element('button', 'button variableAdd');
                newName.type = 'text';
                newName.placeholder = labels['VariablesName'];
                newName.setAttribute('aria-label', labels['VariablesName']);
                newLabel.type = 'text';
                newLabel.placeholder = labels['VariablesLabel'];
                newLabel.setAttribute('aria-label', labels['VariablesLabel']);
                addButton.type = 'button';
                addButton.innerHTML = '<span class="icon-plus"></span> ';
                addButton.appendChild(document.createTextNode(labels['VariablesAdd']));
                var addNow = function() {
                    var name = newName.value.trim();
                    Variables().declare(name, { label: newLabel.value.trim() || name }).then(done, fail);
                };
                addButton.addEventListener('click', addNow);
                [newName, newLabel].forEach(function(field) {
                    field.addEventListener('keydown', function(evt) { if (evt.key === 'Enter') { evt.preventDefault(); addNow(); } });
                });
                adder.appendChild(newName);
                adder.appendChild(newLabel);
                adder.appendChild(addButton);
                list.appendChild(adder);
            }

        }

        content.appendChild(element('p', 'variablesHint', labels['VariablesViewingAsHint']));
        content.appendChild(notice);
        content.appendChild(list);
        render();

        // The declarations may change under the dialog (a write of mine, another editor's). A value set here
        // (Viewing as) needs no new list: the control that set it shows it.
        unsubscribe = Variables().subscribe(function(changes) {
            if (!changes.length) { render(); }
        });

        manageDialog = Dialog({
            title:     labels['VariablesManage'],
            icon:      'icon-sliders',
            content:   content,
            modal:     true,
            resizable: false,
            width:     640,
            classes:   'variablesDialog',
            buttons:   [{ text: labels['GenericClose'], click: function() { manageDialog.close(); } }],
            close:     function() {
                var dialog = manageDialog;
                manageDialog = null;
                if (unsubscribe) { unsubscribe(); unsubscribe = null; }
                if (dialog) { dialog.destroy(); }
                if (changedHere && options && options.onChanged) { options.onChanged(); }
            }
        });

    }

    function unload() {
        if (manageDialog) { manageDialog.destroy(); manageDialog = null; }
    }


    return {
        editCondition:       editCondition,
        openConditionDialog: openConditionDialog,
        renderSetControl:    renderSetControl,
        renderViewerFilter:  renderViewerFilter,
        manage:              manage,
        describe:            describe,
        onUnload:         unload
    };

});
