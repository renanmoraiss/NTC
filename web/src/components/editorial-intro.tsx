import Link from 'next/link';
import { editorialPages } from '@/lib/editorial-pages';
import styles from './editorial-intro.module.css';

export default function EditorialIntro({ slug }: { slug: string }) {
  const update = editorialPages[slug];
  if (!update) return null;
  return (
    <section className={styles.wrapper} aria-label="Informações revisadas para 2026">
      <p className={styles.eyebrow}>{update.kicker}</p>
      <p className={styles.intro}>{update.intro}</p>
      <div className={styles.sections}>
        {update.sections.map((section) => (
          <section key={section.title} className={styles.section}>
            <h2>{section.title}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.items && (
              <ul>
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {update.action &&
        (update.action.href.startsWith('https://') ? (
          <a className="button" href={update.action.href} rel="noopener noreferrer">
            {update.action.label} <span aria-hidden="true">↗</span>
          </a>
        ) : (
          <Link className="button" href={update.action.href}>
            {update.action.label} <span aria-hidden="true">→</span>
          </Link>
        ))}
      <p className={styles.source}>
        Referências: {update.source} Textos de atualização sujeitos à homologação institucional.
      </p>
    </section>
  );
}
