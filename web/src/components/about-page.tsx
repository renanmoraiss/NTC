import Image from 'next/image';
import Link from 'next/link';
import { TeamDirectory } from './records-directory';
import { currentTeam } from '@/lib/current-team';
import ContactIcon from './contact-icon';
import { technicalVisuals } from '@/lib/technical-visuals';
import styles from './about-page.module.css';

const principles = [
  {
    label: 'Missão',
    text: 'Garantir a formação de Recursos Humanos de excelência com disseminação de conhecimentos para a Indústria e para a comunidade científica.',
  },
  {
    label: 'Visão',
    text: 'Ser reconhecido como o melhor centro de pesquisa e de transferência de tecnologia em materiais compósitos do país.',
  },
  {
    label: 'Valores',
    text: 'Atuar com ética, responsabilidade e respeito, sempre em busca de uma sociedade melhor.',
  },
] as const;

const coordinatorEducation = [
  'Engenheiro Mecânico pela Universidade Federal de Itajubá (UNIFEI).',
  'Mestre em Engenharia Aeronáutica e Mecânica pelo Instituto Tecnológico de Aeronáutica (ITA).',
  'Doutor em Engenharia Aeronáutica e Mecânica pelo ITA.',
] as const;

const coordinatorExperience = [
  'Engenheiro de desenvolvimento de produtos na Embraer (2001–2011).',
  'Professor Adjunto da Universidade Federal de Itajubá (UNIFEI).',
  'Coordenador do Programa de Pós-graduação em Engenharia Mecânica da UNIFEI.',
] as const;

export default function AboutPage() {
  const visual = technicalVisuals['quem-somos'];
  if (!visual) throw new Error('Imagem institucional de Quem Somos não cadastrada.');
  const coordinator = currentTeam.find(
    (member) => member.name === 'Antonio Carlos Ancelotti Junior',
  );
  if (!coordinator) throw new Error('Coordenador não cadastrado na equipe atual.');

  return (
    <>
      <header className={styles.hero}>
        <div className={`container ${styles.heroGrid}`}>
          <div className={styles.heroCopy}>
            <Link className={styles.backLink} href="/">
              ← Início
            </Link>
            <span className="eyebrow">Núcleo de Tecnologia em Compósitos · UNIFEI</span>
            <h1>Quem Somos</h1>
            <p className={styles.heroLead}>
              Pesquisa, desenvolvimento tecnológico e formação em materiais compósitos.
            </p>
            <div className={styles.heroActions}>
              <a href="#equipe-atual" className="button">
                Conheça a equipe <span aria-hidden="true">↓</span>
              </a>
              <a href="#identidade" className={styles.subtleLink}>
                Sobre o núcleo <span aria-hidden="true">→</span>
              </a>
            </div>
          </div>
          <figure className={styles.heroFigure}>
            <Image
              src={visual.src}
              alt={visual.alt}
              fill
              sizes="(max-width: 800px) 100vw, 45vw"
              priority
              className={styles.heroImage}
            />
          </figure>
        </div>
      </header>

      <section
        className={`container ${styles.identity}`}
        id="identidade"
        aria-labelledby="identidade-title"
      >
        <div className={styles.identityHeader}>
          <span className="eyebrow">O NTC</span>
          <h2 id="identidade-title">Ciência, tecnologia e desenvolvimento</h2>
          <p>
            O NTC foi criado em 2012 por financiamento FINEP, idealizado e coordenado pelo Prof. Dr.
            Antonio Carlos Ancelotti Junior. O núcleo atua com pesquisa e desenvolvimento de
            materiais compósitos de alta performance e possui recursos técnicos para caracterização
            de materiais, ensaios mecânicos, ensaios termomecânicos, análises térmicas, usinagem e
            fabricação de protótipos em pequena escala.
          </p>
          <Link href="/dt_gallery/quem-somos/" className={styles.galleryLink}>
            Conheça nossas instalações <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className={styles.principles}>
          {principles.map((item, index) => (
            <article className={styles.principle} key={item.label}>
              <span className={styles.principleIndex} aria-hidden="true">
                0{index + 1}
              </span>
              <h3>{item.label}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        className={`container ${styles.coordination}`}
        id="coordenacao"
        aria-labelledby="coordenacao-title"
      >
        <div className={styles.coordinationHeading}>
          <span className="eyebrow">Liderança acadêmica</span>
          <h2 id="coordenacao-title">Coordenação do NTC</h2>
          <p>
            Conheça a formação e a experiência profissional do professor que idealizou e coordenou o
            Núcleo de Tecnologia em Compósitos.
          </p>
        </div>
        <div className={styles.coordinatorCard}>
          <div className={styles.coordinatorPortrait}>
            <Image
              src="/images/content/07cfc1954448325f99d7.jpg"
              alt="Retrato institucional do Prof. Dr. Antonio Carlos Ancelotti Junior"
              width={280}
              height={280}
              sizes="(max-width: 650px) 100vw, 300px"
              className={styles.coordinatorImage}
            />
          </div>
          <div className={styles.coordinatorDetails}>
            <span className={styles.coordinatorRole}>Professor Doutor</span>
            <h3>Antonio Carlos Ancelotti Junior</h3>
            <div className={styles.coordinatorLinks}>
              <a href={`mailto:${coordinator.email}`} className={styles.coordinatorLink}>
                <ContactIcon name="mail" size={18} />
                <span>{coordinator.email}</span>
              </a>
              <a
                href={coordinator.lattes}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.coordinatorLink}
                aria-label="Currículo Lattes de Antonio Carlos Ancelotti Junior — abre em nova aba"
              >
                <ContactIcon name="lattes" size={18} />
                Currículo Lattes
              </a>
              {coordinator.linkedin && (
                <a
                  href={coordinator.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.coordinatorLink}
                  aria-label="LinkedIn de Antonio Carlos Ancelotti Junior — abre em nova aba"
                >
                  <ContactIcon name="linkedin" size={18} />
                  LinkedIn
                </a>
              )}
            </div>
            <div className={styles.coordinatorResume}>
              <div>
                <h4>Formação acadêmica</h4>
                <ul>
                  {coordinatorEducation.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Trajetória profissional e acadêmica</h4>
                <ul>
                  {coordinatorExperience.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className={`container ${styles.people}`}>
        <TeamDirectory />
      </div>

      <section className={styles.contactBand} aria-labelledby="participar-title">
        <div className={`container ${styles.contactLayout}`}>
          <div>
            <span className="eyebrow">Pesquisa e colaboração</span>
            <h2 id="participar-title">Faça parte do NTC</h2>
            <p>
              Interessado em conhecer oportunidades de participação em pesquisas e atividades do
              núcleo? Entre em contato para obter informações.
            </p>
          </div>
          <Link className="button" href="/contato/">
            Entre em contato <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
    </>
  );
}
