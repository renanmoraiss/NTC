import { notFound } from 'next/navigation';
import Link from 'next/link';
import { archivePosts } from '@/lib/archive';
export default async function DatedArchivePage({
  params,
}: {
  params: Promise<{ slug: string; month: string; day: string }>;
}) {
  const { slug, month, day } = await params;
  if (
    !/^20\d{2}$/.test(slug) ||
    !/^(0[1-9]|1[0-2])$/.test(month) ||
    !/^(0[1-9]|[12]\d|3[01])$/.test(day)
  )
    notFound();
  const date = `${slug}-${month}-${day}`;
  if (!archivePosts().some((post) => post.date.startsWith(date))) notFound();
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/acervo-historico/">
            ← Acervo histórico
          </Link>
          <h1>
            Publicações de {day}/{month}/{slug}
          </h1>
        </div>
      </div>
      <div className="container content-section">
        <section className="institutional-panel" aria-label="Publicações na data selecionada">
          <h2>Registros da data</h2>
          <p>Publicações preservadas no acervo institucional para esta data.</p>
          <ul className="institutional-list">
            {archivePosts()
              .filter((post) => post.date.startsWith(date))
              .map((post) => (
                <li key={post.slug}>
                  <Link className="text-link" href={post.localPath}>
                    {post.title}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      </div>
    </>
  );
}
