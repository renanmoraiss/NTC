import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { isContentCatalog } from '../../web/src/data/content-contract.ts';
import { isInfrastructureReport } from '../../web/src/data/infrastructure-contract.ts';
import {
  readMigrationCatalog,
  readMigrationInfrastructure,
  readMigrationManifest,
  readMigrationComponents,
} from './migration-source-files.mts';

const catalogPath = 'web/src/data/site-content.json';
const infrastructurePath = 'web/src/data/report-infrastructure.json';
const manifestPath = 'web/tests/fixtures/asset-manifest.json';
const page = { slug: 'noticia', title: 'Notícia', localPath: '/noticia/', kind: 'post', date: '2020-01-01', modified: '2020-01-02', nodes: [{ type: 'text', text: 'Texto' }], forms: [], categorySlugs: ['eventos'] };
const lab = { slug: 'lab', code: 'L1', name: 'Lab', area: 'Area', description: 'Description', installations: 'Installations', pages: '1', equipment: [], photos: [], techniques: [] };
const infrastructure = { source: 'historical', labs: [lab], common: [], software: [], hangarPhotos: [] };
const asset = { filename: 'web/public/images/example.png', sha256: 'a'.repeat(64), bytes: 12 };
function scratch(work) {
  const dir = mkdtempSync(join(tmpdir(), 'ntc-source-files-'));
  const root = pathToFileURL(dir + sep);
  function write(path, content) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  try { work(root, write); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

test('reads source files without filtering, reordering or rewriting data', () => scratch((root, write) => {
  const catalog = { pages: [page, { ...page, slug: '1267' }], extra: { kept: true } };
  const manifest = [{ ...asset, evidence: 'retained' }, { filename: 'historical.webp', gitSha: 'b'.repeat(40), bytes: 20 }, { ...asset, gitSha: 'c'.repeat(40) }];
  for (const [path, value] of [[catalogPath, catalog], [infrastructurePath, infrastructure], [manifestPath, manifest]]) write(path, JSON.stringify(value));
  for (const [actual, expected] of [[readMigrationCatalog(root), catalog], [readMigrationInfrastructure(root), infrastructure], [readMigrationManifest(root), manifest]]) {
    assert.equal(JSON.stringify(actual), JSON.stringify(expected));
  }
  readMigrationCatalog(root).pages[0].title = 'Changed';
  assert.deepEqual(readMigrationCatalog(root), catalog);
}));

test('rejects missing or malformed catalog envelopes before review', () => scratch((root, write) => {
  for (const value of [null, [], {}, { pages: {} }, { pages: [null] }, { pages: [{ ...page, kind: 'unknown' }] }, { pages: [{ ...page, nodes: [1] }] }, { pages: [{ ...page, forms: [null] }] }, { pages: [{ ...page, categorySlugs: [1] }] }]) {
    write(catalogPath, JSON.stringify(value));
    assert.throws(() => readMigrationCatalog(root), /Invalid migration catalog envelope/);
  }
}));

test('rejects malformed infrastructure and asset envelopes', () => scratch((root, write) => {
  for (const field of ['labs', 'common', 'software', 'hangarPhotos']) {
    for (const invalid of [undefined, {}, [null]]) {
      write(infrastructurePath, JSON.stringify({ ...infrastructure, [field]: invalid }));
      assert.throws(() => readMigrationInfrastructure(root), /Invalid migration infrastructure envelope/);
    }
  }
  for (const value of [null, {}, [null], [{ ...asset, filename: '' }], [{ ...asset, sha256: 'bad' }], [{ ...asset, gitSha: 'bad' }], [{ ...asset, sha256: 'bad', gitSha: 'b'.repeat(40) }], [{ filename: asset.filename, bytes: 12 }], [{ ...asset, bytes: 0 }], [{ ...asset, bytes: 1.5 }]]) {
    write(manifestPath, JSON.stringify(value));
    assert.throws(() => readMigrationManifest(root), /Invalid migration asset manifest envelope/);
  }
}));

test('reads component literals verbatim and does not accept path traversal', () => scratch((root, write) => {
  const text = 'export function Page() { return <p>Notícia</p>; }\r\n';
  write('web/src/components/about-page.tsx', text);
  assert.deepEqual(readMigrationComponents(root, ['about-page']), { 'about-page': text });
  assert.throws(() => readMigrationComponents(root, ['../other']), /Invalid migration component name/);
  assert.throws(() => readMigrationComponents(root, ['missing']), /ENOENT/);
  write(catalogPath, '{');
  assert.throws(() => readMigrationCatalog(root), SyntaxError);
}));

test('rejects malformed nested editorial nodes and forms', () => scratch((root, write) => {
  const text = { type: 'text', text: 'Texto' };
  const element = { type: 'element', tag: 'p', attrs: {}, children: [text] };
  const field = { name: 'email', type: 'email', label: 'Email', required: true, options: [] };
  const form = { id: 'contact', kind: 'contact', fields: [field] };
  for (const changed of [
    { nodes: [{ type: 'text', text: 3 }] },
    { nodes: [{ ...element, children: [{ type: 'text' }] }] },
    { nodes: [{ ...element, attrs: [] }] },
    { nodes: [{ ...element, tag: 1 }] },
    { nodes: [{ type: 'unknown' }] },
    { forms: [{ ...form, kind: 'unknown' }] },
    { forms: [{ ...form, fields: [{ ...field, required: 'true' }] }] },
    { forms: [{ ...form, fields: [{ ...field, options: [3] }] }] },
  ]) {
    write(catalogPath, JSON.stringify({ pages: [{ ...page, ...changed }] }));
    assert.throws(() => readMigrationCatalog(root), /Invalid migration catalog envelope/);
  }
  const valid = { pages: [{ ...page, nodes: [element], forms: [form] }] };
  write(catalogPath, JSON.stringify(valid));
  assert.deepEqual(readMigrationCatalog(root), valid);
}));

test('rejects malformed nested infrastructure without rewriting valid records', () => scratch((root, write) => {
  const equipment = { item: 1, name: 'Equipment', photo: 1 };
  const photo = { id: 1, caption: 'Photo' };
  const software = { name: 'Software', vendor: 'Vendor', license: 'License' };
  for (const changed of [
    { labs: [{ ...lab, code: null }] },
    { labs: [{ ...lab, techniques: [3] }] },
    { labs: [{ ...lab, equipment: [{ ...equipment, photo: '1' }] }] },
    { labs: [{ ...lab, photos: [{ ...photo, id: 0 }] }] },
    { common: [{ ...equipment, year: '2000' }] },
    { software: [{ ...software, license: null }] },
    { hangarPhotos: [{ ...photo, caption: 1 }] },
  ]) {
    write(infrastructurePath, JSON.stringify({ ...infrastructure, ...changed }));
    assert.throws(() => readMigrationInfrastructure(root), /Invalid migration infrastructure envelope/);
  }
  const valid = { ...infrastructure, labs: [{ ...lab, photos: [photo], equipment: [equipment] }], common: [equipment], software: [software], hangarPhotos: [photo] };
  write(infrastructurePath, JSON.stringify(valid));
  assert.deepEqual(readMigrationInfrastructure(root), valid);
}));

test('validates known editorial attributes recursively without discarding historical keys', () =>
  scratch((root, write) => {
    const element = { type: 'element', tag: 'div', attrs: {}, children: [] };
    const withAttributes = (attrs) => ({
      pages: [{ ...page, nodes: [{ ...element, children: [{ ...element, attrs }] }] }],
    });
    const invalid = [
      ...['href', 'src', 'alt', 'title', 'id', 'scope', 'dateTime'].map((key) => ({ [key]: 42 })),
      ...['width', 'height', 'colSpan', 'rowSpan'].map((key) => ({ [key]: '42' })),
      { 'data-layout': 'unknown' },
      { 'data-layout': 42 },
    ];
    for (const attrs of invalid) {
      write(catalogPath, JSON.stringify(withAttributes(attrs)));
      assert.throws(() => readMigrationCatalog(root), /Invalid migration catalog envelope/);
    }
    const valid = withAttributes({
      href: '/noticia/',
      width: 320,
      'data-layout': 'card',
      historical: { kept: true },
    });
    write(catalogPath, JSON.stringify(valid));
    assert.equal(JSON.stringify(readMigrationCatalog(root)), JSON.stringify(valid));
  }));

test('shared editorial contract preserves identity and rejects invalid input', () => {
  const catalog = { pages: [page], extra: { kept: true } };
  const before = JSON.stringify(catalog);
  assert.equal(isContentCatalog(catalog), true);
  assert.equal(JSON.stringify(catalog), before);
  assert.equal(isContentCatalog({ pages: [{ ...page, title: null }] }), false);
  assert.equal(isContentCatalog({ pages: [{ ...page, forms: [{}] }] }), false);
  assert.equal(isContentCatalog(null), false);
});

test('shared infrastructure contract preserves optional and historical fields', () =>
  scratch((root, write) => {
    const equipment = { item: 1, name: 'Equipment', photo: 1, year: 2000, notes: 'Kept' };
    const photo = { id: 1, caption: 'Photo', historical: true };
    const valid = {
      ...infrastructure,
      labs: [{ ...lab, pnipe: 'reference', equipment: [equipment], photos: [photo] }],
      extra: { kept: true },
    };
    const before = JSON.stringify(valid);
    assert.equal(isInfrastructureReport(valid), true);
    assert.equal(JSON.stringify(valid), before);
    write(infrastructurePath, before);
    assert.equal(JSON.stringify(readMigrationInfrastructure(root)), before);
    for (const invalid of [
      null,
      { ...valid, source: null },
      { ...valid, labs: [{ ...lab, pnipe: 12 }] },
      { ...valid, common: [{ ...equipment, year: 0 }] },
      { ...valid, common: [{ ...equipment, brand: false }] },
    ]) {
      assert.equal(isInfrastructureReport(invalid), false);
      write(infrastructurePath, JSON.stringify(invalid));
      assert.throws(() => readMigrationInfrastructure(root), /Invalid migration infrastructure envelope/);
    }
  }));
