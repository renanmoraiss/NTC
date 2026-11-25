import { localContentPages, type ContentNode } from '@/data/local-content';
import { editorialPages } from '@/lib/editorial-pages';
import { currentTeam } from '@/lib/current-team';
import { formerTeam } from '@/lib/team-history';
import {
  laboratoryHref,
  laboratoryTitle,
  physicalLaboratories,
  specificSoftware,
} from './report-infrastructure';
import { getLaboratoryPresentation } from './laboratory-presentation';

export type SearchKind = 'all' | 'page' | 'post';

export type SearchRecord = Readonly<{
  title: string;
  href: string;
  kind: 'page' | 'post';
  date?: string;
  excerpt: string;
}>;

type IndexedRecord = SearchRecord & Readonly<{ titleIndex: string; contentIndex: string }>;

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
}

function textFromNodes(nodes: readonly ContentNode[]): string {
  return nodes
    .map((node) => (node.type === 'text' ? node.text : textFromNodes(node.children)))
    .join(' ');
}

function conciseExcerpt(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 180) return normalized;
  return normalized.slice(0, 180).trimEnd() + '…';
}

const extraPages = [
  {
    title: 'Como Solicitar Serviços',
    href: '/como-solicitar-servicos/',
    text: 'O processo de prestação de serviços do NTC contempla avaliação da demanda, orçamento, formalização, execução técnica, relatório de resultados e encerramento financeiro.',
  },
  {
    title: 'Gestão da Qualidade e Imparcialidade',
    href: '/gestao-da-qualidade/',
    text: 'O NTC orienta suas atividades laboratoriais por princípios de competência técnica, confiabilidade dos resultados, ética, imparcialidade e proteção de informações de clientes.',
  },
  {
    title: 'Modernização do NTC 2025–2026',
    href: '/modernizacao-2026/',
    text: 'Com apoio da FAPEMIG, o NTC desenvolve ações para ampliar a infraestrutura e aperfeiçoar a prestação de serviços tecnológicos em materiais e estruturas.',
  },
  {
    title: 'Acervo histórico',
    href: '/acervo-historico/',
    text: 'Notícias, eventos, cursos e atividades históricas do NTC organizados por categoria e data.',
  },
] as const;

const aboutSearchText = [
  'Quem Somos',
  'Núcleo de Tecnologia em Compósitos UNIFEI',
  'Pesquisa, desenvolvimento tecnológico e formação em materiais compósitos',
  'Missão Visão Valores',
  'Equipe Atual',
  ...currentTeam.map((member) => member.name),
  'Membros Anteriores',
  ...formerTeam.map((member) => member.name),
  'Faça parte do NTC',
].join(' ');

const indexedRecords: readonly IndexedRecord[] = [
  ...localContentPages.map((page) => {
    const editorial = editorialPages[page.slug];
    const sourceText =
      page.slug === 'quem-somos'
        ? aboutSearchText
        : page.slug === 'equipamentos'
          ? [
              ...physicalLaboratories.map(laboratoryTitle),
              ...physicalLaboratories.flatMap((lab) => getLaboratoryPresentation(lab).highlights),
              ...specificSoftware.map((item) => item.name),
            ].join(' ')
          : textFromNodes(page.nodes);
    const editorialText = editorial
      ? [
          editorial.intro,
          ...editorial.sections.flatMap((section) => [
            section.title,
            ...(section.paragraphs ?? []),
            ...(section.items ?? []),
          ]),
        ].join(' ')
      : '';
    return {
      title: page.title,
      href: page.localPath,
      kind: page.kind,
      date: page.kind === 'post' ? page.date : undefined,
      excerpt: conciseExcerpt(sourceText || editorial?.intro || page.title),
      titleIndex: normalizeSearchText(page.title),
      contentIndex: normalizeSearchText([sourceText, editorialText].join(' ')),
    };
  }),
  ...physicalLaboratories.map((lab) => {
    const title = laboratoryTitle(lab);
    const details = [
      lab.description,
      ...getLaboratoryPresentation(lab).focus,
      ...getLaboratoryPresentation(lab).highlights,
    ].join(' ');
    return {
      title,
      href: laboratoryHref(lab),
      kind: 'page' as const,
      excerpt: conciseExcerpt(lab.description),
      titleIndex: normalizeSearchText(title),
      contentIndex: normalizeSearchText(details),
    };
  }),
  ...extraPages.map((page) => ({
    title: page.title,
    href: page.href,
    kind: 'page' as const,
    excerpt: page.text,
    titleIndex: normalizeSearchText(page.title),
    contentIndex: normalizeSearchText(page.text),
  })),
];

/** Busca local, determinística e sem requisições externas ou HTML proveniente da consulta. */
export function searchLocalContent(query: string, kind: SearchKind = 'all'): SearchRecord[] {
  const normalized = normalizeSearchText(query.slice(0, 100));
  if (!normalized) return [];
  const terms = normalized.split(' ').filter(Boolean);
  return indexedRecords
    .filter(
      (record) =>
        (kind === 'all' || record.kind === kind) &&
        terms.every(
          (term) => record.titleIndex.includes(term) || record.contentIndex.includes(term),
        ),
    )
    .map((record) => ({
      record,
      score:
        (record.titleIndex === normalized ? 100 : 0) +
        (record.titleIndex.startsWith(normalized) ? 50 : 0) +
        (terms.every((term) => record.titleIndex.includes(term)) ? 20 : 0) +
        (record.contentIndex.includes(normalized) ? 10 : 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.record.date ?? '').localeCompare(a.record.date ?? '') ||
        a.record.title.localeCompare(b.record.title, 'pt-BR'),
    )
    .map(({ record }) => ({
      title: record.title,
      href: record.href,
      kind: record.kind,
      date: record.date,
      excerpt: record.excerpt,
    }));
}

export function searchIndexSize(): number {
  return indexedRecords.length;
}
