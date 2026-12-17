// Projeção somente leitura; não substitui os componentes nem autoriza importação.
type Level = 'h2' | 'h3' | 'h4';
type Run = { text: string; format: 'plain' };
type Block = {
  source: string;
  data:
    | { blockType: 'paragraph'; runs: Run[] }
    | { blockType: 'heading'; level: Level; text: string }
    | { blockType: 'list'; style: 'unordered'; items: { runs: Run[] }[] };
};
type Visual = { src: string; alt: string; caption?: string | null };
type Media = { source: string; role: string; src: string; alt: string; caption: string | null };
type Reference = { source: string; kind: string; keys: readonly string[] };
type Page<Nodes> = {
  slug: string;
  title: string;
  kind: string;
  localPath: string;
  date: string;
  modified: string;
  forms: readonly unknown[];
  nodes: Nodes;
};
type Laboratory = {
  kicker: string;
  heading: string;
  introduction: string;
  context: string;
  focus: readonly string[];
  methodsTitle: string;
  methodsDescription: string;
  methods: readonly {
    title: string;
    description?: string;
    groups?: readonly { label: string; items: readonly string[] }[];
  }[];
  details?: readonly { title: string; description: string }[];
  photos: readonly Visual[];
};
export type EffectivePageSources<Nodes> = {
  catalog: { pages: readonly Page<Nodes>[] };
  components: Readonly<Record<string, string>>;
  visuals: Readonly<Record<string, Visual>>;
  laboratories: Readonly<Record<string, Laboratory>>;
  characterization: readonly {
    title: string;
    description: string;
    techniques: readonly string[];
  }[];
  research: readonly { title: string; description: string; topics: readonly string[] }[];
  currentTeam: readonly { slug: string }[];
  partners: readonly unknown[];
  infrastructure: { labs: readonly { slug: string }[]; software: readonly unknown[] };
  publications: (nodes: Nodes) => readonly { number: number | string }[];
};
type PageReview = {
  slug: string;
  title: string;
  localPath: string;
  sourceDate: string;
  sourceModified: string;
  readyForImport: false;
  blocks: Block[];
  media: Media[];
  references: Reference[];
  formSources: string[];
  issues: string[];
};

const renderer = 'institutional-page';
const labRenderer = 'laboratory-content';
const characterization = 'material-characterization-content';
const research = 'research-development-content';
const techniques = [
  'analise-termica',
  'processamento-e-fabricacao',
  'ensaios-mecanicos',
  'ensaios-nao-destrutivos',
];
const routes = [
  ...techniques,
  'caracterizacao-de-materiais',
  'projeto-de-p-e-d',
  'ultimas-noticias',
  'eventos',
  'cursos',
  'quem-somos',
  'equipamentos',
  'parceiros',
  'projetos',
  'publicacoes',
];
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

export function reviewEffectivePages<Nodes>(input: EffectivePageSources<Nodes>) {
  const pages: PageReview[] = [];
  const seen = new Set<string>();
  const componentSource = (name: string): string => {
    const source = input.components[name];
    if (typeof source !== 'string') throw new Error('Missing presentation component: ' + name);
    return normalize(source);
  };
  for (const page of input.catalog.pages) {
    if (page.kind !== 'page') continue;
    if (seen.has(page.slug)) throw new Error('Duplicate page: ' + page.slug);
    seen.add(page.slug);
    if (!routes.includes(page.slug)) throw new Error('Unmapped page: ' + page.slug);
    const blocks: Block[] = [];
    const media: Media[] = [];
    const references: Reference[] = [];
    const issues = ['editorial-equivalence-review'];
    const text = (value: unknown, max: number): string => {
      if (typeof value !== 'string' || !value.trim() || value.length > max) {
        throw new Error('Invalid editorial value: ' + page.slug);
      }
      return value;
    };
    const run = (value: unknown): Run => ({ text: text(value, 16000), format: 'plain' });
    const paragraph = (value: unknown, source: string) =>
      blocks.push({ source, data: { blockType: 'paragraph', runs: [run(value)] } });
    const heading = (value: unknown, source: string, level: Level = 'h2') =>
      blocks.push({ source, data: { blockType: 'heading', level, text: text(value, 300) } });
    const list = (values: readonly unknown[], source: string) => {
      if (!Array.isArray(values) || !values.length || values.length > 100) {
        throw new Error('Invalid editorial list: ' + page.slug);
      }
      blocks.push({
        source,
        data: {
          blockType: 'list',
          style: 'unordered',
          items: values.map((value: unknown) => ({ runs: [run(value)] })),
        },
      });
    };
    // Literal JSX is checked against the actual component, not the historical catalog.
    const literal = (
      component: string,
      value: string,
      kind: 'paragraph' | 'heading' = 'paragraph',
      level: Level = 'h2',
      displayed = value,
    ) => {
      if (!componentSource(component).includes(value)) {
        throw new Error('Presentation literal changed: ' + component + ' / ' + page.slug);
      }
      const source = 'components/' + component + '.tsx#literal';
      if (kind === 'heading') heading(displayed, source, level);
      else paragraph(displayed, source);
    };
    const image = (value: Visual, source: string, role: string) => {
      media.push({ source, role, src: value.src, alt: value.alt, caption: value.caption ?? null });
    };
    const componentImage = (component: string, value: Visual) => {
      const source = componentSource(component);
      if (
        !source.includes('src="' + value.src + '"') ||
        !source.includes('alt="' + value.alt + '"') ||
        !source.includes('<figcaption>' + value.caption + '</figcaption>')
      ) {
        throw new Error('Presentation image changed: ' + component);
      }
      image(value, 'components/' + component + '.tsx#overviewFigure', 'overview');
    };
    const ref = (source: string, kind: string, keys: readonly string[] = []) =>
      references.push({ source, kind, keys });
    const visual = input.visuals[page.slug];
    if (visual) {
      const displayed = page.slug === 'quem-somos' ? { ...visual, caption: null } : visual;
      image(displayed, 'technicalVisuals/' + page.slug, 'page-visual');
    }

    if (techniques.includes(page.slug)) {
      const lab = input.laboratories[page.slug];
      if (!lab) throw new Error('Missing technical source: ' + page.slug);
      const path = 'laboratoryPages/' + page.slug;
      paragraph(lab.kicker, path + '/kicker');
      heading(lab.heading, path + '/heading');
      paragraph(lab.introduction, path + '/introduction');
      paragraph(lab.context, path + '/context');
      literal(labRenderer, 'A disponibilidade de cada técnica deve ser confirmada com o NTC.');
      literal(labRenderer, 'Principais frentes', 'heading', 'h3');
      list(lab.focus, path + '/focus');
      literal(labRenderer, 'Atividades laboratoriais');
      heading(lab.methodsTitle, path + '/methodsTitle');
      paragraph(lab.methodsDescription, path + '/methodsDescription');
      lab.methods.forEach((method, index) => {
        const source = path + '/methods/' + index;
        heading(method.title, source + '/title', 'h3');
        if (method.description) paragraph(method.description, source + '/description');
        if (method.groups) {
          ref('components/laboratory-content.tsx#methodDetails', 'interactive-layout');
          method.groups.forEach((group, i) => {
            heading(group.label, source + '/groups/' + i + '/label', 'h4');
            list(group.items, source + '/groups/' + i + '/items');
          });
        }
      });
      if (lab.details?.length) {
        literal(labRenderer, 'Instrumentação e análise');
        literal(labRenderer, 'Recursos de medição e interpretação', 'heading');
        lab.details.forEach((detail, index) => {
          heading(detail.title, path + '/details/' + index + '/title', 'h3');
          paragraph(detail.description, path + '/details/' + index + '/description');
        });
      }
      literal(labRenderer, 'Infraestrutura');
      literal(labRenderer, 'Registros fotográficos', 'heading');
      literal(labRenderer, 'Fotografias dos laboratórios, equipamentos e atividades de pesquisa.');
      lab.photos.slice(0, 1).forEach((photo, i) => image(photo, path + '/photos/' + i, 'gallery'));
      ref(
        path + '/photos',
        'unselected-media',
        lab.photos.slice(1).map((photo) => photo.src),
      );
      ref(path, 'service-source', [page.slug]);
    } else if (page.slug === 'caracterizacao-de-materiais') {
      literal(characterization, 'Compósitos Estruturais');
      literal(characterization, 'Técnicas de Caracterização de Materiais Compósitos', 'heading');
      literal(
        characterization,
        'Realizamos a caracterização de materiais compósitos, fibras de reforço e resinas poliméricas, com análises de matérias-primas e produtos.',
      );
      literal(
        characterization,
        'Nossas análises apoiam pesquisas e avaliações técnicas para empresas e indústrias, abrangendo propriedades físico-químicas, mecânicas, térmicas e termomecânicas.',
      );
      literal(
        characterization,
        'A relação de técnicas inclui métodos descritos em nossa atuação. A disponibilidade de cada ensaio e o escopo aplicável devem ser confirmados com o NTC.',
      );
      componentImage(characterization, {
        src: '/images/content/7b3956b45d027332b991.jpg',
        alt: 'Amostras de materiais compósitos estruturais',
        caption: 'Compósitos estruturais',
      });
      literal(characterization, 'Nossos Serviços de Caracterização', 'heading');
      input.characterization.forEach((service, index) => {
        const path = 'characterizationServices/' + index;
        heading(service.title, path + '/title', 'h3');
        paragraph(service.description, path + '/description');
        list(service.techniques, path + '/techniques');
      });
    } else if (page.slug === 'projeto-de-p-e-d') {
      literal(
        research,
        'Pesquisa &amp; Desenvolvimento',
        'paragraph',
        'h2',
        'Pesquisa & Desenvolvimento',
      );
      literal(research, 'Projetos de Inovação Tecnológica', 'heading');
      literal(
        research,
        'Desenvolvemos projetos de pesquisa e desenvolvimento que conectam ciência, tecnologia e desafios da engenharia, com foco na inovação e na aplicação de conhecimentos técnicos.',
      );
      literal(
        research,
        'Atuamos em áreas como petróleo e gás, indústria aeronáutica, energia e próteses ortopédicas, com desenvolvimento experimental e transferência de tecnologia.',
      );
      componentImage(research, {
        src: '/images/ntc-laboratory-4269.jpg',
        alt: 'Atividade laboratorial de pesquisa e desenvolvimento em materiais compósitos',
        caption: 'Pesquisa e desenvolvimento em materiais compósitos',
      });
      // JSX entity is displayed as an ampersand; preserve the source reference.
      literal(research, 'Serviços de P&amp;D', 'heading', 'h2', 'Serviços de P&D');
      literal(
        research,
        'Nossas atividades incluem pesquisa, aplicações tecnológicas, planejamento e desenvolvimento de projetos de inovação.',
      );
      input.research.forEach((area, index) => {
        const path = 'researchDevelopmentAreas/' + index;
        heading(area.title, path + '/title', 'h3');
        paragraph(area.description, path + '/description');
        list(area.topics, path + '/topics');
      });
    } else if (page.slug === 'ultimas-noticias') {
      literal(renderer, 'Notícias e atividades do NTC', 'heading');
      literal(
        renderer,
        'Acompanhe nossas pesquisas, resultados e atividades institucionais ao longo dos anos.',
      );
      ref('archive.ts#newsArchivePosts', 'generated-archive');
    } else if (page.slug === 'eventos') {
      literal(renderer, 'Participação em eventos', 'heading');
      literal(
        renderer,
        'Congressos, encontros técnicos e atividades acadêmicas de que participamos.',
      );
      ref('archive.ts#archivePosts(eventos)', 'generated-archive');
    } else if (page.slug === 'cursos') {
      literal(renderer, 'Formação e capacitação técnica', 'heading');
      literal(
        renderer,
        'Unimos formação técnica, pesquisa, ensaios e desenvolvimento tecnológico em engenharia e materiais compósitos.',
      );
      literal(
        renderer,
        'Promovemos a capacitação contínua de docentes, pesquisadores, técnicos, servidores, bolsistas e estudantes envolvidos nas atividades laboratoriais.',
      );
    } else if (page.slug === 'quem-somos') {
      ref('components/about-page.tsx', 'specialized-content');
      ref(
        'currentTeam',
        'people',
        input.currentTeam.map((person) => person.slug),
      );
      ref('team-history.ts#formerTeam', 'historical-people');
      ref('components/report-infrastructure.tsx#HangarInfrastructure', 'infrastructure');
      issues.push('specialized-body-not-projected');
    } else if (page.slug === 'equipamentos') {
      literal(
        'report-infrastructure',
        'Conheça os principais recursos de pesquisa, fabricação e ensaios dos seis laboratórios do NTC.',
      );
      ref(
        'report-infrastructure.json/labs',
        'laboratories',
        input.infrastructure.labs.map((lab) => lab.slug),
      );
      ref('laboratory-presentation.ts#getLaboratoryPresentation', 'equipment-highlights');
      ref(
        'report-infrastructure.json/software',
        'software',
        input.infrastructure.software.map((_, i) => String(i)),
      );
      literal(
        'report-infrastructure',
        'A disponibilidade dos equipamentos e o escopo dos serviços devem ser confirmados com o NTC.',
      );
      issues.push('directory-layout-review');
    } else if (page.slug === 'parceiros') {
      ref(
        'records.ts#partnerRecords',
        'partners',
        input.partners.map((_, i) => String(i)),
      );
      ref('records.ts#partnerCategoryNames', 'directory-categories');
      ref('records.ts#partnerCategoryDescriptions', 'directory-introductions');
      issues.push('directory-layout-review');
    } else if (page.slug === 'projetos') {
      literal(
        renderer,
        'Desenvolvemos e avaliamos materiais, processos e componentes para diferentes áreas da engenharia, incluindo aplicações em petróleo e gás e na indústria aeronáutica.',
      );
      ref('institutional-page.tsx#projectContent', 'historical-projects');
      issues.push('project-identity-and-layout-review');
    } else if (page.slug === 'publicacoes') {
      literal(
        renderer,
        'Nossa produção científica reúne estudos sobre materiais compósitos, processos de fabricação, caracterização e aplicações em engenharia. Consulte as publicações organizadas por ano, com autores, títulos e informações bibliográficas.',
      );
      ref(
        'publications.ts#getPublicationRecords',
        'publications',
        input.publications(page.nodes).map((item) => String(item.number)),
      );
      issues.push('bibliographic-layout-review');
    }

    if (media.length) issues.push('media-resolution-required');
    if (page.forms.length) issues.push('historical-forms-review');
    if (blocks.length > 200) issues.push('block-limit-review');
    pages.push({
      slug: page.slug,
      title: page.title,
      localPath: page.localPath,
      sourceDate: page.date,
      sourceModified: page.modified,
      readyForImport: false,
      blocks,
      media,
      references,
      formSources: page.forms.map((_, index) => 'forms/' + index),
      issues,
    });
  }
  if (routes.some((slug) => !seen.has(slug))) throw new Error('Missing institutional page.');
  return { readyForImport: false as const, pages };
}
