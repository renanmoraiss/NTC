import type { Metadata } from 'next';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
import { archiveCategories, archivePosts } from '@/lib/archive';
import styles from '@/styles/archive-tools.module.css';

export const metadata: Metadata = { title: 'Todas as publicações' };

type Props = {
  searchParams: Promise<{ categoria?: string | string[]; ano?: string | string[] }>;
};

export default async function HistoricalArchivePage({ searchParams }: Props) {
  const params = await searchParams;
  const category =
    typeof params.categoria === 'string' && params.categoria in archiveCategories
      ? params.categoria
      : '';
  const allPosts = archivePosts();
  const years = [...new Set(allPosts.map((post) => post.date.slice(0, 4)))].sort().reverse();
  const year = typeof params.ano === 'string' && years.includes(params.ano) ? params.ano : '';
  const posts = archivePosts(category || undefined).filter(
    (post) => !year || post.date.startsWith(year),
  );

  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/">
            ← Home
          </Link>
          <h1>Todas as publicações</h1>
        </div>
      </div>
      <div className="container content-section">
        <p>
          Notícias, eventos, cursos e atividades do NTC organizados por categoria e data. As
          referências a integrantes, equipamentos e projetos correspondem ao período de cada
          publicação.
        </p>
        <p>
          Para encontrar uma palavra específica, utilize a{' '}
          <Link className="text-link" href="/busca/">
            busca no site →
          </Link>
        </p>
        <form method="get" action="/acervo-historico/" className={styles.filterForm}>
          <div className={styles.field}>
            <label htmlFor="archive-category">Categoria</label>
            <select id="archive-category" name="categoria" defaultValue={category}>
              <option value="">Todas as categorias</option>
              {Object.entries(archiveCategories).map(([slug, label]) => (
                <option value={slug} key={slug}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="archive-year">Ano</label>
            <select id="archive-year" name="ano" defaultValue={year}>
              <option value="">Todos os anos</option>
              {years.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <button className="button" type="submit">
            Filtrar →
          </button>
        </form>
        <section className={styles.results} aria-labelledby="archive-results-title">
          <h2 id="archive-results-title">
            {posts.length}{' '}
            {posts.length === 1 ? 'publicação encontrada' : 'publicações encontradas'}
          </h2>
          <ArchiveListing selectedPosts={posts} showPlaceholders />
        </section>
        <nav aria-label="Consultar arquivos por categoria">
          <p>Outros caminhos do acervo:</p>
          {Object.entries(archiveCategories).map(([slug, label]) => (
            <p key={slug}>
              <Link className="text-link" href={'/category/' + slug + '/'}>
                {label} →
              </Link>
            </p>
          ))}
        </nav>
      </div>
    </>
  );
}
