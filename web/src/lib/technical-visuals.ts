/** Fotografias e imagens próprias capturadas da apresentação pública do NTC.
 * Não associa equipamentos de 2016-2019 à condição operacional atual. */
export type TechnicalVisual = Readonly<{ src: string; alt: string; caption: string }>;

export const technicalVisuals: Record<string, TechnicalVisual> = {
  'quem-somos': {
    src: '/images/content/7b653083d6b90f5f764d.png',
    alt: 'Instalações do Núcleo de Tecnologia em Compósitos na UNIFEI',
    caption: 'Instalações e atividades de pesquisa em engenharia de materiais',
  },
  equipamentos: {
    src: '/images/content/e475773b77d3f8200ce4.jpg',
    alt: 'Equipamento de ensaio mecânico fotografado no NTC',
    caption: 'Infraestrutura laboratorial de ensaios de materiais',
  },
  'analise-termica': {
    src: '/images/ntc-laboratory-3133.jpg',
    alt: 'Amostras de materiais compósitos do acervo institucional do NTC',
    caption: 'Materiais compósitos utilizados na pesquisa e caracterização',
  },
  'processamento-e-fabricacao': {
    src: '/images/content/0e64300f04430e84857d.jpg',
    alt: 'Equipamento de fabricação e processamento em laboratório',
    caption: 'Processos de fabricação e desenvolvimento de compósitos',
  },
  'ensaios-mecanicos': {
    src: '/images/content/e475773b77d3f8200ce4.jpg',
    alt: 'Máquina de ensaios mecânicos em laboratório',
    caption: 'Ensaios mecânicos e avaliação estrutural',
  },
  'ensaios-nao-destrutivos': {
    src: '/images/content/4a5547cce5f1ebb184c3.jpg',
    alt: 'Equipamento de inspeção para ensaios não destrutivos',
    caption: 'Inspeção e avaliação não destrutiva de componentes',
  },
  'caracterizacao-de-materiais': {
    src: '/images/ntc-laboratory-3133.jpg',
    alt: 'Bancada e equipamentos do laboratório de materiais compósitos',
    caption: 'Análise e caracterização de materiais',
  },
  'projeto-de-p-e-d': {
    src: '/images/content/9874e9156d8448cbcb1e.jpg',
    alt: 'Espaço laboratorial do NTC',
    caption: 'Pesquisa aplicada, prototipagem e desenvolvimento tecnológico',
  },
  projetos: {
    src: '/images/ntc-laboratory-4269.jpg',
    alt: 'Processo de usinagem de componente em equipamento do NTC',
    caption: 'Pesquisa aplicada, prototipagem e desenvolvimento tecnológico',
  },
  parceiros: {
    src: '/images/partnerships-network.svg',
    alt: 'Ilustração institucional das conexões entre pesquisa, indústria e instituições',
    caption: 'Cooperação entre conhecimento científico, setor produtivo e instituições',
  },
  publicacoes: {
    src: '/images/ntc-laboratory-3133.jpg',
    alt: 'Amostras de tecidos de materiais compósitos do acervo do NTC',
    caption: 'Materiais compósitos em pesquisa e desenvolvimento',
  },
  cursos: {
    src: '/images/content/c37bc074779c5c308b5c.jpg',
    alt: 'Atividade acadêmica e técnica de capacitação',
    caption: 'Formação e capacitação profissional em engenharia',
  },
  eventos: {
    src: '/images/content/a2f7ba5da69d97e2c9ab.jpg',
    alt: 'Registro histórico de premiação em congresso de materiais compósitos',
    caption: 'Participação em congressos e divulgação científica',
  },
  'ultimas-noticias': {
    src: '/images/content/4b4f1951ad90ee386c33.jpg',
    alt: 'Apresentação de trabalho técnico em evento científico',
    caption: 'Notícias, eventos e resultados de pesquisa',
  },
  'gestao-da-qualidade': {
    src: '/images/content/6e64d83b548e3a246a22.jpg',
    alt: 'Equipamento utilizado para caracterização mecânica',
    caption: 'Rastreabilidade, competência técnica e controle de resultados',
  },
  'como-solicitar-servicos': {
    src: '/images/ntc-equipment-9566.jpg',
    alt: 'Amostra curva submetida a equipamento de ensaio mecânico do acervo NTC',
    caption: 'Do preparo da amostra à documentação dos resultados',
  },
  'modernizacao-2026': {
    src: '/images/ntc-laboratory-4269.jpg',
    alt: 'Estrutura de laboratório de materiais compósitos',
    caption: 'Estrutura física e capacidades técnicas do núcleo',
  },
};
