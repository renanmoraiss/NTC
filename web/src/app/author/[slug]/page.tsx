import { notFound } from 'next/navigation';
import Link from 'next/link';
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
          <h1>Publicações do NTC</h1>
        </div>
      </div>
      <div className="container content-section">
        <section className="institutional-panel" aria-label="Informações sobre as publicações">
          <h2>Publicações e datas</h2>
          <p>
            Consulte as publicações por data. A autoria individual é informada somente quando há
            identificação confirmada.
          </p>
        </section>
      </div>
    </>
  );
}
