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
          <h1>Arquivo editorial histórico</h1>
        </div>
      </div>
      <div className="container content-section">
        <p>
          O endereço desta conta editorial foi preservado, mas os dados públicos migrados não
          permitem confirmar a autoria de cada notícia. Para evitar atribuições incorretas, o
          conteúdo não é apresentado como se tivesse sido assinado por esta conta.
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
