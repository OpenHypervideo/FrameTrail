/*
 * FrameTrail's server contract: the PHP backend in src/_server/ against a
 * throwaway data folder, served by PHP's built-in web server — the codes and
 * versions the client relies on to never overwrite somebody else's work.
 * No dependencies, Node 20 or later, and php (8.3.36 or later) on PATH:
 *
 *     node tests/run-php.mjs
 *
 * Without php the tests are skipped with a notice. The data folder
 * (src/_data-test-<…>/) is made through the setup actions and removed
 * afterwards. Checked:
 *
 * - writes without a session are refused with code 1;
 * - compare-and-swap (code 7) of every shared write: hypervideoChange
 *   (meta.lastchanged), annotationfileSave (the index entry's lastchanged),
 *   configChange (lastchanged), globalCSSChange, overviewMapChange
 *   (overviewMap.lastchanged);
 * - the collaboration lock: claim, held by another (4), takeover refused while
 *   the holder has unsaved changes (5), takeover; lastWriter names who wrote;
 * - personal API tokens: a token writes as its user and cannot manage the
 *   account (403);
 * - a session belongs to the data folder it was opened for, also when its id
 *   is sent under another folder's cookie name;
 * - a change of the video source changes the version of every annotation
 *   file it rewrites, so their owners' next saves do not undo it;
 * - tags: any signed-in user adds one, never over an existing id; only admins
 *   change (written with one label) and delete them, a tag in use only when
 *   asked to;
 * - empty maps are written as {}, never as PHP's []: setup's indexes, new
 *   resources, and every file the backend reads and writes back (resource and
 *   hypervideo index, annotation files, config); fileDelete refuses a resource
 *   that is the map background or a poster frame (5);
 * - annotationfileDelete: only the user's own file and its index entry,
 *   compare-and-swap on that entry (code 7), 5 when there is none.
 *
 * And what must not be possible ("server security"):
 *
 * - actions that change something are taken by POST only (405), also those of
 *   server extensions; a request from another site that carries the session
 *   cookie is refused (403: Sec-Fetch-Site, else Origin), requests with a
 *   personal API token and without a session are not;
 * - the server fetches for signed-in users only, and only public addresses, on
 *   every redirect hop (importFetch, fileImportFromUrl, fileGetUrlInfo,
 *   oembedProxy): tried against a listener of this runner, which PHP may reach
 *   through FT_TEST_FETCH_ALLOW (see ftFetchAllowedForTests() in
 *   functions.incl.php), since a listener on this machine is not public;
 * - uploads: two files never get one name, a file is stored by its content
 *   (an MP4 sent as application/octet-stream), an SVG without script, a URL
 *   resource is an http(s) address; with ffmpeg on this machine also
 *   transcoding, thumbnails and scrub sprites;
 * - a hypervideo is a JSON object whose author is the signed-in user, and stays
 *   so unless an admin changes it;
 * - dataExport and serve.php hand out no dotfiles; serve.php says nosniff.
 */

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC  = path.join(ROOT, 'src');
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'data', 'all-types');

const php = spawnSync('php', ['-v'], { encoding: 'utf8' });
if (php.error || php.status !== 0) {
    console.log('# php is not on PATH: the server contract tests are skipped.');
    process.exit(0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 4));

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}

let server, base;
const folders = [];
// Server extensions a test installed (src/_server/extensions/<name>/), removed afterwards.
const extensions = [];

// A 1×1 GIF, and the smallest files that are an MP4, an MP3 and a WAV by their first bytes.
const PIXEL_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const box = (type, ...content) => {
    const body = Buffer.concat(content), size = Buffer.alloc(4);
    size.writeUInt32BE(8 + body.length);
    return Buffer.concat([size, Buffer.from(type, 'latin1'), body]);
};
const MINIMAL_MP4 = Buffer.concat([box('ftyp', Buffer.from('isom\0\0\x02\0isommp41', 'latin1')), box('moov'), box('mdat', Buffer.alloc(8))]);
const MINIMAL_MP3 = Buffer.concat([Buffer.from('ID3\x03\0\0\0\0\0\0', 'latin1'), Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(413)]);
const MINIMAL_WAV = (() => {
    const samples = Buffer.alloc(3200), header = Buffer.alloc(44);
    header.write('RIFF', 0, 'latin1'); header.writeUInt32LE(36 + samples.length, 4); header.write('WAVEfmt ', 8, 'latin1');
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(8000, 24);
    header.writeUInt32LE(16000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36, 'latin1'); header.writeUInt32LE(samples.length, 40);
    return Buffer.concat([header, samples]);
})();
const BIG_BYTES = 6 * 1024 * 1024;

// An SVG with everything in it that is not drawing, and what a drawing may keep.
const ACTIVE_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet href="https://evil.example/style.css" type="text/css"?>
<!-- A drawing -->
<!DOCTYPE svg [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" onload="alert(1)">
  <title>Drawing</title>
  <defs>
    <linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
    <rect id="shape" width="10" height="10"/>
    <style>.a { fill: red; }</style>
    <style>@import url("https://evil.example/x.css"); .b { background: url(https://evil.example/pixel) }</style>
  </defs>
  <script>alert(2)</script>
  <script xlink:href="https://evil.example/x.js"/>
  <rect class="a" width="100" height="100" fill="url(#g)" mask="url('#shape')" onclick="alert(3)"/>
  <rect width="5" height="5" fill="url(https://evil.example/paint)" style="fill: url(https://evil.example/style)"/>
  <use xlink:href="#shape" x="20"/>
  <use href="https://evil.example/sprite.svg#icon"/>
  <image href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" width="1" height="1"/>
  <image href="https://pictures.example/a.png" width="1" height="1"/>
  <image href="javascript:alert(4)" width="1" height="1"/>
  <a href="https://frametrail.org/"><text y="20">Link</text></a>
  <a xlink:href="java&#9;script:alert(5)"><text y="40">Bad link &xxe;</text></a>
  <foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="https://evil.example/"></iframe></body></foreignObject>
  <iframe xmlns="http://www.w3.org/1999/xhtml" src="https://evil.example/frame"/>
  <animate attributeName="opacity" from="0" to="1" dur="1s"/>
  <set attributeName="href" to="javascript:alert(6)"/>
  <animate xlink:href="#shape" attributeName="xlink:href" values="javascript:alert(7)"/>
</svg>
`;

/*
 * "Somewhere else": a listener of this runner that the PHP server fetches from.
 * What it was asked is kept in seen (the last request's headers, by path) and
 * hits (how often, by path).
 */
let remote, remoteServer;
const seen = {}, hits = {};

function startRemote() {
    const redirect = (location) => (res) => { res.writeHead(302, { Location: location }); res.end('Moved'); };
    const send = (type, body, more) => (res) => {
        const headers = Object.assign({ 'Content-Length': Buffer.byteLength(body) }, more || {});
        if (type) { headers['Content-Type'] = type; }
        res.writeHead(200, headers);
        res.end(body);
    };
    const routes = {
        '/data.json':      send('application/ld+json; charset=utf-8', JSON.stringify({ hello: 'wörld' })),
        '/redirect-json':  redirect('/data.json'),
        '/page.html':      send('text/html; charset=iso-8859-1', Buffer.from('<!DOCTYPE html><html><head><title>A page</title><meta property="og:title" content="A page"></head><body><p>Grüße</p><svg><circle r="1"/></svg></body></html>', 'latin1')),
        // Sites that may not be framed (they become URL previews): one with a name and an icon (its apple-touch-icon
        // is missing, so the next one is taken), one whose icon is a script; and a site that may be framed, whose
        // icon is never fetched
        '/site.html':      send('text/html; charset=utf-8', '<!DOCTYPE html><html><head><title>Cells | Example Site</title><meta property="og:site_name" content="Example <b>Site</b>"><meta name="description" content="About cells."><link rel="apple-touch-icon" href="/missing-touch.png"><link rel="shortcut icon" href="/icon.png" sizes="32x32"></head><body></body></html>', { 'X-Frame-Options': 'DENY' }),
        '/icon.png':       send('image/png', Buffer.from(ICON_PNG, 'base64')),
        '/no-icon.html':   send('text/html; charset=utf-8', '<!DOCTYPE html><html><head><title>Plain</title><meta name="application-name" content="Plain App"><link rel="icon" href="/script.js"></head><body></body></html>', { 'X-Frame-Options': 'SAMEORIGIN' }),
        '/framed.html':    send('text/html; charset=utf-8', '<!DOCTYPE html><html><head><title>Framed</title><meta property="og:site_name" content="Framed Site"><link rel="icon" href="/framed-icon.png" sizes="32x32"></head><body></body></html>'),
        '/framed-icon.png': send('image/png', Buffer.from(ICON_PNG, 'base64')),
        '/subs.vtt':       send('application/octet-stream', '\ufeffWEBVTT\n\n00:00.000 --> 00:01.000\nHi\n'),
        '/script.js':      send('application/javascript', 'alert(1)'),
        '/untyped-binary': send(null, Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00])),
        '/pixel.png':      send('image/png', Buffer.from(PIXEL_PNG, 'base64')),
        '/to-pixel':       redirect('/pixel.png'),
        '/clip.mp4':       send('application/octet-stream', MINIMAL_MP4),
        '/sound':          send('audio/mpeg', MINIMAL_MP3),
        '/drawing.svg':    send('image/svg+xml', ACTIVE_SVG),
        '/broken.svg':     send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>'),
        '/playlist.m3u8':  send('application/vnd.apple.mpegurl', '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:10,\nsegment0.ts\n#EXT-X-ENDLIST\n'),
        '/big.txt':        send('text/plain', Buffer.alloc(BIG_BYTES, 'a')),
        '/big.mp4':        send('video/mp4', Buffer.concat([MINIMAL_MP4, Buffer.alloc(BIG_BYTES)])),
        '/big-chunked.txt': (res) => {
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            const piece = Buffer.alloc(256 * 1024, 'a');
            let sent = 0;
            const more = () => {
                if (sent >= BIG_BYTES || res.destroyed) { res.end(); return; }
                sent += piece.length;
                res.write(piece, more);
            };
            more();
        },
        '/missing':        (res) => { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not here, but a secret'); },
        '/to-metadata':    redirect('http://169.254.169.254/latest/meta-data/'),
        '/to-file':        redirect('file:///etc/passwd'),
        '/to-ftp':         redirect('ftp://example.org/file.json'),
        '/loop':           redirect('/loop')
    };
    return new Promise((resolve, reject) => {
        remoteServer = http.createServer((req, res) => {
            const route = req.url.split('?')[0];
            seen[route] = req.headers;
            hits[route] = (hits[route] || 0) + 1;
            res.on('error', () => {});
            (routes[route] || routes['/missing'])(res);
        });
        remoteServer.on('error', reject);
        remoteServer.listen(0, '127.0.0.1', () => {
            remote = 'http://127.0.0.1:' + remoteServer.address().port;
            resolve();
        });
    });
}

/**
 * A request with every header as given (fetch sets or refuses some: Origin, Sec-Fetch-Site), by any method.
 * query: an object for the URL; form: an object sent as a form body; client: whose cookies and token go along.
 */
function raw({ method = 'POST', path: target = '/_server/ajaxServer.php', query, form, headers = {}, client, cookies }) {
    return new Promise((resolve, reject) => {
        const body = form ? new URLSearchParams(form).toString() : null;
        const all  = Object.assign({}, headers);
        if (body !== null) {
            all['Content-Type'] = 'application/x-www-form-urlencoded';
            all['Content-Length'] = Buffer.byteLength(body);
        }
        const jar = cookies || (client && client.cookies);
        if (jar && jar.size) { all.Cookie = [...jar].map(([k, v]) => k + '=' + v).join('; '); }
        if (client && client.bearer) { all.Authorization = 'Bearer ' + client.bearer; }
        const request = http.request(base + target + (query ? '?' + new URLSearchParams(query) : ''), { method, headers: all }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                const buffer = Buffer.concat(chunks), text = buffer.toString('utf8');
                let json = null;
                try { json = JSON.parse(text); } catch (e) {}
                resolve({ status: res.statusCode, headers: res.headers, body: buffer, text, json });
            });
        });
        request.on('error', reject);
        request.end(body === null ? undefined : body);
    });
}

/** A data folder made through setup: Admin A (1, admin), User B (2), Admin C (3), and the all-types hypervideo as 1. */
async function makeDataFolder() {

    const name = '_data-test-' + process.pid + '-' + folders.length;
    const dir  = path.join(SRC, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'config.json'), '{}');
    folders.push(dir);

    const folder = { name, dir, dataPath: '/' + name + '/' };
    const setup  = new Client(folder);
    const check  = await setup.post({ a: 'setupCheckDetailed' });
    const init   = await setup.post({ a: 'setupInit', csrf: check.csrf, name: 'Admin A', mail: 'a@example.org', passwd: 'adminadmin' });
    assert.equal(String(init.code), '1', 'setupInit: ' + JSON.stringify(init));
    // The indexes as setup wrote them, before the hypervideo index is replaced below.
    folder.setup = {
        hypervideos: readJSON(path.join(dir, 'hypervideos', '_index.json')),
        resources:   readJSON(path.join(dir, 'resources', '_index.json'))
    };

    writeJSON(path.join(dir, 'config.json'), { userNeedsConfirmation: false, apiTokens: true, defaultLanguage: 'en', lastchanged: Date.now() });

    await new Client(folder).post({ a: 'userRegister', name: 'User B', mail: 'b@example.org', passwd: 'userbuser' });
    await new Client(folder).post({ a: 'userRegister', name: 'Admin C', mail: 'c@example.org', passwd: 'admincadmin' });
    const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
    await a.post({ a: 'userChange', userID: '3', role: 'admin', active: '1' });

    fs.cpSync(path.join(FIXTURE, 'hypervideos', '1'), path.join(dir, 'hypervideos', '1'), { recursive: true });
    const hv = readJSON(path.join(dir, 'hypervideos', '1', 'hypervideo.json'));
    hv.meta.creatorId = '1';
    writeJSON(path.join(dir, 'hypervideos', '1', 'hypervideo.json'), hv);
    writeJSON(path.join(dir, 'hypervideos', '_index.json'), { 'hypervideo-increment': 1, hypervideos: { 1: './1' } });

    return folder;

}

class Client {

    constructor(folder) { this.folder = folder; this.cookies = new Map(); this.bearer = null; }

    static async signedIn(folder, mail, passwd) {
        const client = new Client(folder);
        const answer = await client.post({ a: 'userLogin', mail, passwd });
        assert.equal(String(answer.code), '0', 'userLogin ' + mail + ': ' + JSON.stringify(answer));
        return client;
    }

    /** params: an object of form fields, or FormData (multipart, for uploads). */
    async post(params, folder = this.folder) {
        const headers = {};
        let body;
        if (params instanceof FormData) {
            body = params;
            body.set('dataPath', folder.dataPath);
        } else {
            headers['Content-Type'] = 'application/x-www-form-urlencoded';
            body = new URLSearchParams(Object.assign({ dataPath: folder.dataPath }, params));
        }
        if (this.cookies.size) { headers.Cookie = [...this.cookies].map(([k, v]) => k + '=' + v).join('; '); }
        if (this.bearer) { headers.Authorization = 'Bearer ' + this.bearer; }
        const res  = await fetch(base + '/_server/ajaxServer.php', { method: 'POST', headers, body });
        for (const cookie of res.headers.getSetCookie()) {
            const [pair] = cookie.split(';');
            const at = pair.indexOf('=');
            const key = pair.slice(0, at).trim(), value = pair.slice(at + 1).trim();
            if (value === '' || value === 'deleted') { this.cookies.delete(key); } else { this.cookies.set(key, value); }
        }
        const text = await res.text();
        try { return Object.assign(JSON.parse(text), { httpStatus: res.status }); }
        catch (e) { return { httpStatus: res.status, text }; }
    }

}

// A 1×1 PNG, for uploads.
const PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// A site's icon: 32 × 32 pixels
const ICON_PNG = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAPUlEQVRIx2PUqLBhoCVgYqAxGLVg1ALKAQsuiUtN+0gySK/OaTQORi0YtWDUglELhq4FjKPtolELRi1gAABx1wT5Xh2O2wAAAABJRU5ErkJggg==';

const hypervideoFile = (folder) => path.join(folder.dir, 'hypervideos', '1', 'hypervideo.json');
const annotationIndexFile = (folder) => path.join(folder.dir, 'hypervideos', '1', 'annotations', '_index.json');

/** hypervideoChange as the client sends it: the whole document, the version it was read at. */
function changeHypervideo(client, folder, change, baseVersion) {
    const hv = readJSON(hypervideoFile(folder));
    const base = (baseVersion === undefined) ? hv.meta.lastchanged : baseVersion;
    change(hv);
    hv.meta.lastchanged = Date.now();
    return client.post({ a: 'hypervideoChange', hypervideoID: '1', src: JSON.stringify(hv, null, 4), baseVersion: String(base) });
}

function saveAnnotations(client, uid, items, baseVersion) {
    return client.post({
        a: 'annotationfileSave', hypervideoID: '1', annotationfileID: uid, action: 'save',
        name: 'Admin A', description: "Admin A's annotations", hidden: 'false',
        src: JSON.stringify(items, null, 4), baseVersion: String(baseVersion)
    });
}

before(async () => {
    await startRemote();
    const port = await freePort();
    base = 'http://127.0.0.1:' + port;
    // FT_TEST_FETCH_ALLOW: PHP may fetch from the listener above, though it is not on the public internet.
    server = spawn('php', ['-S', '127.0.0.1:' + port, '-t', SRC], { stdio: 'ignore', env: Object.assign({}, process.env, { FT_TEST_FETCH_ALLOW: remote.replace('http://', '') }) });
    for (let i = 0; i < 50; i++) {
        try { await fetch(base + '/favico.png'); return; } catch (e) { await sleep(100); }
    }
    throw new Error('php -S did not start');
});

after(() => {
    if (server) { server.kill(); }
    if (remoteServer) { remoteServer.closeAllConnections(); remoteServer.close(); }
    for (const dir of folders.concat(extensions)) { fs.rmSync(dir, { recursive: true, force: true }); }
});


describe('server contract (src/_server/)', () => {

    let folder;
    before(async () => { folder = await makeDataFolder(); });

    test('writes without a session are refused with code 1', async () => {
        const anonymous = new Client(folder);
        const hv = readJSON(hypervideoFile(folder));
        for (const params of [
            { a: 'hypervideoChange', hypervideoID: '1', src: JSON.stringify(hv), baseVersion: String(hv.meta.lastchanged) },
            { a: 'annotationfileSave', hypervideoID: '1', annotationfileID: '1', action: 'save', name: 'Nobody', description: 'x', hidden: 'false', src: '[]', baseVersion: '0' },
            { a: 'annotationfileDelete', hypervideoID: '1' },
            { a: 'configChange', src: '{}', baseVersion: '' },
            { a: 'globalCSSChange', src: 'body {}', baseVersion: '' },
            { a: 'overviewMapChange', src: '{}', baseVersion: '' },
            { a: 'collabSync', sessions: JSON.stringify([{ scope: 'hypervideo', scopeId: '1' }]) }
        ]) {
            const answer = await anonymous.post(params);
            assert.equal(String(answer.code), '1', params.a + ': ' + JSON.stringify(answer));
        }
    });

    test('hypervideoChange: compare-and-swap on meta.lastchanged (code 7)', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const stale = readJSON(hypervideoFile(folder)).meta.lastchanged;
        const first = await changeHypervideo(a, folder, (hv) => { hv.meta.name = 'First'; });
        assert.equal(String(first.code), '0', JSON.stringify(first));
        const second = await changeHypervideo(a, folder, (hv) => { hv.meta.name = 'Second'; }, stale);
        assert.equal(String(second.code), '7', JSON.stringify(second));
        assert.equal(readJSON(hypervideoFile(folder)).meta.name, 'First');
    });

    test('annotationfileSave: compare-and-swap on the index entry (code 7)', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const entry = readJSON(annotationIndexFile(folder)).annotationfiles['1'];
        const items = readJSON(path.join(folder.dir, 'hypervideos', '1', 'annotations', '1.json'));
        const first = await saveAnnotations(a, '1', items, entry.lastchanged);
        assert.equal(String(first.code), '0', JSON.stringify(first));
        const second = await saveAnnotations(a, '1', items, entry.lastchanged);
        assert.equal(String(second.code), '7', JSON.stringify(second));
    });

    test('configChange: compare-and-swap on lastchanged (code 7)', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const config = readJSON(path.join(folder.dir, 'config.json'));
        const first = await a.post({ a: 'configChange', src: JSON.stringify(Object.assign({}, config, { overviewTitle: 'First' })), baseVersion: String(config.lastchanged) });
        assert.equal(String(first.code), '0', JSON.stringify(first));
        const second = await a.post({ a: 'configChange', src: JSON.stringify(Object.assign({}, config, { overviewTitle: 'Second' })), baseVersion: String(config.lastchanged) });
        assert.equal(String(second.code), '7', JSON.stringify(second));
        assert.equal(readJSON(path.join(folder.dir, 'config.json')).overviewTitle, 'First');
    });

    test('globalCSSChange: compare-and-swap, also for two writes within a second (code 7)', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const version = async () => (await a.post({ a: 'configVersions' })).response.css;
        assert.equal(String((await a.post({ a: 'globalCSSChange', src: '.zero {}', baseVersion: String(await version()) })).code), '0');
        // Read right after a write, so that the next two land within the same second as it.
        const stale = await version();
        const first = await a.post({ a: 'globalCSSChange', src: '.first {}', baseVersion: String(stale) });
        assert.equal(String(first.code), '0', JSON.stringify(first));
        const second = await a.post({ a: 'globalCSSChange', src: '.second {}', baseVersion: String(stale) });
        assert.equal(String(second.code), '7', JSON.stringify(second));
        assert.equal(fs.readFileSync(path.join(folder.dir, 'custom.css'), 'utf8'), '.first {}');
    });

    test('overviewMapChange: compare-and-swap on overviewMap.lastchanged (code 7)', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const first = await a.post({ a: 'overviewMapChange', src: JSON.stringify({ background: '', markers: {} }), baseVersion: '' });
        assert.equal(String(first.code), '0', JSON.stringify(first));
        const version = readJSON(path.join(folder.dir, 'hypervideos', '_index.json')).overviewMap.lastchanged;
        const second = await a.post({ a: 'overviewMapChange', src: JSON.stringify({ background: 'two.png', markers: {} }), baseVersion: String(version) });
        assert.equal(String(second.code), '0', JSON.stringify(second));
        const third = await a.post({ a: 'overviewMapChange', src: JSON.stringify({ background: 'three.png', markers: {} }), baseVersion: String(version) });
        assert.equal(String(third.code), '7', JSON.stringify(third));
    });

    test('the lock: held by another (4), takeover refused while the holder has unsaved changes (5), takeover', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const c = await Client.signedIn(folder, 'c@example.org', 'admincadmin');
        const sync = (client, unsaved) => client.post({ a: 'collabSync', sessions: JSON.stringify([{ scope: 'hypervideo', scopeId: '1', editing: true, unsaved }]) });

        assert.equal(String((await a.post({ a: 'collabLock', scope: 'hypervideo', scopeId: '1', op: 'claim' })).code), '0');
        assert.equal(String((await c.post({ a: 'collabLock', scope: 'hypervideo', scopeId: '1', op: 'claim' })).code), '4');

        await sync(a, true);
        assert.equal(String((await c.post({ a: 'collabLock', scope: 'hypervideo', scopeId: '1', op: 'takeover' })).code), '5');

        await sync(a, false);
        const takeover = await c.post({ a: 'collabLock', scope: 'hypervideo', scopeId: '1', op: 'takeover' });
        assert.equal(String(takeover.code), '0', JSON.stringify(takeover));
        assert.equal(String(takeover.response.lock.holderId), '3');

        await c.post({ a: 'collabLock', scope: 'hypervideo', scopeId: '1', op: 'release' });
    });

    test('lastWriter names who wrote', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const c = await Client.signedIn(folder, 'c@example.org', 'admincadmin');
        const written = await changeHypervideo(c, folder, (hv) => { hv.meta.description = 'by C'; });
        assert.equal(String(written.code), '0', JSON.stringify(written));
        const answer = await a.post({ a: 'collabSync', sessions: JSON.stringify([{ scope: 'hypervideo', scopeId: '1' }]) });
        const response = answer.response['hypervideo:1'];
        assert.equal(String(response.lastWriter.id), '3', JSON.stringify(response));
    });

    test('personal API tokens: a token writes as its user and cannot manage the account', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const created = await a.post({ a: 'userTokenCreate', label: 'contract test' });
        assert.equal(String(created.code), '0', JSON.stringify(created));
        const script = new Client(folder);
        script.bearer = created.response.token;
        const entry = readJSON(annotationIndexFile(folder)).annotationfiles['1'];
        const items = readJSON(path.join(folder.dir, 'hypervideos', '1', 'annotations', '1.json'));
        const written = await saveAnnotations(script, '1', items, entry.lastchanged);
        assert.equal(String(written.code), '0', JSON.stringify(written));
        const refused = await script.post({ a: 'userTokenCreate', label: 'from a token' });
        assert.equal(String(refused.code), '403', JSON.stringify(refused));
    });

    test('a session belongs to the data folder it was opened for', async () => {
        const other = await makeDataFolder();
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const there = await a.post({ a: 'userCheckLogin' }, other);
        assert.equal(String(there.code), '0', 'the other folder must see no session: ' + JSON.stringify(there).slice(0, 200));
        const here = await a.post({ a: 'userCheckLogin' });
        assert.equal(String(here.code), '1', 'and the session goes on where it was opened');

        // The client decides which id it sends under which cookie name: the id of this folder's session,
        // sent under the other folder's name, must not be its user (Admin A, id 1) there either.
        const cookieName = async (f) => {
            const client = new Client(f);
            await client.post({ a: 'userCheckLogin' });
            return [...client.cookies.keys()].find((key) => key.startsWith('FTSESS'));
        };
        const ownName = await cookieName(folder), otherName = await cookieName(other);
        assert.notEqual(ownName, otherName);
        const replay = new Client(other);
        replay.cookies.set(otherName, a.cookies.get(ownName));
        const replayed = await replay.post({ a: 'userCheckLogin' });
        assert.equal(String(replayed.code), '0', 'a session sent under another folder\'s cookie name must be no session there: ' + JSON.stringify(replayed).slice(0, 200));
        const still = await a.post({ a: 'userCheckLogin' });
        assert.equal(String(still.code), '1', 'and the session it was taken from goes on');
    });

    test('a change of the video source changes the version of every annotation file it rewrites', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        const before = readJSON(annotationIndexFile(folder)).annotationfiles['1'].lastchanged;
        const changed = await a.post({ a: 'updateAnnotationSources', hypervideoID: '1', newSourcePath: 'contract-test.mp4' });
        assert.equal(String(changed.code), '0', JSON.stringify(changed));
        const after = readJSON(annotationIndexFile(folder)).annotationfiles['1'].lastchanged;
        assert.notEqual(String(after), String(before), 'the owner\'s next save must meet a new version');
    });

    test('tags: any signed-in user adds one; only admins change and delete them, a tag in use only when asked to', async () => {
        const anonymous = new Client(folder),
              a    = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              b    = await Client.signedIn(folder, 'b@example.org', 'userbuser'),
              file = path.join(folder.dir, 'tagdefinitions.json'),
              code = async (client, params) => String((await client.post(params)).code);
        writeJSON(file, { lecture: { en: { label: 'Lecture', description: '' }, de: { label: 'Vorlesung', description: '' } }, demo: { label: 'Demo' } });

        assert.equal(await code(anonymous, { a: 'tagAdd', tagName: 'x-tag', label: 'X' }), '1');
        const added = await b.post({ a: 'tagAdd', tagName: 'fact-check', label: ' Fact check ', description: '' });
        assert.equal(String(added.code), '0', JSON.stringify(added));
        assert.deepStrictEqual(readJSON(file)['fact-check'], { label: 'Fact check', description: '' });
        const again = await b.post({ a: 'tagAdd', tagName: 'fact-check', label: 'Other' });
        assert.equal(String(again.code), '5', JSON.stringify(again));
        assert.equal(again.response['fact-check'].label, 'Fact check', 'an existing tag is never changed by adding');
        assert.equal(await code(b, { a: 'tagAdd', tagName: 'a"b', label: 'Quote' }), '3');
        assert.equal(await code(b, { a: 'tagAdd', tagName: 'blank', label: '   ' }), '4');
        assert.equal(await code(b, { a: 'tagSet', tagName: 'fact-check', label: 'Mine' }), '1', 'only admins change tags');
        assert.equal(await code(b, { a: 'tagDelete', tagName: 'fact-check' }), '1');
        assert.equal(await code(b, { a: 'tagUsage' }), '1');

        assert.equal(await code(a, { a: 'tagSet', tagName: 'lecture', label: 'Lecture', description: 'Hall' }), '0');
        assert.deepStrictEqual(readJSON(file).lecture, { label: 'Lecture', description: 'Hall' }, 'a label per language becomes one label');

        const items     = fs.readdirSync(path.join(folder.dir, 'hypervideos', '1', 'annotations')).filter((name) => name !== '_index.json')
                            .flatMap((name) => readJSON(path.join(folder.dir, 'hypervideos', '1', 'annotations', name)))
                            .concat(readJSON(hypervideoFile(folder)).contents),
              demoCount = items.filter((item) => (item['frametrail:tags'] || []).includes('demo')).length;
        assert.ok(demoCount > 0, 'the fixture tags items with demo');
        const usage = await a.post({ a: 'tagUsage' });
        assert.deepStrictEqual(usage.response.demo, { count: demoCount, hypervideos: ['1'] }, JSON.stringify(usage));

        const refused = await a.post({ a: 'tagDelete', tagName: 'demo' });
        assert.equal(String(refused.code), '5', JSON.stringify(refused));
        assert.equal(refused.response.count, demoCount);
        assert.equal(await code(a, { a: 'tagDelete', tagName: 'demo', force: '1' }), '0');
        assert.ok(!('demo' in readJSON(file)), 'deleted');
        assert.equal(await code(a, { a: 'tagDelete', tagName: 'fact-check' }), '0', 'a tag nothing uses needs no force');
        assert.equal(await code(a, { a: 'tagDelete', tagName: 'lecture' }), '0');
        assert.equal(fs.readFileSync(file, 'utf8').trim(), '{}', "no tags left is {}, not PHP's []");
    });

    test('viewer variables: any signed-in user declares one; only admins change and delete them; the index keeps its other keys', async () => {
        const anonymous = new Client(folder),
              a     = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              b     = await Client.signedIn(folder, 'b@example.org', 'userbuser'),
              file  = path.join(folder.dir, 'hypervideos', '_index.json'),
              code  = async (client, params) => String((await client.post(params)).code),
              entry = (object) => JSON.stringify(object),
              before = readJSON(file);
        delete before.variables; delete before.id;

        assert.equal(await code(anonymous, { a: 'variableAdd', name: 'region', entry: entry({ label: 'Region' }) }), '1');
        const added = await b.post({ a: 'variableAdd', name: 'region', entry: entry({ label: ' Where you are ', values: [{ value: 'north', label: 'North Coast' }, { value: 'harbour' }], default: null, remember: true, extra: 'kept' }) });
        assert.equal(String(added.code), '0', JSON.stringify(added));
        let index = readJSON(file);
        assert.deepStrictEqual(index.variables.region, { label: 'Where you are', values: [{ value: 'north', label: 'North Coast' }, { value: 'harbour' }], default: null, remember: true, extra: 'kept' });
        assert.match(index.id, /^p-[0-9a-f]{20}$/, 'a library that declares a variable gets an id');
        assert.deepStrictEqual(added.response, { variables: index.variables, id: index.id });
        const id = index.id;

        const again = await b.post({ a: 'variableAdd', name: 'region', entry: entry({ label: 'Other' }) });
        assert.equal(String(again.code), '5', JSON.stringify(again));
        assert.equal(again.response.variables.region.label, 'Where you are', 'a declared variable is never changed by adding');

        for (const name of ['Region', '1st', 'a b', 'a..b', 'x'.repeat(65), '']) {
            assert.equal(await code(b, { a: 'variableAdd', name, entry: entry({ label: 'X' }) }), '3', JSON.stringify(name));
        }
        for (const bad of [{}, { label: '   ' }, { label: 'x'.repeat(81) }, { label: 'X', values: 'north' }, { label: 'X', values: [{ value: ' ' }] },
                           { label: 'X', values: [{ value: 'a' }, { value: 'a' }] }, { label: 'X', values: [{ value: 'a' }], default: 'b' },
                           { label: 'X', default: ['a'] }, { label: 'X', remember: 'yes' }, { label: 'X', description: 5 }]) {
            assert.equal(await code(b, { a: 'variableAdd', name: 'bad', entry: entry(bad) }), '4', JSON.stringify(bad));
        }
        assert.equal(await code(b, { a: 'variableAdd', name: 'bad', entry: 'not json' }), '4');
        assert.equal(await code(b, { a: 'variableAdd', name: 'forecast.sky', entry: entry({ label: 'Sky', remember: false }) }), '0', 'a name in parts; no values: any value');

        assert.equal(await code(b, { a: 'variableSet', name: 'region', entry: entry({ label: 'Mine' }) }), '1', 'only admins change variables');
        assert.equal(await code(b, { a: 'variableDelete', name: 'region' }), '1');
        assert.equal(await code(a, { a: 'variableSet', name: 'region', entry: entry({ label: 'Region', values: [{ value: 'north' }], default: 'north' }) }), '0');
        assert.equal(await code(a, { a: 'variableSet', name: 'level', entry: entry({ label: 'Level' }) }), '0', 'setting declares what is not there');
        index = readJSON(file);
        assert.deepStrictEqual(index.variables.region, { label: 'Region', values: [{ value: 'north' }], default: 'north' });
        assert.deepStrictEqual(Object.keys(index.variables), ['region', 'forecast.sky', 'level']);
        assert.equal(index.id, id, 'the id is made once');

        assert.equal(await code(a, { a: 'variableDelete', name: 'nope' }), '3');
        for (const name of ['region', 'forecast.sky', 'level']) { assert.equal(await code(a, { a: 'variableDelete', name }), '0'); }
        index = readJSON(file);
        assert.match(fs.readFileSync(file, 'utf8'), /"variables": \{\}/, "no variables left is {}, not PHP's []");
        delete index.variables; delete index.id;
        assert.deepStrictEqual(index, before, 'the hypervideos and the overview map are as they were');
    });

    test('tags: a group, a scale, a rank and a colour are set with the text, kept when not sent, removed when empty; other keys of an entry are kept', async () => {
        const a    = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              b    = await Client.signedIn(folder, 'b@example.org', 'userbuser'),
              file = path.join(folder.dir, 'tagdefinitions.json'),
              code = async (client, params) => String((await client.post(params)).code);
        writeJSON(file, { size: { label: 'Field Size', note: 'kept', scale: 'ordinal' } });

        const added = await b.post({ a: 'tagAdd', tagName: 'size-cu', label: 'close-up', description: '', group: 'size', rank: '8', color: '#cf3239' });
        assert.equal(String(added.code), '0', JSON.stringify(added));
        assert.deepStrictEqual(readJSON(file)['size-cu'], { label: 'close-up', description: '', group: 'size', rank: 8, color: '#cf3239' });

        assert.equal(await code(a, { a: 'tagSet', tagName: 'size', label: 'Field Size', description: 'From far to near' }), '0');
        assert.deepStrictEqual(readJSON(file).size, { label: 'Field Size', note: 'kept', scale: 'ordinal', description: 'From far to near' }, 'what is not sent is kept, unknown keys too');

        assert.equal(await code(a, { a: 'tagSet', tagName: 'size-cu', label: 'close-up', description: '', rank: '7.5', color: '', group: '' }), '0');
        assert.deepStrictEqual(readJSON(file)['size-cu'], { label: 'close-up', description: '', rank: 7.5 }, 'empty removes a field');
        assert.equal(await code(a, { a: 'tagSet', tagName: 'size', label: 'Field Size', description: 'From far to near', scale: 'nominal' }), '0');
        assert.ok(!('scale' in readJSON(file).size), 'nominal is the default: not written');

        assert.equal(await code(a, { a: 'tagSet', tagName: 'size', label: 'Field Size', scale: 'interval' }), '4');
        assert.equal(await code(a, { a: 'tagSet', tagName: 'size', label: 'Field Size', rank: 'first' }), '4');
        assert.equal(await code(a, { a: 'tagSet', tagName: 'size', label: 'Field Size', color: 'red; background: url(x)' }), '4');
        assert.equal(await code(b, { a: 'tagAdd', tagName: 'size-x', label: 'x', group: 'a"b' }), '4');
        assert.equal(readJSON(file).size.description, 'From far to near', 'nothing written by a refused change');

        writeJSON(file, {});
    });

    test("empty maps are written as {}, never as PHP's []", async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              b = await Client.signedIn(folder, 'b@example.org', 'userbuser'),
              ok = (answer, what) => assert.equal(String(answer.code), '0', what + ': ' + JSON.stringify(answer)),
              resources  = () => readJSON(path.join(folder.dir, 'resources', '_index.json')).resources,
              indexFile  = path.join(folder.dir, 'hypervideos', '_index.json'),
              configFile = path.join(folder.dir, 'config.json'),
              annotationFile = path.join(folder.dir, 'hypervideos', '1', 'annotations', '1.json');

        assert.deepStrictEqual(folder.setup.hypervideos.hypervideos, {}, 'setup: hypervideos');
        assert.deepStrictEqual(folder.setup.resources.resources, {}, 'setup: resources');

        // New resources: an embed (whose attributes the client sends as {}) and an upload,
        // added to an index that still holds PHP's former [] for no resources. Their ids
        // start past those the fixture's items name, so that they can be deleted below.
        writeJSON(path.join(folder.dir, 'resources', '_index.json'), { 'resources-increment': 1000, resources: [] });
        const clip = await a.post({ a: 'fileUpload', type: 'url', name: 'Clip', description: '',
            attributes: JSON.stringify({ src: 'https://www.youtube.com/watch?v=abcdefghijk', type: 'youtube', attributes: {}, thumb: 'https://img.youtube.com/vi/abcdefghijk/0.jpg' }) });
        ok(clip, 'fileUpload url');
        const form = new FormData();
        form.append('a', 'fileUpload');
        form.append('type', 'image');
        form.append('name', 'Pixel');
        form.append('description', '');
        form.append('file', new Blob([Buffer.from(PIXEL_PNG, 'base64')], { type: 'image/png' }), 'pixel.png');
        const pixel = await a.post(form);
        ok(pixel, 'fileUpload image');
        const clipID = String(clip.response.resId), pixelID = String(pixel.response.resId);
        assert.deepStrictEqual(resources()[clipID].attributes, {}, 'embed');
        assert.deepStrictEqual(resources()[pixelID].attributes, {}, 'upload');

        // Changing or deleting one resource leaves the others' {} as they are.
        ok(await a.post({ a: 'fileUpdate', resourcesID: clipID, name: 'Clip 2', licenseType: '', licenseAttribution: '' }), 'fileUpdate');
        ok(await a.post({ a: 'fileUploadThumb', resourcesID: clipID, thumb: 'data:image/png;base64,' + PIXEL_PNG }), 'fileUploadThumb');
        assert.deepStrictEqual(resources()[pixelID].attributes, {}, 'after fileUpdate and fileUploadThumb');

        // Not deleted while in use by its file: the map background (in the index, or still in
        // config.json) and a poster frame (FrameTrailSerializer.resourceUses is the same rule).
        const pixelSrc     = resources()[pixelID].src,
              indexBefore  = readJSON(indexFile),
              configBefore = readJSON(configFile),
              hvBefore     = readJSON(hypervideoFile(folder)),
              usesOf = async (what) => {
                  const answer = await a.post({ a: 'fileDelete', resourcesID: pixelID });
                  assert.equal(String(answer.code), '5', what + ': ' + JSON.stringify(answer));
                  return answer.used.map((use) => use.type + (use.hypervideoId ? ' ' + use.hypervideoId : ''));
              };
        writeJSON(indexFile, Object.assign({}, indexBefore, { overviewMap: { background: pixelSrc, markers: {} } }));
        assert.deepStrictEqual(await usesOf('map background'), ['overviewMap']);
        writeJSON(indexFile, indexBefore);
        writeJSON(configFile, Object.assign({}, configBefore, { overviewMap: { background: pixelSrc, markers: [] } }));
        assert.deepStrictEqual(await usesOf('map background in config.json'), ['overviewMap']);
        writeJSON(configFile, configBefore);
        writeJSON(hypervideoFile(folder), Object.assign({}, hvBefore, { meta: Object.assign({}, hvBefore.meta, { posterFrame: pixelSrc }) }));
        assert.deepStrictEqual(await usesOf('poster frame'), ['posterFrame 1']);
        writeJSON(hypervideoFile(folder), hvBefore);
        assert.ok(fs.existsSync(path.join(folder.dir, 'resources', pixelSrc)), 'the file is kept');

        ok(await a.post({ a: 'fileDelete', resourcesID: pixelID }), 'fileDelete');
        assert.deepStrictEqual(resources()[clipID].attributes, {}, 'after fileDelete');
        ok(await a.post({ a: 'fileDelete', resourcesID: clipID }), 'fileDelete');
        assert.deepStrictEqual(resources(), {}, 'no resources left');

        // config.json: an extension's empty settings.
        const config = readJSON(configFile);
        ok(await a.post({ a: 'configChange', src: JSON.stringify(Object.assign({}, config, { extensions: [{ name: 'none', settings: {} }] })), baseVersion: String(config.lastchanged) }), 'configChange');
        assert.deepStrictEqual(readJSON(configFile).extensions[0].settings, {}, 'config');
        writeJSON(configFile, config);

        // Annotation files rewritten for a new video source.
        const items = readJSON(annotationFile);
        assert.ok(items.length > 0, 'the fixture has annotations');
        items[0].body['frametrail:attributes'] = {};
        items[0]['frametrail:events'] = {};
        ok(await saveAnnotations(a, '1', items, readJSON(annotationIndexFile(folder)).annotationfiles['1'].lastchanged), 'annotationfileSave');
        ok(await a.post({ a: 'updateAnnotationSources', hypervideoID: '1', newSourcePath: 'empty-maps.mp4' }), 'updateAnnotationSources');
        const rewritten = readJSON(annotationFile)[0];
        assert.equal(rewritten.target.source, 'empty-maps.mp4');
        assert.deepStrictEqual(rewritten.body['frametrail:attributes'], {}, 'annotation attributes');
        assert.deepStrictEqual(rewritten['frametrail:events'], {}, 'annotation events');

        // The hypervideo index: the map's markers through add, clone and delete.
        const map = readJSON(indexFile).overviewMap;
        ok(await a.post({ a: 'overviewMapChange', src: JSON.stringify({ background: '', markers: {} }), baseVersion: map ? String(map.lastchanged) : '' }), 'overviewMapChange');
        const hv = readJSON(hypervideoFile(folder));
        hv.meta.name = 'Empty maps';
        const added = await a.post({ a: 'hypervideoAdd', src: JSON.stringify(hv) });
        ok(added, 'hypervideoAdd');
        const cloned = await b.post({ a: 'hypervideoClone', hypervideoID: String(added.newHypervideoID), src: JSON.stringify(hv) });
        ok(cloned, 'hypervideoClone');
        assert.deepStrictEqual(readJSON(indexFile).overviewMap.markers, {}, 'after add and clone');
        // A maker's own annotation file is under their user id, where annotationfileSave writes it: no other file
        const annotationsOf = (id) => {
            const dir = path.join(folder.dir, 'hypervideos', String(id), 'annotations');
            return { index: readJSON(path.join(dir, '_index.json')), files: fs.readdirSync(dir).filter((f) => f !== '_index.json').sort() };
        };
        const addedFiles = annotationsOf(added.newHypervideoID);
        assert.deepStrictEqual(Object.keys(addedFiles.index.annotationfiles), ['1'], 'added by user 1: their entry');
        assert.deepStrictEqual(addedFiles.files, ['1.json']);
        const addedByB = await b.post({ a: 'hypervideoAdd', src: JSON.stringify(hv) });
        ok(addedByB, 'hypervideoAdd by user 2');
        const byB = annotationsOf(addedByB.newHypervideoID);
        assert.deepStrictEqual(Object.keys(byB.index.annotationfiles), ['2'], 'added by user 2: their entry, not "1"');
        assert.deepStrictEqual(byB.files, ['2.json']);
        assert.equal(byB.index.annotationfiles['2'].name, 'User B');
        assert.equal(byB.index.annotationfiles['2'].description, "User B's annotations");
        assert.equal(String(byB.index.annotationfiles['2'].ownerId), '2');
        // Annotations of both users in the added hypervideo; user 2's clone keeps user 2's only, under 2
        ok(await b.post({ a: 'annotationfileSave', hypervideoID: String(added.newHypervideoID), annotationfileID: '2', action: 'save',
            name: 'User B', description: "User B's annotations", hidden: 'false', src: '[]', baseVersion: '0' }), 'annotationfileSave of user 2');
        const cloned2 = await b.post({ a: 'hypervideoClone', hypervideoID: String(added.newHypervideoID), src: JSON.stringify(hv) });
        ok(cloned2, 'hypervideoClone of a hypervideo with two annotation files');
        const clonedFiles = annotationsOf(cloned.newHypervideoID), cloned2Files = annotationsOf(cloned2.newHypervideoID);
        assert.deepStrictEqual(Object.keys(clonedFiles.index.annotationfiles), ['2'], 'the clone\'s annotations are its maker\'s');
        assert.deepStrictEqual(clonedFiles.files, ['2.json']);
        assert.deepStrictEqual(Object.keys(cloned2Files.index.annotationfiles), ['2']);
        assert.deepStrictEqual(cloned2Files.files, ['2.json'], 'the other user\'s file is not copied along');
        for (const id of [cloned2.newHypervideoID, addedByB.newHypervideoID, cloned.newHypervideoID, added.newHypervideoID]) {
            ok(await a.post({ a: 'hypervideoDelete', hypervideoID: String(id), hypervideoName: 'Empty maps' }), 'hypervideoDelete ' + id);
        }
        const index = readJSON(indexFile);
        assert.deepStrictEqual(index.overviewMap.markers, {}, 'after delete');
        assert.deepStrictEqual(index.hypervideos, { 1: './1' });
    });

    test('fileUpload map: 0 is a coordinate, the attributes go along, a bounding box needs four numbers', async () => {
        const a = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              resources = () => readJSON(path.join(folder.dir, 'resources', '_index.json')).resources,
              map = (fields, box) => {
                  const form = new FormData();
                  form.append('a', 'fileUpload');
                  form.append('type', 'map');
                  form.append('description', '');
                  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
                  (box || []).forEach((value) => form.append('boundingBox[]', value));
                  return a.post(form);
              };

        const nullIsland = await map({ name: 'Null Island', lat: '0', lon: '0',
            attributes: JSON.stringify({ zoom: 4, tileStyle: 'dark', marker: {}, controls: { dragging: false } }) }, ['-1', '1', '-1', '1']);
        assert.equal(String(nullIsland.code), '0', JSON.stringify(nullIsland));
        assert.deepStrictEqual(resources()[String(nullIsland.response.resId)].attributes,
            { zoom: 4, tileStyle: 'dark', marker: {}, controls: { dragging: false }, lat: '0', lon: '0', boundingBox: ['-1', '1', '-1', '1'] });

        const typed = await map({ name: 'Typed', lat: '52.5', lon: '13.4' }, ['', '', '', '']);
        assert.equal(String(typed.code), '0', JSON.stringify(typed));
        assert.deepStrictEqual(resources()[String(typed.response.resId)].attributes, { lat: '52.5', lon: '13.4', boundingBox: [] }, 'no attributes sent, an empty bounding box');

        assert.equal(String((await map({ name: 'Nowhere', lat: 'north', lon: '13.4' })).code), '7', 'not a number');
        assert.equal(String((await map({ name: 'Nowhere', lon: '13.4' })).code), '7', 'no lat');

        assert.equal(String((await a.post({ a: 'fileDelete', resourcesID: String(nullIsland.response.resId) })).code), '0');
        assert.equal(String((await a.post({ a: 'fileDelete', resourcesID: String(typed.response.resId) })).code), '0');
    });

    test("annotationfileDelete: the user's own file only, compare-and-swap on its index entry (code 7)", async () => {
        const a   = await Client.signedIn(folder, 'a@example.org', 'adminadmin'),
              b   = await Client.signedIn(folder, 'b@example.org', 'userbuser'),
              dir = path.join(folder.dir, 'hypervideos', '1', 'annotations'),
              code = async (client, params) => String((await client.post(params)).code);

        const saved = await b.post({ a: 'annotationfileSave', hypervideoID: '1', annotationfileID: '2', action: 'save',
            name: 'User B', description: "User B's annotations", hidden: 'false', src: '[]', baseVersion: '0' });
        assert.equal(String(saved.code), '0', JSON.stringify(saved));
        assert.ok(fs.existsSync(path.join(dir, '2.json')));

        const stale = await b.post({ a: 'annotationfileDelete', hypervideoID: '1', baseVersion: String(saved.response.lastchanged - 1) });
        assert.equal(String(stale.code), '7', JSON.stringify(stale));
        assert.ok(fs.existsSync(path.join(dir, '2.json')), 'a stale delete deletes nothing');

        const deleted = await b.post({ a: 'annotationfileDelete', hypervideoID: '1', baseVersion: String(saved.response.lastchanged) });
        assert.equal(String(deleted.code), '0', JSON.stringify(deleted));
        assert.equal(deleted.response.version, '0');
        assert.ok(!fs.existsSync(path.join(dir, '2.json')), 'the file is gone');
        assert.ok(!('2' in readJSON(annotationIndexFile(folder)).annotationfiles), 'and so is its entry');
        assert.ok(fs.existsSync(path.join(dir, '1.json')) && '1' in readJSON(annotationIndexFile(folder)).annotationfiles, "another user's file stays");

        assert.equal(await code(b, { a: 'annotationfileDelete', hypervideoID: '1' }), '5', 'nothing left to delete');
        assert.equal(await code(b, { a: 'annotationfileDelete', hypervideoID: '999' }), '3', 'no such hypervideo');

        assert.equal(await code(a, { a: 'annotationfileDelete', hypervideoID: '1' }), '0', 'without baseVersion');
        assert.deepStrictEqual(readJSON(annotationIndexFile(folder)).annotationfiles, {}, "no files left is {}, not PHP's []");
    });

});

/*
 * What other sites, other schemes and other people's files must not be able to do.
 */
describe('server security (src/_server/)', () => {

    let folder, a, b;
    const resourcesDir = () => path.join(folder.dir, 'resources'),
          resources    = () => readJSON(path.join(resourcesDir(), '_index.json')).resources,
          code         = async (client, params) => String((await client.post(params)).code),
          upload       = (client, fields, bytes, fileName, mime) => {
              const form = new FormData();
              form.append('a', 'fileUpload');
              form.append('description', '');
              Object.entries(fields).forEach(([key, value]) => form.append(key, value));
              form.append('file', new Blob([bytes], { type: mime }), fileName);
              return client.post(form);
          };

    before(async () => {
        folder = await makeDataFolder();
        a = await Client.signedIn(folder, 'a@example.org', 'adminadmin');
        b = await Client.signedIn(folder, 'b@example.org', 'userbuser');
    });

    test('actions that change something are taken by POST only (405); reading works with GET', async () => {
        const name = readJSON(hypervideoFile(folder)).meta.name;
        const get  = (client, params) => raw({ method: 'GET', query: Object.assign({ dataPath: folder.dataPath }, params), client });

        const deleted = await get(a, { a: 'hypervideoDelete', hypervideoID: '1', hypervideoName: name });
        assert.equal(deleted.status, 405, deleted.text);
        assert.equal(String(deleted.json.code), '405');
        assert.match(String(deleted.headers.allow), /POST/);
        assert.ok(fs.existsSync(hypervideoFile(folder)), 'a GET deletes nothing');

        assert.equal((await get(a, { a: 'userLogout' })).status, 405);
        assert.equal(String((await a.post({ a: 'userCheckLogin' })).code), '1', 'and signs nobody out');
        assert.equal((await get(a, { a: 'tagAdd', tagName: 'by-get', label: 'By GET' })).status, 405);
        assert.ok(!('by-get' in readJSON(path.join(folder.dir, 'tagdefinitions.json'))));
        assert.equal((await get(a, { a: 'oembedProxy', url: 'https://embed.bsky.app/oembed?url=x' })).status, 405);
        assert.equal((await get(a, { a: 'importFetch', url: remote + '/data.json' })).status, 405);
        assert.equal((await get(a, { a: 'fileImportFromUrl', url: remote + '/pixel.png', name: 'Pixel' })).status, 405);
        assert.equal((await get(a, { a: 'setupCheck' })).status, 405, 'setupCheck can change folder permissions');
        assert.equal((await get(a, { a: 'setupCheckDetailed' })).status, 405, 'setupCheckDetailed writes the session');
        assert.equal(String((await a.post({ a: 'setupCheck' })).code), '1', 'by POST it answers');
        assert.equal((await get(a, { a: 'someExtensionAction' })).status, 405, 'a name FrameTrail does not know is POST only too');
        assert.equal((await get(a, {})).status, 405, 'and so is no action at all');

        const capabilities = await get(new Client(folder), { a: 'fileGetCapabilities' });
        assert.equal(capabilities.status, 200, capabilities.text);
        assert.equal(String(capabilities.json.code), '0');
        assert.equal(String((await get(a, { a: 'userCheckLogin' })).json.code), '1');
        assert.equal(String((await get(a, { a: 'configVersions' })).json.code), '0');
        assert.equal(String((await get(a, { a: 'tagUsage' })).json.code), '0');
    });

    test('a request from another site that carries the session is refused (403); same origin, no session and API tokens pass', async () => {
        const file = path.join(folder.dir, 'tagdefinitions.json');
        const add  = (id, headers, client = a, more = {}) => raw(Object.assign({ form: { a: 'tagAdd', tagName: id, label: id, dataPath: folder.dataPath }, headers, client }, more));

        const crossSite = await add('cross-site', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' });
        assert.equal(crossSite.status, 403, crossSite.text);
        assert.equal(String(crossSite.json.code), '403');
        const foreignOrigin = await add('foreign-origin', { Origin: 'https://evil.example' });
        assert.equal(foreignOrigin.status, 403, 'without Sec-Fetch-Site, Origin decides: ' + foreignOrigin.text);
        assert.equal((await add('null-origin', { Origin: 'null' })).status, 403);
        assert.equal((await add('other-port', { Origin: 'http://127.0.0.1:1' })).status, 403, 'another port is another origin');
        // Another subdomain or another port of this site: the cookie goes there too, so Origin decides.
        assert.equal((await add('same-site-subdomain', { 'Sec-Fetch-Site': 'same-site', Origin: 'https://other.example' })).status, 403);
        assert.equal((await add('same-site-port', { 'Sec-Fetch-Site': 'same-site', Origin: 'http://127.0.0.1:1' })).status, 403);
        for (const id of ['cross-site', 'foreign-origin', 'null-origin', 'other-port', 'same-site-subdomain', 'same-site-port']) {
            assert.ok(!(id in readJSON(file)), id + ' must not have been added');
        }

        const ok = async (id, headers, client, more) => {
            const answer = await add(id, headers, client, more);
            assert.equal(answer.status, 200, id + ': ' + answer.text);
            assert.equal(String(answer.json.code), '0', id + ': ' + answer.text);
            assert.ok(id in readJSON(file), id);
        };
        await ok('same-origin-header', { Origin: base });
        await ok('same-origin', { 'Sec-Fetch-Site': 'same-origin', Origin: base });
        await ok('typed', { 'Sec-Fetch-Site': 'none' });
        await ok('behind-a-proxy', { Origin: 'https://frametrail.example', 'X-Forwarded-Host': 'frametrail.example' });
        await ok('behind-another-proxy', { Origin: 'https://frametrail.example:8443', Forwarded: 'for=192.0.2.1;host="frametrail.example:8443";proto=https' });
        await ok('no-headers', {});

        // A personal API token: a script, whatever it says about where it comes from.
        const created = await a.post({ a: 'userTokenCreate', label: 'cross-site test' });
        assert.equal(String(created.code), '0', JSON.stringify(created));
        const script = new Client(folder);
        script.bearer = created.response.token;
        await ok('by-token', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }, script);
        // … also when a cookie comes along
        await ok('by-token-and-cookie', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }, script, { cookies: a.cookies });

        // Without the session cookie there is nothing to forge: the action answers as to anybody.
        const nobody = await add('nobody', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }, new Client(folder));
        assert.equal(nobody.status, 200, nobody.text);
        assert.equal(String(nobody.json.code), '1');

        // Reading is not refused.
        const read = await raw({ method: 'GET', query: { a: 'userCheckLogin', dataPath: folder.dataPath }, headers: { 'Sec-Fetch-Site': 'cross-site' }, client: a });
        assert.equal(String(read.json.code), '1', read.text);
    });

    test('server extensions: actions by POST only, routes that change something not from another site', async (t) => {
        const name = 'fttest' + process.pid,
              dir  = path.join(SRC, '_server', 'extensions', name),
              configFile = path.join(folder.dir, 'config.json'),
              config = readJSON(configFile);
        fs.mkdirSync(dir, { recursive: true });
        extensions.push(dir);
        fs.writeFileSync(path.join(dir, 'extension.php'), `<?php
if (!function_exists("ftExtensionStorage")) { http_response_code(404); exit; }
function ftTestTouch($ext) {
    file_put_contents(ftExtensionStorage($ext["name"]) . "/touched.txt", "x", FILE_APPEND);
    return array("status" => "success", "code" => 0, "string" => "touched");
}
return array("actions" => array("fttestTouch" => "ftTestTouch"), "routes" => array("touch" => "ftTestTouch"));
`);
        writeJSON(configFile, Object.assign({}, config, { extensions: [name] }));
        t.after(() => writeJSON(configFile, config));

        const touched = () => { try { return fs.readFileSync(path.join(folder.dir, '.extensions', name, 'touched.txt'), 'utf8').length; } catch (e) { return 0; } };
        const route = (method, headers, client = a) => raw({ method, path: '/_server/extension.php', query: { e: name, r: 'touch', dataPath: folder.dataPath }, headers, client });

        assert.equal((await raw({ method: 'GET', query: { a: 'fttestTouch', dataPath: folder.dataPath }, client: a })).status, 405);
        assert.equal(touched(), 0, 'an action is not run by GET');
        assert.equal(String((await a.post({ a: 'fttestTouch' })).code), '0');
        assert.equal(touched(), 1);
        assert.equal((await raw({ form: { a: 'fttestTouch', dataPath: folder.dataPath }, headers: { 'Sec-Fetch-Site': 'cross-site' }, client: a })).status, 403);
        assert.equal(touched(), 1);

        assert.equal((await route('POST', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        assert.equal((await route('POST', { Origin: 'https://evil.example' })).status, 403);
        assert.equal((await route('DELETE', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        assert.equal(touched(), 1, 'a route is not run for another site');
        assert.equal((await route('POST', { 'Sec-Fetch-Site': 'same-origin' })).status, 200);
        assert.equal((await route('POST', { 'Sec-Fetch-Site': 'cross-site' }, new Client(folder))).status, 200, 'without a session there is nothing to forge');
        assert.equal((await route('GET', { 'Sec-Fetch-Site': 'cross-site' })).status, 200, 'GET routes are for reading');
        assert.equal(touched(), 4);
    });

    test('lookups that make the server fetch need a login', async () => {
        const anonymous = new Client(folder);
        assert.equal(await code(anonymous, { a: 'fileGetUrlInfo', url: remote + '/page.html' }), '1');
        assert.equal(await code(anonymous, { a: 'oembedProxy', url: 'https://embed.bsky.app/oembed?url=x' }), '1');
        assert.equal(await code(anonymous, { a: 'importFetch', url: remote + '/data.json' }), '1');
        assert.equal(await code(anonymous, { a: 'fileImportFromUrl', url: remote + '/pixel.png', name: 'Pixel' }), '1');
        assert.equal(hits['/page.html'] || 0, 0, 'nothing was fetched for them');

        // Signed in: only the hosts the proxy knows, by https.
        assert.equal(await code(a, { a: 'oembedProxy', url: remote + '/data.json' }), '403');
        assert.equal(await code(a, { a: 'oembedProxy', url: 'http://embed.bsky.app/oembed?url=x' }), '403');
        assert.equal(await code(a, { a: 'oembedProxy', url: 'file:///etc/passwd' }), '403');
        assert.equal(await code(a, { a: 'oembedProxy', url: 'https://embed.bsky.app.evil.example/oembed' }), '403');

        const info = await a.post({ a: 'fileGetUrlInfo', url: remote + '/page.html' });
        assert.equal(String(info.code), '0', JSON.stringify(info));
        assert.equal(info.urlInfo.title, 'A page');
        assert.equal(String((await a.post({ a: 'fileGetUrlInfo', url: remote + '/to-metadata' })).code), '1', 'not through a redirect to a private address');

        // The site's name and icon: the name as text, the icon fetched once and given as a small PNG data URL
        const site = await a.post({ a: 'fileGetUrlInfo', url: remote + '/site.html' });
        assert.equal(String(site.code), '0', JSON.stringify(site));
        assert.equal(site.urlInfo.siteName, 'Example Site', 'og:site_name as text');
        assert.match(site.urlInfo.icon, /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, 'the icon as a data URL');
        assert.ok(hits['/missing-touch.png'] >= 1 && hits['/icon.png'] >= 1, 'the next icon after one that is missing');
        const plain = await a.post({ a: 'fileGetUrlInfo', url: remote + '/no-icon.html' });
        assert.equal(plain.urlInfo.siteName, 'Plain App', 'application-name where there is no og:site_name');
        assert.equal(plain.urlInfo.icon, null, 'a script is no icon');
        const framed = await a.post({ a: 'fileGetUrlInfo', url: remote + '/framed.html' });
        assert.equal(framed.embed, 'allowed', JSON.stringify(framed));
        assert.equal(framed.urlInfo.icon, null, 'no icon for a page that may be framed (it is added as a webpage)');
        assert.equal(hits['/framed-icon.png'] || 0, 0, 'its icon is not even fetched');

        // Added as a URL preview, what the client sends back is checked again
        const resources = () => readJSON(path.join(folder.dir, 'resources', '_index.json')).resources,
              addPreview = (attributes) => a.post({ a: 'fileUpload', type: 'url', name: 'Cells', description: '',
                  attributes: JSON.stringify({ src: remote + '/site.html', type: 'urlpreview', attributes }) });
        const added = await addPreview({ description: 'About cells.', siteName: ' Example <i>Site</i> ', icon: site.urlInfo.icon });
        assert.equal(String(added.code), '0', JSON.stringify(added));
        const stored = resources()[String(added.response.resId)].attributes;
        assert.equal(stored.siteName, 'Example Site');
        assert.equal(stored.icon, site.urlInfo.icon);
        const forged = await addPreview({ siteName: ['Example'], icon: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' });
        assert.equal(String(forged.code), '0', JSON.stringify(forged));
        assert.deepStrictEqual(resources()[String(forged.response.resId)].attributes, {}, 'neither a name that is no text nor an icon that is no PNG');
    });

    test('addresses that are not the public internet, by every spelling', () => {
        const run = spawnSync('php', ['-r', `
            error_reporting(E_ALL & ~E_DEPRECATED);
            require ${JSON.stringify(path.join(SRC, '_server', 'functions.incl.php'))};
            $out = array();
            foreach (json_decode($argv[1]) as $address) { $out[$address] = ftAddressIsPublic($address); }
            $out["localhost"] = ftPublicAddresses("localhost") !== null;
            $out["[::1]"] = ftPublicAddresses("[::1]") !== null;
            echo json_encode($out);
        `, JSON.stringify([
            '8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8',
            '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0',
            '100.64.0.1', '100.127.255.254', '192.0.0.8', '198.18.0.1', '198.19.255.254', '224.0.0.1', '255.255.255.255',
            '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', '64:ff9b::a00:1', '64:ff9b::808:808',
            '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '2002:a00:1::1', '2001:db8::1', '2001::1', 'ff02::1',
            'not an address'
        ])], { encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        const result = JSON.parse(run.stdout);
        const expectPublic = ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
        for (const [address, isPublic] of Object.entries(result)) {
            assert.equal(isPublic, expectPublic.includes(address), address);
        }
    });

    test('importFetch: text from a public address, by POST, for a signed-in browser', async () => {
        const fetched = (params, client = a) => client.post(Object.assign({ a: 'importFetch' }, params));

        const data = await fetched({ url: remote + '/redirect-json', accept: 'data' });
        assert.equal(String(data.code), '0', JSON.stringify(data));
        assert.equal(data.status, 200, 'status is the address\'s HTTP status');
        assert.equal(data.url, remote + '/data.json', 'the address after redirects');
        assert.match(data.contentType, /^application\/ld\+json/);
        assert.deepStrictEqual(JSON.parse(data.text), { hello: 'wörld' });
        assert.match(seen['/data.json'].accept, /^application\/ld\+json;profile="http:\/\/iiif\.io\/api\/presentation\/3\/context\.json"/);
        assert.match(seen['/data.json']['user-agent'], /FrameTrail/);

        const page = await fetched({ url: remote + '/page.html', accept: 'page' });
        assert.equal(String(page.code), '0', JSON.stringify(page));
        assert.match(page.text, /<title>A page<\/title>/);
        assert.match(page.text, /Grüße/, 'converted from the character set the server names');
        assert.match(seen['/page.html'].accept, /^text\/html/);

        const vtt = await fetched({ url: remote + '/subs.vtt', accept: 'vtt' });
        assert.equal(String(vtt.code), '0', 'a file without a type that is text: ' + JSON.stringify(vtt));
        assert.ok(vtt.text.startsWith('WEBVTT'), 'without the byte order mark');
        assert.match(seen['/subs.vtt'].accept, /^text\/vtt/);
        await fetched({ url: remote + '/data.json', accept: 'something else' });
        assert.match(seen['/data.json'].accept, /^application\/ld\+json/, 'an unknown accept key asks for data');

        const refused = async (params, reason, codeExpected, what) => {
            const answer = await fetched(params);
            assert.equal(answer.reason, reason, (what || params.url) + ': ' + JSON.stringify(answer));
            assert.equal(String(answer.code), String(codeExpected), JSON.stringify(answer));
            assert.ok(!('text' in answer), 'no text with a failure');
            return answer;
        };
        const binary = await refused({ url: remote + '/pixel.png' }, 'notText', 8);
        assert.equal(binary.contentType, 'image/png');
        await refused({ url: remote + '/script.js' }, 'notText', 8, 'scripts are not passed on');
        await refused({ url: remote + '/untyped-binary' }, 'notText', 8);
        await refused({ url: remote + '/big.txt' }, 'tooLarge', 7);
        await refused({ url: remote + '/big-chunked.txt' }, 'tooLarge', 7, 'counted, whatever Content-Length says');
        const missing = await refused({ url: remote + '/missing' }, 'http', 6);
        assert.equal(missing.status, 404);
        assert.equal(missing.remoteStatus, 404);
        await refused({ url: remote + '/to-metadata' }, 'refused', 2, 'a redirect to a private address');
        await refused({ url: remote + '/to-file' }, 'refused', 2, 'a redirect to a file');
        await refused({ url: remote + '/to-ftp' }, 'refused', 2, 'a redirect to another scheme');
        await refused({ url: remote + '/loop' }, 'network', 10, 'too many redirects');
        await refused({ url: 'http://127.0.0.1:1/' }, 'refused', 2);
        await refused({ url: 'http://localhost/' }, 'refused', 2);
        await refused({ url: 'http://169.254.169.254/latest/meta-data/' }, 'refused', 2);
        await refused({ url: 'http://100.64.0.1/' }, 'refused', 2);
        await refused({ url: 'http://[::ffff:10.0.0.1]/' }, 'refused', 2);
        await refused({ url: 'http://[64:ff9b::a00:1]/' }, 'refused', 2);
        await refused({ url: remote.replace('http://', 'http://user:secret@') + '/data.json' }, 'refused', 2, 'credentials in the URL');
        await refused({ url: 'ftp://example.org/file.json' }, 'refused', 2);
        await refused({ url: 'file:///etc/passwd' }, 'refused', 2);
        await refused({ url: '' }, 'refused', 2);
        await refused({ url: 'http://frametrail-test.invalid/data.json' }, 'dns', 3);

        // Not with a personal API token.
        const created = await a.post({ a: 'userTokenCreate', label: 'import test' });
        const script = new Client(folder);
        script.bearer = created.response.token;
        assert.equal(String((await fetched({ url: remote + '/data.json' }, script)).code), '403');

        // 600 fetches in ten minutes per user; then 429 until the window ends.
        const digest = crypto.createHash('sha256').update('2').digest('hex').slice(0, 32),
              state  = path.join(folder.dir, '.auth', 'ratelimit', 'importFetch', digest);
        assert.equal(String((await fetched({ url: remote + '/data.json' }, b)).code), '0');
        assert.equal(readJSON(state).count, 1, 'counted per user');
        writeJSON(state, { since: Math.floor(Date.now() / 1000), count: 600 });
        const limited = await fetched({ url: remote + '/data.json' }, b);
        assert.equal(limited.httpStatus, 429, JSON.stringify(limited));
        assert.equal(limited.reason, 'rateLimited');
        assert.equal(String(limited.code), '9');
        assert.ok(limited.retryAfter > 0 && limited.retryAfter <= 600);
        assert.equal(String((await fetched({ url: remote + '/data.json' })).code), '0', 'another user is not held up');
        writeJSON(state, { since: Math.floor(Date.now() / 1000) - 601, count: 600 });
        assert.equal(String((await fetched({ url: remote + '/data.json' }, b)).code), '0', 'a new window');
    });

    test('fileImportFromUrl: a media file copied from an address, stored as an upload is', async () => {
        const imported = (params, client = a) => client.post(Object.assign({ a: 'fileImportFromUrl' }, params));

        const pixel = await imported({ url: remote + '/to-pixel', name: 'Imported pixel', description: 'From there', licenseType: 'CC-BY', licenseAttribution: 'Somebody' });
        assert.equal(String(pixel.code), '0', JSON.stringify(pixel));
        const resource = pixel.response.resource;
        assert.equal(resource.type, 'image');
        assert.match(resource.src, /^1_\d+_imported-pixel\.png$/);
        assert.ok(fs.statSync(path.join(resourcesDir(), resource.src)).size > 0);
        assert.deepStrictEqual(resources()[String(pixel.response.resId)], resource, 'the entry of the index is the answer');
        assert.deepStrictEqual(
            Object.assign({}, resource, { src: '', created: 0, thumb: undefined }),
            { name: 'Imported pixel', creator: 'Admin A', creatorId: '1', created: 0, description: 'From there', src: '', type: 'image', attributes: {}, thumb: undefined, licenseType: 'CC-BY', licenseAttribution: 'Somebody' });

        // An MP4 by its content, whatever the server calls it; no FFmpeg is needed for it.
        const clip = await imported({ url: remote + '/clip.mp4', name: 'Imported clip' });
        assert.equal(String(clip.code), '0', JSON.stringify(clip));
        assert.equal(clip.response.resource.type, 'video');
        assert.match(clip.response.resource.src, /\.mp4$/);
        assert.deepStrictEqual(fs.readFileSync(path.join(resourcesDir(), clip.response.resource.src)), MINIMAL_MP4);

        const sound = await imported({ url: remote + '/sound', name: 'Imported sound' });
        assert.equal(String(sound.code), '0', JSON.stringify(sound));
        assert.equal(sound.response.resource.type, 'audio');
        assert.match(sound.response.resource.src, /\.mp3$/);

        const drawing = await imported({ url: remote + '/drawing.svg', name: 'Imported drawing' });
        assert.equal(String(drawing.code), '0', JSON.stringify(drawing));
        const svg = fs.readFileSync(path.join(resourcesDir(), drawing.response.resource.src), 'utf8');
        assert.ok(!/script|onload|alert/i.test(svg), svg);
        assert.match(svg, /linearGradient/);

        const refused = async (params, reason, codeExpected) => {
            const count  = Object.keys(resources()).length,
                  files  = fs.readdirSync(resourcesDir()).length,
                  answer = await imported(params);
            assert.equal(answer.reason, reason, params.url + ': ' + JSON.stringify(answer));
            assert.equal(String(answer.code), String(codeExpected), JSON.stringify(answer));
            assert.equal(Object.keys(resources()).length, count, 'no resource is made');
            assert.equal(fs.readdirSync(resourcesDir()).length, files, 'and no file is left');
            return answer;
        };
        await refused({ url: remote + '/page.html', name: 'A page' }, 'notMedia', 9);
        await refused({ url: remote + '/playlist.m3u8', name: 'A playlist' }, 'notMedia', 9);
        await refused({ url: remote + '/broken.svg', name: 'Broken' }, 'notMedia', 9);
        await refused({ url: remote + '/data.json', name: 'Data' }, 'notMedia', 9);
        await refused({ url: remote + '/to-metadata', name: 'Metadata' }, 'refused', 11);
        await refused({ url: 'http://127.0.0.1:1/x.png', name: 'Local' }, 'refused', 11);
        await refused({ url: 'file:///etc/passwd', name: 'File' }, 'refused', 11);
        assert.equal((await refused({ url: remote + '/missing', name: 'Missing' }, 'http', 4)).remoteStatus, 404);
        await refused({ url: remote + '/pixel.png', name: '' }, 'missing', 8);
        const limit = (await a.post({ a: 'fileGetCapabilities' })).maxUploadBytes;
        if (limit > 0 && limit < BIG_BYTES) {
            await refused({ url: remote + '/big.mp4', name: 'Too big' }, 'tooLarge', 10);
        }

        // Uploads switched off: no copies either.
        const configFile = path.join(folder.dir, 'config.json'), config = readJSON(configFile);
        writeJSON(configFile, Object.assign({}, config, { allowUploads: false }));
        try { await refused({ url: remote + '/pixel.png', name: 'Pixel' }, 'uploadsOff', 20); }
        finally { writeJSON(configFile, config); }

        // As uploads, also with a personal API token.
        const created = await b.post({ a: 'userTokenCreate', label: 'media import test' });
        const script = new Client(folder);
        script.bearer = created.response.token;
        const byToken = await imported({ url: remote + '/pixel.png', name: 'By token' }, script);
        assert.equal(String(byToken.code), '0', JSON.stringify(byToken));
        assert.equal(byToken.response.resource.creatorId, '2');
    });

    test('fileUpload: two files never share a name; stored by what they are, not by what they are sent as', async (t) => {
        // Two uploads within a second, named alike (a name of which sanitize() leaves nothing).
        let first, second;
        for (let attempt = 0; attempt < 5; attempt++) {
            first  = await upload(a, { type: 'image', name: '日本語' }, Buffer.from(PIXEL_PNG, 'base64'), 'pixel.png', 'image/png');
            second = await upload(a, { type: 'image', name: '日本語' }, PIXEL_GIF, 'pixel.gif', 'image/gif');
            assert.equal(String(first.code), '0', JSON.stringify(first));
            assert.equal(String(second.code), '0', JSON.stringify(second));
            if (first.response.resource.created === second.response.resource.created) { break; }
        }
        assert.equal(first.response.resource.created, second.response.resource.created, 'both within one second');
        const third = await upload(a, { type: 'image', name: '日本語' }, Buffer.from(PIXEL_PNG, 'base64'), 'pixel.png', 'image/png');
        const names = [first, second, third].map((answer) => answer.response.resource.src);
        assert.equal(new Set(names).size, 3, names.join(', '));
        names.forEach((name) => assert.ok(fs.statSync(path.join(resourcesDir(), name)).size > 0, name));
        assert.match(names[0], /^1_\d+_file\.png$/, 'named "file" where nothing is left of the name');
        const thumbs = [first, second, third].map((answer) => answer.response.resource.thumb).filter(Boolean);
        assert.equal(new Set(thumbs).size, thumbs.length, 'nor a thumbnail: ' + thumbs.join(', '));

        // The thumbnail the client sends along gets a name of its own, too.
        const withThumb = async () => {
            const form = new FormData();
            form.append('a', 'fileUpload'); form.append('type', 'image'); form.append('name', 'Same'); form.append('description', '');
            form.append('thumb', 'data:image/png;base64,' + PIXEL_PNG);
            form.append('file', new Blob([Buffer.from(PIXEL_PNG, 'base64')], { type: 'image/png' }), 'pixel.png');
            return (await a.post(form)).response.resource;
        };
        const same = [await withThumb(), await withThumb(), await withThumb()];
        assert.equal(new Set(same.map((r) => r.src)).size, 3);
        assert.equal(new Set(same.map((r) => r.thumb)).size, 3);

        // An MP4 sent as "some file" (the Import dialog's media from a zip) is an MP4: stored as it is, with or without FFmpeg.
        const clip = await upload(a, { type: 'video', name: 'Octet clip' }, MINIMAL_MP4, 'clip.mp4', 'application/octet-stream');
        assert.equal(String(clip.code), '0', JSON.stringify(clip));
        assert.match(clip.response.resource.src, /\.mp4$/);
        assert.deepStrictEqual(fs.readFileSync(path.join(resourcesDir(), clip.response.resource.src)), MINIMAL_MP4);
        const sound = await upload(a, { type: 'audio', name: 'Octet sound' }, MINIMAL_MP3, 'sound.mp3', 'application/octet-stream');
        assert.equal(String(sound.code), '0', JSON.stringify(sound));
        const unnamed = await upload(a, { type: 'video', name: 'No extension' }, MINIMAL_MP4, 'clip', 'application/octet-stream');
        assert.equal(String(unnamed.code), '0', 'neither a MIME type nor an extension: ' + JSON.stringify(unnamed));
        assert.equal(unnamed.response.resource.type, 'video');

        // What a file is sent as, it must be.
        assert.equal(String((await upload(a, { type: 'image', name: 'A page' }, Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>'), 'page.png', 'image/png')).code), '9');
        assert.equal(String((await upload(a, { type: 'pdf', name: 'No PDF' }, Buffer.from(PIXEL_PNG, 'base64'), 'pixel.pdf', 'application/pdf')).code), '9');
        assert.equal(String((await upload(a, { type: 'video', name: 'No video' }, Buffer.from(PIXEL_PNG, 'base64'), 'pixel.mp4', 'video/mp4')).code), '9');
        assert.equal(String((await upload(a, { type: 'image', name: 'A script' }, Buffer.from('<?php echo 1;'), 'x.php', 'image/png')).code), '9');
        const pdf = await upload(a, { type: 'pdf', name: 'A PDF' }, Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1'), 'doc.pdf', 'application/pdf');
        assert.equal(String(pdf.code), '0', JSON.stringify(pdf));

        // Other formats are transcoded where FFmpeg is installed, and refused (6) where it is not.
        const ffmpeg  = (await a.post({ a: 'fileGetCapabilities' })).ffmpegAvailable,
              wav     = await upload(a, { type: 'audio', name: 'A wave' }, MINIMAL_WAV, 'sound.wav', 'application/octet-stream');
        if (!ffmpeg) {
            assert.equal(String(wav.code), '6', JSON.stringify(wav));
            t.diagnostic('FFmpeg is not installed: transcoding, video thumbnails and scrub sprites were not run.');
            return;
        }
        const encoders = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout || '';
        if (/libmp3lame/.test(encoders)) {
            assert.equal(String(wav.code), '0', JSON.stringify(wav));
            assert.match(wav.response.resource.src, /\.mp3$/);
            assert.ok(fs.statSync(path.join(resourcesDir(), wav.response.resource.src)).size > 0);
        }
        const made = path.join(folder.dir, 'made.mkv');
        const make = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=160x90:rate=10', '-c:v', 'mpeg4', '-y', made]);
        if (make.status !== 0 || !/libx264/.test(encoders)) {
            t.diagnostic('This FFmpeg cannot make the test video (lavfi, mpeg4) or has no libx264: transcoding a video was not run.');
            return;
        }
        const video = await upload(a, { type: 'video', name: 'A matroska' }, fs.readFileSync(made), 'made.mkv', 'application/octet-stream');
        fs.rmSync(made);
        assert.equal(String(video.code), '0', JSON.stringify(video));
        const stored = video.response.resource;
        assert.match(stored.src, /\.mp4$/);
        assert.equal(fs.readFileSync(path.join(resourcesDir(), stored.src)).subarray(4, 8).toString('latin1'), 'ftyp', 'transcoded to MP4');
        assert.ok(stored.thumb && fs.statSync(path.join(resourcesDir(), stored.thumb)).size > 0, 'with a thumbnail');
        assert.ok(fs.statSync(path.join(resourcesDir(), stored.src.replace(/\.mp4$/, '_scrub.jpg'))).size > 0, 'and a scrub sprite');
        // FFmpeg reads the uploaded file and nothing it names: a playlist is no video.
        const playlist = await upload(a, { type: 'video', name: 'A playlist' }, Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n'), 'list.m3u8', 'video/mp4');
        assert.equal(String(playlist.code), '6', JSON.stringify(playlist));
    });

    test('fileUpload: a thumbnail sent along is taken in any data: form; one that is no picture leaves it to the server', async () => {
        const sent = async (name, thumb) => {
            const answer = await upload(a, { type: 'image', name, thumb }, Buffer.from(PIXEL_PNG, 'base64'), 'pixel.png', 'image/png');
            assert.equal(String(answer.code), '0', JSON.stringify(answer));
            return resources()[String(answer.response.resId)];
        };

        // As a FileReader writes a blob without a type (a file of a zip)
        const untyped = await sent('Untyped thumb', 'data:application/octet-stream;base64,' + PIXEL_GIF.toString('base64'));
        assert.ok(untyped.thumb, JSON.stringify(untyped));
        assert.ok(fs.readFileSync(path.join(resourcesDir(), untyped.thumb)).equals(PIXEL_GIF), 'the picture sent');

        // Not a picture: as if none was sent, the server makes its own (with GD)
        const broken = await sent('Broken thumb', 'data:image/png;base64,' + Buffer.from('<html></html>').toString('base64'));
        const gd = spawnSync('php', ['-r', 'echo extension_loaded("gd") ? 1 : 0;'], { encoding: 'utf8' }).stdout === '1';
        if (gd) {
            assert.ok(broken.thumb, 'the server made one: ' + JSON.stringify(broken));
            assert.ok(fs.readFileSync(path.join(resourcesDir(), broken.thumb)).subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
        } else {
            assert.equal(broken.thumb, undefined);
        }
    });

    test('fileUploadThumb: the new picture is where annotations and overlays find the old one', async () => {
        const thumbOf = (resource) => fs.readFileSync(path.join(resourcesDir(), resource.thumb));
        const made = async (name) => {
            const answer = await upload(a, { type: 'image', name, thumb: 'data:image/png;base64,' + PIXEL_PNG }, PIXEL_GIF, 'pixel.gif', 'image/gif');
            assert.equal(String(answer.code), '0', JSON.stringify(answer));
            return String(answer.response.resId);
        };

        // Items keep a copy of their resource's thumb: a new thumbnail goes into the same file.
        const first = await made('Thumb one'), before = resources()[first].thumb;
        const changed = await a.post({ a: 'fileUploadThumb', resourcesID: first, thumb: 'data:image/png;base64,' + PIXEL_GIF.toString('base64') });
        assert.equal(String(changed.code), '0', JSON.stringify(changed));
        assert.equal(resources()[first].thumb, before, 'the same file');
        assert.ok(thumbOf(resources()[first]).equals(PIXEL_GIF), 'holding the new picture');

        // A file two resources share (made before names were reserved) is not the one resource's to change.
        const second = await made('Thumb two');
        const index = readJSON(path.join(resourcesDir(), '_index.json'));
        index.resources[second].thumb = before;
        writeJSON(path.join(resourcesDir(), '_index.json'), index);
        const shared = await a.post({ a: 'fileUploadThumb', resourcesID: second, thumb: 'data:image/png;base64,' + PIXEL_PNG });
        assert.equal(String(shared.code), '0', JSON.stringify(shared));
        assert.notEqual(resources()[second].thumb, before, 'a file of its own');
        assert.ok(thumbOf(resources()[first]).equals(PIXEL_GIF), 'the other resource keeps its picture');
        assert.ok(thumbOf(resources()[second]).equals(Buffer.from(PIXEL_PNG, 'base64')));

        // Pictures only.
        const page = await a.post({ a: 'fileUploadThumb', resourcesID: second, thumb: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') });
        assert.equal(String(page.code), '9', JSON.stringify(page));
        assert.ok(thumbOf(resources()[second]).equals(Buffer.from(PIXEL_PNG, 'base64')), 'unchanged');
    });

    test('fileUpload: an SVG is stored without script; a URL resource is an http(s) address', async () => {
        const svg = await upload(a, { type: 'image', name: 'Drawing' }, Buffer.from(ACTIVE_SVG), 'drawing.svg', 'image/svg+xml');
        assert.equal(String(svg.code), '0', JSON.stringify(svg));
        assert.match(svg.response.resource.src, /\.svg$/);
        const stored = fs.readFileSync(path.join(resourcesDir(), svg.response.resource.src), 'utf8');
        for (const gone of [/<script/i, /onload/i, /onclick/i, /alert/, /foreignObject/i, /javascript:/i, /evil\.example/, /<iframe/i, /@import/, /xml-stylesheet/, /<!DOCTYPE/, /<!ENTITY/, /&xxe;/, /attributeName="href"/]) {
            assert.ok(!gone.test(stored), String(gone) + ' in ' + stored);
        }
        for (const kept of [/<linearGradient id="g"/, /fill="url\(#g\)"/, /mask="url\('#shape'\)"/, /<use (xlink:)?href="#shape"/, /<style>\s*\.a\s*\{\s*fill: red;?\s*\}\s*<\/style>/, /data:image\/png;base64,/, /<image [^>]*href="https:\/\/pictures\.example\/a\.png"/, /<a [^>]*href="https:\/\/frametrail\.org\/"/, /<title>Drawing<\/title>/, /<animate attributeName="opacity"/]) {
            assert.match(stored, kept);
        }

        // Illustrator writes its namespaces as entities: plain ones are filled in, others are not (and the file is no SVG without them).
        const entities = (more) => Buffer.from('<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n' + more + ']>\n<svg xmlns="&ns_svg;"><path d="M0,0h1v1z"/><text>&ns_svg;</text></svg>');
        const illustrator = await upload(a, { type: 'image', name: 'Illustrator' }, entities(''), 'ai.svg', 'image/svg+xml');
        assert.equal(String(illustrator.code), '0', JSON.stringify(illustrator));
        assert.match(fs.readFileSync(path.join(resourcesDir(), illustrator.response.resource.src), 'utf8'), /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"><path d="M0,0h1v1z"\/>/);
        assert.equal(String((await upload(a, { type: 'image', name: 'A file as entity' }, entities('<!ENTITY xxe SYSTEM "file:///etc/passwd">\n'), 'xxe.svg', 'image/svg+xml')).code), '9');
        assert.equal(String((await upload(a, { type: 'image', name: 'Entities of entities' }, entities('<!ENTITY a "aaaaaaaaaa">\n<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">\n'), 'laughs.svg', 'image/svg+xml')).code), '9');

        assert.equal(String((await upload(a, { type: 'image', name: 'Broken' }, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>'), 'broken.svg', 'image/svg+xml')).code), '9');
        assert.equal(String((await upload(a, { type: 'image', name: 'No drawing' }, Buffer.from('<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>'), 'page.svg', 'image/svg+xml')).code), '9');
        assert.equal(String((await upload(a, { type: 'image', name: 'No namespace' }, Buffer.from('<svg><circle r="1"/></svg>'), 'bare.svg', 'image/svg+xml')).code), '9', 'not an SVG to a browser either');

        const url = (src) => a.post({ a: 'fileUpload', type: 'url', name: 'A link', description: '', attributes: JSON.stringify({ src, type: 'webpage', attributes: {} }) });
        for (const src of ['javascript://example.org/%0Aalert(1)', 'data://text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'ftp://example.org/file', 'vbscript://x', 'https://', 'example.org/page']) {
            assert.equal(String((await url(src)).code), '11', src);
        }
        assert.equal(String((await url('https://example.org/page')).code), '0');
        assert.equal(String((await url('HTTP://example.org/page')).code), '0');
    });

    test('hypervideos: a JSON object, whose author is who is signed in', async () => {
        const hv = readJSON(hypervideoFile(folder));
        hv.meta.name = 'By B';
        hv.meta.creator = 'Admin A';
        hv.meta.creatorId = '1';
        // What a re-encoded document must keep: empty maps and lists, numbers, text.
        hv.keep = { map: {}, list: [], nested: { map: {}, list: [{}] }, numbers: [0, -1, 0.1, 12.5, 1e21, 1.5e-7, 1788942480663, 9007199254740993], text: 'Grüße / "quoted" \\   🎬 <b>', nothing: null, yes: true, '': 'empty key' };

        for (const src of ['"a string, not a document"', '[1, 2, 3, 4, 5, 6]', '12345678901', 'null', '{"meta": {"name": "Unfinished"', '']) {
            const refused = await b.post({ a: 'hypervideoAdd', src });
            assert.equal(refused.httpStatus, 200, src + ': ' + JSON.stringify(refused));
            assert.equal(String(refused.code), '4', src + ': ' + JSON.stringify(refused));
        }
        assert.deepStrictEqual(readJSON(path.join(folder.dir, 'hypervideos', '_index.json')).hypervideos, { 1: './1' }, 'nothing was added');

        const added = await b.post({ a: 'hypervideoAdd', src: JSON.stringify(hv, null, 4) });
        assert.equal(String(added.code), '0', JSON.stringify(added));
        const id = String(added.newHypervideoID), file = path.join(folder.dir, 'hypervideos', id, 'hypervideo.json');
        const stored = readJSON(file);
        assert.equal(stored.meta.creatorId, '2', 'the author is who added it, whatever the document says');
        assert.equal(stored.meta.creator, 'User B');
        hv.meta.creator = 'User B';
        hv.meta.creatorId = '2';
        assert.deepStrictEqual(stored, hv, 'and nothing else of the document changed');
        assert.match(fs.readFileSync(file, 'utf8'), /"map": \{\}/, '{} stays {}');
        assert.deepStrictEqual(JSON.parse(added.response), hv, 'the answer is the document as stored');

        // Changing it: its author stays its author, unless an admin says otherwise.
        const change = (client, edit, src) => {
            const doc = readJSON(file), version = doc.meta.lastchanged;
            edit(doc);
            return client.post({ a: 'hypervideoChange', hypervideoID: id, src: src === undefined ? JSON.stringify(doc, null, 4) : src, baseVersion: String(version) });
        };
        assert.equal(String((await change(b, (doc) => { doc.meta.description = 'Mine'; })).code), '0');
        assert.equal(String((await change(b, (doc) => { doc.meta.creatorId = '1'; })).code), '5', 'not given to somebody else');
        assert.equal(String((await change(b, (doc) => { delete doc.meta.creatorId; })).code), '5', 'nor to nobody');
        assert.equal(String((await change(b, (doc) => { doc.meta.creatorId = 2; })).code), '0', 'the same id as a number is the same author');
        for (const src of ['"a string that is long enough"', '[1, 2, 3, 4, 5, 6, 7, 8]', '{"meta": {"name": "Unfinished", "creatorId": "2"', '123456789012345']) {
            assert.equal(String((await change(b, () => {}, src)).code), '6', src);
        }
        const after = readJSON(file);
        assert.equal(String(after.meta.creatorId), '2');
        assert.equal(after.meta.description, 'Mine', 'the file is still the document');
        assert.equal(String((await change(a, (doc) => { doc.meta.creatorId = '3'; doc.meta.creator = 'Admin C'; })).code), '0', 'an admin can');
        assert.equal(readJSON(file).meta.creatorId, '3');
        assert.equal(String((await change(b, (doc) => { doc.meta.description = 'Still mine?'; })).code), '5', 'and then it is no longer B\'s');

        // A clone is its maker's.
        const cloned = await b.post({ a: 'hypervideoClone', hypervideoID: id, src: JSON.stringify(Object.assign({}, hv, { meta: Object.assign({}, hv.meta, { name: 'Clone', creator: 'Admin A', creatorId: '1' }) })) });
        assert.equal(String(cloned.code), '0', JSON.stringify(cloned));
        const clone = readJSON(path.join(folder.dir, 'hypervideos', String(cloned.newHypervideoID), 'hypervideo.json'));
        assert.equal(clone.meta.creatorId, '2');
        assert.equal(clone.meta.creator, 'User B');
        assert.deepStrictEqual(clone.keep, hv.keep);
        assert.equal(String((await b.post({ a: 'hypervideoClone', hypervideoID: id, src: '[1, 2, 3]' })).code), '4');

        assert.equal(String((await a.post({ a: 'hypervideoDelete', hypervideoID: String(cloned.newHypervideoID), hypervideoName: 'Clone' })).code), '0');
        assert.equal(String((await a.post({ a: 'hypervideoDelete', hypervideoID: id, hypervideoName: 'By B' })).code), '0');
    });

    test('dataExport and serve.php: no dotfiles, and files as what their type says', async (t) => {
        fs.writeFileSync(path.join(folder.dir, '.htaccess-test'), 'secret');
        fs.writeFileSync(path.join(folder.dir, 'resources', '.hidden'), 'secret');
        fs.mkdirSync(path.join(folder.dir, 'hypervideos', '1', '.cache'), { recursive: true });
        fs.writeFileSync(path.join(folder.dir, 'hypervideos', '1', '.cache', 'x.json'), '{}');
        t.after(() => {
            fs.rmSync(path.join(folder.dir, '.htaccess-test'), { force: true });
            fs.rmSync(path.join(folder.dir, 'resources', '.hidden'), { force: true });
            fs.rmSync(path.join(folder.dir, 'hypervideos', '1', '.cache'), { recursive: true, force: true });
        });

        const zip = await raw({ method: 'GET', query: { a: 'dataExport', dataPath: folder.dataPath }, client: new Client(folder) });
        if (zip.status === 200 && /^application\/zip/.test(String(zip.headers['content-type']))) {
            const names = [];
            for (let at = zip.body.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); at >= 0; at = zip.body.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at + 46)) {
                names.push(zip.body.subarray(at + 46, at + 46 + zip.body.readUInt16LE(at + 28)).toString('utf8'));
            }
            assert.ok(names.includes('_data/config.json') && names.includes('_data/hypervideos/1/hypervideo.json'), names.join(', '));
            assert.deepStrictEqual(names.filter((name) => name.split('/').some((part) => part.startsWith('.'))), [], 'nothing whose name starts with a dot');
            assert.ok(!names.includes('_data/users.json'));
        } else {
            t.diagnostic('dataExport: PHP has no ZipArchive here; the export was not checked.');
        }

        const svg = await upload(a, { type: 'image', name: 'Served' }, Buffer.from(ACTIVE_SVG), 'drawing.svg', 'image/svg+xml');
        const serve = (file) => raw({ method: 'GET', path: '/_server/serve.php', query: { file, dataPath: folder.dataPath }, client: a });
        const drawing = await serve('resources/' + svg.response.resource.src);
        assert.equal(drawing.status, 200, drawing.text);
        assert.equal(drawing.headers['content-type'], 'image/svg+xml');
        assert.equal(drawing.headers['x-content-type-options'], 'nosniff');
        assert.match(String(drawing.headers['content-security-policy']), /^sandbox; default-src 'none'/);
        const json = await serve('config.json');
        assert.equal(json.headers['x-content-type-options'], 'nosniff');
        assert.ok(!('content-security-policy' in json.headers));
        assert.equal((await serve('.htaccess-test')).status, 403);
        assert.equal((await serve('resources/.hidden')).status, 403);
    });

    test('userRegister: past the twelve colours, a new user gets the colour the fewest have', async () => {
        // A folder of its own, so that the others keep their three users
        const many = await makeDataFolder(),
              users = () => readJSON(path.join(many.dir, 'users.json')).user,
              DEFAULT = ['597081', '339966', '16a09c', 'cd4436', '0073a6', '8b5180', '999933', 'CC3399', '7f8c8d', 'ae764d', 'cf910d', 'b85e02'];
        assert.deepStrictEqual(Object.values(users()).map((u) => u.color), DEFAULT.slice(0, 3), 'the first three in order');
        for (let n = 4; n <= 14; n++) {
            const answer = await new Client(many).post({ a: 'userRegister', name: 'User ' + n, mail: 'user' + n + '@example.org', passwd: 'useruser' + n });
            assert.equal(String(answer.code), '0', 'user ' + n + ': ' + JSON.stringify(answer));
        }
        const colors = Object.values(users()).map((u) => u.color);
        assert.equal(colors.length, 14);
        assert.deepStrictEqual(colors.slice(0, 12), DEFAULT, 'each colour once');
        assert.deepStrictEqual(colors.slice(12), ['597081', '339966'], 'then the least used, in order');
    });

});
