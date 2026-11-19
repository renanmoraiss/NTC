export type ResearchDevelopmentArea = {
  title: string;
  description: string;
  topics: readonly string[];
};

export const researchDevelopmentAreas: readonly ResearchDevelopmentArea[] = [
  {
    title: 'Atividades de P&D',
    description: 'Etapas de investigação, desenvolvimento e apoio técnico.',
    topics: [
      'Pesquisa Básica Dirigida',
      'Pesquisa Aplicada',
      'Desenvolvimento Experimental',
      'Serviços de Apoio Técnico',
    ],
  },
  {
    title: 'Aplicação',
    description: 'Frentes de aplicação e cooperação em inovação tecnológica.',
    topics: [
      'Tecnologia',
      'Capacitação Tecnológica',
      'Programas de Pesquisa e Desenvolvimento',
      'Projetos Cooperativos',
    ],
  },
  {
    title: 'Mercado Competitivo',
    description: 'Aspectos relacionados ao planejamento e às prioridades de P&D.',
    topics: [
      'Consequências do novo mercado',
      'Priorização',
      'Linhas prioritárias de P&D',
      'Estratégias de novos negócios',
    ],
  },
  {
    title: 'Resultados',
    description: 'Possíveis resultados e desdobramentos de projetos de pesquisa e desenvolvimento.',
    topics: [
      'Lucratividade',
      'Empreendedorismo',
      'Patente',
      'Produção literária científica',
      'Capacitação profissional',
      'Transferência de tecnologia',
      'Inovação',
    ],
  },
];
