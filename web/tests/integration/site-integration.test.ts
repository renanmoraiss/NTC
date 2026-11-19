import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localContentPages } from '@/data/local-content';
import { teamRecords, partnerRecords, galleryImages } from '@/lib/records';
import { technicalVisuals } from '@/lib/technical-visuals';
import { legacyItemExists, legacyItems } from '@/lib/legacy-taxonomies';

const root = resolve(process.cwd(), '..');
const exists = (path: string) => existsSync(resolve(root, path));
const routes = JSON.parse(
  readFileSync(resolve(root, 'web/tests/fixtures/route-paths.json'), 'utf8'),
) as string[];

describe('integração de conteúdo sem servidor ou CMS externo', () => {
  it('mantém as páginas e matérias incorporadas ao projeto', () => {
    expect(localContentPages.filter((page) => page.kind === 'page')).toHaveLength(14);
    expect(localContentPages.filter((page) => page.kind === 'post')).toHaveLength(18);
    expect(localContentPages.every((page) => page.localPath.startsWith('/'))).toBe(true);
  });
  it('dispõe dos perfis e das imagens locais de parceiros', () => {
    expect(teamRecords).toHaveLength(14);
    expect(
      legacyItems('dt_team').every((slug) => teamRecords.some((item) => item.slug === slug)),
    ).toBe(true);
    expect(partnerRecords).toHaveLength(17);
    expect(partnerRecords.every((item) => item.image.startsWith('/images/'))).toBe(true);
    expect(galleryImages.length).toBeGreaterThanOrEqual(4);
  });
  it('usa recursos de imagem internos nas páginas e diretórios', () => {
    const institutional = localContentPages.filter((item) => item.kind === 'page');
    for (const page of institutional) {
      expect(technicalVisuals[page.slug]?.src, page.slug).toMatch(/^\/images\//);
    }
    const assets = [
      ...Object.values(technicalVisuals).map((image) => image.src),
      ...partnerRecords.map((partner) => partner.image),
      ...galleryImages.map((image) => image.src),
    ];
    for (const src of new Set(assets)) expect(exists(`web/public${src}`), src).toBe(true);
  });
  it('não disponibiliza a página de galeria removida', () => {
    expect(routes).not.toContain('/dt_gallery/quem-somos/');
    expect(legacyItemExists('dt_gallery', 'quem-somos')).toBe(false);
    expect(exists('web/src/app/dt_gallery/[slug]/page.tsx')).toBe(false);
  });

  it('preserva os caminhos publicados sem qualquer redirecionamento à origem antiga', () => {
    expect(routes).toHaveLength(82);
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes.every((path) => path.startsWith('/') && !path.startsWith('//'))).toBe(true);
    for (const kind of ['dt_team', 'dt_logos']) {
      expect(exists(`web/src/app/${kind}/[slug]/page.tsx`)).toBe(true);
    }
  });
});
