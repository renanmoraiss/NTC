import { isCurrentTeamMember } from './current-team';
import { teamRecords } from './records';

/**
 * Agrupamento registrado na relação nominal da página institucional do NTC.
 * Nomes abreviados são mantidos quando não existe biografia individual verificável.
 * O agrupamento indica a formação associada ao período registrado, não o grau atual.
 */
export type FormerTeamCategory =
  'graduacao' | 'mestrado' | 'doutorado' | 'pos-doutorado' | 'outros';

export type FormerTeamMember = Readonly<{
  name: string;
  slug?: string;
  group: FormerTeamCategory;
}>;

export const formerTeamGroups: readonly Readonly<{
  id: FormerTeamCategory;
  label: string;
  description: string;
}>[] = [
  {
    id: 'graduacao',
    label: 'Graduação',
    description: 'Estudantes que participaram de atividades do núcleo durante a graduação.',
  },
  {
    id: 'mestrado',
    label: 'Mestrado',
    description: 'Integrantes vinculados às atividades de pós-graduação em nível de mestrado.',
  },
  {
    id: 'doutorado',
    label: 'Doutorado',
    description: 'Pesquisadores e estudantes vinculados às atividades de doutorado.',
  },
  {
    id: 'pos-doutorado',
    label: 'Pós-doutorado',
    description: 'Pesquisadores que participaram das atividades de pós-doutorado.',
  },
  {
    id: 'outros',
    label: 'Outros integrantes',
    description: 'Perfis individuais do NTC sem classificação nesta relação nominal.',
  },
];

const historicalRoster: readonly FormerTeamMember[] = [
  { name: 'Bruno Antonieto', group: 'graduacao' },
  { name: 'Renato L. de Lello', group: 'graduacao' },
  { name: 'Rubens Rafahin', slug: 'rubens-augusto-carvalho-rafanhim', group: 'graduacao' },
  { name: 'Bárbara Righetti', slug: 'barbara-righetti-de-souza', group: 'graduacao' },
  { name: 'Davi Megda', slug: 'davi-megda-marinho', group: 'graduacao' },
  { name: 'Estefânia Zielinski', slug: 'estefania-zielinski', group: 'graduacao' },
  { name: 'Paloma Leite', slug: 'paloma-de-souza-leite', group: 'graduacao' },
  { name: 'Monique Santos', group: 'graduacao' },
  { name: 'Daniel Aló', group: 'graduacao' },
  { name: 'Diego Junqueira', slug: 'diego-morais-junqueira', group: 'mestrado' },
  { name: 'Gabriel Barban', slug: 'gabriel-barban', group: 'mestrado' },
  { name: 'Gustavo Ferraro', group: 'mestrado' },
  { name: 'Cristian Ialen Estevão', group: 'mestrado' },
  { name: 'Juliana Alves', group: 'doutorado' },
  { name: 'Daniel Consoli Silveira', slug: 'daniel-consoli-silveira', group: 'doutorado' },
  { name: 'Lorena Miranda', slug: 'lorena-cristina-miranda-barbosa', group: 'doutorado' },
  { name: 'Daniel Brighenti', slug: 'daniel-brighenti-bortoluzzi', group: 'doutorado' },
  { name: 'Olívia Raponi', slug: 'olivia-raponi', group: 'doutorado' },
  { name: 'Tiago Lara', slug: 'thiago-luiz-lara-oliveira', group: 'doutorado' },
  { name: 'Daouda Kane', group: 'doutorado' },
  { name: 'Loïc R. Le Bourlegat', group: 'doutorado' },
  { name: 'Jean Suveges', group: 'doutorado' },
  { name: 'Dario de Almeida Jané', group: 'doutorado' },
  { name: 'Angelo de Souza', group: 'doutorado' },
  { name: 'Denise Hirayama', slug: 'denise-hirayama', group: 'pos-doutorado' },
  { name: 'Carlos Brito', group: 'pos-doutorado' },
  { name: 'Ricardo Mello Di Benedetto', slug: 'ricardo', group: 'pos-doutorado' },
];

/**
 * Textos curtos para os cartões, baseados exclusivamente nas informações
 * de teamRecords. A biografia de acervo permanece intacta na página individual.
 * Nunca usar verbos que descrevam a fonte em vez da pessoa.
 */
export const formerTeamSummaries: Readonly<Record<string, string>> = {
  'rubens-augusto-carvalho-rafanhim':
    'Formação em Matemática e estudos em Engenharia Mecânica na UNIFEI. Iniciação científica no NTC a partir de 2016 e participação no Coyotes Moto Racing.',
  'gabriel-barban':
    'Graduação em Engenharia de Materiais e mestrado em Materiais para Engenharia na UNIFEI. Atuação em fabricação e caracterização de compósitos.',
  'olivia-raponi':
    'Graduação e mestrado em Engenharia de Materiais pela UNIFEI. Pesquisa em polímeros, materiais compósitos e caracterização térmica no NTC.',
  'daniel-consoli-silveira':
    'Engenheiro Mecânico pela UNIFEI e doutor em Engenharia Mecânica (Materiais) pela UNESP. Pesquisa em compósitos avançados, análises térmicas e otimização de processos.',
  ricardo:
    'Formação em Engenharia de Materiais e pesquisa de doutorado em compósitos termoplásticos, com período no Center for Composite Materials da University of Delaware.',
  'denise-hirayama':
    'Participação em pesquisas sobre materiais compósitos e na orientação de trabalhos de pós-graduação no NTC.',
  'davi-megda-marinho':
    'Estudos em Engenharia Mecânica na UNIFEI e participação no projeto universitário de motovelocidade Coyotes Moto Racing.',
  'barbara-righetti-de-souza':
    'Iniciação científica em Engenharia de Materiais na UNIFEI e coautoria de estudo sobre compósitos termoplásticos de juta e polipropileno.',
  'daniel-brighenti-bortoluzzi':
    'Formação em Engenharia de Materiais pela UFSC e mestrado pela UNIFEI, com pesquisa de doutorado em Materiais para Engenharia.',
};

const coveredSlugs = new Set<string>(
  historicalRoster.flatMap((person) => (person.slug ? [person.slug] : [])),
);

/** Preserva todas as biografias sem duplicar quem consta na equipe atual. */
export const formerTeam: readonly FormerTeamMember[] = [
  ...historicalRoster
    .map((person): FormerTeamMember => {
      const profile = person.slug
        ? teamRecords.find((item) => item.slug === person.slug)
        : undefined;
      return profile ? { ...person, name: profile.name } : person;
    })
    .filter((person) => !isCurrentTeamMember(person.name)),
  ...teamRecords
    .filter((person) => !coveredSlugs.has(person.slug) && !isCurrentTeamMember(person.name))
    .map((person) => ({ name: person.name, slug: person.slug, group: 'outros' as const })),
];
