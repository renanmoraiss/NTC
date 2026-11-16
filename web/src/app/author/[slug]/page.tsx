import { notFound } from 'next/navigation';
import Link from 'next/link';
import ArchiveListing from '@/components/archive-listing';
export default async function AuthorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!['ntc-adm', 'ntc-admin', 'ntc-engenharia'].includes(slug)) notFound();
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/acervo-historico/">
            ← Todas as publicações
          </Link>
          <h1>Publicações históricas do NTC</h1>
        </div>
      </div>
      <div className="container content-section">
        <p>Publicações assinadas por esta conta editorial, organizadas por data.</p>
        <ArchiveListing showPlaceholders />
      </div>
    </>
  );
}
