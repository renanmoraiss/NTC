/** Transcrição da página pública em 12/11/2026. Ver docs/inventory/home-source.json. */
export const institution = {
  name: 'Núcleo de Tecnologia em Compósitos',
  university: 'Universidade Federal de Itajubá',
  source: 'https://www.ntc.eng.br/',
  purpose:
    'O Núcleo de Tecnologia em Compósitos tem como objetivo manter-se na vanguarda tecnológica para os setores de processamento, ensaio e caracterização de materiais compósitos.',
  phone: '(35) 3629-1948',
  phoneHref: 'tel:+553536291948',
  email: 'ntc@ntc.eng.br',
  address: [
    'Av. Benedito Pereira Santos, 1303',
    'Bairro Pinheirinho',
    'CEP: 37500-903',
    'Itajubá - MG',
  ],
} as const;

export const homeContent = {
  about: 'Saiba mais sobre o Núcleo de Tecnologia em Compósitos.',
  infrastructure:
    'O NTC tem uma infraestrutura própria para materiais compósitos e dispõe dos mais modernos equipamentos de análises térmicas, ensaios mecânicos, fabricação de componentes compósitos e de ensaios não-destrutivos.',
  market:
    'Confira as atividades do NTC que envolvem o aprimoramento de conhecimento técnico, equipe multidisciplinar e multiprofissional, transferência de tecnologia e internacionalização.',
  installations:
    'O HANGAR-UNIFEI é um novo espaço que abriga os laboratórios de aeronaves e veículos aéreos não tripulados, aerodinâmica, simuladores e de materiais compósitos.',
  activities: [
    {
      title: 'Recursos Humanos',
      text: 'O NTC contempla os cursos de Graduação em Engenharia Aeronáutica, Mecânica e de Materiais da UNIFEI.',
    },
    {
      title: 'Capacitação Profissional',
      text: 'Pesquisadores de Programas de Pós-Graduação em nível de Mestrado, Doutorado e Pós-Doutorado.',
    },
    { title: 'P&D', text: 'Projetos de Pesquisa e Desenvolvimento aplicados à Indústria.' },
    {
      title: 'Relações Internacionais',
      text: 'Parcerias internacionais e intercâmbio de alunos na França e EUA.',
    },
  ],
  laboratories: [
    { title: 'Análise Térmica', path: 'analise-termica/' },
    { title: 'Processamento e Fabricação', path: 'processamento-e-fabricacao/' },
    { title: 'Ensaios Mecânicos', path: 'ensaios-mecanicos/' },
    { title: 'Ensaios Não Destrutivos', path: 'ensaios-nao-destrutivos/' },
  ],
  news: [
    {
      title: 'Menção Honrosa – 8° Congresso Brasileiro de CARBONO 2019',
      date: '16 de outubro de 2019',
      isoDate: '2019-10-16',
      path: 'mencao-honrosa-8-congresso-brasileiro-de-carbono-2019/',
    },
    {
      title: 'SAMPE Brasil 2016',
      date: '12 de dezembro de 2016',
      isoDate: '2016-12-12',
      path: 'sampe-brasil-2016/',
    },
    {
      title: '22° CBECIMAT',
      date: '12 de dezembro de 2016',
      isoDate: '2016-12-12',
      path: 'alunos-participam-do-22-cbecimat/',
    },
    {
      title: 'MotoStudent 2016',
      date: '1 de dezembro de 2016',
      isoDate: '2016-12-01',
      path: 'mototudent-2016/',
    },
  ],
} as const;

/** Não inferir WhatsApp a partir do telefone fixo. Exige fonte oficial específica. */
export type VerifiedWhatsApp = { number: string; sourceUrl: string };
export const verifiedWhatsApp: VerifiedWhatsApp | null = null;

export function whatsappHref(contact: VerifiedWhatsApp | null): string | null {
  if (!contact || !/^[1-9]\d{9,14}$/.test(contact.number)) return null;
  try {
    const source = new URL(contact.sourceUrl);
    if (source.protocol !== 'https:' || source.hostname !== 'www.ntc.eng.br') return null;
    return `https://wa.me/${contact.number}`;
  } catch {
    return null;
  }
}
