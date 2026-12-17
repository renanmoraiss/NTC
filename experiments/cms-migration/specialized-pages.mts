import { transformEditorial } from './semantic-transformation.mts';

type Node = {
  type: string;
  tag?: string;
  attrs?: Readonly<Record<string, unknown>>;
  children?: readonly Node[];
};
type Page<Nodes extends readonly Node[] = readonly Node[]> = {
  slug: string;
  kind: string;
  nodes: Nodes;
};
type Laboratory = { slug: string; code: string };
type Publication = {
  number: number;
  year: number;
  title: string;
  authors: readonly Record<string, unknown>[];
  source: string;
};
export type SpecializedPageSources<Lab extends Laboratory, Nodes extends readonly Node[]> = {
  components: Readonly<Record<string, string>>;
  catalog: { pages: readonly Page<Nodes>[] };
  currentTeam: readonly {
    slug: string;
    name: string;
    photo: string;
    portrait?: Readonly<Record<string, unknown>>;
  }[];
  formerTeam: readonly { slug?: string | null; name: string; group: string }[];
  formerGroups: readonly ({ id: string } & Readonly<Record<string, unknown>>)[];
  formerSummaries: Readonly<Record<string, unknown>>;
  infrastructure: { labs: readonly Lab[]; software: readonly { name: string }[] };
  partners: readonly { label: string; category: string; image: string }[];
  partnerNames: Readonly<Record<string, string>>;
  partnerDescriptions: Readonly<Record<string, string>>;
  manifest: readonly { filename: string }[];
  getLaboratoryPresentation: (lab: Lab) => { shortName: string; highlights: readonly unknown[] };
  laboratoryHref: (lab: Lab) => string;
  reportPhotoPath: (id: number) => string;
  publications: (nodes: Nodes) => readonly Publication[];
};
type LocatedNode = { node: Node; path: string };

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

function literal(components: Readonly<Record<string, string>>, name: string, value: string) {
  const component = components[name];
  if (typeof component !== 'string' || !normalize(component).includes(value)) {
    throw new Error('Specialized presentation changed: ' + name + ' / ' + value);
  }
  return { source: 'components/' + name + '.tsx#literal', text: value };
}

function unique(values: readonly unknown[], label: string) {
  if (new Set(values).size !== values.length) throw new Error('Duplicate ' + label);
}

function projectCards(page: Page, manifest: readonly { filename: string }[]) {
  // Same selection as projectContent in InstitutionalPage; not a rendering proof.
  const sectionIndex = page.nodes.findIndex(
    (node) => node.type === 'element' && node.tag === 'section',
  );
  if (sectionIndex < 0) throw new Error('Missing project section');
  const section = page.nodes[sectionIndex];
  if (!section?.children) throw new Error('Missing project section');
  const rows = section.children
    .map((node, index) => ({ node, path: 'nodes/' + sectionIndex + '/children/' + index }))
    .filter(({ node }) => node.type === 'element' && node.attrs?.['data-layout'] === 'row');
  const first = rows[0];
  if (!first?.node.children) throw new Error('Missing project rows');
  const cards = first.node.children
    .map((node, index) => ({ node, path: first.path + '/children/' + index }))
    .filter(({ node }) => node.type === 'element' && node.attrs?.['data-layout'] === 'column');
  if (cards.length !== 6) throw new Error('Project structure changed');
  const project = ({ node, path }: LocatedNode) => ({
    sourceRoot: path,
    review: transformEditorial({ ...page, nodes: [node], forms: [] }, manifest),
  });
  return {
    cards: cards.map((card) => ({ ...project(card), identityStatus: 'review-required' })),
    supporting: rows.slice(1).map(project),
    blockers: ['project-identity-review', 'renderer-filter-and-layout-review'],
  };
}

export function reviewSpecializedPages<Lab extends Laboratory, Nodes extends readonly Node[]>(
  input: SpecializedPageSources<Lab, Nodes>,
) {
  const { components } = input;
  const about = (value: string) => literal(components, 'about-page', value);
  const directory = (value: string) => literal(components, 'records-directory', value);
  const infrastructure = (value: string) => literal(components, 'report-infrastructure', value);
  const render = (value: string) => literal(components, 'institutional-page', value);
  const lookup = (slug: string): Page<Nodes> => {
    const matches = input.catalog.pages.filter(
      (page) => page.slug === slug && page.kind === 'page',
    );
    const match = matches[0];
    if (matches.length !== 1 || !match) throw new Error('Missing or duplicate page: ' + slug);
    return match;
  };

  unique(
    input.currentTeam.map((person) => person.slug),
    'current member slug',
  );
  const coordinator = input.currentTeam.find(
    (person) => person.name === 'Antonio Carlos Ancelotti Junior',
  );
  if (!coordinator) throw new Error('Missing coordinator');
  const current = new Set(input.currentTeam.map((person) => person.slug));
  const formerSlugs = input.formerTeam.flatMap((person) => (person.slug ? [person.slug] : []));
  unique(formerSlugs, 'former member slug');
  if (formerSlugs.some((slug) => current.has(slug))) throw new Error('Membership overlap');
  const team = {
    current: input.currentTeam.map((person, index) => ({
      source: 'currentTeam/' + index,
      key: person.slug,
      portrait: {
        src: person.photo,
        alt: 'Foto de ' + person.name,
        crop: { ...person.portrait },
      },
    })),
    formerGroups: input.formerGroups
      .map((group) => ({
        ...group,
        members: input.formerTeam.flatMap((person, index) =>
          person.group === group.id
            ? [
                {
                  source: 'formerTeam/' + index,
                  key: person.slug ?? null,
                  name: person.name,
                  summary: person.slug ? (input.formerSummaries[person.slug] ?? null) : null,
                  identityStatus: person.slug ? 'referenced' : 'review-required',
                },
              ]
            : [],
        ),
      }))
      .filter((group) => group.members.length),
  };
  if (team.formerGroups.flatMap((group) => group.members).length !== input.formerTeam.length) {
    throw new Error('Former team grouping mismatch');
  }

  const aboutPage = {
    slug: lookup('quem-somos').slug,
    heading: about('Quem Somos'),
    introduction: [
      about('Núcleo de Tecnologia em Compósitos · UNIFEI'),
      about('Pesquisa, desenvolvimento tecnológico e formação em materiais compósitos.'),
      about('Ciência, tecnologia e desenvolvimento'),
      about(
        'Criado em 2012 com recursos da FINEP para um projeto de próteses de membros inferiores, o NTC também recebeu apoio da FAPEMIG e do CNPq em outros projetos. Vinculado à UNIFEI, atua em ensino, pesquisa e extensão em materiais e estruturas compósitas de alto desempenho. Seus seis laboratórios são coordenados pelo Prof. Dr. Antonio Carlos Ancelotti Junior, do Instituto de Engenharia Mecânica.',
      ),
      about(
        'Atendemos prioritariamente às graduações em Engenharia Aeronáutica e de Materiais e à pós-graduação em Engenharia Mecânica, além de atividades de pesquisa, desenvolvimento, inovação, ensaios, treinamento e consultoria para empresas.',
      ),
    ],
    principles: [
      {
        label: about('Missão'),
        text: about(
          'Garantir a formação de Recursos Humanos de excelência com disseminação de conhecimentos para a Indústria e para a comunidade científica.',
        ),
      },
      {
        label: about('Visão'),
        text: about(
          'Ser reconhecido como o melhor centro de pesquisa e de transferência de tecnologia em materiais compósitos do país.',
        ),
      },
      {
        label: about('Valores'),
        text: about(
          'Atuar com ética, responsabilidade e respeito, sempre em busca de uma sociedade melhor.',
        ),
      },
    ],
    hangar: {
      heading: infrastructure('Infraestrutura física'),
      description: infrastructure(
        'Os seis laboratórios do NTC estão no Hangar LTA, no campus Itajubá da UNIFEI, em uma estrutura de aproximadamente 600 m².',
      ),
      action: infrastructure('Conheça a infraestrutura'),
      href: '/equipamentos/',
      photo: {
        source: 'components/report-infrastructure.tsx#HangarInfrastructure',
        src: input.reportPhotoPath(78),
        alt: infrastructure('Vista externa do Hangar LTA').text,
        availability: 'not-verified',
      },
    },
    coordination: {
      key: coordinator.slug,
      heading: about('Coordenação do NTC'),
      description: about(
        'Conheça a formação e a experiência profissional do professor que idealizou e coordenou o Núcleo de Tecnologia em Compósitos.',
      ),
      role: about('Professor Doutor'),
      education: [
        about('Engenheiro Mecânico pela Universidade Federal de Itajubá (UNIFEI).'),
        about(
          'Mestre em Engenharia Aeronáutica e Mecânica pelo Instituto Tecnológico de Aeronáutica (ITA).',
        ),
        about('Doutor em Engenharia Aeronáutica e Mecânica pelo ITA.'),
      ],
      experience: [
        about('Engenheiro de desenvolvimento de produtos na Embraer (2001–2011).'),
        about('Professor Adjunto da Universidade Federal de Itajubá (UNIFEI).'),
        about('Coordenador do Programa de Pós-graduação em Engenharia Mecânica da UNIFEI.'),
      ],
    },
    directory: {
      currentHeading: directory('Equipe Atual'),
      currentIntro: directory('Conheça nossa equipe e seus canais de contato.'),
      formerHeading: directory('Membros Anteriores'),
      formerIntro: directory('Profissionais e estudantes que fizeram parte da nossa equipe.'),
      ...team,
    },
    blockers: ['person-identity-review', 'media-resolution-required', 'layout-review'],
  };

  unique(
    input.infrastructure.labs.map((lab) => lab.slug),
    'physical laboratory',
  );
  const equipmentPage = {
    slug: lookup('equipamentos').slug,
    heading: infrastructure('Principais equipamentos'),
    labs: input.infrastructure.labs.map((lab, index) => {
      const presentation = input.getLaboratoryPresentation(lab);
      return {
        source: 'report-infrastructure.json/labs/' + index,
        presentationSource: 'laboratoryPresentation/' + lab.slug,
        key: lab.slug,
        code: lab.code,
        shortName: presentation.shortName,
        highlights: [...presentation.highlights],
        href: input.laboratoryHref(lab),
      };
    }),
    softwareHeading: infrastructure('Softwares especializados'),
    software: input.infrastructure.software.map((item, index) => ({
      source: 'report-infrastructure.json/software/' + index,
      name: item.name,
      identityStatus: 'review-required',
    })),
    blockers: [
      'equipment-highlight-relationship-review',
      'software-identity-review',
      'layout-review',
    ],
  };

  const groups = ['industrias', 'academico', 'instituicoes'];
  unique(
    input.partners.map((partner) => partner.label),
    'partner label',
  );
  const partnersPage = {
    slug: lookup('parceiros').slug,
    groups: groups.map((key) => ({
      key,
      title: input.partnerNames[key],
      description: input.partnerDescriptions[key],
      records: input.partners.flatMap((partner, index) =>
        partner.category === key
          ? [
              {
                source: 'partnerRecords/' + index,
                label: partner.label,
                logo: { src: partner.image, alt: 'Logomarca de ' + partner.label },
                identityStatus: 'review-required',
              },
            ]
          : [],
      ),
    })),
    blockers: ['partner-identity-review', 'media-resolution-required', 'layout-review'],
  };
  if (partnersPage.groups.flatMap((group) => group.records).length !== input.partners.length) {
    throw new Error('Partner grouping mismatch');
  }

  const projectsPage = {
    slug: lookup('projetos').slug,
    ...projectCards(lookup('projetos'), input.manifest),
  };

  const publications = input.publications(lookup('publicacoes').nodes);
  unique(
    publications.map((item) => item.number),
    'publication number',
  );
  const years = [...new Set(publications.map((item) => item.year))].sort((a, b) => b - a);
  const publicationsPage = {
    slug: 'publicacoes',
    intro: render(
      'Nossa produção científica reúne estudos sobre materiais compósitos, processos de fabricação, caracterização e aplicações em engenharia. Consulte as publicações organizadas por ano, com autores, títulos e informações bibliográficas.',
    ),
    groups: years.map((year) => ({
      year,
      records: publications
        .filter((item) => item.year === year)
        .map((item) => ({
          source: 'getPublicationRecords/' + item.number,
          number: item.number,
          title: item.title,
          authors: item.authors.map((author) => ({ ...author })),
          citationSource: item.source,
          personRelations: [],
        })),
    })),
    blockers: ['publication-identity-and-citation-review', 'layout-review'],
  };

  return {
    readyForImport: false as const,
    pages: [aboutPage, equipmentPage, partnersPage, projectsPage, publicationsPage],
  };
}
