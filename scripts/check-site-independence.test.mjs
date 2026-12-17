import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkSiteIndependence } from './check-site-independence.mts';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ntc-independent-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, value) {
    const filename = join(root, path);
    mkdirSync(dirname(filename), { recursive: true });
    writeFileSync(filename, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const assets = Array.from({ length: 100 }, (_, index) => ({
    filename: 'web/public/images/fixture-' + index + '.png',
  }));
  for (const asset of assets) write(asset.filename, 'fixture');
  const pages = Array.from({ length: 32 }, (_, index) => ({ slug: 'page-' + index, nodes: [] }));
  pages[0].nodes = [{ type: 'element', attrs: { src: '/images/fixture-0.png' } }];
  const routes = Array.from({ length: 82 }, (_, index) => '/page-' + index + '/');
  write('web/next.config.ts', 'const config = { remotePatterns: [] };');
  write('web/src/proxy.ts', `const csp = "img-src 'self'; connect-src 'self'";`);
  write('web/src/data/local-content.ts', "import data from './site-content.json';");
  write('package.json', { scripts: {} });
  write('web/package.json', { dependencies: {} });
  const save = () => {
    write('web/src/data/site-content.json', { pages });
    write('web/tests/fixtures/route-paths.json', routes);
    write('web/tests/fixtures/asset-manifest.json', assets);
  };
  save();
  return { root, assets, pages, routes, write, save };
}

test('independent application and complete local manifest pass', (t) => {
  const f = fixture(t);
  assert.deepEqual(checkSiteIndependence(f.root), { files: 3, errors: [] });
});

test('remote CMS, relaxed CSP, old imports and recapture scripts are rejected', (t) => {
  const f = fixture(t);
  f.write('web/src/remote.ts', "fetch('https://ntc.eng.br/wp-json/');");
  f.write('web/src/proxy.ts', 'const csp = "";');
  f.write('web/next.config.ts', 'const config = { remotePatterns: [{}] };');
  f.write('web/src/data/local-content.ts', "import data from './asset-lookup.json';");
  f.write('package.json', { scripts: { 'capture:content': 'fixture' } });
  f.write('scripts/capture-local-content.mjs', 'fixture');
  f.write('web/package.json', { dependencies: { wordpress: 'fixture' } });
  const { errors } = checkSiteIndependence(f.root);
  for (const expected of [
    'requisição HTTP ao CMS de origem', 'Next Image permite origem remota',
    'CSP sem restrição', 'Importação histórica no runtime', 'Atalho de recaptura',
    'Captura remota proibida', 'Pacote do WordPress',
    'Frontend não está conectado',
  ]) assert.ok(errors.some((error) => error.includes(expected)), expected);
});

test('invalid routes, legacy content and inconsistent media manifest fail', (t) => {
  const f = fixture(t);
  f.routes[0] = '//outside.invalid';
  f.pages[0].nodes[0].attrs.src = '/images/missing.png';
  f.pages[0].nodes.push({ type: 'text', text: 'WordPress' });
  f.assets[0].sourceUrl = 'https://example.invalid';
  f.assets.pop();
  f.save();
  const { errors } = checkSiteIndependence(f.root);
  for (const expected of [
    'Inventário de rotas', 'Imagem ausente do site', 'resíduo da plataforma legada',
    'Manifesto de mídia possui', 'Imagem sem registro de integridade',
    'Manifesto de mídia não corresponde',
  ]) assert.ok(errors.some((error) => error.includes(expected)), expected);
});

test('malformed JSON and asset entries cannot pass the gate', (t) => {
  const f = fixture(t);
  f.assets[0] = null;
  f.save();
  assert.ok(checkSiteIndependence(f.root).errors.length > 0);
  f.write('web/tests/fixtures/asset-manifest.json', {});
  assert.throws(() => checkSiteIndependence(f.root), /Manifesto de mídia inválido/);
  f.pages[0].nodes[0].attrs.src = 42;
  f.save();
  assert.throws(() => checkSiteIndependence(f.root), /Imagem inválida/);
});
