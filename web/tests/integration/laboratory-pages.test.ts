import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { laboratoryPages, laboratorySlugs, isLaboratorySlug } from '@/lib/laboratory-pages';
import { technicalVisuals } from '@/lib/technical-visuals';

describe('apresentações institucionais dos quatro laboratórios', () => {
  it('mantém somente as quatro páginas solicitadas e seus métodos documentados', () => {
    expect(laboratorySlugs).toHaveLength(4);
    expect(new Set(laboratorySlugs).size).toBe(4);
    expect(Object.keys(laboratoryPages).sort()).toEqual([...laboratorySlugs].sort());
    expect(isLaboratorySlug('analise-termica')).toBe(true);
    expect(isLaboratorySlug('caracterizacao-de-materiais')).toBe(false);
    for (const [slug, methods] of [
      ['analise-termica', 4],
      ['processamento-e-fabricacao', 6],
      ['ensaios-mecanicos', 4],
      ['ensaios-nao-destrutivos', 4],
    ] as const) {
      const page = laboratoryPages[slug];
      expect(page.introduction.length, slug).toBeGreaterThan(80);
      expect(page.context.length, slug).toBeGreaterThan(80);
      expect(page.focus).toHaveLength(3);
      expect(page.methods, slug).toHaveLength(methods);
      expect(new Set(page.methods.map((method) => method.title)).size).toBe(methods);
      expect(page.methods.every((method) => method.description)).toBe(true);
      expect(technicalVisuals[slug]?.src).toMatch(/^\/images\//);
    }
  });

  it('não apresenta orçamento ou atendimento como chamada comercial', () => {
    for (const slug of laboratorySlugs) {
      const page = laboratoryPages[slug];
      const text = JSON.stringify(page);
      expect(text, slug).not.toMatch(/solicite um orçamento|solicitar orçamento/i);
      expect(text, slug).not.toMatch(/atendimento técnico|fale com o ntc/i);
      expect(page).not.toHaveProperty('action');
      for (const method of page.methods) {
        for (const group of method.groups ?? []) {
          expect(group.items.length).toBeGreaterThan(0);
          expect(new Set(group.items).size).toBe(group.items.length);
        }
      }
    }
  });

  it('preserva fotografias locais com texto alternativo em cada laboratório', () => {
    for (const [slug, amount] of [
      ['analise-termica', 1],
      ['processamento-e-fabricacao', 3],
      ['ensaios-mecanicos', 4],
      ['ensaios-nao-destrutivos', 3],
    ] as const) {
      const page = laboratoryPages[slug];
      expect(page.photos).toHaveLength(amount);
      expect(new Set(page.photos.map((photo) => photo.src)).size).toBe(amount);
      for (const photo of page.photos) {
        expect(photo.src).toMatch(/^\/images\/content\/[a-z0-9]+\.(?:png|jpe?g)$/);
        expect(photo.alt.length).toBeGreaterThan(30);
        const imagePath = new URL('../../public' + photo.src, import.meta.url);
        expect(existsSync(imagePath), photo.src).toBe(true);
      }
    }
  });
});
