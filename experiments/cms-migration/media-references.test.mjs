import assert from 'node:assert/strict';
import test from 'node:test';
import { collectMediaReferences } from './media-references.mjs';

const image = (src, alt) => ({ type: 'element', tag: 'img', attrs: { src, alt }, children: [] });
function fixture() {
  const cover = image('/images/cover.png', 'Original cover');
  const body = image('/images/body.png', 'Original body');
  const input = {
    catalog: {
      pages: [{ slug: 'news', nodes: [{ type: 'element', tag: 'div', attrs: {}, children: [cover, body] }] }],
    },
    currentTeam: [{ slug: 'coordinator', name: 'Coordinator' }],
    visuals: { technique: { src: '/images/technique.png', alt: 'Technique' } },
    infrastructure: { hangarPhotos: [{ id: 78 }], labs: [], common: [] },
    manifest: [],
  };
  const part = (node, index) => ({
    sourceRoots: ['nodes/0/children/' + index],
    review: { images: [{ source: 'nodes/0', original: node.attrs.src }] },
  });
  const posts = { posts: [{ slug: 'news', status: 'recognized', cover: part(cover, 0), body: part(body, 1), presentation: { coverAlt: 'Displayed cover' } }] };
  const pages = { pages: [{ slug: 'technique', media: [{ source: 'photo/0', src: '/images/gallery.png', alt: 'Gallery' }] }] };
  const specialized = { pages: [
    { slug: 'quem-somos', directory: { current: [{ source: 'currentTeam/0', key: 'coordinator', portrait: { src: '/images/person.png', alt: 'Portrait' } }] }, coordination: { key: 'coordinator' }, hangar: { photo: { source: 'hangar/photo', src: '/images/hangar.png', alt: 'Hangar' } } },
    { slug: 'parceiros', groups: [{ records: [{ source: 'partnerRecords/0', logo: { src: '/images/logo.png', alt: 'Logo' } }] }] },
  ] };
  return [input, posts, pages, specialized];
}

test('preserves original paths, display alternatives, repeated uses and optional historical references', () => {
  const args = fixture();
  const before = structuredClone(args);
  const refs = collectMediaReferences(...args);
  assert.deepEqual(refs.map((ref) => ref.scope), ['catalog', 'catalog', 'effective-post', 'effective-post', 'effective-page', 'portrait', 'portrait', 'partner-logo', 'technical-visual', 'hangar', 'report-inventory']);
  assert.deepEqual(refs[2], { scope: 'effective-post', source: 'news/nodes/0/children/0', src: '/images/cover.png', alt: 'Displayed cover', required: true });
  assert.equal(refs[3].alt, 'Original body');
  assert.equal(refs[6].alt, 'Retrato institucional do Prof. Dr. Coordinator');
  assert.equal(refs[9].required, false);
  assert.equal(refs[10].required, false);
  assert.equal(refs[10].src, '/images/relatorio-ntc/foto-078.webp');
  assert.deepEqual(args, before);
  assert.deepEqual(collectMediaReferences(...args), refs);
});

test('rejects malformed projected paths, arbitrary properties, missing nodes and mismatched sources', () => {
  for (const [root, source, error] of [
    ['nodes/0/children/0', 'constructor/0', /Invalid projected media path/],
    ['nodes/0/children/0', 'nodes/1', /Missing projected media root/],
    ['__proto__/0', 'nodes/0', /Invalid original media path/],
    ['nodes/0/children/9', 'nodes/0', /Missing original media node/],
    ['nodes/0/children/1', 'nodes/0', /Projected media source mismatch/],
  ]) {
    const args = fixture();
    args[1].posts[0].cover.sourceRoots[0] = root;
    args[1].posts[0].cover.review.images[0].source = source;
    assert.throws(() => collectMediaReferences(...args), error);
  }
});

test('rejects missing specialized or coordinator sources and invalid report identifiers', () => {
  const missing = fixture();
  missing[3].pages.pop();
  assert.throws(() => collectMediaReferences(...missing), /Missing specialized media sources/);
  const coordinator = fixture();
  coordinator[0].currentTeam = [];
  assert.throws(() => collectMediaReferences(...coordinator), /Missing coordinator media source/);
  const report = fixture();
  report[0].infrastructure.hangarPhotos[0].id = 0;
  assert.throws(() => collectMediaReferences(...report), /Invalid report photo references/);
  const unrecognized = fixture();
  unrecognized[1].posts[0].status = 'unrecognized';
  assert.throws(() => collectMediaReferences(...unrecognized), /Unrecognized post/);
});
