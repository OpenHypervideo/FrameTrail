/**
 * @module Shared
 */


/**
 * I am FrameTrailImport: what the import dialog reads, as bundles (see docs/DATA-MODEL.md, Bundles). I find FrameTrail
 * data in a text, a folder, a zip archive or at an address, and I say what a bundle holds before it is imported.
 *
 * What I recognise:
 *
 *  - a bundle (JSON), a page in the portable HTML format, a page or hypervideo.json exported before it;
 *  - a _data folder, as a map of its files, also another instance's read over the network (loadRemoteFolder);
 *  - a IIIF Presentation 3 manifest with a video (readIIIF);
 *  - the pieces of a hypervideo in a page that is none of these: annotations in FrameTrail's (W3C) format found as JSON
 *    in its scripts, and the video the page declares (readPieces);
 *  - what a page says about itself in <link rel="alternate"> (links).
 *
 * Nothing I read is ever run: scripts are searched for JSON, which is parsed. Everything fetched comes through a
 * function the caller gives me (discover), so I know neither the network nor the DOM nor any FrameTrail instance, and
 * run in the browser as a plain script (window.FrameTrailImport) and in Node under require().
 *
 * @class FrameTrailImport
 * @static
 */

(function(factory) {

    function load(name, path) {
        return (typeof window !== 'undefined' && window[name]) || (typeof require === 'function' ? require(path) : null);
    }

    var api = factory(
        load('FrameTrailSerializer', './FrameTrailSerializer.js'),
        load('FrameTrailHTMLFormat', './FrameTrailHTMLFormat.js'),
        load('FrameTrailMarkup', '../markup/FrameTrailMarkup.js'),
        load('FrameTrailLint', './FrameTrailLint.js'),
        load('FrameTrailSchema', '../schema/FrameTrailSchema.js'),
        load('FrameTrailSchemas', '../schema/FrameTrailSchemas.js')
    );

    if (typeof window !== 'undefined') {
        window.FrameTrailImport = api;
    }
    if (typeof module === 'object' && module && module.exports) {
        module.exports = api;
    }

})(function(Serializer, HTMLFormat, Markup, Lint, Schema, Schemas) {


    /**
     * How much I read, so that no file or address can keep a browser busy for ever.
     */
    var LIMITS = {
        textFile:          50 * 1024 * 1024,    // one JSON, HTML, VTT or CSS file
        totalText:         200 * 1024 * 1024,   // all of them in a folder or zip
        entries:           20000,               // files in a folder or zip
        zipDirectory:      32 * 1024 * 1024,    // a zip's central directory
        candidates:        40,                  // JSON arrays in a page's scripts that are looked at
        fetches:           250,                 // requests for one address (discover)
        links:             5,                   // advertised links that are followed
        remoteHypervideos: 200                  // hypervideos of another instance's _data folder
    };

    var MEDIA_FRAGMENTS = 'http://www.w3.org/TR/media-frags/',
        LANGUAGE        = /^[A-Za-z0-9_-]{1,32}$/,
        FILE_TYPES      = ['image', 'video', 'audio', 'pdf'],
        VIDEO_FILE      = /\.(mp4|m4v|mov|webm|ogv|m3u8)(?:$|[?#])/i,
        MEDIA_EXTENSION = /\.(jpe?g|png|gif|webp|avif|svg|mp4|m4v|mov|webm|ogv|mp3|wav|ogg|m4a|aac|pdf)$/i;


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function has(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    function list(value) {
        return Array.isArray(value) ? value : (value == null ? [] : [value]);
    }

    function problem(reason, message, extra) {
        var error = new Error(message || reason);
        error.reason = reason;
        Object.keys(extra || {}).forEach(function(key) { error[key] = extra[key]; });
        return error;
    }

    // An absolute http(s) URL of value against base, or null.
    function absoluteURL(value, base) {
        if (typeof value !== 'string' || value.trim() === '') { return null; }
        try {
            var url = base ? new URL(value.trim(), base) : new URL(value.trim());
            return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : null;
        } catch (e) {
            return null;
        }
    }

    function hostOf(url) {
        try { return new URL(url).host; } catch (e) { return ''; }
    }

    function stripBOM(text) {
        text = String(text);
        return (text.charCodeAt(0) === 0xFEFF) ? text.slice(1) : text;
    }


    /* ------------------------------------------------------------------ */
    /*  Building a hypervideo                                             */
    /* ------------------------------------------------------------------ */

    function view(type, name, size) {
        return {
            "type": type,
            "name": name,
            "description": "",
            "icon": "",
            "cssClass": "",
            "contentSize": size,
            "initClosed": false,
            "collectionFilter": { "tags": [], "types": [], "users": [], "text": "" },
            "html": "",
            "transcriptSource": "",
            "showTranscriptSearch": false,
            "onClickContentItem": ""
        };
    }

    /**
     * I make the layout of a hypervideo that comes without one (annotations and a video found in a page, a IIIF
     * manifest): a hypervideo has no views unless somebody gives it some, and without a view its annotations and its
     * transcript are not shown. Both go into the right area, the annotations as the tab shown first.
     *
     * @method defaultLayout
     * @param {Object} options { annotations: Boolean, transcriptLanguage: String, labels: { annotations, transcript } }
     * @return {Object} a config.layoutArea
     */
    function defaultLayout(options) {

        options = options || {};

        var labels = options.labels || {},
            right  = [];

        if (options.transcriptLanguage) {
            var transcript = view('Transcript', labels.transcript || 'Transcript', 'medium');
            transcript.transcriptSource = options.transcriptLanguage;
            right.push(transcript);
        }
        if (options.annotations) {
            right.push(view('TimedContent', labels.annotations || 'Annotations', 'medium'));
        }

        return { "areaTop": [], "areaBottom": [], "areaLeft": [], "areaRight": right };

    }

    /**
     * I make a hypervideo as New Hypervideo makes it, over a video file.
     *
     * @method emptyHypervideo
     * @param {Object} options { name, description, src, duration, thumb, layout, creator: { id, nickname }, now }
     * @return {Object} as in hypervideo.json
     */
    function emptyHypervideo(options) {

        var now     = options.now || Date.now(),
            creator = options.creator || { id: 'imported', nickname: 'Imported' };

        return {
            "meta": {
                "name": String(options.name || '').trim().slice(0, 200),
                "description": String(options.description || '').trim(),
                "thumb": options.thumb || null,
                "creator": creator.nickname,
                "creatorId": String(creator.id),
                "created": now,
                "lastchanged": now
            },
            "config": {
                "slidingMode": "adjust",
                "slidingTrigger": "key",
                "autohideControls": false,
                "captionsVisible": false,
                "clipTimeVisible": false,
                "layoutArea": options.layout || defaultLayout()
            },
            "clips": [
                {
                    "resourceId": null,
                    "src": options.src || null,
                    "duration": (options.duration > 0) ? Number(options.duration) : 0,
                    "start": 0,
                    "end": 0,
                    "in": 0,
                    "out": 0
                }
            ],
            "globalEvents": { "onReady": "", "onPlay": "", "onPause": "", "onEnded": "" },
            "customCSS": "",
            "contents": [],
            "subtitles": []
        };

    }

    // Who the items of a page are by: the page's host, as a guest of that name.
    function creatorOf(url) {
        var host = hostOf(url) || 'imported';
        return { "nickname": host, "type": "Person", "id": Serializer.guestUserID(host) };
    }

    function seconds(value) {
        var text = String(value).trim().replace(/^npt:/, ''),
            parts = text.split(':').map(Number);
        if (!text || parts.some(function(part) { return !isFinite(part) || part < 0; })) { return null; }
        return parts.reduce(function(sum, part) { return sum * 60 + part; }, 0);
    }

    function plainNumber(value) {
        return String(Math.round(value * 1000) / 1000);
    }

    // The time span an annotation's target names: { start, end } in seconds, or null.
    function timeOf(target, duration) {

        var value = null;

        list(target).some(function(entry) {
            if (typeof entry === 'string') {
                value = (/#(?:[^#]*&)?t=([^&#]+)/.exec(entry) || [])[1] || null;
            } else if (isObject(entry)) {
                list(entry.selector).some(function(selector) {
                    if (isObject(selector) && typeof selector.value === 'string') {
                        value = (/(?:^|[&#])t=([^&#]+)/.exec(selector.value) || [])[1] || null;
                    } else if (isObject(selector) && selector.type === 'PointSelector' && selector.t != null) {
                        value = String(selector.t);
                    }
                    return value !== null;
                });
                if (value === null) {
                    var source = (typeof entry.id === 'string') ? entry.id : (typeof entry.source === 'string' ? entry.source : (isObject(entry.source) ? entry.source.id : null));
                    if (typeof source === 'string') { value = (/#(?:[^#]*&)?t=([^&#]+)/.exec(source) || [])[1] || null; }
                }
            }
            return value !== null;
        });

        if (value === null) { return null; }

        var parts = value.split(','),
            start = (parts[0] === '') ? 0 : seconds(parts[0]),
            end   = (parts.length > 1 && parts[1] !== '') ? seconds(parts[1]) : null;

        if (start === null) { return null; }
        // A point in time: shown for a few seconds.
        if (end === null || end <= start) { end = start + 5; }
        if (duration > 0) { end = Math.min(end, duration); start = Math.min(start, end); }

        return { start: start, end: end };

    }

    function plainText(html) {
        return Markup.decodeEntities(Markup.tokens(html).map(function(token) { return (token.type === 'text') ? token.text : ' '; }).join('')).replace(/\s+/g, ' ').trim();
    }

    function languageValue(value, language) {
        if (typeof value === 'string') { return value; }
        if (Array.isArray(value)) { return value.filter(function(v) { return typeof v === 'string'; }).join(' '); }
        if (!isObject(value)) { return ''; }
        var keys = Object.keys(value),
            key  = (language && has(value, language)) ? language : has(value, 'en') ? 'en' : has(value, 'none') ? 'none' : keys[0];
        return (key === undefined) ? '' : languageValue(value[key]);
    }

    // The body of a text annotation made from the bodies of an annotation that is not in FrameTrail's format.
    function textBody(bodies, language) {

        var texts = [],
            links = [],
            name  = '';

        list(bodies).forEach(function(body) {
            if (typeof body === 'string') {
                if (absoluteURL(body)) { links.push({ url: absoluteURL(body), label: '' }); }
                else { texts.push(Markup.escapeText(body)); }
                return;
            }
            if (!isObject(body)) { return; }
            if (typeof body.value === 'string' && body.value.trim() !== '') {
                texts.push((body.format === 'text/html') ? Markup.sanitizeInline(body.value) : Markup.escapeText(body.value));
                return;
            }
            var url = absoluteURL((typeof body.id === 'string') ? body.id : (typeof body.source === 'string' ? body.source : (isObject(body.source) ? body.source.id : null)));
            if (url) { links.push({ url: url, label: languageValue(body.label, language) }); }
        });

        if (!texts.length && !links.length) { return null; }

        name = texts.length ? plainText(texts[0]) : (links[0].label || hostOf(links[0].url));

        var html = texts.map(function(text) { return '<p>' + text + '</p>'; }).join('')
                 + links.map(function(link) {
                       return '<p><a href="' + Markup.escapeAttribute(link.url) + '" target="_blank" rel="noopener noreferrer">' + Markup.escapeText(link.label || link.url) + '</a></p>';
                   }).join('');

        return {
            "type": "TextualBody",
            "frametrail:type": "text",
            "format": "text/html",
            "value": "",
            "frametrail:name": name.slice(0, 120),
            // Stored escaped, as the text editor stores it.
            "frametrail:attributes": { "text": Markup.escapeText(html) }
        };

    }

    /**
     * I make an annotation FrameTrail can store from one found somewhere: a W3C annotation in FrameTrail's format that
     * lacks what a file needs (its author, its date, the type of its target), or one in no FrameTrail format at all
     * (a IIIF annotation), which becomes a text annotation. null when it names no time in the video or has nothing
     * to show.
     *
     * @method completeAnnotation
     * @param {Object} item
     * @param {Object} context { creator: { id, nickname }, created: milliseconds, source: the video, duration, language }
     * @return {Object|null}
     */
    function completeAnnotation(item, context) {

        if (!isObject(item)) { return null; }

        var time = timeOf(item.target, context.duration),
            raw  = Array.isArray(item.body) ? item.body[0] : item.body,
            body;

        if (!time) { return null; }

        if (isObject(raw) && typeof raw['frametrail:type'] === 'string') {
            body = clone(raw);
            if (body['frametrail:resourceId'] != null) { body['frametrail:resourceId'] = String(body['frametrail:resourceId']); }
            if (body['frametrail:name'] != null && typeof body['frametrail:name'] !== 'string') { body['frametrail:name'] = String(body['frametrail:name']); }
        } else {
            body = textBody((item.body != null) ? item.body : item.bodyValue, context.language);
        }

        if (!body) { return null; }

        var creator = (isObject(item.creator) && item.creator.id != null && typeof item.creator.nickname === 'string')
                        ? { "nickname": item.creator.nickname, "type": "Person", "id": String(item.creator.id) }
                        : { "nickname": context.creator.nickname, "type": "Person", "id": String(context.creator.id) },
            tags    = list(item['frametrail:tags']).filter(function(tag) { return typeof tag === 'string' && tag !== ''; }),
            result  = {
                "@context": Serializer.CONTEXT.slice(),
                "creator": creator,
                "created": new Date(context.created).toISOString(),
                "type": "Annotation",
                "frametrail:type": "Annotation",
                "frametrail:tags": tags,
                "target": {
                    "type": "Video",
                    "source": context.source || '',
                    "selector": {
                        "conformsTo": MEDIA_FRAGMENTS,
                        "type": "FragmentSelector",
                        "value": 't=' + plainNumber(time.start) + ',' + plainNumber(time.end)
                    }
                },
                "body": body
            };

        if (item['frametrail:pause'] === true) { result['frametrail:pause'] = true; }

        return result;

    }

    var validator = null;

    // Whether an annotation follows the schema of annotation files.
    function isValidAnnotation(annotation) {
        if (!Schema || !Schemas) { return true; }
        if (!validator) { validator = Schema.create(Schemas); }
        return validator.validate('annotation-file.schema.json', [annotation]).length === 0;
    }

    /**
     * I make a hypervideo bundle from parts: a video, annotations from anywhere, subtitles. Annotations that cannot be
     * completed, or that do not follow the schema afterwards, are left out and counted.
     *
     * @method buildHypervideo
     * @param {Object} parts { url, name, description, src, duration, thumb, annotations: [], subtitles: { lang: vtt }, language, labels, now }
     * @return {Object} { bundle, dropped }
     */
    function buildHypervideo(parts) {

        var now         = parts.now || Date.now(),
            creator     = creatorOf(parts.url),
            dropped     = 0,
            annotations = [],
            subtitles   = {},
            languages   = [];

        list(parts.annotations).forEach(function(item, index) {
            var annotation = completeAnnotation(item, {
                creator: creator, created: now + index, source: parts.src, duration: parts.duration, language: parts.language
            });
            if (annotation && isValidAnnotation(annotation)) { annotations.push(annotation); }
            else { dropped++; }
        });

        Object.keys(parts.subtitles || {}).forEach(function(language) {
            if (LANGUAGE.test(language) && typeof parts.subtitles[language] === 'string') {
                subtitles[language] = parts.subtitles[language];
                languages.push(language);
            }
        });

        var hypervideo = emptyHypervideo({
            name:        parts.name || hostOf(parts.url) || 'Imported hypervideo',
            description: parts.description,
            src:         parts.src,
            duration:    parts.duration,
            thumb:       parts.thumb,
            creator:     creator,
            now:         now,
            layout:      defaultLayout({ annotations: annotations.length > 0, transcriptLanguage: languages[0], labels: parts.labels })
        });

        hypervideo.subtitles = languages.map(function(language) { return { "src": language + '.vtt', "srclang": language }; });

        var bundle = { "bundle": "hypervideo", "formatVersion": 1, "hypervideo": hypervideo };

        if (annotations.length) {
            bundle.annotations = { "files": {} };
            bundle.annotations.files[creator.id] = annotations;
            var tags = Serializer.usedTagIds(bundle);
            if (tags.length) {
                bundle.tagdefinitions = {};
                tags.forEach(function(tag) { bundle.tagdefinitions[tag] = { "label": tag, "description": "" }; });
            }
        }
        if (languages.length) { bundle.subtitles = subtitles; }

        return { bundle: bundle, dropped: dropped };

    }

    /**
     * I make one project bundle of several hypervideo bundles (the data blocks of a page, the canvases of a manifest).
     * Each keeps its id where it has one of its own; resources and tag definitions are put together.
     *
     * @method projectOf
     * @param {Array} bundles hypervideo bundles
     * @return {Object} a project bundle
     */
    function projectOf(bundles) {

        var project = { "bundle": "project", "formatVersion": 1, "hypervideosIndex": { "hypervideo-increment": 0, "hypervideos": {} }, "hypervideos": {} },
            next    = 0;

        bundles.forEach(function(bundle) {
            var id = (bundle.id != null && /^[A-Za-z0-9_-]+$/.test(String(bundle.id)) && !has(project.hypervideos, String(bundle.id))) ? String(bundle.id) : null;
            while (id === null) { next++; if (!has(project.hypervideos, String(next))) { id = String(next); } }
            var copy = clone(bundle);
            copy.id = id;
            if (isObject(copy.resources)) {
                project.resources = project.resources || { "resources-increment": 0, "resources": {} };
                Object.keys(copy.resources).forEach(function(resourceId) {
                    if (!has(project.resources.resources, resourceId)) { project.resources.resources[resourceId] = copy.resources[resourceId]; }
                });
                delete copy.resources;
            }
            if (isObject(copy.tagdefinitions)) {
                project.tagdefinitions = project.tagdefinitions || {};
                Object.keys(copy.tagdefinitions).forEach(function(tag) {
                    if (!has(project.tagdefinitions, tag)) { project.tagdefinitions[tag] = copy.tagdefinitions[tag]; }
                });
                delete copy.tagdefinitions;
            }
            if (isObject(copy.variables)) {
                project.hypervideosIndex.variables = project.hypervideosIndex.variables || {};
                Object.keys(copy.variables).forEach(function(name) {
                    if (!has(project.hypervideosIndex.variables, name)) { project.hypervideosIndex.variables[name] = copy.variables[name]; }
                });
                delete copy.variables;
            }
            project.hypervideos[id] = copy;
            project.hypervideosIndex.hypervideos[id] = './' + id;
        });

        var numbers = Object.keys(project.hypervideos).map(Number).filter(isFinite);
        project.hypervideosIndex['hypervideo-increment'] = numbers.length ? Math.max.apply(null, numbers) : 0;
        if (project.resources) {
            var resourceNumbers = Object.keys(project.resources.resources).map(Number).filter(isFinite);
            project.resources['resources-increment'] = resourceNumbers.length ? Math.max.apply(null, resourceNumbers) : 0;
        }

        return project;

    }


    /* ------------------------------------------------------------------ */
    /*  IIIF                                                              */
    /* ------------------------------------------------------------------ */

    function isManifest(json) {
        if (!isObject(json) || json.type !== 'Manifest') { return false; }
        return list(json['@context']).some(function(context) {
            return typeof context === 'string' && /iiif\.io\/api\/presentation\/3/.test(context);
        });
    }

    function motivations(annotation) {
        return list(annotation.motivation).map(function(m) { return String(m).replace(/^.*[:#\/]/, '').toLowerCase(); });
    }

    // The video a canvas shows: { src, duration } of the first painting annotation's video body.
    function paintedVideo(canvas) {
        var found = null;
        list(canvas.items).forEach(function(page) {
            list(isObject(page) ? page.items : null).forEach(function(annotation) {
                if (found || !isObject(annotation) || motivations(annotation).indexOf('painting') < 0) { return; }
                var bodies = [];
                list(annotation.body).forEach(function(body) {
                    if (isObject(body) && body.type === 'Choice') { bodies = bodies.concat(list(body.items)); }
                    else { bodies.push(body); }
                });
                var videos = bodies.filter(function(body) {
                    return isObject(body) && absoluteURL(body.id) && (body.type === 'Video' || /^video\//.test(body.format || '') || /mpegurl/i.test(body.format || ''));
                });
                // A plain file before a stream: it plays everywhere and can be copied.
                var chosen = videos.filter(function(body) { return /^video\/(mp4|webm)/.test(body.format || '') || /\.(mp4|webm|m4v)(?:$|[?#])/i.test(body.id); })[0] || videos[0];
                if (chosen) { found = { src: absoluteURL(chosen.id), duration: Number(chosen.duration) || 0 }; }
            });
        });
        return found;
    }

    function thumbnailOf(resource) {
        var first = list(resource && resource.thumbnail)[0];
        return isObject(first) ? absoluteURL(first.id) : null;
    }

    /**
     * I read a IIIF Presentation 3 manifest as hypervideos: every canvas that shows a video becomes one, its
     * "supplementing" WebVTT annotations its subtitles, its other timed annotations text annotations.
     *
     *     { parts: [{ url, name, description, src, duration, thumb, annotations, subtitles }], pending: [{ part, kind, url, language }] }
     *
     * pending is what still has to be fetched: subtitle files ("vtt") and annotation pages the manifest only names
     * ("page"). resolvePending() fetches them, finish() makes the bundle.
     *
     * @method readIIIF
     * @param {Object} manifest
     * @param {Object} [options] { url, language }
     * @return {Object}
     */
    function readIIIF(manifest, options) {

        options = options || {};

        var parts   = [],
            pending = [],
            base    = absoluteURL(options.url) || absoluteURL(manifest.id) || '';

        if (!isManifest(manifest)) { throw problem('notIIIF', 'Not a IIIF Presentation 3 manifest'); }

        list(manifest.items).forEach(function(canvas) {

            if (!isObject(canvas) || canvas.type !== 'Canvas') { return; }

            var video = paintedVideo(canvas);
            if (!video) { return; }

            var index = parts.length,
                part  = {
                    url:         base,
                    name:        languageValue(canvas.label, options.language) || languageValue(manifest.label, options.language),
                    description: languageValue(manifest.summary, options.language),
                    src:         video.src,
                    duration:    Number(canvas.duration) || video.duration || 0,
                    thumb:       thumbnailOf(canvas) || thumbnailOf(manifest),
                    annotations: [],
                    subtitles:   {},
                    language:    options.language
                };

            list(canvas.annotations).forEach(function(page) {
                if (!isObject(page)) { return; }
                if (Array.isArray(page.items)) {
                    addAnnotations(part, index, page.items, pending, base);
                } else if (absoluteURL(page.id, base)) {
                    pending.push({ part: index, kind: 'page', url: absoluteURL(page.id, base) });
                }
            });

            parts.push(part);

        });

        if (!parts.length) { throw problem('noVideo', 'The manifest shows no video'); }

        return { parts: parts, pending: pending };

    }

    // The annotations of an annotation page: subtitle files go to pending, the others to the part.
    function addAnnotations(part, index, items, pending, base) {
        list(items).forEach(function(annotation) {
            if (!isObject(annotation)) { return; }
            var kinds = motivations(annotation);
            if (kinds.indexOf('painting') >= 0) { return; }
            var vtt = list(annotation.body).filter(function(body) {
                return isObject(body) && absoluteURL(body.id, base) && (body.format === 'text/vtt' || /\.vtt(?:$|[?#])/i.test(body.id));
            })[0];
            if (vtt) {
                var language = list(vtt.language)[0];
                pending.push({ part: index, kind: 'vtt', url: absoluteURL(vtt.id, base), language: (typeof language === 'string' && LANGUAGE.test(language)) ? language : (part.language || 'en') });
                return;
            }
            part.annotations.push(annotation);
        });
    }


    /* ------------------------------------------------------------------ */
    /*  Pieces in a page                                                  */
    /* ------------------------------------------------------------------ */

    function looksLikeAnnotation(item) {
        return isObject(item) && item.target != null && (item.body != null || item.bodyValue != null);
    }

    // JSON arrays of annotations in the page's inline scripts, cut out by counting brackets and parsed.
    function annotationArrays(html) {

        var found = [],
            tried = 0;

        HTMLFormat.scriptElements(html).forEach(function(element) {

            if (has(element.attributes, 'src') || has(element.attributes, 'data-frametrail')) { return; }

            var text    = element.text,
                pattern = /\[\s*\{/g,
                match;

            while (tried < LIMITS.candidates && (match = pattern.exec(text))) {

                var ahead = text.substr(match.index, 4000);
                if (ahead.indexOf('"target"') < 0 && ahead.indexOf('"body"') < 0 && ahead.indexOf('"@context"') < 0) { continue; }

                tried++;

                var json = HTMLFormat.jsonAt(text, match.index),
                    parsed;

                if (!json) { continue; }
                try { parsed = JSON.parse(json); } catch (e) { continue; }

                pattern.lastIndex = match.index + json.length;

                if (Array.isArray(parsed) && parsed.some(looksLikeAnnotation)) {
                    found.push(parsed.filter(looksLikeAnnotation));
                }

            }

        });

        return found;

    }

    function isoDuration(value) {
        var match = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(value || '').trim());
        if (!match) { return isFinite(Number(value)) ? Number(value) : 0; }
        return (Number(match[1]) || 0) * 86400 + (Number(match[2]) || 0) * 3600 + (Number(match[3]) || 0) * 60 + (Number(match[4]) || 0);
    }

    // The schema.org VideoObjects in a JSON-LD document.
    function videoObjects(json, depth, found) {
        found = found || [];
        if ((depth || 0) > 6) { return found; }
        if (Array.isArray(json)) {
            json.forEach(function(entry) { videoObjects(entry, (depth || 0) + 1, found); });
        } else if (isObject(json)) {
            if (list(json['@type']).indexOf('VideoObject') >= 0) { found.push(json); }
            Object.keys(json).forEach(function(key) {
                if (typeof json[key] === 'object' && json[key] !== null) { videoObjects(json[key], (depth || 0) + 1, found); }
            });
        }
        return found;
    }

    /**
     * I look for the pieces of a hypervideo in a page that carries no FrameTrail data of its own: lists of annotations
     * (W3C annotations, with or without FrameTrail's properties) written as JSON in its inline scripts, and the video
     * the page declares (schema.org VideoObject, og:video, a video element), with its title, length and subtitle
     * tracks. Scripts are searched, never run.
     *
     *     { base, annotations: [], video: { src, duration, name, description, thumb } | null, name, tracks: [{ url, language }] }
     *
     * base is the address relative links of the page resolve against: the page's own, or, for a page read from a file,
     * the one it names as its canonical address.
     *
     * @method readPieces
     * @param {String} html
     * @param {String} [url] where the page was fetched from
     * @return {Object}
     */
    function readPieces(html, url) {

        html = String(html);

        var tags      = Markup.tokens(html).filter(function(token) { return token.type === 'start'; }),
            meta      = {},
            canonical = null,
            title     = '',
            videos    = [],
            tracks    = [],
            inVideo   = null;

        tags.forEach(function(tag) {
            var attributes = tag.attributes;
            if (tag.name === 'meta') {
                var key = (attributes.property || attributes.name || '').toLowerCase();
                if (key && !has(meta, key) && typeof attributes.content === 'string') { meta[key] = attributes.content; }
            } else if (tag.name === 'link' && /(^|\s)canonical(\s|$)/i.test(attributes.rel || '')) {
                canonical = canonical || attributes.href;
            } else if (tag.name === 'title' && !title) {
                title = Markup.decodeEntities(tag.text || '').replace(/\s+/g, ' ').trim();
            } else if (tag.name === 'video') {
                inVideo = { src: attributes.src || null, poster: attributes.poster || null };
                videos.push(inVideo);
            } else if (tag.name === 'source' && inVideo && !inVideo.src) {
                if (!attributes.type || /^video\//.test(attributes.type) || /mpegurl/i.test(attributes.type)) { inVideo.src = attributes.src || null; }
            } else if (tag.name === 'track' && attributes.src && /^(subtitles|captions)?$/.test((attributes.kind || '').toLowerCase())) {
                tracks.push({ src: attributes.src, language: attributes.srclang || '' });
            }
        });

        var base = absoluteURL(url) || absoluteURL(meta['og:url']) || absoluteURL(canonical) || null;

        // 1. schema.org
        var declared = null;
        HTMLFormat.scriptElements(html).forEach(function(element) {
            if (declared || (element.attributes.type || '').trim().toLowerCase() !== 'application/ld+json' || has(element.attributes, 'data-frametrail')) { return; }
            var json;
            try { json = JSON.parse(element.text); } catch (e) { return; }
            videoObjects(json).some(function(object) {
                var src = absoluteURL(list(object.contentUrl)[0], base);
                if (!src) { return false; }
                var thumbnail = list(object.thumbnailUrl)[0];
                declared = {
                    src:         src,
                    duration:    isoDuration(object.duration),
                    name:        (typeof object.name === 'string') ? object.name.trim() : '',
                    description: (typeof object.description === 'string') ? object.description.trim() : '',
                    thumb:       absoluteURL(isObject(thumbnail) ? thumbnail.url : thumbnail, base)
                };
                return true;
            });
        });

        // 2. Open Graph: only a video file, not the address of a player
        if (!declared) {
            var og = absoluteURL(meta['og:video:secure_url'] || meta['og:video:url'] || meta['og:video'], base);
            if (og && (/^video\//.test(meta['og:video:type'] || '') || VIDEO_FILE.test(og))) {
                declared = { src: og, duration: Number(meta['og:video:duration'] || meta['video:duration']) || 0, name: '', description: '', thumb: null };
            }
        }

        // 3. a video element
        if (!declared) {
            videos.some(function(video) {
                var src = absoluteURL(video.src, base);
                if (src) { declared = { src: src, duration: 0, name: '', description: '', thumb: absoluteURL(video.poster, base) }; }
                return !!src;
            });
        }

        var arrays      = annotationArrays(html),
            annotations = arrays.sort(function(a, b) { return b.length - a.length; })[0] || [];

        // 4. the video the annotations are on, when they agree on one file
        if (!declared && annotations.length) {
            var sources = [];
            annotations.forEach(function(annotation) {
                var target = Array.isArray(annotation.target) ? annotation.target[0] : annotation.target,
                    source = absoluteURL(isObject(target) ? (typeof target.source === 'string' ? target.source : target.id) : target, base);
                source = source ? source.replace(/#.*$/, '') : null;
                if (source && sources.indexOf(source) < 0) { sources.push(source); }
            });
            if (sources.length === 1 && VIDEO_FILE.test(sources[0])) {
                declared = { src: sources[0], duration: 0, name: '', description: '', thumb: null };
            }
        }

        if (declared) {
            declared.name        = declared.name || (meta['og:title'] || '').trim() || title;
            declared.description = declared.description || (meta['og:description'] || meta['description'] || '').trim();
            declared.thumb       = declared.thumb || absoluteURL(meta['og:image'], base);
        }

        return {
            base:        base,
            annotations: annotations,
            video:       declared,
            name:        (meta['og:title'] || '').trim() || title,
            tracks:      tracks.map(function(track) {
                return { url: absoluteURL(track.src, base), language: LANGUAGE.test(track.language) ? track.language : 'en' };
            }).filter(function(track) { return track.url; })
        };

    }

    /**
     * I list what a page says about where its data is: <link rel="alternate"> to JSON or JSON-LD, and the annotations
     * of a video element (data-frametrail-annotations).
     *
     *     [{ url, kind: 'alternate' | 'annotations', type }]
     *
     * @method links
     * @param {String} html
     * @param {String} [url] where the page was fetched from
     * @return {Array} at most LIMITS.links
     */
    function links(html, url) {

        var found = [],
            base  = absoluteURL(url) || readPiecesBase(html);

        function add(href, kind, type) {
            var absolute = absoluteURL(href, base);
            if (!absolute || found.length >= LIMITS.links) { return; }
            if (found.some(function(link) { return link.url === absolute; })) { return; }
            found.push({ url: absolute, kind: kind, type: type || '' });
        }

        Markup.tokens(String(html)).forEach(function(token) {
            if (token.type !== 'start') { return; }
            var attributes = token.attributes;
            if (token.name === 'link' && /(^|\s)alternate(\s|$)/i.test(attributes.rel || '')) {
                var type = (attributes.type || '').split(';')[0].trim().toLowerCase();
                if (type === 'application/json' || type === 'application/ld+json' || /\+json$/.test(type)) {
                    add(attributes.href, 'alternate', type);
                }
            } else if (token.name === 'video' && attributes['data-frametrail-annotations']) {
                add(attributes['data-frametrail-annotations'], 'annotations', 'application/json');
            }
        });

        return found;

    }

    // The address a saved page names as its own.
    function readPiecesBase(html) {
        var base = null;
        Markup.tokens(String(html)).some(function(token) {
            if (token.type !== 'start') { return false; }
            if (token.name === 'meta' && (token.attributes.property || '').toLowerCase() === 'og:url') { base = absoluteURL(token.attributes.content); }
            else if (token.name === 'link' && /(^|\s)canonical(\s|$)/i.test(token.attributes.rel || '')) { base = absoluteURL(token.attributes.href); }
            return !!base;
        });
        return base;
    }


    /* ------------------------------------------------------------------ */
    /*  A text                                                            */
    /* ------------------------------------------------------------------ */

    // The annotations a JSON document is or holds: a list, an AnnotationPage, an AnnotationCollection's first page.
    function annotationsOfJSON(json) {
        if (Array.isArray(json)) { return json.filter(looksLikeAnnotation); }
        if (!isObject(json)) { return []; }
        if (Array.isArray(json.items)) { return json.items.filter(looksLikeAnnotation); }
        if (isObject(json.first) && Array.isArray(json.first.items)) { return json.first.items.filter(looksLikeAnnotation); }
        return [];
    }

    function isHypervideosIndex(json) {
        return isObject(json) && isObject(json.hypervideos) && Object.keys(json.hypervideos).every(function(id) { return typeof json.hypervideos[id] === 'string'; })
            && (has(json, 'hypervideo-increment') || Object.keys(json.hypervideos).length > 0);
    }

    /**
     * I read a text (a file's, or what an address answered) and say what it is:
     *
     *     { kind, bundle, datapath, iiif, annotations, index, pieces, links, blocks }
     *
     * kind "bundle" (JSON), "hypervideo" (a hypervideo.json from before bundles), "html" (a page in the portable
     * format; several blocks of hypervideos become one project), "legacy" (a page exported before it): bundle and
     * datapath are set. kind "iiif": iiif is what readIIIF returns. kind "annotations": a list of annotations without
     * a video. kind "index": the hypervideos/_index.json of a _data folder. kind "page": an HTML page that is none of
     * these, with its pieces and links. kind null: nothing I know.
     *
     * Invalid JSON, and a data block of a newer format, throw.
     *
     * @method fromText
     * @param {String} text
     * @param {Object} [options] { url, contentType, language }
     * @return {Object}
     */
    function fromText(text, options) {

        options = options || {};

        var trimmed = stripBOM(text).trim(),
            result  = { kind: null, bundle: null, datapath: null };

        if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {

            var json;
            try {
                json = JSON.parse(trimmed);
            } catch (e) {
                throw problem('invalidJSON', 'Not valid JSON: ' + e.message);
            }

            if (isObject(json) && (json.bundle === 'hypervideo' || json.bundle === 'project')) {
                result.kind = 'bundle';
                result.bundle = json;
            } else if (isObject(json) && isObject(json.meta) && Array.isArray(json.clips)) {
                // A hypervideo.json, as Save As JSON wrote it before bundles.
                result.kind = 'hypervideo';
                result.datapath = (typeof json.dataPath === 'string' && json.dataPath) ? json.dataPath : null;
                delete json.dataPath;
                result.bundle = HTMLFormat.hypervideoBundle(json);
            } else if (isManifest(json)) {
                result.kind = 'iiif';
                result.iiif = readIIIF(json, { url: options.url, language: options.language });
            } else if (isHypervideosIndex(json)) {
                result.kind = 'index';
                result.index = json;
            } else if (annotationsOfJSON(json).length) {
                result.kind = 'annotations';
                result.annotations = annotationsOfJSON(json);
            }

            return result;

        }

        var blocks = HTMLFormat.parse(trimmed).filter(function(block) {
            return isObject(block.bundle) && (block.bundle.bundle === 'hypervideo' || block.bundle.bundle === 'project');
        });

        if (blocks.length) {
            var project = blocks.filter(function(block) { return block.bundle.bundle === 'project'; })[0];
            result.kind     = 'html';
            result.blocks   = blocks.length;
            result.datapath = (project || blocks[0]).datapath;
            result.bundle   = project ? project.bundle
                            : (blocks.length === 1) ? blocks[0].bundle
                            : projectOf(blocks.map(function(block) { return block.bundle; }));
            return result;
        }

        var legacy = HTMLFormat.parseLegacy(trimmed);
        if (legacy) {
            result.kind     = 'legacy';
            result.bundle   = legacy.bundle;
            result.datapath = legacy.datapath;
            return result;
        }

        if (/<[a-z!]/i.test(trimmed)) {
            result.kind   = 'page';
            result.pieces = readPieces(trimmed, options.url);
            result.links  = links(trimmed, options.url);
        }

        return result;

    }


    /* ------------------------------------------------------------------ */
    /*  A folder                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * Where the FrameTrail data is among some paths: { root, single }. root is the prefix of the _data folder (the one
     * that holds hypervideos/_index.json, the nearest to the top); single says that there is no such folder, and root
     * is the folder of one hypervideo instead (the nearest hypervideo.json). null when there is neither.
     *
     * @method folderRoot
     * @param {Array} paths
     * @return {Object|null}
     */
    function folderRoot(paths) {
        var shortest = function(pattern) {
            return paths.filter(function(path) { return pattern.test(path); }).sort(function(a, b) { return a.length - b.length; })[0];
        };
        var index = shortest(/(^|\/)hypervideos\/_index\.json$/);
        if (index !== undefined) { return { root: index.slice(0, index.length - 'hypervideos/_index.json'.length), single: false }; }
        var hypervideo = shortest(/(^|\/)hypervideo\.json$/);
        if (hypervideo !== undefined) { return { root: hypervideo.slice(0, hypervideo.length - 'hypervideo.json'.length), single: true }; }
        return null;
    }

    /**
     * I tell whether a path below the root of a folder is one I read: not users.json, nothing in a folder whose name
     * starts with a dot.
     *
     * @method isFolderFile
     * @param {String} rel the path relative to the root
     * @return {Boolean}
     */
    function isFolderFile(rel) {
        return !!rel && rel !== 'users.json' && !/\/$/.test(rel) && !rel.split('/').some(function(part) { return part.charAt(0) === '.' || part === ''; });
    }

    /**
     * I read a folder (a dropped one, a zip's, another instance's) as a project bundle. entries maps each path to the
     * text of the file for .json, .vtt and .css files, and to anything else (true) for the others, which only count as
     * present. The _data folder is the one that holds hypervideos/_index.json (the nearest to the top); a folder of one
     * hypervideo (hypervideo.json, annotations/, subtitles/) is read as a project of it. Never users.json, nothing in
     * folders whose name starts with a dot.
     *
     *     { bundle, root, files, media: [names in resources/] }
     *
     * @method fromFolder
     * @param {Object} entries
     * @return {Object}
     */
    function fromFolder(entries) {

        var paths = Object.keys(entries),
            place = folderRoot(paths);

        if (!place) { throw problem('noData', 'No FrameTrail data in this folder'); }

        var root   = place.root,
            single = place.single ? true : null,
            files  = {},
            media  = [];

        paths.forEach(function(path) {
            if (path.indexOf(root) !== 0) { return; }
            var rel = path.slice(root.length);
            if (!isFolderFile(rel)) { return; }
            if (single !== null) {
                if (/^(hypervideo\.json|annotations\/[^\/]+\.json|subtitles\/[^\/]+\.vtt)$/.test(rel) && typeof entries[path] === 'string') {
                    files['hypervideos/1/' + rel] = entries[path];
                }
                return;
            }
            if (/^resources\/[^\/]+$/.test(rel) && rel !== 'resources/_index.json') {
                media.push(rel.slice('resources/'.length));
            } else if (/\.(json|vtt|css)$/.test(rel) && typeof entries[path] === 'string') {
                files[rel] = entries[path];
            }
        });

        if (single !== null) {
            files['hypervideos/_index.json'] = JSON.stringify({ "hypervideo-increment": 1, "hypervideos": { "1": "./1" } });
        }

        return { bundle: Serializer.readBundle(files, 'folder', { bundle: 'project' }), root: root, files: files, media: media.sort() };

    }


    /* ------------------------------------------------------------------ */
    /*  A zip archive                                                     */
    /* ------------------------------------------------------------------ */

    function u16(bytes, at) { return bytes[at] | (bytes[at + 1] << 8); }
    function u32(bytes, at) { return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000; }
    function u64(bytes, at) { return u32(bytes, at) + u32(bytes, at + 4) * 0x100000000; }

    function decodeName(bytes) {
        if (typeof TextDecoder !== 'undefined') { return new TextDecoder().decode(bytes); }
        return Array.prototype.map.call(bytes, function(b) { return String.fromCharCode(b); }).join('');
    }

    /**
     * I read the directory of a zip archive without reading the archive: read(start, end) gives me the bytes I ask
     * for (a File's slice), so an archive of any size can be listed.
     *
     *     [{ name, method, compressedSize, size, offset, encrypted }]
     *
     * method 0 is stored, 8 deflated; size is what the entry says it unpacks to, which whoever unpacks it must hold it
     * to; offset is where its local header starts (zipData finds its data).
     *
     * @method zipEntries
     * @param {Function} read  (start, end) → Promise of a Uint8Array
     * @param {Number} size    of the archive
     * @return {Promise}
     */
    function zipEntries(read, size) {

        var tailLength = Math.min(size, 65557 + 20);

        return Promise.resolve(read(size - tailLength, size)).then(function(tail) {

            var at = -1;
            for (var i = tail.length - 22; i >= 0; i--) {
                if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) { at = i; break; }
            }
            if (at < 0) { throw problem('notZip', 'Not a zip archive'); }

            var count           = u16(tail, at + 10),
                directorySize   = u32(tail, at + 12),
                directoryOffset = u32(tail, at + 16);

            if (count !== 0xFFFF && directorySize !== 0xFFFFFFFF && directoryOffset !== 0xFFFFFFFF) {
                return { count: count, size: directorySize, offset: directoryOffset };
            }

            // ZIP64: the locator sits right before the end record.
            var locator = at - 20;
            if (locator < 0 || u32(tail, locator) !== 0x07064b50) { throw problem('notZip', 'Not a zip archive'); }

            var recordOffset = u64(tail, locator + 8);
            return Promise.resolve(read(recordOffset, recordOffset + 56)).then(function(record) {
                if (u32(record, 0) !== 0x06064b50) { throw problem('notZip', 'Not a zip archive'); }
                return { count: u64(record, 32), size: u64(record, 40), offset: u64(record, 48) };
            });

        }).then(function(directory) {

            if (directory.count > LIMITS.entries) { throw problem('tooMany', 'The archive holds too many files', { limit: LIMITS.entries }); }
            if (directory.size > LIMITS.zipDirectory || directory.offset + directory.size > size) { throw problem('notZip', 'Not a zip archive'); }

            return Promise.resolve(read(directory.offset, directory.offset + directory.size)).then(function(bytes) {

                var entries = [],
                    at      = 0;

                while (at + 46 <= bytes.length && entries.length < directory.count) {

                    if (u32(bytes, at) !== 0x02014b50) { break; }

                    var flags          = u16(bytes, at + 8),
                        nameLength     = u16(bytes, at + 28),
                        extraLength    = u16(bytes, at + 30),
                        commentLength  = u16(bytes, at + 32),
                        entry          = {
                            name:           decodeName(bytes.subarray(at + 46, at + 46 + nameLength)),
                            method:         u16(bytes, at + 10),
                            compressedSize: u32(bytes, at + 20),
                            size:           u32(bytes, at + 24),
                            offset:         u32(bytes, at + 42),
                            encrypted:      (flags & 1) === 1
                        };

                    // ZIP64 sizes and offset, in the order the fields that are 0xFFFFFFFF come.
                    var extra = at + 46 + nameLength, extraEnd = extra + extraLength;
                    while (extra + 4 <= extraEnd) {
                        var id = u16(bytes, extra), length = u16(bytes, extra + 2), field = extra + 4;
                        if (id === 0x0001) {
                            if (entry.size === 0xFFFFFFFF && field + 8 <= extraEnd)           { entry.size = u64(bytes, field); field += 8; }
                            if (entry.compressedSize === 0xFFFFFFFF && field + 8 <= extraEnd) { entry.compressedSize = u64(bytes, field); field += 8; }
                            if (entry.offset === 0xFFFFFFFF && field + 8 <= extraEnd)         { entry.offset = u64(bytes, field); }
                        }
                        extra += 4 + length;
                    }

                    entries.push(entry);
                    at += 46 + nameLength + extraLength + commentLength;

                }

                return entries;

            });

        });

    }

    /**
     * Where the data of a zip entry is: { start, end } in the archive.
     *
     * @method zipData
     * @param {Function} read
     * @param {Object} entry one of zipEntries
     * @return {Promise}
     */
    function zipData(read, entry) {
        return Promise.resolve(read(entry.offset, entry.offset + 30)).then(function(header) {
            if (header.length < 30 || u32(header, 0) !== 0x04034b50) { throw problem('notZip', 'Not a zip archive'); }
            var start = entry.offset + 30 + u16(header, 26) + u16(header, 28);
            return { start: start, end: start + entry.compressedSize };
        });
    }


    /* ------------------------------------------------------------------ */
    /*  An address                                                        */
    /* ------------------------------------------------------------------ */

    // A fetcher that counts, so one address never causes more than LIMITS.fetches requests.
    function counted(fetcher) {
        var count = 0;
        return function(url, options) {
            if (++count > LIMITS.fetches) { return Promise.reject(problem('tooManyRequests', 'Too many requests for one address')); }
            return Promise.resolve(fetcher(url, options || {}));
        };
    }

    // The answer of a request that may fail: null instead of a rejection.
    function attempt(fetch, url, options) {
        return fetch(url, options).then(function(response) {
            return (response && response.status >= 200 && response.status < 300 && typeof response.text === 'string') ? response : null;
        }, function(error) {
            if (error && error.reason === 'tooManyRequests') { throw error; }
            return null;
        });
    }

    // One after another, each result kept.
    function inTurn(items, each) {
        var results = [];
        return items.reduce(function(chain, item, index) {
            return chain.then(function() { return each(item, index); }).then(function(result) { results.push(result); });
        }, Promise.resolve()).then(function() { return results; });
    }

    // A few at a time.
    function inParallel(items, limit, each) {
        var results = new Array(items.length),
            next    = 0;
        function worker() {
            if (next >= items.length) { return Promise.resolve(); }
            var index = next++;
            return Promise.resolve(each(items[index], index)).then(function(result) { results[index] = result; return worker(); });
        }
        var workers = [];
        for (var i = 0; i < Math.min(limit, items.length); i++) { workers.push(worker()); }
        return Promise.all(workers).then(function() { return results; });
    }

    /**
     * I fetch what a IIIF manifest only names (resolve its pending list): subtitle files and annotation pages. What
     * cannot be fetched, and a subtitle file that is no WebVTT, is left out and noted.
     *
     * @method resolvePending
     * @param {Object} iiif what readIIIF returned
     * @param {Function} fetcher
     * @return {Promise} { parts, notes }
     */
    function resolvePending(iiif, fetcher) {

        var notes = [];

        return inTurn(iiif.pending, function(entry) {

            var part = iiif.parts[entry.part];

            return attempt(fetcher, entry.url, { accept: (entry.kind === 'vtt') ? 'vtt' : 'data' }).then(function(response) {

                if (!response) { notes.push({ kind: 'unreachable', url: entry.url }); return; }

                if (entry.kind === 'vtt') {
                    var vtt = stripBOM(response.text);
                    if (Lint && Lint.checkVTT(vtt).length) { notes.push({ kind: 'invalidVTT', url: entry.url }); return; }
                    if (!has(part.subtitles, entry.language)) { part.subtitles[entry.language] = vtt; }
                    return;
                }

                var json;
                try { json = JSON.parse(stripBOM(response.text)); } catch (e) { notes.push({ kind: 'unreachable', url: entry.url }); return; }
                addAnnotations(part, entry.part, isObject(json) ? json.items : null, [], entry.url);

            });

        }).then(function() {
            return { parts: iiif.parts, notes: notes };
        });

    }

    // The bundle of one or more built hypervideos.
    function bundleOfParts(parts, options) {
        var dropped = 0,
            built   = parts.map(function(part) {
                var result = buildHypervideo(Object.assign({}, part, { labels: options.labels, now: options.now, language: options.language }));
                dropped += result.dropped;
                return result.bundle;
            });
        return { bundle: (built.length === 1) ? built[0] : projectOf(built), dropped: dropped };
    }

    /**
     * The _data folder a page address may belong to: the address itself when it is one, else the folder beside the
     * page.
     */
    function dataFolderOf(url) {
        var parsed;
        try { parsed = new URL(url); } catch (e) { return null; }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') { return null; }
        parsed.hash = '';
        parsed.search = '';
        var inside = /^(.*\/_data[^\/]*)(\/.*)?$/.exec(parsed.pathname);
        if (inside) { parsed.pathname = inside[1] + '/'; return parsed.href; }
        parsed.pathname = parsed.pathname.replace(/[^\/]*$/, '') + '_data/';
        return parsed.href;
    }

    function hashHypervideo(url) {
        var match = /#(?:.*&)?hypervideo=([A-Za-z0-9_-]+)/.exec(String(url));
        return match ? match[1] : null;
    }

    /**
     * I read another instance's _data folder over the network as a project bundle.
     *
     * First the indexes and each hypervideo.json (what a list of the hypervideos needs); options.details also their
     * annotations and subtitles. options.ids limits both to some hypervideos. A folder with more hypervideos than
     * LIMITS.remoteHypervideos is read up to that number.
     *
     *     { bundle, datapath, files, ids: [all ids of the folder], loaded: [ids read], details: Boolean }
     *
     * @method loadRemoteFolder
     * @param {String} base  the folder's address, ending in "/"
     * @param {Function} fetcher
     * @param {Object} [options] { ids, details, index, files }  index: the hypervideos index when already fetched;
     *                           files: what an earlier call read (so details can be added)
     * @return {Promise}
     */
    function loadRemoteFolder(base, fetcher, options) {

        options = options || {};

        var files = Object.assign({}, options.files || {});

        function get(path, accept) {
            if (has(files, path)) { return Promise.resolve(files[path]); }
            return attempt(fetcher, new URL(path, base).href, { accept: accept || 'data' }).then(function(response) {
                if (response) { files[path] = stripBOM(response.text); }
                return response ? files[path] : null;
            });
        }

        function json(path) {
            return get(path).then(function(text) {
                if (text === null) { return null; }
                try { return JSON.parse(text); } catch (e) { delete files[path]; return null; }
            });
        }

        var indexReady = options.index ? Promise.resolve(options.index) : json('hypervideos/_index.json');

        return indexReady.then(function(index) {

            if (!isHypervideosIndex(index)) { throw problem('noData', 'No FrameTrail data at this address'); }

            // Only folders inside hypervideos/: an index is not trusted to name others.
            var folders = {};
            index = clone(index);
            Object.keys(index.hypervideos).forEach(function(id) {
                var dir = String(index.hypervideos[id]).replace(/^\.\//, '').replace(/\/+$/, '');
                if (dir && dir.charAt(0) !== '/' && dir.indexOf('\\') < 0 && dir.split('/').every(function(part) { return part !== '' && part.charAt(0) !== '.'; })) {
                    folders[id] = 'hypervideos/' + dir + '/';
                } else {
                    delete index.hypervideos[id];
                }
            });
            files['hypervideos/_index.json'] = JSON.stringify(index);

            var all    = Object.keys(folders),
                wanted = (options.ids ? all.filter(function(id) { return options.ids.indexOf(id) >= 0; }) : all).slice(0, LIMITS.remoteHypervideos),
                dirs   = {};

            wanted.forEach(function(id) { dirs[id] = folders[id]; });

            return inTurn(['resources/_index.json', 'tagdefinitions.json', 'config.json'], json).then(function() {
                return get('custom.css', 'vtt');
            }).then(function() {
                return inParallel(Object.keys(dirs), 4, function(id) {
                    return json(dirs[id] + 'hypervideo.json').then(function(hypervideo) {
                        if (!isObject(hypervideo)) { delete dirs[id]; return; }
                        if (!options.details) { return; }
                        var subtitles = list(hypervideo.subtitles).filter(function(entry) {
                            return isObject(entry) && entry.srclang && !/[\/\\]|^\.\.?$/.test(entry.src || '');
                        });
                        return json(dirs[id] + 'annotations/_index.json').then(function(annotationIndex) {
                            var entries = Serializer.parseAnnotationIndex(annotationIndex || {}).annotationfiles,
                                fileIds = Object.keys(entries).filter(function(fileId) { return /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(fileId) && fileId !== '_index'; });
                            return inTurn(fileIds, function(fileId) { return json(dirs[id] + 'annotations/' + fileId + '.json'); });
                        }).then(function() {
                            return inTurn(subtitles, function(entry) { return get(dirs[id] + 'subtitles/' + (entry.src || entry.srclang + '.vtt'), 'vtt'); });
                        });
                    });
                });
            }).then(function() {
                var loaded = Object.keys(dirs),
                    chosen = Serializer.selectFolder(parsedFolder(files), loaded);
                return {
                    bundle:   Serializer.readBundle(chosen, 'folder', { bundle: 'project' }),
                    datapath: base,
                    files:    files,
                    ids:      all,
                    loaded:   loaded,
                    details:  !!options.details
                };
            });

        });

    }

    // A folder map with its JSON parsed (selectFolder works on parsed files).
    function parsedFolder(files) {
        var parsed = {};
        Object.keys(files).forEach(function(path) {
            if (/\.json$/.test(path) && typeof files[path] === 'string') {
                try { parsed[path] = JSON.parse(files[path]); } catch (e) { /* left out */ }
            } else {
                parsed[path] = files[path];
            }
        });
        return parsed;
    }

    /**
     * I look for FrameTrail data at an address. fetcher(url, { accept }) → Promise of { status, url, contentType, text }
     * does the requests ("accept" says what is asked for: "data", "page" or "vtt"); I make at most LIMITS.fetches.
     *
     * In this order: what the address itself answers (a bundle, a page in the portable format, an earlier export, a
     * IIIF manifest, the index of a _data folder); for a page, what it advertises in <link rel="alternate"> (asked for
     * a bundle or a manifest); the annotations and the video in the page itself, with the subtitles of a manifest it
     * advertises; the _data folder beside the page (a FrameTrail instance).
     *
     *     { kind, bundle, datapath, url, notes: [{ kind, … }], dropped, remote }
     *
     * kind is that of fromText, or "pieces", or "folder" (then remote is what loadRemoteFolder returned). I reject
     * with an error whose reason is "unreachable", "videoOnly" (a video, but nothing about it) or "noData".
     *
     * @method discover
     * @param {String} url
     * @param {Function} fetcher
     * options.text is the text of a file that was read already (a saved page, a manifest): then nothing is asked of
     * url, which may be null, and only what the text names is fetched.
     *
     * @param {Object} [options] { language, labels, now, details: read a folder's annotations at once, text }
     * @return {Promise}
     */
    function discover(url, fetcher, options) {

        options = options || {};

        var fetch   = counted(fetcher),
            notes   = [],
            hasText = typeof options.text === 'string';

        if (!hasText && !absoluteURL(url)) { return Promise.reject(problem('invalidURL', 'Not a web address')); }
        if (hasText) { url = absoluteURL(url); }

        function done(kind, bundle, datapath, extra) {
            return Object.assign({ kind: kind, bundle: bundle, datapath: datapath || null, url: url, notes: notes, dropped: 0 }, extra || {});
        }

        function fromIIIF(iiif) {
            return resolvePending(iiif, fetch).then(function(resolved) {
                notes = notes.concat(resolved.notes);
                var built = bundleOfParts(resolved.parts, options);
                return done('iiif', built.bundle, null, { dropped: built.dropped });
            });
        }

        function folder(base, index) {
            var only = hashHypervideo(url);
            return loadRemoteFolder(base, fetch, { index: index, ids: only ? [only] : null, details: !!only || options.details !== false }).then(function(remote) {
                if (!remote.loaded.length && only) {
                    return loadRemoteFolder(base, fetch, { index: index, details: options.details !== false });
                }
                return remote;
            }).then(function(remote) {
                if (!remote.loaded.length) { throw problem('noData', 'No FrameTrail data at this address'); }
                return done('folder', remote.bundle, remote.datapath, { remote: remote });
            });
        }

        function tryFolder() {
            var base = dataFolderOf(url);
            if (!base) { return Promise.reject(problem('noData', 'No FrameTrail data at this address')); }
            return attempt(fetch, new URL('hypervideos/_index.json', base).href, { accept: 'data' }).then(function(response) {
                var index = null;
                if (response) { try { index = JSON.parse(stripBOM(response.text)); } catch (e) { index = null; } }
                if (!isHypervideosIndex(index)) { throw problem('noData', 'No FrameTrail data at this address'); }
                return folder(base, index);
            });
        }

        // What a document at an address is, or null: a complete bundle, a manifest, a list of annotations.
        function understand(response) {
            var found;
            try {
                found = fromText(response.text, { url: response.url || url, contentType: response.contentType, language: options.language });
            } catch (e) {
                return null;
            }
            return found.kind ? found : null;
        }

        // What relative media paths of a bundle found at an address resolve against: its datapath, read from where
        // the bundle is; without one, for a page in the portable format, the _data folder beside it. A file names
        // no place, so only a datapath that is an address of its own counts.
        function datapathOf(found, address) {
            if (!address) { return absoluteURL(found.datapath); }
            if (found.datapath) { try { return new URL(found.datapath, address).href; } catch (e) { return null; } }
            return (found.kind === 'html') ? new URL('_data/', address).href : null;
        }

        var first = hasText ? Promise.resolve({ status: 200, url: url, contentType: options.contentType || '', text: options.text })
                            : attempt(fetch, url, { accept: 'data' });

        return first.then(function(response) {

            if (!response) {
                // Not readable itself: it may still be a folder (a listing that is refused).
                return tryFolder().catch(function(error) {
                    throw (error.reason === 'noData') ? problem('unreachable', 'The address cannot be read') : error;
                });
            }

            var address = response.url || url,
                found;

            if (hasText) {
                // A file's problems are told as they are (invalid JSON, a newer format).
                found = fromText(response.text, { url: address, language: options.language });
                found = found.kind ? found : null;
            } else {
                found = understand(response);
            }

            if (!found) { return tryFolder(); }

            if (found.bundle) { return done(found.kind, found.bundle, datapathOf(found, address)); }

            if (found.kind === 'iiif')  { return fromIIIF(found.iiif); }
            if (found.kind === 'index') {
                if (!address) { throw problem('noData', 'No FrameTrail data in this file'); }
                return folder(new URL('../', address).href, found.index);
            }

            if (found.kind === 'annotations') { throw problem('noVideo', 'Annotations, but no video they belong to'); }

            // A page: its links first, then its pieces, then a folder beside it.
            var pieces = found.pieces;

            return inTurn(found.links, function(link) {
                return attempt(fetch, link.url, { accept: 'data' }).then(function(linked) {
                    var understood = linked ? understand(linked) : null;
                    return understood ? { link: link, found: understood, url: linked.url || link.url } : null;
                });
            }).then(function(linked) {

                linked = linked.filter(Boolean);

                var bundles   = linked.filter(function(entry) { return entry.found.bundle; }),
                    manifests = linked.filter(function(entry) { return entry.found.kind === 'iiif'; }),
                    listed    = linked.filter(function(entry) { return entry.found.kind === 'annotations'; });

                // The page's own data, published as a bundle.
                if (bundles.length) {
                    return done(bundles[0].found.kind, bundles[0].found.bundle, datapathOf(bundles[0].found, bundles[0].url));
                }

                var annotations = pieces.annotations.length ? pieces.annotations : (listed[0] ? listed[0].found.annotations : []);

                if (annotations.length && (pieces.video || manifests.length)) {

                    // The manifest gives what the page does not say: subtitles, the length, a name, the video.
                    var manifest = manifests[0] ? manifests[0].found.iiif : null,
                        ready    = manifest ? resolvePending(manifest, fetch) : Promise.resolve({ parts: [], notes: [] });

                    return ready.then(function(resolved) {

                        notes = notes.concat(resolved.notes);

                        var video = pieces.video || {},
                            part  = resolved.parts.filter(function(candidate) { return candidate.src === video.src; })[0] || resolved.parts[0] || {},
                            parts = {
                                url:         pieces.base || address,
                                name:        video.name || pieces.name || part.name,
                                description: video.description || part.description,
                                src:         video.src || part.src,
                                duration:    video.duration || part.duration,
                                thumb:       video.thumb || part.thumb,
                                annotations: annotations,
                                subtitles:   Object.assign({}, part.subtitles || {})
                            };

                        return inTurn(pieces.tracks, function(track) {
                            if (has(parts.subtitles, track.language)) { return; }
                            return attempt(fetch, track.url, { accept: 'vtt' }).then(function(vtt) {
                                if (vtt && (!Lint || !Lint.checkVTT(stripBOM(vtt.text)).length)) { parts.subtitles[track.language] = stripBOM(vtt.text); }
                            });
                        }).then(function() {
                            var built = buildHypervideo(Object.assign(parts, { labels: options.labels, now: options.now, language: options.language }));
                            // None of the annotations names a time in the video: what is left is a video, with subtitles at best.
                            if (!built.bundle.annotations && !built.bundle.subtitles) { throw problem('videoOnly', 'A video, but no FrameTrail data'); }
                            return done('pieces', built.bundle, null, { dropped: built.dropped });
                        });

                    });

                }

                if (manifests.length) { return fromIIIF(manifests[0].found.iiif); }

                return tryFolder().catch(function(error) {
                    if (error.reason === 'noData' && pieces.video) { throw problem('videoOnly', 'A video, but no FrameTrail data'); }
                    throw error;
                });

            });

        });

    }


    /* ------------------------------------------------------------------ */
    /*  What a bundle holds                                               */
    /* ------------------------------------------------------------------ */

    function hypervideosOf(bundle) {
        if (bundle.bundle === 'project') {
            return Object.keys(bundle.hypervideos || {}).map(function(id) { return { id: id, bundle: bundle.hypervideos[id] }; });
        }
        return [{ id: (bundle.id != null) ? String(bundle.id) : '', bundle: bundle }];
    }

    function resourcesOf(bundle) {
        if (bundle.bundle === 'project') { return (isObject(bundle.resources) && isObject(bundle.resources.resources)) ? bundle.resources.resources : {}; }
        return isObject(bundle.resources) ? bundle.resources : {};
    }

    function annotationsOf(hypervideoBundle) {
        var files = (isObject(hypervideoBundle.annotations) && isObject(hypervideoBundle.annotations.files)) ? hypervideoBundle.annotations.files : {},
            all   = [];
        Object.keys(files).forEach(function(fileId) {
            if (Array.isArray(files[fileId])) { all = all.concat(files[fileId]); }
        });
        return all;
    }

    // Every string in a value, with the path it is at.
    function strings(value, visit, depth) {
        if ((depth || 0) > 12) { return; }
        if (typeof value === 'string') { visit(value); }
        else if (Array.isArray(value)) { value.forEach(function(entry) { strings(entry, visit, (depth || 0) + 1); }); }
        else if (isObject(value)) { Object.keys(value).forEach(function(key) { strings(value[key], visit, (depth || 0) + 1); }); }
    }

    // Whether a string holds HTML that is more than formatted text: as it is, and decoded as often as a view may decode it.
    function isActive(text) {
        if (text.indexOf('<') < 0 && text.indexOf('&') < 0) { return false; }
        var once = Markup.decodeEntities(text);
        return Markup.activeHTML(text).length > 0 || Markup.activeHTML(once).length > 0 || Markup.activeHTML(Markup.decodeEntities(once)).length > 0;
    }

    /**
     * I say what in a bundle is code, or markup that can act like code, so that it can be shown before anything is
     * imported. Per hypervideo and in total:
     *
     *     { switched: { globalEvents, codeSnippets, hypervideoCSS },
     *       content:  { overlayEvents, viewClickCode, customHTML, htmlItems, activeText },
     *       projectCSS: Boolean, scriptLinks: Number, hypervideos: { id: { switched, content } } }
     *
     * switched is what "Import code" decides about: the events of a hypervideo, its code snippets, its own CSS.
     * content is code that is part of the content and comes with it: overlays with event code (a lone "pause" call
     * from before the pause switch does not count), views with code for a click on an item, Custom HTML views, HTML
     * items, and items whose text holds more than formatting (script, event attributes, embedded pages, forms).
     * scriptLinks counts addresses that would run script when followed (javascript: and the like), wherever they are.
     *
     * @method inventory
     * @param {Object} bundle
     * @return {Object}
     */
    function inventory(bundle) {

        var total = {
            switched:    { globalEvents: 0, codeSnippets: 0, hypervideoCSS: 0 },
            content:     { overlayEvents: 0, viewClickCode: 0, customHTML: 0, htmlItems: 0, activeText: 0 },
            projectCSS:  bundle.bundle === 'project' && typeof bundle.customCSS === 'string' && bundle.customCSS.trim() !== '',
            scriptLinks: 0,
            hypervideos: {}
        };

        function countLinks(value) {
            strings(value, function(text) {
                if (text.length < 4096 && Markup.isScriptURL(text)) { total.scriptLinks++; }
            });
        }

        hypervideosOf(bundle).forEach(function(entry) {

            var hypervideo = isObject(entry.bundle.hypervideo) ? entry.bundle.hypervideo : {},
                own        = { switched: 0, content: 0 };

            function add(group, kind, count) {
                if (!count) { return; }
                total[group][kind] += count;
                own[group] += count;
            }

            if (isObject(hypervideo.globalEvents)) {
                add('switched', 'globalEvents', Object.keys(hypervideo.globalEvents).filter(function(key) {
                    return String(hypervideo.globalEvents[key] || '').trim() !== '';
                }).length);
            }
            if (typeof hypervideo.customCSS === 'string' && hypervideo.customCSS.trim() !== '') { add('switched', 'hypervideoCSS', 1); }

            var items = list(hypervideo.contents).filter(isObject);

            items.forEach(function(item) {
                if (item['frametrail:type'] === 'CodeSnippet') { add('switched', 'codeSnippets', 1); return; }
                var events = isObject(item['frametrail:events']) ? item['frametrail:events'] : {},
                    coded  = Object.keys(events).some(function(key) {
                        var code = String(events[key] || '').trim();
                        return code !== '' && !(key === 'onStart' && Serializer.isPauseSnippet(code));
                    });
                if (coded) { add('content', 'overlayEvents', 1); }
            });

            items.concat(annotationsOf(entry.bundle).filter(isObject)).forEach(function(item) {
                if (item['frametrail:type'] === 'CodeSnippet') { return; }
                var body = Array.isArray(item.body) ? item.body[0] : item.body;
                if (!isObject(body)) { return; }
                if (body['frametrail:type'] === 'html') { add('content', 'htmlItems', 1); return; }
                var active = false;
                strings([body['frametrail:attributes'], body.value, body['frametrail:name'], body['frametrail:licenseAttribution']], function(text) {
                    if (!active && isActive(text)) { active = true; }
                });
                if (active) { add('content', 'activeText', 1); }
            });

            var layout = (isObject(hypervideo.config) && isObject(hypervideo.config.layoutArea)) ? hypervideo.config.layoutArea : {};
            Object.keys(layout).forEach(function(area) {
                list(layout[area]).filter(isObject).forEach(function(contentView) {
                    if (String(contentView.onClickContentItem || '').trim() !== '') { add('content', 'viewClickCode', 1); }
                    if (contentView.type === 'CustomHTML' && String(contentView.html || '').trim() !== '') { add('content', 'customHTML', 1); }
                });
            });

            countLinks(hypervideo);
            countLinks(annotationsOf(entry.bundle));

            total.hypervideos[entry.id] = own;

        });

        countLinks(resourcesOf(bundle));

        return total;

    }

    function isRelativePath(value) {
        return typeof value === 'string' && value !== '' && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(value);
    }

    /**
     * I list the media files a bundle refers to: files, the paths relative to resources/ (those a zip or folder may
     * carry; only names that end like a media file), and urls, the files it names by address that could be copied
     * (pictures, video, audio and PDF files; never streams).
     *
     *     { files: [path], urls: [{ url, type }] }
     *
     * @method mediaOf
     * @param {Object} bundle
     * @return {Object}
     */
    function mediaOf(bundle) {

        var files = [],
            urls  = [];

        try {
            // A hypervideo bundle that names no id of its own is written as hypervideo 1.
            var folder = Serializer.writeBundle(bundle, 'folder', { id: (bundle.id != null && bundle.id !== '') ? undefined : '1' });
            files = Serializer.mediaPaths(folder).filter(function(path) {
                return MEDIA_EXTENSION.test(path) && path.indexOf('/') < 0;
            });
        } catch (e) {
            // A bundle that cannot be written as a folder names no files I would copy.
            files = [];
        }

        function add(value, type) {
            var url = (typeof value === 'string' && !isRelativePath(value)) ? absoluteURL(value) : null;
            if (!url || /\.m3u8(?:$|[?#])/i.test(url)) { return; }
            if (!urls.some(function(entry) { return entry.url === url; })) { urls.push({ url: url, type: type }); }
        }

        function addItem(item) {
            var body = isObject(item) ? (Array.isArray(item.body) ? item.body[0] : item.body) : null;
            if (!isObject(body)) { return; }
            var type = body['frametrail:type'];
            if (FILE_TYPES.indexOf(type) >= 0) { add(body[Serializer.RESOURCE_TYPES[type].src], type); }
        }

        var resources = resourcesOf(bundle);
        Object.keys(resources).forEach(function(id) {
            var resource = resources[id];
            if (isObject(resource) && FILE_TYPES.indexOf(resource.type) >= 0) { add(resource.src, resource.type); }
        });

        hypervideosOf(bundle).forEach(function(entry) {
            var hypervideo = isObject(entry.bundle.hypervideo) ? entry.bundle.hypervideo : {};
            list(hypervideo.clips).forEach(function(clip) { if (isObject(clip)) { add(clip.src, 'video'); } });
            list(hypervideo.contents).forEach(addItem);
            annotationsOf(entry.bundle).forEach(addItem);
        });

        return { files: files, urls: urls };

    }

    /**
     * I check, before anything is written, what would make an import fail part-way or be refused:
     *
     *     { blocking: [{ kind, … }], subtitles: { hypervideoId: [languages to leave out] }, notes: [{ kind, … }] }
     *
     * blocking: "datapath" (the address the bundle's relative media paths resolve against is none a browser can
     * load from). subtitles: those that are no valid WebVTT, or whose language is no name a file can have; the import
     * leaves them out (notes say so), as a server would refuse the whole hypervideo for them.
     *
     * @method preflight
     * @param {Object} bundle
     * @param {Object} [target] { datapath, base }  base: what a relative datapath resolves against
     * @return {Object}
     */
    function preflight(bundle, target) {

        target = target || {};

        var result = { blocking: [], subtitles: {}, notes: [] };

        if (target.datapath) {
            var resolved = null, page = null;
            try { resolved = new URL('resources/x', new URL(target.datapath, target.base || undefined)); } catch (e) { resolved = null; }
            try { page = target.base ? new URL(target.base) : null; } catch (e) { page = null; }
            // Files on a disk load only into a page opened from a disk
            var usable = resolved && (['http:', 'https:'].indexOf(resolved.protocol) >= 0 || (resolved.protocol === 'file:' && !!page && page.protocol === 'file:'));
            if (!usable) {
                result.blocking.push({ kind: 'datapath', datapath: target.datapath });
            }
        }

        hypervideosOf(bundle).forEach(function(entry) {
            var texts = isObject(entry.bundle.subtitles) ? entry.bundle.subtitles : {};
            Object.keys(texts).forEach(function(language) {
                var invalid = !LANGUAGE.test(language) || typeof texts[language] !== 'string' || (Lint && Lint.checkVTT(texts[language]).length > 0);
                if (invalid) {
                    (result.subtitles[entry.id] = result.subtitles[entry.id] || []).push(language);
                    result.notes.push({ kind: 'subtitles', hypervideo: entry.id, language: language });
                }
            });
        });

        return result;

    }


    return {

        LIMITS:             LIMITS,

        fromText:           fromText,
        fromFolder:         fromFolder,
        folderRoot:         folderRoot,
        isFolderFile:       isFolderFile,
        zipEntries:         zipEntries,
        zipData:            zipData,

        readIIIF:           readIIIF,
        resolvePending:     resolvePending,
        readPieces:         readPieces,
        links:              links,
        discover:           discover,
        loadRemoteFolder:   loadRemoteFolder,
        dataFolderOf:       dataFolderOf,

        completeAnnotation: completeAnnotation,
        buildHypervideo:    buildHypervideo,
        projectOf:          projectOf,
        defaultLayout:      defaultLayout,
        emptyHypervideo:    emptyHypervideo,

        hypervideosOf:      hypervideosOf,
        resourcesOf:        resourcesOf,
        annotationsOf:      annotationsOf,
        inventory:          inventory,
        mediaOf:            mediaOf,
        preflight:          preflight

    };

});
