/*
 * FrameTrail's tests: the fixtures in tests/fixtures/ against the JSON Schemas
 * in schemas/ (with FrameTrailSchema), through FrameTrailSerializer and
 * FrameTrailLint, plus unit tests of FrameTrailSchema, FrameTrailSerializer,
 * FrameTrailHTMLFormat, FrameTrailMarkup, FrameTrailImport, FrameTrailLint, FrameTrailKeyframes, FrameTrailWebVTT,
 * FrameTrailRingLayout, FrameTrailAreaOpening, FrameTrailFit, FrameTrailAnnotationList, FrameTrailQuiz and FrameTrailPairing, the pairing broker contract against the stub in
 * scripts/pairing-broker.mjs, and the storage adapters of a local folder and
 * a project file against an in-memory File System Access API.
 * No dependencies, Node 20 or later:
 *
 *     node tests/run-js.mjs
 *     node tests/run-js.mjs --data=path/to/_data   # also check a _data folder of your own (lint findings are listed, not failed)
 *
 * tests/README.md describes the fixtures and the rules a runner in another
 * language applies to them.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { extractExamples, serialize, FIXTURES_DIR as EXAMPLE_FIXTURES } from './extract-examples.mjs';
import { bundleSchemas, typesDoc, OUTPUT as SCHEMA_BUNDLE, TYPES_OUTPUT } from '../scripts/bundle-schemas.mjs';
import { createBroker } from '../scripts/pairing-broker.mjs';

const require  = createRequire(import.meta.url);
const ROOT     = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');

const Schema     = require('../src/_shared/frametrail-core/schema/FrameTrailSchema.js');
const Serializer = require('../src/_shared/frametrail-core/serialization/FrameTrailSerializer.js');
const Keyframes  = require('../src/_shared/frametrail-core/serialization/FrameTrailKeyframes.js');
const RingLayout = require('../src/_shared/frametrail-core/layout/FrameTrailRingLayout.js');
const AreaOpening = require('../src/_shared/frametrail-core/layout/FrameTrailAreaOpening.js');
const Fit        = require('../src/_shared/frametrail-core/layout/FrameTrailFit.js');
const AnnotationList = require('../src/_shared/frametrail-core/annotations/FrameTrailAnnotationList.js');
const HTMLFormat = require('../src/_shared/frametrail-core/serialization/FrameTrailHTMLFormat.js');
const Markup     = require('../src/_shared/frametrail-core/markup/FrameTrailMarkup.js');
const Import     = require('../src/_shared/frametrail-core/serialization/FrameTrailImport.js');
const fflate     = require('../src/_lib/fflate/fflate.min.js');
const Lint       = require('../src/_shared/frametrail-core/serialization/FrameTrailLint.js');
const WebVTT     = require('../src/_shared/frametrail-core/serialization/FrameTrailWebVTT.js');
const Pairing    = require('../src/_shared/frametrail-core/pairing/FrameTrailPairing.js');
const Quiz       = require('../src/_shared/frametrail-core/quiz/FrameTrailQuiz.js');
const Transition = require('../src/_shared/frametrail-core/transition/FrameTrailTransition.js');
const Variables  = require('../src/_shared/frametrail-core/variables/FrameTrailVariables.js');

const NOW = 1999999999999;

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const clone    = (value) => JSON.parse(JSON.stringify(value));
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);


/* ---------------------------------------------------------------------- */
/*  Schemas                                                               */
/* ---------------------------------------------------------------------- */

function schemaFiles(dir = path.join(ROOT, 'schemas'), rel = '') {
    return fs.readdirSync(path.join(dir, rel)).sort().flatMap((name) => {
        const file = rel ? rel + '/' + name : name;
        if (fs.statSync(path.join(dir, file)).isDirectory()) { return schemaFiles(dir, file); }
        return name.endsWith('.schema.json') ? [file] : [];
    });
}

const SCHEMA_FILES = schemaFiles();

// Throws when a schema uses a keyword outside the subset or a $ref that resolves to nothing.
const validator = Schema.create(SCHEMA_FILES.map((file) => readJSON(path.join(ROOT, 'schemas', file))));

function formatErrors(errors, indent = '    ') {
    return errors.map((e) => indent + (e.path || '(document)') + ': ' + e.message).join('\n');
}

const byPathAndMessage = (a, b) => (a.path + '\u0000' + a.message).localeCompare(b.path + '\u0000' + b.message);

const lintValidator = Schema.create([Lint.RESULT_SCHEMA]);

// A lint result follows FrameTrailLint.RESULT_SCHEMA, and errors and warnings count its findings.
function checkLintResult(result) {
    assert.deepStrictEqual(lintValidator.validate('lint-result.schema.json', result), [], 'the result follows FrameTrailLint.RESULT_SCHEMA');
    assert.equal(result.errors, result.findings.filter((finding) => finding.severity === 'error').length, 'errors counts the errors');
    assert.equal(result.warnings, result.findings.filter((finding) => finding.severity === 'warning').length, 'warnings counts the warnings');
}


/* ---------------------------------------------------------------------- */
/*  Round trips                                                           */
/* ---------------------------------------------------------------------- */

/*
 * What serialize(parse(x)) has to give for a stored document x. Only these
 * parts may differ from x, everything else is kept as stored, key order
 * included (a key x lacks is added at the end of its object):
 *
 * - an item's @context is the current context;
 * - an item's created is the ISO 8601 form of the stored value, made unique
 *   within its group by moving a value already taken (a missing one counts
 *   as 0) on by 1 ms, in order. Groups: a hypervideo's overlays, its code
 *   snippets; an annotation file's annotations per creator id;
 * - hypervideo.json: meta.lastchanged is the time of the save, and contents
 *   lists the overlays, then the code snippets, then items of any other
 *   frametrail:type, each in stored order.
 */
function normalizedItems(items, groupOf) {

    const taken = {};

    return items.map((stored) => {
        const item  = clone(stored),
              group = groupOf ? String(groupOf(item)) : '',
              used  = taken[group] || (taken[group] = new Set());
        let ms = (item.created == null || item.created === '') ? NaN : new Date(item.created).getTime();
        if (!isFinite(ms)) { ms = 0; }
        while (used.has(ms)) { ms += 1; }
        used.add(ms);
        item['@context'] = clone(Serializer.CONTEXT);
        item.created = new Date(ms).toISOString();
        return item;
    });

}

function expectedHypervideo(stored, now) {

    const expected = clone(stored),
          contents = Array.isArray(stored.contents) ? stored.contents : [],
          ofType   = (type) => contents.filter((item) => isObject(item) && item['frametrail:type'] === type);

    if (isObject(expected.meta)) { expected.meta.lastchanged = now; }

    expected.contents = normalizedItems(ofType('Overlay'))
        .concat(normalizedItems(ofType('CodeSnippet')))
        .concat(clone(contents.filter((item) => !isObject(item) || ['Overlay', 'CodeSnippet'].indexOf(item['frametrail:type']) < 0)));

    return expected;

}

function expectedAnnotationFile(stored) {
    return normalizedItems(stored, (item) => (isObject(item.creator) ? item.creator.id : undefined));
}

function expectedItem(stored) {
    const item = clone(stored),
          ms   = new Date(item.created).getTime();
    item['@context'] = clone(Serializer.CONTEXT);
    if (isFinite(ms)) { item.created = new Date(ms).toISOString(); }
    return item;
}

// Where two JSON values differ, as readable lines (at most `limit`).
function differences(expected, actual, limit = 8) {

    const lines = [];

    (function walk(a, b, where) {
        if (lines.length >= limit || JSON.stringify(a) === JSON.stringify(b)) { return; }
        if (isObject(a) && isObject(b)) {
            const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
            keys.forEach((key) => walk(a[key], b[key], where + '/' + key));
            if (!lines.length && Object.keys(a).join('\u0000') !== Object.keys(b).join('\u0000')) {
                lines.push((where || '(document)') + ': key order ' + JSON.stringify(Object.keys(b)) + ', expected ' + JSON.stringify(Object.keys(a)));
            }
            return;
        }
        if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
            a.forEach((item, i) => walk(item, b[i], where + '/' + i));
            return;
        }
        const show = (value) => (value === undefined ? '(missing)' : JSON.stringify(value).slice(0, 100));
        lines.push((where || '(document)') + ': ' + show(b) + ', expected ' + show(a));
    })(expected, actual, '');

    return lines;

}

// A failure message for a document that is not what was expected, or null.
function mismatch(expected, actual, what) {
    if (JSON.stringify(expected) === JSON.stringify(actual)) { return null; }
    return what + '\n' + differences(expected, actual).map((line) => '    ' + line).join('\n');
}

function roundTripHypervideo(stored) {

    const problems = [],
          model    = Serializer.parseHypervideo(stored),
          written  = Serializer.serializeHypervideo(model, { now: NOW });

    problems.push(mismatch(expectedHypervideo(stored, NOW), written, 'serialize(parse(x)) differs from x:'));
    problems.push(mismatch(written, Serializer.serializeHypervideo(Serializer.parseHypervideo(written), { now: NOW }), 'a second round changes it:'));

    const invalid  = validator.validate('hypervideo.schema.json', written),
          exported = Serializer.serializeHypervideo(model, { now: NOW, purpose: 'export', sourcePath: 'video.mp4', subtitles: {} }),
          invalidExport = validator.validate('hypervideo.schema.json', exported);
    if (invalid.length) { problems.push('the written hypervideo is invalid:\n' + formatErrors(invalid)); }
    if (invalidExport.length) { problems.push('the exported hypervideo is invalid:\n' + formatErrors(invalidExport)); }

    return problems.filter(Boolean);

}

function roundTripAnnotationFile(stored) {

    const problems = [],
          written  = Serializer.serializeAnnotationFile(Serializer.parseAnnotationFile(stored), {});

    problems.push(mismatch(expectedAnnotationFile(stored), written, 'serialize(parse(x)) differs from x:'));
    problems.push(mismatch(written, Serializer.serializeAnnotationFile(Serializer.parseAnnotationFile(written), {}), 'a second round changes it:'));

    const invalid = validator.validate('annotation-file.schema.json', written);
    if (invalid.length) { problems.push('the written annotation file is invalid:\n' + formatErrors(invalid)); }

    return problems.filter(Boolean);

}

function roundTripItem(stored) {

    const overlay = stored['frametrail:type'] === 'Overlay',
          parse   = overlay ? Serializer.parseOverlay : Serializer.parseCodeSnippet,
          write   = overlay ? Serializer.serializeOverlay : Serializer.serializeCodeSnippet,
          written = write(parse(stored), {});

    return [
        mismatch(expectedItem(stored), written, 'serialize(parse(x)) differs from x:'),
        mismatch(written, write(parse(written), {}), 'a second round changes it:')
    ].filter(Boolean);

}

// The round trip a valid document of a schema goes through, if any.
const ROUND_TRIPS = {
    'hypervideo.schema.json':      roundTripHypervideo,
    'annotation-file.schema.json': roundTripAnnotationFile,
    'content-item.schema.json':    roundTripItem
};


/* ---------------------------------------------------------------------- */
/*  _data folders                                                         */
/* ---------------------------------------------------------------------- */

// The files of a _data folder the tests read: JSON, subtitles and CSS. Not
// users.json, nothing below a folder or file whose name starts with a dot,
// and of resources/ only the index.
function readDataFolder(dir) {

    const files = {};

    (function walk(rel) {
        for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
            const file = rel ? rel + '/' + name : name;
            if (name.startsWith('.') || file === 'users.json') { continue; }
            if (fs.statSync(path.join(dir, file)).isDirectory()) {
                if (file === 'resources') {
                    if (fs.existsSync(path.join(dir, 'resources/_index.json'))) { files['resources/_index.json'] = readJSON(path.join(dir, 'resources/_index.json')); }
                } else {
                    walk(file);
                }
            } else if (name.endsWith('.json')) {
                files[file] = readJSON(path.join(dir, file));
            } else if (/\.(vtt|css)$/.test(name)) {
                files[file] = fs.readFileSync(path.join(dir, file), 'utf8');
            }
        }
    })('');

    return files;

}

// A folder's checks. listFindings: list each hypervideo's lint findings as diagnostics (they never fail).
function checkDataFolder(label, dir, listFindings) {

    describe(label, () => {

        const files = readDataFolder(dir),
              names = Object.keys(files);

        // Problems per JSON file: no schema, or the schema's errors.
        const problems = {};
        for (const file of names.filter((name) => name.endsWith('.json'))) {
            const schema = Serializer.schemaOfFile(file),
                  errors = schema ? validator.validate(schema, files[file]) : [];
            if (!schema) { problems[file] = file + ': no schema for this file'; }
            else if (errors.length) { problems[file] = file + ' (' + schema + ')\n' + formatErrors(errors); }
        }
        const invalid = Object.keys(problems);

        test('every file follows its schema', () => {
            assert.ok(names.some((name) => name.endsWith('hypervideo.json')), 'no hypervideo.json in ' + dir);
            if (invalid.length) { assert.fail(invalid.length + ' file(s) do not follow their schema:\n' + Object.values(problems).join('\n')); }
        });

        test('the files agree with each other (FrameTrailLint.checkFolder)', () => {
            const problems = Lint.checkFolder(files);
            if (problems.length) { assert.fail(problems.length + ' problem(s):\n' + formatErrors(problems)); }
        });

        test('each hypervideo lints, with a result that follows its schema', (t) => {
            if (invalid.length) { t.skip('the folder has invalid files'); return; }
            const project = Serializer.readBundle(files, 'folder');
            for (const id of Object.keys(project.hypervideos)) {
                const result = Lint.run(Lint.partsOf(project, { hypervideoId: id }));
                checkLintResult(result);
                if (listFindings) {
                    for (const finding of result.findings) {
                        t.diagnostic('hypervideo ' + id + ': ' + finding.severity + ' ' + finding.rule + ', ' + finding.kind
                            + (finding.ref !== undefined ? ' ' + finding.ref : '') + (finding.creator !== undefined ? ' of ' + finding.creator : '') + ': ' + finding.message);
                    }
                }
            }
        });

        test('hypervideos and annotation files round-trip through the serializer', () => {
            const failures = [];
            for (const file of names) {
                const schema = Serializer.schemaOfFile(file);
                if (invalid.indexOf(file) >= 0 || (schema !== 'hypervideo.schema.json' && schema !== 'annotation-file.schema.json')) { continue; }
                ROUND_TRIPS[schema](files[file]).forEach((problem) => failures.push(file + ': ' + problem));
            }
            if (failures.length) { assert.fail(failures.join('\n')); }
        });

        test('read as bundles, they follow the bundle schemas and survive writing', (t) => {
            if (invalid.length) { t.skip('the folder has invalid files'); return; }
            const project = Serializer.readBundle(files, 'folder'),
                  errors  = validator.validate('project-bundle.schema.json', project);
            assert.ok(!errors.length, 'project bundle:\n' + formatErrors(errors));
            assert.deepStrictEqual(Serializer.readBundle(Serializer.writeBundle(project, 'folder'), 'folder'), project);
            assert.deepStrictEqual(Serializer.readBundle(Serializer.writeBundle(project, 'html'), 'html'), project);
            for (const id of Object.keys(project.hypervideos)) {
                const bundle = Serializer.readBundle(files, 'folder', { bundle: 'hypervideo', id }),
                      bundleErrors = validator.validate('hypervideo-bundle.schema.json', bundle);
                assert.ok(!bundleErrors.length, 'hypervideo bundle ' + id + ':\n' + formatErrors(bundleErrors));
                assert.deepStrictEqual(Serializer.readBundle(Serializer.writeBundle(bundle, 'folder'), 'folder', { bundle: 'hypervideo', id }), bundle);
                assert.deepStrictEqual(Serializer.readBundle(Serializer.writeBundle(bundle, 'html'), 'html'), bundle);
            }
        });

        test('as a project page, they are edited in place: only the data block changes', (t) => {
            if (invalid.length) { t.skip('the folder has invalid files'); return; }
            const page    = Serializer.writeBundle(Serializer.readBundle(files, 'folder'), 'html', { library: { css: '/* css */', js: '/* js */' }, datapath: './' }),
                  project = HTMLFormat.readProject(page);
            assert.equal(HTMLFormat.writeProject(project.files, page), page);
            project.files['tagdefinitions.json'] = Object.assign({}, project.files['tagdefinitions.json'], { added: { label: 'Added', description: '' } });
            const edited = HTMLFormat.writeProject(project.files, page),
                  start  = page.indexOf('<script type="application/ld+json"'),
                  end    = page.indexOf('</script>', start);
            assert.equal(edited.slice(0, start), page.slice(0, start));
            assert.equal(edited.slice(edited.indexOf('</script>', start)), page.slice(end));
            const bundle = HTMLFormat.parse(edited)[0].bundle,
                  errors = validator.validate('project-bundle.schema.json', bundle);
            assert.ok(!errors.length, formatErrors(errors));
            assert.equal(bundle.tagdefinitions.added.label, 'Added');
        });

    });

}

describe('fixtures/data', () => {
    for (const name of fs.readdirSync(path.join(FIXTURES, 'data')).sort()) {
        if (!name.startsWith('.')) { checkDataFolder(name, path.join(FIXTURES, 'data', name)); }
    }
});

const extraData = process.argv.filter((arg) => arg.startsWith('--data=')).map((arg) => path.resolve(arg.slice('--data='.length)));
if (extraData.length) {
    describe('--data', () => {
        extraData.forEach((dir) => checkDataFolder(path.relative(process.cwd(), dir) || dir, dir, true));
    });
}


/* ---------------------------------------------------------------------- */
/*  Cases: examples/ and cases/                                           */
/* ---------------------------------------------------------------------- */

// A case file: { description, cases: [{ name, schema, data, errors? }] }.
// Without errors a case is valid; valid hypervideos, annotation files and
// content items also round-trip.
function checkCaseFile(label, file) {

    const fixture = readJSON(file);

    describe(label, () => {
        for (const c of fixture.cases) {
            test(c.name, () => {
                const actual   = validator.validate(c.schema, c.data).slice().sort(byPathAndMessage),
                      expected = (c.errors || []).slice().sort(byPathAndMessage);
                assert.deepStrictEqual(actual, expected, expected.length
                    ? 'other errors than expected:\n' + formatErrors(actual)
                    : c.schema + ' rejects it:\n' + formatErrors(actual));
                if (!expected.length && ROUND_TRIPS[c.schema]) {
                    const problems = ROUND_TRIPS[c.schema](c.data);
                    if (problems.length) { assert.fail(problems.join('\n')); }
                }
            });
        }
    });

}

describe('fixtures/examples', () => {

    test('match the data in examples/*.html', () => {
        const extracted = extractExamples(),
              stored    = fs.readdirSync(EXAMPLE_FIXTURES).filter((name) => name.endsWith('.json')).sort(),
              stale     = stored.filter((name) => !extracted[name] || fs.readFileSync(path.join(EXAMPLE_FIXTURES, name), 'utf8') !== serialize(extracted[name])),
              missing   = Object.keys(extracted).filter((name) => stored.indexOf(name) < 0);
        assert.ok(!stale.length && !missing.length,
            'tests/fixtures/examples/ is out of date (' + stale.concat(missing).join(', ') + '): run node tests/extract-examples.mjs');
    });

    for (const name of fs.readdirSync(EXAMPLE_FIXTURES).filter((name) => name.endsWith('.json')).sort()) {
        checkCaseFile(name, path.join(EXAMPLE_FIXTURES, name));
    }

});

describe('fixtures/cases', () => {
    for (const name of fs.readdirSync(path.join(FIXTURES, 'cases')).filter((name) => name.endsWith('.json')).sort()) {
        checkCaseFile(name, path.join(FIXTURES, 'cases', name));
    }
});


/* ---------------------------------------------------------------------- */
/*  Lint: fixtures/lint/                                                  */
/* ---------------------------------------------------------------------- */

const LINT_FIXTURES = path.join(FIXTURES, 'lint');

// Applies a JSON Patch (RFC 6902) with add, remove and replace to a document, in place.
function applyPatch(document, patch) {

    for (const operation of patch) {

        const tokens = operation.path.split('/').slice(1).map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~')),
              last   = tokens.pop(),
              where  = operation.op + ' ' + operation.path;
        let node = document;

        for (const token of tokens) {
            assert.ok(node !== null && typeof node === 'object' && Object.prototype.hasOwnProperty.call(node, token), 'patch: no ' + where);
            node = node[token];
        }
        assert.ok(node !== null && typeof node === 'object', 'patch: no ' + where);
        assert.ok(['add', 'remove', 'replace'].includes(operation.op), 'patch: ' + operation.op + ' is not add, remove or replace');

        if (Array.isArray(node)) {
            const index = (last === '-') ? node.length : Number(last);
            assert.ok(Number.isInteger(index) && index >= 0 && index <= node.length - (operation.op === 'add' ? 0 : 1), 'patch: no ' + where);
            if (operation.op === 'add')         { node.splice(index, 0, clone(operation.value)); }
            else if (operation.op === 'remove') { node.splice(index, 1); }
            else                                { node[index] = clone(operation.value); }
        } else {
            assert.ok(operation.op === 'add' || Object.prototype.hasOwnProperty.call(node, last), 'patch: no ' + where);
            if (operation.op === 'remove') { delete node[last]; }
            else                           { node[last] = clone(operation.value); }
        }

    }

    return document;

}

describe('fixtures/lint', () => {

    const found = new Set(),
          files = fs.readdirSync(LINT_FIXTURES).filter((name) => name.endsWith('.json')).sort(),
          data  = (name) => readJSON(path.join(LINT_FIXTURES, 'data', name + '.json'));

    test('every data set is a valid bundle', () => {
        for (const name of fs.readdirSync(path.join(LINT_FIXTURES, 'data')).filter((name) => name.endsWith('.json'))) {
            const bundle = readJSON(path.join(LINT_FIXTURES, 'data', name)),
                  errors = validator.validate(bundle.bundle === 'project' ? 'project-bundle.schema.json' : 'hypervideo-bundle.schema.json', bundle);
            assert.ok(!errors.length, name + ':\n' + formatErrors(errors));
        }
    });

    for (const file of files) {

        const fixture = readJSON(path.join(LINT_FIXTURES, file));

        describe(file, () => {
            for (const c of fixture.cases) {
                test(c.name, () => {
                    const given   = (key) => (c[key] !== undefined) ? c[key] : fixture[key],
                          bundle  = applyPatch(data(given('data')), c.patch || []),
                          result  = Lint.run(Lint.partsOf(bundle, { hypervideoId: given('hypervideoId'), duration: given('duration') }), c.rules ? { rules: c.rules } : undefined);
                    checkLintResult(result);
                    assert.deepStrictEqual(result.findings, c.findings);
                    result.findings.forEach((finding) => found.add(finding.rule));
                });
            }
        });

    }

    test('every rule is found by some case', () => {
        assert.deepStrictEqual(Lint.RULES.map((rule) => rule.id).filter((id) => !found.has(id)), []);
    });

});


/* ---------------------------------------------------------------------- */
/*  FrameTrailSchema                                                      */
/* ---------------------------------------------------------------------- */

describe('FrameTrailSchema', () => {

    const BASE = 'https://example.org/schemas/';
    const make = (...schemas) => Schema.create(schemas, { base: BASE });
    const one  = (schema) => make(Object.assign({ $id: BASE + 'test.schema.json' }, schema));
    const check = (schema, data) => one(schema).validate('test.schema.json', data);

    test('every schema in schemas/ is named after its $id', () => {
        for (const file of SCHEMA_FILES) {
            assert.equal(readJSON(path.join(ROOT, 'schemas', file)).$id, Schema.BASE + file);
        }
    });

    test('docs/TYPES.md is up to date', () => {
        assert.ok(fs.readFileSync(TYPES_OUTPUT, 'utf8') === typesDoc(),
            path.relative(ROOT, TYPES_OUTPUT) + ' is out of date: run node scripts/bundle-schemas.mjs');
    });

    test('the copy the player loads is up to date and judges the cases alike', () => {
        assert.ok(fs.readFileSync(SCHEMA_BUNDLE, 'utf8') === bundleSchemas(),
            path.relative(ROOT, SCHEMA_BUNDLE) + ' is out of date: run node scripts/bundle-schemas.mjs');
        const bundled = Schema.create(require(SCHEMA_BUNDLE));
        for (const dir of [path.join(FIXTURES, 'cases'), EXAMPLE_FIXTURES]) {
            for (const name of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
                for (const c of readJSON(path.join(dir, name)).cases) {
                    assert.deepStrictEqual(bundled.validate(c.schema, c.data), validator.validate(c.schema, c.data), name + ': ' + c.name);
                }
            }
        }
    });

    test('type: a name or a list; integer is a number without a fraction', () => {
        assert.deepStrictEqual(check({ type: 'string' }, 'x'), []);
        assert.deepStrictEqual(check({ type: 'string' }, 5), [{ path: '', message: 'must be string, is number' }]);
        assert.deepStrictEqual(check({ type: ['string', 'null'] }, null), []);
        assert.deepStrictEqual(check({ type: ['string', 'integer', 'null'] }, []), [{ path: '', message: 'must be string, integer or null, is array' }]);
        assert.deepStrictEqual(check({ type: 'integer' }, 3), []);
        assert.deepStrictEqual(check({ type: 'integer' }, 3.5), [{ path: '', message: 'must be integer, is number' }]);
        assert.deepStrictEqual(check({ type: 'number' }, 3), []);
        assert.deepStrictEqual(check({ type: 'object' }, []), [{ path: '', message: 'must be object, is array' }]);
    });

    test('const and enum compare as JSON: [] is not {}, key order does not matter', () => {
        assert.deepStrictEqual(check({ const: [] }, []), []);
        assert.deepStrictEqual(check({ const: [] }, {}), [{ path: '', message: 'must be []' }]);
        assert.deepStrictEqual(check({ enum: [{ a: 1, b: 2 }] }, { b: 2, a: 1 }), []);
        assert.deepStrictEqual(check({ enum: ['a', null] }, 'b'), [{ path: '', message: 'must be one of "a", null' }]);
    });

    test('bounds, lengths and patterns', () => {
        assert.deepStrictEqual(check({ minimum: 0, maximum: 1 }, 0), []);
        assert.deepStrictEqual(check({ minimum: 0, maximum: 1 }, 1.5), [{ path: '', message: 'must be <= 1' }]);
        assert.deepStrictEqual(check({ minItems: 1, maxItems: 2 }, []), [{ path: '', message: 'must have at least 1 item' }]);
        assert.deepStrictEqual(check({ minItems: 1, maxItems: 2 }, [1, 2, 3]), [{ path: '', message: 'must have at most 2 items' }]);
        assert.deepStrictEqual(check({ pattern: 'b' }, 'abc'), [], 'a pattern needs a match, not a full match');
        assert.deepStrictEqual(check({ pattern: '^b$' }, 'abc'), [{ path: '', message: 'must match the pattern ^b$' }]);
        assert.deepStrictEqual(check({ pattern: '^.$' }, '😀'), [], 'patterns are Unicode-aware');
        assert.deepStrictEqual(check({ minimum: 0, pattern: '^a' }, true), [], 'keywords for other types do not apply');
    });

    test('objects: required, properties, additionalProperties; paths are JSON Pointers', () => {
        const schema = { type: 'object', required: ['a', 'b/c'], properties: { a: { type: 'string' } }, additionalProperties: { type: 'number' } };
        assert.deepStrictEqual(check(schema, { a: 'x', 'b/c': 1, 'd~e': 2 }), []);
        assert.deepStrictEqual(check(schema, { a: 1, 'd~e': 'x' }).sort(byPathAndMessage), [
            { path: '/a', message: 'must be string, is number' },
            { path: '/b~1c', message: 'is required' },
            { path: '/d~0e', message: 'must be number, is string' }
        ]);
        assert.deepStrictEqual(check({ properties: { a: {} }, additionalProperties: false }, { a: 1, b: 2 }), [{ path: '/b', message: 'is not allowed' }]);
        assert.deepStrictEqual(check({ required: ['a'] }, { a: undefined }), [{ path: '/a', message: 'is required' }], 'undefined is no value');
    });

    test('arrays: items', () => {
        assert.deepStrictEqual(check({ items: { type: 'integer' } }, [1, 'x', 3, null]), [
            { path: '/1', message: 'must be integer, is string' },
            { path: '/3', message: 'must be integer, is null' }
        ]);
    });

    test('oneOf: exactly one alternative', () => {
        const schema = { oneOf: [{ type: 'string' }, { type: 'number', minimum: 10 }] };
        assert.deepStrictEqual(check(schema, 'x'), []);
        assert.deepStrictEqual(check(schema, 20), []);
        assert.deepStrictEqual(check({ oneOf: [{ type: 'string' }, { minimum: 10 }] }, 'x'), [{ path: '', message: 'must match exactly one of the alternatives, matches 2' }],
            'minimum does not apply to a string, so both match');
    });

    test('oneOf: a required const property picks the alternative', () => {
        const schema = {
            oneOf: [
                { type: 'object', required: ['kind'], properties: { kind: { const: 'circle' }, r: { type: 'number' } } },
                { type: 'object', required: ['kind'], properties: { kind: { const: 'box' }, w: { type: 'number' } } }
            ]
        };
        assert.deepStrictEqual(check(schema, { kind: 'box', w: 'wide' }), [{ path: '/w', message: 'must be number, is string' }]);
        assert.deepStrictEqual(check(schema, { kind: 'star' }), [{ path: '/kind', message: 'must be one of "circle", "box"' }]);
        assert.deepStrictEqual(check(schema, { r: 1 }), [{ path: '/kind', message: 'is required' }]);
        assert.deepStrictEqual(check(schema, 'circle'), [{ path: '', message: 'must be object, is string' }]);
    });

    test('oneOf: a const that is the same in every alternative does not pick one', () => {
        const schema = {
            oneOf: [
                { type: 'object', required: ['type', 'kind'], properties: { type: { const: 'Shape' }, kind: { const: 'circle' } } },
                { type: 'object', required: ['type', 'kind'], properties: { type: { const: 'Shape' }, kind: { const: 'box' } } }
            ]
        };
        assert.deepStrictEqual(check(schema, { type: 'Shape', kind: 'star' }), [{ path: '/kind', message: 'must be one of "circle", "box"' }]);
    });

    test('oneOf without such a property: the alternatives whose type fits, the one with the fewest errors', () => {
        const emptyList = { description: "PHP's empty object", const: [] };
        const attributes = { oneOf: [{ type: 'object', properties: { size: { type: 'number' }, color: { type: 'string' } } }, emptyList] };
        assert.deepStrictEqual(check(attributes, []), []);
        assert.deepStrictEqual(check(attributes, { size: 'big' }), [{ path: '/size', message: 'must be number, is string' }]);
        assert.deepStrictEqual(check(attributes, [1]), [{ path: '', message: 'must be object, is array' }]);
        const created = { oneOf: [{ type: 'string', pattern: '^[0-9]{4}-' }, { type: 'string', pattern: '^[A-Z][a-z]{2} ' }] };
        assert.deepStrictEqual(check(created, 'yesterday'), [{ path: '', message: 'must match the pattern ^[0-9]{4}-' }], 'a tie goes to the first');
        assert.deepStrictEqual(check(created, 5), [{ path: '', message: 'must be string, is number' }]);
        const shapes = { oneOf: [{ type: 'object', required: ['a', 'b', 'c'] }, { type: 'object', required: ['x'] }] };
        assert.deepStrictEqual(check(shapes, { a: 1 }), [{ path: '/x', message: 'is required' }]);
    });

    test('$ref: in the same document, to another document, relative to the referring $id', () => {
        const validator = make(
            { $id: BASE + 'main.schema.json', $defs: { 'a/b': { type: 'string' } }, properties: {
                local:  { $ref: '#/$defs/a~1b' },
                shared: { $ref: 'common.schema.json#/$defs/count' },
                nested: { $ref: 'sub/thing.schema.json' }
            } },
            { $id: BASE + 'common.schema.json', $defs: { count: { type: 'integer', minimum: 0 } } },
            { $id: BASE + 'sub/thing.schema.json', properties: { n: { $ref: '../common.schema.json#/$defs/count' } } }
        );
        assert.deepStrictEqual(validator.validate('main.schema.json', { local: 'x', shared: 1, nested: { n: 2 } }), []);
        assert.deepStrictEqual(validator.validate('main.schema.json', { local: 1, shared: -1, nested: { n: 'x' } }), [
            { path: '/local', message: 'must be string, is number' },
            { path: '/shared', message: 'must be >= 0' },
            { path: '/nested/n', message: 'must be integer, is string' }
        ]);
        assert.deepStrictEqual(validator.validate('common.schema.json#/$defs/count', -1), [{ path: '', message: 'must be >= 0' }]);
        assert.deepStrictEqual(validator.validate(BASE + 'sub/thing.schema.json', { n: 1 }), [], 'an absolute $id works too');
        assert.equal(validator.has('sub/thing.schema.json'), true);
        assert.equal(validator.has('nothing.schema.json'), false);
        assert.throws(() => validator.validate('nothing.schema.json', {}), /Cannot resolve/);
    });

    test('schemas outside the subset are refused', () => {
        const id = BASE + 'bad.schema.json';
        assert.throws(() => make({ $id: id, anyOf: [{}] }), /Unsupported keyword "anyOf"/);
        assert.throws(() => make({ $id: id, properties: { a: { format: 'date' } } }), /Unsupported keyword "format" at .*#\/properties\/a/);
        assert.throws(() => make({ $id: id, $ref: 'other.schema.json' }), /Cannot resolve "other.schema.json"/);
        assert.throws(() => make({ $id: id, $ref: '#/$defs/missing' }), /Cannot resolve/);
        assert.throws(() => make({ $id: id, type: 'date' }), /Invalid type/);
        assert.throws(() => make({ $id: id, pattern: '(' }), /Invalid pattern/);
        assert.throws(() => make({ $id: id, required: 'a' }), /"required" must be a list/);
        assert.throws(() => make({ $id: id }, { $id: id }), /Two schemas/);
        assert.throws(() => make({ type: 'object' }), /absolute \$id/);
    });

});


/* ---------------------------------------------------------------------- */
/*  FrameTrailSerializer                                                  */
/* ---------------------------------------------------------------------- */

describe('FrameTrailSerializer', () => {

    const legacyContext   = ['http://www.w3.org/ns/anno.jsonld', { frametrail: 'http://frametrail.org/ns/' }];
    const toStringCreated = 'Mon Jul 06 2026 09:36:45 GMT+0200 (Central European Summer Time)';
    const isoPattern      = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

    function overlayItem(created, extra) {
        return Object.assign({
            '@context': legacyContext,
            creator: { nickname: 'demo', type: 'Person', id: '1' },
            created: created, type: 'Annotation', 'frametrail:type': 'Overlay', 'frametrail:tags': [],
            target: { type: 'Video', source: 'video.mp4', selector: { conformsTo: 'http://www.w3.org/TR/media-frags/', type: 'FragmentSelector', value: 't=2,8&xywh=percent:10,20,30,40' } },
            body: { type: 'TextualBody', 'frametrail:type': 'text', format: 'text/html', value: '', 'frametrail:name': 'Hello', 'frametrail:thumb': null,
                    'frametrail:licenseType': null, 'frametrail:licenseAttribution': null, 'frametrail:attributes': { text: '&lt;p&gt;Hi&lt;/p&gt;', custom: 42 } },
            'frametrail:events': {}
        }, extra || {});
    }

    function hypervideo(contents) {
        return {
            meta: { name: 'HV', description: '', thumb: null, creator: 'demo', creatorId: '1', created: 1700000000000, lastchanged: 1700000000001, extraMeta: { keep: true } },
            config: { slidingMode: 'adjust', slidingTrigger: 'key', autohideControls: false, captionsVisible: false, clipTimeVisible: false, theme: '', unknownConfig: 'x',
                      layoutArea: { areaTop: [], areaBottom: [], areaLeft: [], areaRight: [{ type: 'Transcript', name: 'Transcript', transcriptSource: 'en', contentSize: 'large' }] } },
            clips: [{ resourceId: null, src: 'video.mp4', duration: 60, in: 0, out: 0 }],
            globalEvents: [], customCSS: '', contents: contents, chapters: [{ start: 3, title: 'One' }], subtitles: [{ src: 'en.vtt', srclang: 'en' }]
        };
    }

    test('generator on an overlay survives round-trip and an edit', () => {
        const generator = { type: 'Software', name: 'Some Tool', model: 'x' };
        const model = Serializer.parseHypervideo(hypervideo([overlayItem(toStringCreated, { generator })]));
        let out = Serializer.serializeHypervideo(model, { now: 5 });
        assert.deepStrictEqual(out.contents[0].generator, generator);
        model.overlays[0].start = 4;
        model.overlays[0].attributes.text = 'changed';
        out = Serializer.serializeHypervideo(model, { now: 6 });
        assert.deepStrictEqual(out.contents[0].generator, generator);
        assert.equal(out.contents[0].target.selector.value, 't=4,8&xywh=percent:10,20,30,40');
        assert.equal(out.contents[0].body['frametrail:attributes'].custom, 42);
        assert.equal(out.contents[0].body['frametrail:attributes'].text, 'changed');
    });

    test('generator on an annotation survives round-trip and an edit', () => {
        const generator = 'https://example.org/tool';
        const stored = [{ '@context': legacyContext, creator: { nickname: 'demo', type: 'Person', id: '1' }, created: toStringCreated, type: 'Annotation',
            'frametrail:type': 'Annotation', 'frametrail:tags': [], generator,
            target: { type: 'Video', source: 'v.mp4', selector: { conformsTo: 'http://www.w3.org/TR/media-frags/', type: 'FragmentSelector', value: 't=1,2' } },
            body: { 'frametrail:type': 'audio', source: 'a.mp3', 'frametrail:name': 'Audio', 'frametrail:resourceId': '3', 'frametrail:attributes': {} } }];
        const items = Serializer.parseAnnotationFile(stored);
        let out = Serializer.serializeAnnotationFile(items, {});
        assert.equal(out[0].generator, generator);
        assert.equal(out[0].body.type, undefined, 'an unchanged body keeps its shape');
        items[0].end = 5;
        out = Serializer.serializeAnnotationFile(items, {});
        assert.equal(out[0].generator, generator);
        assert.equal(out[0].target.selector.value, 't=1,5');
        assert.deepStrictEqual(out[0]['@context'], Serializer.CONTEXT);
        assert.match(out[0].created, isoPattern);
    });

    test('unknown keys in meta and config survive round-trip and edits', () => {
        const model = Serializer.parseHypervideo(hypervideo([]));
        model.meta.name = 'Renamed';
        model.config.slidingMode = 'overlay';
        const out = Serializer.serializeHypervideo(model, { now: 7 });
        assert.deepStrictEqual(out.meta.extraMeta, { keep: true });
        assert.equal(out.config.unknownConfig, 'x');
        assert.equal(out.meta.name, 'Renamed');
        assert.equal(out.config.slidingMode, 'overlay');
        assert.equal(out.meta.lastchanged, 7);
    });

    test('openAnnotations: the preview window only when the hypervideo says so, the dynamic layout otherwise', () => {
        assert.equal(Serializer.openAnnotations({ openAnnotations: 'preview' }), 'preview');
        assert.equal(Serializer.openAnnotations({ openAnnotations: 'dynamic' }), 'dynamic');
        assert.equal(Serializer.openAnnotations({}), 'dynamic');
        assert.equal(Serializer.openAnnotations(undefined), 'dynamic');
        assert.equal(Serializer.openAnnotations({ openAnnotations: 'overlay' }), 'dynamic', 'anything else');
        ['adjust', 'overlay', 'none'].forEach((mode) => {
            assert.equal(Serializer.openAnnotations({ slidingMode: mode, slidingTrigger: 'key' }), 'dynamic', 'the legacy slidingMode says nothing: ' + mode);
        });
        assert.equal(Serializer.openAnnotations({ slidingMode: 'adjust', openAnnotations: 'preview' }), 'preview');
    });

    test('openAnnotations is written once a hypervideo has it; the legacy slidingMode and slidingTrigger stay as stored', () => {
        const stored = hypervideo([]);
        assert.ok(!('openAnnotations' in stored.config) && stored.config.slidingMode === 'adjust' && stored.config.slidingTrigger === 'key');

        const untouched = Serializer.serializeHypervideo(Serializer.parseHypervideo(stored), {});
        assert.deepStrictEqual(untouched.config, stored.config, 'a save that changes nothing adds no key');

        const model = Serializer.parseHypervideo(stored);
        model.config.openAnnotations = 'preview';
        const out = Serializer.serializeHypervideo(model, {});
        assert.equal(out.config.openAnnotations, 'preview');
        assert.equal(out.config.slidingMode, 'adjust');
        assert.equal(out.config.slidingTrigger, 'key');
        assert.deepStrictEqual(Object.keys(out.config).slice(0, 2), ['slidingMode', 'slidingTrigger'], "the stored keys keep their places");

        const fresh = Serializer.serializeHypervideo({ meta: {}, config: { openAnnotations: 'dynamic', autohideControls: false }, layout: {}, clips: [] }, {});
        assert.equal(Object.keys(fresh.config)[0], 'openAnnotations');
        assert.ok(!('slidingMode' in fresh.config) && !('slidingTrigger' in fresh.config), 'a new hypervideo has no legacy keys');
    });

    test("a hypervideo's legacy theme is kept as stored; one never stored is written without one", () => {
        const stored = hypervideo([]);
        stored.config.theme = 'lagoon';
        const model = Serializer.parseHypervideo(stored);
        model.config.slidingMode = 'overlay';
        assert.equal(Serializer.serializeHypervideo(model, { now: 7 }).config.theme, 'lagoon');
        const fresh = Serializer.parseHypervideo(hypervideo([]));
        delete fresh._stored;
        delete fresh.config.theme;
        assert.ok(!('theme' in Serializer.serializeHypervideo(fresh, { now: 7 }).config));
    });

    test('normalizeConfig: defaultTheme, the former name of theme, becomes theme when that is empty', () => {
        assert.deepStrictEqual(Serializer.normalizeConfig({ defaultTheme: 'dark', videoFit: 'cover' }), { theme: 'dark', videoFit: 'cover' });
        assert.deepStrictEqual(Serializer.normalizeConfig({ theme: 'lagoon', defaultTheme: 'dark' }), { theme: 'lagoon' });
        assert.deepStrictEqual(Serializer.normalizeConfig({ theme: '', defaultTheme: 'dark' }), { theme: 'dark' });
        assert.deepStrictEqual(Serializer.normalizeConfig({ defaultTheme: '' }), {});
        assert.deepStrictEqual(Serializer.normalizeConfig({ theme: 'studio' }), { theme: 'studio' });
        const config = { defaultTheme: 'dark' };
        assert.equal(Serializer.normalizeConfig(config), config);
        assert.equal(Serializer.normalizeConfig(null), null);
        assert.equal(Serializer.normalizeConfig('config.json'), 'config.json');
    });

    test('overlays with the same second-precision created stay distinct and are written as ISO', () => {
        const model = Serializer.parseHypervideo(hypervideo([overlayItem(toStringCreated), overlayItem(toStringCreated), overlayItem(undefined)]));
        const created = model.overlays.map((o) => o.created);
        assert.equal(new Set(created).size, 3, 'distinct: ' + created);
        assert.equal(created[1] - created[0], 1);
        const out = Serializer.serializeHypervideo(model, { now: 1 });
        const iso = out.contents.map((item) => item.created);
        assert.ok(iso.every((value) => isoPattern.test(value)), iso.join(' '));
        assert.equal(new Set(iso).size, 3);
        assert.deepStrictEqual(Serializer.parseHypervideo(out).overlays.map((o) => o.created), created, 'reading the written file gives the same identities');
    });

    test('annotations: created is unique per creator, not across creators', () => {
        const annotation = (id) => ({ creator: { nickname: 'u' + id, id }, created: toStringCreated, 'frametrail:type': 'Annotation', target: { selector: { value: 't=1,2' } }, body: { 'frametrail:type': 'text', value: '' } });
        const items = Serializer.parseAnnotationFile([annotation('1'), annotation('2'), annotation('1')]);
        assert.equal(items[0].created, items[1].created);
        assert.equal(items[2].created, items[0].created + 1);
    });

    test('a Transcript view survives a save; an export turns it into CustomHTML', () => {
        const model = Serializer.parseHypervideo(hypervideo([]));
        const saved = Serializer.serializeHypervideo(model, { now: 1, purpose: 'save' });
        assert.equal(saved.config.layoutArea.areaRight[0].type, 'Transcript');
        const subtitles = { en: { label: 'English', cues: [{ startTime: 1, endTime: 2, text: 'Hello <world>' }] } };
        const view = Serializer.serializeHypervideo(model, { now: 1, purpose: 'export', subtitles }).config.layoutArea.areaRight[0];
        assert.equal(view.type, 'CustomHTML');
        assert.equal(view.html, '<span class="timebased" data-start="1" data-end="2">Hello &lt;world&gt; </span>');
        assert.equal(view.contentSize, 'large');
        assert.equal(model.layout.areaRight[0].type, 'Transcript', 'the model is not changed by an export');
        assert.equal('hideWhenPaired' in view, false, 'a key the view does not have is not added');
        model.layout.areaRight[0].hideWhenPaired = true;
        const hidden = Serializer.serializeHypervideo(model, { now: 1, purpose: 'export', subtitles }).config.layoutArea.areaRight[0];
        assert.equal(hidden.hideWhenPaired, true, 'a view that makes way for paired phones still does as CustomHTML');
    });

    test('an export fills a Transcript view naming no transcript, or a missing one, from the first subtitles', () => {
        const subtitles = { en: { cues: [{ startTime: 1, endTime: 2, text: 'Hello' }] }, de: { cues: [{ startTime: 1, endTime: 2, text: 'Hallo' }] } };
        ['', 'fr'].forEach((source) => {
            const stored = hypervideo([]);
            stored.config.layoutArea.areaRight[0].transcriptSource = source;
            const view = Serializer.serializeHypervideo(Serializer.parseHypervideo(stored), { now: 1, purpose: 'export', subtitles }).config.layoutArea.areaRight[0];
            assert.equal(view.type, 'CustomHTML');
            assert.equal(view.html, '<span class="timebased" data-start="1" data-end="2">Hello </span>');
        });
    });

    test('removing the rotation and adding keyframes rewrite the selector', () => {
        const stored = hypervideo([overlayItem('2026-10-06T09:36:45.127Z')]);
        stored.contents[0].target.selector['frametrail:rotation'] = 30;
        const model = Serializer.parseHypervideo(stored);
        assert.equal(model.overlays[0].rotation, 30);
        model.overlays[0].rotation = undefined;
        let out = Serializer.serializeHypervideo(model, { now: 1 });
        assert.ok(!('frametrail:rotation' in out.contents[0].target.selector));
        model.overlays[0].keyframes = [{ t: 2, xywh: [0, 0, 10, 10] }, { t: 8, xywh: [50, 50, 10, 10], r: 45 }];
        out = Serializer.serializeHypervideo(model, { now: 1 });
        const selector = out.contents[0].target.selector;
        assert.equal(selector.value, 't=2,8&xywh=percent:0,0,60,60');
        assert.equal(selector['frametrail:keyframes'].length, 2);
        assert.equal(out.contents[0].created, '2026-10-06T09:36:45.127Z');
    });

    test('the outlines on keyframes are written as stored while unchanged, and all of them when one keyframe changes', () => {
        const item = overlayItem('2026-10-06T09:36:45.127Z'),
              keyframes = [
                  { t: 2, xywh: [10, 20, 30, 40], points: [{ x: 0, y: 0, smooth: false, note: 'kept as stored' }, { x: 100, y: 50 }, { x: 0, y: 100 }], madeBy: 'a script' },
                  { t: 8, xywh: [10, 20, 30, 40], ease: 'linear', points: [{ x: 20, y: 0 }, { x: 100, y: 50 }, { x: 20, y: 100 }] }
              ];
        item.target.selector['frametrail:keyframes'] = clone(keyframes);
        const model = Serializer.parseHypervideo(hypervideo([item]));
        assert.deepStrictEqual(model.overlays[0].keyframes[0].points, [{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 100 }]);
        let out = Serializer.serializeHypervideo(model, { now: 1 });
        assert.deepStrictEqual(out.contents[0].target.selector['frametrail:keyframes'], keyframes, 'what the model does not know is kept too');
        // A text overlay ignores the outlines, and keeps them
        assert.equal(out.contents[0].body['frametrail:type'], 'text');
        model.overlays[0].keyframes[1].xywh[0] = 50;
        out = Serializer.serializeHypervideo(model, { now: 1 });
        assert.deepStrictEqual(out.contents[0].target.selector['frametrail:keyframes'], [
            { t: 2, xywh: [10, 20, 30, 40], points: [{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 100 }] },
            { t: 8, xywh: [50, 20, 30, 40], points: [{ x: 20, y: 0 }, { x: 100, y: 50 }, { x: 20, y: 100 }] }
        ]);
        assert.equal(out.contents[0].target.selector.value, 't=2,8&xywh=percent:10,20,70,40');
    });

    test("PHP's [] for {} is read as an object and kept while unchanged", () => {
        const stored = hypervideo([overlayItem(toStringCreated)]);
        stored.contents[0].body['frametrail:attributes'] = [];
        stored.contents[0]['frametrail:events'] = [];
        const model = Serializer.parseHypervideo(stored);
        assert.deepStrictEqual(model.overlays[0].attributes, {});
        assert.deepStrictEqual(model.overlays[0].events, {});
        assert.deepStrictEqual(model.globalEvents, {});
        let out = Serializer.serializeHypervideo(model, { now: 1 });
        assert.deepStrictEqual(out.contents[0].body['frametrail:attributes'], []);
        assert.deepStrictEqual(out.globalEvents, []);
        model.overlays[0].attributes.text = 'x';
        model.globalEvents.onPlay = 'go()';
        out = Serializer.serializeHypervideo(model, { now: 1 });
        assert.deepStrictEqual(out.contents[0].body['frametrail:attributes'], { text: 'x' });
        assert.deepStrictEqual(out.globalEvents, { onPlay: 'go()' });
    });

    test('items of an unknown frametrail:type pass through untouched', () => {
        const other = { 'frametrail:type': 'Something', foo: [1, 2], '@context': legacyContext };
        const out = Serializer.serializeHypervideo(Serializer.parseHypervideo(hypervideo([other, overlayItem(toStringCreated)])), { now: 1 });
        assert.deepStrictEqual(out.contents[1], other, 'written after the overlays');
    });

    test('an overlay\'s resourceId is read back; an annotation\'s graph data is written', () => {
        const stored = hypervideo([overlayItem(toStringCreated)]);
        stored.contents[0].body['frametrail:resourceId'] = '12';
        assert.equal(Serializer.parseHypervideo(stored).overlays[0].resourceId, '12');
        const annotation = Serializer.parseAnnotation({ creator: { id: '1' }, created: toStringCreated, target: { selector: { value: 't=1,2' } }, body: { 'frametrail:type': 'text' },
            'frametrail:graphdata': '1 2 3', 'frametrail:graphdatatype': 'audio' }, {});
        assert.equal(Serializer.serializeAnnotation(annotation, {})['frametrail:graphdata'], '1 2 3');
        delete annotation._stored;
        const fresh = Serializer.serializeAnnotation(annotation, { sourcePath: 'v.mp4' });
        assert.equal(fresh['frametrail:graphdatatype'], 'audio');
        assert.equal(fresh.target.source, 'v.mp4');
        assert.equal(fresh.body.type, 'TextualBody');
    });

    test('pause at start: frametrail:pause, or the legacy onStart that only pauses; removing it drops the key', () => {
        assert.equal(Serializer.isPauseSnippet("FrameTrail.module('HypervideoController').pause();"), true);
        assert.equal(Serializer.isPauseSnippet(' FrameTrail.module("HypervideoController").pause() \n'), true);
        assert.equal(Serializer.isPauseSnippet('hypervideo.pause();'), true);
        assert.equal(Serializer.isPauseSnippet('hypervideo.pause(); hypervideo.currentTime = 10;'), false);
        assert.equal(Serializer.isPauseSnippet(''), false);
        assert.equal(Serializer.isPauseSnippet(undefined), false);

        const legacy = Serializer.parseHypervideo(hypervideo([overlayItem(toStringCreated, { 'frametrail:events': { onStart: 'hypervideo.pause();' } })])).overlays[0];
        assert.equal(legacy.pause, undefined);
        assert.equal(Serializer.pausesAtStart(legacy), true);
        assert.equal(Serializer.pausesAtStart(Object.assign({}, legacy, { pause: false })), false, 'an explicit pause wins over the snippet');
        assert.equal(Serializer.pausesAtStart({ events: { onStart: 'alert(1);' } }), false);

        const model = Serializer.parseHypervideo(hypervideo([overlayItem(toStringCreated, { 'frametrail:pause': true })]));
        assert.equal(model.overlays[0].pause, true);
        assert.equal(Serializer.pausesAtStart(model.overlays[0]), true);
        let out = Serializer.serializeHypervideo(model, { now: 5 });
        assert.equal(out.contents[0]['frametrail:pause'], true);
        delete model.overlays[0].pause;
        out = Serializer.serializeHypervideo(model, { now: 6 });
        assert.equal(Object.prototype.hasOwnProperty.call(out.contents[0], 'frametrail:pause'), false);

        const annotation = Serializer.parseAnnotation({ creator: { id: '1' }, created: toStringCreated, target: { selector: { value: 't=1,2' } },
            body: { 'frametrail:type': 'quiz' }, 'frametrail:pause': true }, {});
        assert.equal(Serializer.pausesAtStart(annotation), true);
        delete annotation._stored;
        assert.equal(Serializer.serializeAnnotation(annotation, {})['frametrail:pause'], true);
        annotation.pause = 'yes';
        assert.equal(Serializer.serializeAnnotation(annotation, {})['frametrail:pause'], undefined, 'only a boolean is written');
    });

    test('actionHolders: a hotspot\'s attributes, a quiz\'s answers and its onAnswered', () => {
        const hotspot = { shape: 'circle', action: 'openUrl', actionTarget: 'https://frametrail.org/' };
        assert.deepStrictEqual(Serializer.actionHolders(hotspot), [hotspot]);
        const quiz = { answers: [{ text: 'A', action: '' }, 'broken', { text: 'B' }], onAnswered: { action: 'pause' } };
        const holders = Serializer.actionHolders(quiz);
        assert.equal(holders.length, 4);
        assert.equal(holders[1], quiz.answers[0], 'the holders are the stored objects, to change in place');
        assert.equal(holders[3], quiz.onAnswered);
        assert.deepStrictEqual(Serializer.actionHolders(null), []);
    });

    test('a new item (never stored) is written in the current shape', () => {
        const overlay = { name: 'N', creator: 'demo', creatorId: '1', created: Date.UTC(2026, 9, 7, 10, 0, 0, 5), type: 'image', src: 'pic.png', thumb: null,
                          start: 1, end: 2, startOffset: 0, endOffset: 0, resourceId: '7', attributes: {}, position: { top: 1, left: 2, width: 3, height: 4 } };
        const written = Serializer.serializeOverlay(overlay, { sourcePath: 'v.mp4' });
        assert.equal(written.created, '2026-10-07T10:00:00.005Z');
        assert.deepStrictEqual(written['@context'], Serializer.CONTEXT);
        assert.equal(written.body.format, 'image/png');
        assert.equal(written.body['frametrail:resourceId'], '7');
        assert.equal(written.target.selector.value, 't=1,2&xywh=percent:2,1,3,4');
        assert.deepStrictEqual(validator.validate('content-item.schema.json', written), []);
    });

    test('a new item whose model holds PHP\'s [] (copied from an older resource) is written with {}', () => {
        const base = { name: 'N', creator: 'demo', creatorId: '1', created: Date.UTC(2026, 9, 7, 10, 0, 0, 5), type: 'image', src: 'pic.png', thumb: null, start: 1, end: 2 };
        const annotation = Serializer.serializeAnnotation(Object.assign({}, base, { attributes: [], tags: [] }), { sourcePath: 'v.mp4' });
        assert.deepStrictEqual(annotation.body['frametrail:attributes'], {});
        const overlay = Serializer.serializeOverlay(Object.assign({}, base, { attributes: [], events: [], position: { top: 1, left: 2, width: 3, height: 4 } }), { sourcePath: 'v.mp4' });
        assert.deepStrictEqual(overlay.body['frametrail:attributes'], {});
        assert.deepStrictEqual(overlay['frametrail:events'], {});
        const snippet = Serializer.serializeCodeSnippet({ name: 'S', creator: 'demo', creatorId: '1', created: base.created, snippet: 'x()', start: 1, attributes: [] }, { sourcePath: 'v.mp4' });
        assert.deepStrictEqual(snippet.body['frametrail:attributes'], {});
    });

    test('the target source follows the context, or stays as stored', () => {
        const model = Serializer.parseHypervideo(hypervideo([overlayItem(toStringCreated)]));
        assert.equal(Serializer.serializeHypervideo(model, {}).contents[0].target.source, 'video.mp4');
        assert.equal(Serializer.serializeHypervideo(model, { sourcePath: 'other.mp4' }).contents[0].target.source, 'other.mp4');
    });

    test('the output shares no objects with the model or the stored file', () => {
        const stored = hypervideo([overlayItem(toStringCreated)]);
        const before = clone(stored);
        const model = Serializer.parseHypervideo(stored);
        const out = Serializer.serializeHypervideo(model, { now: 1 });
        out.clips[0].src = 'mutated';
        out.contents[0].body['frametrail:attributes'].text = 'mutated';
        out.config.layoutArea.areaRight.pop();
        model.overlays[0].attributes.custom = 'mutated';
        assert.deepStrictEqual(stored, before);
        assert.equal(model.clips[0].src, 'video.mp4');
        assert.equal(model.layout.areaRight.length, 1);
    });

    test('annotations index: legacy top-level entries are read; writing moves them', () => {
        const legacy = { mainAnnotation: '1', annotationfiles: { '1': { name: 'main' } }, local: { name: 'me', description: '', hidden: false, src: 'local.json' } };
        assert.deepStrictEqual(Object.keys(Serializer.parseAnnotationIndex(legacy).annotationfiles), ['1', 'local']);
        const written = Serializer.setAnnotationIndexEntry(legacy, 'local', { name: 'me', lastchanged: 5 });
        assert.ok(!('local' in written));
        assert.equal(written.annotationfiles.local.lastchanged, 5);
        assert.ok('local' in legacy, 'the input is not changed');
        assert.deepStrictEqual(Serializer.parseAnnotationIndex({ annotationfiles: [] }).annotationfiles, {});
    });

    test('schemaOfFile: the schema of a file in a _data folder, by its path', () => {
        assert.equal(Serializer.schemaOfFile('config.json'), 'config.schema.json');
        assert.equal(Serializer.schemaOfFile('resources/_index.json'), 'resources-index.schema.json');
        assert.equal(Serializer.schemaOfFile('hypervideos/_index.json'), 'hypervideos-index.schema.json');
        assert.equal(Serializer.schemaOfFile('hypervideos/12/hypervideo.json'), 'hypervideo.schema.json');
        assert.equal(Serializer.schemaOfFile('hypervideos/12/annotations/_index.json'), 'annotations-index.schema.json');
        assert.equal(Serializer.schemaOfFile('hypervideos/12/annotations/guest_anna-b-919e0619.json'), 'annotation-file.schema.json');
        assert.equal(Serializer.schemaOfFile('hypervideos\\12\\hypervideo.json'), 'hypervideo.schema.json', 'Windows separators');
        assert.equal(Serializer.schemaOfFile('./tagdefinitions.json'), 'tagdefinitions.schema.json');
        for (const none of ['users.json', 'custom.css', 'hypervideos/12/subtitles/en.vtt', 'resources/1_1790000000_a.png', 'hypervideos/12/x/hypervideo.json', 'other.json']) {
            assert.equal(Serializer.schemaOfFile(none), null, none);
        }
    });

    test("guestUserID: the same name is the same id; DATA-MODEL.md's example holds", () => {
        const example = /the name "([^"]+)" gives `(guest_[a-z0-9-]+)`/.exec(fs.readFileSync(path.join(ROOT, 'docs', 'DATA-MODEL.md'), 'utf8'));
        assert.ok(example, 'DATA-MODEL.md gives an example of a guest id');
        assert.equal(Serializer.guestUserID(example[1]), example[2]);
        assert.equal(Serializer.guestUserID('  anna \t B '), example[2], 'case and runs of white space do not matter');
        assert.equal(Serializer.guestUserID('Zoë'), Serializer.guestUserID('ZOË'));
        assert.notEqual(Serializer.guestUserID('Zoë'), Serializer.guestUserID('Zoe'), 'names that read alike once reduced stay apart');
        assert.match(Serializer.guestUserID('李明'), /^guest_[0-9a-f]{8}$/);
    });

    test('tagEntry: one label, or the legacy one per language; the id where there is none', () => {
        const legacy = { de: { label: 'Vorlesung' }, en: { label: 'Lecture', description: 'Hall' }, fr: { label: 'Cours', description: 5 } };
        assert.deepStrictEqual(Serializer.tagEntry({ label: 'Demo', description: 'For the demo' }, 'demo', 'de'), { label: 'Demo', description: 'For the demo' });
        assert.deepStrictEqual(Serializer.tagEntry({ label: 'Demo' }, 'demo'), { label: 'Demo', description: '' });
        assert.deepStrictEqual(Serializer.tagEntry(legacy, 'lecture', 'de'), { label: 'Vorlesung', description: '' });
        assert.deepStrictEqual(Serializer.tagEntry(legacy, 'lecture', 'it'), { label: 'Lecture', description: 'Hall' }, 'else English');
        assert.deepStrictEqual(Serializer.tagEntry(legacy, 'lecture', 'fr'), { label: 'Cours', description: '' });
        assert.deepStrictEqual(Serializer.tagEntry({ de: { label: 'Nur deutsch' } }, 'x', 'en'), { label: 'Nur deutsch', description: '' }, 'else the first');
        assert.deepStrictEqual(Serializer.tagEntry(undefined, 'gone', 'en'), { label: 'gone', description: '' });
        assert.deepStrictEqual(Serializer.tagEntry({ en: { description: 'no label' } }, 'odd', 'en'), { label: 'odd', description: '' });
    });

    test('tagID: a class name made from the label, unique; tagLabelKey tells labels apart', () => {
        assert.equal(Serializer.tagID('Fact Check'), 'fact-check');
        assert.equal(Serializer.tagID('  Über-Größe! '), 'uber-grosse', 'accents go, ß is ss');
        assert.equal(Serializer.tagID('Café', ['cafe']), 'cafe-2');
        assert.equal(Serializer.tagID('Café', { cafe: {}, 'cafe-2': {} }), 'cafe-3', 'the definitions work as the list of ids');
        assert.equal(Serializer.tagID('2024'), 'tag-2024');
        assert.equal(Serializer.tagID('A'), 'tag-a');
        assert.equal(Serializer.tagID('李明'), 'tag');
        assert.equal(Serializer.tagID('李明', ['tag']), 'tag-2');
        assert.equal(Serializer.tagID('constructor'), 'constructor', 'no inherited property is taken');
        assert.ok(Serializer.tagID('x'.repeat(39) + ' yz').length <= 40);
        assert.match(Serializer.tagID('a'.repeat(39) + ' b'), /^[a-z][a-z0-9-]*[a-z0-9]$/, 'no dash at the end after cutting');
        assert.equal(Serializer.tagLabelKey(' Fact   check '), Serializer.tagLabelKey('fact Check'));
        assert.notEqual(Serializer.tagLabelKey('Café'), Serializer.tagLabelKey('Cafe'));
    });

    test('usedTagIds: the tags a hypervideo bundle\'s items name; a hypervideo bundle carries their definitions and their groups', () => {
        const bundle = Serializer.readBundle(readDataFolder(path.join(FIXTURES, 'data', 'all-types')), 'folder', { bundle: 'hypervideo', id: '1' });
        assert.deepStrictEqual(Serializer.usedTagIds(bundle), ['demo', 'fieldsize-long', 'fieldsize-close', 'fieldsize-medium', 'mood-calm', 'mood-tense', 'remark']);
        assert.deepStrictEqual(Object.keys(bundle.tagdefinitions).sort(), ['demo', 'fieldsize', 'fieldsize-close', 'fieldsize-long', 'fieldsize-medium', 'mood', 'mood-calm', 'mood-tense', 'remark'], 'only the tags it names, and their groups');
        assert.deepStrictEqual(Serializer.usedTagIds({ hypervideo: { contents: [{ 'frametrail:tags': ['a', 'b'] }] }, annotations: { files: { 1: [{ 'frametrail:tags': ['b', 'c', 5] }] } } }), ['a', 'b', 'c']);
        assert.deepStrictEqual(Serializer.usedTagIds({ hypervideo: { contents: [{ 'frametrail:tags': ['v', 'x'] }] } }, { v: { label: 'V', group: 'g' }, g: { label: 'G' }, x: { label: 'X', group: 'gone' } }), ['v', 'x', 'g'], 'a group is added when it is defined');
    });

    test('tagFields, tagGroup: what a tag says beyond its text; a group counts when it is another defined tag without a group', () => {
        assert.deepStrictEqual(Serializer.tagFields({ label: 'Close-up', group: 'size', scale: 'ordinal', rank: 8, color: ' #cf3239 ' }), { color: '#cf3239', group: 'size', scale: 'ordinal', rank: 8 });
        assert.deepStrictEqual(Serializer.tagFields({ label: 'X', scale: 'interval', rank: '2', color: '', group: 5 }), { color: null, group: null, scale: 'nominal', rank: null }, 'what is not valid is as if missing');
        assert.deepStrictEqual(Serializer.tagFields({ en: { label: 'Lecture', group: 'g' } }), { color: null, group: null, scale: 'nominal', rank: null }, 'a legacy entry has none');
        assert.deepStrictEqual(Serializer.tagFields(undefined), { color: null, group: null, scale: 'nominal', rank: null });
        const defs = { size: { label: 'Size' }, near: { label: 'near', group: 'size' }, deep: { label: 'deep', group: 'near' }, self: { label: 'Self', group: 'self' }, lost: { label: 'Lost', group: 'gone' } };
        assert.equal(Serializer.tagGroup(defs, 'near'), 'size');
        assert.equal(Serializer.tagGroup(defs, 'deep'), null, 'one level: a value of a value has no group');
        assert.equal(Serializer.tagGroup(defs, 'self'), null);
        assert.equal(Serializer.tagGroup(defs, 'lost'), null);
        assert.equal(Serializer.tagGroup(defs, 'size'), null);
        assert.equal(Serializer.tagGroup(defs, 'nothing'), null);
    });

    test('tagScheme: rows and their values by rank, then label; values have levels', () => {
        const scheme = Serializer.tagScheme({
            mood:      { label: 'Music Mood' },
            'mood-b':  { label: 'tense', group: 'mood' },
            'mood-a':  { label: 'calm', group: 'mood' },
            size:      { label: 'Field Size', scale: 'ordinal', rank: 1 },
            'size-n':  { label: 'neither', group: 'size' },
            'size-cu': { label: 'close-up', group: 'size', rank: 8, color: '#f00' },
            'size-ls': { label: 'long shot', group: 'size', rank: 3 },
            constructor: { label: 'Aardvark' },
            deep:      { label: 'deep', group: 'size-cu' }
        }, 'en');
        assert.deepStrictEqual(scheme.rows.map((row) => row.id), ['size', 'constructor', 'deep', 'mood'], 'ranked first, then by label');
        assert.deepStrictEqual(scheme.rows[0].values.map((value) => [value.id, value.level]), [['size-ls', 1], ['size-cu', 2], ['size-n', 3]]);
        assert.equal(scheme.rows[0].scale, 'ordinal');
        assert.equal(scheme.rows[0].values[1].color, '#f00');
        assert.deepStrictEqual(scheme.rows[3].values.map((value) => value.id), ['mood-a', 'mood-b']);
        assert.deepStrictEqual(scheme.tags['size-cu'], { row: 'size', level: 2, levels: 3 });
        assert.deepStrictEqual(scheme.tags.size, { row: 'size', level: 0, levels: 3 });
        assert.deepStrictEqual(scheme.tags.deep, { row: 'deep', level: 0, levels: 0 }, 'a value of a value is a row of its own');
        assert.deepStrictEqual(Serializer.tagScheme([]), { rows: [], tags: Object.create(null) });
    });

    test('frametrail:tagRelation is read, written next to the tags and kept', () => {
        const stored = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'data', 'all-types', 'hypervideos', '1', 'annotations', '1.json'), 'utf8'))[0],
              parsed = Serializer.parseAnnotation(stored);
        assert.equal(parsed.tagRelation, 'evolving');
        assert.deepStrictEqual(Serializer.serializeAnnotation(parsed), stored);
        parsed.tagRelation = 'contrasting';
        assert.equal(Serializer.serializeAnnotation(parsed)['frametrail:tagRelation'], 'contrasting');
        parsed.tagRelation = null;
        assert.ok(!('frametrail:tagRelation' in Serializer.serializeAnnotation(parsed)), 'none: not written');
        // A new annotation (nothing stored to merge with): the relation right after the tags
        const created = JSON.parse(JSON.stringify(Serializer.parseAnnotation(stored))),
              keys    = Object.keys(Serializer.serializeAnnotation(created));
        assert.equal(keys.indexOf('frametrail:tagRelation'), keys.indexOf('frametrail:tags') + 1);
    });

    test("DATA-MODEL.md's table of resource types matches the serializer and the schemas", () => {
        const text    = fs.readFileSync(path.join(ROOT, 'docs', 'DATA-MODEL.md'), 'utf8'),
              table   = text.slice(text.indexOf('| `frametrail:type` | Overlay |'), text.indexOf('\n\n', text.indexOf('| `frametrail:type` | Overlay |'))),
              typesIn = (file) => [...new Set([...fs.readFileSync(path.join(ROOT, 'schemas', file), 'utf8').matchAll(/"\$ref": "attributes\/([a-z]+)\.schema\.json"/g)].map((m) => m[1]))],
              places  = { overlay: typesIn('content-item.schema.json'), annotation: typesIn('annotation-file.schema.json'), resource: typesIn('resources-index.schema.json') },
              listed  = [];
        for (const row of table.split('\n').slice(2)) {
            const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
            for (const type of [...cells[0].matchAll(/`([a-z]+)`/g)].map((m) => m[1])) {
                const info = Serializer.RESOURCE_TYPES[type],
                      src  = (info.src === null) ? '—' : '`' + (info.src || 'source') + '`';
                listed.push(type);
                assert.deepStrictEqual([cells[1] === '✓', cells[2] === '✓', cells[3] === '✓'],
                    [places.overlay.includes(type), places.annotation.includes(type), places.resource.includes(type)], type + ': overlay, annotation, resource');
                assert.equal(cells[4], info.type || '', type + ': body.type');
                assert.equal(cells[5], (type === 'image') ? 'image/`<extension>`' : (info.format || ''), type + ': body.format');
                assert.equal(cells[6], src, type + ': src in');
            }
        }
        assert.deepStrictEqual(listed.sort(), Object.keys(Serializer.RESOURCE_TYPES).filter((type) => type !== 'codesnippet').sort(), 'every type, once');
    });

    test('folder bundles refuse paths that leave the tree, and unknown formats', () => {
        assert.throws(() => Serializer.writeBundle({ bundle: 'project', formatVersion: 1, hypervideosIndex: { hypervideos: { 1: '../../x' } }, hypervideos: { 1: { hypervideo: {} } } }, 'folder'));
        assert.throws(() => Serializer.writeBundle({ bundle: 'hypervideo', formatVersion: 1, id: '1', hypervideo: {}, annotations: { files: { '../evil': [] } } }, 'folder'));
        assert.throws(() => Serializer.readBundle({}, 'nope'), /Unknown bundle format/);
    });

});


/* ---------------------------------------------------------------------- */
/*  FrameTrailKeyframes                                                   */
/* ---------------------------------------------------------------------- */

describe('FrameTrailHTMLFormat', () => {

    const allTypes = () => Serializer.readBundle(readDataFolder(path.join(FIXTURES, 'data', 'all-types')), 'folder', { bundle: 'hypervideo', id: '1' });

    // A text overlay whose content tries every way out of a <script> and a <style>.
    function hostile() {
        const bundle = allTypes(),
              text   = bundle.hypervideo.contents.find((item) => item.body && item.body['frametrail:type'] === 'text');
        text.body['frametrail:attributes'].text = '</script><script>alert(1)</script><!-- <SCRIPT> </style> \u2028 & "quotes"';
        return bundle;
    }

    test('a page carries the bundle and the page settings, and reads back as written', () => {
        const bundle = allTypes(),
              html   = HTMLFormat.write(bundle, { datapath: 'https://example.org/_data/', config: { theme: 'dark', defaultLanguage: 'de' }, target: '#player' }),
              blocks = HTMLFormat.parse(html);
        assert.equal(blocks.length, 1);
        assert.deepStrictEqual(blocks[0], { kind: 'hypervideo', format: 1, datapath: 'https://example.org/_data/', config: { theme: 'dark', defaultLanguage: 'de' }, target: '#player', bundle });
        assert.match(html, /<html lang="de">/);
        assert.match(html, /<title>All Item Types<\/title>/);
        assert.match(html, /<script>FrameTrail\.autoInit\(\);<\/script>/);
    });

    test('nothing in the content can end the block: every "<" is \\u003c', () => {
        const bundle = hostile(),
              html   = HTMLFormat.write(bundle),
              block  = html.slice(html.indexOf('<script type="application/ld+json"'), html.indexOf('</script>'));
        assert.ok(block.indexOf('<', 1) < 0, 'a "<" inside the data block');
        assert.equal((html.match(/<\/script/gi) || []).length, 3, 'one closing tag per script element');
        assert.deepStrictEqual(Serializer.readBundle(html, 'html'), bundle);
    });

    test('an embedded library cannot end its element either', () => {
        const bundle  = hostile(),
              library = { css: 'body { content: "</style>"; }', js: 'var a = "</script>", b = /<\/script>/u; window.FrameTrail = { autoInit: function(){} };' },
              html    = HTMLFormat.write(bundle, { library });
        assert.equal((html.match(/<\/script/gi) || []).length, 3);
        assert.equal((html.match(/<\/style/gi) || []).length, 1);
        assert.ok(html.indexOf('var a = "<\\/script>", b = /<\\/script>/u;') > 0);
        assert.deepStrictEqual(Serializer.readBundle(html, 'html'), bundle);
        const commented = HTMLFormat.write(bundle, { library: { css: '', js: 'var c = "<!--", d = /<!--/u;' } });
        assert.ok(commented.indexOf('var c = "<\\x21--", d = /<\\x21--/u;') > 0);
        assert.deepStrictEqual(new Function('return ["<\\x21--", /<\\x21--/u.test("<!--")]')(), ['<!--', true]);
    });

    test('pages written by hand: attribute order, quotes, case, entities, whitespace', () => {
        const bundle = { bundle: 'project', formatVersion: 1, hypervideosIndex: { hypervideos: {} }, hypervideos: {} },
              html   = '<body><script src="x.js"></script>\n<SCRIPT data-frametrail-config=\'{"theme":"a&amp;b"}\' Type = "Application/LD+JSON" data-frametrail data-frametrail-datapath=../data/ >\n\n  '
                     + JSON.stringify(bundle) + '  \n</Script >';
        assert.deepStrictEqual(HTMLFormat.parse(html), [{ kind: 'project', format: 1, datapath: '../data/', config: { theme: 'a&b' }, target: null, bundle }]);
        assert.deepStrictEqual(HTMLFormat.parse('<script type="application/ld+json">{"other":"data"}</script>'), []);
    });

    test('"İ", longer in lower case, before and in the block: read, and replaced in place', () => {
        const bundle = { bundle: 'hypervideo', formatVersion: 1, hypervideo: { meta: { name: 'İstanbul' } }, note: 'İskenderun' },
              before = '<html><head><title>İzmir</title></head><body>\n',
              after  = '\n</body></html>',
              page   = before + '<script type="application/ld+json" data-frametrail="hypervideo">\n' + JSON.stringify(bundle) + '\n</script>' + after;
        assert.deepStrictEqual(HTMLFormat.parse(page).map(block => block.bundle), [bundle]);
        assert.deepStrictEqual(HTMLFormat.parse(HTMLFormat.write(bundle))[0].bundle, bundle);
        const next   = Object.assign({}, bundle, { note: 'İnebolu' }),
              edited = HTMLFormat.replaceBlock(page, next);
        assert.equal(edited, before + '<script type="application/ld+json" data-frametrail="hypervideo" data-frametrail-format="1">\n' + HTMLFormat.blockJSON(next) + '\n</script>' + after);
        assert.deepStrictEqual(HTMLFormat.parse(edited)[0].bundle, next);
    });

    test('a newer format or broken JSON is refused, a page without data has no bundle', () => {
        assert.throws(() => HTMLFormat.parse('<script type="application/ld+json" data-frametrail="project" data-frametrail-format="2">{}</script>'), /format 2/);
        assert.throws(() => HTMLFormat.parse('<script type="application/ld+json" data-frametrail="project">{ nope }</script>'), /not valid JSON/);
        assert.throws(() => Serializer.readBundle('<html><body>Hello</body></html>', 'html'), /No FrameTrail data block/);
    });

    test('an export from before this format is read without running it', () => {
        const html   = fs.readFileSync(path.join(FIXTURES, 'html', 'legacy-export.html'), 'utf8'),
              legacy = HTMLFormat.parseLegacy(html),
              errors = validator.validate('hypervideo-bundle.schema.json', legacy.bundle);
        assert.ok(!errors.length, formatErrors(errors));
        assert.equal(legacy.datapath, 'https://example.org/_data/');
        assert.deepStrictEqual(legacy.config, { defaultLanguage: 'en' });
        assert.equal(legacy.bundle.hypervideo.meta.name, 'All Item Types');
        assert.equal(Object.values(legacy.bundle.annotations.files).flat().length, 22);
        assert.deepStrictEqual(Serializer.readBundle(html, 'html', { legacy: true }), legacy.bundle);
        assert.equal(HTMLFormat.parseLegacy('<script>FrameTrail.init(window.options)</script>'), null);
    });

    test('a hypervideo.json exported before bundles makes a valid bundle', () => {
        const hypervideo = readJSON(path.join(FIXTURES, 'html', 'legacy-hypervideo.json')),
              errors     = validator.validate('hypervideo-bundle.schema.json', HTMLFormat.hypervideoBundle(hypervideo));
        assert.ok(!errors.length, formatErrors(errors));
    });

    test('editing a page in place keeps everything around its first data block', () => {
        const project = Serializer.readBundle(readDataFolder(path.join(FIXTURES, 'data', 'zoom-in-on-dna')), 'folder'),
              block   = HTMLFormat.write(project).match(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/)[0],
              page    = '<!doctype html>\n<!-- my page --><html><head><title>Mine</title><script src="frametrail.min.js"></script></head>\n<body><h1>Hello</h1>\n'
                      + block.replace('<script ', '<script id="data" ') + '\n'
                      + '<script type="application/ld+json" data-frametrail="hypervideo">{"second":"block"}</script>\n<script>FrameTrail.autoInit();</script></body></html>\n',
              files   = HTMLFormat.readProject(page).files;
        // A config.json in the former form keeps its theme.
        files['config.json'] = { defaultTheme: 'dark' };
        const edited = HTMLFormat.writeProject(files, page),
              start  = page.indexOf('<script id="data"'),
              blocks = HTMLFormat.parse(edited);
        assert.equal(edited.slice(0, start), page.slice(0, start));
        assert.equal(edited.slice(edited.indexOf('</script>', start)), page.slice(page.indexOf('</script>', start)));
        assert.match(edited, /<script id="data" type="application\/ld\+json" data-frametrail="project" data-frametrail-format="1">/);
        assert.equal(blocks.length, 2);
        assert.deepStrictEqual(blocks[0].bundle.config, { theme: 'dark' });
        assert.deepStrictEqual(blocks[1].bundle, { second: 'block' });
        assert.equal(HTMLFormat.firstBlockText(edited), '\n' + HTMLFormat.blockJSON(blocks[0].bundle) + '\n');
    });

    test('a hypervideo page is read as a project with that hypervideo; its page settings move into the data', () => {
        const bundle = allTypes(),
              page   = HTMLFormat.write(bundle, { datapath: 'https://example.org/_data/', config: { theme: 'dark', videoFit: 'cover' } })
                           .replace('data-frametrail-format="1"', 'data-frametrail-format="1" data-frametrail-language="fr"'),
              read   = HTMLFormat.readProject(page);
        assert.equal(read.kind, 'hypervideo');
        assert.equal(read.datapath, 'https://example.org/_data/');
        // … and the declarations of the viewer variables its items name become the project's
        assert.deepStrictEqual(read.files['hypervideos/_index.json'], { 'hypervideo-increment': 1, 'hypervideos': { '1': './1' }, 'variables': bundle.variables });
        assert.deepStrictEqual(Object.keys(bundle.variables).sort(), ['level', 'score', 'seen-card']);
        assert.deepStrictEqual(read.files['config.json'], { theme: 'dark', videoFit: 'cover', defaultLanguage: 'fr' });
        const written = HTMLFormat.parse(HTMLFormat.writeProject(read.files, page)),
              errors  = validator.validate('project-bundle.schema.json', written[0].bundle);
        assert.ok(!errors.length, formatErrors(errors));
        assert.deepStrictEqual([written[0].kind, written[0].config, written[0].datapath], ['project', null, 'https://example.org/_data/']);
        assert.deepStrictEqual(written[0].bundle.config, { theme: 'dark', defaultLanguage: 'fr', videoFit: 'cover' });
        assert.deepStrictEqual(written[0].bundle.hypervideos['1'].hypervideo, bundle.hypervideo);
        assert.deepStrictEqual(written[0].bundle.hypervideos['1'].annotations, bundle.annotations);
        assert.deepStrictEqual(written[0].bundle.resources.resources, bundle.resources);
    });

    test("a page's settings in the former form still override its project's theme", () => {
        const project = Serializer.readBundle(readDataFolder(path.join(FIXTURES, 'data', 'zoom-in-on-dna')), 'folder');
        project.config = { theme: 'lagoon', videoFit: 'cover' };
        const page = HTMLFormat.write(project, { config: { defaultTheme: 'dark' } }),
              read = HTMLFormat.readProject(page);
        assert.deepStrictEqual(read.files['config.json'], { theme: 'dark', videoFit: 'cover' });
    });

    test('a hypervideo listed before its folder is written is left out', () => {
        const files = HTMLFormat.emptyProject();
        files['hypervideos/_index.json'] = { 'hypervideo-increment': 2, 'hypervideos': { '1': './1', '2': './2' } };
        files['hypervideos/1/hypervideo.json'] = allTypes().hypervideo;
        const bundle = HTMLFormat.projectBundle(files);
        assert.deepStrictEqual(Object.keys(bundle.hypervideos), ['1']);
        assert.deepStrictEqual(bundle.hypervideosIndex, { 'hypervideo-increment': 2, 'hypervideos': { '1': './1' } });
    });

    test('a new page from an empty project; pages without data are refused', () => {
        const page = HTMLFormat.writeProject(HTMLFormat.emptyProject(), null, { library: { css: '/* css */', js: '/* js */' }, datapath: './', title: 'My project' }),
              read = HTMLFormat.parse(page)[0],
              errors = validator.validate('project-bundle.schema.json', read.bundle);
        assert.ok(!errors.length, formatErrors(errors));
        assert.deepStrictEqual([read.kind, read.datapath], ['project', './']);
        assert.match(page, /<title>My project<\/title>/);
        assert.equal(HTMLFormat.readProject(' \n').empty, true);
        assert.throws(() => HTMLFormat.readProject('<html><body>Hello</body></html>'), /No FrameTrail data block/);
        assert.throws(() => HTMLFormat.readProject('<script type="application/ld+json" data-frametrail>{"other":"data"}</script>'), /no bundle/);
        assert.equal(HTMLFormat.firstBlockText('<p>none</p>'), null);
    });

    test('content written back into a page cannot end the block either', () => {
        const page   = HTMLFormat.write(allTypes()),
              read   = HTMLFormat.readProject(page),
              file   = 'hypervideos/1/hypervideo.json',
              text   = read.files[file].contents.find((item) => item.body && item.body['frametrail:type'] === 'text');
        text.body['frametrail:attributes'].text = '</script><script>alert(1)</script><!-- </style>';
        const edited = HTMLFormat.writeProject(read.files, page),
              block  = HTMLFormat.firstBlockText(edited);
        assert.ok(block.indexOf('<') < 0, 'a "<" inside the data block');
        assert.equal((edited.match(/<\/script/gi) || []).length, (page.match(/<\/script/gi) || []).length);
        assert.equal(HTMLFormat.readProject(edited).files[file].contents.find((item) => item.body && item.body['frametrail:type'] === 'text').body['frametrail:attributes'].text, text.body['frametrail:attributes'].text);
    });

});

describe('FrameTrailLint', () => {

    const allTypesFolder = () => readDataFolder(path.join(FIXTURES, 'data', 'all-types'));
    const lecture = () => readJSON(path.join(FIXTURES, 'lint', 'data', 'lecture.json'));

    test('the rules have ids, severities and descriptions; the result schema is in the subset', () => {
        const ids = Lint.RULES.map((rule) => rule.id);
        assert.equal(new Set(ids).size, ids.length);
        for (const rule of Lint.RULES) {
            assert.match(rule.id, /^[a-z]+(-[a-z]+)*$/, rule.id);
            assert.ok(['error', 'warning'].includes(rule.severity), rule.id);
            assert.ok(typeof rule.description === 'string' && rule.description !== '', rule.id);
        }
        assert.deepStrictEqual(lintValidator.validate('lint-result.schema.json', { errors: 0, warnings: 0, findings: [] }), []);
        assert.notDeepStrictEqual(lintValidator.validate('lint-result.schema.json', { findings: [{ rule: 'x' }] }), []);
    });

    test('DATA-MODEL.md lists every rule with its severity', () => {
        const text = fs.readFileSync(path.join(ROOT, 'docs', 'DATA-MODEL.md'), 'utf8'),
              rows = [...text.matchAll(/^\| `([a-z-]+)` \| (error|warning) \|/gm)].map((m) => ({ id: m[1], severity: m[2] }));
        assert.deepStrictEqual(rows, Lint.RULES.map((rule) => ({ id: rule.id, severity: rule.severity })));
    });

    test('run: nothing to find in nothing; an unknown rule is refused', () => {
        assert.deepStrictEqual(Lint.run({}), { errors: 0, warnings: 0, findings: [] });
        assert.throws(() => Lint.run({}, { rules: ['no-such-rule'] }), /Unknown lint rule: no-such-rule/);
    });

    test('partsOf: the items as the serializer writes them, the time from the clip or the media', () => {
        const parts = Lint.partsOf(lecture(), { duration: 600 });
        assert.deepStrictEqual(parts.info, { start: 0, end: 600 });
        assert.deepStrictEqual([parts.overlays.length, parts.codeSnippets.length, parts.annotations.length, parts.chapters.length], [4, 1, 3, 3]);
        assert.deepStrictEqual(parts.subtitles.map((entry) => entry.lang), ['en']);
        assert.deepStrictEqual(Object.keys(parts.resources), ['1', '2']);
        assert.equal(Lint.partsOf(lecture()).info.end, null, 'a clip of duration 0 without the media\'s');
        const project = readJSON(path.join(FIXTURES, 'lint', 'data', 'project.json'));
        assert.deepStrictEqual(Lint.partsOf(project).info, { start: 0, end: 90 }, 'the first hypervideo');
        assert.deepStrictEqual(Lint.partsOf(project, { hypervideoId: 7 }).info, { start: 12, end: 132 }, 'in and out points');
        assert.deepStrictEqual(Lint.partsOf(project).resources, {});
        assert.throws(() => Lint.partsOf(project, { hypervideoId: '99' }), /No hypervideo "99"/);
        const legacy = Lint.partsOf(readJSON(path.join(FIXTURES, 'lint', 'data', 'legacy.json')));
        assert.deepStrictEqual(legacy.overlays.map((item) => item.created), ['2026-10-01T10:00:00.000Z', '2026-10-01T10:00:00.001Z'], 'created in ISO form, unique');
    });

    test('plainText and cues follow the rules in tests/README.md', () => {
        assert.equal(Lint.plainText('&lt;p&gt;A &lt;b&gt;bold&lt;/b&gt; &amp;amp; B&lt;/p&gt;'), 'A bold & B');
        assert.equal(Lint.plainText('a < b <!-- note --> &NBSP;c&#x41;&#66;&copy;'), 'a < b cAB&copy;');
        assert.equal(Lint.plainText(null), '');
        const vtt = '\uFEFFWEBVTT\r\n\r\nNOTE a note\r\n\r\n1\r\n00:01.5 --> 00:02.000\r\nno hours, one decimal\r\n\r\n00:03.000 -> 00:04.000\r\nnot a cue\r\n\r\n'
                  + 'intro\r\n01:02:03,250 --> 01:02:04.000 align:start\r\n<v Ada>Hello</v>\r\nworld\r\n\r\n00:00:05.000 --> 00:00:06.000\r\n\r\n';
        assert.deepStrictEqual(Lint.cues(vtt), [{ start: 1.5, end: 2, text: 'no hours, one decimal' }, { start: 3723.25, end: 3724, text: 'Hello world' }]);
        assert.deepStrictEqual(Lint.timeSpan('t=1.5e1&xywh=percent:1,2,3,4'), { start: 15, end: 15 });
        assert.deepStrictEqual(Lint.box('t=1,2&xywh=percent:-5,2.5,1e1,40'), { left: -5, top: 2.5, width: 10, height: 40 });
        assert.deepStrictEqual(Lint.clipSpan([{ in: 10, out: 0, duration: 0 }], 70), { start: 10, duration: 60 });
    });

    test('checkVTT: the header, cue timings as the player reads them, cues that end before they start', () => {
        assert.deepStrictEqual(Lint.checkVTT('WEBVTT\n\n1\n00:01.000 --> 00:02.500\nHello\n\n1:00:01.000 --> 1:00:02.000 align:start\nLater'), []);
        assert.deepStrictEqual(Lint.checkVTT(String.fromCharCode(0xFEFF) + 'WEBVTT - a title\r\n\r\nNOTE a --> in a note line\r\n\r\n00:01.000 --> 00:02.000\r\nHi')
            .map((problem) => problem.line), [3], 'a "-->" outside a timing line counts as one');
        assert.deepStrictEqual(Lint.checkVTT('00:01.000 --> 00:02.000\nHi'), [{ line: 1, message: 'Does not start with the line "WEBVTT"; the player reads no subtitles from it.' }]);
        const problems = Lint.checkVTT('WEBVTT\n\n00:01,000 --> 00:02.000\nA\n\n00:01.00 --> 00:02.000\nB\n\n75:00.000 --> 76:00.000\nC\n\n00:03.000 --> 00:02.000\nD');
        assert.deepStrictEqual(problems.map((problem) => problem.line), [3, 6, 9, 12]);
        assert.equal(problems[0].message, 'The cue timing "00:01,000 --> 00:02.000" is not mm:ss.ttt --> mm:ss.ttt or hh:mm:ss.ttt --> hh:mm:ss.ttt (a dot before exactly three digits); the player skips such a cue or shows it at another time.');
        assert.equal(problems[3].message, 'The cue ends at or before its start (00:03.000 --> 00:02.000); it is never shown.');
    });

    test('messages give seconds to the millisecond; the all-types fixture has no lint errors', () => {
        const result = Lint.run({ hypervideo: {}, info: { start: 0, end: 10.000000000000002 }, chapters: [{ start: 10.999999999999998, title: 'Late' }] });
        assert.equal(result.findings[0].message, 'Is at 11 s, outside the video (0 s to 10 s); the player never reaches it.');
        assert.equal(result.findings[0].ref, 10.999999999999998, 'the ref stays as stored');
        const bundle = Serializer.readBundle(allTypesFolder(), 'folder');
        assert.deepStrictEqual(Lint.run(Lint.partsOf(bundle, { hypervideoId: '1' })).findings.filter((finding) => finding.severity === 'error'), []);
    });

    test('checkFolder: nothing in a consistent folder', () => {
        assert.deepStrictEqual(Lint.checkFolder(allTypesFolder()), []);
    });

    test('checkFolder: files that do not agree with each other', () => {
        const files = allTypesFolder(),
              hv    = 'hypervideos/1/';
        files['tagdefinitions.json'] = '{ "a": ';
        files['hypervideos/_index.json'].hypervideos['6'] = './6';
        files['hypervideos/_index.json'].hypervideos['7'] = '../outside';
        files['hypervideos/5/hypervideo.json'] = clone(files[hv + 'hypervideo.json']);
        files['hypervideos/5/hypervideo.json'].subtitles = [];
        files[hv + 'annotations/9.json'] = [];
        files[hv + 'annotations/_index.json'].annotationfiles['8'] = { name: 'gone' };
        files[hv + 'annotations/_index.json'].local = { name: 'legacy entry', src: 'local.json' };
        files[hv + 'annotations/local.json'] = [];
        files[hv + 'subtitles/de.vtt'] = 'WEBVTT\n';
        files[hv + 'subtitles/en.vtt'] = files[hv + 'subtitles/en.vtt'].replace('00:00:00.500 --> 00:00:04.000', '00:00:00,500 --> 00:00:04.000');
        files[hv + 'hypervideo.json'].subtitles.push({ src: 'fr.vtt', srclang: 'fr' });
        const problems = Lint.checkFolder(files);
        assert.match(problems.find((problem) => problem.path === 'tagdefinitions.json').message, /^Is not valid JSON: /);
        assert.deepStrictEqual(problems.filter((problem) => problem.path !== 'tagdefinitions.json'), [
            { path: hv + 'annotations/9.json', message: 'Has no entry in annotations/_index.json; FrameTrail does not load these annotations.' },
            { path: hv + 'annotations/_index.json', message: 'Lists the annotation file "8", but hypervideos/1/annotations/8.json is missing; FrameTrail cannot load the hypervideo.' },
            { path: hv + 'hypervideo.json', message: 'Lists subtitles "fr", but hypervideos/1/subtitles/fr.vtt is missing.' },
            { path: hv + 'subtitles/de.vtt', message: 'Is not listed in the subtitles of hypervideos/1/hypervideo.json; FrameTrail does not show it.' },
            { path: hv + 'subtitles/en.vtt', message: 'Line 4: The cue timing "00:00:00,500 --> 00:00:04.000" is not mm:ss.ttt --> mm:ss.ttt or hh:mm:ss.ttt --> hh:mm:ss.ttt (a dot before exactly three digits); the player skips such a cue or shows it at another time.' },
            { path: 'hypervideos/5/annotations/_index.json', message: 'Is missing; on a server FrameTrail then loads no hypervideo at all.' },
            { path: 'hypervideos/5/hypervideo.json', message: 'Is not listed in hypervideos/_index.json; FrameTrail does not show this hypervideo.' },
            { path: 'hypervideos/_index.json', message: 'Lists hypervideo "6" in "./6", but hypervideos/6/hypervideo.json is missing; FrameTrail cannot load it.' },
            { path: 'hypervideos/_index.json', message: 'Lists hypervideo "7" in "../outside", which is no folder inside hypervideos/.' }
        ]);
    });

    test('checkFolder: a project file\'s folder, JSON given as text', () => {
        const page  = HTMLFormat.write(Serializer.readBundle(allTypesFolder(), 'folder')),
              files = HTMLFormat.readProject(page).files;
        assert.deepStrictEqual(Lint.checkFolder(files), []);
        const text = Object.fromEntries(Object.entries(files).map(([file, content]) => [file, file.endsWith('.json') ? JSON.stringify(content) : content]));
        assert.deepStrictEqual(Lint.checkFolder(text), []);
    });

});

describe('FrameTrailSerializer: folders for export', () => {

    const allTypesFolder = () => readDataFolder(path.join(FIXTURES, 'data', 'all-types'));

    // Every JSON file follows its schema, and the files agree with each other.
    function assertConsistent(files) {
        for (const file of Object.keys(files).filter((name) => name.endsWith('.json'))) {
            const errors = validator.validate(Serializer.schemaOfFile(file), files[file]);
            if (errors.length) { assert.fail(file + '\n' + formatErrors(errors)); }
        }
        assert.deepStrictEqual(Lint.checkFolder(files), []);
    }

    // all-types with a copy of its hypervideo as "2", an overview map with a
    // marker for each, and a resource nobody uses.
    function twoHypervideos() {
        const files = allTypesFolder();
        for (const file of Object.keys(files).filter((name) => name.startsWith('hypervideos/1/'))) {
            files[file.replace('hypervideos/1/', 'hypervideos/2/')] = clone(files[file]);
        }
        const index = files['hypervideos/_index.json'];
        index['hypervideo-increment'] = 2;
        index.hypervideos['2'] = './2';
        index.overviewMap = { background: 'map.svg', fit: 'contain', markers: { 1: { x: 0.2, y: 0.3, size: 5 }, 2: { x: 0.6, y: 0.4, size: 5 } } };
        files['resources/_index.json'].resources['90'] = Object.assign(clone(files['resources/_index.json'].resources['2']), {
            name: 'Unused', src: '1_1790001000_unused.png', thumb: '1_1790001000_thumb_unused.png'
        });
        return files;
    }

    test('selectFolder: the chosen hypervideos and their markers; the library stays', () => {
        const files    = twoHypervideos(),
              before   = clone(files),
              selected = Serializer.selectFolder(files, ['2']);
        assert.deepStrictEqual(files, before, 'the map given is not changed');
        assert.deepStrictEqual(selected['hypervideos/_index.json'].hypervideos, { 2: './2' });
        assert.deepStrictEqual(Object.keys(selected['hypervideos/_index.json'].overviewMap.markers), ['2']);
        assert.deepStrictEqual(Object.keys(selected).filter((name) => name.startsWith('hypervideos/1/')), []);
        assert.ok(selected['hypervideos/2/hypervideo.json'] && selected['hypervideos/2/annotations/_index.json'] && selected['hypervideos/2/subtitles/en.vtt']);
        assert.deepStrictEqual(selected['resources/_index.json'], files['resources/_index.json']);
        assertConsistent(selected);
        assert.deepStrictEqual(Object.keys(Serializer.readBundle(selected, 'folder').hypervideos), ['2']);
        assert.deepStrictEqual(Object.keys(Serializer.selectFolder(files)['hypervideos/_index.json'].hypervideos), ['1', '2'], 'default: all');
        assert.throws(() => Serializer.selectFolder({}, ['1']), /Missing hypervideos\/_index\.json/);
    });

    test('withoutLibrary: no resources listed, nothing points back at them, the hypervideos still have their media', () => {
        const files  = twoHypervideos(),
              before = clone(files),
              hv     = 'hypervideos/1/';
        files[hv + 'hypervideo.json'].clips[0].src = null;   // a clip that names its video only by its resource
        const bare = Serializer.withoutLibrary(files);
        assert.deepStrictEqual(Object.assign(clone(files), { [hv + 'hypervideo.json']: before[hv + 'hypervideo.json'] }), before, 'the map given is not changed');
        assert.deepStrictEqual(bare['resources/_index.json'], { 'resources-increment': files['resources/_index.json']['resources-increment'], resources: {} });
        assert.deepStrictEqual(bare[hv + 'hypervideo.json'].clips[0], Object.assign(clone(before[hv + 'hypervideo.json'].clips[0]), { resourceId: null }), 'the src comes from the resource');
        const items = bare[hv + 'hypervideo.json'].contents.concat(bare[hv + 'annotations/1.json']);
        assert.ok(items.every((item) => !('frametrail:resourceId' in item.body)));
        assert.deepStrictEqual(Serializer.mediaPaths(bare).filter((file) => /unused/.test(file)), [], 'the library\'s other files are not referred to');
        assert.ok(Serializer.mediaPaths(bare).includes('1_1790000000_fixture-lecture.mp4'), 'the video is');
        assertConsistent(bare);
        assert.deepStrictEqual(Lint.run(Lint.partsOf(Serializer.readBundle(bare, 'folder'), { hypervideoId: '1' })).findings.filter((finding) => finding.rule === 'unknown-resource'), []);
    });

    test('mediaPaths: the files in resources/ a folder refers to, not URLs, nothing outside', () => {
        const files = twoHypervideos();
        files['hypervideos/2/hypervideo.json'].meta.posterFrame = 'poster.jpg';
        assert.deepStrictEqual(Serializer.mediaPaths(files), [
            '1_1790000000_fixture-lecture.mp4',
            '1_1790000000_thumb_fixture-lecture.png',
            '1_1790000060_dna-double-helix.png',
            '1_1790000060_thumb_dna-double-helix.png',
            '1_1790000120_narration.mp3',
            '1_1790000180_handout.pdf',
            '1_1790000180_thumb_handout.png',
            '1_1790000780_thumb_dna.png',
            '1_1790001000_thumb_unused.png',
            '1_1790001000_unused.png',
            'map.svg',
            'poster.jpg'
        ]);
        // Only through the items: the library left out, the paths items carry are still there.
        delete files['resources/_index.json'];
        const hypervideo = files['hypervideos/1/hypervideo.json'];
        hypervideo.meta.thumb = '../outside.png';
        hypervideo.clips[0].src = '/absolute/video.mp4';
        assert.deepStrictEqual(Serializer.mediaPaths(files).filter((file) => !/^1_/.test(file)), ['map.svg', 'poster.jpg']);
        assert.ok(Serializer.mediaPaths(files).includes('1_1790000180_handout.pdf'), 'from the PDF overlay');
        assert.ok(!Serializer.mediaPaths(files).includes('1_1790001000_unused.png'));
    });

    test('resourceUses: items and clips by id, the map background and poster frames by file', () => {
        const files     = twoHypervideos(),
              resources = files['resources/_index.json'].resources,
              uses      = (id) => Serializer.resourceUses(files, id, resources[id]);

        // The video: the clip, an overlay and an annotation in each hypervideo.
        assert.deepStrictEqual(uses('1').filter((use) => use.type === 'clip'), [
            { type: 'clip', hypervideoId: '1' },
            { type: 'clip', hypervideoId: '2' }
        ]);
        assert.ok(uses('1').some((use) => use.type === 'Overlay' && use.hypervideoId === '1'));
        assert.ok(uses('1').some((use) => use.type === 'annotationsfile' && use.hypervideoId === '2' && use.annotationfilesId === '1'));
        assert.deepStrictEqual(Serializer.resourceUses(files, 1, resources['1']), uses('1'), 'a number is the same id');
        assert.deepStrictEqual(uses('90'), [], 'a resource nobody uses');

        // The map background and poster frames name the file.
        files['hypervideos/_index.json'].overviewMap.background = resources['90'].src;
        assert.deepStrictEqual(uses('90'), [{ type: 'overviewMap' }]);
        delete files['hypervideos/_index.json'].overviewMap;
        files['config.json'].overviewMap = { background: resources['90'].src, markers: [] };
        assert.deepStrictEqual(uses('90'), [{ type: 'overviewMap' }], 'the legacy map in config.json');
        delete files['config.json'].overviewMap;
        files['hypervideos/2/hypervideo.json'].meta.posterFrame = resources['90'].src;
        assert.deepStrictEqual(uses('90'), [{ type: 'posterFrame', hypervideoId: '2' }]);
        assert.deepStrictEqual(Serializer.resourceUses(files, '90'), [], 'without the entry its file is not known');

        // Files as text, as a folder map may hold them.
        files['hypervideos/2/hypervideo.json'] = JSON.stringify(files['hypervideos/2/hypervideo.json']);
        assert.deepStrictEqual(uses('90'), [{ type: 'posterFrame', hypervideoId: '2' }]);
    });

    test('localAuthors: account annotations become their authors\' guest annotations', () => {
        const files  = allTypesFolder(),
              before = clone(files),
              dir    = 'hypervideos/1/annotations/',
              demo   = Serializer.guestUserID('demo'),
              local  = Serializer.localAuthors(files);
        assert.deepStrictEqual(files, before, 'the map given is not changed');
        assert.deepStrictEqual(local.ids, { 1: demo });
        assert.equal(local.files[dir + '1.json'], undefined);
        assert.equal(local.files[dir + demo + '.json'].length, files[dir + '1.json'].length);
        assert.ok(local.files[dir + demo + '.json'].every((item) => item.creator.id === demo && item.creator.nickname === 'demo'));
        assert.deepStrictEqual(local.files[dir + '_index.json'], {
            mainAnnotation: demo,
            annotationfiles: { [demo]: Object.assign({}, files[dir + '_index.json'].annotationfiles['1'], { ownerId: demo, owner: 'demo' }) }
        });
        assertConsistent(local.files);
        assert.deepStrictEqual(Serializer.localAuthors(local.files), { files: local.files, ids: {} }, 'nothing left to do');

        const joscha = Serializer.localAuthors(files, { names: { 1: 'Joscha' } });
        assert.ok(joscha.files[dir + Serializer.guestUserID('Joscha') + '.json'], 'a given name comes first');
        assert.equal(joscha.files[dir + '_index.json'].annotationfiles[Serializer.guestUserID('Joscha')].owner, 'Joscha');
    });

    test('localAuthors: two accounts with the same name share a file; guests and imported items of others', () => {
        const files = allTypesFolder(),
              dir   = 'hypervideos/1/annotations/',
              anna  = Serializer.guestUserID('Anna');
        const second = files[dir + '1.json'].slice(0, 2).map((item, i) => Object.assign(clone(item), {
            creator: { nickname: 'DEMO', type: 'Person', id: '2' }, created: '2026-10-08T10:00:0' + i + '.000Z'
        }));
        files[dir + '2.json'] = second;
        files[dir + '_index.json'].annotationfiles['2'] = { name: 'DEMO', description: '', created: 1791000000, lastchanged: 1791999999000, hidden: false, owner: ' DEMO ', ownerId: 2 };
        // A guest's file, which also holds an item someone imported with its account creator.
        const imported = Object.assign(clone(files[dir + '1.json'][0]), { creator: { nickname: 'Bert', type: 'Person', id: '7' }, created: '2026-10-08T11:00:00.000Z' });
        const guestItem = Object.assign(clone(files[dir + '1.json'][1]), { creator: { nickname: 'Anna', type: 'Person', id: anna } });
        files[dir + anna + '.json'] = [guestItem, imported];
        files[dir + '_index.json'].annotationfiles[anna] = { name: 'Anna', description: '', created: 1791000000, lastchanged: 1791000000000, hidden: false, owner: 'Anna', ownerId: anna };

        const local = Serializer.localAuthors(files),
              demo  = Serializer.guestUserID('demo'),
              entry = local.files[dir + '_index.json'].annotationfiles;
        assert.deepStrictEqual(local.ids, { 1: demo, 2: demo, 7: Serializer.guestUserID('Bert') });
        assert.deepStrictEqual(Object.keys(entry).sort(), [anna, demo].sort());
        assert.equal(local.files[dir + demo + '.json'].length, files[dir + '1.json'].length + 2, 'merged');
        assert.equal(entry[demo].created, 1791000000, 'the earliest creation');
        assert.equal(entry[demo].lastchanged, 1791999999000, 'the latest change');
        assert.deepStrictEqual(local.files[dir + anna + '.json'].map((item) => item.creator.id), [anna, Serializer.guestUserID('Bert')]);
        assert.deepStrictEqual(entry[anna], files[dir + '_index.json'].annotationfiles[anna], 'a guest\'s entry stays');
        assertConsistent(local.files);
    });

    test('localAuthors: a hypervideo made in memory, without indexes, and a listed file that is missing', () => {
        const item  = { creator: { nickname: 'Joscha', type: 'Person', id: '3' }, created: '2026-10-08T10:00:00.000Z', body: {}, target: {} },
              local = Serializer.localAuthors({ 'hypervideos/4/hypervideo.json': {}, 'hypervideos/4/annotations/3.json': [item] }, { names: { 3: 'Joscha J' } }),
              id    = Serializer.guestUserID('Joscha J');
        assert.deepStrictEqual(Object.keys(local.files), ['hypervideos/4/hypervideo.json', 'hypervideos/4/annotations/' + id + '.json'], 'no index is made');
        assert.equal(local.files['hypervideos/4/annotations/' + id + '.json'][0].creator.id, id);

        const files = allTypesFolder();
        files['hypervideos/1/annotations/_index.json'].annotationfiles['5'] = { name: 'gone', owner: 'Gone' };
        const missing = Serializer.localAuthors(files).files;
        assert.ok(missing['hypervideos/1/annotations/_index.json'].annotationfiles[Serializer.guestUserID('Gone')], 'the entry is renamed');
        assert.equal(missing['hypervideos/1/annotations/' + Serializer.guestUserID('Gone') + '.json'], undefined, 'no file is made up');
    });

});

describe('FrameTrailKeyframes', () => {

    test('normalizeKeyframes sorts, drops broken keyframes and tiny rotations', () => {
        const keyframes = Keyframes.normalizeKeyframes([
            { t: 2, xywh: [0, 0, 10, 10], ease: 'easeInOut' },
            { t: 1, xywh: ['5', 5, 10, 10], r: 0.004 },
            { t: 3, xywh: [1, 2] }
        ]);
        assert.deepStrictEqual(keyframes, [{ t: 1, xywh: [5, 5, 10, 10] }, { t: 2, xywh: [0, 0, 10, 10], ease: 'easeInOut' }]);
        assert.deepStrictEqual(Keyframes.unionBox(keyframes, 1, 2), { left: 0, top: 0, width: 15, height: 15 });
    });

    test('eases', () => {
        assert.ok(Math.abs(Keyframes.easeFn('easeInOut')(0.5) - 0.5) < 1e-6);
        assert.ok(Keyframes.hasEase('springBouncy'));
        assert.ok(!Keyframes.hasEase('nope'));
    });

    test('every ease the schemas allow exists', () => {
        const eases = readJSON(path.join(ROOT, 'schemas', 'common.schema.json')).$defs.ease.enum;
        assert.deepStrictEqual(eases.filter((ease) => !Keyframes.hasEase(ease)), []);
    });

    // Two outlines of four points; the first keyframe says which points are curves.
    const OUTLINE_A = [{ x: 0, y: 0, smooth: true }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
          OUTLINE_B = [{ x: 10, y: 20 }, { x: 100, y: 40, smooth: true }, { x: 80, y: 100 }, { x: 20, y: 60 }],
          morphing  = () => [
              { t: 10, xywh: [0, 0, 10, 10], points: clone(OUTLINE_A) },
              { t: 20, xywh: [10, 0, 10, 10], ease: 'hold', points: clone(OUTLINE_B) },
              { t: 30, xywh: [20, 0, 10, 10], r: 15, points: clone(OUTLINE_A) }
          ],
          near = (a, b) => Math.abs(a - b) < 1e-9;

    test('normalizeKeyframes keeps an outline as its last key, and drops one that is not a list of points', () => {
        const keyframes = Keyframes.normalizeKeyframes([
            { t: 2, points: [{ x: '1', y: 2, smooth: true, extra: 1 }, { x: 3, y: 4, smooth: false }, { x: 5, y: 6 }], ease: 'hold', r: 5, xywh: [0, 0, 10, 10] },
            { t: 1, xywh: [0, 0, 10, 10], points: [{ x: 1, y: 2 }, { x: 3 }, { x: 5, y: 6 }] },
            { t: 3, xywh: [0, 0, 10, 10], points: 'M0,0 L1,1' },
            { t: 4, xywh: [0, 0, 10, 10], points: [] },
            { t: 5, xywh: [0, 0, 10, 10], points: [{ x: 1, y: null }, { x: 3, y: 4 }, { x: 5, y: 6 }] }
        ]);
        assert.deepStrictEqual(keyframes, [
            { t: 1, xywh: [0, 0, 10, 10] },
            { t: 2, xywh: [0, 0, 10, 10], r: 5, ease: 'hold', points: [{ x: 1, y: 2, smooth: true }, { x: 3, y: 4 }, { x: 5, y: 6 }] },
            { t: 3, xywh: [0, 0, 10, 10] },
            { t: 4, xywh: [0, 0, 10, 10] },
            { t: 5, xywh: [0, 0, 10, 10] }
        ]);
        assert.deepStrictEqual(Object.keys(keyframes[1]), ['t', 'xywh', 'r', 'ease', 'points']);
        assert.deepStrictEqual(Keyframes.normalizeKeyframes(morphing()), morphing(), 'a track as the editor writes it stays as it is');
    });

    test('morphs: every keyframe has an outline of the same number of points, three or more', () => {
        assert.ok(Keyframes.morphs(morphing()));
        assert.ok(Keyframes.morphs([morphing()[0]]), 'one keyframe is enough');
        assert.ok(!Keyframes.morphs([]));
        assert.ok(!Keyframes.morphs(undefined));
        assert.ok(!Keyframes.morphs([{ t: 1, xywh: [0, 0, 10, 10] }, { t: 2, xywh: [0, 0, 10, 10] }]), 'box motion only');
        const some = morphing();
        delete some[1].points;
        assert.ok(!Keyframes.morphs(some), 'one keyframe without an outline');
        const uneven = morphing();
        uneven[2].points.pop();
        assert.ok(!Keyframes.morphs(uneven), 'another number of points');
        const two = morphing().map((kf) => Object.assign(kf, { points: kf.points.slice(0, 2) }));
        assert.ok(!Keyframes.morphs(two), 'two points are no outline');
    });

    test('samplePoints: straight lines with the eased progress of the segment, holding at the ends', () => {
        const track = morphing();
        track[1].ease = 'easeIn';
        assert.deepStrictEqual(Keyframes.samplePoints(track, 5), OUTLINE_A, 'before the first keyframe');
        assert.deepStrictEqual(Keyframes.samplePoints(track, 10), OUTLINE_A);
        assert.deepStrictEqual(Keyframes.samplePoints(track, 99), OUTLINE_A, 'after the last keyframe');
        assert.deepStrictEqual(Keyframes.samplePoints(track, 15), [{ x: 5, y: 10, smooth: true }, { x: 100, y: 20 }, { x: 90, y: 100 }, { x: 10, y: 80 }], 'halfway, linear');
        assert.deepStrictEqual(Keyframes.samplePoints(track, 20), [{ x: 10, y: 20, smooth: true }, { x: 100, y: 40 }, { x: 80, y: 100 }, { x: 20, y: 60 }],
            'at a keyframe its outline, with corner or curve as the first keyframe says');
        const eased = Keyframes.samplePoints(track, 22.5)[3],
              e     = Keyframes.easeFn('easeIn')(0.25);
        assert.ok(e > 0 && e < 0.25, 'easeIn starts slowly');
        assert.ok(near(eased.x, 20 + (0 - 20) * e) && near(eased.y, 60 + (100 - 60) * e), 'the same progress as the box');
        const box = Keyframes.sampleKeyframes(track, 22.5);
        assert.ok(near(box[0], 10 + 10 * e));
    });

    test('samplePoints: hold keeps the outline until the next keyframe; no outline without two that fit', () => {
        const track = morphing();
        assert.deepStrictEqual(Keyframes.samplePoints(track, 29.9), Keyframes.samplePoints(track, 20), 'hold');
        assert.deepStrictEqual(Keyframes.samplePoints(track, 30), OUTLINE_A);
        assert.equal(Keyframes.samplePoints([], 1), null);
        assert.equal(Keyframes.samplePoints([{ t: 1, xywh: [0, 0, 10, 10] }], 1), null);
        delete track[1].points;
        assert.equal(Keyframes.samplePoints(track, 15), null, 'the next keyframe has no outline');
        const uneven = morphing();
        uneven[1].points.pop();
        assert.equal(Keyframes.samplePoints(uneven, 15), null, 'the next keyframe has another number of points');
    });

    test('inheritPoints: a keyframe without an outline gets the one the track had at its time', () => {
        const prev = morphing(),
              own  = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }],
              next = [
                  { t: 10, xywh: [5, 5, 10, 10], ease: 'easeOut' },
                  { t: 13.333, xywh: [0, 0, 10, 10] },
                  { t: 20, xywh: [0, 0, 10, 10], points: own }
              ],
              out  = Keyframes.inheritPoints(next, prev);
        assert.deepStrictEqual(out[0], { t: 10, xywh: [5, 5, 10, 10], ease: 'easeOut', points: OUTLINE_A }, 'at an unchanged time exactly its outline');
        assert.deepStrictEqual(out[1].points, [{ x: 3.33, y: 6.67, smooth: true }, { x: 100, y: 13.33 }, { x: 93.33, y: 100 }, { x: 6.67, y: 86.67 }], 'sampled, to two decimals');
        assert.equal(out[2], next[2], 'a keyframe with an outline is left alone');
        assert.ok(Keyframes.morphs(out));
        assert.equal(next[0].points, undefined, 'the keyframes given are not changed');
        const boxOnly = [{ t: 1, xywh: [0, 0, 10, 10] }];
        assert.equal(Keyframes.inheritPoints(next, boxOnly), next, 'nothing to inherit from a track that does not morph');
        assert.equal(Keyframes.inheritPoints(next, undefined), next);
        assert.equal(Keyframes.inheritPoints(null, prev), null);
    });

    test('outline geometry: segments, bounds, the middle of a segment, fitting into a box', () => {
        const corners = [{ x: 10, y: 20 }, { x: 60, y: 20 }, { x: 35, y: 70 }];
        assert.ok(Keyframes.outlineSegments(corners).every((seg) => seg.straight));
        assert.equal(Keyframes.outlineSegments(corners).length, 3, 'the last segment closes the outline');
        assert.deepStrictEqual(Keyframes.outlineBounds(corners), [10, 20, 60, 70]);
        assert.deepStrictEqual(Keyframes.outlineMidpoint(corners, 0), { x: 35, y: 20 });
        assert.deepStrictEqual(Keyframes.outlineMidpoint(corners, 2), { x: 22.5, y: 45 }, 'of the closing segment');
        assert.deepStrictEqual(Keyframes.fitPoints(corners, [10, 20, 60, 70]), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }]);

        const curved = [{ x: 0, y: 0, smooth: true }, { x: 100, y: 0, smooth: true }, { x: 100, y: 100, smooth: true }, { x: 0, y: 100, smooth: true }],
              bounds = Keyframes.outlineBounds(curved);
        assert.ok(bounds[0] < 0 && bounds[1] < 0 && bounds[2] > 100 && bounds[3] > 100, 'a curve bulges past its points');
        assert.equal(Keyframes.outlineMidpoint(curved, 0).smooth, true, 'a point put on a curve is a curve');
        const fitted = Keyframes.outlineBounds(Keyframes.fitPoints(curved, bounds));
        assert.ok(fitted.every((v, i) => Math.abs(v - [0, 0, 100, 100][i]) < 0.02), 'fitted, the outline fills its box');
        assert.equal(Keyframes.fitPoints(curved, bounds)[0].smooth, true);
    });

    test('edits of a morphing track keep it morphing and leave the track given alone', () => {
        const track  = morphing(),
              before = clone(track);

        const seeded = Keyframes.seedPoints(Keyframes.stripPoints(track), OUTLINE_B);
        assert.ok(Keyframes.morphs(seeded));
        assert.deepStrictEqual(seeded.map((kf) => kf.points), [OUTLINE_B, OUTLINE_B, OUTLINE_B]);
        assert.notEqual(seeded[0].points, seeded[1].points, 'each keyframe has its own copy');
        assert.deepStrictEqual(seeded[1].ease, 'hold', 'the rest of a keyframe is kept');

        const stripped = Keyframes.stripPoints(track);
        assert.ok(!Keyframes.morphs(stripped));
        assert.deepStrictEqual(stripped, [{ t: 10, xywh: [0, 0, 10, 10] }, { t: 20, xywh: [10, 0, 10, 10], ease: 'hold' }, { t: 30, xywh: [20, 0, 10, 10], r: 15 }]);

        const inserted = Keyframes.insertPoint(track, 3);
        assert.ok(Keyframes.morphs(inserted));
        assert.deepStrictEqual(inserted.map((kf) => kf.points.length), [5, 5, 5]);
        assert.deepStrictEqual(inserted[0].points[4], { x: -6.25, y: 56.25, smooth: true }, 'in the middle of the closing segment, which curves into the first point');
        assert.deepStrictEqual(inserted[1].points.map((p) => !!p.smooth), [true, false, false, false, true], 'corner or curve as in the first keyframe');
        // The middle of a segment is linear in the points: inserting and sampling commute
        const linear = morphing();
        delete linear[1].ease;
        const a = Keyframes.samplePoints(Keyframes.insertPoint(linear, 1), 14)[2],
              b = Keyframes.outlineMidpoint(Keyframes.samplePoints(linear, 14), 1);
        assert.ok(near(a.x, b.x) && near(a.y, b.y), 'the outline between the keyframes keeps its shape too');

        const removed = Keyframes.removePoint(track, 1);
        assert.ok(Keyframes.morphs(removed));
        assert.deepStrictEqual(removed[1].points, [{ x: 10, y: 20, smooth: true }, { x: 80, y: 100 }, { x: 20, y: 60 }]);

        const curve = Keyframes.smoothPoint(track, 2, true);
        assert.deepStrictEqual(curve.map((kf) => kf.points.map((p) => !!p.smooth)), [[true, false, true, false], [true, false, true, false], [true, false, true, false]]);
        const corner = Keyframes.smoothPoint(track, 0, false);
        assert.ok(corner.every((kf) => kf.points.every((p) => !('smooth' in p))));
        assert.ok(Keyframes.morphs(curve) && Keyframes.morphs(corner));

        assert.deepStrictEqual(track, before);
    });

});

describe('FrameTrailRingLayout', () => {

    const A      = 16 / 9,
          EPS    = 1e-6,
          SPACES = [[1094, 740], [1440, 815], [900, 500], [1920, 975], [700, 900]],
          COUNTS = [1, 7, 24, 60, 120],
          SIZES  = ['small', 'medium'];

    // Every layout of the spaces, counts and sizes that fits
    const layouts = SPACES.flatMap(([width, height]) => SIZES.flatMap((size) => COUNTS.map((count) => ({
        width, height, size, count, ring: RingLayout.layout({ width, height, aspect: A, count, size })
    })))).filter((entry) => entry.ring);

    const overlap = (a, b) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

    test('there are slots for every item, as many as the rings hold', () => {
        assert.ok(layouts.length >= SPACES.length * SIZES.length * 3, 'most of them fit');
        for (const { count, ring } of layouts) {
            assert.equal(ring.slots.length, RingLayout.capacity(ring.cols, ring.rows, ring.rings));
            assert.ok(ring.slots.length >= count, count + ' items, ' + ring.slots.length + ' slots');
        }
    });

    test('the slots run clockwise on one spiral from the cell left of the video\'s bottom row', () => {
        for (const { ring } of layouts) {
            assert.deepStrictEqual([ring.slots[0].c, ring.slots[0].r], [-1, ring.rows - 1]);
            for (let i = 1; i < ring.slots.length; i++) {
                const a = ring.slots[i - 1], b = ring.slots[i];
                assert.equal(Math.abs(a.c - b.c) + Math.abs(a.r - b.r), 1, 'slot ' + i + ' is next to the one before');
            }
            for (let j = 1; j <= ring.rings; j++) {
                const last = ring.slots.filter((slot) => slot.ring === j).pop();
                assert.deepStrictEqual([last.c, last.r], [-j, ring.rows - 1 + j], 'ring ' + j + ' ends in its bottom-left corner');
            }
        }
    });

    test('the slots stay inside the space, off the video and off each other', () => {
        for (const { width, height, ring } of layouts) {
            ring.slots.forEach((slot, i) => {
                assert.ok(slot.x >= -EPS && slot.y >= -EPS && slot.x + slot.w <= width + EPS && slot.y + slot.h <= height + EPS, 'slot ' + i + ' is inside');
                assert.ok(!overlap(slot, ring.video), 'slot ' + i + ' is off the video');
                for (let k = i + 1; k < ring.slots.length; k++) {
                    assert.ok(!overlap(slot, ring.slots[k]), 'slots ' + i + ' and ' + k + ' do not overlap');
                }
            });
        }
    });

    test('the grid fills the space edge to edge, the video is centred, the cells stay thumbnail-shaped', () => {
        for (const { width, height, ring } of layouts) {
            const near = (a, b) => Math.abs(a - b) < EPS;
            assert.ok(near(Math.min(...ring.slots.map((slot) => slot.x)), 0));
            assert.ok(near(Math.min(...ring.slots.map((slot) => slot.y)), 0));
            assert.ok(near(Math.max(...ring.slots.map((slot) => slot.x + slot.w)), width));
            assert.ok(near(Math.max(...ring.slots.map((slot) => slot.y + slot.h)), height));
            assert.ok(near(ring.video.x + ring.video.w / 2, width / 2) && near(ring.video.y + ring.video.h / 2, height / 2), 'the video is centred');
            const ratio = ring.cell.h / ring.cell.w;
            assert.ok(ratio >= 0.7 * 0.85 && ratio <= 0.7 * 1.15, 'cell ratio ' + ratio);
        }
    });

    test('the video keeps its shape and at least half its ringless width; more items never mean bigger cells', () => {
        for (const { width, height, ring } of layouts) {
            assert.ok(Math.abs(ring.video.w / ring.video.h - A) < EPS);
            assert.ok(ring.video.w >= 0.5 * Math.min(width, height * A) - EPS);
        }
        for (const [width, height] of SPACES) {
            for (const size of SIZES) {
                const across = COUNTS.map((count) => RingLayout.layout({ width, height, aspect: A, count, size }))
                                     .filter(Boolean).map((ring) => ring.across);
                assert.deepStrictEqual(across, [...across].sort((a, b) => a - b), width + '×' + height + ' ' + size);
            }
        }
        assert.equal(RingLayout.layout({ width: 1094, height: 740, aspect: A, count: 1000, size: 'medium' }), null);
        assert.equal(RingLayout.layout({ width: 0, height: 740, aspect: A, count: 1, size: 'medium' }), null);
    });

    test('a gap lies between the thumbnails, between them and the video, and around the ring', () => {
        const near = (a, b) => Math.abs(a - b) < EPS,
              apart = (a, b) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
        let tried = 0;
        for (const [width, height] of SPACES) {
            for (const size of SIZES) {
                for (const gap of [4, 30]) {
                    const ring = RingLayout.layout({ width, height, aspect: A, count: 24, size, gap });
                    if (!ring) { continue; }
                    tried++;
                    ring.slots.forEach((slot, i) => {
                        if (i > 0) { assert.ok(near(apart(ring.slots[i - 1], slot), gap), 'neighbours on the spiral are the gap apart'); }
                        assert.ok(apart(slot, ring.box) >= gap - EPS, 'slot ' + i + ' is the gap away from the video\'s block');
                    });
                    assert.ok(near(Math.min(...ring.slots.map((slot) => apart(slot, ring.box))), gap), 'the inner ring is the gap away from it');
                    assert.ok(near(Math.min(...ring.slots.map((slot) => slot.x)), gap) && near(Math.min(...ring.slots.map((slot) => slot.y)), gap), 'the gap at the left and the top');
                    assert.ok(near(Math.max(...ring.slots.map((slot) => slot.x + slot.w)), width - gap), 'at the right');
                    assert.ok(near(Math.max(...ring.slots.map((slot) => slot.y + slot.h)), height - gap), 'and at the bottom');
                    assert.ok(ring.video.x >= ring.box.x - EPS && ring.video.x + ring.video.w <= ring.box.x + ring.box.w + EPS, 'the video is in its block');
                    const ratio = ring.cell.h / ring.cell.w;
                    assert.ok(ratio >= 0.7 * 0.85 && ratio <= 0.7 * 1.15, 'cell ratio ' + ratio);
                }
                const s = RingLayout.strip({ width, height, aspect: A, size, gap: 30 });
                assert.ok(near(s.video.y + s.video.h + 30, s.strip.y), 'the strip is the gap below the video');
                assert.ok(s.strip.y + s.strip.h <= height - 30 + EPS, 'and above the bottom');
                assert.ok(near(s.strip.x, 30) && near(s.strip.x + s.strip.w, width - 30), 'and from the sides');
            }
        }
        assert.ok(tried >= 10, tried + ' layouts with a gap');
        assert.deepStrictEqual(RingLayout.layout({ width: 1094, height: 740, aspect: A, count: 24, size: 'medium', gap: 0 }),
                               RingLayout.layout({ width: 1094, height: 740, aspect: A, count: 24, size: 'medium' }), 'gap 0 is no gap');
    });

    test('the progress bar lies inside the video\'s block, along its edge', () => {
        const box = { x: 100, y: 50, w: 400, h: 200 };
        assert.deepStrictEqual(RingLayout.progressTrack(box, 4), { x: 102, y: 52, w: 396, h: 196 }, 'its outer edge on the block\'s edge');
    });

    test('the same hypervideo has the same rings at every player size', () => {
        for (const { width, height, size, count, ring } of layouts) {
            const twice = RingLayout.layout({ width: 2 * width, height: 2 * height, aspect: A, count, size });
            assert.deepStrictEqual([twice.across, twice.rings, twice.cols, twice.rows], [ring.across, ring.rings, ring.cols, ring.rows]);
            assert.ok(Math.abs(twice.video.w - 2 * ring.video.w) < EPS);
        }
    });

    test('placeByTime puts items where their time is and centres them when crowded', () => {
        const range = (n) => Array.from({ length: n }, (_, i) => i);
        assert.deepStrictEqual(RingLayout.placeByTime([13.5, 60.5, 111.5, 141.5, 161.5, 187.5, 205.5], 215.24, 24), [1, 6, 12, 15, 17, 20, 22], 'sparse: like a clock (161.5 s is just inside slot 18: in doubt, earlier)');
        assert.deepStrictEqual(RingLayout.placeByTime(range(10).map((i) => i * 0.1), 1, 10), range(10), 'a full track');
        assert.deepStrictEqual(RingLayout.placeByTime([9, 9.5, 9.9], 10, 10), [7, 8, 9], 'crowding at the end is pulled back');
        assert.deepStrictEqual(RingLayout.placeByTime([55, 55, 55], 100, 10), [4, 5, 6], 'a crowd is centred on its time');
        assert.deepStrictEqual(RingLayout.placeByTime([55, 55], 100, 10), [4, 5], 'in doubt, the earlier slot');
        assert.deepStrictEqual(RingLayout.placeByTime([52, 54], 100, 10), [4, 5], 'both in the first half of a slot: one before it');
        assert.deepStrictEqual(RingLayout.placeByTime([50.5], 100, 10), [5], 'alone, an item keeps the slot holding its time');
        assert.deepStrictEqual(RingLayout.placeByTime([1, 1, 1], 100, 10), [0, 1, 2], 'a crowd at the start is not pushed');
        const police = [12, 12.5, 13, 13.5, 14, 60.5, 111, 111.5, 112, 141, 141.5, 142, 142.5, 143, 161.5, 187, 187.5, 188, 204, 204.5, 205, 205.5, 206, 206.5];
        assert.deepStrictEqual(RingLayout.placeByTime(police, 215.24, 24), range(24), '24 items on 24 slots');
        const on26 = RingLayout.placeByTime(police, 215.24, 26);
        assert.ok(on26.every((slot, i) => slot >= 0 && slot < 26 && (i === 0 || slot > on26[i - 1])), 'strictly increasing: ' + on26);
        assert.equal(RingLayout.placeByTime([1, 2, 3], 10, 2), null, 'more items than slots');
        assert.deepStrictEqual(RingLayout.placeByTime([5, 1, 3], 0, 6), [0, 1, 2], 'without a duration: in order');
    });

    test('the strip stands below the video, both centred together, across the whole width', () => {
        for (const [width, height] of SPACES) {
            for (const size of SIZES) {
                const s = RingLayout.strip({ width, height, aspect: A, size });
                assert.ok(Math.abs(s.video.y + s.video.h - s.strip.y) < EPS);
                assert.ok(Math.abs((height - s.video.h - s.strip.h) / 2 - s.video.y) < EPS);
                assert.equal(s.strip.x, 0);
                assert.equal(s.strip.w, width);
                assert.ok(Math.abs(s.video.w / s.video.h - A) < EPS);
            }
        }
    });

});

describe('FrameTrailFit', () => {

    // A content laid out at scale f gets a box of width / f by height / f. It answers how much it overflows, and notes every scale it was laid out at.
    const content = (box, needs) => {
        const calls = [];
        const measure = (f) => {
            calls.push(f);
            const width = box.width / f, height = box.height / f, need = needs(width);
            return Math.max(need.height / height, need.width / width);
        };
        return { measure, calls };
    };
    // Text of a given length in lines of a given height, wrapped at the box's width
    const text = (length, line, word = 0) => (width) => ({ height: Math.ceil(length / width) * line, width: word });
    const overflow = (box, needs, f) => content(box, needs).measure(f);

    test('content that fits keeps its size, after one layout', () => {
        const c = content({ width: 400, height: 300 }, text(1000, 30));
        assert.equal(Fit.shrinkScale(c.measure), 1);
        assert.deepEqual(c.calls, [1]);
    });

    test('content of a fixed height shrinks by what it overflows', () => {
        const c = content({ width: 400, height: 200 }, () => ({ height: 300, width: 0 }));
        const f = Fit.shrinkScale(c.measure);
        assert.ok(Math.abs(f - 2 / 3) < 1e-9, String(f));
    });

    test('text that wraps less when laid out wider fits, and is not shrunk more than it must', () => {
        const box = { width: 300, height: 100 }, needs = text(3000, 24);
        const c = content(box, needs);
        const f = Fit.shrinkScale(c.measure);
        assert.ok(f < 1);
        assert.ok(overflow(box, needs, f) <= 1, 'fits');
        let best = Fit.DEFAULT_MIN;
        for (let g = Fit.DEFAULT_MIN; g <= 1; g += 0.001) { if (overflow(box, needs, g) <= 1) { best = g; } }
        assert.ok(best - f < 0.06, f + ' against ' + best);
        assert.ok(c.calls.length <= 6, String(c.calls.length));
        assert.equal(c.calls[c.calls.length - 1], f, 'laid out at the scale returned');
    });

    test('a word longer than the box shrinks to the box\'s width', () => {
        const c = content({ width: 300, height: 200 }, text(500, 24, 500));
        const f = Fit.shrinkScale(c.measure);
        assert.ok(Math.abs(f - 0.6) < 1e-9, String(f));
    });

    test('content too large stays at the smallest scale, laid out there', () => {
        const c = content({ width: 100, height: 50 }, () => ({ height: 5000, width: 0 }));
        assert.equal(Fit.shrinkScale(c.measure), Fit.DEFAULT_MIN);
        assert.equal(c.calls[c.calls.length - 1], Fit.DEFAULT_MIN);
        assert.equal(Fit.shrinkScale(content({ width: 100, height: 50 }, () => ({ height: 5000, width: 0 })).measure, { min: 0.5 }), 0.5);
    });

    test('content that needs more room when wider still ends at a scale that fits', () => {
        // It grows with its width: the first guess is too large
        const box = { width: 200, height: 100 }, needs = (width) => ({ height: 150 + width * 0.2, width: 0 });
        const f = Fit.shrinkScale(content(box, needs).measure);
        assert.ok(overflow(box, needs, f) <= 1 + 1e-9, String(f));
    });

    test('nothing to measure counts as fitting', () => {
        assert.equal(Fit.shrinkScale(() => NaN), 1);
    });

});

describe('FrameTrailAreaOpening', () => {

    const span = (start, end) => ({ start, end });

    // The course of an area over some moments: what step() asks for at each. A moment is a time, or [time, busy, tab]: tab is the index of the view in the active tab (0 when missing), null for one without the option.
    const run = (views, moments, state) => moments.map((moment) => {
        const [time, busy = false, tab = 0] = Array.isArray(moment) ? moment : [moment];
        const facts = (tab === null) ? { window: null } : AreaOpening.at(views[tab], time);
        const decision = AreaOpening.step(state, { ...facts, view: tab, busy });
        state = decision.state;
        return { time, open: decision.open, held: decision.held };
    });
    const opens = (views, moments) => run(views, moments).map((s) => s.open);

    test('a gap is a view\'s own, the default without one, and never negative or endless', () => {
        assert.equal(AreaOpening.gapOf(undefined), AreaOpening.DEFAULT_GAP);
        assert.equal(AreaOpening.gapOf('5'), AreaOpening.DEFAULT_GAP);
        assert.equal(AreaOpening.gapOf(NaN), AreaOpening.DEFAULT_GAP);
        assert.equal(AreaOpening.gapOf(0), 0);
        assert.equal(AreaOpening.gapOf(7.5), 7.5);
        assert.equal(AreaOpening.gapOf(-2), 0);
        assert.equal(AreaOpening.gapOf(1e6), AreaOpening.MAX_GAP);
    });

    test('annotations that overlap, touch or follow within the gap share a window', () => {
        const spans = [span(40, 50), span(10, 20), span(15, 25), span(25, 30), span(33, 36), span(60, 61)];
        assert.deepEqual(AreaOpening.windows(spans, 3), [span(10, 36), span(40, 50), span(60, 61)], 'a gap of exactly 3 s is bridged, one of 4 s is not');
        assert.deepEqual(AreaOpening.windows(spans, 0), [span(10, 30), span(33, 36), span(40, 50), span(60, 61)], 'without a gap only what overlaps or touches');
        assert.deepEqual(AreaOpening.windows(spans, 10), [span(10, 61)]);
        assert.deepEqual(AreaOpening.windows(spans), AreaOpening.windows(spans, AreaOpening.DEFAULT_GAP));
    });

    test('an annotation inside a longer one does not end its window early', () => {
        assert.deepEqual(AreaOpening.windows([span(10, 60), span(20, 25), span(62, 70)], 3), [span(10, 70)]);
    });

    test('spans without a start and an end are left out, and the given ones are not changed', () => {
        const spans = [span(5, 6), { start: 1 }, null, span(9, 8), { start: '1', end: 2 }, span(NaN, 3)];
        assert.deepEqual(AreaOpening.windows(spans, 0), [span(5, 6)]);
        assert.deepEqual(AreaOpening.windows('none', 0), []);
        const given = [span(1, 2), span(3, 4)];
        AreaOpening.windows(given, 5);
        assert.deepEqual(given, [span(1, 2), span(3, 4)]);
    });

    test('a window holds its start and its end', () => {
        const list = AreaOpening.windows([span(10, 20), span(30, 40)], 3);
        assert.deepEqual(AreaOpening.windowAt(list, 10), span(10, 20));
        assert.deepEqual(AreaOpening.windowAt(list, 20), span(10, 20));
        assert.equal(AreaOpening.windowAt(list, 9.99), null);
        assert.equal(AreaOpening.windowAt(list, 25), null);
        assert.deepEqual(AreaOpening.windowAt(list, 35), span(30, 40));
        assert.equal(AreaOpening.windowAt(list, undefined), null);
    });

    test('a view wants the window the time lies in, with its own gap', () => {
        const view = { spans: [span(10, 20), span(22, 30)], gap: 3 };
        assert.deepEqual(AreaOpening.at(view, 21), { window: 10 });
        assert.deepEqual(AreaOpening.at(view, 30), { window: 10 });
        assert.deepEqual(AreaOpening.at(view, 31), { window: null });
        assert.deepEqual(AreaOpening.at({ spans: view.spans, gap: 1 }, 21), { window: null }, 'a smaller gap of its own');
        assert.deepEqual(AreaOpening.at({ spans: view.spans, gap: 1 }, 23), { window: 22 });
        assert.deepEqual(AreaOpening.at({ spans: view.spans }, 21), { window: 10 }, 'the default gap');
        assert.deepEqual(AreaOpening.at(undefined, 5), { window: null });
    });

    test('an area starts as its annotations say, whatever the viewer does', () => {
        const views = [{ spans: [span(10, 20)], gap: 3 }];
        assert.deepEqual(run(views, [[0, true]]), [{ time: 0, open: false, held: false }]);
        assert.deepEqual(run(views, [[12, true]]), [{ time: 12, open: true, held: false }]);
        assert.deepEqual(AreaOpening.step(undefined, { view: 0, window: null }).state, { view: 0, window: null });
    });

    test('it opens when an annotation starts and closes when the last one has ended', () => {
        const views = [{ spans: [span(10, 20), span(22, 30), span(50, 60)], gap: 3 }];
        assert.deepEqual(opens(views, [0, 5, 10, 15, 21, 25, 30.1, 40, 50, 60, 60.2]),
            [false, null, true, null, null, null, false, null, true, null, false],
            'nothing is asked while nothing changes: what was done by hand stays');
    });

    test('a seek into another window opens again, one within the same window does not', () => {
        const views = [{ spans: [span(10, 20), span(50, 60)], gap: 3 }];
        assert.deepEqual(opens(views, [12, 55, 51, 12]), [true, true, null, true]);
    });

    test('closing waits while the viewer uses the area; opening does not', () => {
        const views = [{ spans: [span(10, 20), span(50, 60)], gap: 3 }];
        const course = run(views, [12, [25, true], [26, true], 27, 28]);
        assert.deepEqual(course.map((s) => s.open), [true, null, null, false, null]);
        assert.deepEqual(course.map((s) => s.held), [false, true, true, false, false]);
        assert.deepEqual(opens(views, [12, [25, true], [52, true], 61]), [true, null, true, false], 'the next window comes while the viewer is still there');
    });

    test('only the view in the active tab counts, with its own gap', () => {
        // Two tabs of notes: the other tab's notes neither open the area nor keep it open
        const views = [{ spans: [span(10, 20), span(24, 30)], gap: 5 }, { spans: [span(10, 26), span(40, 50)], gap: 1 }];
        assert.deepEqual(opens(views, [10, 22, 30, 31, 45]), [true, null, null, false, null], 'tab 0: open across its own gap, closed when its note ends, the other tab\'s 40 to 50 does nothing');
        assert.deepEqual(opens(views, [[10, false, 1], [21, false, 1], [26.5, false, 1], [40, false, 1]]), [true, null, false, true], 'tab 1: its own gap of 1 s does not reach to 24');
        const step = AreaOpening.step({ view: 0, window: 10 }, { view: 0, window: 10, busy: false });
        assert.deepEqual(Object.keys(step).sort(), ['held', 'open', 'state'], 'it never names a tab');
    });

    test('a tab the viewer picks counts from then on', () => {
        const views = [{ spans: [span(10, 20)], gap: 3 }, { spans: [span(10, 30), span(60, 70)], gap: 3 }];
        assert.deepEqual(opens(views, [12, [15, false, 1], [25, false, 1], [30.1, false, 1]]), [true, true, null, false], 'within the windows of both: open, and closed with the picked one\'s');
        assert.deepEqual(opens(views, [5, 40, [62, false, 1]]), [false, null, true], 'a tab whose annotation is active opens the area');
        const course = run(views, [62, [63, true, 0], [64, true, 0], [65, false, 0]].map((m) => Array.isArray(m) ? m : [m, false, 1]));
        assert.deepEqual(course.map((s) => s.open), [true, null, null, false], 'one with nothing now closes it, once the viewer is done');
        assert.deepEqual(course.map((s) => s.held), [false, true, true, false]);
        assert.deepEqual(opens(views, [40, [41, false, 1], [42, false, 0]]), [false, null, null], 'between two tabs that want nothing now, nothing changes');
    });

    test('while the active tab\'s view does not have the option, nothing is done', () => {
        const views = [{ spans: [span(10, 20)], gap: 3 }];
        assert.deepEqual(run(views, [[12, true, null]]), [{ time: 12, open: null, held: false }], 'at the start too: the area is as its views start it');
        assert.deepEqual(opens(views, [[0, false, null], [12, false, 0]]), [null, true]);
        assert.deepEqual(opens(views, [[0, false, null], [30, true, 0]]), [null, null], 'picked later, it is no first decision: nothing wanted, nothing done');
        assert.deepEqual(opens(views, [12, [13, false, null], [14, false, 0]]), [true, null, null], 'passed over: back in the same window');
        assert.deepEqual(opens(views, [12, [25, false, null], [26, false, null], [27, false, 0]]), [true, null, null, false], 'passed over: the window ended meanwhile');
        assert.deepEqual(run(views, [12, [25, true], [26, true, null], [27, true, null]]).map((s) => s.held), [false, true, false, false], 'nothing waits there either');
    });

    test('Slavin: two tabs with the same notes in two languages', () => {
        // The right area of FrameTrail-Examples' slavin: tabs SK (tag slovak) and EN (tag english), openGap 5 each, over its notes
        const notes = [[42.84, 50.31, 's'], [42.84, 52.8, 'e'], [51.31, 56.38, ''], [116.07, 120.07, 'es'], [118.2, 122.2, 'es'], [119.44, 123.59, 'es'],
            [121.41, 125.41, 'es'], [123.13, 127.13, 'es'], [131.16, 141.93, 's'], [131.16, 141.93, 'e'], [157.38, 164.02, 'es'], [171.01, 175.01, 'es'],
            [178.11, 182.08, 'e'], [197.19, 203.69, 'es'], [253.36, 257.36, 's'], [253.99, 257.99, 'e'], [261.54, 265.54, 's'], [310.56, 314.56, 'e'],
            [312.61, 318.75, 's'], [320.6, 324.6, 's'], [320.73, 324.73, 'e'], [334.62, 338.62, 'e'], [334.62, 338.62, 's']];
        const tab = (tag) => ({ gap: 5, spans: notes.filter((note) => note[2].includes(tag)).map(([start, end]) => span(start, end)) });
        const views = [tab('s'), tab('e')];
        assert.deepEqual(opens(views, [30, 42.84, 50.31, 50.4, 52.8]), [false, true, null, false, null], 'SK: open at 42.8, closed at 50.3 although EN\'s note runs on');
        assert.deepEqual(opens(views, [116.1, [117, false, 1], [118.2, false, 1], [123.13, false, 1], [127.2, false, 1], [141.93, false, 1], [142, false, 1]]), [true, true, null, null, null, null, false], 'picked at 117, EN stays to the end of the passage (its window runs on to 141.93: 131.16 is within the gap)');
        assert.deepEqual(opens(views, [172, 175.1, 178.11, 180]), [true, false, null, null], 'SK: a note with the tag english only leaves the area closed');
        assert.deepEqual(opens(views, [[250, false, 1], [253.36, false, 1], [253.99, false, 1]]), [false, null, true], 'EN: open at 254.0, not at 253.4');
    });

});

describe('FrameTrailAnnotationList', () => {

    const span = (start, end) => ({ start, end });
    // A clip of 50 s that starts 100 s into its media: all times are absolute.
    const clip = { start: 100, end: 150, playhead: 120 };

    test('the list is in time order, and annotations that start together in the order they were made', () => {
        const list = [{ start: 20, created: 5 }, { start: 10, created: 9 }, { start: 20, created: 3 }, { start: 10, created: 2 }];
        assert.deepEqual(list.slice().sort(AnnotationList.compare), [list[3], list[1], list[2], list[0]]);
        assert.equal(AnnotationList.compare({ start: 1, created: 'b' }, { start: 1, created: 'a' }), 1);
        assert.equal(AnnotationList.compare({ start: 1 }, { start: 1 }), 0);
    });

    test('an annotation added at a time starts there and lasts four seconds, inside the clip', () => {
        assert.deepEqual(AnnotationList.at(120, clip), span(120, 124));
        assert.deepEqual(AnnotationList.at(148, clip), span(148, 150), 'cut at the clip\'s end');
        assert.deepEqual(AnnotationList.at(149.5, clip), span(146, 150), 'the last four seconds where less than one is left');
        assert.deepEqual(AnnotationList.at(150, clip), span(146, 150));
        assert.deepEqual(AnnotationList.at(20, clip), span(100, 104), 'a time before the clip is its start');
        assert.deepEqual(AnnotationList.at(999, clip), span(146, 150));
        assert.deepEqual(AnnotationList.at(1, { start: 0, end: 2.5 }), span(1, 2.5));
        assert.deepEqual(AnnotationList.at(2, { start: 0, end: 2.5 }), span(0, 2.5), 'a clip shorter than four seconds');
    });

    test('an empty list adds at the playhead', () => {
        assert.deepEqual(AnnotationList.slot(null, null, clip), span(120, 124));
        assert.deepEqual(AnnotationList.slot(null, null, { ...clip, playhead: 149.8 }), span(146, 150));
        assert.deepEqual(AnnotationList.slot(null, null, { ...clip, playhead: 3 }), span(100, 104));
    });

    test('above the first row it ends where that one starts, if there is room', () => {
        assert.deepEqual(AnnotationList.slot(null, span(110, 115), clip), span(106, 110));
        assert.deepEqual(AnnotationList.slot(null, span(102, 115), clip), span(100, 102), 'not before the clip\'s start');
        assert.equal(AnnotationList.slot(null, span(100.5, 115), clip), null, 'less than a second of room is no place');
        assert.equal(AnnotationList.slot(null, span(100, 115), clip), null);
        assert.equal(AnnotationList.slot(null, span(90, 115), clip), null, 'a first annotation from before the clip');
    });

    test('between two rows it starts where the upper one ends and fills the gap up to four seconds', () => {
        assert.deepEqual(AnnotationList.slot(span(110, 115), span(130, 135), clip), span(115, 119));
        assert.deepEqual(AnnotationList.slot(span(110, 115), span(117, 135), clip), span(115, 117), 'shortened to the gap');
        assert.deepEqual(AnnotationList.slot(span(110, 115), span(116, 135), clip), span(115, 116), 'a gap of one second is used');
    });

    test('without a gap it starts midway between the two starts and lasts four seconds', () => {
        assert.deepEqual(AnnotationList.slot(span(110, 115), span(115.5, 135), clip), span(112.75, 116.75), 'a gap below one second');
        assert.deepEqual(AnnotationList.slot(span(110, 115), span(115, 135), clip), span(112.5, 116.5), 'touching');
        assert.deepEqual(AnnotationList.slot(span(110, 130), span(120, 135), clip), span(115, 119), 'overlapping');
        assert.deepEqual(AnnotationList.slot(span(110, 130), span(110, 135), clip), span(110, 114), 'the same start: at that start');
        assert.deepEqual(AnnotationList.slot(span(146, 150), span(148, 150), clip), span(147, 150), 'cut at the clip\'s end');
    });

    test('below the last row it starts where that one ends', () => {
        assert.deepEqual(AnnotationList.slot(span(110, 115), null, clip), span(115, 119));
        assert.deepEqual(AnnotationList.slot(span(140, 148), null, clip), span(148, 150), 'cut at the clip\'s end');
        assert.deepEqual(AnnotationList.slot(span(140, 150), null, clip), span(146, 150), 'no room left: the last four seconds');
        assert.deepEqual(AnnotationList.slot(span(148, 150), null, clip), span(148, 150), 'not before the last row\'s start');
        assert.deepEqual(AnnotationList.slot(span(120, 149.5), null, clip), span(146, 150));
    });

    test('a place outside the clip gives a span inside it', () => {
        assert.deepEqual(AnnotationList.slot(span(160, 170), null, clip), span(146, 150), 'an annotation kept behind a shortened end');
        assert.deepEqual(AnnotationList.slot(span(155, 160), span(165, 170), clip), span(146, 150));
        assert.deepEqual(AnnotationList.slot(span(80, 85), span(90, 95), clip), span(100, 104));
        assert.deepEqual(AnnotationList.slot(span(149.9, 150), span(150, 150), clip), span(146, 150));
    });

    test('what is added lands at the place it was added at', () => {
        // Lists of annotations inside the clip, some overlapping, some touching; none start together (see the limit below).
        let seed = 7;
        const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
        for (let round = 0; round < 200; round++) {
            const count = 1 + Math.floor(random() * 6);
            const list = [];
            for (let i = 0; i < count; i++) {
                const start = 100 + Math.round(random() * 480) / 10;
                if (list.some((item) => item.start === start)) { continue; }
                list.push({ start, end: Math.min(150, start + Math.round(random() * 80) / 10), created: i + 1 });
            }
            list.sort(AnnotationList.compare);
            for (let place = 0; place <= list.length; place++) {
                const added = AnnotationList.slot(list[place - 1] || null, list[place] || null, clip);
                if (!added) {
                    assert.equal(place, 0, 'only the place above the first row can be missing');
                    continue;
                }
                assert.ok(added.start >= 100 && added.end <= 150 && added.end > added.start, 'inside the clip: ' + JSON.stringify(added));
                // The last 4 s of the clip are the answer where nothing else fits; the place is kept wherever there is room.
                if (added.end - added.start < AnnotationList.MIN_LENGTH || (list[place - 1] && list[place - 1].start > 146)) { continue; }
                const sorted = list.concat([{ ...added, created: 99 }]).sort(AnnotationList.compare);
                assert.equal(sorted.findIndex((item) => item.created === 99), place, JSON.stringify({ list, place, added }));
            }
        }
    });

    test('between two rows that start together it comes after both', () => {
        const list = [{ start: 110, end: 120, created: 1 }, { start: 110, end: 125, created: 2 }];
        const added = AnnotationList.slot(list[0], list[1], clip);
        const sorted = list.concat([{ ...added, created: 99 }]).sort(AnnotationList.compare);
        assert.equal(sorted.findIndex((item) => item.created === 99), 2);
    });

    test('the given spans and range are not changed', () => {
        const above = span(110, 115), below = span(130, 135), range = { ...clip };
        AnnotationList.slot(above, below, range);
        assert.deepEqual([above, below, range], [span(110, 115), span(130, 135), clip]);
    });

    // A group (size) with two values, and two tags without a group
    const tagScheme = Serializer.tagScheme({
        size:    { label: 'Field Size', rank: 1 },
        close:   { label: 'Close-up', group: 'size', rank: 2 },
        long:    { label: 'Long shot', group: 'size', rank: 1 },
        weather: { label: 'Weather' },
        city:    { label: 'City' }
    });

    test('passesTags: nothing chosen lets everything through', () => {
        assert.equal(AnnotationList.passesTags([], { tags: [], untagged: false }, tagScheme), true);
        assert.equal(AnnotationList.passesTags(['city'], { tags: [] }, tagScheme), true);
        assert.equal(AnnotationList.passesTags(undefined, null, tagScheme), true);
    });

    test('passesTags: an annotation with a tag chosen, or a value of a group chosen', () => {
        const filter = { tags: ['weather'], untagged: false };
        assert.equal(AnnotationList.passesTags(['weather'], filter, tagScheme), true);
        assert.equal(AnnotationList.passesTags(['city', 'weather'], filter, tagScheme), true, 'any of its tags');
        assert.equal(AnnotationList.passesTags(['city'], filter, tagScheme), false);
        assert.equal(AnnotationList.passesTags([], filter, tagScheme), false, 'no tags');
        assert.equal(AnnotationList.passesTags(['long'], { tags: ['size'] }, tagScheme), true, 'a group lets its values through');
        assert.equal(AnnotationList.passesTags(['size'], { tags: ['size'] }, tagScheme), true, 'and the group itself');
        assert.equal(AnnotationList.passesTags(['size'], { tags: ['long'] }, tagScheme), false, 'a value does not let its group through');
        assert.equal(AnnotationList.passesTags(['close'], { tags: ['long'] }, tagScheme), false, 'nor the other values');
        assert.equal(AnnotationList.passesTags(['gone'], { tags: ['gone'] }, tagScheme), true, 'a tag that is not defined');
        assert.equal(AnnotationList.passesTags(['constructor'], { tags: ['size'] }, tagScheme), false);
    });

    test('passesTags: "Without tags" lets the annotations without tags through', () => {
        assert.equal(AnnotationList.passesTags([], { tags: [], untagged: true }, tagScheme), true);
        assert.equal(AnnotationList.passesTags(undefined, { untagged: true }, tagScheme), true);
        assert.equal(AnnotationList.passesTags(['city'], { tags: [], untagged: true }, tagScheme), false);
        assert.equal(AnnotationList.passesTags(['city'], { tags: ['city'], untagged: true }, tagScheme), true, 'with a tag chosen too');
    });

    test('tagEntries: the tags in use in the order of the scheme, groups with their values, undefined ones last', () => {
        const { untagged, entries } = AnnotationList.tagEntries([
            ['weather'], ['close', 'long'], ['long'], [], ['zeta', 'city'], undefined, ['alpha'], ['size', 'close']
        ], tagScheme);
        assert.equal(untagged, 2);
        assert.deepEqual(entries, [
            { id: 'size',    value: false, defined: true,  count: 3 },
            { id: 'long',    value: true,  defined: true,  count: 2 },
            { id: 'close',   value: true,  defined: true,  count: 2 },
            { id: 'city',    value: false, defined: true,  count: 1 },
            { id: 'weather', value: false, defined: true,  count: 1 },
            { id: 'alpha',   value: false, defined: false, count: 1 },
            { id: 'zeta',    value: false, defined: false, count: 1 }
        ]);
    });

    test('tagEntries: a group is listed where only its values are used, and counts each annotation once', () => {
        const { entries } = AnnotationList.tagEntries([['close', 'long', 'close'], ['size', 'long']], tagScheme);
        assert.deepEqual(entries.map((entry) => [entry.id, entry.count]), [['size', 2], ['long', 2], ['close', 1]]);
        assert.deepEqual(AnnotationList.tagEntries([], tagScheme), { untagged: 0, entries: [] });
        assert.deepEqual(AnnotationList.tagEntries([['x']], undefined).entries, [{ id: 'x', value: false, defined: false, count: 1 }]);
    });

});

describe('FrameTrailWebVTT', () => {

    const vttFiles = (function find(dir) {
        return fs.readdirSync(dir).sort().flatMap((name) => {
            const file = path.join(dir, name);
            if (fs.statSync(file).isDirectory()) { return find(file); }
            return name.endsWith('.vtt') ? [file] : [];
        });
    })(FIXTURES);

    test('every .vtt fixture is written back as it is', () => {
        assert.ok(vttFiles.length > 0);
        for (const file of vttFiles) {
            const text = fs.readFileSync(file, 'utf8');
            assert.equal(WebVTT.write(WebVTT.parse(text)), text, path.relative(ROOT, file));
        }
    });

    test('what is not changed stays: byte order mark, line endings, header, notes, styles, ids, settings, timing lines', () => {
        const text = String.fromCharCode(0xFEFF) + 'WEBVTT - Lecture\r\nKind: captions\r\n\r\nSTYLE\r\n::cue { color: lime }\r\n\r\nNOTE written by hand\r\n\r\nintro\r\n0:01.5 --> 0:03.000 align:start line:0\r\n<v Ada>Hello</v>\r\n\r\n00:03.000 --> 00:04.000\r\nSecond\r\n',
              doc  = WebVTT.parse(text);
        assert.equal(WebVTT.write(doc), text);
        assert.deepStrictEqual(doc.header, ['WEBVTT - Lecture', 'Kind: captions']);
        assert.deepStrictEqual(doc.blocks.map((block) => block.type), ['style', 'note', 'cue', 'cue']);
        const cue = WebVTT.cuesOf(doc)[0];
        assert.deepStrictEqual([cue.id, cue.start, cue.end, cue.settings, cue.text], ['intro', 1.5, 3, 'align:start line:0', '<v Ada>Hello</v>']);
        cue.end = 2.5;
        assert.equal(WebVTT.write(doc), text.replace('0:01.5 --> 0:03.000', '00:01.500 --> 00:02.500'), 'a changed cue gets a new timing line, the file keeps its line endings');
    });

    test('cues are written in the order of their start; a note stays with the cue after it', () => {
        const doc = WebVTT.parse('WEBVTT\n\nREGION\nid:r\n\n00:05.000 --> 00:06.000\nB\n\nNOTE about A\n\n00:01.000 --> 00:02.000\nA\n\n00:01.000 --> 00:03.000\nA2\n');
        assert.equal(WebVTT.write(doc), 'WEBVTT\n\nREGION\nid:r\n\nNOTE about A\n\n00:01.000 --> 00:02.000\nA\n\n00:01.000 --> 00:03.000\nA2\n\n00:05.000 --> 00:06.000\nB\n');
    });

    test('new documents and cues; text that would break the file', () => {
        const doc = WebVTT.create();
        assert.equal(WebVTT.write(doc), 'WEBVTT\n');
        doc.blocks.push({ type: 'cue', id: '', start: 3725.5, end: 3727, settings: '', text: 'one\n\n  \ntwo --> three' });
        assert.equal(WebVTT.write(doc), 'WEBVTT\n\n01:02:05.500 --> 01:02:07.000\none\ntwo --&gt; three\n');
        assert.deepStrictEqual(Lint.checkVTT(WebVTT.write(doc)), []);
    });

    test('times', () => {
        assert.equal(WebVTT.parseTime('12'), 12);
        assert.equal(WebVTT.parseTime('12,5'), 12.5);
        assert.equal(WebVTT.parseTime('1:02.5'), 62.5);
        assert.equal(WebVTT.parseTime('01:02:03.456'), 3723.456);
        assert.equal(WebVTT.parseTime('1:75'), null);
        assert.equal(WebVTT.parseTime('a minute'), null);
        assert.equal(WebVTT.formatTime(5.5), '00:05.500');
        assert.equal(WebVTT.formatTime(5.5, true), '00:00:05.500');
        assert.equal(WebVTT.formatTime(3723.4567), '01:02:03.457');
    });

    test('SubRip', () => {
        const srt = '1\r\n00:00:01,000 --> 00:00:04,500 X1:10 X2:20\r\n{\\an8}<font color="red">Hello</font> <i>you</i>\r\n\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nBye\r\n';
        assert.equal(WebVTT.sniff(srt), 'srt');
        assert.equal(WebVTT.sniff('WEBVTT\n'), 'vtt');
        assert.equal(WebVTT.sniff('Hello'), null);
        const vtt = WebVTT.fromSRT(srt);
        assert.equal(vtt, 'WEBVTT\n\n00:00:01.000 --> 00:00:04.500\nHello <i>you</i>\n\n00:00:05.000 --> 00:00:06.000\nBye\n');
        assert.deepStrictEqual(Lint.checkVTT(vtt), []);
    });

    test('cue text: references, markup, speakers', () => {
        assert.equal(WebVTT.decodeText('Fish &amp; chips &lt;3 <i>yes</i> &#x41;'), 'Fish & chips <3 <i>yes</i> A');
        assert.equal(WebVTT.encodeText('Fish & chips <3 <i>yes</i> <00:01.000>later'), 'Fish &amp; chips &lt;3 <i>yes</i> <00:01.000>later');
        assert.equal(WebVTT.encodeText(WebVTT.decodeText('a &lt;b&gt; <b>c</b>')), 'a <b> <b>c</b>', 'text that reads as a tag becomes markup: the one ambiguity');
        assert.equal(WebVTT.toPlain('<v Ada><i>Fish</i> &amp; chips</v>'), 'Fish & chips');
        assert.deepStrictEqual(WebVTT.speakerOf('<v.loud Ada Lovelace>Hello</v>'), { speaker: 'Ada Lovelace', classes: '.loud', text: 'Hello' });
        assert.deepStrictEqual(WebVTT.speakerOf('<v Ada>Hi <v Bob>there'), { speaker: '', classes: '', text: '<v Ada>Hi <v Bob>there' }, 'two speakers: none of them is the cue\'s');
        assert.deepStrictEqual(WebVTT.speakerOf('No one'), { speaker: '', classes: '', text: 'No one' });
        assert.equal(WebVTT.withSpeaker('Ada & <Bob>', 'Hi', '.loud'), '<v.loud Ada &amp; &lt;Bob&gt;>Hi');
        assert.equal(WebVTT.withSpeaker('  ', 'Hi'), 'Hi');
    });

});


/* ---------------------------------------------------------------------- */
/*  Pairing                                                               */
/* ---------------------------------------------------------------------- */

describe('FrameTrailQuiz', () => {

    const mc = (extra) => Object.assign({
        questionType: 'multipleChoice', question: 'Which way?',
        answers: [
            { text: 'Left',  correct: false, action: 'jumpToTime', actionTarget: 40 },
            { text: 'Right', correct: true,  action: '' },
            { text: 'Stay',  correct: false, action: 'pause', feedback: 'We wait.' }
        ]
    }, extra || {});

    test('normalizeChoice: the form each question type takes, null for anything else', () => {
        assert.equal(Quiz.normalizeChoice(mc(), 1), 1);
        assert.equal(Quiz.normalizeChoice(mc(), 3), null);
        assert.equal(Quiz.normalizeChoice(mc(), 1.5), null);
        assert.equal(Quiz.normalizeChoice(mc(), '1'), null);
        const ms = mc({ questionType: 'multiSelect' });
        assert.deepStrictEqual(Quiz.normalizeChoice(ms, [2, 0, 2, 7, 'x']), [0, 2]);
        assert.deepStrictEqual(Quiz.normalizeChoice(ms, []), [], 'choosing none is an answer');
        assert.equal(Quiz.normalizeChoice(ms, 1), null);
        const rating = { questionType: 'rating', ratingScale: 4 };
        assert.equal(Quiz.normalizeChoice(rating, 4), 4);
        assert.equal(Quiz.normalizeChoice(rating, 5), null);
        assert.equal(Quiz.normalizeChoice(rating, 0), null);
        assert.equal(Quiz.normalizeChoice({ questionType: 'rating' }, 5), 5, 'the scale is 5 when missing');
        const text = { questionType: 'freeText' };
        assert.equal(Quiz.normalizeChoice(text, '  yes \n'), 'yes');
        assert.equal(Quiz.normalizeChoice(text, '   '), null);
        assert.equal(Quiz.normalizeChoice(text, 'x'.repeat(900)).length, Quiz.MAX_TEXT);
        assert.equal(Quiz.normalizeChoice({ questionType: 'essay', answers: [{ text: 'a' }] }, 0), 0, 'an unknown type is multipleChoice');
    });

    test('decide: the majority; a tie and no votes go to the default, without one to the first', () => {
        assert.deepStrictEqual(Quiz.decide(mc(), [0, 2, 0]), { index: 0, reason: 'majority', correct: false });
        assert.deepStrictEqual(Quiz.decide(mc(), [2, 0]), { index: 0, reason: 'tieFirst', correct: false });
        assert.deepStrictEqual(Quiz.decide(mc(), []), { index: 0, reason: 'noneFirst', correct: false });
        const withDefault = mc();
        withDefault.answers[1]['default'] = true;
        assert.deepStrictEqual(Quiz.decide(withDefault, [2, 0]), { index: 1, reason: 'tieDefault', correct: true }, 'the default wins a tie it is not in');
        assert.deepStrictEqual(Quiz.decide(withDefault, [null, undefined]), { index: 1, reason: 'noneDefault', correct: true });
        assert.deepStrictEqual(Quiz.decide(withDefault, [2]), { index: 2, reason: 'majority', correct: false });
        withDefault.answers[2]['default'] = true;
        assert.equal(Quiz.defaultIndex(withDefault), 1, 'of several defaults the first counts');
        assert.deepStrictEqual(Quiz.decide({ questionType: 'multipleChoice', answers: [] }, [0]), { index: null, reason: 'empty', correct: null });
        const ms = mc({ questionType: 'multiSelect' });
        assert.deepStrictEqual(Quiz.decide(ms, [[1], [0, 1]]), { index: null, reason: 'answered', correct: true }, 'half the votes exactly right');
        assert.deepStrictEqual(Quiz.decide(ms, [[0, 1], [2]]), { index: null, reason: 'answered', correct: false });
        assert.deepStrictEqual(Quiz.decide(ms, []), { index: null, reason: 'none', correct: false });
        assert.deepStrictEqual(Quiz.decide({ questionType: 'rating' }, [3]), { index: null, reason: 'answered', correct: null });
    });

    test('tally: counts per answer or per step, the average, the texts', () => {
        assert.deepStrictEqual(Quiz.tally(mc(), [0, 2, 0, null]), { voters: 3, counts: [2, 0, 1], average: null, texts: [] });
        assert.deepStrictEqual(Quiz.tally(mc({ questionType: 'multiSelect' }), [[0, 1], [1]]).counts, [1, 2, 0]);
        assert.deepStrictEqual(Quiz.tally({ questionType: 'rating', ratingScale: 3 }, [1, 3, 3]), { voters: 3, counts: [1, 0, 2], average: 7 / 3, texts: [] });
        assert.deepStrictEqual(Quiz.tally({ questionType: 'freeText' }, ['a', 'b']).texts, ['a', 'b']);
    });

    test('actionOf: the decided answer\'s action, or onAnswered', () => {
        assert.deepStrictEqual(Quiz.actionOf(mc(), { index: 0 }), { action: 'jumpToTime', target: 40, targetTime: undefined, feedback: '' });
        assert.deepStrictEqual(Quiz.actionOf(mc(), { index: 2 }), { action: 'pause', target: undefined, targetTime: undefined, feedback: 'We wait.' });
        assert.equal(Quiz.actionOf(mc(), { index: 1 }).action, '', 'empty is continue');
        const rating = { questionType: 'rating', onAnswered: { action: 'jumpToHypervideo', actionTarget: '7', actionTargetTime: 12, feedback: 'Thanks' } };
        assert.deepStrictEqual(Quiz.actionOf(rating, { index: null }), { action: 'jumpToHypervideo', target: '7', targetTime: 12, feedback: 'Thanks' });
        assert.equal(Quiz.actionOf({ questionType: 'freeText', onAnswered: { action: 'nonsense' } }, {}).action, '');
    });

    test('legacy outcomes: read as actions, relative jumps from the time of answering', () => {
        const legacy = {
            questionType: 'multipleChoice', question: 'Q',
            answers: [{ text: 'A', correct: true }, { text: 'B', correct: false }],
            onCorrectAnswer: { jumpForward: false, resumePlayback: true, showText: 'Correct.' },
            onWrongAnswer:   { jumpBackward: 10, resumePlayback: true, showText: false }
        };
        assert.equal(Quiz.isLegacy(legacy), true);
        assert.deepStrictEqual(Quiz.actionOf(legacy, Quiz.decide(legacy, [0]), 30), { action: '', target: undefined, targetTime: undefined, feedback: 'Correct.' });
        assert.deepStrictEqual(Quiz.actionOf(legacy, Quiz.decide(legacy, [1]), 30), { action: 'jumpToTime', target: 20, targetTime: undefined, feedback: '' });
        assert.equal(Quiz.actionOf(Object.assign({}, legacy, { onWrongAnswer: { resumePlayback: false } }), { index: 1, correct: false }, 30).action, 'pause');
        assert.equal(Quiz.actionOf({ questionType: 'rating' }, {}, 0).action, 'pause', 'no outcome: it stays paused, as it did');
        assert.equal(Quiz.actionOf({ questionType: 'rating', onAnswered: { resumePlayback: true } }, {}, 0).action, '');
        assert.equal(Quiz.isLegacy(mc()), false);
        assert.equal(Quiz.isLegacy({ questionType: 'freeText', onAnswered: { action: '' } }), false);
    });

    test('fromLegacy: every answer gets its outcome; done once, it changes nothing', () => {
        const legacy = {
            questionType: 'multipleChoice', question: 'Q', custom: 1,
            answers: [{ text: 'A', correct: true }, { text: 'B', correct: false, extra: 'kept' }],
            onCorrectAnswer: { jumpForward: 5, resumePlayback: false, showText: 'Yes' },
            onWrongAnswer:   { jumpBackward: 10, resumePlayback: true, showText: false }
        };
        const converted = Quiz.fromLegacy(legacy, 12);
        assert.deepStrictEqual(converted, {
            questionType: 'multipleChoice', question: 'Q', custom: 1,
            answers: [{ text: 'A', correct: true, action: 'jumpToTime', actionTarget: 17, feedback: 'Yes' },
                      { text: 'B', correct: false, extra: 'kept', action: 'jumpToTime', actionTarget: 2 }]
        });
        assert.deepStrictEqual(Quiz.fromLegacy(converted, 99), converted);
        assert.equal(legacy.onCorrectAnswer.jumpForward, 5, 'the input is not changed');
        assert.deepStrictEqual(Quiz.fromLegacy({ questionType: 'rating', ratingScale: 3, onAnswered: { showText: 'Thanks', resumePlayback: true } }, 0),
            { questionType: 'rating', ratingScale: 3, onAnswered: { action: '', feedback: 'Thanks' } });
        assert.deepStrictEqual(Quiz.fromLegacy({ questionType: 'multiSelect', answers: [{ text: 'A', correct: true }],
            onCorrectAnswer: { resumePlayback: true }, onWrongAnswer: { jumpBackward: 10 } }, 0),
            { questionType: 'multiSelect', answers: [{ text: 'A', correct: true }], onAnswered: { action: '' } });
    });

    test('changeType: what the other types keep goes', () => {
        const ms = Quiz.changeType(mc({ onAnswered: { action: 'pause' } }), 'multiSelect');
        assert.deepStrictEqual(ms.answers, [{ text: 'Left', correct: false }, { text: 'Right', correct: true }, { text: 'Stay', correct: false }]);
        assert.deepStrictEqual(ms.onAnswered, { action: 'pause' }, 'an onAnswered with an action is kept');
        const rating = Quiz.changeType(mc(), 'rating');
        assert.deepStrictEqual(rating, { questionType: 'rating', question: 'Which way?', ratingScale: 5, onAnswered: { action: '' } });
        const back = Quiz.changeType(rating, 'multipleChoice', { answer1: 'One', answer2: 'Two' });
        assert.deepStrictEqual(back.answers, [{ text: 'One', correct: false, action: '' }, { text: 'Two', correct: true, action: '' }]);
        assert.equal(back.onAnswered, undefined);
        assert.equal(back.ratingScale, undefined);
    });

    test('newAttributes and itemKey', () => {
        const attrs = Quiz.newAttributes({ question: 'Q', answer1: 'A', answer2: 'B', answer3: 'C' });
        assert.equal(Quiz.isLegacy(attrs), false);
        assert.deepStrictEqual(validator.validate('attributes/quiz.schema.json', attrs), []);
        assert.equal(Quiz.itemKey({ creatorId: '1', created: 1700000000123 }), '1/1700000000123');
        assert.equal(Quiz.itemKey({ creatorId: 1, created: 1700000000123 }), '1/1700000000123', 'ids as numbers and strings are one');
    });

    test('gradable and digest: what a list of questions needs of a quiz', () => {
        assert.equal(Quiz.gradable(mc()), true);
        assert.equal(Quiz.gradable(mc({ answers: [{ text: 'a' }, { text: 'b' }] })), false, 'no answer marked correct');
        assert.equal(Quiz.gradable({ questionType: 'multiSelect', answers: [{ text: 'a', correct: true }] }), true);
        assert.equal(Quiz.gradable({ questionType: 'rating', answers: [{ text: 'a', correct: true }] }), false, 'a rating has no right answer');
        assert.equal(Quiz.gradable({ questionType: 'freeText' }), false);
        assert.deepStrictEqual(
            Quiz.digest({ creatorId: '1', created: 1700000000123, start: 12.5, end: 13, type: 'quiz', attributes: mc() }),
            { key: '1/1700000000123', start: 12.5, end: 13, question: 'Which way?', questionType: 'multipleChoice', gradable: true }
        );
        assert.deepStrictEqual(
            Quiz.digest({ creatorId: 2, created: 5, attributes: { questionType: 'freeText', question: 7 } }),
            { key: '2/5', start: 0, end: 0, question: '', questionType: 'freeText', gradable: false },
            'answers never leave with a digest; what is missing has a default'
        );
    });

    test('phoneCopy: what a phone needs to ask a quiz overlay itself', () => {
        const overlay = {
            creatorId: 1, created: 1700000000123, start: 12.5, end: 13, type: 'quiz',
            attributes: mc({ countdown: 20, textColor: '#fff', answers: [
                { text: 'Up', correct: false, action: 'jumpToHypervideo', actionTarget: '2', feedback: 'Up we go', default: true },
                { text: 'Down', correct: true, action: 'openUrl', actionTarget: 'https://example.org/' }
            ] })
        };
        const copy = Quiz.phoneCopy(overlay);
        assert.deepStrictEqual(copy, {
            creatorId: '1', created: '1700000000123', start: 12.5, end: 13, question: 'Which way?', questionType: 'multipleChoice',
            answers: [{ text: 'Up', correct: false }, { text: 'Down', correct: true }], ratingScale: 5
        }, 'the question and the answers\' texts: no action, target, feedback, default or look');
        assert.equal(Quiz.itemKey(copy), Quiz.itemKey(overlay), 'the copy is known by the overlay\'s key');
        assert.deepStrictEqual(
            Quiz.phoneCopy({ creatorId: 'u', created: 'x', attributes: { questionType: 'rating', ratingScale: 7, answers: [null, { text: 3 }] } }),
            { creatorId: 'u', created: 'x', start: 0, end: 0, question: '', questionType: 'rating', answers: [{ text: '', correct: false }], ratingScale: 7 },
            'what is missing has a default'
        );
    });

    test('recordResult and resultState: the first try counts, a later right one is a retry', () => {
        assert.equal(Quiz.resultState(null), 'open');
        assert.equal(Quiz.resultState({}), 'open');

        const right = Quiz.recordResult(null, true);
        assert.deepStrictEqual(right, { first: true, solved: true, tries: 1 });
        assert.equal(Quiz.resultState(right), 'right');
        assert.equal(Quiz.resultState(Quiz.recordResult(right, false)), 'right', 'a wrong answer later does not take the first try back');

        const wrong = Quiz.recordResult(undefined, false);
        assert.deepStrictEqual(wrong, { first: false, solved: false, tries: 1 });
        assert.equal(Quiz.resultState(wrong), 'wrong');
        const again = Quiz.recordResult(wrong, false);
        assert.deepStrictEqual(again, { first: false, solved: false, tries: 2 });
        assert.deepStrictEqual(wrong, { first: false, solved: false, tries: 1 }, 'the record given is not changed');
        const solved = Quiz.recordResult(again, true);
        assert.deepStrictEqual(solved, { first: false, solved: true, tries: 3 });
        assert.equal(Quiz.resultState(solved), 'retried');

        const plain = Quiz.recordResult(null, null);
        assert.deepStrictEqual(plain, { first: null, solved: false, tries: 1 });
        assert.equal(Quiz.resultState(plain), 'answered', 'nothing right or wrong to tell');
        assert.equal(Quiz.resultState(Quiz.recordResult(null, undefined)), 'answered');
    });

    test('readRecord: only what is a record comes back from storage', () => {
        assert.deepStrictEqual(Quiz.readRecord({ first: true, solved: true, tries: 2, extra: 1 }), { first: true, solved: true, tries: 2 });
        assert.deepStrictEqual(Quiz.readRecord({ first: 'yes', solved: 1, tries: 1.9 }), { first: null, solved: false, tries: 1 });
        for (const junk of [null, 'x', 3, [], {}, { tries: 0 }, { tries: '2' }, { tries: NaN }, { first: true }]) {
            assert.equal(Quiz.readRecord(junk), null, JSON.stringify(junk));
        }
    });

    test('resultStates and score: the questions with a right answer count', () => {
        const records = {
            a: { first: true, solved: true, tries: 1 },
            b: { first: false, solved: true, tries: 2 },
            c: { first: false, solved: false, tries: 1 },
            d: { first: null, solved: false, tries: 1 },
            e: 'junk'
        };
        const states = Quiz.resultStates(records);
        assert.deepStrictEqual(states, { a: 'right', b: 'retried', c: 'wrong', d: 'answered' }, 'open questions are not listed');
        assert.deepStrictEqual(Quiz.resultStates(null), {});

        const questions = [
            { key: 'a', gradable: true }, { key: 'b', gradable: true }, { key: 'c', gradable: true },
            { key: 'd', gradable: false }, { key: 'f', gradable: true }, null
        ];
        assert.deepStrictEqual(
            Quiz.score(questions, states),
            { total: 5, gradable: 4, right: 1, retried: 1, wrong: 1, answered: 1, open: 1, done: 4 }
        );
        assert.deepStrictEqual(
            Quiz.score(questions, { a: 'nonsense', toString: 'right' }),
            { total: 5, gradable: 4, right: 0, retried: 0, wrong: 0, answered: 0, open: 5, done: 0 },
            'an unknown state is open, and only own keys are states'
        );
        assert.deepStrictEqual(Quiz.score(null, null), { total: 0, gradable: 0, right: 0, retried: 0, wrong: 0, answered: 0, open: 0, done: 0 });
        assert.deepStrictEqual(Quiz.RESULT_STATES, ['open', 'right', 'retried', 'wrong', 'answered']);
    });

});


describe('FrameTrailVariables', () => {

    const declared = () => Variables.declarationsOf({ id: 'p-abc', variables: {
        region:     { label: 'Where', values: [{ value: 'north', label: 'North' }, { value: 'harbour' }, 'highlands'], default: 'nowhere' },
        contrast:   { values: ['high'], remember: false },
        town:       {},
        level:      { values: ['basic', 'advanced'], default: 'basic' },
        'Bad Name': {}
    } });

    test('declarationsOf: the index\'s id and variables; names that cannot name a variable are left out', () => {
        const file = declared();
        assert.equal(file.id, 'p-abc');
        assert.deepStrictEqual(Object.keys(file.variables), ['region', 'contrast', 'town', 'level']);
        assert.deepStrictEqual(file.variables.region.values, [{ value: 'north', label: 'North' }, { value: 'harbour', label: 'harbour' }, { value: 'highlands', label: 'highlands' }]);
        assert.equal(file.variables.region.default, null, 'a default the variable cannot have is none');
        assert.equal(file.variables.region.label, 'Where');
        assert.equal(file.variables.town.label, 'town', 'a variable without a label is called by its name');
        assert.deepStrictEqual([file.variables.region.remember, file.variables.contrast.remember], [true, false]);
        assert.equal(file.variables.town.values, null);
        assert.deepStrictEqual(Variables.defaults(file.variables), { level: 'basic' });
        for (const nothing of [undefined, null, [], 'x', { variables: [] }, { hypervideos: {} }]) {
            assert.deepStrictEqual(Variables.declarationsOf(nothing), { id: null, variables: {} });
        }
        for (const name of ['region', 'high-contrast', 'forecast.sky', 'a1.b2-c3']) { assert.equal(Variables.isName(name), true, name); }
        for (const name of ['', 'Region', '1st', 'a b', 'a..b', 'a.', '-a', 'a_b', 'x'.repeat(65), 5, null]) { assert.equal(Variables.isName(name), false, String(name)); }
        assert.match(Variables.newId(), /^p-[a-z0-9]{20}$/);
        assert.equal(Variables.newId(() => 0), 'p-aaaaaaaaaaaaaaaaaaaa');
    });

    test('holds: a value, none, one of a list, none of what is named; values compared as texts', () => {
        assert.equal(Variables.holds(undefined, {}), true);
        assert.equal(Variables.holds({}, { region: 'north' }), true);
        assert.equal(Variables.holds('north', {}), true, 'what is no object is no condition');
        assert.equal(Variables.holds({ region: null }, {}), true);
        assert.equal(Variables.holds({ region: null }, { region: 'north' }), false);
        assert.equal(Variables.holds({ region: 'north' }, { region: 'north' }), true);
        assert.equal(Variables.holds({ region: 'north' }, {}), false);
        assert.equal(Variables.holds({ region: ['north', 'harbour'] }, { region: 'harbour' }), true);
        assert.equal(Variables.holds({ region: ['north', 'harbour'] }, {}), false);
        assert.equal(Variables.holds({ region: ['north', null] }, {}), true);
        assert.equal(Variables.holds({ region: { not: null } }, { region: 'north' }), true);
        assert.equal(Variables.holds({ region: { not: null } }, {}), false);
        assert.equal(Variables.holds({ region: { not: ['north', 'harbour'] } }, { region: 'highlands' }), true);
        assert.equal(Variables.holds({ region: { not: ['north', 'harbour'] } }, { region: 'north' }), false);
        assert.equal(Variables.holds({ count: 14 }, { count: '14' }), true);
        assert.equal(Variables.holds({ seen: true }, { seen: 'true' }), true);
        assert.equal(Variables.holds({ seen: false }, {}), false, 'no value is not false');
        assert.equal(Variables.holds({ region: 'north', contrast: 'high' }, { region: 'north', contrast: 'high' }), true);
        assert.equal(Variables.holds({ region: 'north', contrast: 'high' }, { region: 'north' }), false, 'every clause must hold');
        for (const clause of [{ gt: 3 }, { not: 'a', and: 'b' }, [['north']], { not: { not: 'a' } }]) {
            assert.equal(Variables.holds({ region: clause }, { region: 'north' }), false, JSON.stringify(clause) + ' never holds');
        }
    });

    test('cueCondition: a subtitle cue\'s identifier written as JSON', () => {
        assert.deepStrictEqual(Variables.cueCondition('{"region": "north"}'), { region: 'north' });
        assert.deepStrictEqual(Variables.cueCondition('  {"region":["a",null]} '), { region: ['a', null] });
        for (const id of ['1', 'intro', '', undefined, '{region: north}', '{}', '["a"]', '{"a":1} x']) {
            assert.equal(Variables.cueCondition(id), null, String(id));
        }
    });

    test('cueIdentifier: a condition written as a cue\'s identifier, read back the same', () => {
        assert.equal(Variables.cueIdentifier(undefined), '');
        assert.equal(Variables.cueIdentifier({}), '');
        assert.equal(Variables.cueIdentifier({ region: 'north' }), '{"region":"north"}');
        const condition = { region: ['a --> b', null], town: { not: 'two\nlines' } },
              id        = Variables.cueIdentifier(condition);
        assert.equal(id.indexOf('-->'), -1, 'never read as a timing line');
        assert.equal(id.indexOf('\n'), -1, 'one line');
        assert.deepStrictEqual(Variables.cueCondition(id), condition);
        const doc = WebVTT.parse('WEBVTT\n\n00:01.000 --> 00:02.000\nA\n');
        WebVTT.cuesOf(doc)[0].id = id;
        const cues = WebVTT.cuesOf(WebVTT.parse(WebVTT.write(doc)));
        assert.equal(cues.length, 1);
        assert.deepStrictEqual([cues[0].start, cues[0].end, cues[0].text], [1, 2, 'A']);
        assert.deepStrictEqual(Variables.cueCondition(cues[0].id), condition);
    });

    test('sameCondition: whether two conditions say the same, however they are written', () => {
        assert.equal(Variables.sameCondition(undefined, {}), true, 'none and none');
        assert.equal(Variables.sameCondition({ region: 'north' }, undefined), false);
        assert.equal(Variables.sameCondition({ region: 'north', level: 1 }, { level: '1', region: ['north'] }), true, 'order of names, a value or a list of it, values as texts');
        assert.equal(Variables.sameCondition({ region: ['north', null] }, { region: [null, 'north'] }), true);
        assert.equal(Variables.sameCondition({ region: 'north' }, { region: 'harbour' }), false);
        assert.equal(Variables.sameCondition({ region: 'north' }, { town: 'north' }), false);
        assert.equal(Variables.sameCondition({ region: 'north' }, { region: 'north', level: 1 }), false);
        assert.equal(Variables.sameCondition({ region: { not: 'north' } }, { region: { not: ['north'] } }), true);
        assert.equal(Variables.sameCondition({ region: { not: 'north' } }, { region: 'north' }), false);
        assert.equal(Variables.sameCondition({ region: null }, { region: { not: null } }), false);
        assert.equal(Variables.sameCondition({ region: { gt: 1 } }, { region: { gt: 1 } }), true, 'clauses of no form, written the same');
        assert.equal(Variables.sameCondition({ region: { gt: 1 } }, { region: { gt: 2 } }), false);
    });

    test('valuesInUse: the variables conditions ask for, with the values to try them with', () => {
        const variables = declared().variables,
              used = Variables.valuesInUse([
                  { region: 'north' }, undefined, { 'now.daypart': ['evening', 'night'], region: { not: ['elsewhere', null] } },
                  { nope: 3, town: { not: null }, 'Bad Name': 1 }, { level: { gt: 1 } }, { nope: [3, 'x'] }
              ], variables);
        assert.deepStrictEqual(used.map((entry) => entry.name), ['region', 'now.daypart', 'nope', 'town', 'level']);
        assert.deepStrictEqual(used[0], { name: 'region', label: 'Where', declared: true, builtin: false, values: [
            { value: 'north', label: 'North', declared: true }, { value: 'harbour', label: 'harbour', declared: true },
            { value: 'highlands', label: 'highlands', declared: true }, { value: 'elsewhere', label: 'elsewhere', declared: false }] });
        assert.deepStrictEqual(used[1], { name: 'now.daypart', label: 'now.daypart', declared: false, builtin: true, values: [
            { value: 'evening', label: 'evening', declared: false }, { value: 'night', label: 'night', declared: false }] });
        assert.deepStrictEqual(used[2].values.map((entry) => entry.value), ['3', 'x'], 'values as texts, each once');
        assert.deepStrictEqual([used[3].declared, used[3].values], [true, []], 'asked only whether it has a value');
        assert.deepStrictEqual(used[4].values.map((entry) => entry.value), ['basic', 'advanced'], 'a clause of no form adds none');
        assert.deepStrictEqual(Variables.valuesInUse(undefined), []);
        assert.deepStrictEqual(Variables.valuesInUse([{ region: 'north' }]), [{ name: 'region', label: 'region', declared: false, builtin: false, values: [{ value: 'north', label: 'north', declared: false }] }]);
    });

    test('problemsOf: what is wrong with a condition, with and without the declarations', () => {
        const variables = declared().variables,
              condition = { region: 'elsewhere', nope: 1, town: { gt: 1 }, 'X y': 1, level: { not: ['basic', 'expert'] }, contrast: null };
        assert.deepStrictEqual(Variables.problemsOf(condition, variables), [
            { name: 'region', problem: 'value', value: 'elsewhere' }, { name: 'nope', problem: 'unknown' }, { name: 'town', problem: 'clause' },
            { name: 'X y', problem: 'name' }, { name: 'level', problem: 'value', value: 'expert' }]);
        assert.deepStrictEqual(Variables.problemsOf(condition, null), [{ name: 'town', problem: 'clause' }, { name: 'X y', problem: 'name' }]);
        assert.deepStrictEqual(Variables.problemsOf(undefined, variables), []);
        assert.deepStrictEqual(Variables.problemsOf({ 'now.daypart': 'morning', language: ['de', 'fr'], paired: 'yes' }, variables), [], 'what FrameTrail knows by itself needs no declaration');
    });

    test('mayCoincide: whether two conditions can hold for the same viewer', () => {
        const variables = declared().variables;
        assert.equal(Variables.mayCoincide({ region: 'north' }, { region: 'harbour' }), false);
        assert.equal(Variables.mayCoincide({ region: 'north' }, { region: ['harbour', 'north'] }), true);
        assert.equal(Variables.mayCoincide({ region: 'north' }, { contrast: 'high' }), true, 'different variables');
        assert.equal(Variables.mayCoincide({ region: 'north' }, undefined), true, 'an item without a condition is there for everyone');
        assert.equal(Variables.mayCoincide({ region: null }, { region: { not: null } }), false);
        assert.equal(Variables.mayCoincide({ region: 'north' }, { region: { not: 'north' } }), false);
        assert.equal(Variables.mayCoincide({ region: ['north', 'harbour'] }, { region: { not: 'north' } }), true);
        assert.equal(Variables.mayCoincide({ region: { not: 'north' } }, { region: { not: 'harbour' } }, variables), true, 'highlands, or none');
        assert.equal(Variables.mayCoincide({ contrast: { not: 'high' } }, { contrast: { not: null } }, variables), false, 'nothing is left of the values it can have');
        assert.equal(Variables.mayCoincide({ contrast: { not: 'high' } }, { contrast: { not: null } }), true, 'without the declarations a variable can have any value');
        assert.equal(Variables.mayCoincide({ region: 'elsewhere' }, { region: 'elsewhere' }, variables), false, 'a value the variable cannot have never holds');
        assert.equal(Variables.mayCoincide({ region: { gt: 1 } }, {}), false, 'a clause of no form never holds');
        assert.equal(Variables.mayCoincide({ region: 'north', contrast: 'high' }, { region: 'north', contrast: null }), false, 'one variable is enough');
    });

    test('apply: what a set gives the values; a value the variable cannot have is not set', () => {
        const variables = declared().variables;
        let result = Variables.apply({}, { region: 'north', contrast: 'low', town: 'Bremen', undeclared: 5, 'Bad Name': 1, level: 'advanced' }, variables);
        assert.deepStrictEqual(result.values, { region: 'north', town: 'Bremen', undeclared: 5, level: 'advanced' });
        assert.deepStrictEqual(result.changed.map((change) => change.name), ['region', 'town', 'undeclared', 'level']);
        const before = result.values;
        result = Variables.apply(before, { region: null, town: 'Bremen' }, variables);
        assert.deepStrictEqual(result.values, { town: 'Bremen', undeclared: 5, level: 'advanced' });
        assert.deepStrictEqual(result.changed, [{ name: 'region', value: null, oldValue: 'north' }]);
        assert.deepStrictEqual(before.region, 'north', 'the values given are not changed');
        assert.deepStrictEqual(Variables.apply({}, { count: 3 }, variables).values, { count: 3 }, 'a number stays a number');
        assert.deepStrictEqual(Variables.apply({}, { level: 'x'.repeat(600) }, { level: { values: null } }).values.level.length, Variables.MAX_TEXT);
        assert.deepStrictEqual(Variables.apply({ a: 1 }, 'nothing', variables), { values: { a: 1 }, changed: [] });
        assert.deepStrictEqual(Variables.setOf({ region: 'north', 'Bad Name': 1, list: ['a'], gone: null }), { region: 'north', gone: null });
        assert.equal(Variables.setOf({ 'Bad Name': 1 }), null);
        assert.deepStrictEqual(Variables.setsOf({ set: { a: 1 }, answers: [{ set: { b: 2 } }, {}, 'x'], onAnswered: { set: { c: 3 } } }), [{ a: 1 }, { b: 2 }, { c: 3 }]);
    });

    test('storedEntry: a declaration as it is stored; what a missing key means is left out, other keys are kept', () => {
        assert.deepStrictEqual(Variables.storedEntry({ label: ' Where ', description: ' ', values: ['north', { value: 'harbour', label: 'Harbour' }, 'north', ''], default: 'north', remember: true }),
            { label: 'Where', values: [{ value: 'north' }, { value: 'harbour', label: 'Harbour' }], default: 'north' });
        assert.deepStrictEqual(Variables.storedEntry({ label: 'Town', values: [], default: null, remember: false }), { label: 'Town', remember: false });
        assert.deepStrictEqual(Variables.storedEntry({ label: 'Level', values: ['basic'], default: 'expert' }), { label: 'Level', values: [{ value: 'basic' }] }, 'a default the variable cannot have is none');
        assert.deepStrictEqual(Variables.storedEntry({ label: 'Count', default: 3 }), { label: 'Count', default: 3 });
        assert.deepStrictEqual(Variables.storedEntry({ label: 'New' }, { label: 'Old', description: 'gone', values: [{ value: 'a' }], remember: false, 'x:note': 'kept' }), { 'x:note': 'kept', label: 'New' });
        assert.equal(Variables.storedEntry({ label: '   ' }), null);
        assert.equal(Variables.storedEntry(undefined), null);
        const read = Variables.entryOf(Variables.storedEntry({ label: 'Where', values: ['north'], default: 'north' }), 'region');
        assert.deepStrictEqual(read, { label: 'Where', description: '', values: [{ value: 'north', label: 'north' }], default: 'north', remember: true }, 'what is stored reads back');
    });

    test('remembering: only declared variables that are remembered; a record that is not one keeps nothing', () => {
        const variables = declared().variables,
              text      = Variables.record({ region: 'north', contrast: 'high', undeclared: 5, town: 'Bremen' }, variables);
        assert.deepStrictEqual(JSON.parse(text), { v: 1, values: { region: 'north', town: 'Bremen' } });
        assert.deepStrictEqual(Variables.readRecord(text, variables), { region: 'north', town: 'Bremen' });
        assert.deepStrictEqual(Variables.readRecord('{"v":1,"values":{"region":"gone","town":"Kiel"}}', variables), { town: 'Kiel' }, 'a value the variable no longer takes is dropped');
        for (const text of ['nonsense', '[]', '{"v":2,"values":{"town":"Kiel"}}', '{"v":1}', null]) {
            assert.deepStrictEqual(Variables.readRecord(text, variables), {});
        }
        assert.equal(Variables.record({}, variables), null);
        assert.equal(Variables.record({ contrast: 'high' }, variables), null, 'nothing to keep');
    });

    test('storageKey: the data folder\'s address, else the library\'s id, else the page; per user on a server', () => {
        assert.equal(Variables.storageKey({ folder: 'https://a.example/b/_data/', project: 'p-1', page: 'https://a.example/b/' }), 'frametrail-variables:https://a.example/b/_data/');
        assert.equal(Variables.storageKey({ folder: 'https://a.example/b/_data/', user: '7' }), 'frametrail-variables:https://a.example/b/_data/#user:7');
        assert.equal(Variables.storageKey({ project: 'p-1', page: 'file:///x.html' }), 'frametrail-variables:project:p-1');
        assert.equal(Variables.storageKey({ page: 'file:///x.html' }), 'frametrail-variables:file:///x.html');
        assert.equal(Variables.storageKey({ page: 'file:///x.html', user: '' }), 'frametrail-variables:file:///x.html');
        assert.equal(Variables.attributeName('forecast.sky'), 'data-var-forecast-sky');
        assert.equal(Variables.attributeName('high-contrast'), 'data-var-high-contrast');
    });

    test('items keep their condition through the serializer; what is no condition is not written', () => {
        const created = '2026-10-01T10:00:00.000Z',
              item    = (type, extra) => Object.assign({ creator: { id: '1', nickname: 'Ada' }, created, 'frametrail:type': type,
                  target: { selector: { value: (type === 'CodeSnippet') ? 't=5' : 't=1,2&xywh=percent:1,2,3,4' } },
                  body: { 'frametrail:type': (type === 'CodeSnippet') ? 'codesnippet' : 'text', value: '' } }, extra),
              model   = Serializer.parseHypervideo({ meta: {}, config: {}, clips: [], contents: [
                  item('Overlay', { 'frametrail:condition': { region: ['north', null] } }),
                  item('CodeSnippet', { created: '2026-10-01T10:00:01.000Z', 'frametrail:condition': { region: { not: null } } }),
                  item('Overlay', { created: '2026-10-01T10:00:02.000Z' })] });
        assert.deepStrictEqual(model.overlays[0].condition, { region: ['north', null] });
        assert.deepStrictEqual(model.codeSnippets[0].condition, { region: { not: null } });
        assert.equal(model.overlays[1].condition, undefined);
        // Written by its created: first the overlay with a condition, then the snippet, then the overlay without
        const written = (hypervideo) => hypervideo.contents.slice().sort((a, b) => a.created.localeCompare(b.created));
        let out = written(Serializer.serializeHypervideo(model, { now: 5 }));
        assert.deepStrictEqual(out[0]['frametrail:condition'], { region: ['north', null] });
        assert.deepStrictEqual(out[1]['frametrail:condition'], { region: { not: null } });
        assert.equal(Object.prototype.hasOwnProperty.call(out[2], 'frametrail:condition'), false);
        model.overlays[0].condition = { region: 'harbour' };
        model.overlays[1].condition = {};
        delete model.codeSnippets[0].condition;
        out = written(Serializer.serializeHypervideo(model, { now: 6 }));
        assert.deepStrictEqual(out[0]['frametrail:condition'], { region: 'harbour' });
        assert.equal(Object.prototype.hasOwnProperty.call(out[1], 'frametrail:condition'), false, 'removed');
        assert.equal(Object.prototype.hasOwnProperty.call(out[2], 'frametrail:condition'), false, 'a condition without a clause is none');

        const annotation = Serializer.parseAnnotation(item('Annotation', { 'frametrail:condition': { level: 'advanced' } }), {});
        assert.deepStrictEqual(annotation.condition, { level: 'advanced' });
        assert.deepStrictEqual(Serializer.serializeAnnotation(annotation, {})['frametrail:condition'], { level: 'advanced' });
        delete annotation._stored;
        annotation.condition = 'advanced';
        assert.equal(Serializer.serializeAnnotation(annotation, {})['frametrail:condition'], undefined, 'only an object of clauses is written');
    });

    test('values in content: bindings, what they give, and how a value is written', () => {
        assert.deepStrictEqual(Variables.bindingsOf({ to: 'forecast.tmax', data: 'Bad Name', '': 'x', suffix: 5 }), { to: 'forecast.tmax' });
        assert.equal(Variables.bindingsOf({ to: 'Bad Name' }), null);
        assert.equal(Variables.bindingsOf(['to']), null);
        assert.deepStrictEqual(Variables.bound({ to: 'forecast.tmax', data: 'forecast.chart', unit: 'unit' }, { 'forecast.tmax': 9, 'forecast.chart': '6h: 2', other: 1 }), { to: 9, data: '6h: 2' });
        assert.deepStrictEqual(Variables.bound({ to: 'forecast.tmax' }, {}), {});
        assert.deepStrictEqual(Variables.bound(undefined, { a: 1 }), {});

        assert.equal(Variables.format(14), '14');
        assert.equal(Variables.format('Bremen'), 'Bremen');
        assert.equal(Variables.format(null), '');
        assert.equal(Variables.format(1234.56, 'number', 'en'), '1,235');
        assert.equal(Variables.format(1234.56, 'number:1', 'de'), '1.234,6');
        assert.equal(Variables.format('7.25', 'number:1', 'en'), '7.3');
        assert.equal(Variables.format('warm', 'number', 'en'), 'warm', 'what the format cannot read is shown as it is');
        assert.equal(Variables.format('2026-12-04T07:58', 'time', 'de'), '07:58', 'the place\'s own clock, whatever the zone here');
        assert.equal(Variables.format('2026-12-04T16:05', 'time', 'en'), '16:05', 'on the 24-hour clock in every language');
        assert.equal(Variables.format('2026-12-04', 'weekday', 'en'), 'Friday');
        assert.equal(Variables.format('2026-12-04', 'weekday', 'de'), 'Freitag');
        assert.equal(Variables.format('2026-12-04T07:58', 'date', 'en'), 'Friday, December 4');
        assert.equal(Variables.format('soon', 'time', 'en'), 'soon');

        const morning = Variables.builtins(new Date(2026, 11, 4, 9, 5), 'de');
        assert.deepStrictEqual(morning, { 'now.time': '09:05', 'now.hour': 9, 'now.daypart': 'morning', 'now.date': '2026-12-04', 'now.weekday': '2026-12-04', 'language': 'de' });
        assert.deepStrictEqual([4, 5, 11, 12, 17, 18, 22, 23, 0].map((hour) => Variables.builtins(new Date(2026, 11, 4, hour, 0))['now.daypart']),
            ['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night']);

        const overlay = Serializer.parseOverlay({ creator: { id: '1' }, created: '2026-10-01T10:00:00.000Z', 'frametrail:type': 'Overlay',
            target: { selector: { value: 't=1,2&xywh=percent:1,2,3,4' } }, body: { 'frametrail:type': 'counter', 'frametrail:attributes': { to: 14 } },
            'frametrail:bindings': { to: 'forecast.tmax', from: 'Bad Name' } });
        assert.deepStrictEqual(overlay.bindings, { to: 'forecast.tmax' });
        overlay.bindings = { to: 'forecast.tmin' };
        assert.deepStrictEqual(Serializer.serializeOverlay(overlay, {})['frametrail:bindings'], { to: 'forecast.tmin', from: 'Bad Name' }, 'an entry the reader does not take is kept, as everything it does not know');
        delete overlay._stored;
        assert.deepStrictEqual(Serializer.serializeOverlay(overlay, {})['frametrail:bindings'], { to: 'forecast.tmin' });
        delete overlay.bindings;
        assert.equal(Object.prototype.hasOwnProperty.call(Serializer.serializeOverlay(overlay, {}), 'frametrail:bindings'), false);
        assert.deepStrictEqual(Variables.usedNames({ hypervideo: { contents: [{ 'frametrail:bindings': { to: 'forecast.tmax', data: 'forecast.chart' } }] } }), ['forecast.tmax', 'forecast.chart']);
    });

    test('a quiz answer\'s set comes with its action; a quiz that sets is of the current form', () => {
        const quiz = { questionType: 'multipleChoice', question: 'Where?', answers: [
            { text: 'North', action: '', set: { region: 'north' } }, { text: 'South', action: 'jumpToTime', actionTarget: 5 }] };
        assert.deepStrictEqual(Quiz.actionOf(quiz, { index: 0 }), { action: '', target: undefined, targetTime: undefined, feedback: '', set: { region: 'north' } });
        assert.equal(Object.prototype.hasOwnProperty.call(Quiz.actionOf(quiz, { index: 1 }), 'set'), false);
        const onlySets = { questionType: 'multipleChoice', question: 'Where?', answers: [{ text: 'North', set: { region: 'north' } }, { text: 'South' }] };
        assert.equal(Quiz.isLegacy(onlySets), false);
        assert.deepStrictEqual(Quiz.actionOf(onlySets, { index: 0 }).set, { region: 'north' });
        assert.equal(Quiz.actionOf(onlySets, { index: 1 }).action, '', 'the other answers continue');
        const rating = { questionType: 'rating', question: 'How clear?', onAnswered: { set: { rated: true } } };
        assert.equal(Quiz.isLegacy(rating), false);
        assert.deepStrictEqual(Quiz.actionOf(rating, { index: null }).set, { rated: true });
        assert.equal(Quiz.isLegacy({ questionType: 'multipleChoice', answers: [{ text: 'a' }] }), true, 'a quiz without actions and sets is a legacy quiz, as before');
    });

    test('a hypervideo bundle carries the declarations of the variables its items name', () => {
        const folder = readDataFolder(path.join(FIXTURES, 'data', 'all-types')),
              bundle = Serializer.readBundle(folder, 'folder', { bundle: 'hypervideo', id: '1' });
        assert.deepStrictEqual(Variables.usedNames(bundle), ['level', 'seen-card', 'score']);
        assert.deepStrictEqual(Object.keys(bundle.variables).sort(), ['level', 'score', 'seen-card']);
        assert.deepStrictEqual(bundle.variables.level, folder['hypervideos/_index.json'].variables.level);
        const project = Serializer.readBundle(folder, 'folder', { bundle: 'project' });
        assert.equal(project.variables, undefined, 'a project bundle has them in its index');
        assert.deepStrictEqual(Object.keys(project.hypervideosIndex.variables), ['level', 'seen-card', 'score', 'unused']);
        assert.equal(project.hypervideosIndex.id, 'p-alltypes000000000000');
        assert.equal(project.hypervideos['1'].variables, undefined);
        const written = Serializer.writeBundle(bundle, 'folder');
        assert.deepStrictEqual(written['hypervideos/_index.json'], { 'hypervideo-increment': 1, 'hypervideos': { '1': './1' }, 'variables': bundle.variables });
        const plain = Object.assign({}, bundle); delete plain.variables;
        assert.equal(Object.prototype.hasOwnProperty.call(Serializer.writeBundle(plain, 'folder'), 'hypervideos/_index.json'), false, 'without variables a hypervideo\'s folder has no index, as before');
        const merged = Import.projectOf([bundle, Object.assign({}, bundle, { id: '2', variables: { level: { label: 'Other' }, extra: { label: 'Extra' } } })]);
        assert.deepStrictEqual(Object.keys(merged.hypervideosIndex.variables).sort(), ['extra', 'level', 'score', 'seen-card']);
        assert.equal(merged.hypervideosIndex.variables.level.label, 'Level', 'the first declaration of a name stays');
        assert.equal(merged.hypervideos['2'].variables, undefined);
    });

    test('the phones get the values: a variables message, and those that come with a bundle', () => {
        assert.equal(Pairing.validateMessage({ type: 'variables', values: { region: 'north', count: 3, seen: true } }, 'host'), null);
        assert.equal(Pairing.validateMessage({ type: 'variables', values: {} }, 'host'), null);
        assert.equal(Pairing.validateMessage({ type: 'variables' }, 'host'), 'values must be an object');
        assert.equal(Pairing.validateMessage({ type: 'variables', values: { region: ['north'] } }, 'host'), 'a value must be a text, a number, true or false');
        assert.equal(Pairing.validateMessage({ type: 'variables', values: { region: null } }, 'host'), 'a value must be a text, a number, true or false');
        assert.equal(Pairing.validateMessage({ type: 'variables', values: { ['x'.repeat(65)]: 1 } }, 'host'), 'a variable name is too long');
        assert.match(Pairing.validateMessage({ type: 'variables', values: {} }, 'guest'), /unknown message type/, 'a phone sets nothing');
        assert.deepStrictEqual(Pairing.readVariableValues({ region: 'north', bad: ['x'], gone: null, n: 2, ok: false }), { region: 'north', n: 2, ok: false });
        assert.deepStrictEqual(Pairing.readVariableValues('x'), {});
    });

});


describe('FrameTrailTransition', () => {

    const css = fs.readFileSync(path.join(ROOT, 'src', '_shared', 'modules', 'AnimationLibrary', 'presets.css'), 'utf8');

    test('every built-in look names keyframes the overlay animations have', () => {
        Object.keys(Transition.LOOKS).concat(['reduced']).forEach((id) => {
            const look = (id === 'reduced') ? Transition.REDUCED_LOOK : Transition.LOOKS[id];
            ['leave', 'enter'].forEach((phase) => {
                assert.ok(css.includes('@keyframes ' + look[phase] + ' '), id + ' ' + phase + ': ' + look[phase]);
            });
            assert.ok(look.duration > 0);
        });
    });

    test('the built-in looks are what the config schema describes, and names it allows', () => {
        const setting = readJSON(path.join(ROOT, 'schemas', 'config.schema.json')).properties.hypervideoTransition;
        const description = setting.description;
        const pattern = new RegExp(setting.pattern);
        assert.equal(setting.default, 'none');
        assert.equal(pattern.source, Transition.NAME_PATTERN.source, 'the pattern of extension names');
        ['none'].concat(Object.keys(Transition.LOOKS)).forEach((id) => {
            assert.ok(pattern.test(id), id);
            assert.ok(description.includes(id), id + ' is described');
        });
    });

    test('resolveLook: none, a built-in look, an extension that is loaded', () => {
        const none = { kind: 'none', id: 'none' };
        assert.deepStrictEqual(Transition.resolveLook(undefined, [], false), none);
        assert.deepStrictEqual(Transition.resolveLook('', [], false), none);
        assert.deepStrictEqual(Transition.resolveLook('none', ['none'], false), none, 'none is none, whatever an extension is called');
        assert.deepStrictEqual(Transition.resolveLook(7, [], false), none);
        assert.deepStrictEqual(Transition.resolveLook('fade', [], false), { kind: 'builtin', id: 'fade' });
        assert.deepStrictEqual(Transition.resolveLook('iris', ['iris'], false), { kind: 'builtin', id: 'iris' }, 'a built-in name wins over an extension of that name');
        assert.deepStrictEqual(Transition.resolveLook('wind', ['hello', 'wind'], false), { kind: 'extension', id: 'wind' });
        assert.deepStrictEqual(Transition.resolveLook('wind', ['hello'], false), none, 'an extension that is not loaded is no transition');
        assert.deepStrictEqual(Transition.resolveLook('wind', undefined, false), none);
        assert.deepStrictEqual(Transition.resolveLook('toString', [], false), none, 'no inherited name is a look');
    });

    test('resolveLook: reduced motion turns every transition into the short fade, and none stays none', () => {
        const reduced = { kind: 'builtin', id: 'fade', reduced: true };
        assert.deepStrictEqual(Transition.resolveLook('wipe', [], true), reduced);
        assert.deepStrictEqual(Transition.resolveLook('wind', ['wind'], true), reduced, 'the extension is not asked');
        assert.deepStrictEqual(Transition.resolveLook('wind', [], true), { kind: 'none', id: 'none' });
        assert.deepStrictEqual(Transition.resolveLook('none', [], true), { kind: 'none', id: 'none' });
        assert.equal(Transition.lookOf(reduced), Transition.REDUCED_LOOK);
        assert.equal(Transition.lookOf({ kind: 'builtin', id: 'wipe' }), Transition.LOOKS.wipe);
        assert.equal(Transition.lookOf({ kind: 'extension', id: 'wind' }), null);
        assert.equal(Transition.lookOf({ kind: 'none', id: 'none' }), null);
        assert.ok(Transition.REDUCED_LOOK.duration <= 250);
    });

    test('route: nothing runs', () => {
        assert.deepStrictEqual(Transition.route('idle', { other: true, eligible: true }), { state: 'leave', held: true, action: 'leave' }, 'a jump starts the cover and waits');
        assert.deepStrictEqual(Transition.route('idle', { other: true, eligible: false }), { state: 'idle', held: false, action: null }, 'no transition: as before');
        assert.deepStrictEqual(Transition.route('idle', { other: false, overview: true, eligible: true }), { state: 'idle', held: false, action: null });
        assert.deepStrictEqual(Transition.route('idle', { other: false, eligible: true }), { state: 'idle', held: false, action: null });
        assert.deepStrictEqual(Transition.route('nonsense', { other: false }), { state: 'idle', held: false, action: null });
        assert.deepStrictEqual(Transition.route('idle'), { state: 'idle', held: false, action: null });
    });

    test('route: while a phase runs, the address waits', () => {
        ['leave', 'wait', 'enter'].forEach((state) => {
            [{ other: true, eligible: true }, { other: true, eligible: false }].forEach((facts) => {
                assert.deepStrictEqual(Transition.route(state, facts), { state: state, held: true, action: null }, state + ' ' + JSON.stringify(facts));
            });
        });
        ['wait', 'enter'].forEach((state) => {
            [{ other: false, overview: true }, { other: false }].forEach((facts) => {
                assert.deepStrictEqual(Transition.route(state, facts), { state: state, held: true, action: null }, state + ' ' + JSON.stringify(facts));
            });
        });
    });

    test('route: during leave, Back and the overview take the jump back at once', () => {
        assert.deepStrictEqual(Transition.route('leave', { other: false }), { state: 'idle', held: false, action: 'uncover' }, 'the hypervideo on screen is named again');
        assert.deepStrictEqual(Transition.route('leave', { other: false, overview: true }), { state: 'idle', held: false, action: 'uncover' });
    });

    test('route: at the end of leave the address decides', () => {
        assert.deepStrictEqual(Transition.route('covered', { other: true, eligible: true }), { state: 'wait', held: false, action: 'switch' });
        assert.deepStrictEqual(Transition.route('covered', { other: true, eligible: false }), { state: 'idle', held: false, action: 'uncover' }, 'editing began meanwhile: the change goes on without the cover');
        assert.deepStrictEqual(Transition.route('covered', { other: false }), { state: 'idle', held: false, action: 'uncover' }, 'Back to the hypervideo on screen cancels the jump');
        assert.deepStrictEqual(Transition.route('covered', { other: false, overview: true }), { state: 'idle', held: false, action: 'uncover' });
    });

    test('route: on arrival the address decides again', () => {
        assert.deepStrictEqual(Transition.route('arrived', { other: false }), { state: 'enter', held: false, action: 'enter' });
        assert.deepStrictEqual(Transition.route('arrived', { other: true, eligible: false }), { state: 'wait', held: false, action: 'switch' }, 'a newer jump is taken up under the cover');
        assert.deepStrictEqual(Transition.route('arrived', { other: false, overview: true }), { state: 'idle', held: false, action: 'uncover' });
    });

    test('next: each event belongs to one state; an abort ends everything', () => {
        assert.equal(Transition.next('leave', 'leaveDone'), 'covered');
        assert.equal(Transition.next('wait', 'arrived'), 'arrived');
        assert.equal(Transition.next('enter', 'enterDone'), 'idle');
        assert.equal(Transition.next('wait', 'leaveDone'), 'wait', 'a late end of leave changes nothing');
        assert.equal(Transition.next('idle', 'arrived'), 'idle', 'an arrival without a transition');
        assert.equal(Transition.next('leave', 'enterDone'), 'leave');
        Transition.STATES.forEach((state) => assert.equal(Transition.next(state, 'abort'), 'idle'));
    });

    test('a whole transition, and one with a second jump while the first loads', () => {
        let step = Transition.route('idle', { other: true, eligible: true });
        assert.equal(step.state, 'leave');
        let state = Transition.next(step.state, 'leaveDone');
        step = Transition.route(state, { other: true, eligible: true });
        assert.deepStrictEqual([step.state, step.action], ['wait', 'switch']);
        // the address changes to a third hypervideo while the second loads
        assert.equal(Transition.route(step.state, { other: true, eligible: true }).held, true);
        state = Transition.next(step.state, 'arrived');
        step = Transition.route(state, { other: true, eligible: true });
        assert.deepStrictEqual([step.state, step.action], ['wait', 'switch'], 'the third is loaded under the same cover');
        state = Transition.next(step.state, 'arrived');
        step = Transition.route(state, { other: false });
        assert.deepStrictEqual([step.state, step.action], ['enter', 'enter']);
        assert.equal(Transition.next(step.state, 'enterDone'), 'idle');
    });

    test('covers, holds, leaving: what each state means for the player', () => {
        const table = {
            idle:    [false, false, false],
            leave:   [true,  false, true],
            covered: [true,  false, true],
            wait:    [true,  true,  true],
            arrived: [true,  true,  false],
            enter:   [true,  true,  false]
        };
        assert.deepStrictEqual(Object.keys(table), Transition.STATES);
        Transition.STATES.forEach((state) => {
            assert.deepStrictEqual([Transition.covers(state), Transition.holds(state), Transition.leaving(state)], table[state], state);
        });
        assert.equal(Transition.covers('nonsense'), false);
    });

    test('autoplays: only when the viewer came to the hypervideo inside the page', () => {
        const yes = { cameHere: true, autoplay: true, editMode: false, viewMode: 'video' };
        assert.equal(Transition.autoplays(yes), true);
        assert.equal(Transition.autoplays(Object.assign({}, yes, { cameHere: false })), false, 'a reload, a new hypervideo, a fork');
        assert.equal(Transition.autoplays(Object.assign({}, yes, { autoplay: false })), false);
        assert.equal(Transition.autoplays(Object.assign({}, yes, { autoplay: 'true' })), false, 'only the literal true');
        assert.equal(Transition.autoplays(Object.assign({}, yes, { editMode: 'preview' })), false, 'never while editing');
        assert.equal(Transition.autoplays(Object.assign({}, yes, { viewMode: 'overview' })), false);
        assert.equal(Transition.autoplays(), false);
    });

    test('a phase that does not end by itself is capped, the wait longest', () => {
        assert.deepStrictEqual(Object.keys(Transition.CAPS).sort(), ['enter', 'leave', 'wait']);
        assert.ok(Transition.CAPS.wait > Transition.CAPS.leave && Transition.CAPS.wait > Transition.CAPS.enter);
        assert.ok(Transition.SPINNER_DELAY < Transition.CAPS.wait);
    });

});


describe('FrameTrailPairing', () => {

    const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(':');

    test('ids and base64url', () => {
        const id = Pairing.randomId();
        assert.match(id, /^[A-Za-z0-9_-]{22}$/);
        assert.notEqual(Pairing.randomId(), id);
        assert.ok(Pairing.isId(id));
        assert.ok(!Pairing.isId('short') && !Pairing.isId('a/b' + id) && !Pairing.isId(42));
        for (let length = 0; length < 40; length++) {
            const bytes = crypto.randomBytes(length);
            assert.equal(Pairing.toBase64url(bytes), bytes.toString('base64url'));
            assert.deepStrictEqual(Buffer.from(Pairing.fromBase64url(bytes.toString('base64url'))), bytes);
        }
        assert.equal(Pairing.fromBase64url('not base64!'), null);
    });

    test('fingerprints: of a certificate, in an SDP, and the check of an answer', () => {
        const bytes = crypto.randomBytes(32),
              other = crypto.randomBytes(32),
              fp    = bytes.toString('base64url'),
              cert  = { getFingerprints: () => [{ algorithm: 'sha-1', value: hex(other.subarray(0, 20)) }, { algorithm: 'sha-256', value: hex(bytes) }] };
        assert.equal(Pairing.certificateFingerprint(cert), fp);
        assert.equal(Pairing.certificateFingerprint({ getFingerprints: () => [] }), null);
        const sdp = (list) => 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' + list.map((f) => 'a=fingerprint:' + f + '\r\n').join('') + 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
        assert.deepStrictEqual(Pairing.sdpFingerprints(sdp(['sha-256 ' + hex(bytes)])), [{ algorithm: 'sha-256', value: fp }]);
        assert.ok(Pairing.checkFingerprint(sdp(['sha-256 ' + hex(bytes)]), fp));
        assert.ok(Pairing.checkFingerprint(sdp(['SHA-256 ' + hex(bytes).toLowerCase(), 'sha-256 ' + hex(bytes)]), fp), 'case does not matter; every section may repeat it');
        assert.ok(!Pairing.checkFingerprint(sdp(['sha-256 ' + hex(other)]), fp), 'another certificate');
        assert.ok(!Pairing.checkFingerprint(sdp(['sha-256 ' + hex(bytes), 'sha-256 ' + hex(other)]), fp), 'one of them is another certificate');
        assert.ok(!Pairing.checkFingerprint(sdp([]), fp), 'none');
        assert.ok(!Pairing.checkFingerprint(sdp(['sha-1 ' + hex(bytes.subarray(0, 20))]), fp), 'another algorithm');
        assert.ok(!Pairing.checkFingerprint(sdp(['sha-256 ' + hex(bytes)]), 'abc'), 'no expected fingerprint');
    });

    test('join links and URLs', () => {
        const room = Pairing.randomId(), fp = crypto.randomBytes(32).toString('base64url'),
              link = Pairing.joinURL('https://ft.example.org/companion.html#old', room, 'https://broker.example.org/pair', fp);
        assert.equal(link, 'https://ft.example.org/companion.html#pair=' + room + '&b=' + encodeURIComponent('https://broker.example.org/pair/') + '&fp=' + fp);
        assert.deepStrictEqual(Pairing.parseJoin(link), { room, broker: 'https://broker.example.org/pair/', fp });
        assert.deepStrictEqual(Pairing.parseJoin(link.split('#')[1]), { room, broker: 'https://broker.example.org/pair/', fp }, 'the fragment alone');
        assert.equal(Pairing.parseJoin(link.replace(room, 'short')), null, 'room');
        assert.equal(Pairing.parseJoin(link.replace(fp, fp.slice(1))), null, 'fingerprint');
        assert.equal(Pairing.parseJoin(link.replace(encodeURIComponent('https://'), encodeURIComponent('ftp://'))), null, 'broker');
        assert.equal(Pairing.parseJoin(''), null);
        assert.equal(Pairing.brokerBase('https://b.example.org'), 'https://b.example.org/');
        assert.equal(Pairing.brokerBase(' https://b.example.org/x/ '), 'https://b.example.org/x/');
        assert.equal(Pairing.checkBrokerURL(''), 'missing');
        assert.equal(Pairing.checkBrokerURL('broker.example.org'), 'invalid');
        assert.equal(Pairing.checkBrokerURL('http://192.168.1.2:8787', 'https:'), 'insecure');
        assert.equal(Pairing.checkBrokerURL('http://192.168.1.2:8787', 'http:'), null);
        assert.equal(Pairing.checkBrokerURL('http://localhost:8787/', 'https:'), null, 'this machine is trusted');
        assert.equal(Pairing.checkBrokerURL('https://b.example.org', 'https:'), null);
        assert.equal(Pairing.resolveBrokerURL('/pairing-broker/', 'https://mac.local:8443/ft/index.html#hypervideo=1'), 'https://mac.local:8443/pairing-broker/', 'a path: the broker on the page\'s own server');
        assert.equal(Pairing.resolveBrokerURL(' https://b.example.org/ ', 'https://ft.example.org/'), 'https://b.example.org/');
        assert.equal(Pairing.resolveBrokerURL('//b.example.org/', 'https://ft.example.org/'), '//b.example.org/', 'not protocol-relative');
        assert.equal(Pairing.checkBrokerURL(Pairing.resolveBrokerURL('/pairing-broker/', 'file:///Users/me/index.html'), 'file:'), 'invalid', 'a page without a server has no path for it');
        assert.equal(Pairing.companionURL('', 'https://ft.example.org/sub/index.html#hypervideo=1'), 'https://ft.example.org/sub/companion.html');
        assert.equal(Pairing.companionURL('', 'file:///Users/me/index.html'), null, 'no sibling on file:');
        assert.equal(Pairing.companionURL('https://pair.example.org/c.html#x', 'file:///Users/me/index.html'), 'https://pair.example.org/c.html');
        assert.equal(Pairing.companionURL('phone.html', 'https://ft.example.org/sub/'), 'https://ft.example.org/sub/phone.html', 'relative to the page');
        assert.equal(Pairing.deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'), 'iPhone');
        assert.equal(Pairing.deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36'), 'Android phone');
        assert.equal(Pairing.deviceLabel(''), 'Browser');
    });

    test('offer and answer blobs', () => {
        assert.deepStrictEqual(Pairing.readOffer(Pairing.offerBlob('v=0', 'iPhone')), { sdp: 'v=0', label: 'iPhone' });
        assert.deepStrictEqual(Pairing.readOffer({ v: Pairing.PROTOCOL_VERSION + 1, sdp: 'v=0' }), { error: 'version' });
        assert.deepStrictEqual(Pairing.readOffer({ v: Pairing.PROTOCOL_VERSION - 1, sdp: 'v=0' }), { error: 'version' }, 'an older phone as well');
        assert.deepStrictEqual(Pairing.readOffer({ v: Pairing.PROTOCOL_VERSION }), { error: 'invalid' });
        assert.deepStrictEqual(Pairing.readOffer('v=0'), { error: 'invalid' });
        assert.deepStrictEqual(Pairing.readAnswer(Pairing.answerBlob('v=0')), { sdp: 'v=0' });
        assert.deepStrictEqual(Pairing.readAnswer(Pairing.refusalBlob('full')), { refused: 'full' });
        assert.deepStrictEqual(Pairing.readAnswer({ v: 1, refused: 'something new' }), { refused: 'closed' });
        assert.deepStrictEqual(Pairing.readAnswer({ v: Pairing.PROTOCOL_VERSION + 1, sdp: 'v=0' }), { refused: 'version' });
        assert.equal(Pairing.readAnswer(null), null);
    });

    test('messages: what each side may send', () => {
        const valid = {
            host: [
                { type: 'results', hypervideo: '3', states: {} },
                { type: 'results', hypervideo: '3', states: { '1/1700000000000': 'right', '2/1700000000001': 'retried', '1/5': 'wrong', '1/6': 'answered' } },
                { type: 'welcome', v: 1, canControl: true, resume: 'r', label: 'Lecture' },
                { type: 'state', hypervideo: '3', playing: true, time: 12.5, rate: 1, waiting: false, seq: 4 },
                { type: 'control', canControl: false },
                { type: 'view', mode: 'overview' },
                { type: 'pong', id: 7 },
                { type: 'grant', token: '1760000600.' + 'a'.repeat(43), ttl: 600, cookie: 'FTPAIR0123abcd', path: '/_data/resources/' },
                { type: 'quiz', hypervideo: '3', item: '1/1700000000000', status: 'open', answered: 2, voters: 30, endsIn: 14500 },
                { type: 'quiz', hypervideo: '3', item: '1/1700000000000', status: 'decided', answered: 30, voters: 30, decided: 1, feedback: 'Off we go' },
                { type: 'quiz', hypervideo: '3', item: '1/1700000000000', status: 'closed', answered: 30, voters: 30, decided: 1 },
                { type: 'bye', reason: 'stopped' }
            ],
            guest: [
                { type: 'hello', v: 1, guest: 'g', label: 'iPhone' },
                { type: 'hello', v: 1, guest: 'g', resume: 'r', label: 'iPhone' },
                { type: 'request', action: 'play' },
                { type: 'request', action: 'seek', time: 3 },
                { type: 'ready', id: 'b' },
                { type: 'ping', id: 1 },
                { type: 'answer', hypervideo: '3', item: '1/1700000000000', choice: 2 },
                { type: 'answer', hypervideo: '3', item: '1/1700000000000', choice: [0, 2] },
                { type: 'answer', hypervideo: '3', item: '1/1700000000000', choice: 'A good point' },
                { type: 'answer', hypervideo: '3', item: '1/1700000000000', unknown: true },
                { type: 'bye' }
            ]
        };
        for (const from of ['host', 'guest']) {
            for (const message of valid[from]) {
                assert.equal(Pairing.validateMessage(message, from), null, JSON.stringify(message));
                assert.deepStrictEqual(Pairing.decode(Pairing.encode(message), from), message);
            }
        }
        assert.equal(Pairing.decode(Pairing.encode(valid.host[1]), 'guest'), null, 'a guest cannot send state');
        assert.equal(Pairing.decode(Pairing.encode({ type: 'request', action: 'play' }), 'host'), null, 'nor the host requests');
        assert.equal(Pairing.decode('{"type":', 'guest'), null);
        assert.equal(Pairing.validateMessage({ type: 'request', action: 'seek' }, 'guest'), 'a seek needs a time');
        assert.equal(Pairing.validateMessage({ type: 'request', action: 'stop' }, 'guest'), 'action must be one of play, pause, seek');
        assert.equal(Pairing.validateMessage({ type: 'state', hypervideo: '3', playing: true, time: NaN, rate: 1, waiting: false, seq: 1 }, 'host'), 'time must be a number');
        assert.equal(Pairing.validateMessage({ type: 'toString' }, 'guest'), 'unknown message type "toString"');
        assert.equal(Pairing.validateMessage([], 'guest'), 'not a message');
        assert.equal(Pairing.decode(Pairing.encode(valid.host[5]), 'guest'), null, 'a guest cannot hand out grants');
        assert.equal(Pairing.validateMessage({ type: 'grant', token: 't', ttl: '600', cookie: 'c', path: '/' }, 'host'), 'ttl must be a number');
        const answer = { type: 'answer', hypervideo: '3', item: '1/1' };
        assert.equal(Pairing.validateMessage(answer, 'guest'), 'an answer has a choice, or says the item is unknown');
        assert.equal(Pairing.validateMessage(Object.assign({ choice: 1, unknown: true }, answer), 'guest'), 'an answer has a choice, or says the item is unknown');
        assert.equal(Pairing.validateMessage(Object.assign({ choice: { a: 1 } }, answer), 'guest'), 'choice must be a number, a text or a list of numbers');
        assert.equal(Pairing.validateMessage(Object.assign({ choice: [1, 'x'] }, answer), 'guest'), 'choice must hold numbers');
        assert.equal(Pairing.validateMessage(Object.assign({ choice: 'x'.repeat(2001) }, answer), 'guest'), 'choice is too long');

        // Results: the state of every question that is no longer open, by item key
        const results = { type: 'results', hypervideo: '3' };
        assert.equal(Pairing.validateMessage(results, 'host'), 'states must be an object');
        assert.equal(Pairing.validateMessage(Object.assign({ states: [] }, results), 'host'), 'states must be an object');
        assert.equal(Pairing.validateMessage(Object.assign({ states: { a: 'open' } }, results), 'host'), 'a state must be one of right, retried, wrong, answered');
        assert.equal(Pairing.validateMessage(Object.assign({ states: { a: true } }, results), 'host'), 'a state must be one of right, retried, wrong, answered');
        assert.equal(Pairing.validateMessage(Object.assign({ states: { ['k'.repeat(201)]: 'right' } }, results), 'host'), 'an item key is too long');
        const many = {};
        for (let i = 0; i < 501; i++) { many['1/' + i] = 'right'; }
        assert.equal(Pairing.validateMessage(Object.assign({ states: many }, results), 'host'), 'states has too many items');
        assert.equal(Pairing.decode(Pairing.encode(Object.assign({ states: {} }, results)), 'guest'), null, 'a phone cannot send results');
        assert.equal(Pairing.validateMessage(Object.assign({ choice: Infinity }, answer), 'guest'), 'choice must be a finite number');
        assert.equal(Pairing.validateMessage({ type: 'quiz', hypervideo: '3', item: 'i', status: 'over', answered: 0, voters: 1 }, 'host'), 'status must be one of open, decided, closed, cancelled');
        assert.equal(Pairing.decode(Pairing.encode(valid.guest[6]), 'host'), null, 'the host does not answer quizzes');
        assert.equal(Pairing.decode(Pairing.encode(valid.host[7]), 'guest'), null, 'nor do phones run them');
    });

    test('grants: the cookie a phone keeps a private instance\'s grant in', () => {
        const grant = { type: 'grant', token: '1760000600.' + 'Ab_-'.repeat(10) + 'xyz', ttl: 598.7, cookie: 'FTPAIR0123abcd', path: '/_data/resources/' };
        assert.equal(Pairing.grantCookie(grant, true), 'FTPAIR0123abcd=' + grant.token + '; Path=/_data/resources/; Max-Age=598; SameSite=Strict; Secure');
        assert.equal(Pairing.grantCookie(grant, false), 'FTPAIR0123abcd=' + grant.token + '; Path=/_data/resources/; Max-Age=598; SameSite=Strict', 'Secure only on https');
        assert.match(Pairing.grantCookie(Object.assign({}, grant, { ttl: 0 }), true), /; Max-Age=0;/, 'the cookie that removes it');
        assert.match(Pairing.grantCookie(Object.assign({}, grant, { ttl: 86400 }), true), /; Max-Age=600;/, 'never longer than a grant lives');
        assert.match(Pairing.grantCookie(Object.assign({}, grant, { path: '/FrameTrail/src/_data/resources/' }), true), /; Path=\/FrameTrail\/src\/_data\/resources\/;/);
        for (const wrong of [
            { cookie: 'FTSESS0123abcd' }, { cookie: 'FTPAIR0123abcd; Domain=example.org' }, { cookie: 'FTPAIR' },
            { path: '_data/resources/' }, { path: '/_data/resources' }, { path: '/; Domain=example.org/' }, { path: '/a b/' },
            { token: 'x' }, { token: grant.token + '; Domain=example.org' }, { token: '1760000600.' + 'a'.repeat(42) },
            { ttl: NaN }, { ttl: '600' }
        ]) {
            assert.equal(Pairing.grantCookie(Object.assign({}, grant, wrong), true), null, JSON.stringify(wrong));
        }
        assert.equal(Pairing.grantCookie(null, true), null);
    });

    test('chunks: a bundle in pieces and together again', () => {
        const text = JSON.stringify({ name: 'Ünïcödé 😀 '.repeat(5000), quote: '"'.repeat(3000) });
        const messages = Pairing.bundleMessages('b1', text, 1000);
        assert.equal(messages[0].type, 'bundle-start');
        assert.equal(messages[messages.length - 1].type, 'bundle-end');
        assert.ok(messages.slice(1, -1).every((m) => m.data.length <= 1000));
        for (const part of Pairing.split(text, 1000)) {
            const last = part.charCodeAt(part.length - 1);
            assert.ok(!(last >= 0xD800 && last <= 0xDBFF), 'no piece ends inside a surrogate pair');
        }
        assert.ok(messages.every((m) => Pairing.validateMessage(m, 'host') === null));
        const assembler = Pairing.createAssembler();
        let result = null;
        for (const message of messages) { result = assembler.accept(message) || result; }
        assert.deepStrictEqual(result, { id: 'b1', text });
        assert.deepStrictEqual(Pairing.bundleMessages('e', ''), [{ type: 'bundle-start', id: 'e', size: 0, parts: 0 }, { type: 'bundle-end', id: 'e' }]);
        assert.deepStrictEqual(assembler.accept({ type: 'bundle-start', id: 'e', size: 0, parts: 0 }) || assembler.accept({ type: 'bundle-end', id: 'e' }), { id: 'e', text: '' });

        const broken = Pairing.createAssembler();
        assert.throws(() => broken.accept({ type: 'bundle-part', id: 'x', i: 0, data: 'a' }), { code: 'invalid' }, 'not started');
        broken.accept({ type: 'bundle-start', id: 'x', size: 2, parts: 2 });
        broken.accept({ type: 'bundle-part', id: 'x', i: 0, data: 'a' });
        assert.throws(() => broken.accept({ type: 'bundle-part', id: 'x', i: 0, data: 'a' }), { code: 'invalid' }, 'twice');
        assert.throws(() => broken.accept({ type: 'bundle-end', id: 'x' }), { code: 'invalid' }, 'a piece missing');
        broken.accept({ type: 'bundle-start', id: 'y', size: 1, parts: 1 });
        assert.throws(() => broken.accept({ type: 'bundle-part', id: 'x', i: 1, data: 'b' }), { code: 'invalid' }, 'a new start drops the unfinished bundle');
        assert.equal(broken.pending, 'y');
    });

    test('the guest\'s clock', () => {
        const clock = Pairing.createClock();
        assert.equal(clock.time(0), null);
        const state = (time, playing, extra) => Object.assign({ type: 'state', hypervideo: '1', time, playing, rate: 1, waiting: false, seq: 1 }, extra);
        assert.equal(clock.update(state(10, true), 1000, 40), true);
        assert.equal(clock.time(1000), 10.02, 'half the round trip on top');
        assert.equal(clock.time(3000), 12.02, 'runs while the host plays');
        assert.equal(clock.update(state(12.1, true), 3000, 40), false, 'within the threshold: no jump');
        assert.equal(clock.time(3000), 12.02);
        assert.equal(clock.update(state(12.5, true), 3000, 40), true, 'beyond it: jumps');
        assert.equal(clock.time(3000), 12.52);
        assert.equal(clock.update(state(12.6, false), 3100, 40), true, 'a pause always moves the clock');
        assert.equal(clock.time(9000), 12.6, 'and holds it');
        assert.equal(clock.update(state(12.65, false), 9000, 40), true, 'paused, every state is exact');
        clock.update(state(20, true, { rate: 2 }), 10000, 0);
        assert.equal(clock.time(11000), 22, 'rate');
        assert.equal(clock.update(state(22, true, { rate: 2, waiting: true }), 11000, 0), true);
        assert.equal(clock.time(15000), 22, 'stands while the host waits for data');
        assert.ok(!clock.running);
    });

    test('waiting for ICE gathering', async () => {
        const fakePC = (state) => {
            const pc = new EventTarget();
            pc.iceGatheringState = state;
            return pc;
        };
        assert.equal(await Pairing.gatherComplete(fakePC('complete'), 10), true);
        const gathering = fakePC('gathering'),
              done = Pairing.gatherComplete(gathering, 1000);
        gathering.iceGatheringState = 'complete';
        gathering.dispatchEvent(new Event('icegatheringstatechange'));
        assert.equal(await done, true);
        const lastCandidate = fakePC('gathering'),
              done2 = Pairing.gatherComplete(lastCandidate, 1000),
              event = new Event('icecandidate');
        event.candidate = null;
        lastCandidate.dispatchEvent(event);
        assert.equal(await done2, true, 'the null candidate ends gathering');
        assert.equal(await Pairing.gatherComplete(fakePC('gathering'), 20), false, 'the timeout');
    });

    test('the path a connection takes', () => {
        const stats = new Map([
            ['T', { id: 'T', type: 'transport', selectedCandidatePairId: 'P2' }],
            ['P1', { id: 'P1', type: 'candidate-pair', localCandidateId: 'L1', remoteCandidateId: 'R1', nominated: true, state: 'succeeded' }],
            ['P2', { id: 'P2', type: 'candidate-pair', localCandidateId: 'L2', remoteCandidateId: 'R1' }],
            ['L1', { id: 'L1', type: 'local-candidate', candidateType: 'host', protocol: 'udp', address: '192.168.1.2' }],
            ['L2', { id: 'L2', type: 'local-candidate', candidateType: 'relay', protocol: 'udp', address: '203.0.113.5' }],
            ['R1', { id: 'R1', type: 'remote-candidate', candidateType: 'srflx' }]
        ]);
        assert.deepStrictEqual(Pairing.selectedPath(stats), { local: 'relay', remote: 'srflx', protocol: 'udp', relayed: true, address: '203.0.113.5' });
        stats.delete('T');
        assert.deepStrictEqual(Pairing.selectedPath(stats), { local: 'host', remote: 'srflx', protocol: 'udp', relayed: false, address: '192.168.1.2' }, 'without a transport report: the nominated pair');
        assert.equal(Pairing.selectedPath(new Map()), null);
    });

    test('what a phone gets has no code', () => {
        const bundle = {
            bundle: 'hypervideo', id: '1',
            hypervideo: {
                meta: { name: 'Talk' }, clips: [],
                config: { layoutArea: { areaRight: [{ type: 'TimedContent', onClickContentItem: 'alert(1)' }], areaCompanion: [{ type: 'CustomHTML', html: '<b>x</b>', onClickContentItem: 'alert(2)' }] } },
                contents: [{ type: 'Annotation' }, { type: 'Annotation', 'frametrail:type': 'Overlay', body: { 'frametrail:type': 'quiz', 'frametrail:attributes': { question: 'Q' } } }],
                globalEvents: { onReady: 'alert(3)' },
                customCSS: '.x { color: red }'
            },
            annotations: { files: { 1: [] } }
        };
        const phone = Pairing.companionBundle(bundle);
        assert.deepStrictEqual(phone.hypervideo.contents, [], 'no overlay travels in the bundle, a quiz overlay neither (its question comes as overlayQuizzes)');
        assert.deepStrictEqual(phone.hypervideo.globalEvents, {});
        assert.equal(phone.hypervideo.config.layoutArea.areaRight[0].onClickContentItem, undefined);
        assert.equal(phone.hypervideo.config.layoutArea.areaCompanion[0].onClickContentItem, undefined);
        assert.equal(phone.hypervideo.config.layoutArea.areaCompanion[0].html, '<b>x</b>', 'authored HTML stays (the page\'s CSP keeps it from running anything)');
        assert.equal(phone.hypervideo.customCSS, '.x { color: red }');
        assert.equal(bundle.hypervideo.contents.length, 2, 'the bundle given is not changed');
    });

    test('readQuizzes: the questions that come with a bundle, as a phone reads them', () => {
        const digest = Quiz.digest({ creatorId: '1', created: 1700000000123, start: 12.5, end: 13, attributes: { question: 'Which way?', answers: [{ text: 'a', correct: true }] } });
        assert.deepStrictEqual(Pairing.readQuizzes([digest]), [digest], 'what FrameTrailQuiz.digest() makes is read as it is');
        assert.deepStrictEqual(Pairing.readQuizzes(undefined), [], 'an older player sends none');
        assert.deepStrictEqual(Pairing.readQuizzes({ 0: digest }), []);
        assert.deepStrictEqual(
            Pairing.readQuizzes([null, 'x', { key: 7, start: 1 }, { key: 'a', start: 'soon' }, { key: 'a', start: NaN }, { key: 'k'.repeat(201), start: 1 },
                { key: 'b', start: 3, question: 'q'.repeat(3000), questionType: 5, gradable: 'yes', answers: [{ correct: true }] }]),
            [{ key: 'b', start: 3, end: 3, question: 'q'.repeat(2000), questionType: '', gradable: false }],
            'what is no entry is left out, and an entry carries nothing but the known fields'
        );
        assert.equal(Pairing.readQuizzes(new Array(700).fill(digest)).length, 500);
        assert.deepStrictEqual(Pairing.RESULT_STATES, Quiz.RESULT_STATES.filter((state) => state !== 'open'), 'a results message knows every state but open');
    });

    test('readOverlayQuizzes: the quiz overlays that come with a bundle, as a phone reads them', () => {
        const copy = Quiz.phoneCopy({ creatorId: '1', created: 1700000000123, start: 12.5, end: 13, attributes: { question: 'Which way?', answers: [{ text: 'a', correct: true, action: 'pause' }, { text: 'b' }] } });
        assert.deepStrictEqual(Pairing.readOverlayQuizzes([copy]), [copy], 'what FrameTrailQuiz.phoneCopy() makes is read as it is');
        assert.deepStrictEqual(Pairing.readOverlayQuizzes(undefined), [], 'an older player sends none');
        assert.deepStrictEqual(Pairing.readOverlayQuizzes({ 0: copy }), []);
        assert.deepStrictEqual(
            Pairing.readOverlayQuizzes([null, 'x', { creatorId: 1, created: '5', start: 1 }, { creatorId: '1', created: 5, start: 1 }, { creatorId: '1', created: '5', start: 'soon' },
                { creatorId: 'k'.repeat(150), created: 'k'.repeat(60), start: 1 },
                { creatorId: '2', created: '9', start: 3, question: 'q'.repeat(3000), questionType: 5, ratingScale: 'many', onAnswered: { action: 'openUrl' },
                  answers: [{ text: 'a', correct: 'yes', action: 'jumpToHypervideo', actionTarget: '3', feedback: 'f' }, 'b', { text: 'c'.repeat(2500), correct: true }] }]),
            [{ creatorId: '2', created: '9', start: 3, end: 3, question: 'q'.repeat(2000), questionType: '', ratingScale: 5,
               answers: [{ text: 'a', correct: false }, { text: '', correct: false }, { text: 'c'.repeat(2000), correct: true }] }],
            'what is no entry is left out, and an entry carries nothing but text and numbers: no action, target or feedback'
        );
        assert.equal(Pairing.readOverlayQuizzes(new Array(700).fill(copy)).length, 500);
        assert.equal(Pairing.readOverlayQuizzes([Object.assign({}, copy, { answers: new Array(150).fill({ text: 'a' }) })])[0].answers.length, 100);
    });

});


describe('pairing broker (contract v1, scripts/pairing-broker.mjs)', () => {

    // A broker on a free port, with a clock the test moves.
    async function withBroker(options, run) {
        let now = 1000000;
        const broker = createBroker(Object.assign({ now: () => now, log: null }, options)),
              server = http.createServer(broker.handle);
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const base = 'http://127.0.0.1:' + server.address().port + '/';
        try {
            await run({ base, client: Pairing.brokerClient(base), advance: (ms) => { now += ms; }, broker });
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    }

    const room = Pairing.randomId(), hostKey = Pairing.randomId(), guest = Pairing.randomId();

    test('a handshake: room, offer, answer', () => withBroker({}, async ({ client }) => {
        await client.openRoom(room, hostKey);
        await client.openRoom(room, hostKey);
        assert.deepStrictEqual(await client.listOffers(room, hostKey, 0), { offers: [], cursor: 0 });
        const offer = Pairing.offerBlob('v=0 offer', 'iPhone');
        await client.postOffer(room, guest, offer);
        const listed = await client.listOffers(room, hostKey, 0);
        assert.deepStrictEqual(listed, { offers: [{ guest, cursor: 1, blob: offer }], cursor: 1 });
        assert.deepStrictEqual(await client.listOffers(room, hostKey, listed.cursor), { offers: [], cursor: 1 }, 'after the cursor: nothing new');
        assert.equal(await client.getAnswer(room, guest), null, 'no answer yet');
        await client.putAnswer(room, guest, hostKey, Pairing.answerBlob('v=0 answer'));
        assert.deepStrictEqual(await client.getAnswer(room, guest), { v: Pairing.PROTOCOL_VERSION, sdp: 'v=0 answer' });
        await client.closeRoom(room, hostKey);
        await assert.rejects(client.postOffer(room, guest, offer), { code: 'noRoom' });
        await assert.rejects(client.listOffers(room, hostKey, 0), { code: 'noRoom' });
        await assert.rejects(client.getAnswer(room, guest), { code: 'noRoom' }, 'a phone waiting for an answer learns that the room is gone');
        await client.closeRoom(room, hostKey);
    }));

    test('the normal course answers no request with an error status (a browser would log it)', () => withBroker({}, async ({ base, client }) => {
        const statuses = [];
        const logged = Pairing.brokerClient(base, { fetch: (url, init) => fetch(url, init).then((response) => { statuses.push(init.method + ' ' + response.status); return response; }) });
        await logged.ice();
        await logged.openRoom(room, hostKey);
        await logged.listOffers(room, hostKey, 0);
        await logged.postOffer(room, guest, Pairing.offerBlob('v=0'));
        await logged.getAnswer(room, guest);
        await logged.putAnswer(room, guest, hostKey, Pairing.answerBlob('v=0'));
        await logged.getAnswer(room, guest);
        await logged.closeRoom(room, hostKey);
        await logged.closeRoom(room, hostKey);
        assert.deepStrictEqual(statuses, ['GET 200', 'PUT 204', 'GET 200', 'POST 204', 'GET 204', 'PUT 204', 'GET 200', 'DELETE 204', 'DELETE 204']);
    }));

    test('only the host of a room acts as its host', () => withBroker({}, async ({ base, client }) => {
        await client.openRoom(room, hostKey);
        const other = Pairing.randomId();
        await assert.rejects(client.openRoom(room, other), { code: 'forbidden' });
        await assert.rejects(client.listOffers(room, other, 0), { code: 'forbidden' });
        await assert.rejects(client.putAnswer(room, guest, other, Pairing.answerBlob('x')), { code: 'forbidden' });
        await assert.rejects(client.closeRoom(room, other), { code: 'forbidden' });
        const anonymous = await fetch(base + 'rooms/' + room + '/offers?after=0');
        assert.equal(anonymous.status, 401);
    }));

    test('limits: blob size, ids, rate', () => withBroker({ rateLimit: 30 }, async ({ base, client }) => {
        await client.openRoom(room, hostKey);
        await assert.rejects(client.postOffer(room, guest, { v: 1, sdp: 'x'.repeat(Pairing.MAX_BLOB) }), { code: 'tooLarge' });
        assert.equal((await fetch(base + 'rooms/short/offers/' + guest, { method: 'POST', body: '{}' })).status, 404, 'not an id: not part of the contract');
        let limited = null;
        for (let i = 0; i < 40 && !limited; i++) {
            const response = await fetch(base + 'rooms/' + room + '/answers/' + guest);
            if (response.status === 429) { limited = response; }
        }
        assert.ok(limited, 'rate limited');
        assert.ok(parseInt(limited.headers.get('retry-after'), 10) > 0);
    }));

    test('rooms and blobs expire', () => withBroker({}, async ({ client, advance }) => {
        await client.openRoom(room, hostKey);
        advance(100000);
        await client.listOffers(room, hostKey, 0);
        advance(100000);
        await client.postOffer(room, guest, Pairing.offerBlob('v=0'));
        assert.equal((await client.listOffers(room, hostKey, 0)).offers.length, 1, 'every call of the host renews the room');
        advance(61000);
        assert.deepStrictEqual((await client.listOffers(room, hostKey, 0)).offers, [], 'an offer lives 60 s');
        await client.putAnswer(room, guest, hostKey, Pairing.answerBlob('v=0'));
        advance(61000);
        await client.listOffers(room, hostKey, 0);
        assert.equal(await client.getAnswer(room, guest), null, 'so does an answer');
        advance(121000);
        await assert.rejects(client.postOffer(room, guest, Pairing.offerBlob('v=0')), { code: 'noRoom' }, 'a room lives 120 s after the host\'s last call');
    }));

    test('CORS: any origin, preflight answered', () => withBroker({}, async ({ base }) => {
        const response = await fetch(base + 'rooms/' + room, { method: 'OPTIONS' });
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('access-control-allow-origin'), '*');
        assert.match(response.headers.get('access-control-allow-headers'), /Authorization/);
        assert.match(response.headers.get('access-control-allow-methods'), /DELETE/);
    }));

    test('GET /ice: none (LAN only), STUN, TURN with coturn REST credentials', async () => {
        await withBroker({}, async ({ base, client }) => {
            assert.deepStrictEqual(await (await fetch(base + 'ice')).json(), { iceServers: [] });
            assert.deepStrictEqual(await client.ice(), []);
        });
        assert.deepStrictEqual(await Pairing.brokerClient('http://broker/', { fetch: async () => new Response('', { status: 404 }) }).ice(), [], 'a broker that answers 404: LAN only as well');
        await withBroker({ stun: ['stun:stun.example.org:3478'], turn: ['turn:turn.example.org:3478'], turnSecret: 's3cret', turnTTL: 600 }, async ({ client }) => {
            const servers = await client.ice();
            assert.deepStrictEqual(servers[0], { urls: ['stun:stun.example.org:3478'] });
            assert.deepStrictEqual(servers[1].urls, ['turn:turn.example.org:3478']);
            const [expiry] = servers[1].username.split(':');
            assert.equal(parseInt(expiry, 10), 1000 + 600, 'expiry: now + ttl, in seconds');
            assert.equal(servers[1].credential, crypto.createHmac('sha1', 's3cret').update(servers[1].username).digest('base64'));
        });
    });

    test('pollAnswer waits for the answer, or gives up', () => withBroker({}, async ({ client }) => {
        await client.openRoom(room, hostKey);
        setTimeout(() => { client.putAnswer(room, guest, hostKey, Pairing.answerBlob('late')); }, 60);
        assert.deepStrictEqual(await Pairing.pollAnswer(client, room, guest, { interval: 20, timeout: 2000 }), { v: Pairing.PROTOCOL_VERSION, sdp: 'late' });
        await assert.rejects(Pairing.pollAnswer(client, room, Pairing.randomId(), { interval: 10, timeout: 50 }), { code: 'timeout' });
        const controller = new AbortController();
        setTimeout(() => controller.abort(), 30);
        await assert.rejects(Pairing.pollAnswer(client, room, Pairing.randomId(), { interval: 10, timeout: 5000, signal: controller.signal }), { code: 'aborted' });
    }));

    test('no broker there', async () => {
        await assert.rejects(Pairing.brokerClient('http://127.0.0.1:9/').ice(), { code: 'network' });
    });

});


/* ---------------------------------------------------------------------- */
/*  Storage adapters (local folder, project file)                         */
/* ---------------------------------------------------------------------- */

// The adapters are browser classes without a module wrapper: they run here in
// a context of their own, against an in-memory stand-in for the File System
// Access API whose clock moves on with every write (versions are
// "lastModified:size").
function loadStorageAdapters() {
    const dir  = path.join(ROOT, 'src', '_shared', 'frametrail-core', 'storage');
    const code = ['StorageAdapter.js', 'StorageAdapterLocal.js', 'StorageAdapterHTMLFile.js']
        .map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n;\n')
        + '\n;this.StorageAdapterLocal = StorageAdapterLocal; this.StorageAdapterHTMLFile = StorageAdapterHTMLFile;';
    const context = vm.createContext({ window: {}, console, File, Blob, TextDecoder, TextEncoder, URL, setTimeout, clearTimeout, FrameTrailHTMLFormat: HTMLFormat });
    vm.runInContext(code, context);
    return context;
}

let fakeClock = 1700000000000;
const notFound = () => Object.assign(new Error('not found'), { name: 'NotFoundError' });

class FakeFileHandle {
    constructor(name, store) { this.kind = 'file'; this.name = name; this.store = store || { data: '', mtime: ++fakeClock }; }
    async getFile() {
        if (this.store.deleted) { throw notFound(); }
        return new File([this.store.data], this.name, { lastModified: this.store.mtime });
    }
    async createWritable() {
        const chunks = [], store = this.store;
        return {
            async write(data) { chunks.push(typeof data === 'string' ? data : await new Blob([data]).text()); },
            async truncate() {}, async seek() {}, async abort() {},
            async close() { store.data = chunks.join(''); store.mtime = ++fakeClock; store.deleted = false; }
        };
    }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
    async isSameEntry(other) { return other.store === this.store; }
}

class FakeDirectoryHandle {
    constructor(name) { this.kind = 'directory'; this.name = name; this.children = new Map(); }
    async getDirectoryHandle(name, options) {
        let child = this.children.get(name);
        if (!child || child.kind !== 'directory') {
            if (!(options && options.create)) { throw notFound(); }
            child = new FakeDirectoryHandle(name);
            this.children.set(name, child);
        }
        return child;
    }
    async getFileHandle(name, options) {
        let child = this.children.get(name);
        if (!child || child.kind !== 'file') {
            if (!(options && options.create)) { throw notFound(); }
            child = new FakeFileHandle(name);
            this.children.set(name, child);
        }
        return child;
    }
    async removeEntry(name) { if (!this.children.delete(name)) { throw notFound(); } }
    async *entries() { for (const entry of this.children) { yield entry; } }
    async *values() { for (const value of this.children.values()) { yield value; } }
    async *keys() { for (const key of this.children.keys()) { yield key; } }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
}

// Another program writing or deleting a file of the folder.
async function writeOutside(root, rel, text) {
    const parts = rel.split('/'), name = parts.pop();
    let dir = root;
    for (const part of parts) { dir = await dir.getDirectoryHandle(part, { create: true }); }
    const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await writable.write(text);
    await writable.close();
}
async function removeOutside(root, rel) {
    const parts = rel.split('/'), name = parts.pop();
    let dir = root;
    for (const part of parts) { dir = await dir.getDirectoryHandle(part); }
    await dir.removeEntry(name, { recursive: true });
}

describe('storage adapters: changes made elsewhere', () => {

    const { StorageAdapterLocal, StorageAdapterHTMLFile } = loadStorageAdapters();
    const hypervideo = 'hypervideos/1/hypervideo.json';

    async function localFolder() {
        const root = new FakeDirectoryHandle('folder'), adapter = new StorageAdapterLocal();
        await adapter.init(root);
        await adapter.createDirectory('hypervideos/1');
        await adapter.writeJSON(hypervideo, { meta: { name: 'One' } });
        await adapter.readJSON(hypervideo);
        return { root, adapter };
    }

    test('local folder: an own write is unchanged, another program\'s is not', async () => {
        const { root, adapter } = await localFolder();
        assert.equal(await adapter.isUnchanged(hypervideo), true);
        await adapter.writeJSON(hypervideo, { meta: { name: 'Two' } });
        assert.equal(await adapter.isUnchanged(hypervideo), true, 'own write');
        await writeOutside(root, hypervideo, JSON.stringify({ meta: { name: 'Elsewhere' } }));
        assert.equal(await adapter.isUnchanged(hypervideo), false, 'another program');
    });

    test('local folder: a file seen and then deleted elsewhere is not unchanged (no orphan is written)', async () => {
        const { root, adapter } = await localFolder();
        await removeOutside(root, 'hypervideos/1');
        assert.equal(await adapter.isUnchanged(hypervideo), false);
    });

    test('local folder: the adapter\'s own deletes forget what it had seen', async () => {
        const { adapter } = await localFolder();
        await adapter.deleteFile(hypervideo);
        assert.equal(await adapter.isUnchanged(hypervideo), true, 'deleteFile');
        await adapter.writeJSON(hypervideo, { meta: { name: 'Again' } });
        await adapter.deleteDirectory('hypervideos/1');
        assert.equal(await adapter.isUnchanged(hypervideo), true, 'deleteDirectory');
    });

    async function projectFile() {
        const handle = new FakeFileHandle('project.html');
        const files  = HTMLFormat.emptyProject(),
              entry  = (name) => ({ name, description: name + "'s annotations", created: 1, lastchanged: 1, hidden: false, owner: name, ownerId: name });
        files['hypervideos/_index.json'] = { 'hypervideo-increment': 1, hypervideos: { 1: './1' } };
        files[hypervideo] = readDataFolder(path.join(FIXTURES, 'data', 'all-types'))[hypervideo];
        files['hypervideos/1/annotations/_index.json'] = { mainAnnotation: 'one', annotationfiles: { one: entry('one'), two: entry('two') } };
        files['hypervideos/1/annotations/one.json'] = [];
        files['hypervideos/1/annotations/two.json'] = [];
        await new StorageAdapterHTMLFile().init(handle, { files, library: { css: '', js: '' }, datapath: './', title: 'Test' });
        const open = async () => { const adapter = new StorageAdapterHTMLFile(); await adapter.init(handle); return adapter; };
        return { handle, one: await open(), two: await open() };
    }

    test('project file: another tab writing another path is no conflict; the same path is', async () => {
        const { one, two } = await projectFile();
        await one.readJSON(hypervideo);
        await one.readJSON('hypervideos/1/annotations/one.json');
        await two.writeJSON('hypervideos/1/annotations/two.json', [{ by: 'two' }]);
        assert.equal(await one.isUnchanged(hypervideo), true, 'another path');
        const changed = clone(await two.readJSON(hypervideo));
        changed.meta.name = 'Two';
        await two.writeJSON(hypervideo, changed);
        assert.equal(await one.isUnchanged(hypervideo), false, 'the same path');
    });

    test('project file: two tabs writing at the same moment both end up in the file', async () => {
        const { handle, one, two } = await projectFile();
        await Promise.all([
            one.writeJSON('hypervideos/1/annotations/one.json', [{ by: 'one' }]),
            two.writeJSON('hypervideos/1/annotations/two.json', [{ by: 'two' }])
        ]);
        const files = HTMLFormat.readProject(handle.store.data).files;
        assert.deepStrictEqual(files['hypervideos/1/annotations/one.json'], [{ by: 'one' }]);
        assert.deepStrictEqual(files['hypervideos/1/annotations/two.json'], [{ by: 'two' }]);
    });

    test('project file: a path seen and then deleted in another tab is not unchanged', async () => {
        const { one, two } = await projectFile();
        await one.readJSON('hypervideos/1/annotations/two.json');
        await two.deleteFile('hypervideos/1/annotations/two.json');
        assert.equal(await one.isUnchanged('hypervideos/1/annotations/two.json'), false);
    });

});


/* ------------------------------------------------------------------ */
/*  Themes (src/_shared/styles/variables.css)                          */
/* ------------------------------------------------------------------ */

// What every built-in theme has to hold, so that content can be read in it: see "Themes" in CLAUDE.md
describe('themes', () => {

    const css   = fs.readFileSync(path.join(ROOT, 'src', '_shared', 'styles', 'variables.css'), 'utf8'),
          admin = fs.readFileSync(path.join(ROOT, 'src', 'player', 'modules', 'AdminSettingsDialog', 'module.js'), 'utf8');

    const parse = (value) => {
        const m = /^rgba?\(([^)]+)\)$/.exec(value.trim());
        assert.ok(m, 'a theme colour is written as rgb() or rgba(): ' + value);
        return m[1].split(',').map((n) => parseFloat(n)).slice(0, 3);
    };
    const linear    = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const luminance = (c) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
    const contrast  = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const oklch     = (c) => {
        const [r, g, b] = c.map(linear),
              l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
              m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
              s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        return { l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
                 c: Math.hypot(1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s) };
    };

    const colours = (body) => { const found = {}; body.replace(/--([a-z-]+)\s*:\s*(rgba?\([^)]+\))\s*;/g, (all, name, value) => { if (!(name in found)) { found[name] = value; } return all; }); return found; };
    const base    = colours(css.slice(0, css.indexOf('}'))),
          themes  = {}, lists = [], bodies = {};
    css.replace(/\.frametrail-body\[data-frametrail-theme="([a-z]+)"\] :is\(([^{]*?)\),\s*\.themeItem\[data-theme="\1"\]\s*\{([^}]*)\}/g, (all, name, list, body) => {
        themes[name] = Object.assign({}, base, colours(body), { own: colours(body) });
        lists.push(list.replace(/\s+/g, ' ').trim());
        bodies[name] = body;
        return all;
    });

    // The style properties a theme may set besides its colours (variables.css, "Style properties")
    const STYLE = ['label-font', 'label-transform', 'label-letter-spacing', 'glow', 'icon-glow', 'frame-color', 'panel-radius'];
    const declared = (body) => [...body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([a-z-]+)\s*:/g)].map((m) => m[1]);
    const styleSheets = (function list(dir) {
        return fs.readdirSync(dir).sort().flatMap((name) => {
            const file = path.join(dir, name);
            if (fs.statSync(file).isDirectory()) { return name.startsWith('_data') ? [] : list(file); }
            return name.endsWith('.css') ? [file] : [];
        });
    })(path.join(ROOT, 'src'));
    const names = Object.keys(themes);

    test('every theme is read, and every theme has a tile in the settings and in the setup wizard (and the other way round)', () => {
        assert.ok(names.length >= 44, names.length + ' themes found');
        const setup  = fs.readFileSync(path.join(ROOT, 'src', 'setup.html'), 'utf8'),
              listOf = (source) => { const m = /var THEMES = \[([^\]]+)\]/.exec(source); assert.ok(m, 'the list of themes'); return [...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]); },
              tiles  = listOf(admin);
        assert.deepStrictEqual(tiles, listOf(setup), 'the same themes in the same order');
        assert.equal(tiles[0], 'classic');
        assert.deepStrictEqual(tiles.slice(1).sort(), names.slice().sort());
    });

    test('the colours a theme derives are declared where the themes set theirs', () => {
        // a custom property that refers to another is worked out on the element that declares it: declared elsewhere, it takes another palette's colours
        const derived = /\.frametrail-body\[data-frametrail-theme\]:where\(:not\(\[data-frametrail-theme="classic"\]\)\) :is\(([^{]*?)\)\s*\{[^}]*--semi-transparent-fg-color/.exec(css);
        assert.ok(derived, 'the rule of the derived colours');
        const list = derived[1].replace(/\s+/g, ' ').trim();
        lists.forEach((own, i) => assert.equal(own, list, names[i]));
    });

    test('the interface can be read: the theme’s own colour on its ground, 4.5 or more', () => {
        const low = names.filter((name) => contrast(parse(themes[name]['primary-fg-color']), parse(themes[name]['primary-bg-color'])) < 4.5);
        assert.deepStrictEqual(low, []);
    });

    test('content can be read at length: every theme has a body text colour, 7 or more on its ground, with little colour', () => {
        const none   = names.filter((name) => !themes[name].own['text-color']),
              low    = names.filter((name) => themes[name].own['text-color'] && contrast(parse(themes[name]['text-color']), parse(themes[name]['primary-bg-color'])) < 7),
              strong = names.filter((name) => themes[name].own['text-color'] && oklch(parse(themes[name]['text-color'])).c > 0.05);
        assert.deepStrictEqual({ none, low, strong }, { none: [], low: [], strong: [] });
    });

    test('a theme sets only properties FrameTrail reads: its colours, the defaults it may change, and the style properties', () => {
        const known   = new Set(declared(css.slice(0, css.indexOf('}'))).concat(STYLE)),
              unknown = names.flatMap((name) => declared(bodies[name]).filter((property) => !known.has(property)).map((property) => name + ': --' + property));
        assert.deepStrictEqual(unknown, []);
    });

    test('a theme that sets no style property looks as before: none is declared for every theme, and where one is read without a fallback, no other rule is outweighed', () => {
        const baseBlock = declared(css.slice(0, css.indexOf('}')));
        assert.deepStrictEqual(baseBlock.filter((property) => STYLE.includes(property)), [], 'the base block declares no style property');
        // Read without a fallback, an unset property makes the declaration act as `unset`. That is today's look only
        // where nothing else would decide, so such a declaration stands in a rule of no specificity (:where()).
        const pattern = new RegExp('var\\(\\s*--(' + STYLE.join('|') + ')\\s*\\)', 'g'), wrong = [];
        let uses = 0;
        styleSheets.forEach((file) => {
            const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
            for (const m of text.matchAll(pattern)) {
                uses++;
                const open = text.lastIndexOf('{', m.index), selector = text.slice(text.lastIndexOf('}', open) + 1, open).trim();
                if (!selector.startsWith(':where(')) { wrong.push(path.relative(ROOT, file) + ': ' + m[0] + ' in ' + selector.replace(/\s+/g, ' ')); }
            }
        });
        assert.ok(uses > 0, 'the style properties are read');
        assert.deepStrictEqual(wrong, []);
    });

    test('grounds are calm: little chroma, and dark or light enough for text', () => {
        const strong = [], middle = [];
        names.forEach((name) => {
            const ground = oklch(parse(themes[name]['primary-bg-color'])), dark = oklch(parse(themes[name]['primary-fg-color'])).l > ground.l;
            if (ground.c > (dark ? 0.085 : 0.06) + 0.002) { strong.push(name); }
            if (dark ? ground.l > 0.365 : ground.l < 0.835) { middle.push(name); }
        });
        assert.deepStrictEqual({ strong, middle }, { strong: [], middle: [] });
    });

});


/* ---------------------------------------------------------------------- */
/*  Markup                                                                */
/* ---------------------------------------------------------------------- */

describe('FrameTrailMarkup', () => {

    test('text and attributes are escaped for where they go', () => {
        assert.equal(Markup.escapeText('a < b & "c" > d'), 'a &lt; b &amp; "c" &gt; d');
        assert.equal(Markup.escapeAttribute('"><img src=x onerror=1> \''), '&quot;&gt;&lt;img src=x onerror=1&gt; &#39;');
        assert.equal(Markup.escapeText(null), '');
        assert.equal(Markup.escapeText(5), '5');
    });

    test('class names that could leave the attribute are dropped', () => {
        assert.equal(Markup.classTokens(['person', 'a"b', 'x y', '<i>', 'tag-2', 'ünï', '', null]), 'person tag-2 ünï');
        assert.equal(Markup.classTokens('one  two "three'), 'one two');
    });

    test('safeURL lets http(s) and relative addresses pass, and what is listed', () => {
        assert.equal(Markup.safeURL('https://example.org/a?b=1'), 'https://example.org/a?b=1');
        assert.equal(Markup.safeURL('  //example.org/a '), '//example.org/a');
        assert.equal(Markup.safeURL('1_2_file.mp4'), '1_2_file.mp4');
        assert.equal(Markup.safeURL('1_2_file.mp4', { relative: false }), '');
        assert.equal(Markup.safeURL('javascript:alert(1)'), '');
        assert.equal(Markup.safeURL('JaVa\tScRiPt:alert(1)'), '');
        assert.equal(Markup.safeURL(' \njavascript://%0aalert(1)'), '');
        assert.equal(Markup.safeURL('data:text/html,<script>1</script>'), '');
        assert.equal(Markup.safeURL('data:image/png;base64,AAAA'), '');
        assert.equal(Markup.safeURL('data:image/png;base64,AAAA', { schemes: ['http', 'https', 'data:image'] }), 'data:image/png;base64,AAAA');
        assert.equal(Markup.safeURL('data:text/html;base64,AAAA', { schemes: ['http', 'https', 'data:image'] }), '');
        assert.equal(Markup.safeURL('blob:https://example.org/1'), '');
        assert.equal(Markup.safeURL('blob:https://example.org/1', { schemes: ['http', 'https', 'blob'] }), 'blob:https://example.org/1');
        assert.equal(Markup.safeURL('mailto:a@example.org', { schemes: ['mailto'] }), 'mailto:a@example.org');
        assert.equal(Markup.safeURL(null), '');
    });

    test('media load from the web, blobs, files and picture data; links lead to the web, mail and phones', () => {
        ['https://x.org/a.mp4', 'http://x.org/a.png', 'blob:https://x.org/1', 'file:///Users/x/_data/resources/a.mp4', 'data:image/png;base64,AAAA', 'resources/a.mp4']
            .forEach((url) => assert.equal(Markup.mediaURL(url), url, url));
        ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'about:blank'].forEach((url) => assert.equal(Markup.mediaURL(url), '', url));
        ['https://x.org/', 'mailto:a@x.org', 'tel:+4930123', '#hypervideo=1', 'page.html'].forEach((url) => assert.equal(Markup.linkURL(url), url, url));
        ['javascript:alert(1)', ' JaVa\tScRiPt:alert(1)', 'data:text/html,x', 'blob:https://x.org/1', 'file:///etc/passwd'].forEach((url) => assert.equal(Markup.linkURL(url), '', url));
    });

    test('isScriptURL names what would run script when followed', () => {
        ['javascript:1', ' Java Script:1', 'vbscript:x', 'data:text/html,x', 'data:application/xhtml+xml,x'].forEach((url) => assert.equal(Markup.isScriptURL(url), true, url));
        ['https://example.org', 'file.mp4', 'data:image/gif;base64,AA', 'mailto:a@example.org', '#javascript:1', 'a/javascript:1'].forEach((url) => assert.equal(Markup.isScriptURL(url), false, url));
    });

    test('a URL in CSS cannot end its string, its value or its attribute', () => {
        const css = Markup.cssURL('https://example.org/a b\'c"d(e)f\\g\n<h>');
        assert.equal(css, "url('https://example.org/a%20b%27c%22d%28e%29f%5Cg%0A%3Ch%3E')");
        assert.equal(Markup.cssURL(''), 'none');
        // In a style attribute the HTML parser decodes character references before CSS sees the value: "&#39;" would
        // end the string. An "&" is written as a CSS escape, which CSS reads back as "&" (the URL keeps its query).
        const query = Markup.cssURL("https://example.org/a?b=1&c=2&#39;)");
        assert.ok(query.indexOf('&') < 0, query);
        assert.equal(query, "url('https://example.org/a?b=1\\26 c=2\\26 #39;%29')");
    });

    test('a theme colour is drawn with the theme\'s custom property, other colours as they are', () => {
        assert.deepStrictEqual(Object.keys(Markup.THEME_COLORS), ['theme:accent', 'theme:background', 'theme:text']);
        assert.equal(Markup.cssColor('theme:accent'), 'var(--accent-color)');
        assert.equal(Markup.cssColor('theme:onAccent'), '', 'text on the theme\'s colour is in its background colour: no name of its own');
        assert.equal(Markup.cssColor('theme:background'), 'var(--primary-bg-color)');
        assert.equal(Markup.cssColor('theme:text'), 'var(--text-color)');
        assert.equal(Markup.cssColor('#0096ff'), '#0096ff');
        assert.equal(Markup.cssColor('rgba(0, 0, 0, .5)'), 'rgba(0, 0, 0, .5)');
        assert.equal(Markup.cssColor('theme:primary'), '', 'a theme colour that does not exist');
        assert.equal(Markup.cssColor('theme:toString'), '', 'not a property of every object');
        assert.equal(Markup.cssColor(undefined), '');
        assert.equal(Markup.cssColor(5), '');
        assert.ok(Markup.isThemeColor('theme:text'));
        assert.ok(!Markup.isThemeColor('theme:constructor'));
        assert.ok(!Markup.isThemeColor('#ffffff'));
        // The theme's colour and its text are read on its background, the background with its text
        assert.equal(Markup.themePartner('theme:accent'), 'theme:background');
        assert.equal(Markup.themePartner('theme:text'), 'theme:background');
        assert.equal(Markup.themePartner('theme:background'), 'theme:text');
        assert.equal(Markup.themePartner('#ffffff'), null);
        // Every property they name is declared by the themes (variables.css)
        const css = fs.readFileSync(path.join(ROOT, 'src', '_shared', 'styles', 'variables.css'), 'utf8');
        for (const name of Object.keys(Markup.THEME_COLORS)) {
            const property = Markup.cssColor(name).replace(/^var\((--[a-z-]+)\)$/, '$1');
            assert.ok(new RegExp('\\s' + property + ':').test(css), property);
        }
    });

    test('colorValue: a colour as cssColor writes it, a theme colour as its custom property', () => {
        assert.equal(Markup.colorValue(' #cf3239 '), '#cf3239');
        assert.equal(Markup.colorValue('theme:accent'), 'var(--accent-color)');
        assert.equal(Markup.colorValue('theme:sparkle'), '');
        assert.equal(Markup.colorValue(5), '');
        assert.equal(Markup.colorValue(''), '');
    });

    test('lint knows the theme colours FrameTrailMarkup draws', () => {
        const item = (attributes) => ({ created: '2026-01-01T00:00:00.000Z', target: { selector: { value: 't=1,2' } },
                                        body: { 'frametrail:type': 'hotspot', 'frametrail:attributes': attributes } });
        for (const name of Object.keys(Markup.THEME_COLORS)) {
            assert.deepStrictEqual(Lint.run({ overlays: [item({ color: name })] }, { rules: ['theme-color-unknown'] }).findings, [], name);
        }
        assert.equal(Lint.run({ overlays: [item({ color: 'theme:primary' })] }, { rules: ['theme-color-unknown'] }).findings.length, 1);
    });

    test('formatted text is not active', () => {
        const html = '<h2 style="color: #fff; font-size: 20px">Title</h2><p class="a">Text with <strong>bold</strong>, <a href="https://example.org" target="_blank">a link</a>, <a href="page.html#x">another</a><br>and a picture <img src="x.png" alt="x">.</p><ul><li data-list="bullet">one</li></ul><table><tr><td>1</td></tr></table>';
        assert.deepStrictEqual(Markup.activeHTML(html), []);
        assert.deepStrictEqual(Markup.activeHTML('1 < 2 and 3 > 2 & so on'), []);
        assert.deepStrictEqual(Markup.activeHTML(''), []);
    });

    test('every kind of active markup is found', () => {
        const kinds = (html) => Markup.activeHTML(html).map((entry) => entry.kind).sort();
        assert.deepStrictEqual(kinds('<script>alert(1)</script>'), ['script']);
        assert.deepStrictEqual(kinds('<SCRIPT SRC=//x.example/a.js></SCRIPT>'), ['script']);
        assert.deepStrictEqual(kinds('<img src=x onerror=alert(1)>'), ['handler']);
        assert.deepStrictEqual(kinds('<p OnClick="x()">a</p>'), ['handler']);
        assert.deepStrictEqual(kinds('<a href="java&#x09;script:alert(1)">x</a>'), ['scriptURL']);
        assert.deepStrictEqual(kinds('<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>'), ['scriptURL']);
        assert.deepStrictEqual(kinds('<iframe src="https://example.org"></iframe>'), ['embed']);
        assert.deepStrictEqual(kinds('<object data="x.swf"></object><embed src="x">'), ['embed', 'embed']);
        assert.deepStrictEqual(kinds('<form action="https://example.org"><input name="a"><button>Go</button></form>'), ['form', 'form', 'form']);
        assert.deepStrictEqual(kinds('<style>body { display: none }</style>'), ['style']);
        assert.deepStrictEqual(kinds('<p style="background: url(https://example.org/x.png)">a</p>'), ['style']);
        assert.deepStrictEqual(kinds('<meta http-equiv="refresh" content="0;url=https://example.org"><base href="//x/"><link rel="stylesheet" href="x.css">'), ['head', 'head', 'head']);
        assert.deepStrictEqual(kinds('<svg><circle r="1"/></svg>'), ['unknown', 'unknown']);
        assert.deepStrictEqual(kinds('<my-widget></my-widget>'), ['unknown']);
        // a tag that is never closed is still seen
        assert.deepStrictEqual(kinds('text <img src=x onerror=alert(1) '), ['handler']);
        // text in a raw text element is not markup
        assert.deepStrictEqual(kinds('<textarea><script>1</script></textarea>'), ['form']);
    });

    test('markup a browser reads otherwise than it looks is still found', () => {
        // Each of these makes a live element or a script link in a browser (checked in Chrome).
        [
            '<p>Text</p><!--><img src=x onerror=alert(1)>',
            '<p>Text</p><!--->x<img src=x onerror=alert(1)>',
            '<p>Text</p><!-- --!><img src=x onerror=alert(1)>',
            '<img src=x title=\u00a0" onerror=alert(1) ">',
            '<img src=x title=\u000b" onerror=alert(1) ">',
            '<b x=a`c=" ><img src=x onerror=alert(1)> ">',
            '<a href="javascript&colon;alert(1)">x</a>',
            '<a href="java&Tab;script:alert(1)">x</a>',
            '<a href="jav&#x0A;ascript:alert(1)">x</a>',
            '<a href="javascript&unknownentity;alert(1)">x</a>'
        ].forEach((html) => assert.notDeepStrictEqual(Markup.activeHTML(html), [], html));
        // What a browser reads as text stays text
        assert.deepStrictEqual(Markup.activeHTML('<p title="a > b">x</p><!-- <img src=x onerror=alert(1)> -->'), []);
        assert.deepStrictEqual(Markup.activeHTML('<a href="https://example.org/?a=1&amp;b=2&c=3">x</a>'), []);
        // Comments end where a browser ends them
        assert.deepStrictEqual(Markup.tokens('<!-->a').map((t) => t.type), ['comment', 'text']);
        assert.deepStrictEqual(Markup.tokens('<!--->a').map((t) => t.type), ['comment', 'text']);
        assert.deepStrictEqual(Markup.tokens('<!-- x --!>a').map((t) => t.type), ['comment', 'text']);
        // Attributes as a browser splits them
        assert.deepStrictEqual(Markup.tokens('<b x=a`c=" y>t</b>')[0].attributes, { x: 'a`c="', y: '' });
        assert.deepStrictEqual(Markup.tokens('<i title=\u00a0"x">')[0].attributes, { title: '\u00a0"x"' });
    });

    test('formatted text is built anew: paragraphs, lists and inline formatting, nothing else', () => {
        assert.equal(Markup.sanitizeFormatted('<p><b>DNA</b> is <i>a</i> molecule<sup>[1]</sup>.</p><ul><li>one</li></ul>'),
            '<p><b>DNA</b> is <i>a</i> molecule<sup>[1]</sup>.</p><ul><li>one</li></ul>');
        assert.equal(Markup.sanitizeFormatted('<p class="x" style="color:red" onclick="a()">Text</p>'), '<p>Text</p>');
        [
            '<p>Text</p><!--><img src=x onerror=alert(1)>',
            '<p>Text</p><!-- --!><img src=x onerror=alert(1)>',
            '<img src=x title=\u00a0" onerror=alert(1) ">',
            '<b x=a`c=" ><img src=x onerror=alert(1)> ">',
            '<svg><style><img src=x onerror=alert(1)></style></svg>',
            '<a href="javascript&colon;alert(1)">x</a>',
            '<script>alert(1)</script><iframe src="https://evil.example"></iframe>'
        ].forEach((html) => {
            const clean = Markup.sanitizeFormatted(html);
            assert.deepStrictEqual(Markup.activeHTML(clean), [], html + ' → ' + clean);
            assert.ok(!/<(img|svg|script|iframe|style)\b|onerror|javascript/i.test(clean), html + ' → ' + clean);
        });
    });

    test('a line of HTML is cleaned by building it anew', () => {
        assert.equal(
            Markup.sanitizeInline('Photo by <a href="https://example.org/u?a=1&amp;b=2" onclick="x()" style="x">Ada</a>, <b>CC BY</b>'),
            'Photo by <a href="https://example.org/u?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Ada</a>, <b>CC BY</b>'
        );
        assert.equal(Markup.sanitizeInline('<a href="javascript:alert(1)">x</a>'), '<a>x</a>');
        assert.equal(Markup.sanitizeInline('a<script>alert(1)</script>b<style>p{}</style>c'), 'abc');
        assert.equal(Markup.sanitizeInline('<img src=x onerror=alert(1)>1 < 2 &amp; 3 &lt; 4'), '1 &lt; 2 &amp; 3 &lt; 4');
        assert.equal(Markup.sanitizeInline('<b>bold <i>both</b> rest'), '<b>bold <i>both</i></b> rest');
        assert.equal(Markup.sanitizeInline('<div><p>block</p></div><iframe src="x"></iframe>'), 'block');
        assert.deepStrictEqual(Markup.activeHTML(Markup.sanitizeInline('<a href=" javascript:1" onmouseover=1>x</a><svg onload=1><form><input>')), []);
    });

});


/* ---------------------------------------------------------------------- */
/*  Import                                                                */
/* ---------------------------------------------------------------------- */

describe('FrameTrailImport', () => {

    const IMPORT_FIXTURES = path.join(FIXTURES, 'import'),
          PAGE     = fs.readFileSync(path.join(IMPORT_FIXTURES, 'page-pieces.html'), 'utf8'),
          MANIFEST = fs.readFileSync(path.join(IMPORT_FIXTURES, 'manifest.json'), 'utf8'),
          VTT      = fs.readFileSync(path.join(IMPORT_FIXTURES, 'transcript.vtt'), 'utf8'),
          PAGE_URL = 'https://tv.example.org/media/EX-0001',
          API_URL  = 'https://tv.example.org/api/v1/media/EX-0001',
          VTT_URL  = API_URL + '/transcript.vtt';

    const valid = (bundle) => assert.deepStrictEqual(validator.validate(bundle.bundle + '-bundle.schema.json', bundle), []);

    // The files of a fixture data folder as a map of paths to text.
    function folderTexts(name, prefix = '') {
        const dir = path.join(FIXTURES, 'data', name), files = {};
        (function walk(rel) {
            fs.readdirSync(path.join(dir, rel)).forEach((entry) => {
                const file = rel ? rel + '/' + entry : entry;
                if (fs.statSync(path.join(dir, file)).isDirectory()) { walk(file); }
                else { files[prefix + file] = fs.readFileSync(path.join(dir, file), 'utf8'); }
            });
        })('');
        return files;
    }

    // A fetcher over a map of addresses, which notes what it was asked.
    function fakeFetcher(answers) {
        const log = [];
        const fetcher = (url, options) => {
            log.push(url + ' ' + options.accept);
            const answer = answers[url];
            if (answer === undefined) { return Promise.resolve({ status: 404, url, contentType: 'text/html', text: 'Not found' }); }
            if (answer instanceof Error) { return Promise.reject(answer); }
            return Promise.resolve({ status: 200, url, contentType: '', text: answer });
        };
        fetcher.log = log;
        return fetcher;
    }

    const parliament = () => fakeFetcher({ [PAGE_URL]: PAGE, [API_URL]: MANIFEST, [VTT_URL]: VTT });

    test('a bundle, a page in the portable format and the exports before it are recognised', () => {
        const folder = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' });
        const json = Import.fromText('﻿' + JSON.stringify(folder));
        assert.equal(json.kind, 'bundle');
        assert.deepStrictEqual(json.bundle, folder);

        const page = Import.fromText(HTMLFormat.write(folder.hypervideos['1'], { datapath: 'https://example.org/_data/', library: HTMLFormat.cdnLibrary('2.0.0') }));
        assert.equal(page.kind, 'html');
        assert.equal(page.datapath, 'https://example.org/_data/');
        assert.deepStrictEqual(page.bundle.hypervideo, folder.hypervideos['1'].hypervideo);

        const legacy = Import.fromText(fs.readFileSync(path.join(FIXTURES, 'html', 'legacy-export.html'), 'utf8'));
        assert.equal(legacy.kind, 'legacy');
        valid(legacy.bundle);

        const old = Import.fromText(fs.readFileSync(path.join(FIXTURES, 'html', 'legacy-hypervideo.json'), 'utf8'));
        assert.equal(old.kind, 'hypervideo');
        valid(old.bundle);
        assert.equal('dataPath' in old.bundle.hypervideo, false);

        assert.equal(Import.fromText(fs.readFileSync(path.join(FIXTURES, 'data', 'all-types', 'hypervideos', '_index.json'), 'utf8')).kind, 'index');
        assert.equal(Import.fromText('{"some":"json"}').kind, null);
        assert.equal(Import.fromText('just text').kind, null);
        assert.throws(() => Import.fromText('{ not json'), (error) => error.reason === 'invalidJSON');
    });

    test('several hypervideo blocks of one page become one project', () => {
        const folder = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'hypervideo', id: '1' }),
              second = clone(folder);
        second.hypervideo.meta.name = 'Second';
        const block = (bundle) => '<script type="application/ld+json" data-frametrail="hypervideo" data-frametrail-format="1">' + HTMLFormat.blockJSON(bundle) + '</script>';
        const found = Import.fromText('<!DOCTYPE html><html><body>' + block(folder) + block(second) + '</body></html>');
        assert.equal(found.kind, 'html');
        assert.equal(found.blocks, 2);
        assert.equal(found.bundle.bundle, 'project');
        assert.deepStrictEqual(Object.keys(found.bundle.hypervideos), ['1', '2']);
        assert.equal(found.bundle.hypervideos['2'].hypervideo.meta.name, 'Second');
        assert.deepStrictEqual(Object.keys(found.bundle.resources.resources), Object.keys(folder.resources));
        valid(found.bundle);
    });

    test('the pieces of a hypervideo are found in a page without running it', () => {
        const pieces = Import.readPieces(PAGE, PAGE_URL);
        assert.equal(pieces.base, PAGE_URL);
        assert.equal(pieces.annotations.length, 3);
        assert.equal(pieces.annotations[0].body['frametrail:name'], 'Ada Example');
        assert.deepStrictEqual(pieces.video, {
            src: 'https://cdn.example.org/EX-0001_720.mp4', duration: 328, name: 'Speech on the budget',
            description: 'A speech in the example parliament.', thumb: 'https://tv.example.org/img/EX-0001.jpg'
        });
        // a page read from a file says where it is from
        assert.equal(Import.readPieces(PAGE).base, PAGE_URL);
        assert.deepStrictEqual(Import.links(PAGE), [{ url: API_URL, kind: 'alternate', type: 'application/json' }]);
        // the page as a whole is none of FrameTrail's formats
        assert.equal(Import.fromText(PAGE, { url: PAGE_URL }).kind, 'page');
    });

    test('scripts that only look like data are passed over, and no more than a few are tried', () => {
        const junk = '<script>var a = [{ target: 1, "body": x }]; var b = [{"target": "t", "body": "b", }]; var c = [ {"n": 1} ];</script>';
        assert.deepStrictEqual(Import.readPieces('<html><head><title>T</title></head><body>' + junk + '</body></html>').annotations, []);
        const many = '<script>' + '[{"target": broken ]'.repeat(Import.LIMITS.candidates + 5) + ' x = [{"target":"https://example.org/v.mp4#t=1,2","body":{"type":"TextualBody","value":"late"}}];</script>';
        assert.deepStrictEqual(Import.readPieces(many).annotations, []);
        // the video: a file the page declares, not the address of a player
        const og = (type, url) => '<meta property="og:video" content="' + url + '"><meta property="og:video:type" content="' + type + '">';
        assert.equal(Import.readPieces(og('text/html', 'https://www.youtube.com/embed/x'), 'https://example.org/').video, null);
        assert.equal(Import.readPieces(og('video/mp4', '/files/a'), 'https://example.org/p/').video.src, 'https://example.org/files/a');
        assert.equal(Import.readPieces('<video poster="p.jpg"><source src="a.webm" type="video/webm"><track src="en.vtt" srclang="en"></video>', 'https://example.org/p/').video.src, 'https://example.org/p/a.webm');
        assert.deepStrictEqual(Import.readPieces('<video src="a.mp4"><track kind="subtitles" src="de.vtt" srclang="de"><track kind="chapters" src="c.vtt"></video>', 'https://example.org/').tracks, [{ url: 'https://example.org/de.vtt', language: 'de' }]);
    });

    test('an annotation from elsewhere is completed to one a file can hold', () => {
        const pieces  = Import.readPieces(PAGE, PAGE_URL),
              context = { creator: { id: 'guest_x', nickname: 'x' }, created: NOW, source: 'https://cdn.example.org/v.mp4', duration: 328 },
              done    = Import.completeAnnotation(pieces.annotations[0], context);
        assert.deepStrictEqual(validator.validate('annotation-file.schema.json', [done]), []);
        assert.equal(done.target.type, 'Video');
        assert.deepStrictEqual(done.target.selector, { conformsTo: 'http://www.w3.org/TR/media-frags/', type: 'FragmentSelector', value: 't=32.32,57.92' });
        assert.equal(done.target.source, context.source);
        assert.deepStrictEqual(done.creator, { nickname: 'x', type: 'Person', id: 'guest_x' });
        assert.equal(done.created, new Date(NOW).toISOString());
        assert.deepStrictEqual(done['frametrail:tags'], ['person', 'memberOfParliament']);
        assert.equal(done.body['frametrail:resourceId'], 'Q1');
        // the page's own object is not changed
        assert.equal(pieces.annotations[0].target.type, 'video');
        // no time in the video: no annotation of it
        assert.equal(Import.completeAnnotation(pieces.annotations[2], context), null);
        // times in other forms
        const at = (target) => Import.completeAnnotation({ target, body: { type: 'TextualBody', value: 'x' } }, context).target.selector.value;
        assert.equal(at('https://example.org/canvas#t=10,20'), 't=10,20');
        assert.equal(at('https://example.org/canvas#xywh=1,2,3,4&t=00:01:05,00:01:10.5'), 't=65,70.5');
        assert.equal(at({ source: 'https://example.org/canvas', selector: { type: 'PointSelector', t: 12 } }), 't=12,17');
        assert.equal(at({ id: 'https://example.org/canvas#t=320' }), 't=320,325');
        assert.equal(at([{ source: 'x', selector: { type: 'FragmentSelector', value: 't=npt:400,500' } }]), 't=328,328');
    });

    test('an annotation in no FrameTrail format becomes a text annotation, its text escaped', () => {
        const context = { creator: { id: 'guest_x', nickname: 'x' }, created: NOW, source: 'v.mp4' },
              done    = Import.completeAnnotation({
                  motivation: 'tagging', target: 'c#t=1,2',
                  body: [{ type: 'TextualBody', value: 'Ada <img src=x onerror=alert(1)>' },
                         { type: 'TextualBody', format: 'text/html', value: '<b onclick="x()">bold</b><script>alert(1)</script>' },
                         { id: 'http://www.wikidata.org/entity/Q1', type: 'SpecificResource', label: { en: ['Q1 "entity"'] } },
                         { id: 'javascript:alert(1)' }]
              }, context),
              html = HTMLFormat ? Markup.decodeEntities(done.body['frametrail:attributes'].text) : '';
        assert.deepStrictEqual(validator.validate('annotation-file.schema.json', [done]), []);
        assert.equal(done.body['frametrail:type'], 'text');
        assert.equal(done.body['frametrail:name'], 'Ada <img src=x onerror=alert(1)>');
        assert.equal(html, '<p>Ada &lt;img src=x onerror=alert(1)&gt;</p><p><b>bold</b></p><p><a href="http://www.wikidata.org/entity/Q1" target="_blank" rel="noopener noreferrer">Q1 "entity"</a></p>');
        assert.deepStrictEqual(Markup.activeHTML(html), []);
        assert.equal(Import.completeAnnotation({ target: 'c#t=1,2', body: [] }, context), null);
    });

    test('a IIIF manifest with a video becomes a hypervideo', async () => {
        const fetcher = fakeFetcher({ [API_URL]: MANIFEST, [VTT_URL]: VTT }),
              found   = await Import.discover(API_URL, fetcher, { now: NOW, language: 'de' });
        assert.equal(found.kind, 'iiif');
        valid(found.bundle);
        assert.deepStrictEqual(fetcher.log, [API_URL + ' data', VTT_URL + ' vtt']);
        const hypervideo = found.bundle.hypervideo, annotations = Import.annotationsOf(found.bundle);
        assert.equal(hypervideo.meta.name, 'Rede zum Haushalt');
        assert.equal(hypervideo.meta.description, 'A speech in the example parliament.');
        assert.deepStrictEqual(hypervideo.clips.map((clip) => [clip.src, clip.duration]), [['https://cdn.example.org/EX-0001_720.mp4', 328]]);
        assert.deepStrictEqual(hypervideo.subtitles, [{ src: 'de.vtt', srclang: 'de' }]);
        assert.deepStrictEqual(found.bundle.subtitles, { de: VTT });
        // both views are there, the annotations as the tab shown first (the last one)
        assert.deepStrictEqual(hypervideo.config.layoutArea.areaRight.map((view) => [view.type, view.transcriptSource]), [['Transcript', 'de'], ['TimedContent', '']]);
        // the one without a time is left out and counted
        assert.equal(annotations.length, 1);
        assert.equal(found.dropped, 1);
        assert.equal(annotations[0].body['frametrail:name'], 'Ada <Example>');
        assert.equal(annotations[0].target.selector.value, 't=32.32,57.92');
        assert.equal(annotations[0].creator.nickname, 'tv.example.org');
    });

    test('a manifest is read as far as it goes', async () => {
        const manifest = JSON.parse(MANIFEST);
        // subtitles that are no WebVTT, or cannot be fetched, are left out and noted
        const broken = await Import.discover(API_URL, fakeFetcher({ [API_URL]: MANIFEST, [VTT_URL]: '<html>Sign in</html>' }), { now: NOW });
        assert.deepStrictEqual(broken.notes, [{ kind: 'invalidVTT', url: VTT_URL }]);
        assert.equal(broken.bundle.subtitles, undefined);
        assert.deepStrictEqual(broken.bundle.hypervideo.config.layoutArea.areaRight.map((view) => view.type), ['TimedContent']);
        valid(broken.bundle);
        const gone = await Import.discover(API_URL, fakeFetcher({ [API_URL]: MANIFEST }), { now: NOW });
        assert.deepStrictEqual(gone.notes, [{ kind: 'unreachable', url: VTT_URL }]);
        // annotation pages the manifest only names are fetched
        const named = clone(manifest), pageURL = 'https://tv.example.org/pages/entities.json';
        const page = named.items[0].annotations[1];
        named.items[0].annotations[1] = { id: pageURL, type: 'AnnotationPage' };
        const fetched = await Import.discover(API_URL, fakeFetcher({ [API_URL]: JSON.stringify(named), [VTT_URL]: VTT, [pageURL]: JSON.stringify(page) }), { now: NOW });
        assert.equal(Import.annotationsOf(fetched.bundle).length, 1);
        // two canvases with a video: a project of two hypervideos
        const two = clone(manifest);
        two.items.push(clone(two.items[0]));
        two.items[1].annotations = [];
        const project = await Import.discover(API_URL, fakeFetcher({ [API_URL]: JSON.stringify(two), [VTT_URL]: VTT }), { now: NOW });
        assert.equal(project.bundle.bundle, 'project');
        assert.deepStrictEqual(Object.keys(project.bundle.hypervideos), ['1', '2']);
        valid(project.bundle);
        // a stream is used when there is no file, a file before a stream
        const choice = clone(manifest);
        choice.items[0].items[0].items[0].body = { type: 'Choice', items: [{ id: 'https://cdn.example.org/a.m3u8', type: 'Video', format: 'application/vnd.apple.mpegurl' }, { id: 'https://cdn.example.org/a.mp4', type: 'Video', format: 'video/mp4' }] };
        assert.equal(Import.readIIIF(choice).parts[0].src, 'https://cdn.example.org/a.mp4');
        // nothing to play
        const picture = clone(manifest);
        picture.items[0].items[0].items[0].body = { id: 'https://example.org/a.jpg', type: 'Image', format: 'image/jpeg' };
        assert.throws(() => Import.readIIIF(picture), (error) => error.reason === 'noVideo');
        assert.throws(() => Import.readIIIF({ type: 'Manifest', '@context': 'http://iiif.io/api/presentation/2/context.json' }), (error) => error.reason === 'notIIIF');
    });

    test('a page that only holds the pieces is put together, with what the manifest it advertises adds', async () => {
        const fetcher = parliament(),
              found   = await Import.discover(PAGE_URL, fetcher, { now: NOW, labels: { annotations: 'Annotationen', transcript: 'Transkript' } });
        assert.equal(found.kind, 'pieces');
        valid(found.bundle);
        assert.deepStrictEqual(fetcher.log, [PAGE_URL + ' data', API_URL + ' data', VTT_URL + ' vtt']);
        const hypervideo = found.bundle.hypervideo, annotations = Import.annotationsOf(found.bundle);
        assert.equal(hypervideo.meta.name, 'Speech on the budget');
        assert.equal(hypervideo.meta.thumb, 'https://tv.example.org/img/EX-0001.jpg');
        assert.deepStrictEqual(hypervideo.clips.map((clip) => [clip.src, clip.duration]), [['https://cdn.example.org/EX-0001_720.mp4', 328]]);
        // the page's own annotations, not the manifest's tags of the same things
        assert.deepStrictEqual(annotations.map((annotation) => annotation.body['frametrail:name']), ['Ada Example', 'Example Office']);
        assert.equal(found.dropped, 1);
        assert.deepStrictEqual(annotations.map((annotation) => annotation.created), [new Date(NOW).toISOString(), new Date(NOW + 1).toISOString()]);
        // the manifest's subtitles
        assert.deepStrictEqual(found.bundle.subtitles, { de: VTT });
        assert.deepStrictEqual(hypervideo.config.layoutArea.areaRight.map((view) => view.name), ['Transkript', 'Annotationen']);
        // the tags its annotations name are defined, so they are no unknown tags after the import
        assert.deepStrictEqual(found.bundle.tagdefinitions, {
            person: { label: 'person', description: '' }, memberOfParliament: { label: 'memberOfParliament', description: '' }, organisation: { label: 'organisation', description: '' }
        });
        // nothing in it is code
        const inventory = Import.inventory(found.bundle);
        assert.deepStrictEqual([inventory.switched, inventory.content, inventory.scriptLinks], [
            { globalEvents: 0, codeSnippets: 0, hypervideoCSS: 0 }, { overlayEvents: 0, viewClickCode: 0, customHTML: 0, htmlItems: 0, activeText: 0 }, 0
        ]);
    });

    test('a saved page and a manifest file are read like their addresses, without asking for them again', async () => {
        const fetcher = fakeFetcher({ [API_URL]: MANIFEST, [VTT_URL]: VTT }),
              saved   = await Import.discover(null, fetcher, { text: PAGE, now: NOW });
        assert.equal(saved.kind, 'pieces');
        assert.deepStrictEqual(fetcher.log, [API_URL + ' data', VTT_URL + ' vtt']);
        assert.deepStrictEqual(saved.bundle, (await Import.discover(PAGE_URL, parliament(), { now: NOW })).bundle);
        const file = await Import.discover(null, fakeFetcher({ [VTT_URL]: VTT }), { text: MANIFEST, now: NOW });
        assert.equal(file.kind, 'iiif');
        assert.deepStrictEqual(file.bundle.subtitles, { de: VTT });
        // a bundle in a file: its datapath counts only when it is an address of its own
        const bundle = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'hypervideo', id: '1' }),
              page   = (datapath) => HTMLFormat.write(bundle, { datapath, library: HTMLFormat.cdnLibrary('2.0.0') });
        assert.equal((await Import.discover(null, fakeFetcher({}), { text: page('https://example.org/_data/') })).datapath, 'https://example.org/_data/');
        assert.equal((await Import.discover(null, fakeFetcher({}), { text: page('./') })).datapath, null);
        assert.equal((await Import.discover(null, fakeFetcher({}), { text: page(null) })).datapath, null);
        // the same page at an address: relative to where it is
        const at = (datapath) => Import.discover('https://example.org/films/page.html', fakeFetcher({ 'https://example.org/films/page.html': page(datapath) }), {}).then((found) => found.datapath);
        assert.equal(await at('./'), 'https://example.org/films/');
        assert.equal(await at(null), 'https://example.org/films/_data/');
        assert.equal(await at('https://cdn.example.org/_data/'), 'https://cdn.example.org/_data/');
        // what a file is not, is said as it is
        await assert.rejects(Import.discover(null, fakeFetcher({}), { text: '{ broken' }), (error) => error.reason === 'invalidJSON');
        await assert.rejects(Import.discover(null, fakeFetcher({}), { text: 'Some notes.' }), (error) => error.reason === 'noData');
        await assert.rejects(Import.discover(null, fakeFetcher({}), { text: fs.readFileSync(path.join(FIXTURES, 'data', 'all-types', 'hypervideos', '_index.json'), 'utf8') }), (error) => error.reason === 'noData');
    });

    test('an address is refused in words the dialog can show', async () => {
        const reasonOf = (url, answers) => Import.discover(url, fakeFetcher(answers), { now: NOW }).then(() => 'found', (error) => error.reason);
        assert.equal(await reasonOf('not an address', {}), 'invalidURL');
        assert.equal(await reasonOf('file:///etc/passwd', {}), 'invalidURL');
        assert.equal(await reasonOf('https://example.org/gone', {}), 'unreachable');
        assert.equal(await reasonOf('https://example.org/blocked', { 'https://example.org/blocked': new Error('CORS') }), 'unreachable');
        assert.equal(await reasonOf('https://example.org/page', { 'https://example.org/page': '<html><head><title>Hello</title></head><body><p>Nothing here</p></body></html>' }), 'noData');
        assert.equal(await reasonOf('https://example.org/video', { 'https://example.org/video': '<html><body><video src="a.mp4"></video></body></html>' }), 'videoOnly');
        assert.equal(await reasonOf('https://example.org/list.json', { 'https://example.org/list.json': '[{"target":"c#t=1,2","body":{"type":"TextualBody","value":"x"}}]' }), 'noVideo');
        // a page whose annotations name no time at all holds nothing to import
        const empty = PAGE.replace(/"value":"t=[0-9.,]+"/g, '"value":"xywh=1,2,3,4"');
        assert.equal(await reasonOf(PAGE_URL, { [PAGE_URL]: empty }), 'videoOnly');
    });

    test('an address never causes more than a fixed number of requests', async () => {
        const index = { 'hypervideo-increment': 500, hypervideos: {} };
        for (let i = 1; i <= 500; i++) { index.hypervideos[i] = './' + i; }
        let asked = 0;
        const fetcher = (url) => {
            asked++;
            if (/hypervideos\/_index\.json$/.test(url)) { return Promise.resolve({ status: 200, url, text: JSON.stringify(index) }); }
            if (/hypervideo\.json$/.test(url)) { return Promise.resolve({ status: 200, url, text: JSON.stringify({ meta: { name: 'One of many' }, config: {}, clips: [] }) }); }
            return Promise.resolve({ status: 404, url, text: '' });
        };
        // of a large instance, only so many hypervideos are read, and their annotations are too many to ask for
        const names = await Import.discover('https://example.org/app/', fetcher, { now: NOW, details: false });
        assert.equal(names.remote.ids.length, 500);
        assert.equal(names.remote.loaded.length, Import.LIMITS.remoteHypervideos);
        assert.ok(asked <= Import.LIMITS.fetches, asked + ' requests');
        asked = 0;
        await assert.rejects(Import.discover('https://example.org/app/', fetcher, { now: NOW }), (error) => error.reason === 'tooManyRequests');
        assert.ok(asked <= Import.LIMITS.fetches, asked + ' requests');
    });

    test('another instance is read from the _data folder beside its page', async () => {
        const base    = 'https://example.org/app/_data/',
              answers = {};
        Object.entries(folderTexts('all-types')).forEach(([file, text]) => { answers[base + file] = text; });
        answers['https://example.org/app/'] = '<!DOCTYPE html><html><head><title>FrameTrail</title></head><body><script>FrameTrail.init({ contents: null, startID: null }, "PlayerLauncher");</script></body></html>';
        answers[base + 'users.json'] = '{"user":{"1":{"passwd":"x"}}}';

        assert.equal(Import.dataFolderOf('https://example.org/app/index.html?x=1#hypervideo=1'), base);
        assert.equal(Import.dataFolderOf('https://example.org/app/_data/hypervideos/1/hypervideo.json'), base);
        assert.equal(Import.dataFolderOf('https://example.org/app/_data-two/'), 'https://example.org/app/_data-two/');

        const fetcher = fakeFetcher(answers),
              found   = await Import.discover('https://example.org/app/#hypervideo=1', fetcher, { now: NOW });
        assert.equal(found.kind, 'folder');
        assert.equal(found.datapath, base);
        valid(found.bundle);
        assert.deepStrictEqual(found.bundle, Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' }));
        assert.equal(fetcher.log.some((entry) => /users\.json/.test(entry)), false);
        assert.deepStrictEqual(found.remote.loaded, ['1']);

        // the index itself, and an address inside the folder
        assert.equal((await Import.discover(base + 'hypervideos/_index.json', fakeFetcher(answers), { now: NOW })).datapath, base);
        // names first, the rest for those that are chosen
        const names = await Import.loadRemoteFolder(base, fakeFetcher(answers), {});
        assert.equal(names.details, false);
        assert.equal(names.bundle.hypervideos['1'].annotations, undefined);
        assert.equal(names.bundle.hypervideos['1'].hypervideo.meta.name, 'All Item Types');
        const second = fakeFetcher(answers),
              all    = await Import.loadRemoteFolder(base, second, { files: names.files, ids: ['1'], details: true });
        assert.deepStrictEqual(all.bundle, found.bundle);
        assert.equal(second.log.some((entry) => /hypervideo\.json|resources\/_index\.json/.test(entry)), false, 'what was read is not asked for again');
        // a hypervideo that is listed but not there is left out
        const partly = Object.assign({}, answers);
        partly[base + 'hypervideos/_index.json'] = JSON.stringify({ 'hypervideo-increment': 2, hypervideos: { 1: './1', 2: './2', 3: '../../etc' } });
        const one = await Import.loadRemoteFolder(base, fakeFetcher(partly), { details: true });
        assert.deepStrictEqual([one.ids, one.loaded, Object.keys(one.bundle.hypervideos)], [['1', '2'], ['1'], ['1']]);
    });

    test('a folder is read from wherever its _data folder is, without users and hidden folders', () => {
        const entries = folderTexts('all-types', 'Export 2026/_data/');
        Object.assign(entries, {
            'Export 2026/_data/users.json': '{"user":{}}',
            'Export 2026/_data/.auth/config.php': true,
            'Export 2026/_data/resources/1_1790000000_fixture-lecture.mp4': true,
            'Export 2026/_data/resources/notes.html': true,
            'Export 2026/_data/resources/sub/deeper.png': true,
            'Export 2026/readme.txt': true,
            'Export 2026/_data/old/hypervideos/_index.json': '{"hypervideos":{"9":"./9"}}'
        });
        const read = Import.fromFolder(entries);
        assert.equal(read.root, 'Export 2026/_data/');
        assert.deepStrictEqual(read.bundle, Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' }));
        assert.deepStrictEqual(read.media, ['1_1790000000_fixture-lecture.mp4', 'notes.html']);
        assert.equal('users.json' in read.files, false);
        assert.throws(() => Import.fromFolder({ 'a/b.txt': true }), (error) => error.reason === 'noData');
        // the folder of one hypervideo
        const single = {};
        Object.entries(folderTexts('all-types')).forEach(([file, text]) => { if (file.indexOf('hypervideos/1/') === 0) { single['My video/' + file.slice('hypervideos/1/'.length)] = text; } });
        const one = Import.fromFolder(single);
        assert.deepStrictEqual(Object.keys(one.bundle.hypervideos), ['1']);
        assert.deepStrictEqual(one.bundle.hypervideos['1'].annotations, read.bundle.hypervideos['1'].annotations);
        valid(one.bundle);
    });

    test('the directory of a zip is read without reading the zip', async () => {
        const text  = new TextEncoder().encode('{"hypervideos":{}}'),
              media = new Uint8Array(300000).fill(7),
              zip   = fflate.zipSync({
                  '_data/hypervideos/_index.json': [text, { level: 6 }],
                  '_data/resources/1_video.mp4':   [media, { level: 0 }],
                  '_data/resources/ünï.png':       [new Uint8Array([1, 2, 3]), { level: 0 }]
              });
        const reads = [],
              read  = (start, end) => { reads.push(end - start); return Promise.resolve(zip.subarray(start, end)); },
              entries = await Import.zipEntries(read, zip.length);
        assert.deepStrictEqual(entries.map((entry) => [entry.name, entry.method, entry.size]), [
            ['_data/hypervideos/_index.json', 8, text.length], ['_data/resources/1_video.mp4', 0, 300000], ['_data/resources/ünï.png', 0, 3]
        ]);
        assert.ok(reads.reduce((sum, length) => sum + length, 0) < 70000, 'only the end of the archive is read: ' + reads);
        // a stored entry is a slice of the archive
        const where = await Import.zipData(read, entries[1]);
        assert.deepStrictEqual([...zip.subarray(where.start, where.end)], [...media]);
        // a deflated one unpacks to what the directory says, and never to more
        const packed = await Import.zipData(read, entries[0]);
        assert.deepStrictEqual([...fflate.inflateSync(zip.subarray(packed.start, packed.end), { out: new Uint8Array(entries[0].size) })], [...text]);
        const bomb = fflate.deflateSync(new Uint8Array(1024 * 1024));
        assert.equal(fflate.inflateSync(bomb, { out: new Uint8Array(1024) }).length, 1024);
        await assert.rejects(Import.zipEntries((start, end) => Promise.resolve(new Uint8Array(end - start)), 400), (error) => error.reason === 'notZip');
        // more files than are read
        const end = zip.length - 22, lying = zip.slice();
        lying[end + 8] = lying[end + 10] = 0x21; lying[end + 9] = lying[end + 11] = 0x4e;   // 20001 entries
        await assert.rejects(Import.zipEntries((start, stop) => Promise.resolve(lying.subarray(start, stop)), lying.length), (error) => error.reason === 'tooMany');
    });

    test('what in a bundle is code is counted', () => {
        const bundle  = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' }),
              before  = Import.inventory(bundle),
              hv      = bundle.hypervideos['1'].hypervideo,
              overlay = hv.contents.filter((item) => item['frametrail:type'] === 'Overlay'),
              notes   = bundle.hypervideos['1'].annotations.files['1'];

        hv.globalEvents = { onReady: 'console.log(1)', onPlay: '  ', onPause: '', onEnded: 'x()' };
        hv.customCSS = '.a { color: red }';
        bundle.customCSS = 'body { color: red }';
        overlay.forEach((item) => { delete item['frametrail:events']; });
        overlay[0]['frametrail:events'] = { onClick: 'alert(1)' };
        overlay[1]['frametrail:events'] = { onStart: "FrameTrail.module('HypervideoController').pause();" };   // the pause switch of earlier versions
        overlay[2]['frametrail:events'] = { onStart: '', onEnd: '' };
        notes.filter((item) => item.body['frametrail:type'] === 'text')[0].body['frametrail:attributes'].text = '&lt;p&gt;x&lt;/p&gt;&lt;img src=x onerror=alert(1)&gt;';
        notes[2].body['frametrail:name'] = 'A name &amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;';
        notes[5].body.source = 'javascript:alert(1)';
        // Markup a browser reads otherwise than it looks: an empty comment "<!-->" closes at once, "&colon;" is a colon
        const wikipedia = hv.contents.concat(notes).filter((item) => item.body && item.body['frametrail:type'] === 'wikipedia')[0];
        wikipedia.body['frametrail:attributes'].extract_html = '<p>DNA</p><!--><img src=x onerror=alert(1)>';
        notes[3].body['frametrail:licenseAttribution'] = '<a href="javascript&colon;alert(1)">by</a>';
        hv.config.layoutArea.areaTop.push({ type: 'TimedContent', onClickContentItem: 'go()' });

        const after = Import.inventory(bundle);
        assert.equal(after.switched.globalEvents, 2);
        assert.equal(after.switched.hypervideoCSS, 1);
        assert.equal(after.switched.codeSnippets, hv.contents.filter((item) => item['frametrail:type'] === 'CodeSnippet').length);
        assert.equal(after.content.overlayEvents, 1);
        assert.equal(after.content.viewClickCode, before.content.viewClickCode + 1);
        assert.equal(after.content.activeText, before.content.activeText + 4);
        assert.equal(after.content.htmlItems, hv.contents.concat(notes).filter((item) => item.body && item.body['frametrail:type'] === 'html').length);
        assert.equal(after.content.customHTML, Object.values(hv.config.layoutArea).flat().filter((view) => view.type === 'CustomHTML' && view.html).length);
        assert.equal(after.projectCSS, true);
        assert.equal(after.scriptLinks, before.scriptLinks + 1);
        assert.deepStrictEqual(Object.keys(after.hypervideos), ['1']);
        assert.ok(after.hypervideos['1'].switched > 0 && after.hypervideos['1'].content > 0);
    });

    test('the media of a bundle: files it may carry, and addresses that could be copied', () => {
        const bundle = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' }),
              media  = Import.mediaOf(bundle);
        assert.ok(media.files.indexOf('1_1790000000_fixture-lecture.mp4') >= 0, media.files.join(', '));
        assert.ok(media.files.every((file) => /\.(jpe?g|png|gif|webp|avif|svg|mp4|m4v|mov|webm|ogv|mp3|wav|ogg|m4a|aac|pdf)$/i.test(file)));
        bundle.hypervideos['1'].hypervideo.clips[0].src = 'evil.html';
        bundle.hypervideos['1'].hypervideo.meta.thumb = '../config.json';
        assert.equal(Import.mediaOf(bundle).files.some((file) => /html|json/.test(file)), false);
        // of a hypervideo that names its video by address
        const pieces = Import.buildHypervideo({ url: PAGE_URL, name: 'x', src: 'https://cdn.example.org/a.mp4', now: NOW }).bundle;
        assert.deepStrictEqual(Import.mediaOf(pieces), { files: [], urls: [{ url: 'https://cdn.example.org/a.mp4', type: 'video' }] });
        const stream = Import.buildHypervideo({ url: PAGE_URL, name: 'x', src: 'https://cdn.example.org/a.m3u8', now: NOW }).bundle;
        assert.deepStrictEqual(Import.mediaOf(stream).urls, []);
    });

    test('what would stop an import half-way is found before it starts', () => {
        const bundle = Serializer.readBundle(folderTexts('all-types'), 'folder', { bundle: 'project' });
        assert.deepStrictEqual(Import.preflight(bundle, { datapath: 'https://example.org/_data/' }), { blocking: [], subtitles: {}, notes: [] });
        assert.deepStrictEqual(Import.preflight(bundle, { datapath: './_data/', base: 'https://example.org/app/' }).blocking, []);
        ['javascript:alert(1)//', 'data:text/html,x', './relative/without/base/'].forEach((datapath) => {
            assert.deepStrictEqual(Import.preflight(bundle, { datapath }).blocking, [{ kind: 'datapath', datapath }], datapath);
        });
        // Files on a disk: only for a page that is opened from a disk itself
        assert.deepStrictEqual(Import.preflight(bundle, { datapath: 'file:///Users/x/_data/', base: 'https://example.org/app/' }).blocking, [{ kind: 'datapath', datapath: 'file:///Users/x/_data/' }]);
        assert.deepStrictEqual(Import.preflight(bundle, { datapath: 'file:///Users/x/_data/', base: 'file:///Users/x/frametrail/index.html' }).blocking, []);
        bundle.hypervideos['1'].subtitles = { en: bundle.hypervideos['1'].subtitles.en, de: 'Not a subtitle file', '../x': 'WEBVTT\n' };
        assert.deepStrictEqual(Import.preflight(bundle).subtitles, { 1: ['de', '../x'] });
    });

});
