import Image from 'next/image';
import { researchDevelopmentAreas } from '@/lib/research-development';
import styles from './research-development-content.module.css';

export default function ResearchDevelopmentContent() {
  return (
    <div className={styles.page} data-presentation="research-development">
      <section
        className={styles.overview}
        aria-labelledby="ped-introduction"
        data-scroll-reveal="block"
      >
        <div className={styles.overviewText}>
          <span className={styles.eyebrow}>Pesquisa &amp; Desenvolvimento</span>
          <h2 id="ped-introduction">Projetos de Inovação Tecnológica</h2>
          <p>
            Desenvolvemos projetos de pesquisa e desenvolvimento que conectam ciência, tecnologia e
            desafios da engenharia, com foco na inovação e na aplicação de conhecimentos técnicos.
          </p>
          <p>
            Atuamos em áreas como petróleo e gás, indústria aeronáutica, energia e próteses
            ortopédicas, com desenvolvimento experimental e transferência de tecnologia.
          </p>
        </div>
        <figure className={styles.overviewFigure}>
          <Image
            src="/images/content/ef74d7b74a2ffefd3de6.jpg"
            alt="Atividade laboratorial de pesquisa e desenvolvimento em materiais compósitos"
            width={640}
            height={480}
            sizes="(max-width: 860px) 100vw, 430px"
            className={styles.overviewImage}
          />
          <figcaption>Pesquisa e desenvolvimento em materiais compósitos</figcaption>
        </figure>
      </section>

      <section className={styles.services} aria-labelledby="ped-areas">
        <header className={styles.sectionHeading} data-scroll-reveal="block">
          <h2 id="ped-areas">Serviços de P&amp;D</h2>
          <p>
            Nossas atividades incluem pesquisa, aplicações tecnológicas, planejamento e
            desenvolvimento de projetos de inovação.
          </p>
        </header>
        <div className={styles.areaGrid}>
          {researchDevelopmentAreas.map((area) => (
            <article className={styles.areaCard} key={area.title} data-scroll-reveal="item">
              <h3>{area.title}</h3>
              <p>{area.description}</p>
              <ul aria-label={`Tópicos de ${area.title}`}>
                {area.topics.map((topic) => (
                  <li key={topic}>{topic}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
