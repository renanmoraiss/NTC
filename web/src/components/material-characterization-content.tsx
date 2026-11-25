import Image from 'next/image';
import { characterizationServices } from '@/lib/material-characterization';
import styles from './material-characterization-content.module.css';

export default function MaterialCharacterizationContent() {
  return (
    <div className={styles.page} data-presentation="material-characterization">
      <section className={styles.overview} aria-labelledby="characterization-introduction">
        <div className={styles.overviewText}>
          <span className={styles.eyebrow}>Compósitos Estruturais</span>
          <h2 id="characterization-introduction">
            Técnicas de Caracterização de Materiais Compósitos
          </h2>
          <p>
            Realizamos a caracterização de materiais compósitos, fibras de reforço e resinas
            poliméricas, com análises de matérias-primas e produtos.
          </p>
          <p>
            Nossas análises apoiam pesquisas e avaliações técnicas para empresas e indústrias,
            abrangendo propriedades físico-químicas, mecânicas, térmicas e termomecânicas.
          </p>
          <p>
            A relação de técnicas inclui métodos descritos em nossa atuação. A disponibilidade de
            cada ensaio e o escopo aplicável devem ser confirmados com o NTC.
          </p>
        </div>
        <figure className={styles.overviewFigure}>
          <Image
            src="/images/content/7b3956b45d027332b991.jpg"
            alt="Amostras de materiais compósitos estruturais"
            width={640}
            height={480}
            sizes="(max-width: 780px) 100vw, 420px"
            className={styles.overviewImage}
          />
          <figcaption>Compósitos estruturais</figcaption>
        </figure>
      </section>

      <section className={styles.services} aria-labelledby="characterization-services">
        <div className={styles.sectionHeading}>
          <h2 id="characterization-services">Nossos Serviços de Caracterização</h2>
        </div>
        <div className={styles.serviceGrid}>
          {characterizationServices.map((service) => (
            <article className={styles.serviceCard} key={service.title}>
              <h3>{service.title}</h3>
              <p>{service.description}</p>
              <ul aria-label={`Técnicas de ${service.title}`}>
                {service.techniques.map((technique) => (
                  <li key={technique}>{technique}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
