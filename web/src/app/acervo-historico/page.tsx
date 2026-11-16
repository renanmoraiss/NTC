import type { Metadata } from 'next';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
import { archiveCategories } from '@/lib/archive';
export const metadata: Metadata = { title: 'Todas as publicações' };
export default function HistoricalArchivePage() {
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
        <nav aria-label="Filtrar publicações por categoria">
          {Object.entries(archiveCategories).map(([slug, label]) => (
            <p key={slug}>
              <Link className="text-link" href={`/category/${slug}/`}>
                {label} →
              </Link>
            </p>
          ))}
        </nav>
        <ArchiveListing showPlaceholders />
      </div>
    </>
  );
}
