/** Cadastro institucional vigente enviado e autorizado pelo NTC em novembro de 2026.
 * Nomes, contatos e perfis: "Dados Equipe NTC.xlsx" e inclusões informadas em novembro de 2026.
 * Fotografias autorizadas: anexos nominados da equipe, inclusive Felipe_S.png atualizado.
 * Não atribuir cargos ou biografias que não constem das fontes institucionais.
 */
export type CurrentTeamMember = Readonly<{
  name: string;
  slug: string;
  photo: string;
  /** Foco e aproximação do rosto para recortes quadrados; a foto não é editada. */
  portrait: Readonly<{ x: number; y: number; zoom: number }>;
  email?: string;
  linkedin?: string;
  lattes?: string;
}>;

export const currentTeam: readonly CurrentTeamMember[] = [
  {
    name: 'Antonio Carlos Ancelotti Junior',
    slug: 'antonio-carlos-ancelotti-junior',
    photo: '/images/team/current/antonio-carlos-ancelotti-junior.webp',
    portrait: { x: 51, y: 45, zoom: 1.5 },
    email: 'ancelotti@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/antonio-carlos-ancelotti-junior-aa9aaa45',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/1216552811518794',
  },
  {
    name: 'Thiago de Freitas Silvano',
    slug: 'thiago-de-freitas-silvano',
    photo: '/images/team/current/thiago-de-freitas-silvano.webp',
    portrait: { x: 50, y: 43, zoom: 1.25 },
    email: 'silvano@unifei.edu.br',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/8049864607657389',
  },
  {
    name: 'Diego Morais Junqueira',
    slug: 'diego-morais-junqueira',
    photo: '/images/team/current/diego-morais-junqueira.webp',
    portrait: { x: 50, y: 44, zoom: 1.25 },
    email: 'thejunqueira@gmail.com',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/7336322947145042',
  },
  {
    name: 'Gustavo Henrique Maia dos Santos',
    slug: 'gustavo-henrique-maia-dos-santos',
    photo: '/images/team/current/gustavo-henrique-maia-dos-santos.webp',
    portrait: { x: 54, y: 37, zoom: 2.7 },
    email: 'guxtavo.maiads@gmail.com',
    linkedin: 'https://www.linkedin.com/in/gustavomaiaemt/',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/8005309961181485',
  },
  {
    name: 'Kleber Roberto da Silva Santos',
    slug: 'kleber-roberto-da-silva-santos',
    photo: '/images/team/current/kleber-roberto-da-silva-santos.webp',
    portrait: { x: 49, y: 48, zoom: 1.1 },
    email: 'santoskr@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/kleber-santos-551b0820',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/0821537786585254',
  },
  {
    name: 'Eduardo Ribeiro Ancelotti',
    slug: 'eduardo-ribeiro-ancelotti',
    photo: '/images/team/current/eduardo-ribeiro-ancelotti.webp',
    portrait: { x: 51, y: 23, zoom: 3.8 },
    email: 'eduardo.ancelotti@gmail.com',
    linkedin: 'https://www.linkedin.com/in/eduardoancelotti',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/9570448750201167',
  },
  {
    name: 'Felipe Eduardo Ribeiro Silva',
    slug: 'felipe-eduardo-ribeiro-silva',
    photo: '/images/team/current/felipe-eduardo-ribeiro-silva.webp',
    portrait: { x: 50, y: 42, zoom: 1.2 },
    email: 'felipeersilva@gmail.com',
    linkedin: 'https://www.linkedin.com/in/felipeersilva/',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/9312699423184548',
  },
  {
    name: 'Renan de Souza Stockler Morais',
    slug: 'renan-de-souza-stockler-morais',
    photo: '/images/team/current/renan-de-souza-stockler-morais.webp',
    portrait: { x: 51, y: 40, zoom: 1.4 },
    email: 'd2025015820@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/renanmoraiss/',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/6065654001074691',
  },
  {
    name: 'José Claudio Isaias',
    slug: 'jose-claudio-isaias',
    photo: '/images/team/current/jose-claudio-isaias.webp',
    portrait: { x: 50, y: 54, zoom: 1.1 },
    email: 'joseclaudio.isaias@unifei.edu.br',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/1383996217137752',
  },
  {
    name: 'Luis Gustavo Da Palma Fernandes',
    slug: 'luis-gustavo-da-palma-fernandes',
    photo: '/images/team/current/luis-gustavo-da-palma-fernandes.webp',
    portrait: { x: 50, y: 40, zoom: 1.35 },
    email: 'luis.gdpf337@gmail.com',
    linkedin: 'https://www.linkedin.com/in/luis-gustavo-fernandes-291979380/',
  },
  {
    name: 'Giovanni Rodrigues Pereira',
    slug: 'giovanni-rodrigues-pereira',
    photo: '/images/team/current/giovanni-rodrigues-pereira.webp',
    portrait: { x: 50, y: 46, zoom: 1.15 },
    email: 'giovanni.proxy@gmail.com',
    linkedin: 'https://www.linkedin.com/in/giovanni-rodrigues-pereira-19511551/',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/4286213522867808',
  },
  {
    name: 'Rubens Augusto Carvalho Rafanhim',
    slug: 'rubens-augusto-carvalho-rafanhim',
    photo: '/images/team/current/rubens-augusto-carvalho-rafanhim.webp',
    portrait: { x: 50, y: 50, zoom: 1 },
    linkedin: 'https://www.linkedin.com/in/rubens-augusto-b742ba101',
    lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/0699437141025896',
  },
];

function normalizedName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

const currentNames = new Set(currentTeam.map((member) => normalizedName(member.name)));

/** Evita apresentar integrantes vigentes como ex-integrantes do arquivo histórico. */
export function isCurrentTeamMember(name: string): boolean {
  return currentNames.has(normalizedName(name));
}
