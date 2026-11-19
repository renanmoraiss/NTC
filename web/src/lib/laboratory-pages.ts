export const laboratorySlugs = [
  'analise-termica',
  'processamento-e-fabricacao',
  'ensaios-mecanicos',
  'ensaios-nao-destrutivos',
] as const;

export type LaboratorySlug = (typeof laboratorySlugs)[number];

type LaboratoryGroup = Readonly<{
  label: string;
  items: readonly string[];
}>;

type LaboratoryMethod = Readonly<{
  title: string;
  description?: string;
  groups?: readonly LaboratoryGroup[];
}>;

type LaboratoryPhoto = Readonly<{
  src: string;
  alt: string;
}>;

type LaboratoryDetail = Readonly<{
  title: string;
  description: string;
}>;

export type LaboratoryDefinition = Readonly<{
  kicker: string;
  heading: string;
  introduction: string;
  context: string;
  focus: readonly string[];
  methodsTitle: string;
  methodsDescription: string;
  methods: readonly LaboratoryMethod[];
  details?: readonly LaboratoryDetail[];
  photos: readonly LaboratoryPhoto[];
}>;

/**
 * Apresentação das técnicas descritas no acervo institucional do NTC.
 * Não pressupõe que um processo ou equipamento esteja disponível no presente.
 */
export const laboratoryPages: Readonly<Record<LaboratorySlug, LaboratoryDefinition>> = {
  'analise-termica': {
    kicker: 'Caracterização de materiais',
    heading: 'Comportamento térmico e reológico',
    introduction:
      'As análises térmicas e termomecânicas ajudam a compreender o comportamento de polímeros, matérias-primas e materiais compósitos em diferentes condições de temperatura e solicitação.',
    context:
      'As técnicas apresentadas abrangem transições térmicas, estabilidade, comportamento viscoelástico e processabilidade de materiais.',
    focus: [
      'Transições e estabilidade térmica',
      'Propriedades dinâmico-mecânicas',
      'Viscosidade e processabilidade',
    ],
    methodsTitle: 'Técnicas de análise',
    methodsDescription:
      'Métodos de caracterização e exemplos de amostras e propriedades investigadas.',
    methods: [
      {
        title: 'Calorimetria Exploratória Diferencial (DSC)',
        description:
          'Estudo das transformações térmicas de materiais a partir de eventos associados à variação de energia.',
        groups: [
          {
            label: 'Tipos de amostra',
            items: [
              'Plásticos, borrachas, resinas e materiais orgânicos',
              'Pós, fibras e tecidos',
              'Pastas, cremes, géis e líquidos',
            ],
          },
          {
            label: 'Aplicações',
            items: [
              'Fusão, cristalização e transição vítrea',
              'Entalpia de reações e grau de cristalinidade',
              'Estabilidade, decomposição e grau de cura',
              'Envelhecimento e efeito de aditivos',
            ],
          },
        ],
      },
      {
        title: 'Análise Dinâmico-Mecânica (DMA)',
        description:
          'Caracterização da resposta mecânica de polímeros e compósitos em diferentes condições de frequência e temperatura.',
        groups: [
          {
            label: 'Amostras e condições',
            items: [
              'Amostras sólidas adaptáveis a acessórios de flexão, compressão e cisalhamento',
              'Ensaios em múltiplas frequências',
            ],
          },
          {
            label: 'Aplicações',
            items: [
              'Rigidez, amortecimento e módulos mecânicos',
              'Transição vítrea e comportamento de blendas poliméricas',
              'Cura, pós-cura, envelhecimento, fluência e relaxação',
            ],
          },
        ],
      },
      {
        title: 'Análises Termomecânica e Termogravimétrica (TMA/TGA)',
        description:
          'Investigação de alterações dimensionais e do comportamento dos materiais durante variações de temperatura.',
        groups: [
          {
            label: 'Tipos de amostra',
            items: [
              'Fibras, polímeros e compósitos',
              'Amostras sólidas, líquidas ou em gel, conforme o método',
            ],
          },
          {
            label: 'Aplicações',
            items: [
              'Expansão e contração térmica',
              'Relaxação, fluência e resposta viscoelástica',
              'Fusão, degradação, decomposição e liberação de voláteis',
            ],
          },
        ],
      },
      {
        title: 'Análise Reológica por Torque',
        description:
          'Avaliação de parâmetros relacionados ao escoamento e ao processamento de formulações.',
        groups: [
          {
            label: 'Tipos de amostra',
            items: [
              'Materiais líquidos e em gel',
              'Tintas, resinas termoplásticas, cosméticos e alimentos',
            ],
          },
          {
            label: 'Aplicações',
            items: [
              'Processabilidade, consistência e textura',
              'Viscosidade e ponto de gel',
              'Influência de aditivos, emulsificantes e corantes',
              'Separação de fases',
            ],
          },
        ],
      },
    ],
    photos: [
      {
        src: '/images/content/cb046f3d5ad53e16021e.png',
        alt: 'Registro de equipamento relacionado à análise térmica no acervo do NTC',
      },
    ],
  },
  'processamento-e-fabricacao': {
    kicker: 'Fabricação de compósitos',
    heading: 'Processos de moldagem e fabricação',
    introduction:
      'O processamento de materiais compósitos envolve técnicas de conformação, impregnação e consolidação para o desenvolvimento de peças, dispositivos e protótipos.',
    context:
      'Os registros do NTC reúnem processos aplicados a materiais termorrígidos e termoplásticos, com diferentes geometrias, fibras de reforço e sistemas de resina.',
    focus: [
      'Moldagem e infusão de resinas',
      'Laminação e consolidação',
      'Fabricação de perfis e protótipos',
    ],
    methodsTitle: 'Processos de fabricação',
    methodsDescription:
      'Técnicas apresentadas na trajetória laboratorial do núcleo e suas principais aplicações.',
    methods: [
      {
        title: 'RTM — Moldagem por Transferência de Resina',
        description:
          'Injeção de resina líquida em um molde com reforço fibroso, seguida de solidificação na geometria da peça.',
        groups: [
          {
            label: 'Etapas descritas',
            items: [
              'Projeto e simulação da peça',
              'Desenvolvimento do molde metálico',
              'Fabricação e ensaio do componente',
            ],
          },
        ],
      },
      {
        title: 'VARTM — Infusão Assistida a Vácuo',
        description:
          'Processo de infusão de resina utilizado no desenvolvimento de componentes estruturais em materiais compósitos.',
        groups: [
          {
            label: 'Aplicações apresentadas',
            items: [
              'Componentes aeronáuticos e automotivos',
              'Peças para telescópios',
              'Aplicações em petróleo e gás e no setor de energia',
            ],
          },
        ],
      },
      {
        title: 'Laminação Manual',
        description:
          'Fabricação de laminados de matriz termorrígida por deposição manual de camadas de reforço e resina.',
        groups: [
          {
            label: 'Exemplos de peças',
            items: [
              'Placas e carcaças',
              'Carenagens automobilísticas',
              'Protótipos de pequena escala',
            ],
          },
        ],
      },
      {
        title: 'Consolidação sob Pressão',
        description:
          'Conformação de compósitos termoplásticos em prensa hidráulica, após definição dos moldes e do ciclo de processamento.',
        groups: [
          {
            label: 'Materiais citados',
            items: [
              'Fibra de carbono com PEEK, PET ou PA',
              'Fibra de vidro com PET',
              'Fibras naturais com polipropileno',
            ],
          },
        ],
      },
      {
        title: 'Enrolamento Filamentar',
        description:
          'Fabricação de perfis fechados, como cilindros, cones e tubos, mediante deposição de reforços sobre um mandril rotativo.',
        groups: [
          {
            label: 'Materiais citados',
            items: [
              'Fibras de vidro ou carbono com resinas poliéster ou epóxi',
              'Fibras naturais com resinas termorrígidas',
              'Sistemas termoplásticos com aquecimento por infravermelho',
            ],
          },
        ],
      },
      {
        title: 'Laminação por Prepreg',
        description:
          'Laminação com reforços pré-impregnados, mencionada entre os processos de fabricação do NTC.',
      },
    ],
    photos: [
      {
        src: '/images/content/37b7243e1507ec85b263.png',
        alt: 'Primeiro registro fotográfico de processamento de compósitos no NTC',
      },
      {
        src: '/images/content/7e52c331c63e72e69266.png',
        alt: 'Segundo registro fotográfico de processamento de compósitos no NTC',
      },
      {
        src: '/images/content/e0f357b6b1fe694a49f7.png',
        alt: 'Terceiro registro fotográfico de processamento de compósitos no NTC',
      },
    ],
  },
  'ensaios-mecanicos': {
    kicker: 'Caracterização mecânica',
    heading: 'Avaliação do comportamento de materiais e componentes',
    introduction:
      'A caracterização mecânica permite avaliar a resposta de materiais compósitos e componentes submetidos a diferentes solicitações e condições de carregamento.',
    context:
      'Os registros do laboratório abrangem ensaios estáticos, de fadiga, impacto e carregamento dinâmico, associados a ferramentas de aquisição e análise de deformações.',
    focus: [
      'Carregamentos estáticos',
      'Fadiga e solicitações dinâmicas',
      'Medição e análise de deformações',
    ],
    methodsTitle: 'Modalidades de ensaio',
    methodsDescription:
      'Principais modalidades de avaliação mecânica presentes no acervo técnico do NTC.',
    methods: [
      {
        title: 'Ensaios Estáticos',
        description:
          'Caracterização de materiais em condições de carregamento controlado, incluindo tração, compressão, flexão e cisalhamento.',
      },
      {
        title: 'Ensaios de Fadiga',
        description:
          'Avaliação do comportamento de amostras submetidas a carregamentos repetitivos, incluindo solicitações axiais e torcionais.',
      },
      {
        title: 'Ensaios de Impacto',
        description:
          'Investigação da resposta de materiais e componentes a solicitações de impacto.',
      },
      {
        title: 'Ensaios Dinâmicos e Fluência',
        description:
          'Métodos apresentados na infraestrutura do NTC para estudar a resposta mecânica dependente da solicitação e do tempo.',
      },
    ],
    details: [
      {
        title: 'Vídeo-extensometria (AVE)',
        description:
          'Técnica de acompanhamento da deformação por vídeo durante ensaios de carregamento estático, sem contato por extensômetros mecânicos.',
      },
      {
        title: 'Correlação Digital de Imagens (DIC)',
        description:
          'Recurso de análise por imagens utilizado para observar campos bidimensionais de deformação durante a solicitação de amostras.',
      },
    ],
    photos: [
      {
        src: '/images/content/e703e918df711b783b1d.jpg',
        alt: 'Primeiro registro do laboratório de ensaios mecânicos do NTC',
      },
      {
        src: '/images/content/997a03f4d11aaf747c3f.jpg',
        alt: 'Segundo registro do laboratório de ensaios mecânicos do NTC',
      },
      {
        src: '/images/content/e475773b77d3f8200ce4.jpg',
        alt: 'Terceiro registro do laboratório de ensaios mecânicos do NTC',
      },
      {
        src: '/images/content/3d3dd598e01bcefedfb8.jpg',
        alt: 'Quarto registro do laboratório de ensaios mecânicos do NTC',
      },
    ],
  },
  'ensaios-nao-destrutivos': {
    kicker: 'Inspeção e integridade',
    heading: 'Inspeção de materiais e componentes',
    introduction:
      'Os ensaios não destrutivos reúnem métodos de inspeção que auxiliam a identificar descontinuidades e avaliar aspectos da integridade de laminados, perfis, tubos e componentes.',
    context:
      'As técnicas descritas envolvem inspeção de regiões internas, avaliação de superfícies e observação microscópica de materiais compósitos.',
    focus: [
      'Detecção de descontinuidades',
      'Inspeção superficial',
      'Análise microscópica',
    ],
    methodsTitle: 'Métodos de inspeção',
    methodsDescription:
      'Recursos e aplicações de inspeção apresentados nos registros do laboratório.',
    methods: [
      {
        title: 'Ultrassom',
        description:
          'Método de inspeção não destrutiva empregado na identificação de descontinuidades internas.',
        groups: [
          {
            label: 'Possíveis verificações',
            items: [
              'Descontinuidades, fraturas internas e porosidade',
              'Delaminações e regiões de impregnação incompleta',
              'Microtrincas e diferenças entre fases presentes',
            ],
          },
        ],
      },
      {
        title: 'Líquidos Penetrantes',
        description:
          'Inspeção de descontinuidades superficiais abertas, incluindo trincas finas, por meio da aplicação e observação de líquido penetrante.',
      },
      {
        title: 'Microscopia',
        description:
          'Observação de superfícies e fraturas para identificação de aspectos microscópicos relacionados ao material.',
        groups: [
          {
            label: 'Recursos citados',
            items: [
              'Microscópio Eletrônico de Varredura (MEV)',
              'Microscópio óptico',
              'Estereoscópio óptico',
            ],
          },
        ],
      },
      {
        title: 'Outras técnicas de inspeção',
        description:
          'O acervo de caracterização do núcleo também apresenta termografia e emissão acústica entre os métodos de avaliação não destrutiva.',
        groups: [
          {
            label: 'Métodos apresentados',
            items: ['Termografia', 'Emissão acústica'],
          },
        ],
      },
    ],
    photos: [
      {
        src: '/images/content/48f5f85473ea691e3df9.jpg',
        alt: 'Primeiro registro de equipamentos de inspeção do NTC',
      },
      {
        src: '/images/content/34f2f05c960cd4df4326.jpg',
        alt: 'Segundo registro de equipamentos de inspeção do NTC',
      },
      {
        src: '/images/content/6d1a0588d111334e3bf4.jpg',
        alt: 'Terceiro registro de equipamentos de inspeção do NTC',
      },
    ],
  },
};

export function isLaboratorySlug(slug: string): slug is LaboratorySlug {
  return Object.prototype.hasOwnProperty.call(laboratoryPages, slug);
}
