import Image from 'next/image';
import Link from 'next/link';
import { TeamDirectory } from './records-directory';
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

export default function AboutPage() {
  const visual = technicalVisuals['quem-somos'];
  if (!visual) throw new Error('Imagem institucional de Quem Somos não cadastrada.');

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
              <Link href="#equipe-atual" className="button">
                Conheça a equipe <span aria-hidden="true">↓</span>
              </Link>
              <Link href="#identidade" className={styles.subtleLink}>
                Sobre o núcleo <span aria-hidden="true">→</span>
              </Link>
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
