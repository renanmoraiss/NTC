import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { navigationDestinations } from '@/lib/navigation';

type ContentNode =
  | { type: 'text'; text: string }
  | {
      type: 'element';
      tag: string;
      attrs: Record<string, string | number>;
      children: ContentNode[];
    };
type CapturedPage = {
  slug: string;
  title: string;
  localPath: string;
  sourceUrl: string;
  kind: 'page' | 'post';
  sourceSha256: string;
  textSha256: string;
  nodes: ContentNode[];
};
type Asset = {
  sourceUrl: string;
  localPath: string;
  filename: string;
  sha256: string;
  bytes: number;
  contentType: string;
};
type PageEvidence = {
  slug: string;
  sourceUrl: string;
  sourceSha256: string;
  text: string;
  textSha256: string;
  sourceText: string;
  sourceTextSha256: string;
};

const root = resolve(process.cwd(), '..');
const readJson = <T>(path: string): T => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const pages = readJson<{ pages: CapturedPage[] }>('docs/inventory/wordpress-snapshot.json').pages;
const evidence = readJson<{ pages: PageEvidence[] }>(
  'docs/inventory/local-content/pages.json',
).pages;
const assets = readJson<{ assets: Asset[] }>('docs/inventory/local-content/assets.json').assets;
const pagesByPath = new Map(pages.map((page) => [page.localPath, page]));
const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

function* walk(nodes: ContentNode[]): Generator<ContentNode> {
  for (const node of nodes) {
    yield node;
    if (node.type === 'element') yield* walk(node.children);
  }
}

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

describe('conteúdo institucional em rotas locais', () => {
  it('oferece os 14 destinos internos e todos os 24 posts inventariados', () => {
    const menuPaths = navigationDestinations
      .filter(
        (destination) =>
          ![
            '/',
            '/contato/',
            '/como-solicitar-servicos/',
            '/gestao-da-qualidade/',
            '/modernizacao-2026/',
            '/acervo-historico/',
          ].includes(destination.href),
      )
      .map((destination) => destination.href);
    expect(menuPaths).toHaveLength(14);
    for (const path of menuPaths) {
      expect(path).toMatch(/^\/(?!\/)/);
      expect(pagesByPath.has(path), path).toBe(true);
    }
    const posts = readJson<{ items: { slug: string }[] }>('docs/inventory/posts.json').items;
    expect(posts).toHaveLength(24);
    expect(
      pages
        .filter((page) => page.kind === 'post')
        .map((page) => page.slug)
        .sort(),
    ).toEqual(posts.map((post) => post.slug).sort());
    expect(pagesByPath.size).toBe(pages.length);
    for (const page of pages) {
      expect(page.localPath).toBe(`/${page.slug}/`);
      expect(page.sourceUrl).toBe(`https://www.ntc.eng.br/${page.slug}/`);
      expect(page.title.trim().length, page.slug).toBeGreaterThan(0);
    }
  });

  it('mantém o texto capturado e a associação com sua evidência pública', () => {
    expect(evidence).toHaveLength(pages.length);
    for (const page of pages) {
      const source = evidence.find((item) => item.slug === page.slug);
      expect(source, page.slug).toBeDefined();
      expect(source!.sourceUrl).toBe(page.sourceUrl);
      expect(source!.sourceSha256).toBe(page.sourceSha256);
      expect(source!.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(digest(source!.text), page.slug).toBe(source!.textSha256);
      expect(page.textSha256).toBe(source!.textSha256);
      expect(digest(source!.sourceText), page.slug).toBe(source!.sourceTextSha256);
      const capturedText = Array.from(walk(page.nodes))
        .filter((node) => node.type === 'text')
        .map((node) => node.text)
        .join('');
      expect(normalized(capturedText), page.slug).toBe(normalized(source!.sourceText));
    }
  });

  it('não transporta código ativo, campos de envio ou atributos executáveis do WordPress', () => {
    const assetPaths = new Set(assets.map((asset) => asset.localPath));
    for (const page of pages) {
      const ids: string[] = [];
      for (const node of walk(page.nodes)) {
        if (node.type === 'text') continue;
        expect(allowedTags.has(node.tag), `${page.slug}: ${node.tag}`).toBe(true);
        for (const name of Object.keys(node.attrs)) {
          expect(allowedAttributes.has(name), `${page.slug}: ${name}`).toBe(true);
        }
        if (node.attrs.id) ids.push(String(node.attrs.id));
        if (node.tag === 'img') {
          expect(assetPaths.has(String(node.attrs.src)), `${page.slug}: ${node.attrs.src}`).toBe(
            true,
          );
          expect(typeof node.attrs.alt).toBe('string');
        }
        if (!node.attrs.href) continue;
        const href = String(node.attrs.href);
        expect(href).not.toMatch(/[\u0000-\u0020\\]/);
        expect(href).not.toMatch(/^\/\//);
        const url = new URL(href, page.sourceUrl);
        expect(['https:', 'http:', 'mailto:', 'tel:']).toContain(url.protocol);
        expect(url.username).toBe('');
        expect(url.password).toBe('');
        expect(url.pathname).not.toMatch(/^\/(?:wp-admin|wp-login\.php)(?:\/|$)/);
      }
      expect(new Set(ids).size, `${page.slug}: IDs duplicados`).toBe(ids.length);
    }
  });

  it('resolve os links locais e as âncoras sem devolver páginas já migradas à produção', () => {
    const localPaths = new Set(['/', '/contato/', ...pagesByPath.keys()]);
    for (const page of pages) {
      for (const node of walk(page.nodes)) {
        if (node.type !== 'element' || !node.attrs.href) continue;
        const href = String(node.attrs.href);
        const url = new URL(href, page.sourceUrl);
        if (url.origin !== 'https://www.ntc.eng.br') continue;
        if (localPaths.has(url.pathname)) {
          expect(href, `${page.slug}: ${href}`).toMatch(/^(?:\/(?!\/)|#)/);
        }
        if (!href.startsWith('/') && !href.startsWith('#')) continue;
        if (url.pathname.startsWith('/images/')) continue;
        expect(localPaths.has(url.pathname), `${page.slug}: ${href}`).toBe(true);
        const target = pagesByPath.get(url.pathname);
        if (!url.hash || !target) continue;
        const targetIds = Array.from(walk(target.nodes))
          .filter((item) => item.type === 'element')
          .map((item) => String(item.attrs.id ?? ''));
        expect(targetIds, `${page.slug}: ${href}`).toContain(decodeURIComponent(url.hash.slice(1)));
      }
    }
  });

  it('preserva os bytes das imagens oficiais usadas no conteúdo local', () => {
    expect(assets.length).toBeGreaterThan(0);
    const usedImages = new Set(
      pages.flatMap((page) =>
        Array.from(walk(page.nodes))
          .filter((node) => node.type === 'element' && node.tag === 'img')
          .map((node) => (node.type === 'element' ? String(node.attrs.src) : '')),
      ),
    );
    for (const asset of assets) {
      expect(new URL(asset.sourceUrl).origin).toBe('https://www.ntc.eng.br');
      expect(asset.filename).toMatch(/^web\/public\/images\/content\/[a-zA-Z0-9._-]+$/);
      expect(asset.localPath).toBe(asset.filename.replace('web/public', ''));
      expect(asset.contentType).toMatch(/^image\/(?:jpeg|png|gif|webp)/);
      const data = readFileSync(resolve(root, asset.filename));
      expect(data.byteLength, asset.filename).toBe(asset.bytes);
      expect(digest(data), asset.filename).toBe(asset.sha256);
      usedImages.delete(asset.localPath);
    }
    expect([...usedImages], 'imagens sem procedência no manifesto').toEqual([]);
  });
});
