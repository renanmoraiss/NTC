import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewEffectivePages } from './effective-pages.mjs';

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

// Synthetic sources for isolated contract checks; the real catalog suite remains separate.
function fixture() {
  const laboratory = {
    kicker: 'Kicker',
    heading: 'Heading',
    introduction: 'Introduction',
    context: 'Context',
    focus: ['Focus'],
    methodsTitle: 'Methods',
    methodsDescription: 'Description',
    methods: [{ title: 'Method', groups: [{ label: 'Group', items: ['Item'] }] }],
    details: [{ title: 'Detail', description: 'Detail description' }],
    photos: [
      { src: '/images/first.jpg', alt: 'First' },
      { src: '/images/second.jpg', alt: 'Second' },
    ],
  };
  return {
    catalog: {
      pages: routes.map((slug) => ({
        slug,
        title: slug,
        kind: 'page',
        localPath: '/' + slug + '/',
        date: '2020-01-01',
        modified: '2020-02-01',
        forms: [],
        nodes: [],
      })),
    },
    laboratories: Object.fromEntries(techniques.map((slug) => [slug, structuredClone(laboratory)])),
    components: {
      'laboratory-content': [
        'A disponibilidade de cada técnica deve ser confirmada com o NTC.',
        'Principais frentes',
        'Atividades laboratoriais',
        'Instrumentação e análise',
        'Recursos de medição e interpretação',
        'Infraestrutura',
        'Registros fotográficos',
        'Fotografias dos laboratórios, equipamentos e atividades de pesquisa.',
      ].join('\n'),
      'material-characterization-content': [
        'Compósitos Estruturais',
        'Técnicas de Caracterização de Materiais Compósitos',
        'Realizamos a caracterização de materiais compósitos, fibras de reforço e resinas poliméricas, com análises de matérias-primas e produtos.',
        'Nossas análises apoiam pesquisas e avaliações técnicas para empresas e indústrias, abrangendo propriedades físico-químicas, mecânicas, térmicas e termomecânicas.',
        'A relação de técnicas inclui métodos descritos em nossa atuação. A disponibilidade de cada ensaio e o escopo aplicável devem ser confirmados com o NTC.',
        'src="/images/content/7b3956b45d027332b991.jpg"',
        'alt="Amostras de materiais compósitos estruturais"',
        '<figcaption>Compósitos estruturais</figcaption>',
        'Nossos Serviços de Caracterização',
      ].join('\n'),
      'research-development-content': [
        'Pesquisa &amp; Desenvolvimento',
        'Projetos de Inovação Tecnológica',
        'Desenvolvemos projetos de pesquisa e desenvolvimento que conectam ciência, tecnologia e desafios da engenharia, com foco na inovação e na aplicação de conhecimentos técnicos.',
        'Atuamos em áreas como petróleo e gás, indústria aeronáutica, energia e próteses ortopédicas, com desenvolvimento experimental e transferência de tecnologia.',
        'src="/images/ntc-laboratory-4269.jpg"',
        'alt="Atividade laboratorial de pesquisa e desenvolvimento em materiais compósitos"',
        '<figcaption>Pesquisa e desenvolvimento em materiais compósitos</figcaption>',
        'Serviços de P&amp;D',
        'Nossas atividades incluem pesquisa, aplicações tecnológicas, planejamento e desenvolvimento de projetos de inovação.',
      ].join('\n'),
      'institutional-page': [
        'Notícias e atividades do NTC',
        'Acompanhe nossas pesquisas, resultados e atividades institucionais ao longo dos anos.',
        'Participação em eventos',
        'Congressos, encontros técnicos e atividades acadêmicas de que participamos.',
        'Formação e capacitação técnica',
        'Unimos formação técnica, pesquisa, ensaios e desenvolvimento tecnológico em engenharia e materiais compósitos.',
        'Promovemos a capacitação contínua de docentes, pesquisadores, técnicos, servidores, bolsistas e estudantes envolvidos nas atividades laboratoriais.',
        'Desenvolvemos e avaliamos materiais, processos e componentes para diferentes áreas da engenharia, incluindo aplicações em petróleo e gás e na indústria aeronáutica.',
        'Nossa produção científica reúne estudos sobre materiais compósitos, processos de fabricação, caracterização e aplicações em engenharia. Consulte as publicações organizadas por ano, com autores, títulos e informações bibliográficas.',
      ].join('\n'),
      'report-infrastructure': [
        'Conheça os principais recursos de pesquisa, fabricação e ensaios dos seis laboratórios do NTC.',
        'A disponibilidade dos equipamentos e o escopo dos serviços devem ser confirmados com o NTC.',
      ].join('\n'),
    },
    visuals: { 'quem-somos': { src: '/images/team.jpg', alt: 'Team', caption: 'Caption' } },
    characterization: [{ title: 'Service', description: 'Description', techniques: ['Technique'] }],
    research: [{ title: 'Area', description: 'Description', topics: ['Topic'] }],
    currentTeam: [{ slug: 'person' }],
    partners: [{}],
    infrastructure: { labs: [{ slug: 'lab' }], software: [{}] },
    publications: () => [{ number: 1 }],
  };
}

test('projects all fourteen routes deterministically without mutating sources or authorizing import', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const result = reviewEffectivePages(input);
  assert.deepEqual(result.pages.map((page) => page.slug), routes);
  assert.equal(result.readyForImport, false);
  assert.ok(result.pages.every((page) => page.readyForImport === false));
  assert.deepEqual(reviewEffectivePages(input), result);
  assert.equal(JSON.stringify(input), before);
});

test('retains technical group paths and only the selected gallery image', () => {
  const result = reviewEffectivePages(fixture());
  for (const slug of techniques) {
    const page = result.pages.find((item) => item.slug === slug);
    const group = page.blocks.find((item) => item.source.endsWith('/groups/0/items'));
    assert.deepEqual(group.data.items, [{ runs: [{ text: 'Item', format: 'plain' }] }]);
    assert.deepEqual(page.media.map((item) => item.src), ['/images/first.jpg']);
    assert.deepEqual(page.references.find((item) => item.kind === 'unselected-media').keys, [
      '/images/second.jpg',
    ]);
  }
});

test('decodes JSX entities while retaining source references and directory separation', () => {
  const result = reviewEffectivePages(fixture());
  const page = (slug) => result.pages.find((item) => item.slug === slug);
  const research = page('projeto-de-p-e-d');
  assert.equal(research.blocks[0].data.runs[0].text, 'Pesquisa & Desenvolvimento');
  assert.equal(research.blocks[0].source, 'components/research-development-content.tsx#literal');
  assert.ok(research.blocks.some((item) => item.data.text === 'Serviços de P&D'));
  assert.equal(page('quem-somos').media[0].caption, null);
  assert.equal(page('quem-somos').blocks.length, 0);
  assert.deepEqual(page('publicacoes').references[0].keys, ['1']);
});

test('rejects duplicate or missing pages, missing components and changed literals or images', () => {
  const input = fixture();
  assert.throws(
    () => reviewEffectivePages({ ...input, catalog: { pages: [...input.catalog.pages, input.catalog.pages[0]] } }),
    /Duplicate page/,
  );
  assert.throws(
    () => reviewEffectivePages({ ...input, catalog: { pages: input.catalog.pages.slice(1) } }),
    /Missing institutional page/,
  );
  delete input.components['laboratory-content'];
  assert.throws(() => reviewEffectivePages(input), /Missing presentation component/);
  const changed = fixture();
  changed.components['institutional-page'] = changed.components['institutional-page'].replace(
    'Formação e capacitação técnica',
    'Changed',
  );
  assert.throws(() => reviewEffectivePages(changed), /Presentation literal changed/);
  const image = fixture();
  image.components['research-development-content'] = image.components['research-development-content'].replace(
    '/images/ntc-laboratory-4269.jpg',
    '/images/other.jpg',
  );
  assert.throws(() => reviewEffectivePages(image), /Presentation image changed/);
});
