import Link from 'next/link';
import styles from './curated-page.module.css';
import TechnicalVisual from './technical-visual';

export type CuratedSection = { title: string; paragraphs?: string[]; items?: string[] };
export type CuratedPageData = {
  title: string;
  eyebrow: string;
  introduction: string;
  sections: CuratedSection[];
  attribution: string;
  related: { label: string; href: string }[];
};

export default function CuratedPage({ data }: { data: CuratedPageData }) {
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link className="text-link" href="/">
            ← Home
          </Link>
          <h1>{data.title}</h1>
        </div>
      </div>
      <div className="container">
        <TechnicalVisual
          slug={
            data.title.includes('Qualidade')
              ? 'gestao-da-qualidade'
              : data.title.startsWith('Como Solicitar')
                ? 'como-solicitar-servicos'
                : 'modernizacao-2026'
          }
        />
      </div>
      <div className={`container ${styles.main}`}>
        <span className="eyebrow">{data.eyebrow}</span>
        <p className={styles.lede}>{data.introduction}</p>
        <div className={styles.grid}>
          {data.sections.map((part) => (
            <section className={styles.card} key={part.title}>
              <h2>{part.title}</h2>
              {part.paragraphs?.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {part.items && (
                <ul>
                  {part.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <p className={styles.attribution}>
          <strong>Base informativa:</strong> {data.attribution}.{' '}
        </p>
        <nav className={styles.related} aria-label="Conteúdo relacionado">
          {data.related.map((item) => (
            <Link key={item.href} className="text-link" href={item.href}>
              {item.label} →
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}
