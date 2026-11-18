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
        <p>
          Esta página reúne referências editoriais do NTC. As publicações são apresentadas
          com suas respectivas datas, sem atribuição de autoria individual quando não houver
          identificação confirmada.
        </p>
        <p>
          <Link className="text-link" href="/acervo-historico/">
            Consultar todas as publicações →
          </Link>
        </p>
      </div>
    </>
  );
}
