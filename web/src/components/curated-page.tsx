import Link from 'next/link';
import styles from './curated-page.module.css';
import TechnicalVisual from './technical-visual';

export type CuratedSection = { title: string; paragraphs?: string[]; items?: string[] };
export type CuratedPageData = {
  title: string;
  eyebrow: string;
  introduction: string;
  sections: CuratedSection[];
  presentation?: 'steps' | 'principles' | 'programme';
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
        <div className={styles.introPanel}>
          <span className="eyebrow">{data.eyebrow}</span>
          <p className={styles.lede}>{data.introduction}</p>
        </div>
        <div className={styles.grid} data-presentation={data.presentation ?? 'principles'}>
          {data.sections.map((part, index) => (
            <section className={styles.card} key={part.title}>
              <span className={styles.cardNumber} aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2>
                {data.presentation === 'steps'
                  ? part.title.replace(/^\d+\.\s*/, '')
                  : part.title}
              </h2>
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
      </div>
    </>
  );
}
