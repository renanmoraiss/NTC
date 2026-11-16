import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { homeContent } from '@/lib/institutional-content';
import { navigationDestinations } from '@/lib/navigation';

const root = resolve(process.cwd(), '..');
const readEvidence = (name: string) =>
  JSON.parse(readFileSync(resolve(root, 'docs/inventory', name), 'utf8'));
const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();

describe('preservação da base local contra evidência pública', () => {
  it('mantém literalmente os parágrafos transcritos da Home, normalizando apenas espaços', () => {
    const source = normalized(readEvidence('home-source.json').text);
    const texts = [
      homeContent.about,
      homeContent.infrastructure,
      homeContent.market,
      homeContent.installations,
      ...homeContent.activities.flatMap((item) => [item.title, item.text]),
    ];
    for (const text of texts) expect(source).toContain(normalized(text));
  });
  it('mantém os 16 destinos principais sem links fictícios', () => {
    const inventory = JSON.stringify(readEvidence('sitemaps.json'));
    const originalDestinations = navigationDestinations.filter(
      (item) =>
        ![
          '/como-solicitar-servicos/',
          '/gestao-da-qualidade/',
          '/modernizacao-2026/',
          '/acervo-historico/',
        ].includes(item.href),
    );
    expect(originalDestinations).toHaveLength(16);
    for (const item of originalDestinations) {
      const url = new URL(item.href, 'https://www.ntc.eng.br/');
      expect(url.origin).toBe('https://www.ntc.eng.br');
      expect(url.hash).toBe('');
      expect(inventory).toContain(url.href);
    }
  });
  it('preserva os originais oficiais baixados sem modificação binária', () => {
    const manifest = readEvidence('downloaded-assets.json') as {
      assets: { filename: string; sha256: string }[];
    };
    expect(manifest.assets.length).toBeGreaterThanOrEqual(6);
    for (const asset of manifest.assets) {
      const digest = createHash('sha256')
        .update(readFileSync(resolve(root, asset.filename)))
        .digest('hex');
      expect(digest, asset.filename).toBe(asset.sha256);
    }
  });
});
