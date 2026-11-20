import { describe, expect, it } from 'vitest';
import { institution, homeContent } from '@/lib/institutional-content';
import { laboratoryPages, laboratorySlugs } from '@/lib/laboratory-pages';
import { teamRecords } from '@/lib/records';

describe('voz institucional nas apresentações do site', () => {
  it('apresenta a atuação do NTC na primeira pessoa, sem linguagem de catálogo externo', () => {
    expect(institution.purpose).toMatch(/^Nossa atuação /);
    expect(homeContent.infrastructure).toMatch(/^Contamos com /);
    expect(homeContent.market).toMatch(/^Nossas atividades /);

    for (const slug of laboratorySlugs) {
      const page = laboratoryPages[slug];
      expect(page.context).not.toMatch(
        /os registros do NTC|acervo do NTC|registros do laboratório/i,
      );
      expect(page.methodsDescription).not.toMatch(/acervo|registros do laboratório/i);
      expect(page.photos.length).toBeGreaterThan(0);
      for (const photo of page.photos) {
        expect(photo.alt).not.toMatch(/no acervo|registro fotográfico/i);
      }
    }
  });

  it('descreve pessoas por suas atividades, sem narrar a consulta aos registros', () => {
    const biographies = teamRecords.flatMap((person) => (person.text ? [person.text] : []));
    expect(biographies.length).toBeGreaterThan(0);

    for (const biography of biographies) {
      expect(biography).not.toMatch(
        /(?:o perfil|a apresentação|o currículo|a notícia|o perfil de arquivo|uma publicação|as notícias) (?:registra|descreve|apresenta|destaca)/i,
      );
    }
  });
});
