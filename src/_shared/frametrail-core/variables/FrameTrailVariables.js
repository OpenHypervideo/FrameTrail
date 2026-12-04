/**
 * @module Shared
 */


/**
 * I am FrameTrailVariables: the rules of viewer variables and of the conditions items carry
 * (hypervideos/_index.json → variables, frametrail:condition, the "set" of a quiz answer or a
 * hotspot; see docs/DATA-MODEL.md). I touch neither the DOM nor any FrameTrail instance, so I run in the browser
 * as a plain script (window.FrameTrailVariables) and in Node under require(), for tools and tests.
 *
 * A variable has a name and, for each viewer, a value: a text, a number, true or false, or none
 * (null). The library's index declares its variables: { id, variables: { <name>: { label,
 * description, values, default, remember } } }. A variable with values takes only those; one
 * without takes any value. A variable nobody declared can still be set (by code or an extension):
 * it lasts as long as the page and is never remembered.
 *
 * A condition is an object of clauses, one per variable, which must all hold:
 *
 * * "north"             the variable has this value
 * * null                the variable has no value
 * * ["north", "south"]  the variable has one of these (null among them: or none)
 * * { "not": … }        the variable has none of what is named (a value, null or a list)
 *
 * Values are compared as texts, so 14 and "14" are the same. Anything else as a clause never
 * holds. An item without a condition, or with one that is no object, is always shown.
 *
 * A subtitle cue carries a condition as its WebVTT identifier, written as JSON (cueCondition()).
 *
 * Bindings ({ <attribute>: <name> }, frametrail:bindings of an overlay) give an attribute the
 * variable's value while it has one; the stored attribute is what is shown otherwise. In text, an
 * element with data-var="<name>" shows the value in place of its own content (format()).
 *
 * A set is an object { <name>: value | null }: what a quiz answer or a hotspot gives the variables
 * when it is decided or clicked. null takes the value away.
 *
 * @class FrameTrailVariables
 * @static
 */

(function(factory) {

    var api = factory();

    if (typeof window !== 'undefined') {
        window.FrameTrailVariables = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function() {

    // Lowercase letters and digits, in parts joined by a dot or a dash: region, forecast.sky, high-contrast.
    var NAME_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/,
        MAX_NAME     = 64,
        MAX_TEXT     = 500,
        STORAGE_PREFIX = 'frametrail-variables:',
        // The values FrameTrail knows by itself (builtins(); "paired" comes from the player): they need no declaration.
        BUILTIN_NAMES = ['now.time', 'now.hour', 'now.daypart', 'now.date', 'now.weekday', 'language', 'paired'];


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function has(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    /**
     * I say whether a text can name a variable.
     * @method isName
     * @param {*} name
     * @return {Boolean}
     */
    function isName(name) {
        return typeof name === 'string' && name.length <= MAX_NAME && NAME_PATTERN.test(name);
    }

    /**
     * I return a value as a variable holds it: a text (at most MAX_TEXT characters), a finite
     * number, true or false; null for everything else, which is "no value".
     * @method valueOf
     * @param {*} value
     * @return {String|Number|Boolean|null}
     */
    function valueOf(value) {
        if (typeof value === 'string')  { return value.slice(0, MAX_TEXT); }
        if (typeof value === 'number')  { return isFinite(value) ? value : null; }
        if (typeof value === 'boolean') { return value; }
        return null;
    }

    function isScalar(value) {
        return value === null || typeof value === 'string' || typeof value === 'boolean'
            || (typeof value === 'number' && isFinite(value));
    }

    /**
     * I say whether two values are the same to a condition: both none, or the same as texts.
     * @method same
     * @param {*} a
     * @param {*} b
     * @return {Boolean}
     */
    function same(a, b) {
        a = valueOf(a);
        b = valueOf(b);
        if (a === null || b === null) { return a === b; }
        return String(a) === String(b);
    }


    /* ------------------------------------------------------------------ */
    /*  Definitions                                                       */
    /* ------------------------------------------------------------------ */

    // One declared value: { value, label }.
    function declaredValues(list) {
        if (!Array.isArray(list)) { return null; }
        var seen = {}, values = [];
        list.forEach(function(entry) {
            var value = isObject(entry) ? entry.value : entry;
            if (typeof value !== 'string' && typeof value !== 'number') { return; }
            value = String(value).slice(0, MAX_TEXT);
            if (!value.length || has(seen, value)) { return; }
            seen[value] = true;
            values.push({
                value: value,
                label: (isObject(entry) && typeof entry.label === 'string' && entry.label.length) ? entry.label : value
            });
        });
        return values;
    }

    /**
     * I read the declaration of a variable: { label, description, values, default, remember }.
     * values is null (any value) or a list of { value, label }; default is a value the variable
     * may have, or null; remember is false only where the entry says so.
     * @method entryOf
     * @param {Object} entry
     * @param {String} [name] the label of an entry without one
     * @return {Object}
     */
    function entryOf(entry, name) {
        entry = isObject(entry) ? entry : {};
        var result = {
            label:       (typeof entry.label === 'string' && entry.label.length) ? entry.label : (name || ''),
            description: (typeof entry.description === 'string') ? entry.description : '',
            values:      declaredValues(entry.values),
            default:     null,
            remember:    entry.remember !== false
        };
        var fallback = valueOf(entry.default);
        if (fallback !== null && allowed(result, fallback)) {
            result.default = result.values ? String(fallback) : fallback;
        }
        return result;
    }

    /**
     * I return a declaration as it is stored, from what an editor entered: { label, description,
     * values, default, remember }, with values as a list of values or of { value, label }. The
     * label is trimmed; a description that is empty, values that are none, a default of none and
     * remember where it is on are left out (they are what a missing key means). stored is the
     * entry as it is stored now: what it holds beyond these keys is kept. Returns null for an
     * entry without a label.
     * @method storedEntry
     * @param {Object} entry
     * @param {Object} [stored]
     * @return {Object|null}
     */
    function storedEntry(entry, stored) {
        entry = isObject(entry) ? entry : {};
        var label = (typeof entry.label === 'string') ? entry.label.trim() : '';
        if (!label) { return null; }
        var result = isObject(stored) ? JSON.parse(JSON.stringify(stored)) : {};
        ['label', 'description', 'values', 'default', 'remember'].forEach(function(key) { delete result[key]; });
        result.label = label.slice(0, 80);
        var description = (typeof entry.description === 'string') ? entry.description.trim() : '';
        if (description) { result.description = description.slice(0, 1000); }
        var values = declaredValues(entry.values);
        if (values && values.length) {
            result.values = values.map(function(declared) {
                return (declared.label !== declared.value) ? { value: declared.value, label: declared.label } : { value: declared.value };
            });
        }
        var fallback = valueOf(entry.default);
        if (fallback !== null && allowed({ values: (values && values.length) ? values : null }, fallback)) {
            result.default = (values && values.length) ? String(fallback) : fallback;
        }
        if (entry.remember === false) { result.remember = false; }
        return result;
    }

    /**
     * I read what a library declares, from its index (hypervideos/_index.json) or anything else
     * with these two keys: { id, variables }, with id null where none is named and variables a
     * map of name → entry as entryOf() reads it. Entries under a name that cannot name a variable
     * are left out. Anything else (no index, an empty list as PHP writes an empty object)
     * declares nothing.
     * @method declarationsOf
     * @param {*} data
     * @return {Object}
     */
    function declarationsOf(data) {
        var file      = isObject(data) ? data : {},
            declared  = isObject(file.variables) ? file.variables : {},
            variables = {};
        Object.keys(declared).forEach(function(name) {
            if (isName(name)) { variables[name] = entryOf(declared[name], name); }
        });
        return {
            id:        (typeof file.id === 'string' && file.id.length && file.id.length <= 128) ? file.id : null,
            variables: variables
        };
    }

    /**
     * I say whether a variable may have a value: none always; with declared values only one of
     * them; without, any value. entry is as entryOf() reads it, or undefined for a variable
     * nobody declared.
     * @method allowed
     * @param {Object} entry
     * @param {*} value
     * @return {Boolean}
     */
    function allowed(entry, value) {
        value = valueOf(value);
        if (value === null) { return true; }
        if (!entry || !entry.values) { return true; }
        return entry.values.some(function(declared) { return same(declared.value, value); });
    }

    /**
     * I return the values the variables start with: the default of each that has one.
     * @method defaults
     * @param {Object} variables as declarationsOf() reads them
     * @return {Object}
     */
    function defaults(variables) {
        var values = {};
        Object.keys(variables || {}).forEach(function(name) {
            if (variables[name].default !== null) { values[name] = variables[name].default; }
        });
        return values;
    }

    /**
     * I make an id for a library: what its viewers' values are kept under where the data has no
     * address of its own (a local folder, a project file).
     * @method newId
     * @param {Function} [random] returns a number from 0 to 1, for tests
     * @return {String}
     */
    function newId(random) {
        var chars = 'abcdefghijklmnopqrstuvwxyz0123456789', id = '';
        for (var i = 0; i < 20; i++) {
            id += chars.charAt(Math.floor((random || Math.random)() * chars.length) % chars.length);
        }
        return 'p-' + id;
    }


    /* ------------------------------------------------------------------ */
    /*  Conditions                                                        */
    /* ------------------------------------------------------------------ */

    /**
     * I return a condition as it is stored and evaluated: the object, or null where there is
     * none (missing, no object, or without a clause).
     * @method conditionOf
     * @param {*} condition
     * @return {Object|null}
     */
    function conditionOf(condition) {
        return (isObject(condition) && Object.keys(condition).length) ? condition : null;
    }

    // A clause as two lists of values: { only } (one of these) or { except } (none of these).
    // null where the clause is none of the forms: it never holds.
    function clauseOf(expected) {
        if (isScalar(expected)) { return { only: [expected] }; }
        if (Array.isArray(expected)) {
            return expected.every(isScalar) ? { only: expected } : null;
        }
        if (isObject(expected) && has(expected, 'not') && Object.keys(expected).length === 1) {
            var not = expected.not;
            if (isScalar(not)) { return { except: [not] }; }
            if (Array.isArray(not) && not.every(isScalar)) { return { except: not }; }
        }
        return null;
    }

    function among(list, value) {
        return list.some(function(entry) { return same(entry, value); });
    }

    /**
     * I return the condition of a subtitle cue: a WebVTT cue whose identifier (the line above its
     * timing) is a JSON object carries that object as its condition, and is shown only to viewers
     * for whom it holds. Any other identifier, and none, is no condition.
     * @method cueCondition
     * @param {String} identifier
     * @return {Object|null}
     */
    function cueCondition(identifier) {
        if (typeof identifier !== 'string') { return null; }
        var text = identifier.trim();
        if (text.charAt(0) !== '{' || text.charAt(text.length - 1) !== '}') { return null; }
        try { return conditionOf(JSON.parse(text)); } catch (e) { return null; }
    }

    /**
     * I write a condition as the identifier of a subtitle cue: its JSON on one line, or "" for
     * no condition. An arrow in a value is written with an escape, so that the line is never
     * read as a cue's timing.
     * @method cueIdentifier
     * @param {Object} condition
     * @return {String}
     */
    function cueIdentifier(condition) {
        condition = conditionOf(condition);
        if (!condition) { return ''; }
        return JSON.stringify(condition).replace(/-->/g, '--\\u003e');
    }

    /**
     * I say whether two conditions say the same: the same variables, each with the same values
     * let through or ruled out, however they are written (a value, or a list of that one value;
     * the order of names and values). Clauses of no form are the same when they are written the same.
     * @method sameCondition
     * @param {Object} a
     * @param {Object} b
     * @return {Boolean}
     */
    function sameCondition(a, b) {
        a = conditionOf(a);
        b = conditionOf(b);
        if (!a || !b) { return !a && !b; }
        var names = Object.keys(a);
        if (names.length !== Object.keys(b).length) { return false; }
        return names.every(function(name) {
            if (!has(b, name)) { return false; }
            var first  = clauseOf(a[name]),
                second = clauseOf(b[name]);
            if (!first || !second) {
                return !first && !second && JSON.stringify(a[name]) === JSON.stringify(b[name]);
            }
            if (!!first.only !== !!second.only) { return false; }
            var one = first.only || first.except,
                two = second.only || second.except;
            return one.every(function(value) { return among(two, value); })
                && two.every(function(value) { return among(one, value); });
        });
    }

    /**
     * I list the variables a list of conditions asks for, with the values each can be given to
     * try the conditions out: [{ name, label, declared, builtin, values: [{ value, label,
     * declared }] }], in the order the conditions name them. The values are the declared ones,
     * then those the conditions name beyond them (as texts; "no value" is not listed, it is
     * always possible). Names that cannot name a variable are left out; a clause of no form
     * adds no values. variables is as declarationsOf() reads them.
     * @method valuesInUse
     * @param {Array} conditions
     * @param {Object} [variables]
     * @return {Array}
     */
    function valuesInUse(conditions, variables) {
        var names = [],
            used  = {};
        (Array.isArray(conditions) ? conditions : []).forEach(function(condition) {
            condition = conditionOf(condition);
            if (!condition) { return; }
            Object.keys(condition).forEach(function(name) {
                if (!isName(name)) { return; }
                if (!has(used, name)) { used[name] = []; names.push(name); }
                var clause = clauseOf(condition[name]);
                if (!clause) { return; }
                (clause.only || clause.except).forEach(function(value) {
                    value = valueOf(value);
                    if (value !== null && !among(used[name], value)) { used[name].push(String(value)); }
                });
            });
        });
        return names.map(function(name) {
            var entry  = variables && has(variables, name) ? variables[name] : null,
                values = (entry && entry.values) ? entry.values.map(function(declared) {
                    return { value: declared.value, label: declared.label, declared: true };
                }) : [];
            used[name].forEach(function(value) {
                if (!values.some(function(listed) { return same(listed.value, value); })) {
                    values.push({ value: value, label: value, declared: false });
                }
            });
            return {
                name:     name,
                label:    (entry && entry.label) ? entry.label : name,
                declared: !!entry,
                builtin:  BUILTIN_NAMES.indexOf(name) !== -1,
                values:   values
            };
        });
    }

    /**
     * I say whether a condition holds for the values given ({ <name>: value }; a missing name
     * has no value). No condition always holds.
     * @method holds
     * @param {Object} condition
     * @param {Object} values
     * @return {Boolean}
     */
    function holds(condition, values) {
        condition = conditionOf(condition);
        if (!condition) { return true; }
        values = isObject(values) ? values : {};
        return Object.keys(condition).every(function(name) {
            var clause = clauseOf(condition[name]),
                value  = has(values, name) ? valueOf(values[name]) : null;
            if (!clause) { return false; }
            return clause.only ? among(clause.only, value) : !among(clause.except, value);
        });
    }

    /**
     * I list what is wrong with a condition: [{ name, problem, value? }], problem being
     * "name" (the name cannot name a variable), "clause" (not one of the forms), "unknown" (no
     * such variable declared) or "value" (a value the variable cannot have). variables is as
     * declarationsOf() reads them, or null when the declarations are not known (then only the first two).
     * @method problemsOf
     * @param {Object} condition
     * @param {Object} [variables]
     * @return {Array}
     */
    function problemsOf(condition, variables) {
        var problems = [];
        condition = conditionOf(condition);
        if (!condition) { return problems; }
        Object.keys(condition).forEach(function(name) {
            if (!isName(name)) { problems.push({ name: name, problem: 'name' }); return; }
            var clause = clauseOf(condition[name]);
            if (!clause) { problems.push({ name: name, problem: 'clause' }); return; }
            if (!variables) { return; }
            if (!has(variables, name)) {
                // A value FrameTrail knows by itself is not declared, and can be anything
                if (BUILTIN_NAMES.indexOf(name) === -1) { problems.push({ name: name, problem: 'unknown' }); }
                return;
            }
            (clause.only || clause.except).forEach(function(value) {
                if (!allowed(variables[name], value)) { problems.push({ name: name, problem: 'value', value: value }); }
            });
        });
        return problems;
    }

    // What a variable may be: the declared values and none, or null where any value goes.
    function domainOf(variables, name) {
        var entry = variables && has(variables, name) ? variables[name] : null;
        if (!entry || !entry.values) { return null; }
        return entry.values.map(function(declared) { return declared.value; }).concat([null]);
    }

    function without(list, except) {
        return list.filter(function(value) { return !among(except, value); });
    }

    function within(list, domain) {
        return domain ? list.filter(function(value) { return among(domain, value); }) : list;
    }

    /**
     * I say whether two conditions can hold for the same viewer: whether there are values for
     * which both do. Two items whose conditions cannot are never shown together. variables (as
     * declarationsOf() reads them) names the values a variable can have; without it a variable can have
     * any value.
     * @method mayCoincide
     * @param {Object} a
     * @param {Object} b
     * @param {Object} [variables]
     * @return {Boolean}
     */
    function mayCoincide(a, b, variables) {
        a = conditionOf(a) || {};
        b = conditionOf(b) || {};
        var names = Object.keys(a).concat(Object.keys(b).filter(function(name) { return !has(a, name); }));
        return names.every(function(name) {
            var domain = domainOf(variables, name),
                first  = has(a, name) ? clauseOf(a[name]) : { except: [] },
                second = has(b, name) ? clauseOf(b[name]) : { except: [] };
            if (!first || !second) { return false; }
            if (first.only && second.only) {
                return within(first.only, domain).some(function(value) { return among(second.only, value); });
            }
            if (first.only)  { return without(within(first.only, domain), second.except).length > 0; }
            if (second.only) { return without(within(second.only, domain), first.except).length > 0; }
            // Both only rule values out: with a known list of values, one must be left.
            return domain ? without(without(domain, first.except), second.except).length > 0 : true;
        });
    }


    /* ------------------------------------------------------------------ */
    /*  Setting                                                           */
    /* ------------------------------------------------------------------ */

    /**
     * I return a set as it is stored and applied: { <name>: value | null } with the names that
     * can name a variable, or null where there is nothing to set.
     * @method setOf
     * @param {*} set
     * @return {Object|null}
     */
    function setOf(set) {
        if (!isObject(set)) { return null; }
        var result = {}, any = false;
        Object.keys(set).forEach(function(name) {
            if (!isName(name) || !isScalar(set[name])) { return; }
            result[name] = valueOf(set[name]);
            any = true;
        });
        return any ? result : null;
    }

    /**
     * I give values what a set says, and return { values, changed }: the values afterwards (a
     * new object; names without a value are left out) and what changed, [{ name, value,
     * oldValue }]. A value its variable cannot have is not set.
     * @method apply
     * @param {Object} values
     * @param {Object} set
     * @param {Object} [variables] as declarationsOf() reads them
     * @return {Object}
     */
    function apply(values, set, variables) {
        var next = Object.assign({}, isObject(values) ? values : {}),
            changed = [];
        set = setOf(set) || {};
        Object.keys(set).forEach(function(name) {
            var entry    = variables && has(variables, name) ? variables[name] : undefined,
                value    = set[name],
                oldValue = has(next, name) ? valueOf(next[name]) : null;
            if (!allowed(entry, value)) { return; }
            if (value !== null && entry && entry.values) { value = String(value); }
            if (same(value, oldValue) && typeof value === typeof oldValue) { return; }
            if (value === null) { delete next[name]; } else { next[name] = value; }
            changed.push({ name: name, value: value, oldValue: oldValue });
        });
        return { values: next, changed: changed };
    }


    /* ------------------------------------------------------------------ */
    /*  Remembering                                                       */
    /* ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ */
    /*  Values in content                                                 */
    /* ------------------------------------------------------------------ */

    /**
     * I return bindings as they are stored and applied: { <attribute>: <name> } with the entries
     * whose name can name a variable, or null where there are none.
     * @method bindingsOf
     * @param {*} bindings
     * @return {Object|null}
     */
    function bindingsOf(bindings) {
        if (!isObject(bindings)) { return null; }
        var result = {}, any = false;
        Object.keys(bindings).forEach(function(attribute) {
            if (attribute && isName(bindings[attribute])) { result[attribute] = bindings[attribute]; any = true; }
        });
        return any ? result : null;
    }

    /**
     * I return the attributes that bindings give other values now: { <attribute>: value } for
     * each bound variable that has a value. Nothing bound gives {}.
     * @method bound
     * @param {Object} bindings
     * @param {Object} values
     * @return {Object}
     */
    function bound(bindings, values) {
        var result = {};
        bindings = bindingsOf(bindings) || {};
        values = isObject(values) ? values : {};
        Object.keys(bindings).forEach(function(attribute) {
            var value = has(values, bindings[attribute]) ? valueOf(values[bindings[attribute]]) : null;
            if (value !== null) { result[attribute] = value; }
        });
        return result;
    }

    /**
     * I write a value as a text shows it. how is the element's data-var-format: nothing (the
     * value as it is), "number" or "number:<decimals>" (in the language's notation), "time" (on
     * the 24-hour clock), "date" or "weekday" for a value that is a date and time ("2026-12-04T07:58", a date
     * alone, or a number of milliseconds). A value that the format cannot read is shown as it is.
     * @method format
     * @param {*} value
     * @param {String} [how]
     * @param {String} [language] a BCP 47 code, default "en"
     * @return {String}
     */
    function format(value, how, language) {
        value = valueOf(value);
        if (value === null) { return ''; }
        how = (typeof how === 'string') ? how.trim() : '';
        language = language || 'en';
        try {
            if (how.indexOf('number') === 0) {
                var number   = (typeof value === 'number') ? value : parseFloat(value),
                    decimals = parseInt(how.split(':')[1], 10);
                if (!isFinite(number)) { return String(value); }
                decimals = (decimals >= 0 && decimals <= 6) ? decimals : 0;
                return new Intl.NumberFormat(language, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(number);
            }
            if (how === 'time' || how === 'date' || how === 'weekday') {
                // A date and time without a zone is the place's own clock: shown as it is written, not moved to the viewer's zone
                var text  = String(value),
                    local = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(text),
                    date  = (typeof value === 'number') ? new Date(value) : new Date(local ? ((text.length === 10 ? text + 'T12:00' : text) + 'Z') : text);
                if (isNaN(date.getTime())) { return text; }
                // The time on the 24-hour clock in every language, as now.time is
                var options = (how === 'time') ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
                            : (how === 'date') ? { weekday: 'long', day: 'numeric', month: 'long' }
                            : { weekday: 'long' };
                if (local) { options.timeZone = 'UTC'; }
                return new Intl.DateTimeFormat(language, options).format(date);
            }
        } catch (e) {
            return String(value);
        }
        return String(value);
    }

    /**
     * I return the values FrameTrail knows by itself, for a moment in time: now.time ("14:32"),
     * now.hour (0 to 23), now.daypart ("morning" from 5, "afternoon" from 12, "evening" from 18,
     * "night" from 23), now.date and now.weekday (the moment, for the formats "date" and
     * "weekday"), and language. A value set under one of these names wins over it.
     * @method builtins
     * @param {Date} date
     * @param {String} [language]
     * @return {Object}
     */
    function builtins(date, language) {
        var hour = date.getHours(),
            two  = function(n) { return (n < 10 ? '0' : '') + n; },
            day  = date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
        return {
            'now.time':    two(hour) + ':' + two(date.getMinutes()),
            'now.hour':    hour,
            'now.daypart': (hour >= 5 && hour < 12) ? 'morning' : (hour >= 12 && hour < 18) ? 'afternoon' : (hour >= 18 && hour < 23) ? 'evening' : 'night',
            'now.date':    day,
            'now.weekday': day,
            'language':    language || 'en'
        };
    }


    /**
     * I return the key a viewer's values are kept under in the browser's storage. scope says
     * whose they are: { folder } (the address of the data folder), { project } (the id
     * the library's index names, where the data has no address) or { page } (the page's address),
     * the first that is given; user is the signed-in user's id on a server, so that people
     * sharing a browser do not get each other's values.
     * @method storageKey
     * @param {Object} scope { folder, project, page, user }
     * @return {String}
     */
    function storageKey(scope) {
        scope = scope || {};
        var where = scope.folder ? scope.folder
                  : scope.project ? ('project:' + scope.project)
                  : (scope.page || '');
        return STORAGE_PREFIX + where + ((scope.user !== undefined && scope.user !== null && scope.user !== '') ? ('#user:' + scope.user) : '');
    }

    /**
     * I return what is kept of the values: those of declared variables that are remembered.
     * @method remembered
     * @param {Object} values
     * @param {Object} variables as declarationsOf() reads them
     * @return {Object}
     */
    function remembered(values, variables) {
        var kept = {};
        Object.keys(isObject(values) ? values : {}).forEach(function(name) {
            var entry = variables && has(variables, name) ? variables[name] : null,
                value = valueOf(values[name]);
            if (entry && entry.remember && value !== null && allowed(entry, value)) { kept[name] = value; }
        });
        return kept;
    }

    /**
     * I write the record kept in the browser's storage, or null where nothing is to be kept.
     * @method record
     * @param {Object} values
     * @param {Object} variables
     * @return {String|null}
     */
    function record(values, variables) {
        var kept = remembered(values, variables);
        return Object.keys(kept).length ? JSON.stringify({ v: 1, values: kept }) : null;
    }

    /**
     * I read a record kept in the browser's storage: the values it holds that their variables
     * still take and still remember. Anything else gives no values.
     * @method readRecord
     * @param {String} text
     * @param {Object} variables
     * @return {Object}
     */
    function readRecord(text, variables) {
        var kept;
        try { kept = JSON.parse(text); } catch (e) { return {}; }
        if (!isObject(kept) || kept.v !== 1 || !isObject(kept.values)) { return {}; }
        return remembered(kept.values, variables);
    }


    /* ------------------------------------------------------------------ */
    /*  What a hypervideo names                                           */
    /* ------------------------------------------------------------------ */

    function addNames(into, object) {
        if (!isObject(object)) { return; }
        Object.keys(object).forEach(function(name) {
            if (isName(name) && into.indexOf(name) === -1) { into.push(name); }
        });
    }

    /**
     * I list the sets an item's attributes hold: a hotspot's, a quiz answer's, a quiz's
     * onAnswered.
     * @method setsOf
     * @param {Object} attributes frametrail:attributes
     * @return {Array}
     */
    function setsOf(attributes) {
        var sets = [];
        if (!isObject(attributes)) { return sets; }
        if (isObject(attributes.set)) { sets.push(attributes.set); }
        if (Array.isArray(attributes.answers)) {
            attributes.answers.forEach(function(answer) {
                if (isObject(answer) && isObject(answer.set)) { sets.push(answer.set); }
            });
        }
        if (isObject(attributes.onAnswered) && isObject(attributes.onAnswered.set)) { sets.push(attributes.onAnswered.set); }
        return sets;
    }

    function itemNames(into, item) {
        if (!isObject(item)) { return; }
        addNames(into, item['frametrail:condition']);
        var bindings = bindingsOf(item['frametrail:bindings']) || {};
        Object.keys(bindings).forEach(function(attribute) {
            if (into.indexOf(bindings[attribute]) === -1) { into.push(bindings[attribute]); }
        });
        var body = Array.isArray(item.body) ? item.body[0] : item.body;
        setsOf(isObject(body) ? body['frametrail:attributes'] : null).forEach(function(set) { addNames(into, set); });
    }

    /**
     * I list the variables a hypervideo bundle names: in the conditions of its overlays, code
     * snippets and annotations, and in what its quizzes and hotspots set.
     * @method usedNames
     * @param {Object} bundle a hypervideo bundle
     * @return {Array}
     */
    function usedNames(bundle) {
        var names = [];
        if (!isObject(bundle)) { return names; }
        var contents = isObject(bundle.hypervideo) && Array.isArray(bundle.hypervideo.contents) ? bundle.hypervideo.contents : [];
        contents.forEach(function(item) { itemNames(names, item); });
        var files = isObject(bundle.annotations) && isObject(bundle.annotations.files) ? bundle.annotations.files : {};
        Object.keys(files).forEach(function(id) {
            (Array.isArray(files[id]) ? files[id] : []).forEach(function(item) { itemNames(names, item); });
        });
        return names;
    }

    /**
     * I return the name of the attribute a variable's value is shown under on the player's
     * element, for style sheets: data-var-<name>, a dot in the name written as a dash.
     * @method attributeName
     * @param {String} name
     * @return {String}
     */
    function attributeName(name) {
        return 'data-var-' + String(name).replace(/\./g, '-');
    }


    return {

        NAME_PATTERN:   NAME_PATTERN,
        MAX_NAME:       MAX_NAME,
        MAX_TEXT:       MAX_TEXT,
        STORAGE_PREFIX: STORAGE_PREFIX,
        BUILTIN_NAMES:  BUILTIN_NAMES,

        isName:         isName,
        valueOf:        valueOf,
        same:           same,

        entryOf:        entryOf,
        storedEntry:    storedEntry,
        declarationsOf: declarationsOf,
        allowed:        allowed,
        defaults:       defaults,
        newId:          newId,

        conditionOf:    conditionOf,
        cueCondition:   cueCondition,
        cueIdentifier:  cueIdentifier,
        sameCondition:  sameCondition,
        valuesInUse:    valuesInUse,
        holds:          holds,
        problemsOf:     problemsOf,
        mayCoincide:    mayCoincide,

        setOf:          setOf,
        setsOf:         setsOf,
        apply:          apply,

        storageKey:     storageKey,
        remembered:     remembered,
        record:         record,
        readRecord:     readRecord,

        bindingsOf:     bindingsOf,
        bound:          bound,
        format:         format,
        builtins:       builtins,

        usedNames:      usedNames,
        attributeName:  attributeName

    };

});
