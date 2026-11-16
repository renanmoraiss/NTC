/**
 * Conteúdos editoriais preparados com base nos documentos do NTC (2025–2026).
 * Os textos são propostas para homologação, não representam aprovação formal
 * da direção nem acreditação laboratorial.
 */
export type EditorialSection = Readonly<{
  title: string;
  paragraphs?: readonly string[];
  items?: readonly string[];
}>;
export type EditorialPage = Readonly<{
  kicker: string;
  intro: string;
  sections: readonly EditorialSection[];
  source: string;
  action?: { label: string; href: string };
}>;

const confirmAvailability =
  'O escopo, os métodos, os prazos e a disponibilidade de cada serviço devem ser confirmados pelo NTC na análise da solicitação.';

export const editorialPages: Readonly<Record<string, EditorialPage>> = {
  'quem-somos': {
    kicker: 'Apresentação institucional · revisão 2026',
    intro:
      'Criado em 2012 com apoio da FINEP, o Núcleo de Tecnologia em Compósitos da Universidade Federal de Itajubá articula pesquisa, formação acadêmica, desenvolvimento tecnológico e prestação de serviços para aplicações em materiais compósitos.',
    sections: [
      {
        title: 'Atuação',
        paragraphs: [
          'O NTC desenvolve atividades de pesquisa e desenvolvimento, fabricação de protótipos, caracterização de materiais, ensaios e apoio tecnológico a demandas industriais. Seu trabalho reúne infraestrutura laboratorial e a participação de docentes, pesquisadores, técnicos e estudantes.',
        ],
      },
      {
        title: 'Coordenação',
        paragraphs: [
          'Prof. Dr. Antonio Carlos Ancelotti Junior — Professor Associado do Instituto de Engenharia Mecânica da UNIFEI e coordenador do NTC. Sua titulação e vínculo docente podem ser consultados no perfil institucional da universidade.',
        ],
      },
      {
        title: 'Princípios de trabalho',
        items: [
          'Competência técnica, qualidade dos ensaios e rastreabilidade de resultados.',
          'Ética, imparcialidade e confidencialidade de informações de clientes.',
          'Formação e capacitação de profissionais, pesquisa aplicada e melhoria contínua.',
        ],
      },
      {
        title: 'Equipe',
        paragraphs: [
          'A composição atual da equipe está sendo conferida pela coordenação. Os nomes publicados na versão anterior do site são mantidos abaixo como registro histórico e não devem ser interpretados como quadro de pessoal vigente.',
        ],
      },
    ],
    source:
      'Site institucional histórico; Política da Qualidade e Política de Imparcialidade (18/10/2026); perfil docente UNIFEI atualizado em 2026.',
    action: { label: 'Conhecer a política da qualidade', href: '/gestao-da-qualidade/' },
  },
  equipamentos: {
    kicker: 'Infraestrutura · informações de 2026',
    intro:
      'O NTC dispõe de infraestrutura de pesquisa, caracterização, fabricação e ensaios. O projeto de estruturação e consolidação do laboratório tem contribuído para ampliar seus recursos tecnológicos.',
    sections: [
      {
        title: 'Ampliação recente',
        items: [
          'Centro de usinagem CNC de quatro eixos adquirido e colocado em operação em 2026, segundo relatório de acompanhamento.',
          'Scanner 3D incluído nas aquisições do projeto, destinado ao escaneamento e à modelagem de peças.',
          'Máquina de medição por coordenadas CNC Mitutoyo recebida e submetida à manutenção e calibração; serviços metrológicos ainda dependiam de capacitação operacional na data do relatório.',
        ],
      },
      {
        title: 'Consulta de disponibilidade',
        paragraphs: [
          'Os equipamentos da relação histórica abaixo constavam do site anterior, mas sua disponibilidade atual, calibração e escopo de ensaios devem ser confirmados diretamente com o laboratório. A presença de um equipamento não significa que todos os serviços associados estejam sendo ofertados.',
        ],
      },
    ],
    source:
      'Relatório de Monitoramento de Metas, período 20/09/2025 a 20/09/2026, respostas 16–18; inventário histórico do site.',
    action: { label: 'Solicitar avaliação de serviço', href: '/como-solicitar-servicos/' },
  },
  'analise-termica': {
    kicker: 'Laboratórios · consulta de escopo',
    intro:
      'A caracterização térmica e termomecânica auxilia a análise de matérias-primas, polímeros e materiais compósitos.',
    sections: [
      {
        title: 'Técnicas descritas no acervo do NTC',
        items: [
          'Calorimetria exploratória diferencial (DSC).',
          'Análises termogravimétrica (TGA) e termomecânica (TMA).',
          'Análise dinâmico-mecânica (DMA) e caracterização reológica.',
        ],
      },
      { title: 'Solicitação', paragraphs: [confirmAvailability] },
    ],
    source:
      'Página original “Análise Térmica”; documentação de qualificação de métodos da ISO/IEC 17025 fornecida pelo NTC.',
    action: { label: 'Como solicitar ensaios', href: '/como-solicitar-servicos/' },
  },
  'processamento-e-fabricacao': {
    kicker: 'Laboratórios · atualização 2026',
    intro:
      'A fabricação e o processamento de compósitos fazem parte do histórico de atuação do NTC e se relacionam à elaboração de protótipos, dispositivos e componentes de pesquisa e ensaio.',
    sections: [
      {
        title: 'Capacidades e infraestrutura',
        paragraphs: [
          'O acervo do laboratório apresenta técnicas como moldagem por transferência de resina (RTM), infusão assistida a vácuo (VARTM) e enrolamento filamentar.',
        ],
        items: [
          'Usinagem CNC de quatro eixos em operação, conforme relatório de 2026.',
          'Emprego de recursos de modelagem e escaneamento 3D associado ao desenvolvimento de componentes.',
          'A disponibilidade de cada processo e os requisitos para fabricação são definidos após análise técnica da demanda.',
        ],
      },
    ],
    source:
      'Página original “Processamento e Fabricação”; Relatório de Monitoramento de Metas, respostas 16–18.',
    action: { label: 'Apresentar demanda técnica', href: '/como-solicitar-servicos/' },
  },
  'ensaios-mecanicos': {
    kicker: 'Laboratórios · revisão técnica',
    intro:
      'O NTC atua em ensaios mecânicos de materiais e componentes, com metodologias e condições de carregamento definidas conforme os objetivos de cada solicitação.',
    sections: [
      {
        title: 'Possibilidades descritas no site histórico',
        items: [
          'Tração, compressão, flexão e cisalhamento.',
          'Ensaios de fadiga e avaliações mecânicas de componentes.',
          'Dispositivos e bancadas específicas para necessidades de ensaios estruturais.',
        ],
      },
      {
        title: 'Qualidade e documentação',
        paragraphs: [
          'A documentação do NTC estabelece etapas de identificação e preparação de amostras, verificação de equipamentos, registros dos ensaios e emissão de relatório técnico. ' +
            confirmAvailability,
        ],
      },
    ],
    source:
      'Página original “Ensaios Mecânicos”; descrição dos processos de prestação de serviços; Relatório de Monitoramento de Metas.',
    action: { label: 'Entenda o atendimento', href: '/como-solicitar-servicos/' },
  },
  'ensaios-nao-destrutivos': {
    kicker: 'Laboratórios · revisão técnica',
    intro:
      'Métodos de inspeção não destrutiva auxiliam na identificação de possíveis descontinuidades e na avaliação de integridade de materiais e componentes.',
    sections: [
      {
        title: 'Métodos mencionados no acervo original',
        items: [
          'Inspeção por ultrassom.',
          'Emissão acústica.',
          'Termografia e outras técnicas de inspeção apresentadas na infraestrutura histórica.',
        ],
      },
      {
        title: 'Condições de atendimento',
        paragraphs: [
          confirmAvailability,
          'Resultados são documentados por relatórios técnicos, observando o método de ensaio aplicável e as condições efetivamente executadas.',
        ],
      },
    ],
    source:
      'Página original “Ensaios Não Destrutivos”; Política da Qualidade; processo técnico de ensaios.',
    action: { label: 'Solicitar orçamento', href: '/como-solicitar-servicos/' },
  },
  'caracterizacao-de-materiais': {
    kicker: 'Serviços · consulta técnica',
    intro:
      'A caracterização de materiais envolve a investigação de propriedades físicas, químicas, térmicas e mecânicas de matérias-primas, materiais compósitos e produtos.',
    sections: [
      {
        title: 'Áreas descritas no site anterior',
        items: [
          'Caracterização físico-química e morfológica.',
          'Análises térmicas e termomecânicas.',
          'Ensaios mecânicos.',
          'Inspeção e avaliação de integridade.',
        ],
      },
      {
        title: 'Antes da contratação',
        paragraphs: [
          'O NTC avalia a demanda, a metodologia requerida e a viabilidade de execução antes de apresentar uma proposta. ' +
            confirmAvailability,
          'Conforme o procedimento interno, o produto técnico da atividade é um relatório de resultados; a documentação ressalta que o NTC não emite laudos.',
        ],
      },
    ],
    source:
      'Página original “Caracterização de Materiais”; organização dos documentos e elaboração de relatórios do NTC.',
    action: { label: 'Passo a passo para contratar', href: '/como-solicitar-servicos/' },
  },
  'projeto-de-p-e-d': {
    kicker: 'Pesquisa & Desenvolvimento',
    intro:
      'O NTC desenvolve pesquisa e desenvolvimento orientados ao avanço de materiais, estruturas e processos, inclusive em colaboração com demandas da indústria.',
    sections: [
      {
        title: 'Frentes de atuação',
        items: [
          'Pesquisa aplicada e desenvolvimento experimental.',
          'Avaliação de materiais e estruturas.',
          'Projetos e protótipos com materiais compósitos.',
          'Transferência de conhecimento e apoio técnico.',
        ],
      },
      {
        title: 'Projeto de consolidação',
        paragraphs: [
          'Em 2025–2026, o NTC desenvolveu um projeto de estruturação e consolidação como laboratório tecnológico para o setor de Materiais e Estruturas, com apoio da FAPEMIG. O projeto reúne atualização de infraestrutura e iniciativas de gestão da qualidade.',
        ],
      },
    ],
    source: 'Página original “P&D”; Relatório de Monitoramento de Metas, projeto APQ00853-25.',
    action: { label: 'Conheça o projeto de modernização', href: '/modernizacao-2026/' },
  },
  projetos: {
    kicker: 'Projetos de pesquisa e tecnologia',
    intro:
      'O histórico do NTC reúne projetos em materiais compósitos e aplicações industriais. A relação antiga é preservada para referência e não equivale a um catálogo de projetos ativos.',
    sections: [
      {
        title: 'Projeto documentado em 2025–2026',
        paragraphs: [
          'Estruturação e consolidação do NTC – Núcleo de Tecnologia em Compósitos da UNIFEI como laboratório tecnológico para o setor de Materiais e Estruturas (APQ00853-25), com apoio da FAPEMIG.',
          'As iniciativas incluem modernização de infraestrutura, melhoria da gestão laboratorial, documentação técnica e preparação para requisitos da ABNT NBR ISO/IEC 17025:2017.',
        ],
      },
      {
        title: 'Projetos históricos',
        paragraphs: [
          'As referências a organizações e projetos no conteúdo anterior registram atividades passadas; não constituem afirmação de parceria ou contrato vigente.',
        ],
      },
    ],
    source: 'Relatório de Monitoramento de Metas; página original “Projetos”.',
    action: { label: 'Atualizações do projeto', href: '/modernizacao-2026/' },
  },
  parceiros: {
    kicker: 'Colaborações e histórico institucional',
    intro:
      'As atividades do NTC envolvem colaboração com instituições de pesquisa, universidade e setor produtivo.',
    sections: [
      {
        title: 'Relações institucionais',
        paragraphs: [
          'O site anterior apresenta uma galeria de organizações associadas a atividades e projetos históricos do NTC. A condição de parceria ativa, a autorização para uso de logomarcas e o período de cada vínculo ainda precisam de confirmação formal.',
        ],
        items: [
          'Universidade Federal de Itajubá (UNIFEI): vínculo institucional do laboratório.',
          'FAPEMIG: apoio ao projeto de estruturação e consolidação documentado em 2025–2026.',
        ],
      },
    ],
    source: 'Página original “Parceiros”; Relatório de Monitoramento de Metas.',
    action: { label: 'Conhecer os projetos', href: '/projetos/' },
  },
  publicacoes: {
    kicker: 'Produção científica e acervo bibliográfico',
    intro:
      'A relação de publicações recuperada do site original reúne trabalhos científicos cadastrados até 2019. Ela foi preservada abaixo como acervo bibliográfico histórico.',
    sections: [
      {
        title: 'Atualização das publicações',
        paragraphs: [
          'A atualização da produção de 2020–2026 depende de conferência bibliográfica para identificar publicações efetivamente vinculadas ao NTC e evitar a inclusão automática de trabalhos externos ao núcleo.',
        ],
        items: [
          'Conferir autoria, periódico, ano e DOI antes de acrescentar registros.',
          'Comparar a lista histórica com os currículos institucionais e bases bibliográficas.',
          'Manter distinção entre produção do pesquisador e produção atribuída ao NTC.',
        ],
      },
    ],
    source:
      'Página original “Publicações”; perfis de produção científica da UNIFEI para conferência futura.',
    action: {
      label: 'Consultar perfil de pesquisa da coordenação (UNIFEI)',
      href: 'https://gemec.unifei.edu.br/membro/antonio-carlos-ancelotti-junior/',
    },
  },
  cursos: {
    kicker: 'Capacitação',
    intro:
      'O NTC tem histórico de atividades de formação e capacitação técnica. A programação atual de cursos e treinamentos deve ser consultada diretamente com o laboratório.',
    sections: [
      {
        title: 'Cursos e treinamentos',
        paragraphs: [
          'Os avisos “Em breve!” publicados em 2017 não correspondem a uma programação confirmada para 2026. Por isso, deixaram de aparecer como ofertas vigentes.',
        ],
        items: [
          'Informações sobre novas turmas, conteúdo e inscrições dependem de divulgação oficial.',
          'Os registros de atividades anteriores permanecem disponíveis no acervo histórico.',
        ],
      },
    ],
    source: 'Página original “Cursos” e seis postagens históricas de março de 2017.',
    action: { label: 'Consultar o NTC', href: '/contato/' },
  },
  eventos: {
    kicker: 'Eventos e participação acadêmica',
    intro:
      'Confira o registro histórico de congressos, eventos científicos e atividades do NTC. As notícias anteriores permanecem datadas e não devem ser confundidas com uma agenda de eventos futuros.',
    sections: [
      {
        title: 'Programação atual',
        paragraphs: [
          'Não foi disponibilizado ao projeto um calendário oficial de eventos futuros. A inclusão de novas atividades dependerá de confirmação da coordenação.',
        ],
      },
    ],
    source: 'Página original “Eventos” e postagens históricas do WordPress.',
    action: { label: 'Consultar notícias', href: '/ultimas-noticias/' },
  },
  'ultimas-noticias': {
    kicker: 'Atualizações e memória institucional',
    intro:
      'O conteúdo da versão anterior do site reúne notícias de 2016–2019. Abaixo, os registros históricos estão organizados por data, enquanto os avanços de 2026 são apresentados separadamente como informações documentadas.',
    sections: [
      {
        title: 'Informações documentadas em 2026',
        paragraphs: [
          'O projeto de estruturação e consolidação do NTC, apoiado pela FAPEMIG, inclui modernização da infraestrutura e ações de organização da gestão da qualidade para aprimoramento dos serviços laboratoriais.',
        ],
        items: [
          'Centro de usinagem CNC de quatro eixos adquirido e operacional no laboratório.',
          'Elaboração e revisão de documentos internos de qualidade e procedimentos.',
          'Preparação para requisitos da ABNT NBR ISO/IEC 17025:2017, sem declaração de acreditação concluída.',
        ],
      },
    ],
    source:
      'Relatório de Monitoramento de Metas, resposta 18 (texto proposto para divulgação); notícias históricas do site.',
    action: { label: 'Ler sobre a modernização', href: '/modernizacao-2026/' },
  },
};

export const originalInstitutionalSlugs = Object.keys(editorialPages);
