import type { Metadata } from 'next';
import Link from 'next/link';
import { searchLocalContent, type SearchKind } from '@/lib/search';
import styles from '@/styles/archive-tools.module.css';

export const metadata: Metadata = { title: 'Busca no NTC' };

type Props = {
  searchParams: Promise<{ q?: string | string[]; tipo?: string | string[] }>;
};

function publicationDate(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(value.slice(0, 10) + 'T12:00:00Z'),
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  const kind: SearchKind = params.tipo === 'page' || params.tipo === 'post' ? params.tipo : 'all';
  const results = searchLocalContent(query, kind);

  return (
    <>
      <header className="page-heading">
        <div className="container">
          <Link href="/" className="text-link">
            ← Início
          </Link>
          <h1>Busca no NTC</h1>
          <p>Pesquise páginas institucionais, notícias e publicações preservadas no site.</p>
        </div>
      </header>
      <div className="container content-section">
        <form role="search" action="/busca/" method="get" className={styles.filterForm}>
          <div className={styles.field}>
            <label htmlFor="search-query">O que deseja encontrar?</label>
            <input
              id="search-query"
              name="q"
              type="search"
              placeholder="Ex.: ensaios mecânicos"
              defaultValue={query}
              maxLength={100}
              required
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="search-kind">Tipo de conteúdo</label>
            <select id="search-kind" name="tipo" defaultValue={kind}>
              <option value="all">Todos</option>
              <option value="page">Páginas institucionais</option>
              <option value="post">Notícias e publicações</option>
            </select>
          </div>
          <button className="button" type="submit">
            Pesquisar →
          </button>
        </form>
        {query ? (
          <section className={styles.results} aria-labelledby="search-results-title">
            <h2 id="search-results-title">
              {results.length} {results.length === 1 ? 'resultado' : 'resultados'} para “{query}”
            </h2>
            {results.length ? (
              <ul className={styles.resultList}>
                {results.map((result) => (
                  <li key={result.href}>
                    <p className={styles.resultMeta}>
                      {result.kind === 'post' ? 'Publicação histórica' : 'Página institucional'}
                      {result.date ? ' · ' + publicationDate(result.date) : ''}
                    </p>
                    <h3>
                      <Link href={result.href}>{result.title}</Link>
                    </h3>
                    <p>{result.excerpt}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                Nenhum conteúdo encontrado. Tente palavras diferentes ou pesquise em todos os tipos
                de conteúdo.
              </p>
            )}
          </section>
        ) : (
          <p className={styles.guidance}>
            Digite uma palavra ou expressão para consultar o conteúdo local, sem acessar o site
            antigo. Também é possível{' '}
            <Link href="/acervo-historico/">explorar o acervo histórico</Link>.
          </p>
        )}
      </div>
    </>
  );
}
