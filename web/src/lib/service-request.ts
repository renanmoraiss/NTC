import { type VerifiedWhatsApp, whatsappHref } from './institutional-content';

export type ServiceRequestInput = Readonly<{
  name: string;
  email: string;
  organization: string;
  service: string;
  details: string;
}>;

export const serviceOptions = [
  'Análise térmica',
  'Ensaios mecânicos',
  'Ensaios não destrutivos',
  'Processamento e fabricação',
  'Caracterização de materiais',
  'Pesquisa e desenvolvimento',
  'Outro serviço',
] as const;

function singleLine(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Somente formata uma mensagem no navegador; não envia dados nem cria registros. */
export function buildServiceRequestMessage(input: ServiceRequestInput): string {
  return [
    'Olá, equipe do NTC! Gostaria de solicitar uma avaliação de serviço.',
    '',
    'Nome: ' + singleLine(input.name),
    'E-mail: ' + singleLine(input.email),
    'Empresa/instituição: ' + (singleLine(input.organization) || 'Não informada'),
    'Serviço de interesse: ' + singleLine(input.service),
    '',
    'Descrição da demanda:',
    input.details.trim(),
  ].join('\n');
}

/** Um número institucional aprovado é obrigatório para endereçar o WhatsApp do NTC. */
export function buildServiceWhatsAppHref(
  contact: VerifiedWhatsApp | null,
  input: ServiceRequestInput,
): string | null {
  const target = whatsappHref(contact);
  if (!target) return null;
  return target + '?text=' + encodeURIComponent(buildServiceRequestMessage(input));
}
