import { describe, expect, it } from 'vitest';
import { getLocalContentPage, type ContentNode } from '@/data/local-content';
import { characterizationServices } from '@/lib/material-characterization';

const page = getLocalContentPage('caracterizacao-de-materiais');
if (!page) throw new Error('A página Caracterização de Materiais não foi encontrada.');

function textOf(nodes: ContentNode[]): string {
  return nodes
    .map((node) => (node.type === 'text' ? node.text : textOf(node.children)))
    .join(' ')
    .replace(/\s+/g, ' ');
}

function imageSources(nodes: ContentNode[]): string[] {
  return nodes.flatMap((node) => {
    if (node.type === 'text') return [];
    return [
      ...(node.tag === 'img' && node.attrs.src ? [node.attrs.src] : []),
      ...imageSources(node.children),
    ];
  });
}

describe('apresentação de caracterização de materiais', () => {
  it('mantém quatro áreas e as 22 técnicas apresentadas ao público', () => {
    expect(characterizationServices).toHaveLength(4);
    const counts = characterizationServices.map((service) => service.techniques.length);
    expect(counts).toEqual([7, 5, 7, 3]);
    const titles = characterizationServices.map((service) => service.title);
    expect(new Set(titles).size).toBe(4);
    for (const service of characterizationServices) {
      expect(service.description.trim().length).toBeGreaterThan(25);
    }
  });

  it('preserva as modalidades técnicas e a fotografia presentes no conteúdo local', () => {
    const source = textOf(page.nodes);
    for (const service of characterizationServices) {
      expect(source).toContain(service.title);
      for (const technique of service.techniques) {
        // Corrige somente a grafia de estereoscopia na apresentação.
        const original = technique === 'Estereoscopia óptica' ? 'Esterescopia óptica' : technique;
        expect(source).toContain(original);
      }
    }
    expect(imageSources(page.nodes)).toContain('/images/content/7b3956b45d027332b991.jpg');
  });
});
