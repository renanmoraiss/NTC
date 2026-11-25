import { describe, expect, it } from 'vitest';
import { normalizeSearchText, searchIndexSize, searchLocalContent } from '@/lib/search';

describe('busca local do conteúdo capturado', () => {
  it('indexa os conteúdos publicados e as dez páginas complementares sem duplicar rotas', () => {
    expect(searchIndexSize()).toBe(42);
    const allMatches = searchLocalContent('ntc');
    expect(new Set(allMatches.map((record) => record.href)).size).toBe(allMatches.length);
  });

  it('aceita acentos, maiúsculas e múltiplos termos', () => {
    expect(normalizeSearchText('  Análise   Térmica ')).toBe('analise termica');
    const accented = searchLocalContent('ANÁLISE TÉRMICA', 'page');
    const plain = searchLocalContent('analise termica', 'page');
    expect(plain).toEqual(accented);
    expect(plain.some((record) => record.href === '/analise-termica/')).toBe(true);
  });

  it('respeita os filtros e encontra as páginas editoriais de 2026', () => {
    const news = searchLocalContent('menção honrosa', 'post');
    expect(news.some((record) => record.kind === 'post')).toBe(true);
    expect(news.every((record) => record.kind === 'post')).toBe(true);
    const institutional = searchLocalContent('FAPEMIG', 'page');
    expect(institutional.some((record) => record.href === '/modernizacao-2026/')).toBe(true);
    expect(institutional.every((record) => record.kind === 'page')).toBe(true);
  });

  it('indexa a página institucional atual sem recuperar a lista antiga oculta', () => {
    expect(
      searchLocalContent('Thiago de Freitas Silvano', 'page').some(
        (record) => record.href === '/quem-somos/',
      ),
    ).toBe(true);
    expect(
      searchLocalContent('Bruno Antonieto', 'page').some(
        (record) => record.href === '/quem-somos/',
      ),
    ).toBe(true);
    expect(
      searchLocalContent('Undergraduate', 'page').some((record) => record.href === '/quem-somos/'),
    ).toBe(false);
    const about = searchLocalContent('quem somos', 'page').find(
      (record) => record.href === '/quem-somos/',
    );
    expect(about?.excerpt).toContain('Quem Somos');
    expect(about?.excerpt).not.toContain('Faça parte do NTC!');
  });

  it('retorna vazio para consultas sem conteúdo e não inclui URLs de produção', () => {
    expect(searchLocalContent('')).toEqual([]);
    expect(searchLocalContent('zzzxxyyconteudoinexistente')).toEqual([]);
    expect(searchLocalContent('ntc').every((record) => /^\/(?!\/)/.test(record.href))).toBe(true);
  });
});
