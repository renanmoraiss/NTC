import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcile } from './reconciliation.mjs';

function fixture() {
  return [
    {
      pages: [
        {
          slug: 'news',
          title: 'News',
          kind: 'post',
          localPath: '/news/',
          categorySlugs: ['events'],
          forms: [],
          nodes: [
            { type: 'element', tag: 'a', attrs: { href: 'http://example.invalid' }, children: [] },
            {
              type: 'element',
              tag: 'img',
              attrs: { src: '/images/a.png', alt: 'Example' },
              children: [],
            },
          ],
        },
      ],
    },
    {
      labs: [{ slug: 'lab', equipment: [{ item: 1, name: 'Tool' }] }],
      common: [{ item: 1, name: 'Resource' }],
      software: [{ name: 'Software' }],
    },
    [{ filename: 'web/public/images/a.png', sha256: 'a'.repeat(64) }],
  ];
}

test('relatório determinístico e fontes intactas', () => {
  const inputs = fixture();
  const before = JSON.stringify(inputs);
  assert.equal(JSON.stringify(reconcile(...inputs)), JSON.stringify(reconcile(...inputs)));
  assert.equal(JSON.stringify(inputs), before);
  assert.equal(reconcile(...inputs).readyForImport, false);
});

test('preserva o link incompatível original', () => {
  const result = reconcile(...fixture());
  assert.equal(result.issues[0].code, 'link-incompatible');
  assert.equal(result.issues[0].original, 'http://example.invalid');
  assert.equal(result.records.length, 6);
});

test('identidade duplicada e caminho divergente', () => {
  const inputs = fixture();
  inputs[0].pages.push({ ...inputs[0].pages[0], localPath: '/different/' });
  const codes = reconcile(...inputs).issues.map((issue) => issue.code);
  assert.ok(codes.includes('duplicate-identity'));
  assert.ok(codes.includes('path-mismatch'));
});

test('mídia ausente, digest e texto alternativo', () => {
  const inputs = fixture();
  inputs[2][0].sha256 = 'invalid';
  inputs[0].pages[0].nodes[1].attrs = { src: '/images/missing.png', alt: 'null' };
  const codes = reconcile(...inputs).issues.map((issue) => issue.code);
  assert.ok(codes.includes('media-reference'));
  assert.ok(codes.includes('media-alt-review'));
  assert.ok(codes.includes('invalid-media-digest'));
});

test('equipamento e recurso não colidem', () => {
  const result = reconcile(...fixture());
  const items = result.records.filter((record) => record.collection === 'equipment');
  assert.equal(items.length, 2);
  assert.equal(items[0].laboratory, 'lab');
  assert.equal(items[1].laboratory, null);
});

test('estrutura ausente e HTTPS pendente', () => {
  assert.equal(reconcile(null, {}, null).issues.length, 5);
  const inputs = fixture();
  inputs[0].pages[0].nodes[0].attrs.href = 'https://example.invalid';
  assert.equal(reconcile(...inputs).issues[0].code, 'https-review');
});
