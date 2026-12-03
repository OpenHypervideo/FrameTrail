/**
 * @module Shared
 */


/**
 * I am FrameTrailMarkup: what FrameTrail needs to put data into markup safely, and to say what a piece of HTML can do.
 *
 * Data that people wrote (names, tags, URLs, license notes) ends up in markup that is built as a string. I escape it for
 * the place it goes to (text, an attribute, a class list, a URL in an attribute or in CSS), I clean the little HTML a
 * license note may hold, and I tell whether some HTML is more than formatted text (activeHTML), which the import dialog
 * shows before anything is imported.
 *
 * I touch neither the DOM nor any FrameTrail instance, so I run in the browser as a plain script
 * (window.FrameTrailMarkup) and in Node under require().
 *
 * @class FrameTrailMarkup
 * @static
 */

(function(factory) {

    var api = factory();

    if (typeof window !== 'undefined') {
        window.FrameTrailMarkup = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function() {


    /* ------------------------------------------------------------------ */
    /*  Escaping                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * I escape a value for the text of an element.
     *
     * @method escapeText
     * @param {*} value
     * @return {String}
     */
    function escapeText(value) {
        return (value == null ? '' : String(value)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    /**
     * I escape a value for an attribute in double or single quotes.
     *
     * @method escapeAttribute
     * @param {*} value
     * @return {String}
     */
    function escapeAttribute(value) {
        return escapeText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // The named references markup is written with, and those that can hide a URL's scheme from a check that does not
    // know them ("javascript&colon;", "java&Tab;script:"; the URL parser drops tabs and newlines).
    var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: String.fromCharCode(160),
                     colon: ':', tab: '\t', newline: '\n', sol: '/', bsol: '\\', period: '.', comma: ',', semi: ';', equals: '=',
                     plus: '+', num: '#', quest: '?', excl: '!', lpar: '(', rpar: ')', commat: '@', percnt: '%', lowbar: '_' };

    /**
     * I decode the character references of HTML text: numeric ones and the few named ones markup is written with.
     *
     * @method decodeEntities
     * @param {String} text
     * @return {String}
     */
    function decodeEntities(text) {
        return String(text).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, function(entity, name) {
            if (name.charAt(0) === '#') {
                var code = (name.charAt(1).toLowerCase() === 'x') ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return (code > 0 && code <= 0x10FFFF) ? String.fromCodePoint(code) : entity;
            }
            var lower = name.toLowerCase();
            return (entity.slice(-1) === ';' && Object.prototype.hasOwnProperty.call(ENTITIES, lower)) ? ENTITIES[lower] : entity;
        });
    }

    /**
     * I reduce a list of class names (an array, or a string with spaces) to those that can stand in a class attribute
     * as they are: no quotes, no angle brackets, no "&", no "=".
     *
     * @method classTokens
     * @param {Array|String} list
     * @return {String} the names, separated by spaces
     */
    function classTokens(list) {
        var names = Array.isArray(list) ? list : String(list == null ? '' : list).split(/\s+/);
        return names.map(function(name) { return (name == null) ? '' : String(name).trim(); }).filter(function(name) {
            return name !== '' && /^[^\s"'<>&=`\x00-\x1f]+$/.test(name);
        }).join(' ');
    }


    /* ------------------------------------------------------------------ */
    /*  URLs                                                              */
    /* ------------------------------------------------------------------ */

    var IMAGE_DATA = /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i;

    /**
     * The scheme of a URL as a browser reads it (it ignores whitespace and control characters in it), lowercased, or
     * null for a relative one.
     *
     * @method schemeOf
     * @param {String} url
     * @return {String|null}
     */
    function schemeOf(url) {
        var match = /^([a-z][a-z0-9+.-]*):/i.exec(String(url == null ? '' : url).replace(/[\x00-\x20]+/g, ''));
        return match ? match[1].toLowerCase() : null;
    }

    /**
     * I return a URL when it may be used where a browser loads or opens it, and "" otherwise.
     *
     * Relative URLs pass (options.relative false refuses them). Of the absolute ones only those whose scheme is listed:
     * "http" and "https" unless options.schemes says otherwise. "data:image" in the list lets data URLs of pictures
     * pass, never other data URLs.
     *
     * @method safeURL
     * @param {String} url
     * @param {Object} [options] { schemes: ['http', 'https'], relative: true }
     * @return {String}
     */
    function safeURL(url, options) {

        if (typeof url !== 'string') { return ''; }

        var value   = url.trim(),
            schemes = (options && options.schemes) || ['http', 'https'],
            scheme  = schemeOf(value);

        if (value === '') { return ''; }

        if (scheme === null) {
            return (options && options.relative === false) ? '' : value;
        }
        if (scheme === 'data') {
            return (schemes.indexOf('data:image') >= 0 && IMAGE_DATA.test(value.replace(/[\x00-\x20]+/g, ''))) ? value : '';
        }
        return (schemes.indexOf(scheme) >= 0) ? value : '';

    }

    // Where media are loaded from: the web, a blob (a local folder's files), a file (a page opened from the disk,
    // whose resources resolve to file: URLs), a picture as a data URL.
    var MEDIA_SCHEMES = ['http', 'https', 'blob', 'file', 'data:image'];

    // Where a link may lead when someone follows it.
    var LINK_SCHEMES = ['http', 'https', 'mailto', 'tel'];

    /**
     * I return a URL a picture, video or sound may be loaded from (src, poster, a card's picture), or "".
     *
     * @method mediaURL
     * @param {String} url
     * @return {String}
     */
    function mediaURL(url) {
        return safeURL(url, { schemes: MEDIA_SCHEMES });
    }

    /**
     * I return a URL a link may lead to, or a window may be opened at (with noopener), or "".
     *
     * @method linkURL
     * @param {String} url
     * @return {String}
     */
    function linkURL(url) {
        return safeURL(url, { schemes: LINK_SCHEMES });
    }

    /**
     * I tell whether a URL would run script or show a page of its own when a browser follows it: javascript: and its
     * relatives, and data URLs that are not pictures.
     *
     * @method isScriptURL
     * @param {String} url
     * @return {Boolean}
     */
    function isScriptURL(url) {
        var scheme = schemeOf(url);
        if (scheme === 'javascript' || scheme === 'vbscript' || scheme === 'livescript') { return true; }
        return scheme === 'data' && !IMAGE_DATA.test(String(url).replace(/[\x00-\x20]+/g, ''));
    }

    /**
     * I write a URL as a CSS url(…) value that can stand in a style attribute in double quotes, and in a stylesheet:
     * nothing in it can end the string, the value or the attribute. An "&" becomes the CSS escape "\26 ": in an
     * attribute, the HTML parser would decode a character reference ("&#39;") before CSS reads the value; CSS reads
     * the escape back as "&", so a query keeps its meaning.
     *
     * @method cssURL
     * @param {String} url
     * @return {String} "url('…')", or "none" for no URL
     */
    function cssURL(url) {
        if (typeof url !== 'string' || url.trim() === '') { return 'none'; }
        var encoded = url.trim().replace(/[\x00-\x1f\x7f\\"'<>()\s]/g, function(c) {
            return '%' + ('0' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-2);
        }).replace(/&/g, '\\26 ');
        return "url('" + encoded + "')";
    }


    /* ------------------------------------------------------------------ */
    /*  Theme colours                                                     */
    /* ------------------------------------------------------------------ */

    // A colour of the instance's theme, as a colour field of an item can name it instead of a CSS colour: drawn with
    // the theme's custom property, so it changes with the theme. Each has a partner the theme makes it readable on: the
    // theme's own colour and its body text are read on its background (text on the theme's own colour is in the
    // background colour, --on-accent-color is --primary-bg-color in every theme), the background with the text.
    var THEME_COLORS = {
        'theme:accent':     { css: 'var(--accent-color)',     partner: 'theme:background' },
        'theme:background': { css: 'var(--primary-bg-color)', partner: 'theme:text' },
        'theme:text':       { css: 'var(--text-color)',       partner: 'theme:background' }
    };

    /**
     * I tell whether a stored colour is a colour of the theme (theme:accent, theme:background, theme:text).
     *
     * @method isThemeColor
     * @param {*} value
     * @return {Boolean}
     */
    function isThemeColor(value) {
        return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_COLORS, value);
    }

    /**
     * I return the theme colour a theme colour is read on (the background for accent and text, the text for the background), or null for
     * anything else.
     *
     * @method themePartner
     * @param {*} value
     * @return {String|null}
     */
    function themePartner(value) {
        return isThemeColor(value) ? THEME_COLORS[value].partner : null;
    }

    /**
     * I write a stored colour as a CSS value: a theme colour as its custom property, a name of the theme I do not
     * know as nothing (''), any other value as it is (what goes into a style property is set through the DOM, which
     * drops what is no colour).
     *
     * @method cssColor
     * @param {*} value
     * @return {String}
     */
    function cssColor(value) {
        if (typeof value !== 'string') { return ''; }
        if (isThemeColor(value)) { return THEME_COLORS[value].css; }
        if (/^theme:/.test(value)) { return ''; }
        return value;
    }

    /**
     * I write a stored colour as a CSS value that is a colour, for where the DOM would not drop anything else: a custom
     * property (--tag-color), which takes any tokens, or a value built into another one (a gradient). As cssColor, and
     * where the browser can say (CSS.supports), '' for what is no colour; outside a browser as cssColor.
     *
     * @method colorValue
     * @param {*} value
     * @return {String}
     */
    function colorValue(value) {
        var css = cssColor(typeof value === 'string' ? value.trim() : value);
        if (!css || isThemeColor(value)) { return css; }
        if (typeof CSS !== 'undefined' && CSS && typeof CSS.supports === 'function') {
            return CSS.supports('color', css) ? css : '';
        }
        return css;
    }


    /* ------------------------------------------------------------------ */
    /*  Reading HTML                                                      */
    /* ------------------------------------------------------------------ */

    // Elements whose content is text, up to their own end tag.
    var RAW_TEXT = ['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext'];

    // White space as HTML knows it: JavaScript's \s also matches a no-break space, which a browser reads as a character.
    var WHITE = /[\t\n\f\r ]/;

    /**
     * I read a tag from html[from] (just after "<" or "</") the way a browser's tokenizer does, to its ">": its name, its
     * attributes (names lowercased, values decoded, the first of a name counts) and whether it closes itself. A value in
     * quotes ends at the same quote; one without quotes at white space or ">" (and takes quotes, "=" and "`" along); a
     * name ends at white space, "/", ">" or "=". Returns { name, attributes, selfClosing, end } (end: the index after ">").
     */
    function readTag(html, from) {

        var length     = html.length,
            i          = from,
            name       = '',
            attributes = {},
            selfClosing = false;

        while (i < length && !WHITE.test(html.charAt(i)) && html.charAt(i) !== '/' && html.charAt(i) !== '>') { name += html.charAt(i); i++; }

        function set(attribute, value) {
            attribute = attribute.toLowerCase();
            if (!Object.prototype.hasOwnProperty.call(attributes, attribute)) { attributes[attribute] = decodeEntities(value); }
        }

        while (i < length) {

            var c = html.charAt(i);

            if (WHITE.test(c)) { i++; continue; }
            if (c === '>') { return { name: name.toLowerCase(), attributes: attributes, selfClosing: selfClosing, end: i + 1 }; }
            if (c === '/') {
                i++;
                if (html.charAt(i) === '>') { selfClosing = true; }
                continue;
            }

            // A name: "=" may start it, then up to white space, "/", ">" or "="
            var attribute = c;
            i++;
            while (i < length && !WHITE.test(html.charAt(i)) && '/>='.indexOf(html.charAt(i)) < 0) { attribute += html.charAt(i); i++; }
            while (i < length && WHITE.test(html.charAt(i))) { i++; }

            if (html.charAt(i) !== '=') { set(attribute, ''); continue; }

            i++;
            while (i < length && WHITE.test(html.charAt(i))) { i++; }

            var q = html.charAt(i), value = '';
            if (q === '"' || q === "'") {
                var close = html.indexOf(q, i + 1);
                value = html.slice(i + 1, close < 0 ? length : close);
                i = (close < 0) ? length : close + 1;
            } else if (q === '>') {
                // "<a href=>": no value, and the tag ends here
            } else {
                while (i < length && !WHITE.test(html.charAt(i)) && html.charAt(i) !== '>') { value += html.charAt(i); i++; }
            }
            set(attribute, value);

        }

        return { name: name.toLowerCase(), attributes: attributes, selfClosing: selfClosing, end: length };

    }

    // The attributes of a start tag's source after its name (as readTag reads them).
    function parseAttributes(source) {
        return readTag(' ' + String(source) + '>', 0).attributes;
    }

    /**
     * I read HTML as a list of tokens, the way a browser's parser splits it, without building a document:
     *
     *     { type: 'text',    text }
     *     { type: 'start',   name, attributes, selfClosing, text? }   text: the content of a raw text element
     *     { type: 'end',     name }
     *     { type: 'comment', text }
     *
     * Good enough to find every element and attribute; for what a browser would make of broken markup I err on the
     * side of seeing a tag.
     *
     * @method tokens
     * @param {String} html
     * @return {Array}
     */
    function tokens(html) {

        html = String(html == null ? '' : html);

        var list = [],
            i    = 0,
            text = '';

        function flush() {
            if (text !== '') { list.push({ type: 'text', text: text }); text = ''; }
        }

        while (i < html.length) {

            var lt = html.indexOf('<', i);
            if (lt < 0) { text += html.slice(i); break; }
            text += html.slice(i, lt);

            var next = html.charAt(lt + 1);

            if (html.substr(lt, 4) === '<!--') {
                // As a browser ends a comment: "<!-->" and "<!--->" are empty ones, else the first "-->" or "--!>"
                var body = lt + 4, stop, after;
                if (html.charAt(body) === '>')              { stop = body; after = body + 1; }
                else if (html.substr(body, 2) === '->')    { stop = body; after = body + 2; }
                else {
                    var dashes = html.indexOf('-->', body), bang = html.indexOf('--!>', body);
                    if (dashes < 0 && bang < 0)                          { stop = html.length; after = html.length; }
                    else if (bang < 0 || (dashes >= 0 && dashes < bang)) { stop = dashes; after = dashes + 3; }
                    else                                                 { stop = bang; after = bang + 4; }
                }
                flush();
                list.push({ type: 'comment', text: html.slice(body, stop) });
                i = after;
                continue;
            }

            if (next === '!' || next === '?') {
                var gt = html.indexOf('>', lt);
                flush();
                list.push({ type: 'comment', text: html.slice(lt + 1, gt < 0 ? html.length : gt) });
                i = (gt < 0) ? html.length : gt + 1;
                continue;
            }

            var isEnd = (next === '/'),
                from  = lt + (isEnd ? 2 : 1);

            if (!/[a-z]/i.test(html.charAt(from))) {
                if (isEnd) {
                    // "</>" is nothing, "</" and anything but a letter a comment up to ">"
                    var bogus = html.indexOf('>', from);
                    flush();
                    if (html.charAt(from) !== '>') { list.push({ type: 'comment', text: html.slice(from, bogus < 0 ? html.length : bogus) }); }
                    i = (bogus < 0) ? html.length : bogus + 1;
                    continue;
                }
                text += '<';
                i = lt + 1;
                continue;
            }

            var tag = readTag(html, from);

            flush();
            i = tag.end;

            if (isEnd) {
                list.push({ type: 'end', name: tag.name });
                continue;
            }

            var name  = tag.name,
                token = {
                    type:        'start',
                    name:        name,
                    attributes:  tag.attributes,
                    selfClosing: tag.selfClosing
                };

            if (RAW_TEXT.indexOf(name) >= 0 && !token.selfClosing) {
                var endPattern = new RegExp('</' + name + '(?=[\\t\\n\\f\\r />]|$)', 'i'),
                    rest       = html.slice(i),
                    end        = endPattern.exec(rest);
                token.text = end ? rest.slice(0, end.index) : rest;
                i += token.text.length;
            }

            list.push(token);

        }

        flush();
        return list;

    }


    /* ------------------------------------------------------------------ */
    /*  What HTML can do                                                  */
    /* ------------------------------------------------------------------ */

    // Elements of formatted text: what a rich text editor writes, and what a person writes by hand to lay text out.
    var FORMATTING = ('a abbr address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del '
                    + 'details dfn div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main '
                    + 'mark nav ol p picture pre q rp rt ruby s samp section small source span strike strong sub summary sup '
                    + 'table tbody td tfoot th thead time tr tt u ul var wbr audio video track').split(' ');

    var EMBEDS = ['iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal'],
        FORMS  = ['form', 'input', 'button', 'select', 'textarea', 'option', 'optgroup', 'datalist', 'output', 'label', 'fieldset', 'legend'],
        HEAD   = ['meta', 'base', 'link'];

    // Attributes a browser follows as a URL.
    var URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'data', 'srcset', 'ping', 'manifest', 'codebase', 'cite', 'longdesc'];

    // A URL whose scheme part still holds a named reference I do not know: a browser knows more of them than I do, and
    // one of them could make it a javascript: URL. Rather reported than missed.
    function hidesScheme(value) {
        return /&[a-z][a-z0-9]*;/i.test(String(value).split(/[\/?#]/)[0]);
    }

    /**
     * I say what in a piece of HTML is more than formatted text: what can run script, load a page into the page, send
     * a form, restyle or redirect the page. An empty list means: text, formatting, links and media, nothing else.
     *
     *     [{ kind, detail }]
     *
     * kind is "script" (a script element), "handler" (an on… attribute), "scriptURL" (a javascript: or data: link),
     * "embed" (iframe, object, …), "form", "style" (a style element, or a style attribute that loads something),
     * "head" (meta, base, link) or "unknown" (an element that is none of formatted text: svg, math, custom elements).
     * I report rather too much than too little.
     *
     * @method activeHTML
     * @param {String} html
     * @return {Array}
     */
    function activeHTML(html) {

        var found = [];

        function add(kind, detail) {
            for (var i = 0; i < found.length; i++) {
                if (found[i].kind === kind && found[i].detail === detail) { return; }
            }
            found.push({ kind: kind, detail: detail });
        }

        tokens(html).forEach(function(token) {

            if (token.type !== 'start') { return; }

            var name = token.name;

            if (name === 'script')                { add('script', 'script'); }
            else if (name === 'style')            { add('style', 'style'); }
            else if (EMBEDS.indexOf(name) >= 0)   { add('embed', name); }
            else if (FORMS.indexOf(name) >= 0)    { add('form', name); }
            else if (HEAD.indexOf(name) >= 0)     { add('head', name); }
            else if (FORMATTING.indexOf(name) < 0) { add('unknown', name); }

            Object.keys(token.attributes).forEach(function(attribute) {
                var value = token.attributes[attribute];
                if (/^on/.test(attribute)) {
                    add('handler', attribute);
                } else if (attribute === 'srcdoc') {
                    add('embed', 'srcdoc');
                } else if (attribute === 'style') {
                    if (/url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding/i.test(value.replace(/\/\*[\s\S]*?\*\//g, ''))) { add('style', 'style attribute'); }
                } else if (URL_ATTRIBUTES.indexOf(attribute) >= 0 && (isScriptURL(value) || hidesScheme(value))) {
                    add('scriptURL', attribute);
                }
            });

        });

        return found;

    }


    /* ------------------------------------------------------------------ */
    /*  Cleaning a line of HTML                                           */
    /* ------------------------------------------------------------------ */

    var INLINE = ['a', 'b', 'strong', 'i', 'em', 'u', 's', 'small', 'sub', 'sup', 'span', 'cite', 'abbr', 'br'];

    // Text laid out in blocks: paragraphs, lists, headings, quotes.
    var BLOCKS = ['p', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'h2', 'h3', 'h4', 'h5', 'h6'];

    /*
     * The markup of html, built anew from its text and the elements listed, without any attribute but a link's href
     * (http, https or mailto, opened in a new tab). What the tokenizer reads otherwise than a browser can only cost
     * text: no element or attribute of the input is ever copied.
     */
    function rebuild(html, elements) {

        var out  = '',
            open = [];

        tokens(html).forEach(function(token) {

            if (token.type === 'text') {
                out += escapeText(decodeEntities(token.text));
                return;
            }

            if (token.type === 'start') {

                if (elements.indexOf(token.name) < 0) {
                    // Not kept. The text of a raw text element is not text of the page either.
                    return;
                }

                if (token.name === 'br') { out += '<br>'; return; }

                if (token.name === 'a') {
                    var href = safeURL(token.attributes.href, { schemes: ['http', 'https', 'mailto'], relative: false });
                    out += href ? '<a href="' + escapeAttribute(href) + '" target="_blank" rel="noopener noreferrer">' : '<a>';
                } else {
                    out += '<' + token.name + '>';
                }

                if (!token.selfClosing) { open.push(token.name); }
                return;

            }

            if (token.type === 'end') {
                var at = open.lastIndexOf(token.name);
                if (at < 0) { return; }
                while (open.length > at) { out += '</' + open.pop() + '>'; }
            }

        });

        while (open.length) { out += '</' + open.pop() + '>'; }

        return out;

    }

    /**
     * I clean a short piece of HTML that may hold links and inline formatting (a license note): the result has only
     * the elements a, b, strong, i, em, u, s, small, sub, sup, span, cite, abbr and br, links only to http(s) and
     * mailto addresses (opened in a new tab), and no other attribute. Everything else is kept as its text; the content
     * of script and style elements is dropped. The result is built anew, never copied from the input's tags.
     *
     * @method sanitizeInline
     * @param {String} html
     * @return {String}
     */
    function sanitizeInline(html) {
        return rebuild(html, INLINE);
    }

    /**
     * I clean formatted text (Wikipedia's extract, a description written in HTML) as sanitizeInline does, keeping also
     * paragraphs, lists, headings below h1 and block quotes. Built anew, never copied: what I or my tokenizer do not
     * know only costs text.
     *
     * @method sanitizeFormatted
     * @param {String} html
     * @return {String}
     */
    function sanitizeFormatted(html) {
        return rebuild(html, INLINE.concat(BLOCKS));
    }


    return {

        escapeText:      escapeText,
        escapeAttribute: escapeAttribute,
        decodeEntities:  decodeEntities,
        classTokens:     classTokens,

        schemeOf:        schemeOf,
        safeURL:         safeURL,
        mediaURL:        mediaURL,
        linkURL:         linkURL,
        MEDIA_SCHEMES:   MEDIA_SCHEMES,
        LINK_SCHEMES:    LINK_SCHEMES,
        isScriptURL:     isScriptURL,
        cssURL:          cssURL,

        THEME_COLORS:    THEME_COLORS,
        isThemeColor:    isThemeColor,
        themePartner:    themePartner,
        cssColor:        cssColor,
        colorValue:      colorValue,

        tokens:          tokens,
        parseAttributes: parseAttributes,
        activeHTML:      activeHTML,
        sanitizeInline:  sanitizeInline,
        sanitizeFormatted: sanitizeFormatted

    };

});
