import { laboratoryTitle, physicalLaboratories } from './report-infrastructure';

/** Cadastro institucional e textos publicados pela aplicação autônoma. */
export const institution = {
  name: 'Núcleo de Tecnologia em Compósitos',
  university: 'Universidade Federal de Itajubá',
  purpose:
    'Nossa atuação reúne pesquisa, desenvolvimento tecnológico, processamento, ensaios e caracterização de materiais compósitos.',
  phone: '(35) 3629-1948',
  phoneHref: 'tel:+553536291948',
  email: 'ntc@ntc.eng.br',
  address: [
    'Av. Benedito Pereira Santos, 1303',
    'Bairro Pinheirinho',
    'Hangar LTA, terreno J5',
    'Caixa Postal 50',
    'CEP: 37500-903',
    'Itajubá - MG',
  ],
} as const;

export const homeContent = {
  about: 'Conheça nossa equipe, infraestrutura e áreas de atuação.',
  infrastructure:
    'Contamos com seis laboratórios no Hangar LTA da UNIFEI, em um prédio de aproximadamente 600 m², dedicados à caracterização, fabricação, manutenção, prototipagem e ensaios.',
  market:
    'Nossas atividades integram formação técnica, equipes multidisciplinares, transferência de tecnologia e cooperação internacional.',
  installations:
    'O Hangar do Laboratório de Tecnologias Aeronáuticas (LTA), no terreno J5 do campus Itajubá, abriga os seis laboratórios do NTC e uma área central para equipamentos de grande porte e bancadas de ensaio.',
  activities: [
    {
      title: 'Recursos Humanos',
      text: 'Formação integrada às graduações em Engenharia Aeronáutica, Mecânica e de Materiais da UNIFEI.',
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
  laboratories: physicalLaboratories.map((lab) => ({
    title: laboratoryTitle(lab),
    path: `laboratorios/${lab.slug}/`,
    photo: lab.photos[0]?.id,
    alt: lab.photos[0]?.caption,
  })),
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

/** Configuração exclusiva do NTC: somente um número aprovado pode ser habilitado. */
export type VerifiedWhatsApp = { number: string; approved: true };
export const verifiedWhatsApp: VerifiedWhatsApp | null = null;

export function whatsappHref(contact: VerifiedWhatsApp | null): string | null {
  if (!contact?.approved || !/^[1-9]\d{9,14}$/.test(contact.number)) return null;
  return `https://wa.me/${contact.number}`;
}
