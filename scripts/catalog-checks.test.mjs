import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkLocalCoverage } from './check-coverage-2026.mts';
import { checkLocalContent } from './check-local-content.mts';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ntc-catalog-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(path, value) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const pages = Array.from({ length: 32 }, (_, index) => ({
    slug: 'page-' + index,
    kind: index < 14 ? 'page' : 'post',
    localPath: '/page-' + index + '/',
    nodes: [],
  }));
  pages[0].nodes = [{
    type: 'element',
    attrs: { href: '/page-1/' },
    children: Array.from({ length: 107 }, () => ({
      type: 'element', attrs: { src: '/images/fixture.png' },
    })),
  }];
  const taxonomy = { dt_team: Array.from({ length: 41 }, (_, index) => 'member-' + index) };
  const paths = [
    ...pages.map((page) => page.localPath),
    '/1267/', '/em-breve/', '/em-breve-2/', '/em-breve-3/', '/em-breve-4/', '/em-breve-5/',
    '/', '/contato/', '/880-2/',
    ...taxonomy.dt_team.map((slug) => '/dt_team/' + slug + '/'),
  ];
  const save = () => {
    write('web/src/data/site-content.json', { pages });
    write('web/src/data/legacy-taxonomies.json', taxonomy);
    write('web/tests/fixtures/route-paths.json', paths);
  };
  for (const route of ['[slug]', 'contato', '880-2', 'dt_team/[slug]']) {
    write('web/src/app/' + route + '/page.tsx', 'fixture');
  }
  write('web/public/images/fixture.png', 'fixture');
  write('web/src/lib/technical-visuals.ts', "const fixture = { src: '/images/fixture.png' };");
  write('web/src/lib/records.ts', "const fixture = { image: '/images/fixture.png' };");
  save();
  return { root, pages, paths, taxonomy, save, write };
}

test('coverage and content preserve the expected counts and traverse nested media', (t) => {
  const f = fixture(t);
  assert.deepEqual(checkLocalCoverage(f.root), { paths: 82, pages: 32, errors: [] });
  assert.deepEqual(checkLocalContent(f.root), {
    pages: 32, images: 107, uniqueImages: 1, internalLinks: 1, errors: [],
  });
});

test('coverage rejects duplicates, invalid paths and absent directory entries or files', (t) => {
  const f = fixture(t);
  f.paths.push(f.paths[0], '//outside.invalid', '/dt_team/missing/');
  rmSync(join(f.root, 'web/src/app/contato/page.tsx'));
  f.save();
  const { errors } = checkLocalCoverage(f.root);
  assert.ok(errors.includes('Lista de caminhos incompleta ou duplicada.'));
  assert.ok(errors.includes('Caminho inválido: //outside.invalid'));
  assert.ok(errors.includes('Rota de diretório ausente: /dt_team/missing/'));
  assert.ok(errors.includes('Rota institucional ausente: /contato/'));
});

test('content rejects nonlocal paths, forbidden links and missing media', (t) => {
  const f = fixture(t);
  f.pages[0].localPath = '//outside.invalid';
  f.pages[0].nodes[0].attrs.href = '/wp-content/fixture';
  f.pages[0].nodes[0].children[0].attrs.src = '/images/missing.png';
  f.write('web/src/lib/records.ts', "const fixture = { image: '/images/missing.png' };");
  f.save();
  const { errors } = checkLocalContent(f.root);
  assert.ok(errors.includes('Caminho não local: page-0'));
  assert.ok(errors.includes('Referência externa não permitida: page-0: /wp-content/fixture'));
  assert.ok(errors.includes('Imagem não local ou inexistente: page-0: /images/missing.png'));
  assert.ok(errors.includes('Mídia institucional ausente: /images/missing.png'));
});

test('malformed JSON shapes fail closed instead of passing a count check', (t) => {
  const f = fixture(t);
  f.write('web/tests/fixtures/route-paths.json', {});
  assert.throws(() => checkLocalCoverage(f.root), /Catálogo de rotas inválido/);
  f.pages[0].nodes[0].children[0].attrs.src = 42;
  f.save();
  assert.throws(() => checkLocalContent(f.root), /Imagem inválida/);
  f.write('web/src/data/site-content.json', { pages: [{}] });
  assert.throws(() => checkLocalCoverage(f.root), /Registro de página inválido/);
  assert.throws(() => checkLocalContent(f.root), /Registro de página inválido/);
});
