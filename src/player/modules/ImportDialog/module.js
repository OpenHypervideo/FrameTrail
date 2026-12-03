/**
 * @module Player
 */


/**
 * I am the ImportDialog. I bring hypervideos into this instance:
 *
 * * from a file: a page in the portable HTML format, or one FrameTrail exported before that format; a bundle as JSON,
 *   or a hypervideo.json exported before bundles; a zip of a _data folder (Export's ZIP Archive, with or without
 *   media files); a saved web page or a IIIF manifest;
 * * from a folder: a _data folder, or a folder that holds one, with the media files in its resources/;
 * * from a web address, at which FrameTrailImport looks for FrameTrail data (discover).
 *
 * Files, folders and addresses can be dropped onto the dialog. Nothing that is read is ever run.
 *
 * After a source was read, the dialog shows what it holds before anything is written: the hypervideos (of a project,
 * which of them), the code in them, and, apart from the rest and off until switched on, what would change this
 * project itself (its overview map, its playback settings, its global CSS).
 *
 * Every hypervideo gets a new id and belongs to the importing user. Resource ids are remapped (resources already here
 * are reused), media files a zip or folder carries are copied (not into a project file, which holds no media files),
 * all other media stay where they are, unless "Copy media files" is on. Other users' annotations go into the
 * importing user's own annotation file, each keeping its creator. The code of a hypervideo (global events, code
 * snippets, its CSS) is only imported when the user asks for it; code that is part of the content (overlay events,
 * Custom HTML views, HTML items) comes with the content and is listed.
 *
 * I write through the active storage: the server's actions, or the local folder or project file. In memory (download
 * and static mode) there is nowhere to import to.
 *
 * @class ImportDialog
 * @static
 */

FrameTrail.defineModule('ImportDialog', function(FrameTrail){

    var labels     = FrameTrail.module('Localization').labels,
        Serializer = window.FrameTrailSerializer,
        Import     = window.FrameTrailImport,
        Markup     = window.FrameTrailMarkup,
        validator  = null;

    // Resource types whose src is a file in resources/ when it is not a URL.
    var FILE_TYPES = ['image', 'video', 'audio', 'pdf'];

    // The type a media file is sent with, by its name: a file read from a zip or a folder says none.
    var MIME_TYPES = {
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
        mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg',
        mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', pdf: 'application/pdf'
    };

    // What a request says it wants. Plain values, so that a browser asks another site without asking first.
    var ACCEPT = {
        data: 'application/ld+json, application/json;q=0.9, text/html;q=0.8, */*;q=0.5',
        page: 'text/html, */*;q=0.5',
        vtt:  'text/vtt, text/plain;q=0.8, */*;q=0.5'
    };

    var FETCH_TIMEOUT   = 20000,
        UNPACK_LIMIT    = 1536 * 1024 * 1024,   // a packed media file of a zip is unpacked in memory
        DETAILS_AT_ONCE = 8;                    // hypervideos of another instance whose annotations are read for the list


    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    function clone(value) {
        return (value === undefined) ? undefined : JSON.parse(JSON.stringify(value));
    }

    function has(object, key) {
        return Object.prototype.hasOwnProperty.call(object, key);
    }

    function esc(text) {
        return Markup.escapeText(text);
    }

    // A label with its %s filled in order. As text, never as a replacement pattern: "$&" in a name stays "$&".
    function label(key) {
        var text   = labels[key] || key,
            values = Array.prototype.slice.call(arguments, 1);
        values.forEach(function(value) {
            if (value !== undefined) { text = text.replace('%s', function() { return String(value); }); }
        });
        return text;
    }

    // An error the dialog has words for.
    function problem(reason, extra) {
        var error = new Error(reason);
        error.reason = reason;
        Object.keys(extra || {}).forEach(function(key) { error[key] = extra[key]; });
        return error;
    }

    // A path relative to resources/: not a URL, not absolute, not empty.
    function isRelativePath(value) {
        return typeof value === 'string' && value !== '' && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(value);
    }

    function isWebAddress(value) {
        try {
            var url = new URL(String(value).trim());
            return url.protocol === 'http:' || url.protocol === 'https:';
        } catch (e) {
            return false;
        }
    }

    function extensionOf(name) {
        return (/\.([A-Za-z0-9]+)(?:$|[?#])/.exec(String(name)) || ['', ''])[1].toLowerCase();
    }

    function storageMode() {
        return FrameTrail.getState('storageMode');
    }

    // A local folder or a project file, written through the adapter.
    function isLocal() {
        return FrameTrail.module('StorageManager').isLocal();
    }

    function isAdmin() {
        return isLocal() || FrameTrail.module('UserManagement').userRole === 'admin';
    }

    function serverPost(params) {
        var body = (params instanceof FormData) ? params : new URLSearchParams(params);
        return FrameTrail.module('StorageManager').serverPost(body).then(function(data) {
            if (!data || data.code !== 0) {
                var error = new Error((data && data.string) || ('Server error ' + (data ? data.code : '')));
                error.reason = data && data.reason;
                if (data) { error.code = data.code; error.remoteStatus = data.remoteStatus; error.caBundle = !!data.caBundle; }
                throw error;
            }
            return data;
        });
    }

    function readerLabels() {
        return { annotations: labels['GenericAnnotationCollection'], transcript: labels['GenericTextTranscript'] };
    }


    /* ------------------------------------------------------------------ */
    /*  Fetching                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * I make the function FrameTrailImport fetches with: the browser asks first (without cookies, without saying where
     * it comes from); what the browser may not read (another site that does not allow it) is fetched by this
     * instance's server, when there is one. Each address is asked once.
     *
     * state.blocked tells afterwards that an address could not be read only because of the browser's rules,
     * state.limited that the server answered "too many requests", state.serverError what the server answered when it
     * could not read the first address it was asked for (dns, tls, timeout, http, refused), state.firstResponse the
     * first answer (that of the address typed).
     *
     * @method makeFetcher
     * @param {Object} state
     * @return {Function} (url, { accept }) → Promise of { status, url, contentType, text }
     */
    function makeFetcher(state) {

        var asked = {};

        function throughBrowser(url, accept) {

            var controller = new AbortController(),
                timer      = window.setTimeout(function() { controller.abort(); }, FETCH_TIMEOUT);

            return fetch(url, {
                credentials:    'omit',
                referrerPolicy: 'no-referrer',
                redirect:       'follow',
                headers:        { 'Accept': ACCEPT[accept] || ACCEPT.data },
                signal:         controller.signal
            }).then(function(response) {

                var contentType = response.headers.get('Content-Type') || '',
                    charset     = (/charset=([^;]+)/i.exec(contentType) || [])[1],
                    reader      = response.body.getReader(),
                    chunks      = [],
                    total       = 0,
                    decoder;

                try { decoder = new TextDecoder(charset ? charset.trim().replace(/^"|"$/g, '') : 'utf-8'); } catch (e) { decoder = new TextDecoder(); }

                function next() {
                    return reader.read().then(function(part) {
                        if (part.done) { return; }
                        total += part.value.length;
                        if (total > Import.LIMITS.textFile) { controller.abort(); throw problem('tooLarge'); }
                        chunks.push(decoder.decode(part.value, { stream: true }));
                        return next();
                    });
                }

                return next().then(function() {
                    chunks.push(decoder.decode());
                    return { status: response.status, url: response.url || url, contentType: contentType, text: chunks.join('') };
                });

            }).finally(function() { window.clearTimeout(timer); });

        }

        function throughServer(url, accept) {
            return serverPost({ a: 'importFetch', url: url, accept: accept || 'data' }).then(function(data) {
                return { status: data.status, url: data.url || url, contentType: data.contentType || '', text: data.text };
            }, function(error) {
                if (error.reason === 'rateLimited') { state.limited = true; }
                // The first address asked is the one typed: why the server could not read it is what to say.
                if (!state.serverError) { state.serverError = error; }
                throw error;
            });
        }

        return function(url, options) {

            var accept = (options && options.accept) || 'data',
                key    = accept + ' ' + url;

            if (!asked[key]) {
                asked[key] = throughBrowser(url, accept).catch(function(error) {
                    if (error && error.reason === 'tooLarge') { throw error; }
                    // The browser was not allowed to read it, or did not reach it.
                    if (storageMode() === 'server') { return throughServer(url, accept); }
                    state.blocked = true;
                    throw error;
                }).then(function(response) {
                    // The first answer is that of the address typed (an error status says why there is nothing).
                    if (!state.firstResponse) { state.firstResponse = response; }
                    return response;
                });
            }

            return asked[key];

        };

    }


    /* ------------------------------------------------------------------ */
    /*  Reading a source                                                  */
    /* ------------------------------------------------------------------ */

    /*
     * A source is what an import starts from:
     *
     *     { bundle, datapath, media, kind, name, notes, dropped, remote }
     *
     * datapath is the address the bundle's relative media paths resolve against (or null); media are the files a zip
     * or a folder carries in resources/, by name: { size, blob() → Promise of a Blob }, read only when copied.
     */

    function sourceOf(found, extra) {
        return Object.assign({
            bundle:   found.bundle,
            datapath: found.datapath || null,
            media:    {},
            kind:     found.kind,
            name:     '',
            notes:    found.notes || [],
            dropped:  found.dropped || 0,
            remote:   found.remote || null
        }, extra || {});
    }

    function limitedText(file) {
        if (file.size > Import.LIMITS.textFile) { return Promise.reject(problem('tooLarge')); }
        return file.text();
    }

    function isZip(file) {
        if (/\.zip$/i.test(file.name || '')) { return Promise.resolve(true); }
        return file.slice(0, 4).arrayBuffer().then(function(buffer) {
            var bytes = new Uint8Array(buffer);
            return bytes.length === 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
        });
    }

    /**
     * I read a file into a source: a zip of a _data folder, or a text that FrameTrailImport knows (a bundle, a page in
     * the portable format, an earlier export, a IIIF manifest, a saved page with annotations and a video).
     *
     * @method readFile
     * @param {File} file
     * @param {Object} [state] of the fetcher (see makeFetcher)
     * @return {Promise} a source
     */
    function readFile(file, state) {

        return isZip(file).then(function(zip) {

            if (zip) { return readZip(file, state); }

            return limitedText(file).then(function(text) {
                return Import.discover(null, makeFetcher(state || {}), {
                    text: text, labels: readerLabels(), language: FrameTrail.module('Localization').language
                });
            }).then(function(found) {
                return sourceOf(found, { name: file.name || '' });
            });

        });

    }

    // The bytes of a zip entry, unpacked: never more than the directory says they are.
    function unpack(file, read, entry, limit) {
        if (entry.encrypted || (entry.method !== 0 && entry.method !== 8)) { return Promise.reject(problem('zip')); }
        if (entry.size > limit) { return Promise.reject(problem('tooLarge')); }
        return Import.zipData(read, entry).then(function(where) {
            var slice = file.slice(where.start, where.end);
            if (entry.method === 0) { return slice; }
            return slice.arrayBuffer().then(function(buffer) {
                return new Blob([fflate.inflateSync(new Uint8Array(buffer), { out: new Uint8Array(entry.size) })]);
            });
        });
    }

    /**
     * I read a zip of a _data folder: Export's ZIP Archive has the folder at the top, an archive made by hand may have
     * it anywhere. Only the directory and the text files (JSON, WebVTT, CSS) are read; the media files stay in the
     * archive until they are copied.
     *
     * @method readZip
     * @param {File} file
     * @param {Object} [state]
     * @return {Promise} a source
     */
    function readZip(file, state) {

        function read(start, end) {
            return file.slice(start, end).arrayBuffer().then(function(buffer) { return new Uint8Array(buffer); });
        }

        return Import.zipEntries(read, file.size).then(function(entries) {

            var place = Import.folderRoot(entries.map(function(entry) { return entry.name; }));

            if (!place) {
                // An archive of an exported page or bundle.
                var single = entries.filter(function(entry) { return /\.(html?|json)$/i.test(entry.name) && !/(^|\/)\./.test(entry.name); })
                                    .sort(function(a, b) { return a.name.length - b.name.length; })[0];
                if (!single) { throw problem('noData'); }
                return unpack(file, read, single, Import.LIMITS.textFile).then(function(blob) {
                    return readFile(new File([blob], single.name.replace(/^.*\//, '')), state);
                });
            }

            var texts = {},
                media = {},
                total = 0;

            return entries.reduce(function(chain, entry) {
                return chain.then(function() {

                    if (entry.name.indexOf(place.root) !== 0) { return; }
                    var rel = entry.name.slice(place.root.length);
                    if (!Import.isFolderFile(rel)) { return; }

                    if (/\.(json|vtt|css)$/.test(rel)) {
                        total += entry.size;
                        if (total > Import.LIMITS.totalText) { throw problem('tooLarge'); }
                        return unpack(file, read, entry, Import.LIMITS.textFile).then(function(blob) {
                            return blob.text();
                        }).then(function(text) {
                            texts[entry.name] = text;
                        });
                    }

                    texts[entry.name] = true;
                    if (/^resources\/[^\/]+$/.test(rel)) {
                        media[rel.slice('resources/'.length)] = { size: entry.size, blob: function() { return unpack(file, read, entry, UNPACK_LIMIT); } };
                    }

                });
            }, Promise.resolve()).then(function() {
                var folder = Import.fromFolder(texts);
                return sourceOf({ bundle: folder.bundle, kind: 'zip' }, { name: file.name || '', media: media });
            });

        });

    }

    /**
     * I read a folder, given as its files with their paths: [{ path, file }]. A _data folder, or a folder that holds
     * one; without one, the first file among them that is an export (a page, a bundle, a zip).
     *
     * @method readFolder
     * @param {Array} list
     * @param {Object} [state]
     * @return {Promise} a source
     */
    function readFolder(list, state) {

        if (list.length > Import.LIMITS.entries) { return Promise.reject(problem('tooMany')); }

        var place = Import.folderRoot(list.map(function(entry) { return entry.path; }));

        if (!place) {
            var single = list.filter(function(entry) { return /\.(html?|json|zip)$/i.test(entry.path) && !/(^|\/)\./.test(entry.path); })
                             .sort(function(a, b) { return a.path.split('/').length - b.path.split('/').length || a.path.length - b.path.length; })[0];
            if (!single) { return Promise.reject(problem('noData')); }
            return readFile(single.file, state);
        }

        var texts = {},
            media = {},
            total = 0;

        return list.reduce(function(chain, entry) {
            return chain.then(function() {

                if (entry.path.indexOf(place.root) !== 0) { return; }
                var rel = entry.path.slice(place.root.length);
                if (!Import.isFolderFile(rel)) { return; }

                if (/\.(json|vtt|css)$/.test(rel)) {
                    total += entry.file.size;
                    if (total > Import.LIMITS.totalText) { throw problem('tooLarge'); }
                    return limitedText(entry.file).then(function(text) { texts[entry.path] = text; });
                }

                texts[entry.path] = true;
                if (/^resources\/[^\/]+$/.test(rel)) {
                    media[rel.slice('resources/'.length)] = { size: entry.file.size, blob: function() { return Promise.resolve(entry.file); } };
                }

            });
        }, Promise.resolve()).then(function() {
            var folder = Import.fromFolder(texts),
                // The folder that was dropped or chosen, not the _data folder somewhere in it.
                name   = list[0].path.split('/')[0] || place.root.replace(/\/$/, '').replace(/^.*\//, '');
            return sourceOf({ bundle: folder.bundle, kind: 'folder' }, { name: name, media: media });
        });

    }

    // The files below some dropped entries (FileSystemEntry), with their paths. Folders whose name starts with a dot
    // are not opened.
    function filesOfEntries(entries) {

        var list = [];

        function fileOf(entry) {
            return new Promise(function(resolve, reject) { entry.file(resolve, reject); });
        }

        // readEntries() gives a part of a folder at a time: asked until it gives nothing more.
        function children(directory) {
            var reader = directory.createReader(),
                all    = [];
            return new Promise(function(resolve, reject) {
                (function more() {
                    reader.readEntries(function(part) {
                        if (!part.length) { resolve(all); return; }
                        all = all.concat(Array.prototype.slice.call(part));
                        more();
                    }, reject);
                })();
            });
        }

        function walk(entry, path) {
            if (list.length > Import.LIMITS.entries) { return Promise.reject(problem('tooMany')); }
            if (entry.isFile) {
                return fileOf(entry).then(function(file) { list.push({ path: path, file: file }); });
            }
            if (!entry.isDirectory || entry.name.charAt(0) === '.') { return Promise.resolve(); }
            return children(entry).then(function(inside) {
                return inside.reduce(function(chain, child) {
                    return chain.then(function() { return walk(child, path + '/' + child.name); });
                }, Promise.resolve());
            });
        }

        return entries.reduce(function(chain, entry) {
            return chain.then(function() { return walk(entry, entry.name); });
        }, Promise.resolve()).then(function() { return list; });

    }

    /**
     * I read what was dropped: one file, or a folder (or several files and folders, read as one folder).
     *
     * @method readDropped
     * @param {Array} entries  the FileSystemEntry of each dropped item
     * @param {Array} files    the dropped items a browser gives no entry for
     * @param {Object} [state]
     * @return {Promise} a source
     */
    function readDropped(entries, files, state) {

        if (!entries.length) {
            if (files.length === 1) { return readFile(files[0], state); }
            return readFolder(files.map(function(file) { return { path: file.name, file: file }; }), state);
        }

        return filesOfEntries(entries).then(function(list) {
            list = list.concat(files.map(function(file) { return { path: file.name, file: file }; }));
            if (list.length === 1 && entries.length === 1 && entries[0].isFile) { return readFile(list[0].file, state); }
            return readFolder(list, state);
        });

    }

    /**
     * I look for FrameTrail data at a web address.
     *
     * @method readAddress
     * @param {String} url
     * @param {Object} [state]
     * @return {Promise} a source
     */
    function readAddress(url, state) {

        state = state || {};
        url   = String(url).trim();

        if (!isWebAddress(url)) { return Promise.reject(problem('invalidURL')); }

        // A zip archive is no text: the browser fetches it as a file, where the other site lets it.
        if (/\.zip(?:$|[?#])/i.test(url)) {
            return fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function(response) {
                if (!response.ok) { throw problem('unreachable'); }
                return response.blob();
            }).then(function(blob) {
                return readZip(new File([blob], url.replace(/[?#].*$/, '').replace(/^.*\//, '')), state);
            }, function(error) {
                throw (error && error.reason) ? error : problem('zipAddress');
            });
        }

        var fetcher = makeFetcher(state),
            options = { labels: readerLabels(), language: FrameTrail.module('Localization').language, details: false };

        return Import.discover(url, fetcher, options).then(function(found) {

            var source = sourceOf(found, { name: url, fetcher: fetcher });

            // Of another instance, only the hypervideos are known so far. For a few, their annotations are read at
            // once, so that the list can say how many there are; for many, when they are imported.
            if (found.remote && !found.remote.details && found.remote.loaded.length <= DETAILS_AT_ONCE) {
                return loadDetails(source, found.remote.loaded);
            }
            return source;

        });

    }

    // The annotations and subtitles of some hypervideos of another instance, added to the source.
    function loadDetails(source, ids) {
        var remote = source.remote;
        return Import.loadRemoteFolder(remote.datapath, source.fetcher, { files: remote.files, ids: ids, details: true }).then(function(loaded) {
            source.remote = loaded;
            source.bundle = loaded.bundle;
            return source;
        });
    }

    // [{ path, message }] of the bundle against its schema.
    function validate(bundle) {
        if (!validator) { validator = window.FrameTrailSchema.create(window.FrameTrailSchemas); }
        if (!isObject(bundle) || (bundle.bundle !== 'hypervideo' && bundle.bundle !== 'project')) {
            return [{ path: '/bundle', message: 'must be "hypervideo" or "project"' }];
        }
        return validator.validate(bundle.bundle + '-bundle.schema.json', bundle);
    }

    // Some, not all, of another instance's hypervideos are read.
    function isPartial(source) {
        return !!(source && source.remote && source.remote.loaded && source.remote.ids && source.remote.loaded.length < source.remote.ids.length);
    }

    /**
     * A bundle reduced to some of its hypervideos (of a project), with only the resources those use.
     * All of them chosen is the whole project, library included, unless the bundle is only a part of
     * the project (narrow: some hypervideos of another instance read): then its library is that of
     * all the instance's hypervideos, and only what the chosen ones use comes along.
     */
    function selectedBundle(bundle, ids, narrow) {

        if (bundle.bundle !== 'project' || (!ids && !narrow)) { return bundle; }

        var all = Object.keys(bundle.hypervideos || {});
        ids = ids || all;
        if (!narrow && all.every(function(id) { return ids.indexOf(id) >= 0; })) { return bundle; }

        var result = Object.assign({}, bundle, { hypervideos: {}, hypervideosIndex: clone(bundle.hypervideosIndex) || {} }),
            used   = [];

        result.hypervideosIndex.hypervideos = {};
        all.forEach(function(id) {
            if (ids.indexOf(id) < 0) { return; }
            result.hypervideos[id] = bundle.hypervideos[id];
            result.hypervideosIndex.hypervideos[id] = (bundle.hypervideosIndex && bundle.hypervideosIndex.hypervideos && bundle.hypervideosIndex.hypervideos[id]) || ('./' + id);
            Serializer.usedResourceIds(bundle.hypervideos[id]).forEach(function(resourceId) {
                if (used.indexOf(resourceId) < 0) { used.push(resourceId); }
            });
        });

        if (isObject(bundle.resources) && isObject(bundle.resources.resources)) {
            // Also the resources whose file an item names without naming the resource (items keep a copy of what they show).
            // Named by the chosen hypervideos alone: with the library still in it, the library would name every file.
            result.resources = Object.assign({}, bundle.resources, { resources: {} });
            var media = Import.mediaOf(result),
                named = media.files.concat(media.urls.map(function(entry) { return entry.url; }));
            Object.keys(bundle.resources.resources).forEach(function(resourceId) {
                var resource = bundle.resources.resources[resourceId];
                if (used.indexOf(resourceId) >= 0 || (isObject(resource) && (named.indexOf(resource.src) >= 0 || named.indexOf(resource.thumb) >= 0))) {
                    result.resources.resources[resourceId] = resource;
                }
            });
        }

        return result;

    }


    /* ------------------------------------------------------------------ */
    /*  Rewriting                                                         */
    /* ------------------------------------------------------------------ */

    // A media path in its new form: the file copied here, or the file at the source.
    function mapPath(ctx, value) {
        if (typeof value !== 'string' || value === '') { return value; }
        if (has(ctx.paths, value)) { return ctx.paths[value]; }
        if (!isRelativePath(value)) { return value; }
        if (ctx.datapath) { return new URL('resources/' + value, ctx.datapath).href; }
        if (ctx.unresolved.indexOf(value) < 0) { ctx.unresolved.push(value); }
        return value;
    }

    // Where a media file of the source can be fetched from, or null.
    function addressOf(ctx, value) {
        if (typeof value !== 'string' || value === '') { return null; }
        if (!isRelativePath(value)) { return isWebAddress(value) ? value : null; }
        return ctx.datapath ? new URL('resources/' + value, ctx.datapath).href : null;
    }

    // A resource id in its new form: the same JavaScript type, or undefined.
    function mapResourceID(ctx, value) {
        var mapped = ctx.resources[String(value)];
        if (!mapped) { return undefined; }
        return (typeof value === 'number') ? Number(mapped.id) : String(mapped.id);
    }

    // An item names the video it is on in target.source; relative, that is a file in resources/ too.
    function rewriteItem(ctx, item) {
        if (!isObject(item)) { return; }
        rewriteBody(ctx, item.body);
        if (isObject(item.target) && typeof item.target.source === 'string') { item.target.source = mapPath(ctx, item.target.source); }
    }

    function rewriteBody(ctx, body) {
        if (!isObject(body)) { return; }
        var type = body['frametrail:type'];
        if (body['frametrail:resourceId'] != null && body['frametrail:resourceId'] !== '') {
            var resourceID = mapResourceID(ctx, body['frametrail:resourceId']);
            if (resourceID === undefined) { delete body['frametrail:resourceId']; }
            else { body['frametrail:resourceId'] = resourceID; }
        }
        if (FILE_TYPES.indexOf(type) >= 0) {
            var field = Serializer.RESOURCE_TYPES[type].src;
            if (typeof body[field] === 'string') { body[field] = mapPath(ctx, body[field]); }
        }
        if (typeof body['frametrail:thumb'] === 'string') { body['frametrail:thumb'] = mapPath(ctx, body['frametrail:thumb']); }
    }

    // Items (overlays, annotations) whose actions jump to another hypervideo of the import:
    // a hotspot's, a quiz answer's, a quiz's onAnswered (Serializer.actionHolders).
    function remapJumps(items, ids) {
        var changed = false;
        (items || []).forEach(function(item) {
            var body = item ? (Array.isArray(item.body) ? item.body[0] : item.body) : null;
            Serializer.actionHolders(isObject(body) ? body['frametrail:attributes'] : null).forEach(function(holder) {
                if (holder.action === 'jumpToHypervideo' && holder.actionTarget != null && has(ids, String(holder.actionTarget))) {
                    holder.actionTarget = String(ids[String(holder.actionTarget)]);
                    changed = true;
                }
            });
        });
        return changed;
    }

    /**
     * A hypervideo ready to be written here: owned by the importing user, resources and media paths rewritten, its
     * code removed unless asked for, subtitles reduced to those with a valid text, as <lang>.vtt.
     *
     *     { hypervideo, subtitles: { lang: text }, annotations: [] }
     */
    function prepare(ctx, hypervideoBundle, sourceID) {

        var hypervideo = clone(hypervideoBundle.hypervideo),
            texts      = hypervideoBundle.subtitles || {},
            left       = ctx.leftOut[sourceID] || [],
            subtitles  = {},
            user       = FrameTrail.module('UserManagement');

        hypervideo.meta = hypervideo.meta || {};
        // A server takes no name shorter than three characters.
        if (String(hypervideo.meta.name || '').trim().length < 3) {
            hypervideo.meta.name = (String(hypervideo.meta.name || '').trim() + ' ' + labels['ImportUntitled']).trim();
        }
        hypervideo.meta.creator     = FrameTrail.getState('username') || user.userID;
        hypervideo.meta.creatorId   = String(user.userID);
        hypervideo.meta.lastchanged = Date.now();
        if (typeof hypervideo.meta.thumb === 'string') { hypervideo.meta.thumb = mapPath(ctx, hypervideo.meta.thumb); }
        if (typeof hypervideo.meta.posterFrame === 'string') { hypervideo.meta.posterFrame = mapPath(ctx, hypervideo.meta.posterFrame); }

        (hypervideo.clips || []).forEach(function(clip) {
            if (!isObject(clip)) { return; }
            if (clip.resourceId != null && clip.resourceId !== '') {
                var resourceID = mapResourceID(ctx, clip.resourceId);
                clip.resourceId = (resourceID === undefined) ? null : resourceID;
            }
            if (typeof clip.src === 'string') {
                // A video that was copied here is a resource of this instance now.
                var copied = ctx.copied[clip.src];
                clip.src = mapPath(ctx, clip.src);
                if (copied && (clip.resourceId == null || clip.resourceId === '')) {
                    clip.resourceId = String(copied.id);
                    if (!hypervideo.meta.thumb && copied.thumb) { hypervideo.meta.thumb = copied.thumb; }
                }
            }
        });

        hypervideo.contents = (hypervideo.contents || []).filter(function(item) {
            return ctx.code || !(item && item['frametrail:type'] === 'CodeSnippet');
        });
        hypervideo.contents.forEach(function(item) { rewriteItem(ctx, item); });

        if (!ctx.code) {
            if (isObject(hypervideo.globalEvents)) {
                Object.keys(hypervideo.globalEvents).forEach(function(key) { hypervideo.globalEvents[key] = ''; });
            }
            if (typeof hypervideo.customCSS === 'string') { hypervideo.customCSS = ''; }
        }

        hypervideo.subtitles = (hypervideo.subtitles || []).filter(function(entry) {
            return isObject(entry) && entry.srclang && typeof texts[entry.srclang] === 'string' && left.indexOf(entry.srclang) < 0;
        }).map(function(entry) {
            subtitles[entry.srclang] = texts[entry.srclang];
            return Object.assign({}, entry, { src: entry.srclang + '.vtt' });
        });

        var annotations = ctx.annotations ? clone(Import.annotationsOf(hypervideoBundle)) : [];
        annotations.forEach(function(annotation) { rewriteItem(ctx, annotation); });

        return { hypervideo: hypervideo, subtitles: subtitles, annotations: annotations, sourceID: sourceID };

    }


    /* ------------------------------------------------------------------ */
    /*  Media files                                                       */
    /* ------------------------------------------------------------------ */

    // A target resource matching a source one: the same file or URL.
    function resourceKey(resource) {
        if (!isObject(resource)) { return null; }
        if (resource.type === 'location') {
            var attributes = resource.attributes || {};
            return 'location:' + attributes.lat + ',' + (attributes.lon != null ? attributes.lon : attributes.lng);
        }
        if (!resource.src) { return null; }
        return resource.type + ':' + FrameTrail.module('RouteNavigation').getResourceURL(resource.src);
    }

    // A free file name in resources/ (local folder).
    function freeName(adapter, name) {
        return adapter.exists('resources/' + name).then(function(taken) {
            return taken ? Date.now() + '_' + name : name;
        });
    }

    // A name a file in resources/ can have, from a path or an address.
    function fileNameOf(value) {
        var name = String(value).replace(/[?#].*$/, '').replace(/^.*\//, '');
        try { name = decodeURIComponent(name); } catch (e) { /* as it is */ }
        return name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(-80);
    }

    // A blob as a data: URL (a thumbnail sent with an upload, as the add-resource dialog sends one).
    function dataURLOf(blob) {
        return new Promise(function(resolve) {
            var reader = new FileReader();
            reader.onload  = function() { resolve(reader.result); };
            reader.onerror = function() { resolve(null); };
            reader.readAsDataURL(blob);
        });
    }

    // The name of a resource made for a file no resource stands for: its file name without the extension and without
    // the "<user>_<second>_" FrameTrail puts before uploaded files ("1_1795430001_las-vegas.mp4" is "las-vegas").
    function resourceNameOf(value) {
        var name = fileNameOf(value).replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/^\d+_\d+_(thumb_)?/, '');
        return (name.length >= 3) ? name : fileNameOf(value);
    }

    /**
     * What "Copy media files" would copy: the media files of the bundle that are not carried by the source and can be
     * fetched from an address. [{ key, url, type }], key being the value the bundle names the file by.
     */
    function remoteMedia(ctx, bundle) {
        var media = Import.mediaOf(bundle),
            list  = [];
        media.files.forEach(function(path) {
            var url = addressOf(ctx, path);
            if (url && !ctx.media[path]) { list.push({ key: path, url: url, type: null }); }
        });
        media.urls.forEach(function(entry) {
            list.push({ key: entry.url, url: entry.url, type: entry.type });
        });
        return list;
    }

    /**
     * Media files into the local folder's resources/: those the source carries (a zip, a folder) and, when asked for,
     * those that can be fetched. Only files the bundle refers to, and only media files. One that cannot be copied
     * stays where it is, and is noted.
     */
    function copyMediaLocally(ctx, bundle) {

        var adapter = FrameTrail.module('StorageManager').getAdapter(),
            carried = Import.mediaOf(bundle).files.filter(function(name) { return ctx.media[name]; }),
            remote  = ctx.copy ? remoteMedia(ctx, bundle) : [],
            total   = carried.length + remote.length,
            done    = 0;

        function step() { ctx.progress('media', ++done, total); }

        return carried.reduce(function(chain, name) {
            return chain.then(function() {
                return freeName(adapter, name).then(function(target) {
                    return ctx.media[name].blob().then(function(blob) {
                        return adapter.writeFile('resources/' + target, blob);
                    }).then(function() {
                        ctx.paths[name] = target;
                    });
                }).catch(function() {
                    ctx.report.problems.push(label('ImportProblemCopy', name));
                }).then(step);
            });
        }, Promise.resolve()).then(function() {
            return remote.reduce(function(chain, entry) {
                return chain.then(function() {
                    var name = fileNameOf(entry.key);
                    if (!has(MIME_TYPES, extensionOf(name))) { ctx.report.problems.push(label('ImportProblemCopy', entry.url)); return step(); }
                    return fetch(entry.url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function(response) {
                        var type = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
                        if (!response.ok || !response.body || /^(text\/html|application\/xhtml)/.test(type)) { throw new Error('not a media file'); }
                        return freeName(adapter, name).then(function(target) {
                            return adapter.writeStream('resources/' + target, response.body).then(function() {
                                ctx.paths[entry.key] = target;
                            });
                        });
                    }).catch(function() {
                        ctx.report.problems.push(label('ImportProblemCopy', entry.url));
                    }).then(step);
                });
            }, Promise.resolve());
        });

    }

    // A media file fetched by the server into this instance's resources (fileImportFromUrl): the new resource.
    function copyToServer(ctx, entry, name, extra) {
        return serverPost(Object.assign({ a: 'fileImportFromUrl', url: entry.url, name: name || resourceNameOf(entry.key) }, extra || {})).then(function(data) {
            var created = data.response.resource;
            ctx.paths[entry.key] = created.src;
            ctx.copied[entry.key] = { id: String(data.response.resId), src: created.src, thumb: created.thumb };
            return data;
        });
    }

    /**
     * Media files the server copies that no resource of the import stands for (the video of a hypervideo found at an
     * address, a file only an item names). Each becomes a resource here.
     */
    function copyRemainingToServer(ctx, bundle) {
        var remaining = remoteMedia(ctx, bundle).filter(function(entry) { return !has(ctx.paths, entry.key); }),
            done      = 0;
        return remaining.reduce(function(chain, entry) {
            return chain.then(function() {
                return copyToServer(ctx, entry).then(function() {
                    ctx.report.resourcesCreated++;
                }, function(error) {
                    ctx.report.problems.push(label('ImportProblemCopy', entry.url) + ' ' + reasonText(error));
                }).then(function() { ctx.progress('media', ++done, remaining.length); });
            });
        }, Promise.resolve());
    }


    /* ------------------------------------------------------------------ */
    /*  Writing                                                           */
    /* ------------------------------------------------------------------ */

    /**
     * The resources of the import: reused where this instance has the same file or URL, created otherwise. Fills
     * ctx.resources (old id → { id, src, thumb }) and ctx.paths (old path → new path).
     */
    function importResources(ctx, source) {

        var Database = FrameTrail.module('Database'),
            existing = {},
            ids      = Object.keys(source).sort(function(a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); }),
            done     = 0;

        Object.keys(Database.resources || {}).forEach(function(id) {
            var key = resourceKey(Database.resources[id]);
            if (key && !existing[key]) { existing[key] = id; }
        });

        // The entry as it would be here: paths rewritten, owned by the importer.
        function entryOf(resource) {
            var entry = clone(resource);
            // Older PHP versions wrote empty attributes as []; a new entry gets {}.
            if (Array.isArray(entry.attributes) && !entry.attributes.length) { entry.attributes = {}; }
            if (FILE_TYPES.indexOf(entry.type) >= 0 && typeof entry.src === 'string') { entry.src = mapPath(ctx, entry.src); }
            if (typeof entry.thumb === 'string') { entry.thumb = mapPath(ctx, entry.thumb); }
            return entry;
        }

        function reuse(oldID, resource, entry) {
            var key = resourceKey(entry), id = key && existing[key];
            if (!id) { return false; }
            var target = Database.resources[id];
            ctx.resources[oldID] = { id: id, src: target.src, thumb: target.thumb };
            if (isRelativePath(resource.src)) { ctx.paths[resource.src] = target.src; }
            if (isRelativePath(resource.thumb) && target.thumb && !has(ctx.paths, resource.thumb)) { ctx.paths[resource.thumb] = target.thumb; }
            ctx.report.resourcesReused++;
            return true;
        }

        if (isLocal()) {

            var adapter = FrameTrail.module('StorageManager').getAdapter(),
                user    = FrameTrail.module('UserManagement');

            var reusedBefore = ctx.report.resourcesReused, createdBefore = ctx.report.resourcesCreated;

            // Read, changed and written in one step (updateJSON): taken again
            // from the start when another tab wrote the index meanwhile.
            return adapter.updateJSON('resources/_index.json', function(index) {
                ctx.report.resourcesReused  = reusedBefore;
                ctx.report.resourcesCreated = createdBefore;
                index = index || { 'resources-increment': 0, 'resources': {} };
                if (!isObject(index.resources) || Array.isArray(index.resources)) { index.resources = {}; }
                index['resources-increment'] = parseInt(index['resources-increment'], 10) || 0;
                ids.forEach(function(oldID) {
                    var resource = source[oldID], entry = entryOf(resource);
                    if (reuse(oldID, resource, entry)) { return; }
                    entry.creator   = FrameTrail.getState('username') || 'Local User';
                    entry.creatorId = String(user.userID || 'local');
                    entry.created   = Math.floor(Date.now() / 1000);
                    var id = String(++index['resources-increment']);
                    index.resources[id] = entry;
                    ctx.resources[oldID] = { id: id, src: entry.src, thumb: entry.thumb };
                    ctx.report.resourcesCreated++;
                });
                return index;
            });

        }

        // Server: one request per resource, in order.
        return ids.reduce(function(chain, oldID) {
            return chain.then(function() {

                var resource = source[oldID],
                    isFile   = FILE_TYPES.indexOf(resource.type) >= 0,
                    carried  = isFile && isRelativePath(resource.src) && ctx.media[resource.src],
                    address  = (isFile && ctx.copy && !carried) ? addressOf(ctx, resource.src) : null,
                    request;

                function fileCreated(data) {
                    var created = data.response.resource;
                    ctx.paths[resource.src] = created.src;
                    // A file that is both, src and thumb, stays the file. The thumbnail is the one the server made; where
                    // it made none (an SVG; a video without FFmpeg) a picture is its own and anything else keeps the
                    // thumbnail where it is — never a resource of its own (copyRemainingToServer copies what is unmapped).
                    if (isRelativePath(resource.thumb) && resource.thumb !== resource.src && !has(ctx.paths, resource.thumb)) {
                        var thumb = created.thumb || ((created.type === 'image') ? created.src : addressOf(ctx, resource.thumb));
                        if (thumb) { ctx.paths[resource.thumb] = thumb; }
                    }
                    return data;
                }

                if (carried) {
                    // A file the source carries is uploaded, as a new resource with its
                    // own name — unless this instance has a file of that name.
                    if (reuse(oldID, resource, resource)) { return; }
                    // Its thumbnail, when the source carries that too, goes along (the server makes one only for
                    // pictures and, with FFmpeg, videos).
                    var carriedThumb = (isRelativePath(resource.thumb) && resource.thumb !== resource.src && /^(png|jpe?g|gif|webp)$/.test(extensionOf(resource.thumb)))
                                     ? ctx.media[resource.thumb] : null;
                    request = Promise.all([carried.blob(), carriedThumb ? carriedThumb.blob().then(function(blob) { return dataURLOf(new Blob([blob], { type: MIME_TYPES[extensionOf(resource.thumb)] || 'image/png' })); }) : null]).then(function(parts) {
                        var form = new FormData();
                        form.append('a', 'fileUpload');
                        form.append('type', resource.type);
                        form.append('name', resource.name || resource.src);
                        form.append('description', resource.description || '');
                        form.append('file', new File([parts[0]], resource.src, { type: MIME_TYPES[extensionOf(resource.src)] || '' }));
                        if (parts[1]) { form.append('thumb', parts[1]); }
                        return serverPost(form);
                    }).then(fileCreated);
                } else if (address) {
                    // Copied by the server from where it is. What cannot be copied stays linked.
                    var linked = entryOf(resource);
                    if (reuse(oldID, resource, linked)) { return; }
                    request = copyToServer(ctx, { key: resource.src, url: address }, resource.name || resourceNameOf(resource.src), { description: resource.description || '' }).then(fileCreated, function(error) {
                        ctx.report.problems.push(label('ImportProblemCopy', address) + ' ' + reasonText(error));
                        return serverPost({ a: 'fileUpload', type: 'url', name: linked.name || linked.src, description: linked.description || '',
                                            attributes: JSON.stringify({ src: linked.src, type: linked.type, attributes: linked.attributes || {}, thumb: linked.thumb }) });
                    });
                } else {
                    var entry = entryOf(resource);
                    if (reuse(oldID, resource, entry)) { return; }
                    if (entry.type === 'location') {
                        // Its zoom, tile style, marker and controls go along
                        var attributes = entry.attributes || {},
                            params     = new URLSearchParams({ a: 'fileUpload', type: 'map', name: entry.name || 'Location', lat: attributes.lat, lon: (attributes.lon != null ? attributes.lon : attributes.lng),
                                                              attributes: JSON.stringify(attributes) });
                        (Array.isArray(attributes.boundingBox) ? attributes.boundingBox : []).forEach(function(value) { params.append('boundingBox[]', value); });
                        request = serverPost(params);
                    } else {
                        request = serverPost({ a: 'fileUpload', type: 'url', name: entry.name || entry.src, description: entry.description || '',
                                               attributes: JSON.stringify({ src: entry.src, type: entry.type, attributes: entry.attributes || {}, thumb: entry.thumb }) });
                    }
                }

                return request.then(function(data) {
                    var created = data.response.resource;
                    ctx.resources[oldID] = { id: String(data.response.resId), src: created.src, thumb: created.thumb };
                    ctx.report.resourcesCreated++;
                    if (resource.licenseType || resource.licenseAttribution) {
                        return serverPost({ a: 'fileUpdate', resourcesID: data.response.resId, name: created.name,
                                            licenseType: resource.licenseType || '', licenseAttribution: resource.licenseAttribution || '' }).catch(function() {});
                    }
                }, function(error) {
                    ctx.report.problems.push(label('ImportProblemResource', resource.name || oldID) + ' ' + reasonText(error));
                }).then(function() {
                    ctx.progress('resources', ++done, ids.length);
                });

            });
        }, Promise.resolve());

    }

    // The hypervideos, written here; fills ctx.ids (old id → new id).
    function writeHypervideos(ctx, prepared) {

        var user = FrameTrail.module('UserManagement'),
            done = 0;

        if (isLocal()) {

            var adapter = FrameTrail.module('StorageManager').getAdapter(),
                time    = Math.floor(Date.now() / 1000);

            var firstID = 0;

            // The ids first, reserved in one step (updateJSON): the counter
            // alone, so another tab adding a hypervideo meanwhile gets others.
            return adapter.updateJSON('hypervideos/_index.json', function(index) {
                index = index || { 'hypervideo-increment': 0, 'hypervideos': {} };
                if (!isObject(index.hypervideos) || Array.isArray(index.hypervideos)) { index.hypervideos = {}; }
                index['hypervideo-increment'] = parseInt(index['hypervideo-increment'], 10) || 0;
                firstID = index['hypervideo-increment'] + 1;
                index['hypervideo-increment'] += prepared.length;
                return index;
            }).then(function() {

                prepared.forEach(function(item, i) { ctx.ids[item.sourceID] = String(firstID + i); });
                prepared.forEach(function(item) { remapJumps(item.hypervideo.contents, ctx.ids); });

                // As a new hypervideo is made here (Sidebar), then the index last:
                // a hypervideo whose folder was not written is never listed.
                return prepared.reduce(function(chain, item) {
                    return chain.then(function() {
                        var dir = 'hypervideos/' + ctx.ids[item.sourceID] + '/';
                        return Promise.all([adapter.createDirectory(dir + 'annotations'), adapter.createDirectory(dir + 'subtitles')]).then(function() {
                            return Promise.all([
                                adapter.writeJSON(dir + 'hypervideo.json', item.hypervideo),
                                adapter.writeJSON(dir + 'annotations/_index.json', {
                                    'mainAnnotation': '1',
                                    'annotationfiles': { '1': { name: 'main', description: '', created: time, lastchanged: time, hidden: false,
                                                                 owner: FrameTrail.getState('username') || 'Local User', ownerId: String(user.userID || 'local') } }
                                }),
                                adapter.writeJSON(dir + 'annotations/1.json', [])
                            ].concat(Object.keys(item.subtitles).map(function(lang) {
                                return adapter.writeText(dir + 'subtitles/' + lang + '.vtt', item.subtitles[lang]);
                            })));
                        }).then(function() {
                            ctx.progress('hypervideos', ++done, prepared.length);
                        });
                    });
                }, Promise.resolve()).then(function() {
                    // Listed, in one step again (another tab's change of the index meanwhile is kept).
                    return adapter.updateJSON('hypervideos/_index.json', function(index) {
                        index = index || { 'hypervideo-increment': 0, 'hypervideos': {} };
                        if (!isObject(index.hypervideos) || Array.isArray(index.hypervideos)) { index.hypervideos = {}; }
                        prepared.forEach(function(item) {
                            var id = ctx.ids[item.sourceID];
                            index.hypervideos[id] = './' + id;
                        });
                        return index;
                    });
                });

            });

        }

        // Server: hypervideoAdd, with the subtitle files as uploads; the ids
        // are known only afterwards, so jumps between them are set second.
        return prepared.reduce(function(chain, item) {
            return chain.then(function() {
                var form = new FormData();
                form.append('a', 'hypervideoAdd');
                form.append('src', JSON.stringify(item.hypervideo, null, 4));
                Object.keys(item.subtitles).forEach(function(lang) {
                    form.append('subtitles[' + lang + ']', new Blob([item.subtitles[lang]], { type: 'text/vtt' }), lang + '.vtt');
                });
                return serverPost(form).then(function(data) {
                    ctx.ids[item.sourceID] = String(data.newHypervideoID);
                }, function(error) {
                    ctx.report.problems.push(label('ImportProblemHypervideo', (item.hypervideo.meta && item.hypervideo.meta.name) || item.sourceID) + ' ' + error.message);
                }).then(function() {
                    ctx.progress('hypervideos', ++done, prepared.length);
                });
            });
        }, Promise.resolve()).then(function() {
            return prepared.reduce(function(chain, item) {
                return chain.then(function() {
                    if (!ctx.ids[item.sourceID] || !remapJumps(item.hypervideo.contents, ctx.ids)) { return; }
                    return serverPost({ a: 'hypervideoChange', hypervideoID: ctx.ids[item.sourceID],
                                        src: JSON.stringify(item.hypervideo, null, 4), baseVersion: item.hypervideo.meta.lastchanged }).catch(function(error) {
                        ctx.report.problems.push(error.message);
                    });
                });
            }, Promise.resolve());
        });

    }

    // Everyone's annotations, in the importing user's file of each hypervideo.
    function writeAnnotations(ctx, prepared) {

        var userID      = FrameTrail.module('UserManagement').userID,
            name        = FrameTrail.getState('username'),
            description = name + '\'s annotations';

        return prepared.reduce(function(chain, item) {
            return chain.then(function() {

                var id = ctx.ids[item.sourceID];
                if (!id || !item.annotations.length) { return; }

                remapJumps(item.annotations, ctx.ids);

                if (isLocal()) {
                    var adapter = FrameTrail.module('StorageManager').getAdapter(),
                        dir     = 'hypervideos/' + id + '/annotations/',
                        now     = Math.floor(Date.now() / 1000);
                    return adapter.writeJSON(dir + userID + '.json', item.annotations).then(function() {
                        return adapter.readJSON(dir + '_index.json').catch(function() { return {}; });
                    }).then(function(index) {
                        return adapter.writeJSON(dir + '_index.json', Serializer.setAnnotationIndexEntry(index, userID, {
                            name: name, description: description, created: now, lastchanged: now,
                            hidden: false, owner: name, ownerId: String(userID)
                        }));
                    }).then(function() {
                        ctx.report.annotations += item.annotations.length;
                    });
                }

                return serverPost({ a: 'annotationfileSave', hypervideoID: id, action: 'saveAs', annotationfileID: userID,
                                    name: name, description: description, hidden: false,
                                    src: JSON.stringify(item.annotations, null, 4) }).then(function() {
                    ctx.report.annotations += item.annotations.length;
                }, function(error) {
                    ctx.report.problems.push(error.message);
                });

            });
        }, Promise.resolve());

    }

    // The tags of a bundle this instance has no definition for.
    function missingTags(tagdefinitions) {
        var TagModel = FrameTrail.module('TagModel');
        return Object.keys(isObject(tagdefinitions) ? tagdefinitions : {}).filter(function(tag) {
            return !TagModel.getTag(tag).known;
        });
    }

    // Tag definitions this instance does not have yet, under the ids the
    // imported items name: anyone who may import may add tags. The label is
    // read as here (a file with a label per language gives one); a tag's
    // group, scale, rank and colour come along.
    function importTags(ctx, tagdefinitions) {

        var TagModel = FrameTrail.module('TagModel'),
            language = FrameTrail.module('Localization').language;

        return missingTags(tagdefinitions).reduce(function(chain, tag) {
            return chain.then(function() {
                var text = Serializer.tagEntry(tagdefinitions[tag], tag, language);
                return TagModel.ensureTag(tag, text.label, text.description, Serializer.tagFields(tagdefinitions[tag]));
            }).catch(function(error) {
                ctx.report.problems.push((error && error.message) || String(error));
            });
        }, Promise.resolve());

    }

    // The viewer variables a bundle declares: a project's in its index, a hypervideo's own (those its items name).
    function variablesOf(bundle) {
        var declared = {};
        Import.hypervideosOf(bundle).forEach(function(entry) { Object.assign(declared, isObject(entry.bundle.variables) ? entry.bundle.variables : {}); });
        if (isObject(bundle.hypervideosIndex) && isObject(bundle.hypervideosIndex.variables)) { Object.assign(declared, bundle.hypervideosIndex.variables); }
        if (bundle.bundle !== 'project' && isObject(bundle.variables)) { Object.assign(declared, bundle.variables); }
        return declared;
    }

    // … split into those this instance does not declare, and those it does: { missing: [names], known: [names] }.
    function variableNames(declared) {
        var Variables = FrameTrail.module('Variables'),
            here      = Variables ? Variables.declared : {},
            names     = Object.keys(declared).filter(function(name) { return window.FrameTrailVariables.isName(name); });
        return {
            missing: names.filter(function(name) { return !Object.prototype.hasOwnProperty.call(here, name); }),
            known:   names.filter(function(name) { return Object.prototype.hasOwnProperty.call(here, name); })
        };
    }

    // The declarations of viewer variables this instance does not have yet, under the names the imported items'
    // conditions use: anyone who may import may declare variables. One this instance declares already is left as
    // it is (the imported items then follow it; the review says so).
    function importVariables(ctx, declared) {

        var Variables = FrameTrail.module('Variables');
        if (!Variables) { return Promise.resolve(); }

        return variableNames(declared).missing.reduce(function(chain, name) {
            return chain.then(function() {
                return Variables.declare(name, window.FrameTrailVariables.entryOf(declared[name], name));
            }).catch(function(error) {
                ctx.report.problems.push((error && error.message) || String(error));
            });
        }, Promise.resolve());

    }

    // The settings of a project bundle that differ from this instance's: [{ key, from, to }].
    function settingsChanges(bundle) {
        if (!isObject(bundle.config)) { return []; }
        var settings = Serializer.normalizeConfig(Object.assign({}, bundle.config)),
            current  = FrameTrail.module('Database').config || {};
        // Empty and missing are the same setting: the default
        var same = function(a, b) {
            var blank = function(value) { return value === undefined || value === null || value === ''; };
            return (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b);
        };
        return Serializer.PLAYBACK_CONFIG_KEYS.filter(function(key) {
            return settings[key] !== undefined && !same(settings[key], current[key]);
        }).map(function(key) {
            return { key: key, from: current[key], to: settings[key] };
        });
    }

    // The project's overview map, playback settings and global CSS, as chosen.
    function importProjectParts(ctx, bundle) {

        var Database = FrameTrail.module('Database'),
            tasks    = Promise.resolve();

        if (ctx.parts.map && bundle.hypervideosIndex && isObject(bundle.hypervideosIndex.overviewMap)) {
            tasks = tasks.then(function() {
                var map = clone(bundle.hypervideosIndex.overviewMap), markers = {};
                Object.keys(map.markers || {}).forEach(function(sourceID) {
                    if (ctx.ids[sourceID]) { markers[ctx.ids[sourceID]] = map.markers[sourceID]; }
                });
                map.markers = markers;
                if (typeof map.background === 'string') { map.background = mapPath(ctx, map.background); }
                map.lastchanged = Date.now();
                if (isLocal()) {
                    var adapter = FrameTrail.module('StorageManager').getAdapter();
                    return adapter.updateJSON('hypervideos/_index.json', function(index) {
                        index = index || { 'hypervideo-increment': 0, 'hypervideos': {} };
                        index.overviewMap = map;
                        return index;
                    });
                }
                var current = Database.overviewMap || {};
                return serverPost({ a: 'overviewMapChange', src: JSON.stringify(map), baseVersion: (current.lastchanged == null ? '' : current.lastchanged) });
            }).catch(function(error) { ctx.report.problems.push(error.message); });
        }

        if (ctx.parts.settings && isObject(bundle.config)) {
            tasks = tasks.then(function() {
                return new Promise(function(resolve) {
                    // Older exports name the theme defaultTheme.
                    var settings = Serializer.normalizeConfig(Object.assign({}, bundle.config)),
                        // What the page reads once, when it starts (as AdminSettingsDialog knows them)
                        startup  = function() { return (Database.config.overviewMode || 'grid') + '|' + (Database.config.defaultLanguage || 'en'); },
                        before   = startup();
                    Serializer.PLAYBACK_CONFIG_KEYS.forEach(function(key) {
                        if (settings[key] !== undefined) { Database.config[key] = settings[key]; }
                    });
                    Database.saveConfig(function(result) {
                        if (result && result.failed) {
                            ctx.report.problems.push(labels['ImportProblemSettings'] + ' ' + (result.error || result.code || ''));
                        } else {
                            // Shown at once where they can be; the overview's grid or map and the language at the next start.
                            Database.applyTheme();
                            FrameTrail.changeState('config', Database.config);
                            ctx.report.reload = (startup() !== before);
                        }
                        resolve();
                    });
                });
            });
        }

        if (ctx.parts.css && typeof bundle.customCSS === 'string' && bundle.customCSS.trim()) {
            tasks = tasks.then(function() {
                var styleEl = document.head.querySelector('style.FrameTrailGlobalCustomCSS'),
                    current = styleEl ? Promise.resolve(styleEl.textContent)
                                      : FrameTrail.module('StorageManager').getAdapter().readText('custom.css').catch(function() { return ''; });
                return current.then(function(css) {
                    if (!styleEl) {
                        styleEl = document.createElement('style');
                        styleEl.className = 'FrameTrailGlobalCustomCSS';
                        document.head.appendChild(styleEl);
                    }
                    styleEl.textContent = (css && css.trim() ? css.replace(/\s+$/, '') + '\n\n' : '') + bundle.customCSS;
                    return new Promise(function(resolve) {
                        Database.saveGlobalCSS(function(result) {
                            if (result && result.failed) { ctx.report.problems.push(labels['ImportProblemCSS'] + ' ' + (result.error || result.code || '')); }
                            resolve();
                        });
                    });
                });
            });
        }

        return tasks;

    }

    // The library shown again, with what was imported.
    function reload() {
        var Database = FrameTrail.module('Database');
        return new Promise(function(resolve) {
            Database.loadResourceData(function() {
                Database.loadHypervideoData(function() {
                    FrameTrail.module('TagModel').updateTagModel(function() {}, function() {});
                    var ViewOverview = FrameTrail.module('ViewOverview'),
                        map          = (ViewOverview && ViewOverview.getMap) ? ViewOverview.getMap() : null;
                    if (map && map.reload) { map.reload(); }
                    if (ViewOverview) { ViewOverview.refreshList(); }
                    if (FrameTrail.module('Collaboration')) { FrameTrail.module('Collaboration').acknowledgeVersion(null, 'library', 'global'); }
                    resolve();
                }, resolve);
            }, resolve);
        });
    }

    /**
     * I import a source (see "Reading a source").
     *
     * options: select (the ids of the hypervideos of a project to import; all without), annotations (others'
     * annotations too), code (global events, code snippets, the hypervideos' CSS), copy (media files that are
     * elsewhere are copied here), parts: { map, settings, css } of a project, progress(phase, done, total).
     *
     * What would stop the import half-way is checked first: when I reject with a reason, nothing was written.
     *
     * @method importBundle
     * @param {Object} source
     * @param {Object} options
     * @return {Promise} { hypervideos: [{ id, name }], resourcesCreated, resourcesReused, annotations, unresolved, setAside (media the source carries that a project file cannot hold), problems, reload }
     */
    function importBundle(source, options) {

        options = options || {};

        var ready = Promise.resolve(source);

        // Of another instance's hypervideos, the annotations and subtitles may not be read yet.
        if (source.remote && !source.remote.details) {
            var wanted = options.select || source.remote.loaded;
            ready = loadDetails(source, wanted.filter(function(id) { return source.remote.loaded.indexOf(id) >= 0; }));
        }

        return ready.then(function() {

            var bundle = selectedBundle(source.bundle, options.select || null, isPartial(source)),
                errors = validate(bundle);

            if (errors.length) { throw problem('invalid', { errors: errors }); }

            var check = Import.preflight(bundle, { datapath: source.datapath, base: window.location.href });
            if (check.blocking.length) { throw problem('datapath', { datapath: check.blocking[0].datapath }); }

            var ctx = {
                datapath:    source.datapath ? new URL(source.datapath, window.location.href).href : null,
                // A project file cannot hold media files: its relative paths stay
                // relative to it, or point at the source's datapath.
                media:       (storageMode() === 'file') ? {} : (source.media || {}),
                copy:        !!options.copy && storageMode() !== 'file',
                annotations: !!options.annotations,
                code:        !!options.code,
                parts:       options.parts || {},
                progress:    options.progress || function() {},
                leftOut:     check.subtitles,
                resources:   {},
                paths:       {},
                copied:      {},
                ids:         {},
                unresolved:  [],
                report:      { hypervideos: [], resourcesCreated: 0, resourcesReused: 0, annotations: 0, unresolved: [], setAside: [], problems: [] }
            };

            check.notes.forEach(function(note) {
                if (note.kind === 'subtitles') { ctx.report.problems.push(label('ImportNoteSubtitles', note.language)); }
            });

            var copy = (storageMode() === 'local') ? copyMediaLocally(ctx, bundle) : Promise.resolve(),
                prepared;

            return copy.then(function() {
                return importResources(ctx, Import.resourcesOf(bundle));
            }).then(function() {
                return (ctx.copy && storageMode() === 'server') ? copyRemainingToServer(ctx, bundle) : null;
            }).then(function() {
                prepared = Import.hypervideosOf(bundle).map(function(entry) { return prepare(ctx, entry.bundle, entry.id); });
                return writeHypervideos(ctx, prepared).then(function() {
                    return ctx.annotations ? writeAnnotations(ctx, prepared) : null;
                });
            }).then(function() {
                // Of a project all its tags, of a hypervideo those it names.
                var definitions = {};
                Import.hypervideosOf(bundle).forEach(function(entry) { Object.assign(definitions, isObject(entry.bundle.tagdefinitions) ? entry.bundle.tagdefinitions : {}); });
                Object.assign(definitions, isObject(bundle.tagdefinitions) ? bundle.tagdefinitions : {});
                return importTags(ctx, definitions);
            }).then(function() {
                return importVariables(ctx, variablesOf(bundle));
            }).then(function() {
                return (bundle.bundle === 'project') ? importProjectParts(ctx, bundle) : null;
            }).then(reload).then(function() {
                ctx.report.hypervideos = prepared.filter(function(item) { return ctx.ids[item.sourceID]; }).map(function(item) {
                    return { id: ctx.ids[item.sourceID], name: item.hypervideo.meta.name };
                });
                // A path that found its file after it was first looked at (a resource that was reused) is resolved.
                // Files the source carries that a project file cannot hold are named as such, not as missing.
                var carriedHere = (storageMode() === 'file') ? (source.media || {}) : {};
                ctx.report.unresolved = ctx.unresolved.filter(function(value) { return !has(ctx.paths, value) && !carriedHere[value]; });
                ctx.report.setAside   = ctx.unresolved.filter(function(value) { return !has(ctx.paths, value) && !!carriedHere[value]; });
                return ctx.report;
            });

        });

    }


    /* ------------------------------------------------------------------ */
    /*  Words                                                             */
    /* ------------------------------------------------------------------ */

    // Why the server did not do something, in words.
    function reasonText(error) {
        var known = { tooLarge: 'ImportErrorTooLarge', rateLimited: 'ImportErrorRate', refused: 'ImportErrorRefused', notMedia: 'ImportErrorNotMedia' };
        return (error && error.reason && known[error.reason]) ? labels[known[error.reason]] : ((error && error.message) || '');
    }

    // What to say when a source could not be read. HTML.
    function errorText(error, state, fromAddress) {

        var reason = error && error.reason;

        if (reason === 'invalid') {
            return labels['ImportErrorInvalid'] + '<br>' + error.errors.slice(0, 8).map(function(e) {
                return esc((e.path || '/') + ': ' + e.message);
            }).join('<br>') + (error.errors.length > 8 ? '<br>…' : '');
        }
        if (state && state.limited)                { return labels['ImportErrorRate']; }
        if (reason === 'noData')                   { return labels[fromAddress ? 'ImportErrorNoDataAddress' : 'ImportErrorNoData']; }
        if (reason === 'videoOnly' || reason === 'noVideo') { return labels['ImportErrorVideoOnly']; }
        if (reason === 'unreachable') {
            var why = state && state.serverError && state.serverError.reason;
            if (why === 'dns')     { return labels['ImportErrorDNS']; }
            if (why === 'tls')     { return labels[state.serverError.caBundle ? 'ImportErrorNoCertificates' : 'ImportErrorTLS']; }
            if (why === 'timeout') { return labels['ImportErrorTimeout']; }
            if (why === 'refused') { return labels['ImportErrorRefused']; }
            if (why === 'http')    { return label('ImportErrorHTTP', esc(state.serverError.remoteStatus || '')); }
            var first = state && state.firstResponse;
            if (!why && first && (first.status < 200 || first.status >= 300)) { return label('ImportErrorHTTP', esc(first.status)); }
            return labels[(state && state.blocked) ? 'ImportErrorBlocked' : 'ImportErrorUnreachable'];
        }
        if (reason === 'invalidURL')               { return labels['ImportErrorInvalidURL']; }
        if (reason === 'tooLarge')                 { return labels['ImportErrorTooLarge']; }
        if (reason === 'tooMany' || reason === 'tooManyRequests') { return labels['ImportErrorTooMany']; }
        if (reason === 'zip' || reason === 'notZip') { return labels['ImportErrorZip']; }
        if (reason === 'zipAddress')               { return labels['ImportErrorZipAddress']; }
        if (reason === 'datapath')                 { return label('ImportErrorDatapath', esc(error.datapath)); }
        if (reason === 'invalidJSON' || reason === 'notIIIF') { return labels['ImportErrorNoData'] + ' ' + esc(error.message); }

        return esc((error && error.message) || String(error));

    }

    var KIND_LABELS = {
        bundle: 'ImportKindBundle', hypervideo: 'ImportKindBundle', html: 'ImportKindPage', legacy: 'ImportKindLegacy', zip: 'ImportKindZip',
        folder: 'ImportKindFolder', iiif: 'ImportKindIIIF', pieces: 'ImportKindPieces'
    };

    var SETTING_LABELS = {
        theme: 'SettingsColorTheme', defaultLanguage: 'GenericLanguage', videoFit: 'SettingsVideoFit', hypervideoTransition: 'SettingsHypervideoTransition',
        overviewMode: 'SettingsOverviewMode', overviewTitle: 'SettingsOverviewTitle', overviewShowSearchBar: 'SettingsOverviewSearchBar',
        pairingBrokerURL: 'SettingsPairingBrokerURL', pairingButtonVisible: 'SettingsPairingButtonVisible', pairingCompanionURL: 'SettingsPairingCompanionURL'
    };

    function settingValue(value, key) {
        // No theme is the default palette, which the settings call classic
        if (key === 'theme' && (value === undefined || value === null || value === '')) { return 'classic'; }
        if (value === undefined || value === null || value === '') { return '–'; }
        if (value === true)  { return labels['GenericYes'] || 'yes'; }
        if (value === false) { return labels['GenericNo'] || 'no'; }
        return String(value);
    }


    /* ------------------------------------------------------------------ */
    /*  The dialog                                                        */
    /* ------------------------------------------------------------------ */

    function switchRow(name, text, checked, disabled, hint) {
        // The text is a label of its own, so it names the input to toggle it.
        var id = name + '-' + Math.random().toString(36).slice(2, 10);
        return '<div class="checkboxRow importSwitch' + (disabled ? ' disabled' : '') + '">'
             + '<label class="switch"><input type="checkbox" name="' + name + '" id="' + id + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '><span class="slider round"></span></label>'
             + '<label for="' + id + '">' + text + (hint ? '<small>' + hint + '</small>' : '') + '</label>'
             + '</div>';
    }

    /**
     * I open the import dialog.
     *
     * @method open
     */
    function open() {

        if (['server', 'local', 'file'].indexOf(storageMode()) < 0 || !FrameTrail.module('StorageManager').canSave()) { return; }

        var wrapper = document.createElement('div');
        wrapper.innerHTML = '<div class="importDialog" data-state="source">'
                          + '    <div class="importSource">'
                          + '        <div class="dropZone importDropZone">'
                          + '            <div class="dropZoneContent">'
                          + '                <p><span class="icon-upload"></span> ' + labels['ImportDropHere'] + '</p>'
                          + '                <div class="importChoose">'
                          + '                    <button type="button" class="importChooseFile">' + labels['ImportChooseFile'] + '</button>'
                          + '                    <button type="button" class="importChooseFolder">' + labels['ImportChooseFolder'] + '</button>'
                          + '                </div>'
                          + '                <div class="importFormats">' + labels['ImportFormats'] + '</div>'
                          + '            </div>'
                          + '        </div>'
                          + '        <input type="file" class="importFileInput" accept=".html,.htm,.json,.zip" hidden>'
                          + '        <input type="file" class="importFolderInput" webkitdirectory hidden>'
                          + '        <div class="importAddress">'
                          + '            <label for="importURL">' + labels['ImportFromAddress'] + '</label>'
                          + '            <div class="importAddressRow">'
                          + '                <input type="url" id="importURL" class="importURL" placeholder="https://" spellcheck="false" autocomplete="off">'
                          + '                <button type="button" class="importFind">' + labels['ImportFind'] + '</button>'
                          + '            </div>'
                          + '            <div class="fieldHint">' + labels['ImportAddressHint'] + '</div>'
                          + '        </div>'
                          + '    </div>'
                          + '    <div class="importBusy"><div class="workingSpinner"></div><span></span></div>'
                          + '    <div class="importReview"></div>'
                          + '    <div class="importResult"></div>'
                          + '</div>';

        var content     = wrapper.firstElementChild,
            dropZone    = content.querySelector('.importDropZone'),
            fileInput   = content.querySelector('.importFileInput'),
            folderInput = content.querySelector('.importFolderInput'),
            urlInput    = content.querySelector('.importURL'),
            busyText    = content.querySelector('.importBusy span'),
            review      = content.querySelector('.importReview'),
            result      = content.querySelector('.importResult'),
            source      = null,
            choices     = null,
            reading     = 0,
            dragDepth   = 0,
            needsReload = false,
            dialogCtrl, messageEl;

        function setState(state) {
            content.dataset.state = state;
            setButtons(state);
        }

        function showMessage(text, kind) {
            messageEl.className = 'message active ' + (kind || 'error');
            messageEl.innerHTML = text;
        }

        function clearMessage() {
            messageEl.className = 'message';
            messageEl.innerHTML = '';
        }

        function setButtons(state) {
            var buttons = [];
            if (state === 'review') {
                buttons.push({ text: labels['GenericImport'], click: run });
            }
            if (state === 'done') {
                if (needsReload) {
                    buttons.push({ text: labels['ImportReload'], click: function() {
                        dialogCtrl.close();
                        FrameTrail.module('HypervideoModel').confirmUnsaved({ reload: true, proceed: function() { window.location.reload(); } });
                    } });
                }
                buttons.push({ text: labels['ImportAnother'], click: reset });
            }
            buttons.push({ text: labels[(state === 'done') ? 'GenericClose' : 'GenericCancel'], click: function() { dialogCtrl.close(); } });
            dialogCtrl.setButtons(buttons);
            var pane = dialogCtrl.widget().querySelector('.ft-dialog-buttonpane');
            pane.prepend(messageEl);
            if (state === 'review') { updateImportButton(); }
            if (state === 'running') { pane.querySelectorAll('button').forEach(function(button) { button.disabled = true; }); }
        }

        function importButton() {
            return dialogCtrl.widget().querySelector('.ft-dialog-buttonpane button');
        }

        function reset() {
            source = null;
            choices = null;
            review.innerHTML = '';
            result.innerHTML = '';
            fileInput.value = '';
            folderInput.value = '';
            clearMessage();
            setState('source');
        }

        // A source is being read: only the last one asked for counts.
        function take(promise, text, state, fromAddress) {
            var mine = ++reading;
            clearMessage();
            busyText.textContent = text;
            setState('reading');
            promise.then(function(read) {
                if (mine !== reading) { return; }
                var errors = validate(read.bundle);
                if (errors.length) { throw problem('invalid', { errors: errors }); }
                source = read;
                startReview();
            }).catch(function(error) {
                if (mine !== reading) { return; }
                setState('source');
                showMessage(errorText(error, state, fromAddress));
            });
        }

        function find() {
            var url = urlInput.value.trim(), state = {};
            if (!url) { urlInput.focus(); return; }
            if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) { url = 'https://' + url; urlInput.value = url; }
            take(readAddress(url, state), labels['ImportSearching'], state, true);
        }


        /* ---------------- Choosing and dropping ---------------- */

        content.querySelector('.importChooseFile').addEventListener('click', function(evt) { evt.stopPropagation(); fileInput.click(); });
        content.querySelector('.importChooseFolder').addEventListener('click', function(evt) { evt.stopPropagation(); folderInput.click(); });
        dropZone.addEventListener('click', function() { fileInput.click(); });

        fileInput.addEventListener('change', function() {
            if (!fileInput.files || !fileInput.files[0]) { return; }
            var state = {};
            take(readFile(fileInput.files[0], state), labels['ImportReading'], state);
        });

        folderInput.addEventListener('change', function() {
            if (!folderInput.files || !folderInput.files.length) { return; }
            var state = {},
                list  = Array.prototype.map.call(folderInput.files, function(file) { return { path: file.webkitRelativePath || file.name, file: file }; });
            take(readFolder(list, state), labels['ImportReading'], state);
        });

        content.querySelector('.importFind').addEventListener('click', find);
        urlInput.addEventListener('keydown', function(evt) { if (evt.key === 'Enter') { evt.preventDefault(); find(); } });

        function acceptsDrop() {
            return content.dataset.state === 'source' || content.dataset.state === 'review' || content.dataset.state === 'done';
        }

        function onDragEnter(evt) {
            evt.preventDefault();
            if (!acceptsDrop()) { return; }
            dragDepth++;
            content.classList.add('dragover');
            dropZone.classList.add('dragover');
        }

        function onDragLeave(evt) {
            evt.preventDefault();
            dragDepth = Math.max(0, dragDepth - 1);
            if (!dragDepth) { content.classList.remove('dragover'); dropZone.classList.remove('dragover'); }
        }

        function onDragOver(evt) {
            evt.preventDefault();
            if (evt.dataTransfer) { evt.dataTransfer.dropEffect = acceptsDrop() ? 'copy' : 'none'; }
        }

        function onDrop(evt) {

            evt.preventDefault();
            evt.stopPropagation();
            dragDepth = 0;
            content.classList.remove('dragover');
            dropZone.classList.remove('dragover');

            if (!acceptsDrop() || !evt.dataTransfer) { return; }

            // Everything is taken from the event now: its items are gone once this function returns.
            var transfer = evt.dataTransfer,
                entries  = [],
                files    = [],
                address  = (transfer.getData('text/uri-list') || transfer.getData('text/plain') || '').split(/\r?\n/).filter(function(line) { return line && line.charAt(0) !== '#'; })[0] || '';

            Array.prototype.forEach.call(transfer.items || [], function(item) {
                if (item.kind !== 'file') { return; }
                var entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                if (entry) { entries.push(entry); }
                else { var file = item.getAsFile(); if (file) { files.push(file); } }
            });
            if (!entries.length && !files.length && transfer.files) { files = Array.prototype.slice.call(transfer.files); }

            if (entries.length || files.length) {
                var state = {};
                if (content.dataset.state !== 'source') { reset(); }
                take(readDropped(entries, files, state), labels['ImportReading'], state);
            } else if (isWebAddress(address)) {
                if (content.dataset.state !== 'source') { reset(); }
                urlInput.value = address.trim();
                find();
            }

        }

        // While the dialog is open, a file dropped beside it must not make the browser leave the page for it.
        function guardWindow(evt) { evt.preventDefault(); }

        urlInput.addEventListener('paste', function() {
            window.setTimeout(function() { if (isWebAddress(urlInput.value)) { find(); } }, 0);
        });


        /* ---------------- The review step ---------------- */

        function allIds() {
            return Import.hypervideosOf(source.bundle).map(function(entry) { return entry.id; });
        }

        function chosenBundle() {
            return selectedBundle(source.bundle, (source.bundle.bundle === 'project') ? choices.selected : null, isPartial(source));
        }

        function startReview() {
            var isProject = source.bundle.bundle === 'project',
                carried   = Object.keys(source.media || {}).length > 0;
            choices = {
                selected:    allIds(),
                annotations: true,
                code:        false,
                copy:        false,
                map:         false,
                settings:    false,
                css:         false,
                carried:     carried,
                isProject:   isProject
            };
            // Of another instance, a hypervideo named in the address is the one that is meant.
            if (isPartial(source)) { choices.partial = true; }
            renderReview();
            setState('review');
        }

        function hypervideoDetails(entry, inventory) {
            var hypervideo = entry.bundle.hypervideo || {},
                details    = [],
                overlays   = (hypervideo.contents || []).filter(function(item) { return item && item['frametrail:type'] === 'Overlay'; }).length,
                languages  = Object.keys(entry.bundle.subtitles || {}),
                own        = inventory.hypervideos[entry.id] || { switched: 0, content: 0 };
            if (source.remote && !source.remote.details) {
                languages = (hypervideo.subtitles || []).map(function(subtitle) { return subtitle && subtitle.srclang; }).filter(Boolean);
            } else {
                var annotationCount = Import.annotationsOf(entry.bundle).length;
                details.push(label((annotationCount === 1) ? 'ImportAnnotationCountOne' : 'ImportAnnotationCount', annotationCount));
            }
            if (overlays) { details.push(label((overlays === 1) ? 'ImportOverlayCountOne' : 'ImportOverlayCount', overlays)); }
            if (languages.length) { details.push(label('ImportSubtitleLanguages', languages.join(', '))); }
            return esc(details.join(' · ')) + ((own.switched + own.content) ? ' <span class="importBadge">' + labels['ImportHasCode'] + '</span>' : '');
        }

        function renderReview() {

            var bundle    = source.bundle,
                entries   = Import.hypervideosOf(bundle),
                isProject = choices.isProject,
                whole     = Import.inventory(bundle),
                kind      = source.remote ? labels['ImportKindInstance'] : (labels[KIND_LABELS[source.kind]] || ''),
                html      = '';

            html += '<div class="importSourceHeader">'
                  + '    <span class="' + (source.remote || isWebAddress(source.name) ? 'icon-globe' : (source.kind === 'folder' ? 'icon-folder-open' : 'icon-doc')) + '"></span>'
                  + '    <div class="importSourceName"><strong>' + esc(source.name || kind) + '</strong>'
                  + '        <small>' + esc(kind + ' · ' + label((entries.length === 1) ? 'ImportHypervideoCountOne' : 'ImportHypervideoCount', entries.length)) + '</small></div>'
                  + '    <button type="button" class="importChooseAnother">' + labels['ImportChooseAnother'] + '</button>'
                  + '</div>';

            var notes = [];
            if (source.dropped) { notes.push(label((source.dropped === 1) ? 'ImportNoteDroppedOne' : 'ImportNoteDropped', source.dropped)); }
            (source.notes || []).forEach(function(note) {
                if (note.kind === 'invalidVTT' || note.kind === 'unreachable') { notes.push(label('ImportNoteUnreachable', esc(note.url))); }
            });
            if (choices.partial) { notes.push(label('ImportNotePartial', source.remote.loaded.length, source.remote.ids.length) + ' <a href="#" class="importLoadAll">' + labels['ImportLoadAll'] + '</a>'); }
            if (notes.length) { html += '<div class="importNotes">' + notes.map(function(note) { return '<div>' + note + '</div>'; }).join('') + '</div>'; }

            html += '<section class="importSection">'
                  + '<h4>' + labels['ImportHeadingWhat'] + '</h4>'
                  + '<p class="importHint">' + labels['ImportHypervideosHint'] + '</p>';

            if (isProject && entries.length > 1) {
                html += '<div class="importSelectAll"><a href="#" data-select="all">' + labels['ImportSelectAll'] + '</a> · <a href="#" data-select="none">' + labels['ImportSelectNone'] + '</a></div>';
            }

            html += '<div class="importHypervideos' + (entries.length > 6 ? ' scrolls' : '') + '">';
            entries.forEach(function(entry) {
                var name = (entry.bundle.hypervideo && entry.bundle.hypervideo.meta && entry.bundle.hypervideo.meta.name) || entry.id || labels['ImportUntitled'];
                html += '<label class="importHypervideo">'
                      + ((isProject && entries.length > 1) ? '<input type="checkbox" data-id="' + Markup.escapeAttribute(entry.id) + '"' + (choices.selected.indexOf(entry.id) >= 0 ? ' checked' : '') + '>' : '<span class="icon-hypervideo"></span>')
                      + '<span class="importHypervideoName">' + esc(name) + '</span>'
                      + '<span class="importHypervideoDetails">' + hypervideoDetails(entry, whole) + '</span>'
                      + '</label>';
            });
            html += '</div>';
            html += '<div class="importOptions"></div>';
            html += '</section>';
            html += '<div class="importMore"></div>';

            review.innerHTML = html;
            renderOptions();

        }

        // What depends on which hypervideos are chosen.
        function renderOptions() {

            var bundle      = chosenBundle(),
                entries     = Import.hypervideosOf(bundle),
                inventory   = Import.inventory(bundle),
                server      = storageMode() === 'server',
                admin       = isAdmin(),
                managed     = !!FrameTrail.module('UserManagement').externalSettings(),
                annotations = 0,
                authors     = {},
                options     = '',
                more        = '';

            entries.forEach(function(entry) {
                Import.annotationsOf(entry.bundle).forEach(function(annotation) {
                    annotations++;
                    if (isObject(annotation) && isObject(annotation.creator)) { authors[String(annotation.creator.id)] = true; }
                });
            });

            // Annotations
            if (source.remote && !source.remote.details) {
                options += switchRow('importAnnotations', labels['ImportOptionAnnotations'], choices.annotations, false, labels['ImportAnnotationsLater']);
            } else if (annotations) {
                options += switchRow('importAnnotations', labels['ImportOptionAnnotations'], choices.annotations, false,
                                     label((annotations === 1) ? 'ImportAnnotationAuthorsSingle' : (Object.keys(authors).length === 1) ? 'ImportAnnotationAuthorsOne' : 'ImportAnnotationAuthors', annotations, Object.keys(authors).length));
            }

            // Media
            var ctx      = { datapath: source.datapath ? safeBase(source.datapath) : null, media: (storageMode() === 'file') ? {} : (source.media || {}) },
                media    = Import.mediaOf(bundle),
                carried  = media.files.filter(function(name) { return ctx.media[name]; }).length,
                remote   = remoteMedia(ctx, bundle).length,
                uploads  = FrameTrail.module('Database').config.allowUploads !== false && String(FrameTrail.module('Database').config.allowUploads) !== 'false';

            // A project file holds no media: what the source carries keeps its path (resources/ beside the page)
            var aside = (storageMode() === 'file') ? media.files.filter(function(name) { return source.media && source.media[name]; }).length : 0;

            if (carried) {
                options += '<p class="importInfo"><span class="icon-attach"></span> ' + label((carried === 1) ? 'ImportMediaCarriedOne' : 'ImportMediaCarried', carried) + '</p>';
            }
            if (aside) {
                options += '<p class="importInfo"><span class="icon-attach"></span> ' + label((aside === 1) ? 'ImportMediaProjectFileOne' : 'ImportMediaProjectFile', aside) + '</p>';
            }
            if (remote) {
                var cannot = (storageMode() === 'file') ? labels['ImportCopyProjectFile'] : (server && !uploads) ? labels['ImportCopyNoUploads'] : '';
                options += switchRow('importCopy', label((server ? 'ImportOptionCopyServer' : 'ImportOptionCopyFolder') + ((remote === 1) ? 'One' : ''), remote), choices.copy && !cannot, !!cannot, cannot || labels['ImportCopyHint']);
            }

            var resources = Object.keys(Import.resourcesOf(bundle)).length,
                tags      = {};
            entries.forEach(function(entry) { Object.assign(tags, isObject(entry.bundle.tagdefinitions) ? entry.bundle.tagdefinitions : {}); });
            Object.assign(tags, isObject(bundle.tagdefinitions) ? bundle.tagdefinitions : {});
            var newTags = missingTags(tags).length,
                facts   = [];
            if (resources) { facts.push(label((resources === 1) ? 'ImportResourceCountOne' : 'ImportResourceCount', resources)); }
            if (newTags)   { facts.push(label((newTags === 1) ? 'ImportNewTagsOne' : 'ImportNewTags', newTags)); }
            // Viewer variables: those that come along, and those of the same name this project has already
            var variables = variableNames(variablesOf(bundle));
            if (variables.missing.length) { facts.push(label((variables.missing.length === 1) ? 'ImportNewVariablesOne' : 'ImportNewVariables', variables.missing.length)); }
            if (variables.known.length)   { facts.push(label('ImportVariablesKnown', Markup.escapeText(variables.known.join(', ')))); }
            if (facts.length) { options += '<p class="importInfo">' + facts.join(' ') + '</p>'; }

            // Code
            var switched = [], inContent = [];
            function line(list, key, count) { if (count) { list.push('<li>' + label(key + (count === 1 ? 'One' : ''), count) + '</li>'); } }
            line(switched, 'ImportCodeGlobalEvents', inventory.switched.globalEvents);
            line(switched, 'ImportCodeSnippets', inventory.switched.codeSnippets);
            line(switched, 'ImportCodeHypervideoCSS', inventory.switched.hypervideoCSS);
            line(inContent, 'ImportCodeOverlayEvents', inventory.content.overlayEvents);
            line(inContent, 'ImportCodeViewClick', inventory.content.viewClickCode);
            line(inContent, 'ImportCodeCustomHTML', inventory.content.customHTML);
            line(inContent, 'ImportCodeHTMLItems', inventory.content.htmlItems);
            line(inContent, 'ImportCodeActiveText', inventory.content.activeText);
            line(inContent, 'ImportCodeScriptLinks', inventory.scriptLinks);

            if (switched.length || inContent.length) {
                more += '<section class="importSection importCode">'
                      + '<h4><span class="icon-code"></span> ' + labels['ImportHeadingCode'] + '</h4>'
                      + '<p class="importHint">' + labels['ImportCodeNotice'] + '</p>';
                if (inContent.length) {
                    more += '<div class="importCodeGroup"><div class="importCodeTitle">' + labels['ImportCodeContent'] + '</div><ul>' + inContent.join('') + '</ul></div>';
                }
                if (switched.length) {
                    more += '<div class="importCodeGroup"><div class="importCodeTitle">' + labels['ImportCodeSwitched'] + '</div><ul>' + switched.join('') + '</ul>'
                          + switchRow('importCode', labels['ImportOptionCode'], choices.code, false) + '</div>';
                }
                more += '</section>';
            }

            // What changes this project
            if (choices.isProject) {

                var partsDisabled = server && !admin,
                    hintFor       = function(needsSettings) { return (needsSettings && managed) ? labels['ImportManagedSettings'] : (partsDisabled ? labels['ImportAdminOnly'] : ''); },
                    rows          = '';

                var map = bundle.hypervideosIndex && bundle.hypervideosIndex.overviewMap;
                if (isObject(map)) {
                    var pinsOf = function(overviewMap, ids) {
                            var markers = (isObject(overviewMap) && isObject(overviewMap.markers)) ? overviewMap.markers : {};
                            return Object.keys(markers).filter(function(id) { return !ids || ids.indexOf(id) >= 0; }).reduce(function(sum, id) {
                                return sum + (Array.isArray(markers[id]) ? markers[id].length : 1);
                            }, 0);
                        },
                        current   = FrameTrail.module('Database').overviewMap,
                        hasMap    = isObject(current) && (current.background || pinsOf(current) > 0),
                        mapHint   = hintFor(false) || label(hasMap ? 'ImportMapHintReplace' : 'ImportMapHintNew', pinsOf(map, choices.selected), hasMap ? pinsOf(current) : undefined);
                    rows += switchRow('importMap', labels[hasMap ? 'ImportOptionMap' : 'ImportOptionMapNew'], choices.map && !partsDisabled, partsDisabled, mapHint);
                }

                var changes = settingsChanges(bundle);
                if (changes.length) {
                    var list = changes.map(function(change) {
                        return label('ImportSettingLine', esc(labels[SETTING_LABELS[change.key]] || change.key), esc(settingValue(change.from, change.key)), '<strong>' + esc(settingValue(change.to, change.key)) + '</strong>');
                    }).join('<br>');
                    rows += switchRow('importSettings', labels['ImportOptionSettings'], choices.settings && !partsDisabled && !managed, partsDisabled || managed, hintFor(true) || list);
                }

                if (inventory.projectCSS) {
                    rows += switchRow('importCSS', labels['ImportOptionCSS'], choices.css && !partsDisabled && !managed, partsDisabled || managed,
                                      hintFor(true) || label((bundle.customCSS.split('\n').length === 1) ? 'ImportCSSHintOne' : 'ImportCSSHint', bundle.customCSS.split('\n').length));
                }

                if (rows) {
                    more += '<section class="importSection importProject">'
                          + '<h4><span class="icon-attention"></span> ' + labels['ImportHeadingProject'] + '</h4>'
                          + '<p class="importHint">' + labels['ImportProjectWarning'] + '</p>'
                          + rows
                          + '</section>';
                }

            }

            review.querySelector('.importOptions').innerHTML = options;
            review.querySelector('.importMore').innerHTML = more;
            updateImportButton();

        }

        function safeBase(datapath) {
            try { return new URL(datapath, window.location.href).href; } catch (e) { return null; }
        }

        function updateImportButton() {
            var button = importButton();
            if (!button || content.dataset.state !== 'review' || !choices) { return; }
            var changesProject = choices.isProject && (choices.map || choices.settings || choices.css);
            button.disabled = !choices.selected.length;
            button.textContent = labels[changesProject ? 'ImportAndChange' : 'GenericImport'];
            button.classList.toggle('importChanges', !!changesProject);
        }

        review.addEventListener('change', function(evt) {
            var input = evt.target;
            if (!input || input.type !== 'checkbox' || !choices) { return; }
            if (input.dataset.id !== undefined) {
                choices.selected = Array.prototype.filter.call(review.querySelectorAll('.importHypervideo input[data-id]'), function(box) { return box.checked; })
                                                         .map(function(box) { return box.dataset.id; });
                renderOptions();
                return;
            }
            var names = { importAnnotations: 'annotations', importCode: 'code', importCopy: 'copy', importMap: 'map', importSettings: 'settings', importCSS: 'css' };
            if (names[input.name]) {
                choices[names[input.name]] = input.checked;
                updateImportButton();
            }
        });

        review.addEventListener('click', function(evt) {
            var target = evt.target.closest ? evt.target.closest('a, button') : null;
            if (!target) { return; }
            if (target.classList.contains('importChooseAnother')) { reset(); return; }
            if (target.dataset.select) {
                evt.preventDefault();
                choices.selected = (target.dataset.select === 'all') ? allIds() : [];
                review.querySelectorAll('.importHypervideo input[data-id]').forEach(function(box) { box.checked = choices.selected.indexOf(box.dataset.id) >= 0; });
                renderOptions();
                return;
            }
            if (target.classList.contains('importLoadAll')) {
                evt.preventDefault();
                var remote = source.remote, name = source.name, fetcher = source.fetcher, state = {};
                take(Import.loadRemoteFolder(remote.datapath, fetcher, { files: remote.files, details: false }).then(function(loaded) {
                    var all = sourceOf({ bundle: loaded.bundle, datapath: loaded.datapath, kind: 'folder', remote: loaded }, { name: name, fetcher: fetcher });
                    return (loaded.loaded.length <= DETAILS_AT_ONCE) ? loadDetails(all, loaded.loaded) : all;
                }), labels['ImportSearching'], state, true);
            }
        });


        /* ---------------- Importing ---------------- */

        function run() {

            if (!source || !choices || !choices.selected.length) { return; }

            var state = {};
            setState('running');
            busyText.textContent = labels['ImportRunning'];
            clearMessage();

            importBundle(source, {
                select:      choices.isProject ? choices.selected : null,
                annotations: choices.annotations,
                code:        choices.code,
                copy:        choices.copy,
                parts:       choices.isProject ? { map: choices.map, settings: choices.settings, css: choices.css } : {},
                progress:    function(phase, done, total) {
                    var key = { resources: 'ImportProgressResources', media: 'ImportProgressMedia', hypervideos: 'ImportProgressHypervideos' }[phase];
                    if (key) { busyText.textContent = label(key, done, total); }
                }
            }).then(function(report) {
                showResult(report);
            }, function(error) {
                if (error && (error.reason === 'invalid' || error.reason === 'datapath')) {
                    // Nothing was written: back to the choices.
                    setState('review');
                    showMessage(errorText(error, state));
                    return;
                }
                result.innerHTML = '';
                setState('done');
                showMessage(label('ImportFailed', errorText(error, state)));
            });

        }

        function showResult(report) {

            var count = report.hypervideos.length,
                html  = '<div class="importResultHead ' + (count ? 'success' : 'failed') + '"><span class="' + (count ? 'icon-ok-circled' : 'icon-attention') + '"></span> '
                      + label((count === 1) ? 'ImportDoneOne' : 'ImportDone', count) + '</div>';

            if (count) {
                html += '<div class="importResultList' + (count > 8 ? ' scrolls' : '') + '">' + report.hypervideos.map(function(hypervideo) {
                    return '<a href="#hypervideo=' + Markup.escapeAttribute(hypervideo.id) + '" class="importOpen"><span class="icon-hypervideo"></span> ' + esc(hypervideo.name) + '</a>';
                }).join('') + '</div>';
            }

            var facts = [];
            if (report.annotations)      { facts.push(label((report.annotations === 1) ? 'ImportAnnotationCountOne' : 'ImportAnnotationCount', report.annotations)); }
            if (report.resourcesCreated) { facts.push(label((report.resourcesCreated === 1) ? 'ImportResourcesCreatedOne' : 'ImportResourcesCreated', report.resourcesCreated)); }
            if (report.resourcesReused)  { facts.push(label((report.resourcesReused === 1) ? 'ImportResourcesReusedOne' : 'ImportResourcesReused', report.resourcesReused)); }
            if (facts.length) { html += '<p class="importInfo">' + esc(facts.join(' · ')) + '</p>'; }

            var problems = report.problems.map(esc);
            if (report.unresolved.length) { problems.unshift(label('ImportProblemMedia', report.unresolved.map(esc).join(', '))); }
            if (report.setAside && report.setAside.length) { problems.unshift(label('ImportProblemMediaProjectFile', report.setAside.map(esc).join(', '))); }
            if (problems.length) {
                html += '<div class="importProblems"><div class="importCodeTitle">' + labels['ImportProblems'] + '</div><ul>' + problems.map(function(text) { return '<li>' + text + '</li>'; }).join('') + '</ul></div>';
            }

            // Settings that take effect when the page starts again
            needsReload = needsReload || !!report.reload;
            if (needsReload) { html += '<p class="importInfo">' + esc(labels['ImportReloadHint']) + '</p>'; }

            result.innerHTML = html;
            clearMessage();
            setState('done');

        }

        // Opening an imported hypervideo closes the dialog; the link itself is followed.
        result.addEventListener('click', function(evt) {
            if (evt.target.closest && evt.target.closest('.importOpen')) { dialogCtrl.close(); }
        });


        dialogCtrl = Dialog({
            title:     labels['GenericImport'],
            icon:      'icon-upload',
            content:   content,
            modal:     true,
            width:     720,
            resizable: false,
            classes:   'importDialogFrame',
            close:     function() {
                reading++;
                window.removeEventListener('dragover', guardWindow);
                window.removeEventListener('drop', guardWindow);
                dialogCtrl.destroy();
            },
            buttons:   []
        });

        messageEl = document.createElement('div');
        messageEl.className = 'message';
        messageEl.style.flexBasis = '100%';

        var frame = dialogCtrl.widget();
        frame.addEventListener('dragenter', onDragEnter);
        frame.addEventListener('dragleave', onDragLeave);
        frame.addEventListener('dragover', onDragOver);
        frame.addEventListener('drop', onDrop);
        window.addEventListener('dragover', guardWindow);
        window.addEventListener('drop', guardWindow);

        setState('source');

    }


    return {
        open:         open,
        readFile:     readFile,
        readFolder:   readFolder,
        readAddress:  readAddress,
        validate:     validate,
        importBundle: importBundle
    };

});
