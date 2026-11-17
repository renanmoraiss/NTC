/** Relação vigente autorizada pela equipe do NTC em 17/11/2026.
 * Fonte: planilha "Dados Equipe NTC.xlsx" entregue para divulgação institucional.
 * A fonte não informa cargos, fotografias ou categorias profissionais.
 */
export type CurrentTeamMember = Readonly<{
  name: string;
  email: string;
  linkedin?: string;
  lattes: string;
}>;

export const currentTeam: readonly CurrentTeamMember[] = [
  {
    name: 'Diego Morais Junqueira',
    email: 'thejunqueira@gmail.com',
    lattes: 'https://lattes.cnpq.br/7336322947145042',
  },
  {
    name: 'Thiago de Freitas Silvano',
    email: 'silvano@unifei.edu.br',
    lattes: 'https://lattes.cnpq.br/8049864607657389',
  },
  {
    name: 'Gustavo Henrique Maia dos Santos',
    email: 'guxtavo.maiads@gmail.com',
    linkedin: 'https://www.linkedin.com/in/gustavomaiaemt/',
    lattes: 'https://lattes.cnpq.br/8005309961181485',
  },
  {
    name: 'Antonio Carlos Ancelotti Junior',
    email: 'ancelotti@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/antonio-carlos-ancelotti-junior-aa9aaa45',
    lattes: 'https://lattes.cnpq.br/1216552811518794',
  },
  {
    name: 'Kleber Roberto da Silva Santos',
    email: 'santoskr@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/kleber-santos-551b0820',
    lattes: 'https://lattes.cnpq.br/0821537786585254',
  },
  {
    name: 'Eduardo Ribeiro Ancelotti',
    email: 'eduardo.ancelotti@gmail.com',
    linkedin: 'https://www.linkedin.com/in/eduardoancelotti',
    lattes: 'https://lattes.cnpq.br/9570448750201167',
  },
  {
    name: 'Felipe Eduardo Ribeiro Silva',
    email: 'felipeersilva@gmail.com',
    linkedin: 'https://www.linkedin.com/in/felipeersilva/',
    lattes: 'https://lattes.cnpq.br/9312699423184548',
  },
  {
    name: 'Renan de Souza Stockler Morais',
    email: 'd2025015820@unifei.edu.br',
    linkedin: 'https://www.linkedin.com/in/renanmoraiss/',
    lattes: 'https://lattes.cnpq.br/6065654001074691',
  },
  {
    name: 'José Claudio Isaias',
    email: 'joseclaudio.isaias@unifei.edu.br',
    lattes: 'https://lattes.cnpq.br/1383996217137752',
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
