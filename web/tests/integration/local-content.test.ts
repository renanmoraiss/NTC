import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localContentPages, type ContentNode } from '@/data/local-content';
import { navigationDestinations } from '@/lib/navigation';

type Asset = { filename: string; sha256?: string; gitSha?: string; bytes: number };
const root = resolve(process.cwd(), '..');
const manifest = JSON.parse(
  readFileSync(resolve(root, 'web/tests/fixtures/asset-manifest.json'), 'utf8'),
) as Asset[];
const allowedTags = new Set(
  'div section article p h2 h3 h4 h5 h6 a img figure figcaption ul ol li dl dt dd strong b em i u s small span br hr blockquote table caption thead tbody tfoot tr th td sup sub time pre code abbr'.split(
    ' ',
  ),
);
const allowedAttributes = new Set([
  'href',
  'src',
  'alt',
  'title',
  'id',
  'width',
  'height',
  'colSpan',
  'rowSpan',
  'scope',
  'dateTime',
  'data-layout',
]);
function* walk(nodes: ContentNode[]): Generator<ContentNode> {
  for (const node of nodes) {
    yield node;
    if (node.type === 'element') yield* walk(node.children);
  }
}

describe('conteúdo e mídias pertencem ao novo projeto', () => {
  it('oferece as 14 páginas e 18 matérias com caminhos únicos e locais', () => {
    expect(localContentPages.filter((page) => page.kind === 'page')).toHaveLength(14);
    expect(localContentPages.filter((page) => page.kind === 'post')).toHaveLength(18);
    expect(new Set(localContentPages.map((page) => page.localPath)).size).toBe(32);
    const known = new Set(localContentPages.map((page) => page.localPath));
    for (const page of localContentPages) {
      expect(page.localPath).toBe(`/${page.slug}/`);
      expect(page.title.trim().length).toBeGreaterThan(0);
    }
    for (const destination of navigationDestinations) {
      expect(destination.href).toMatch(/^\/(?!\/)/);
      if (known.has(destination.href)) {
        expect(known.has(destination.href)).toBe(true);
      }
    }
  });

  it('usa somente elementos seguros e mídias servidas pela própria aplicação', () => {
    const imageFiles = new Set(
      manifest.map((asset) => '/' + asset.filename.replace('web/public/', '')),
    );
    let checked = 0;
    for (const page of localContentPages) {
      const ids: string[] = [];
      for (const node of walk(page.nodes)) {
        if (node.type !== 'element') continue;
        expect(allowedTags.has(node.tag), `${page.slug}: ${node.tag}`).toBe(true);
        for (const attr of Object.keys(node.attrs)) {
          expect(allowedAttributes.has(attr), `${page.slug}: ${attr}`).toBe(true);
        }
        if (node.attrs.id) ids.push(String(node.attrs.id));
        if (node.attrs.src) {
          checked++;
          const src = String(node.attrs.src);
          expect(src).toMatch(/^\/images\/[\w./-]+\.(?:png|jpg|jpeg|gif|webp|avif)$/);
          expect(src).not.toContain('..');
          expect(imageFiles.has(src), src).toBe(true);
          expect(existsSync(resolve(root, `web/public${src}`)), src).toBe(true);
        }
        if (!node.attrs.href) continue;
        const href = String(node.attrs.href);
        expect(href).not.toMatch(/[\u0000-\u0020\\]/);
        expect(href).not.toMatch(/^\/\//);
        const url = new URL(href, 'https://site.example/');
        expect(['https:', 'http:', 'mailto:', 'tel:']).toContain(url.protocol);
        expect(url.username).toBe('');
        expect(url.password).toBe('');
        expect(url.pathname).not.toMatch(/^\/(?:wp-admin|wp-login\.php)(?:\/|$)/);
      }
      expect(new Set(ids).size, page.slug).toBe(ids.length);
    }
    expect(checked).toBe(107);
  });

  it('verifica os bytes e os hashes dos arquivos de imagem armazenados no projeto', () => {
    expect(manifest.length).toBeGreaterThan(100);
    expect(new Set(manifest.map((asset) => asset.filename)).size).toBe(manifest.length);
    for (const asset of manifest) {
      expect(asset.filename).toMatch(/^web\/public\/images\/[\w./-]+$/);
      expect(asset.filename).not.toContain('..');
      const bytes = readFileSync(resolve(root, asset.filename));
      expect(bytes.length, asset.filename).toBe(asset.bytes);
      if (asset.sha256) {
        const digest = createHash('sha256').update(bytes).digest('hex');
        expect(digest, asset.filename).toBe(asset.sha256);
      } else {
        expect(asset.gitSha, asset.filename).toMatch(/^[a-f0-9]{40}$/);
        const prefix = Buffer.from(`blob ${bytes.length}\0`);
        const digest = createHash('sha1').update(prefix).update(bytes).digest('hex');
        expect(digest, asset.filename).toBe(asset.gitSha);
      }
    }
  });
});
