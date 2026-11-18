import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localContentPages } from '@/data/local-content';
import { teamRecords, partnerRecords, galleryImages } from '@/lib/records';
import { technicalVisuals } from '@/lib/technical-visuals';
import { legacyItems } from '@/lib/legacy-taxonomies';
import { mapOriginalHref } from '../helpers/legacy-link-map';

const root = resolve(process.cwd(), '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const exists = (path: string) => existsSync(resolve(root, path));

describe('migração integrada sem dependência do endereço anterior', () => {
  it('preserva as 24 notícias na captura e publica apenas os 18 registros com conteúdo', () => {
    const snapshot = JSON.parse(read('docs/inventory/wordpress-snapshot.json')) as {
      pages: { kind: string }[];
    };
    expect(snapshot.pages.filter((item) => item.kind === 'page')).toHaveLength(14);
    expect(snapshot.pages.filter((item) => item.kind === 'post')).toHaveLength(24);
    expect(localContentPages.filter((item) => item.kind === 'page')).toHaveLength(14);
    expect(localContentPages.filter((item) => item.kind === 'post')).toHaveLength(18);
  });
  it('dispõe de 14 perfis e galeria de 17 marcas identificadas', () => {
    expect(teamRecords).toHaveLength(14);
    expect(
      legacyItems('dt_team').every((slug) => teamRecords.some((item) => item.slug === slug)),
    ).toBe(true);
    expect(partnerRecords).toHaveLength(17);
    expect(partnerRecords.every((item) => item.image.startsWith('/images/'))).toBe(true);
    expect(galleryImages.length).toBeGreaterThanOrEqual(4);
  });
  it('usa fotografias reais locais em todas as 14 páginas institucionais', () => {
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
  it('não exibe prévia, consulta ao WordPress ou botão para site original', () => {
    const visibleFiles = [
      'web/src/app/layout.tsx',
      'web/src/app/contato/page.tsx',
      'web/src/components/site-footer.tsx',
      'web/src/components/institutional-page.tsx',
      'web/src/components/legacy-record.tsx',
      'web/src/app/not-found.tsx',
      'web/src/app/author/[slug]/page.tsx',
      'web/src/app/acervo-historico/page.tsx',
    ];
    for (const file of visibleFiles) {
      expect(read(file), file).not.toMatch(
        /prévia local|consultar.{0,20}original|site (?:antigo|oficial)|WordPress antigo/i,
      );
      expect(read(file), file).not.toContain('href="https://www.ntc.eng.br');
    }
  });
  it('mapeia imagens e links da origem para recursos internos sem link morto', () => {
    expect(mapOriginalHref('https://www.ntc.eng.br/dt_team/olivia-raponi/')).toBe(
      '/dt_team/olivia-raponi/',
    );
    expect(mapOriginalHref('https://www.ntc.eng.br/quem-somos/')).toBe('/quem-somos/');
    expect(mapOriginalHref('https://www.ntc.eng.br/nao-existe/')).toBeUndefined();
    expect(mapOriginalHref('https://www.ntc.eng.br/wp-content/uploads/2017/02/Pocket_AE.jpg')).toBe(
      '/images/content/57dec6f6950891b9b144.jpg',
    );
  });
});
