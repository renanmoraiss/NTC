import Image from 'next/image';
import Link from 'next/link';
import { homeContent, institution } from '@/lib/institutional-content';
import styles from './page.module.css';
import { technicalVisuals } from '@/lib/technical-visuals';

export default function HomePage() {
  return (
    <>
      <section className={styles.hero} aria-labelledby="titulo-home">
        <div className={`container ${styles.heroGrid}`}>
          <div className={styles.heroContent}>
            <span className="eyebrow">Universidade Federal de Itajubá</span>
            <h1 id="titulo-home">
              Núcleo de Tecnologia em <span>Compósitos</span>
            </h1>
            <p>{institution.purpose}</p>
            <div className={styles.actions}>
              <Link href="/quem-somos/" className="button">
                Conheça o NTC <span aria-hidden="true">→</span>
              </Link>
              <Link href="#laboratorios" className="button button-secondary">
                Nossos laboratórios <span aria-hidden="true">↓</span>
              </Link>
            </div>
          </div>
          <figure className={styles.heroFigure}>
            <Image
              src="/images/ntc-laboratory-3133.jpg"
              alt="Amostras de tecidos escuros dispostas sobre uma bancada clara, em fotografia do acervo do NTC."
              width={3264}
              height={2448}
              sizes="(max-width: 800px) 100vw, 50vw"
              preload
            />
            <figcaption>
              <span>NTC / UNIFEI</span>
              <span>Acervo institucional</span>
            </figcaption>
          </figure>
        </div>
      </section>
      <div className={styles.quickLinks}>
        <div className={`container ${styles.quickGrid}`}>
          <Link href="/caracterizacao-de-materiais/">
            <span>01</span> Caracterização de Materiais <b aria-hidden="true">→</b>
          </Link>
          <Link href="/equipamentos/">
            <span>02</span> Equipamentos <b aria-hidden="true">→</b>
          </Link>
          <Link href="/contato/">
            <span>03</span> Contato <b aria-hidden="true">→</b>
          </Link>
        </div>
      </div>
      <section
        id="laboratorios"
        className={`container ${styles.infrastructure}`}
        aria-labelledby="titulo-infraestrutura"
      >
        <div className={styles.sectionIntro}>
          <span className="eyebrow">Infraestrutura</span>
          <h2 id="titulo-infraestrutura">Infraestrutura Física</h2>
          <p>{homeContent.infrastructure}</p>
          <Link className="text-link" href="/equipamentos/">
            Conheça os equipamentos <span aria-hidden="true">→</span>
          </Link>
          <figure className={styles.detailImage}>
            <Image
              src="/images/ntc-equipment-9566.jpg"
              alt="Detalhe de uma amostra curva entre os apoios de um equipamento de ensaio do acervo do NTC."
              width={3264}
              height={2448}
              sizes="(max-width: 800px) 100vw, 45vw"
            />
          </figure>
        </div>
        <div className={styles.labList}>
          <h3>Laboratórios</h3>
          {homeContent.laboratories.map((lab, i) => (
            <Link key={lab.path} href={`/${lab.path}`}>
              <span className={styles.index}>0{i + 1}</span>
              <span>{lab.title}</span>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
          <div className={styles.about}>
            <h3>Sobre o NTC</h3>
            <p>{homeContent.about}</p>
            <Link className="text-link" href="/quem-somos/">
              Leia mais <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
      <section className={`container ${styles.labGallery}`} aria-labelledby="gallery-title">
        <div className={styles.labGalleryTitle}>
          <span className="eyebrow">Tecnologias e pesquisa</span>
          <h2 id="gallery-title">Conheça os laboratórios</h2>
        </div>
        <div className={styles.labGalleryGrid}>
          {homeContent.laboratories.map((lab) => {
            const slug = lab.path.replaceAll('/', '');
            const visual = technicalVisuals[slug];
            return (
              <Link className={styles.labGalleryCard} href={`/${lab.path}`} key={lab.path}>
                {visual && (
                  <Image
                    src={visual.src}
                    alt={visual.alt}
                    width={720}
                    height={500}
                    sizes="(max-width:800px) 95vw, 45vw"
                  />
                )}
                <strong>
                  {lab.title}
                  <span aria-hidden="true">→</span>
                </strong>
              </Link>
            );
          })}
        </div>
      </section>
      <section className={styles.market} aria-labelledby="titulo-mercado">
        <div className="container">
          <div className={styles.marketHeading}>
            <div>
              <span className="eyebrow">Atuação</span>
              <h2 id="titulo-mercado">O NTC no Mercado de Trabalho</h2>
            </div>
            <p>{homeContent.market}</p>
          </div>
          <div className={styles.activities}>
            {homeContent.activities.map((item, i) => (
              <article key={item.title}>
                <span className={styles.activityNumber}>0{i + 1}</span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className={`container ${styles.updateBand}`} aria-labelledby="titulo-modernizacao">
        <div>
          <span className="eyebrow">NTC · informações documentadas em 2026</span>
          <h2 id="titulo-modernizacao">Infraestrutura e gestão em atualização</h2>
          <p>
            O projeto de estruturação e consolidação do NTC, com apoio da FAPEMIG, inclui
            modernização de equipamentos e ações de qualidade laboratorial. A preparação para os
            requisitos da ABNT NBR ISO/IEC 17025:2017 está em andamento, sem declaração de
            acreditação concluída.
          </p>
        </div>
        <nav aria-label="Atualizações institucionais de 2026">
          <Link className="text-link" href="/modernizacao-2026/">
            Conheça o projeto →
          </Link>
          <Link className="text-link" href="/gestao-da-qualidade/">
            Qualidade e imparcialidade →
          </Link>
          <Link className="text-link" href="/como-solicitar-servicos/">
            Como contratar ensaios →
          </Link>
        </nav>
      </section>
      <section className={`container ${styles.installations}`} aria-labelledby="titulo-instalacoes">
        <div>
          <span className="eyebrow">UNIFEI</span>
          <h2 id="titulo-instalacoes">Novas Instalações</h2>
          <p>{homeContent.installations}</p>
        </div>
        <div className={styles.researchLinks}>
          <Link href="/projetos/">
            Projetos <span aria-hidden="true">→</span>
          </Link>
          <Link href="/publicacoes/">
            Publicações <span aria-hidden="true">→</span>
          </Link>
          <Link href="/parceiros/">
            Parceiros <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
      <section className={styles.news} aria-labelledby="titulo-noticias">
        <div className="container">
          <div className={styles.newsHeading}>
            <div>
              <span className="eyebrow">Acervo institucional</span>
              <h2 id="titulo-noticias">Notícias</h2>
            </div>
            <Link className="text-link" href="/ultimas-noticias/">
              Todas as notícias <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className={styles.newsList}>
            {homeContent.news.map((item) => (
              <article key={item.path}>
                <time dateTime={item.isoDate}>{item.date}</time>
                <h3>
                  <Link href={`/${item.path}`}>
                    {item.title}
                    <span aria-hidden="true">→</span>
                  </Link>
                </h3>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className={styles.contactBand} aria-labelledby="titulo-contato">
        <div className={`container ${styles.contactInner}`}>
          <div>
            <span className="eyebrow">Contato</span>
            <h2 id="titulo-contato">Caracterização de Materiais</h2>
          </div>
          <Link className="button" href="/caracterizacao-de-materiais/">
            Consultar serviços e orçamento <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
    </>
  );
}
