/**
 * Os seis formulários técnicos compartilhavam nome, e-mail, telefone e mensagem.
 * Somente Ensaios Mecânicos exigia telefone no inventário público de 12/11/2026.
 * As instruções sobre amostras/ensaio eram texto de orientação, não campos obrigatórios.
 */
export const technicalFormProfiles = {
  'analise-termica': {
    title: 'Análise Térmica',
    phoneRequired: false,
    technicalDetails: false,
  },
  'processamento-e-fabricacao': {
    title: 'Processamento e Fabricação',
    phoneRequired: false,
    technicalDetails: false,
  },
  'ensaios-mecanicos': {
    title: 'Ensaios Mecânicos',
    phoneRequired: true,
    technicalDetails: true,
  },
  'ensaios-nao-destrutivos': {
    title: 'Ensaios Não Destrutivos',
    phoneRequired: false,
    technicalDetails: true,
  },
  'caracterizacao-de-materiais': {
    title: 'Caracterização de Materiais',
    phoneRequired: false,
    technicalDetails: false,
  },
  'projeto-de-p-e-d': {
    title: 'P&D',
    phoneRequired: false,
    technicalDetails: false,
  },
} as const;

export type ContactFormProfile = Readonly<{
  context: string | null;
  subject: string;
  phoneRequired: boolean;
  messageRequired: boolean;
  technicalDetails: boolean;
  showSubject: boolean;
}>;

export function contactFormProfile(slug: string): ContactFormProfile {
  const profile = Object.hasOwn(technicalFormProfiles, slug)
    ? technicalFormProfiles[slug as keyof typeof technicalFormProfiles]
    : null;

  if (!profile) {
    return {
      context: null,
      subject: 'Contato pelo site do NTC',
      phoneRequired: false,
      messageRequired: false,
      technicalDetails: false,
      showSubject: true,
    };
  }

  return {
    context: profile.title,
    subject: 'Solicitação de serviços — ' + profile.title,
    phoneRequired: profile.phoneRequired,
    messageRequired: true,
    technicalDetails: profile.technicalDetails,
    showSubject: false,
  };
}
