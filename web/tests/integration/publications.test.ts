import { describe, expect, it } from 'vitest';
import { getLocalContentPage } from '@/data/local-content';
import { getPublicationRecords } from '@/lib/publications';

const page = getLocalContentPage('publicacoes');
if (!page) throw new Error('A página Publicações não foi encontrada.');
const publications = getPublicationRecords(page.nodes);

describe('normalização das publicações institucionais', () => {
  it('preserva todos os 44 trabalhos com título, autores, veículo e ano', () => {
    expect(publications).toHaveLength(44);
    expect(publications.map((item) => item.number)).toEqual(
      Array.from({ length: 44 }, (_, index) => index + 1),
    );
    for (const item of publications) {
      expect(item.title.trim().length).toBeGreaterThan(15);
      expect(item.authors.length).toBeGreaterThan(0);
      expect(item.authors.every((author) => author.name.trim().length > 0)).toBe(true);
      expect(item.source.trim().length).toBeGreaterThan(10);
      expect(item.year).toBeGreaterThanOrEqual(2007);
      expect(item.year).toBeLessThanOrEqual(2019);
    }
  });

  it('agrupa os trabalhos somente pelos anos identificados em suas próprias referências', () => {
    const counts = Object.fromEntries(
      [...new Set(publications.map((item) => item.year))].map((year) => [
        year,
        publications.filter((item) => item.year === year).length,
      ]),
    );
    expect(counts).toEqual({
      2007: 2,
      2009: 1,
      2010: 1,
      2014: 2,
      2015: 1,
      2016: 6,
      2017: 6,
      2018: 14,
      2019: 11,
    });
  });

  it('mantém os dados originais dos trabalhos e links Lattes dos autores', () => {
    expect(publications.at(0)?.title).toBe(
      'Heat Treatment and Lubrication Analysis of the Surface Integrity of Cold Extruded Metals',
    );
    expect(publications.at(0)?.year).toBe(2019);
    expect(publications.at(-1)?.year).toBe(2007);
    expect(publications.at(-1)?.title).toContain('Redes neurais artificiais aplicadas');
    const profiles = publications.flatMap((item) =>
      item.authors.flatMap((author) => (author.lattes ? [author.lattes] : [])),
    );
    expect(profiles.length).toBeGreaterThan(20);
    for (const href of profiles) {
      expect(href).toMatch(/^https?:\/\/lattes\.cnpq\.br\/\d+\/?$/);
    }
  });
});
