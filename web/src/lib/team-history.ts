import { isCurrentTeamMember } from './current-team';
import { teamRecords } from './records';

/**
 * Relação nominal da seção "Nossa Equipe" da página institucional do NTC.
 * A lista conserva nomes abreviados quando não existe perfil individual verificado.
 * Os perfis individuais mantêm as URLs cadastradas.
 */
const historicalRoster = [
  { name: 'Bruno Antonieto' },
  { name: 'Renato L. de Lello' },
  { name: 'Rubens Rafahin', slug: 'rubens-augusto-carvalho-rafanhim' },
  { name: 'Bárbara Righetti', slug: 'barbara-righetti-de-souza' },
  { name: 'Davi Megda', slug: 'davi-megda-marinho' },
  { name: 'Estefânia Zielinski', slug: 'estefania-zielinski' },
  { name: 'Paloma Leite', slug: 'paloma-de-souza-leite' },
  { name: 'Monique Santos' },
  { name: 'Daniel Aló' },
  { name: 'Diego Junqueira', slug: 'diego-morais-junqueira' },
  { name: 'Gabriel Barban', slug: 'gabriel-barban' },
  { name: 'Gustavo Ferraro' },
  { name: 'Cristian Ialen Estevão' },
  { name: 'Juliana Alves' },
  { name: 'Lorena Miranda', slug: 'lorena-cristina-miranda-barbosa' },
  { name: 'Daniel Brighenti', slug: 'daniel-brighenti-bortoluzzi' },
  { name: 'Olívia Raponi', slug: 'olivia-raponi' },
  { name: 'Tiago Lara', slug: 'thiago-luiz-lara-oliveira' },
  { name: 'Daouda Kane' },
  { name: 'Loïc R. Le Bourlegat' },
  { name: 'Jean Suveges' },
  { name: 'Dario de Almeida Jané' },
  { name: 'Angelo de Souza' },
  { name: 'Denise Hirayama', slug: 'denise-hirayama' },
  { name: 'Carlos Brito' },
  { name: 'Ricardo Mello Di Benedetto', slug: 'ricardo' },
] as const;

export type FormerTeamMember = Readonly<{ name: string; slug?: string }>;

const coveredSlugs = new Set<string>(
  historicalRoster.flatMap((person) => ('slug' in person ? [person.slug] : [])),
);

/** União da relação nominal e das biografias: não perde nomes nem inventa URLs pessoais. */
export const formerTeam: readonly FormerTeamMember[] = [
  ...historicalRoster
    .map((person): FormerTeamMember => {
      const profile =
        'slug' in person ? teamRecords.find((item) => item.slug === person.slug) : null;
      return profile ? { name: profile.name, slug: profile.slug } : { name: person.name };
    })
    .filter((person) => !isCurrentTeamMember(person.name)),
  ...teamRecords
    .filter((person) => !coveredSlugs.has(person.slug) && !isCurrentTeamMember(person.name))
    .map((person) => ({ name: person.name, slug: person.slug })),
];
