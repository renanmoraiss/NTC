import { type ReactNode } from 'react';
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

export default function CuratedPage({
  data,
  beforeSections,
  sectionHeading,
}: {
  data: CuratedPageData;
  beforeSections?: ReactNode;
  sectionHeading?: string;
}) {
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <h1>{data.title}</h1>
        </div>
      </div>
      <div className="container page-visual-shell">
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
      <div className={`container ${styles.main}`} data-presentation={data.presentation}>
        <div className={styles.introPanel}>
          <span className="eyebrow">{data.eyebrow}</span>
          <p className={styles.lede}>{data.introduction}</p>
        </div>
        {beforeSections}
        {sectionHeading && (
          <div className={styles.sectionHeading}>
            <h2>{sectionHeading}</h2>
          </div>
        )}
        <div className={styles.grid} data-presentation={data.presentation ?? 'principles'}>
          {data.sections.map((part, index) => (
            <section className={styles.card} key={part.title}>
              <span className={styles.cardNumber} aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2>
                {data.presentation === 'steps' ? part.title.replace(/^\d+\.\s*/, '') : part.title}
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
