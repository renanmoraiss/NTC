import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { institution, homeContent } from '@/lib/institutional-content';
import { laboratoryPages } from '@/lib/laboratory-pages';
import { teamRecords, partnerCategoryDescriptions } from '@/lib/records';
import { technicalVisuals } from '@/lib/technical-visuals';

const bureaucraticPhrases =
  /que integram? o acervo|o perfil registra|a apresentação registra|os registros do (?:ntc|laboratório)|imagem do acervo|registro fotográfico preservado|informações apresentadas referem-se|esta página reúne referências editoriais/i;

describe('redação institucional direta', () => {
  it('descreve diretamente as atividades, laboratórios, imagens e perfis', () => {
    const text = [
      institution.purpose,
      homeContent.about,
      homeContent.infrastructure,
      homeContent.market,
      ...Object.values(laboratoryPages).map((page) => JSON.stringify(page)),
      ...teamRecords.map((person) => person.text ?? ''),
      ...Object.values(partnerCategoryDescriptions),
      ...Object.values(technicalVisuals).flatMap((visual) => [visual.alt, visual.caption]),
    ].join(' ');
    expect(text).not.toMatch(bureaucraticPhrases);
    expect(institution.purpose).toMatch(/^Buscamos/);
    expect(homeContent.about).toMatch(/^Conheça nossa equipe/);
  });

  it('elimina expressões de catalogação dos componentes públicos', () => {
    const paths = [
      '../../src/app/page.tsx',
      '../../src/app/acervo-historico/page.tsx',
      '../../src/app/author/[slug]/page.tsx',
      '../../src/components/institutional-page.tsx',
      '../../src/components/laboratory-content.tsx',
      '../../src/components/legacy-record.tsx',
      '../../src/components/research-development-content.tsx',
      '../../src/components/material-characterization-content.tsx',
      '../../src/lib/post-article.ts',
    ];
    for (const path of paths) {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\s+/g, ' ');
      expect(source, path).not.toMatch(bureaucraticPhrases);
    }
  });
});
