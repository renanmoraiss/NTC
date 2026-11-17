import { institution } from '@/lib/institutional-content';

export type EmailDraftInput = Readonly<{
  name: string;
  email: string;
  phone: string;
  message: string;
  subject: string;
  context?: string | null;
  testType?: string;
  samples?: string;
  conditions?: string;
}>;

export type EmailDraft = Readonly<{
  to: string;
  subject: string;
  body: string;
  href: string;
  copyText: string;
}>;

function singleLine(value: string): string {
  return value
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validContactPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

/** Prepara texto local; não envia, registra nem armazena solicitações no servidor. */
export function buildEmailDraft(input: EmailDraftInput): EmailDraft {
  const subject = singleLine(input.subject).slice(0, 160) || 'Contato pelo site do NTC';
  const details = [
    'Nome: ' + singleLine(input.name),
    'E-mail para resposta: ' + singleLine(input.email),
    'Telefone: ' + (singleLine(input.phone) || 'Não informado'),
  ];

  if (input.context) details.push('Serviço: ' + singleLine(input.context));
  if (input.testType?.trim()) details.push('Tipo de ensaio: ' + singleLine(input.testType));
  if (input.samples?.trim()) details.push('Amostras: ' + singleLine(input.samples));
  if (input.conditions?.trim()) details.push('Condições particulares: ' + input.conditions.trim());

  const body = [...details, '', 'Mensagem:', input.message.trim() || 'Não informada'].join('\n');
  const to = institution.email;
  return {
    to,
    subject,
    body,
    href:
      'mailto:' +
      to +
      '?subject=' +
      encodeURIComponent(subject) +
      '&body=' +
      encodeURIComponent(body),
    copyText: 'Para: ' + to + '\nAssunto: ' + subject + '\n\n' + body,
  };
}
