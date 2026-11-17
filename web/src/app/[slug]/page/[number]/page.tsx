import { notFound } from 'next/navigation';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
import { NEWS_ARCHIVE_PAGE_SIZE, newsArchivePosts } from '@/lib/archive';

export default async function ArchivePaginationPage({
  params,
}: {
  params: Promise<{ slug: string; number: string }>;
}) {
  const { slug, number } = await params;
  if (slug !== 'ultimas-noticias' || !/^[2-9][0-9]*$/.test(number)) notFound();

  const currentPage = Number(number);
  const posts = newsArchivePosts();
  const totalPages = Math.ceil(posts.length / NEWS_ARCHIVE_PAGE_SIZE);
  if (currentPage > totalPages) notFound();

  const pagePosts = posts.slice(
    (currentPage - 1) * NEWS_ARCHIVE_PAGE_SIZE,
    currentPage * NEWS_ARCHIVE_PAGE_SIZE,
  );
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/ultimas-noticias/">
            ← Últimas Notícias
          </Link>
          <h1>Últimas Notícias — página {currentPage}</h1>
        </div>
      </div>
      <div className="container content-section">
        <ArchiveListing selectedPosts={pagePosts} />
        <nav aria-label="Paginação das notícias">
          <Link
            className="text-link"
            href={
              currentPage === 2
                ? '/ultimas-noticias/'
                : `/ultimas-noticias/page/${currentPage - 1}/`
            }
          >
            ← Notícias mais recentes
          </Link>
          {currentPage < totalPages && (
            <Link className="text-link" href={`/ultimas-noticias/page/${currentPage + 1}/`}>
              Notícias anteriores →
            </Link>
          )}
        </nav>
      </div>
    </>
  );
}
