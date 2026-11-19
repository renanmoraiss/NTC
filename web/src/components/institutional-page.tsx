import { createElement, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { type ContentNode, type LocalContentPage } from '@/data/local-content';
import styles from './institutional-page.module.css';
import TechnicalVisual from './technical-visual';
import ContactRequestForm from './contact-request-form';
import MaterialCharacterizationContent from './material-characterization-content';
import ResearchDevelopmentContent from './research-development-content';
import { PartnerDirectory } from './records-directory';
import AboutPage from './about-page';
import ArchiveListing from './archive-listing';
import { NEWS_ARCHIVE_PAGE_SIZE, newsArchivePosts } from '@/lib/archive';
import { extractPostArticle } from '@/lib/post-article';
import { getPublicationRecords } from '@/lib/publications';

// This is a second boundary after capture: never execute source HTML or spread its attributes.
const allowedTags = new Set([
  'div',
  'section',
  'article',
  'p',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
  'figure',
  'figcaption',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'small',
  'span',
  'br',
  'hr',
  'blockquote',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'sup',
  'sub',
  'time',
  'pre',
  'code',
  'abbr',
]);

function safeHref(href: string | undefined): string | undefined {
  if (!href || /[\u0000-\u0020\\]/.test(href)) return undefined;
  if (/^\/(?!\/)/.test(href) || href.startsWith('#')) return href;
  try {
    const url = new URL(href);
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

function textOf(node: ContentNode): string {
  return node.type === 'text' ? node.text : node.children.map(textOf).join(' ');
}

function obsoleteForm(node: ContentNode): boolean {
  if (node.type !== 'element') return false;
  const text = textOf(node).replace(/\s+/g, ' ').trim();
  // Remover apenas a interface estática dos formulários do HTML capturado;
  // os textos técnicos e os formulários atuais são renderizados separadamente.
  if (
    node.tag === 'section' &&
    text.length < 900 &&
    ((text.includes('Nome *') && text.includes('Mensagem *') && text.includes('Enviar')) ||
      (text.includes('Postar Comentário') && text.includes('E-mail')))
  )
    return true;
  if ((node.tag === 'h3' || node.tag === 'a') && text === 'Deixe um comentário') return true;
  return false;
}

function isLegacyPostSupplement(node: ContentNode): boolean {
  if (node.type !== 'element') return false;
  if (node.tag !== 'section' && node.tag !== 'div') return false;

  const heading = node.tag === 'section' ? 'h2' : 'h3';
  const title = node.tag === 'section' ? 'Navegação de post:' : 'Related Posts';
  return node.children.some((child) => {
    if (child.type !== 'element') return false;
    return child.tag === heading && textOf(child).trim() === title;
  });
}

function renderNode(node: ContentNode, key: string): ReactNode {
  if (node.type === 'text') return node.text;
  if (obsoleteForm(node) || !allowedTags.has(node.tag)) return null;
  // Suplementos legados incluem navegação repetida e miniaturas de baixa qualidade.
  if (isLegacyPostSupplement(node)) return null;
  const { tag, attrs, children } = node;
  const props: Record<string, string | number | boolean | undefined> = { key };
  for (const name of ['id', 'title', 'data-layout'] as const) {
    if (attrs[name]) props[name] = attrs[name];
  }
  if (tag === 'a') {
    props.href = safeHref(attrs.href);
    if (!props.href)
      return createElement(
        'span',
        { key },
        children.map((child, i) => renderNode(child, `${key}-${i}`)),
      );
    if (typeof props.href === 'string' && /^https?:/.test(props.href))
      props.rel = 'noopener noreferrer';
  }
  if (tag === 'img') {
    if (
      !attrs.src ||
      !/^\/images\/content\/[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp|gif|avif)$/.test(attrs.src)
    )
      return null;
    props.src = attrs.src;
    props.alt = attrs.alt && attrs.alt !== 'null' ? attrs.alt : 'Registro fotográfico do NTC';
    props.loading = 'lazy';
    props.decoding = 'async';
    for (const name of ['width', 'height'] as const) {
      const value = Number(attrs[name]);
      if (Number.isFinite(value) && value > 0) props[name] = value;
    }
  }
  if (tag === 'td' || tag === 'th') {
    for (const name of ['colSpan', 'rowSpan'] as const) {
      const value = Number(attrs[name]);
      if (Number.isInteger(value) && value > 0 && value <= 100) props[name] = value;
    }
    if (tag === 'th' && ['row', 'col', 'rowgroup', 'colgroup'].includes(attrs.scope ?? ''))
      props.scope = attrs.scope;
  }
  if (tag === 'time') props.dateTime = attrs.dateTime;
  const content = children.map((child, i) => renderNode(child, `${key}-${i}`));
  if (tag === 'img' || tag === 'br' || tag === 'hr') return createElement(tag, props);
  if (tag === 'a' && typeof props.href === 'string' && /^\/(?!\/)/.test(props.href)) {
    return (
      <Link key={key} href={props.href} id={attrs.id} title={attrs.title}>
        {content}
      </Link>
    );
  }
  if (tag === 'table') {
    return (
      <div
        key={key}
        className={styles.tableScroll}
        tabIndex={0}
        role="region"
        aria-label="Tabela de conteúdo institucional"
      >
        {createElement(tag, props, content)}
      </div>
    );
  }
  return createElement(tag, props, content);
}

type ParsedProjectContent = {
  entries: ContentNode[];
  supporting: ContentNode[];
};

function projectContent(nodes: ContentNode[]): ParsedProjectContent | null {
  const section = nodes.find((node) => node.type === 'element' && node.tag === 'section');
  if (!section || section.type !== 'element') return null;

  const rows = section.children.filter(
    (node) => node.type === 'element' && node.attrs['data-layout'] === 'row',
  );
  const first = rows[0];
  if (!first || first.type !== 'element') return null;

  const entries = first.children.filter(
    (node) => node.type === 'element' && node.attrs['data-layout'] === 'column',
  );
  if (entries.length !== 6) return null;

  return { entries, supporting: rows.slice(1) };
}

function publishedDate(value: string) {
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(parsed);
}

function EditorialPost({ page }: { page: LocalContentPage }) {
  const content = extractPostArticle(page);
  if (!content) throw new Error(`Estrutura editorial não reconhecida: ${page.slug}`);

  const category = page.categorySlugs.includes('eventos') ? 'Eventos' : 'Notícias e atividades';
  const backPath = page.categorySlugs.includes('eventos')
    ? '/acervo-historico/'
    : '/ultimas-noticias/';
  const backLabel = page.categorySlugs.includes('eventos')
    ? 'Acervo histórico'
    : 'Últimas Notícias';
  const image = content.image;
  const imageSrc = image?.attrs.src;

  return (
    <>
      <header className={styles.postHeader}>
        <div className={`container ${styles.postHeaderInner}`}>
          <Link href={backPath} className={styles.postBack}>
            <span aria-hidden="true">←</span> {backLabel}
          </Link>
          <p className={styles.postCategory}>Acervo institucional · {category}</p>
          <h1>{page.title}</h1>
          <time className={styles.postDate} dateTime={page.date.slice(0, 10)}>
            {publishedDate(page.date)}
          </time>
        </div>
      </header>
      <div className={`container ${styles.postLayout}`}>
        <article className={styles.postArticle} aria-label={page.title}>
          {image && imageSrc && (
            <figure className={styles.postFigure}>
              <Image
                src={imageSrc}
                alt={
                  image.attrs.alt?.trim() ||
                  `Imagem de arquivo relacionada à publicação: ${page.title}`
                }
                width={image.attrs.width && image.attrs.width > 0 ? image.attrs.width : 1200}
                height={image.attrs.height && image.attrs.height > 0 ? image.attrs.height : 600}
                sizes="(max-width: 960px) 100vw, 960px"
                className={styles.postImage}
              />
              <figcaption>Imagem do acervo institucional do NTC</figcaption>
            </figure>
          )}
          <div className={`${styles.content} ${styles.postContent}`}>
            <span className={styles.postContentLabel}>Conteúdo da publicação</span>
            {content.body.length ? (
              content.body.map((node, index) => renderNode(node, `post-${index}`))
            ) : (
              <p className={styles.postArchiveNote}>
                Este registro do acervo histórico contém somente a imagem original, sem texto
                complementar publicado na fonte.
              </p>
            )}
          </div>
        </article>
      </div>
    </>
  );
}

export default function InstitutionalPage({ page }: { page: LocalContentPage }) {
  if (page.kind === 'post') return <EditorialPost page={page} />;
  if (page.slug === 'quem-somos') return <AboutPage />;

  const isPage = page.kind === 'page';
  const isNews = page.slug === 'ultimas-noticias';
  const isEvents = page.slug === 'eventos';
  const isPartners = page.slug === 'parceiros';
  const isCourses = page.slug === 'cursos';
  const isMaterialCharacterization = page.slug === 'caracterizacao-de-materiais';
  const isResearchDevelopment = page.slug === 'projeto-de-p-e-d';
  const hidesContactForm = isMaterialCharacterization || isResearchDevelopment;
  const showContactForm =
    isPage && !hidesContactForm && page.forms.some((form) => form.kind === 'contact');
  const projects = page.slug === 'projetos' ? projectContent(page.nodes) : null;
  const publications = page.slug === 'publicacoes' ? getPublicationRecords(page.nodes) : [];
  const publicationYears = [...new Set(publications.map((item) => item.year))].sort(
    (a, b) => b - a,
  );
  let contentClassName = styles.content;
  if (page.slug === 'equipamentos') contentClassName += ` ${styles.equipmentContent}`;
  const technicalPages = new Set([
    'ensaios-nao-destrutivos',
    'ensaios-mecanicos',
    'processamento-e-fabricacao',
    'analise-termica',
    'projeto-de-p-e-d',
    'caracterizacao-de-materiais',
  ]);
  if (technicalPages.has(page.slug)) contentClassName += ` ${styles.technicalContent}`;
  return (
    <>
      <div
        className="page-heading"
        id={page.slug === 'publicacoes' ? 'inicio-publicacoes' : undefined}
      >
        <div className="container">
          <h1>{page.title}</h1>
        </div>
      </div>
      {isPage && (
        <div className="container page-visual-shell">
          <TechnicalVisual slug={page.slug} />
        </div>
      )}
      <div
        className={`container ${styles.body}`}
        data-kind={page.kind}
        data-template={
          technicalPages.has(page.slug)
            ? 'technical'
            : page.slug === 'equipamentos'
              ? 'equipment'
              : 'institutional'
        }
      >
        {isNews ? (
          <>
            <section className={styles.editorialBlock}>
              <h2>Notícias e atividades do NTC</h2>
              <p>
                Reunimos publicações, pesquisas e participações em eventos com suas respectivas
                datas. O material publicado permanece disponível para consulta.
              </p>
              <p>
                <strong>Registro de 2019:</strong> o NTC anunciou uma parceria com a MATERIAL para
                utilização do software CADWIND em processos de enrolamento filamentar.
              </p>
            </section>
            <ArchiveListing selectedPosts={newsArchivePosts().slice(0, NEWS_ARCHIVE_PAGE_SIZE)} />
            {newsArchivePosts().length > NEWS_ARCHIVE_PAGE_SIZE && (
              <nav aria-label="Paginação das notícias">
                <Link className="text-link" href="/ultimas-noticias/page/2/">
                  Notícias anteriores →
                </Link>
              </nav>
            )}
          </>
        ) : isPartners ? (
          <PartnerDirectory />
        ) : isEvents ? (
          <section className={styles.editorialBlock} aria-label="Eventos e participação acadêmica">
            <h2>Participação em eventos</h2>
            <p>
              Registros históricos de congressos, encontros técnicos e atividades acadêmicas com
              participação de integrantes do NTC. Consulte as publicações e suas datas abaixo.
            </p>
          </section>
        ) : isCourses ? (
          <section className={styles.editorialBlock} aria-label="Cursos e capacitação">
            <h2>Formação e capacitação técnica</h2>
            <p>
              A formação técnica integra a atuação do NTC em engenharia e materiais compósitos, em
              conexão com a pesquisa, os ensaios e o desenvolvimento tecnológico.
            </p>
            <p>
              O núcleo tem como compromisso promover a capacitação contínua de docentes,
              pesquisadores, técnicos, servidores, bolsistas e estudantes envolvidos nas atividades
              laboratoriais.
            </p>
          </section>
        ) : isMaterialCharacterization ? (
          <MaterialCharacterizationContent />
        ) : isResearchDevelopment ? (
          <ResearchDevelopmentContent />
        ) : projects ? (
          <div className={styles.projectsContent}>
            <p className={styles.sectionLead}>
              De aplicações em petróleo e gás a soluções para a aeronáutica, os projetos
              apresentados mostram como a pesquisa em materiais compósitos se relaciona com desafios
              de diferentes áreas da engenharia. O trabalho do NTC envolve desenvolvimento e
              avaliação de materiais, processos e componentes.
            </p>
            <section aria-label="Áreas de aplicação dos projetos do NTC">
              <div className={styles.projectsGrid}>
                {projects.entries.map((entry, index) => (
                  <article className={styles.projectCard} key={index}>
                    {renderNode(entry, `project-${index}`)}
                  </article>
                ))}
              </div>
            </section>
            {projects.supporting.length > 0 && (
              <section className={styles.supportingSection} aria-label="Apoio Técnico">
                {projects.supporting.map((node, i) => renderNode(node, `support-${i}`))}
              </section>
            )}
          </div>
        ) : publications.length > 0 ? (
          <section
            className={styles.publicationsContent}
            aria-label="Publicações científicas do NTC"
          >
            <p className={styles.sectionLead}>
              A produção científica relacionada às pesquisas do NTC reúne estudos sobre materiais
              compósitos, processos de fabricação, caracterização e aplicações em engenharia.
              Consulte os trabalhos organizados por ano, com seus autores, títulos e informações de
              publicação.
            </p>
            <div className={styles.publicationsSummary}>
              <strong>{publications.length} publicações</strong>
              <span>
                {publicationYears[publicationYears.length - 1]}–{publicationYears[0]}
              </span>
            </div>
            <nav className={styles.publicationsYearNav} aria-label="Navegar por ano de publicação">
              {publicationYears.map((year) => (
                <a href={`#publicacoes-${year}`} key={year}>
                  <span>{year}</span>
                  <small>{publications.filter((entry) => entry.year === year).length}</small>
                </a>
              ))}
            </nav>
            <div className={styles.publicationYears}>
              {publicationYears.map((year) => {
                const entries = publications.filter((entry) => entry.year === year);
                return (
                  <section
                    className={styles.publicationYear}
                    key={year}
                    id={`publicacoes-${year}`}
                    aria-labelledby={`titulo-publicacoes-${year}`}
                  >
                    <div className={styles.publicationYearHeading}>
                      <h2 id={`titulo-publicacoes-${year}`}>{year}</h2>
                      <span>
                        {entries.length} {entries.length === 1 ? 'publicação' : 'publicações'}
                      </span>
                    </div>
                    <div className={styles.publicationsList}>
                      {entries.map((entry) => (
                        <article className={styles.publicationCard} key={entry.number}>
                          <h3>{entry.title}</h3>
                          <p className={styles.publicationAuthors}>
                            {entry.authors.map((author, index) => (
                              <span key={`${entry.number}-${index}`}>
                                {index > 0 ? '; ' : ''}
                                {author.name}
                              </span>
                            ))}
                          </p>
                          <p className={styles.publicationSource}>{entry.source}</p>
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
            <div className={styles.publicationsFooter}>
              <a className={styles.publicationsBackToTop} href="#inicio-publicacoes">
                <span aria-hidden="true">↑</span>
                Voltar ao topo
              </a>
            </div>
          </section>
        ) : (
          <article className={contentClassName} aria-label={page.title}>
            {page.nodes.map((node, index) => renderNode(node, `content-${index}`))}
          </article>
        )}
        {isEvents && <ArchiveListing category="eventos" />}
        {showContactForm && <ContactRequestForm sourceSlug={page.slug} />}
      </div>
    </>
  );
}
