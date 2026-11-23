import { notFound } from 'next/navigation';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
import { archiveCategories, isArchiveCategory } from '@/lib/archive';
export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isArchiveCategory(slug)) notFound();
  const title = archiveCategories[slug];
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/acervo-historico/">
            ← Todas as publicações
          </Link>
          <h1>{title}</h1>
        </div>
      </div>
      <div className="container content-section">
        <div className="institutional-panel">
          <h2>Publicações da categoria</h2>
          <p>Publicações classificadas como {title.toLowerCase()}.</p>
        </div>
        <ArchiveListing category={slug} />
      </div>
    </>
  );
}
