import Image from 'next/image';
import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import { newsArchivePosts } from '@/lib/archive';
import { extractPostArticle } from '@/lib/post-article';
import Link from 'next/link';
import { homeContent, institution } from '@/lib/institutional-content';
import styles from './page.module.css';

export const metadata: Metadata = canonicalMetadata('/');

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
              <Link prefetch={false} href="/quem-somos/" className="button">
                Conheça o NTC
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
          <Link prefetch={false} href="/caracterizacao-de-materiais/">
            Caracterização de Materiais
          </Link>
          <Link prefetch={false} href="/equipamentos/">
            Equipamentos
          </Link>
          <Link prefetch={false} href="/contato/">
            Contato
          </Link>
        </div>
      </div>
      <section
        id="laboratorios"
        className={`container ${styles.infrastructure}`}
        aria-labelledby="titulo-infraestrutura"
      >
        <div data-reveal="" className={styles.sectionIntro}>
          <span className="eyebrow">Infraestrutura</span>
          <h2 id="titulo-infraestrutura">Infraestrutura Física</h2>
          <p>{homeContent.infrastructure}</p>
          <Link prefetch={false} className="text-link" href="/equipamentos/">
            Conheça os equipamentos
          </Link>
          <figure data-reveal="" className={styles.detailImage}>
            <Image
              src="/images/ntc-equipment-9566.jpg"
              alt="Amostra curva posicionada entre os apoios de um equipamento de ensaio mecânico."
              width={3264}
              height={2448}
              sizes="(max-width: 800px) 100vw, 45vw"
            />
          </figure>
        </div>
        <div className={styles.labList}>
          <h3>Áreas técnicas</h3>
          {homeContent.laboratories.map((lab, i) => (
            <Link prefetch={false} key={lab.path} href={`/${lab.path}`}>
              <span className={styles.index}>0{i + 1}</span>
              <span>{lab.title}</span>
            </Link>
          ))}
          <div className={styles.about}>
            <h3>Sobre o NTC</h3>
            <p>{homeContent.about}</p>
            <Link prefetch={false} className="text-link" href="/quem-somos/">
              Leia mais
            </Link>
          </div>
        </div>
      </section>
      <section id="servicos" className={styles.services} aria-labelledby="servicos-title">
        <div className={`container ${styles.servicesLayout}`}>
          <div data-reveal="" className={styles.servicesIntro}>
            <span className="eyebrow">Serviços e cooperação</span>
            <h2 id="servicos-title">Nossos serviços</h2>
            <p>
              Atendemos empresas, instituições e pesquisadores com soluções em caracterização de
              materiais, pesquisa aplicada e capacitação técnica.
            </p>
            <Link prefetch={false} className="button" href="/como-solicitar-servicos/">
              Solicitar serviços
            </Link>
            <Link prefetch={false} className="text-link" href="/gestao-da-qualidade/">
              Gestão da qualidade e imparcialidade
            </Link>
          </div>
          <div className={styles.servicesList} data-reveal="">
            <article>
              <h3>
                <Link prefetch={false} href="/caracterizacao-de-materiais/">
                  Caracterização de Materiais
                </Link>
              </h3>
              <p>Avaliação de propriedades físicas, químicas, térmicas e mecânicas de materiais.</p>
            </article>
            <article>
              <h3>
                <Link prefetch={false} href="/projeto-de-p-e-d/">
                  Pesquisa e Desenvolvimento
                </Link>
              </h3>
              <p>Pesquisa aplicada, avaliação de estruturas e desenvolvimento de compósitos.</p>
            </article>
            <article>
              <h3>
                <Link prefetch={false} href="/cursos/">
                  Cursos e Capacitação
                </Link>
              </h3>
              <p>Formação e capacitação técnica na área de materiais e processos de fabricação.</p>
            </article>
          </div>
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
      <section className={`container ${styles.updateBand}`} aria-labelledby="titulo-qualidade">
        <div>
          <span className="eyebrow">NTC</span>
          <h2 id="titulo-qualidade">Infraestrutura e gestão da qualidade</h2>
          <p>
            Investimos no aprimoramento da infraestrutura e da gestão laboratorial, com foco na
            competência técnica, na confiabilidade dos resultados e na melhoria contínua.
          </p>
        </div>
        <nav aria-label="Qualidade e serviços laboratoriais">
          <Link prefetch={false} className="text-link" href="/gestao-da-qualidade/">
            Qualidade e imparcialidade
          </Link>
          <Link prefetch={false} className="text-link" href="/como-solicitar-servicos/">
            Como contratar ensaios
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
          <Link prefetch={false} href="/projetos/">
            Projetos
          </Link>
          <Link prefetch={false} href="/publicacoes/">
            Publicações
          </Link>
          <Link prefetch={false} href="/parceiros/">
            Parceiros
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
            <Link prefetch={false} className="text-link" href="/ultimas-noticias/">
              Todas as notícias
            </Link>
          </div>
          <div className={styles.newsSpread}>
            {feature && cover?.src && (
              <article data-reveal="" className={styles.feature}>
                <Link prefetch={false} href={feature.localPath}>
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
                  <h3>{feature.title}</h3>
                </Link>
              </article>
            )}
            <div data-reveal="" className={styles.newsList}>
              {homeContent.news.map((item) => (
                <article key={item.path}>
                  <time dateTime={item.isoDate}>{item.date}</time>
                  <h3>
                    <Link prefetch={false} href={`/${item.path}`}>
                      {item.title}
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
