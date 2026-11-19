/** Registros biográficos históricos preservados pelo próprio NTC; não são cadastro vigente. */
export type TeamRecord = {
  slug: string;
  name: string;
  category: 'aluno' | 'pesquisador';
  text?: string;
};
export const teamRecords: TeamRecord[] = [
  {
    slug: 'rubens-augusto-carvalho-rafanhim',
    name: 'Rubens Augusto Carvalho Rafanhim',
    category: 'aluno',
    text: 'A apresentação registra formação em Matemática, estudo de Engenharia Mecânica na UNIFEI e participação no projeto Coyotes Moto Racing, além de iniciação científica no NTC a partir de 2016.',
  },
  {
    slug: 'gabriel-barban',
    name: 'Gabriel Bissaro Barban',
    category: 'aluno',
    text: 'O perfil registra graduação em Engenharia de Materiais e mestrado em Materiais para Engenharia na UNIFEI, com atuação em processos de fabricação e caracterização de materiais compósitos.',
  },
  {
    slug: 'olivia-raponi',
    name: 'Olivia de Andrade Raponi',
    category: 'pesquisador',
    text: 'O perfil descreve graduação e mestrado em Engenharia de Materiais pela UNIFEI e pesquisa em polímeros, compósitos e caracterização térmica desenvolvida no NTC a partir de 2015.',
  },
  {
    slug: 'daniel-consoli-silveira',
    name: 'Daniel Consoli Silveira',
    category: 'pesquisador',
    text: 'Engenheiro Mecânico pela UNIFEI, mestre e doutor em Engenharia Mecânica (área de Materiais) pela UNESP. Pesquisa em compósitos avançados, com atuação em análises térmicas, ensaios e otimização de processos.',
  },
  {
    slug: 'ricardo',
    name: 'Ricardo Mello Di Benedetto',
    category: 'pesquisador',
    text: 'O currículo apresentado destaca formação em Engenharia de Materiais, pesquisa de doutorado em compósitos termoplásticos e período de pesquisa no Center for Composite Materials, na University of Delaware.',
  },
  {
    slug: 'lorena-cristina-miranda-barbosa',
    name: 'Lorena Cristina Miranda Barbosa',
    category: 'pesquisador',
  },
  {
    slug: 'denise-hirayama',
    name: 'Denise Hirayama',
    category: 'pesquisador',
    text: 'As notícias do NTC registram a participação da pesquisadora em estudos de compósitos e na orientação de trabalhos de pós-graduação.',
  },
  {
    slug: 'diego-morais-junqueira',
    name: 'Diego Morais Junqueira',
    category: 'aluno',
    text: 'A notícia de fevereiro de 2018 registra a defesa de mestrado em Engenharia Mecânica na UNIFEI, com trabalho relacionado a tubos para próteses de membro inferior.',
  },
  {
    slug: 'davi-megda-marinho',
    name: 'Davi Megda Marinho',
    category: 'aluno',
    text: 'O perfil de arquivo registra participação como estudante de Engenharia Mecânica da UNIFEI e em projeto universitário de motovelocidade Coyotes Moto Racing.',
  },
  { slug: 'paloma-de-souza-leite', name: 'Paloma de Souza Leite', category: 'aluno' },
  {
    slug: 'barbara-righetti-de-souza',
    name: 'Bárbara Righetti de Souza',
    category: 'aluno',
    text: 'Uma publicação de 2017 registra a atuação como aluna de iniciação científica em Engenharia de Materiais da UNIFEI e coautoria de artigo sobre compósitos termoplásticos de juta/polipropileno.',
  },
  { slug: 'estefania-zielinski', name: 'Estefânia Zielinski', category: 'aluno' },
  {
    slug: 'daniel-brighenti-bortoluzzi',
    name: 'Daniel Brighenti Bortoluzzi',
    category: 'pesquisador',
    text: 'A apresentação registra formação em Engenharia de Materiais pela UFSC e mestrado pela UNIFEI, com atuação em pesquisa de doutorado em Materiais para Engenharia.',
  },
  { slug: 'thiago-luiz-lara-oliveira', name: 'Thiago Luiz Lara Oliveira', category: 'pesquisador' },
];

/** Identidades visuais reunidas no acervo institucional do NTC. */
export type PartnerRecord = {
  label: string;
  category: 'industrias' | 'academico' | 'instituicoes';
  image: string;
};
export const partnerRecords: PartnerRecord[] = [
  {
    label: 'FMC',
    category: 'industrias',
    image: '/images/content/87b969af28575fdef127.png',
  },
  {
    label: 'Embraer',
    category: 'industrias',
    image: '/images/content/fabd3b91ba5a281e6370.png',
  },
  {
    label: 'Alltec',
    category: 'industrias',
    image: '/images/content/6204c82a75eed08c30bd.png',
  },
  {
    label: 'Helibras',
    category: 'industrias',
    image: '/images/content/1d8cb97c0bb83c6c4b2d.png',
  },
  {
    label: 'Alstom',
    category: 'industrias',
    image: '/images/content/868d51a0954bdd7ed10e.png',
  },
  {
    label: 'TechnipFMC',
    category: 'industrias',
    image: '/images/content/4c474cc3cbc197fbd3b4.png',
  },
  {
    label: 'Arkema',
    category: 'industrias',
    image: '/images/content/5c31a1b7073087c22748.jpg',
  },
  {
    label: 'MATERIAL / CADWIND',
    category: 'industrias',
    image: '/images/content/46d43b658270a4bcb809.jpg',
  },
  {
    label: 'Altair',
    category: 'industrias',
    image: '/images/content/ec80dc11fea8f064f339.png',
  },
  {
    label: 'University of Delaware',
    category: 'academico',
    image: '/images/content/a017ee84637f75d5bfef.png',
  },
  {
    label: 'Université de Technologie',
    category: 'academico',
    image: '/images/content/0c3acfc5c59e0d789d60.png',
  },
  {
    label: 'UNIFEI',
    category: 'academico',
    image: '/images/content/83b68888ab506fdc7ce6.png',
  },
  {
    label: 'UNESP',
    category: 'academico',
    image: '/images/content/8161f8853025ada9bd51.png',
  },
  {
    label: 'ITA',
    category: 'academico',
    image: '/images/content/bbd9ef29cf38613c0af7.png',
  },
  {
    label: 'CCM',
    category: 'instituicoes',
    image: '/images/content/1f6814692b1100ffa191.png',
  },
  { label: 'LNA', category: 'instituicoes', image: '/images/content/61d4a99d44e9d86962cf.png' },
  {
    label: 'FAPEPE',
    category: 'instituicoes',
    image: '/images/content/567aecc84e91e145abb0.png',
  },
];

export const partnerCategoryNames = {
  industrias: 'Indústrias',
  academico: 'Instituições acadêmicas',
  instituicoes: 'Instituições',
} as const;

export const partnerCategoryDescriptions = {
  industrias:
    'Empresas do setor produtivo relacionadas à pesquisa aplicada, ao desenvolvimento de materiais e à inovação tecnológica.',
  academico:
    'Universidades e centros de pesquisa ligados à produção científica, à formação acadêmica e ao intercâmbio de conhecimento.',
  instituicoes:
    'Entidades e organizações de apoio científico e tecnológico presentes na trajetória institucional do NTC.',
} as const;

export const galleryImages = [
  { src: '/images/content/7b653083d6b90f5f764d.png', alt: 'Instalações do NTC na UNIFEI' },
  { src: '/images/content/a4e20421e59be613b816.png', alt: 'Atividades do núcleo de compósitos' },
  { src: '/images/content/69ca5d66dbbda3fb97e1.jpg', alt: 'Equipe envolvida em atividades no NTC' },
  {
    src: '/images/content/07cfc1954448325f99d7.jpg',
    alt: 'Registro fotográfico da coordenação do NTC',
  },
];
