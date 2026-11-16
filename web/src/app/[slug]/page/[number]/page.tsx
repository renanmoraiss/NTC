import { notFound } from 'next/navigation';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
export default async function ArchivePaginationPage({
  params,
}: {
  params: Promise<{ slug: string; number: string }>;
}) {
  const { slug, number } = await params;
  if (
    !['cursos', 'eventos', 'ultimas-noticias'].includes(slug) ||
    !/^\d+$/.test(number) ||
    +number < 2 ||
    +number > 20
  )
    notFound();
  const category =
    slug === 'eventos' ? 'eventos' : slug === 'cursos' ? 'cursos' : 'ultimas-noticias';
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href={`/${slug}/`}>
            ← Voltar
          </Link>
          <h1>
            Arquivo: {slug.replaceAll('-', ' ')} (página {number})
          </h1>
        </div>
      </div>
      <div className="container content-section">
        <p>Todas as publicações da categoria estão reunidas nesta listagem.</p>
        <ArchiveListing category={category} showPlaceholders />
      </div>
    </>
  );
}
