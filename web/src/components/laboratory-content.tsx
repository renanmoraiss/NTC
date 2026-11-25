import Image from 'next/image';
import { laboratoryPages, type LaboratorySlug } from '@/lib/laboratory-pages';
import styles from './laboratory-content.module.css';

export default function LaboratoryContent({ slug }: { slug: LaboratorySlug }) {
  const laboratory = laboratoryPages[slug];
  const introId = 'laboratory-intro-' + slug;
  const methodsId = 'laboratory-methods-' + slug;
  const photosId = 'laboratory-photos-' + slug;

  return (
    <div className={styles.page} data-presentation="laboratory" data-laboratory={slug}>
      <section className={styles.overview} aria-labelledby={introId}>
        <div className={styles.overviewText}>
          <span className={styles.eyebrow}>{laboratory.kicker}</span>
          <h2 id={introId}>{laboratory.heading}</h2>
          <p className={styles.lead}>{laboratory.introduction}</p>
          <p className={styles.context}>{laboratory.context}</p>
          <p className={styles.context}>
            A disponibilidade de cada técnica deve ser confirmada com o NTC.
          </p>
        </div>
        <aside className={styles.focusPanel} aria-label="Áreas de atuação">
          <span className={styles.focusLabel}>Principais frentes</span>
          <ul className={styles.focusList}>
            {laboratory.focus.map((item, index) => (
              <li key={item}>
                <span className={styles.focusIndex} aria-hidden="true">
                  0{index + 1}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <section className={styles.methods} aria-labelledby={methodsId}>
        <div data-reveal="" className={styles.sectionHeading}>
          <span className={styles.eyebrow}>Atividades laboratoriais</span>
          <h2 id={methodsId}>{laboratory.methodsTitle}</h2>
          <p>{laboratory.methodsDescription}</p>
        </div>
        <div className={styles.methodsGrid}>
          {laboratory.methods.map((method, index) => (
            <article data-reveal="" className={styles.methodCard} key={method.title}>
              <div className={styles.methodHeading}>
                <span className={styles.methodNumber} aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3>{method.title}</h3>
              </div>
              {method.description && (
                <p className={styles.methodDescription}>{method.description}</p>
              )}
              {method.groups && (
                <details className={styles.methodDetails}>
                  <summary>Aplicações e informações técnicas</summary>
                  {method.groups.map((group) => (
                    <div className={styles.methodGroup} key={group.label}>
                      <h4>{group.label}</h4>
                      <ul>
                        {group.items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </details>
              )}
            </article>
          ))}
        </div>
      </section>

      {laboratory.details && laboratory.details.length > 0 && (
        <section className={styles.details} aria-labelledby="laboratory-tools">
          <div data-reveal="" className={styles.sectionHeading}>
            <span className={styles.eyebrow}>Instrumentação e análise</span>
            <h2 id="laboratory-tools">Recursos de medição e interpretação</h2>
          </div>
          <div className={styles.detailsGrid}>
            {laboratory.details.map((detail) => (
              <article className={styles.detailCard} key={detail.title}>
                <h3>{detail.title}</h3>
                <p>{detail.description}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className={styles.gallery} aria-labelledby={photosId}>
        <div data-reveal="" className={styles.sectionHeading}>
          <span className={styles.eyebrow}>Infraestrutura</span>
          <h2 id={photosId}>Registros fotográficos</h2>
          <p>Fotografias dos laboratórios, equipamentos e atividades de pesquisa.</p>
        </div>
        <div className={styles.photoGrid}>
          {laboratory.photos.slice(0, 1).map((photo) => (
            <figure className={styles.photoFrame} key={photo.src}>
              <div className={styles.photo}>
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 960px) 50vw, 33vw"
                  className={styles.photoImage}
                />
              </div>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}
