import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyLink, transformEditorial } from './semantic-transformation.mjs';

function fixture(nodes) {
  return {
    slug: 'example',
    title: 'Example',
    kind: 'page',
    date: '2026-01-01T12:00:00',
    modified: '2026-01-01T12:00:00',
    forms: [],
    nodes,
  };
}

function txt(text) {
  return { type: 'text', text };
}

function el(tag, children = [], attrs = {}) {
  return { type: 'element', tag, attrs, children };
}

test('preserva texto, ordem e ênfase aninhada', () => {
  const page = fixture([el('p', [txt('A '), el('strong', [el('em', [txt('B')])]), txt(' C')])]);
  const r = transformEditorial(page, []);
  assert.equal(
    JSON.stringify(r.blocks[0].data.runs),
    JSON.stringify([
      { text: 'A ', format: 'plain' },
      { text: 'B', format: 'both' },
      { text: ' C', format: 'plain' },
    ]),
  );
  assert.equal(r.coverage.filter((x) => x.status === 'mapped').length, 3);
});

test('link incompatível conserva texto e referência sem ativar destino', () => {
  const r = transformEditorial(
    fixture([el('p', [el('a', [txt('Link')], { href: 'http://example.invalid' })])]),
    [],
  );
  assert.equal(r.links[0].original, 'http://example.invalid');
  assert.equal(r.links[0].status, 'incompatible');
  assert.equal(r.blocks[0].data.runs[0].href, undefined);
  assert.equal(r.blocks[0].data.runs[0].text, 'Link');
});

test('link local preservado e esquemas perigosos recusados', () => {
  const r = transformEditorial(fixture([el('a', [txt('Local')], { href: '/news/' })]), []);
  assert.equal(r.blocks[0].data.runs[0].href, '/news/');
  for (const value of [
    '//external.invalid',
    'javascript:1',
    '/a/../b',
    '/a b',
    'https://user:pass@example.invalid',
  ]) {
    assert.ok(classifyLink(value) !== 'compatible');
  }
  assert.equal(
    classifyLink('https://example.invalid'),
    typeof URL === 'function' ? 'compatible' : 'https-unverified',
  );
});

test('título e lista mantêm semântica básica', () => {
  const r = transformEditorial(
    fixture([el('h3', [txt('Title')]), el('ol', [el('li', [txt('One')]), el('li', [txt('Two')])])]),
    [],
  );
  assert.equal(r.blocks[0].data.level, 'h3');
  assert.equal(r.blocks[1].data.style, 'ordered');
  assert.equal(r.blocks[1].data.items.length, 2);
});

test('imagem exige resolução real e alternativa válida', () => {
  const manifest = [{ filename: 'web/public/images/a.png' }];
  const r = transformEditorial(
    fixture([
      el('img', [], { src: '/images/a.png', alt: 'Photo' }),
      el('img', [], { src: '/images/a.png', alt: 'null' }),
    ]),
    manifest,
  );
  assert.equal(r.images.length, 2);
  assert.equal(r.blocks.length, 1);
  assert.equal(r.blocks[0].mediaRef, '/images/a.png');
  assert.equal(r.blocks[0].data.media, undefined);
  assert.ok(r.issues.some((x) => x.code === 'media-alt-review'));
});

test('subárvore não representável mantém rastreabilidade integral', () => {
  const r = transformEditorial(
    fixture([el('p', [txt('Keep'), el('table', [txt('Cell')])]), txt('  ')]),
    [],
  );
  assert.equal(r.blocks.length, 0);
  assert.equal(r.coverage.filter((x) => x.status === 'deferred').length, 2);
  assert.equal(r.coverage.filter((x) => x.status === 'structural-whitespace').length, 1);
});

test('limite de blocos e layout não são ocultados', () => {
  const r = transformEditorial(
    fixture([
      el(
        'div',
        Array.from({ length: 201 }, () => el('p', [txt('Content')])),
        { 'data-layout': 'row' },
      ),
    ]),
    [],
  );
  assert.equal(r.blocks.length, 201);
  assert.ok(r.issues.some((x) => x.code === 'block-limit-review'));
  assert.ok(r.issues.some((x) => x.code === 'attribute-review'));
  assert.equal(r.readyForImport, false);
});

test('repetição não modifica fontes nem normaliza datas', () => {
  const p = fixture([el('p', [txt('Original')])]);
  const before = JSON.stringify(p);
  const first = transformEditorial(p, []);
  assert.equal(JSON.stringify(first), JSON.stringify(transformEditorial(p, [])));
  assert.equal(JSON.stringify(p), before);
  assert.equal(first.sourceDate, p.date);
  assert.equal(first.readyForImport, false);
});

test('âncoras aninhadas não ativam outro destino', () => {
  const p = fixture([
    el('a', [el('a', [txt('Nested')], { href: '/news/' })], { href: 'http://example.invalid' }),
  ]);
  const r = transformEditorial(p, []);
  assert.equal(r.blocks.length, 0);
  assert.equal(r.links.length, 2);
  assert.equal(r.coverage[0].status, 'deferred');
});
