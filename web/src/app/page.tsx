import Image from 'next/image';
import { newsArchivePosts } from '@/lib/archive';
import { extractPostArticle } from '@/lib/post-article';
import Link from 'next/link';
import { homeContent, institution } from '@/lib/institutional-content';
import styles from './page.module.css';

export default function HomePage() {
  const feature = newsArchivePosts().find(
    (post) => post.slug === 'o-coordenador-do-ntc-apresenta-trabalho-em-congresso-nos-eua',
  );
  const cover = feature && extractPostArticle(feature)?.image?.attrs;
  return (
    <>
      <section className={styles.hero} aria-labelledby="titulo-home">
        <figure className={styles.heroFigure}>
          <Image
            src="/images/ntc-laboratory-4269.jpg"
            alt="Ferramenta de usinagem em contato com uma peça na bancada do NTC."
            fill
            sizes="100vw"
            preload
          />
        </figure>
        <div className="container">
          <div className={styles.heroContent}>
            <h1 id="titulo-home">
              Núcleo de Tecnologia em <span>Compósitos</span>
            </h1>
            <p>{institution.purpose}</p>
            <div className={styles.actions}>
              <Link href="/quem-somos/" className="button">
                Conheça o NTC <span aria-hidden="true">→</span>
              </Link>
              <a href="#laboratorios" className="button button-secondary">
                Nossos laboratórios <span aria-hidden="true">↓</span>
              </a>
            </div>
          </div>
        </div>
      </section>
      <div className={styles.quickLinks}>
        <div className={`container ${styles.quickGrid}`}>
          <Link href="/caracterizacao-de-materiais/">
            Caracterização de Materiais <b aria-hidden="true">→</b>
          </Link>
          <Link href="/equipamentos/">
            Equipamentos <b aria-hidden="true">→</b>
          </Link>
          <Link href="/contato/">
            Contato <b aria-hidden="true">→</b>
          </Link>
        </div>
      </div>
      <section
        id="laboratorios"
        className={`container ${styles.laboratoryDirectory}`}
        aria-labelledby="titulo-infraestrutura"
      >
        <div data-reveal="" className={styles.directoryIntro}>
          <span className="eyebrow">Infraestrutura</span>
          <h2 id="titulo-infraestrutura">Nossos laboratórios</h2>
          <p>{homeContent.infrastructure}</p>
          <Link className="text-link" href="/equipamentos/">
            Conheça os equipamentos →
          </Link>
        </div>
        <div className={styles.directoryGrid}>
          {homeContent.laboratories.map((lab) => (
            <Link key={lab.path} href={`/${lab.path}`} className={styles.directoryLink}>
              <span className={styles.directoryCode}>{lab.code}</span>
              <span className={styles.directoryName}>{lab.title}</span>
              <span className={styles.directoryArrow} aria-hidden="true">
                →
              </span>
            </Link>
          ))}
        </div>
      </section>
      <section className={styles.market} aria-labelledby="titulo-mercado">
        <div className="container">
          <div data-reveal="" className={styles.marketHeading}>
            <div>
              <span className="eyebrow">Atuação</span>
              <h2 id="titulo-mercado">O NTC no Mercado de Trabalho</h2>
            </div>
            <p>{homeContent.market}</p>
          </div>
          <div data-reveal="" className={styles.activities}>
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
            Com apoio da FAPEMIG, avançamos na modernização de equipamentos e na gestão da qualidade
            laboratorial. Em 2026, a preparação para os requisitos da ABNT NBR ISO/IEC 17025:2017
            permanecia em andamento, sem acreditação concluída.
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
          <h2 id="titulo-instalacoes">Instalações do NTC</h2>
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
          <div data-reveal="" className={styles.newsHeading}>
            <div>
              <span className="eyebrow">Notícias e atividades</span>
              <h2 id="titulo-noticias">Notícias</h2>
            </div>
            <Link className="text-link" href="/ultimas-noticias/">
              Todas as notícias <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className={styles.newsSpread}>
            {feature && cover?.src && (
              <article data-reveal="" className={styles.feature}>
                <Link href={feature.localPath}>
                  <Image
                    src={cover.src}
                    alt={cover.alt || ''}
                    width={cover.width || 1002}
                    height={cover.height || 501}
                    sizes="(max-width: 800px) 100vw, 50vw"
                  />
                  <time dateTime={feature.date.slice(0, 10)}>
                    {new Intl.DateTimeFormat('pt-BR', {
                      dateStyle: 'long',
                      timeZone: 'UTC',
                    }).format(new Date(feature.date))}
                  </time>
                  <h3>
                    {feature.title} <span aria-hidden="true">→</span>
                  </h3>
                </Link>
              </article>
            )}
            <div data-reveal="" className={styles.newsList}>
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
        </div>
      </section>
    </>
  );
}
