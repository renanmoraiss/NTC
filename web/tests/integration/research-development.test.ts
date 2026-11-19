import { describe, expect, it } from 'vitest';
import { getLocalContentPage, type ContentNode } from '@/data/local-content';
import { researchDevelopmentAreas } from '@/lib/research-development';

const page = getLocalContentPage('projeto-de-p-e-d');
if (!page) throw new Error('A página P&D não foi encontrada.');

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

describe('apresentação de Pesquisa e Desenvolvimento', () => {
  it('organiza os quatro eixos em 19 tópicos sem perder informações', () => {
    expect(researchDevelopmentAreas).toHaveLength(4);
    const counts = researchDevelopmentAreas.map((area) => area.topics.length);
    expect(counts).toEqual([4, 4, 4, 7]);
    const titles = researchDevelopmentAreas.map((area) => area.title);
    expect(new Set(titles).size).toBe(4);
    for (const area of researchDevelopmentAreas) {
      expect(area.description.trim().length).toBeGreaterThan(25);
    }
  });

  it('preserva os tópicos e a imagem do acervo institucional', () => {
    const source = textOf(page.nodes);
    for (const area of researchDevelopmentAreas) {
      expect(source).toContain(area.title);
      for (const topic of area.topics) {
        const original =
          topic === 'Serviços de Apoio Técnico' ? 'Serviçoes de Apoio Técnico' : topic;
        expect(source).toContain(original);
      }
    }
    expect(imageSources(page.nodes)).toContain('/images/content/ef74d7b74a2ffefd3de6.jpg');
  });
});
