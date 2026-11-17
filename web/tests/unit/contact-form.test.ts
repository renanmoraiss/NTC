import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contactFormProfile, technicalFormProfiles } from '@/lib/contact-form-profile';
import { buildEmailDraft, validContactPhone } from '@/lib/email-draft';

type InventoryForm = {
  url: string;
  fields: { name?: string; ariaRequired?: string }[];
};

const inventory = JSON.parse(
  readFileSync(new URL('../../../docs/inventory/forms.json', import.meta.url), 'utf8'),
) as { forms: InventoryForm[] };

describe('contratos dos sete formulários históricos', () => {
  it('corresponde às seis páginas de formulários técnicos documentadas', () => {
    const technical = inventory.forms.filter((form) => !form.url.endsWith('/contato/'));
    expect(technical).toHaveLength(6);
    expect(technical.map((form) => new URL(form.url).pathname.split('/')[1]).sort()).toEqual(
      Object.keys(technicalFormProfiles).sort(),
    );

    for (const form of technical) {
      const slug = new URL(form.url).pathname.split('/')[1]!;
      const profile = contactFormProfile(slug);
      const requiredPhone =
        form.fields.find((field) => field.name === 'telephone')?.ariaRequired === 'true';
      expect(profile.phoneRequired, slug).toBe(requiredPhone);
      expect(profile.messageRequired, slug).toBe(true);
      expect(profile.showSubject, slug).toBe(false);
    }
  });

  it('preserva contato com assunto e mensagem opcionais', () => {
    const profile = contactFormProfile('contato');
    expect(profile.phoneRequired).toBe(false);
    expect(profile.showSubject).toBe(true);
    expect(profile.messageRequired).toBe(false);
    expect(profile.context).toBe(null);
    const form = inventory.forms.find((item) => item.url.endsWith('/contato/'));
    expect(form?.fields.some((field) => field.name === 'your-subject')).toBe(true);
    expect(form?.fields.some((field) => field.name === 'your-message')).toBe(true);
  });

  it('destaca informações de ensaio e amostras sem exigir campos adicionais', () => {
    expect(contactFormProfile('ensaios-mecanicos').technicalDetails).toBe(true);
    expect(contactFormProfile('ensaios-nao-destrutivos').technicalDetails).toBe(true);
    expect(contactFormProfile('analise-termica').technicalDetails).toBe(false);
  });
});

describe('rascunho de e-mail produzido apenas no navegador', () => {
  it('preenche destinatário, assunto e todos os dados técnicos com codificação correta', () => {
    const draft = buildEmailDraft({
      name: '  Maria Exemplo  ',
      email: 'maria@example.com',
      phone: '+55 (35) 99999-9999',
      message: 'Solicito orçamento para ensaio.',
      subject: 'Solicitação de serviços — Ensaios Mecânicos',
      context: 'Ensaios Mecânicos',
      testType: 'Tração',
      samples: '10 amostras de compósito',
      conditions: 'Temperatura ambiente',
    });

    expect(draft.to).toBe('ntc@ntc.eng.br');
    expect(draft.subject).toContain('Ensaios Mecânicos');
    expect(draft.body).toContain('Nome: Maria Exemplo');
    expect(draft.body).toContain('E-mail para resposta: maria@example.com');
    expect(draft.body).toContain('Telefone: +55 (35) 99999-9999');
    expect(draft.body).toContain('Serviço: Ensaios Mecânicos');
    expect(draft.body).toContain('Tipo de ensaio: Tração');
    expect(draft.body).toContain('Amostras: 10 amostras de compósito');
    expect(draft.body).toContain('Condições particulares: Temperatura ambiente');
    expect(draft.body).toContain('Solicito orçamento para ensaio.');
    const parsed = new URL(draft.href);
    expect(parsed.protocol).toBe('mailto:');
    expect(parsed.pathname).toBe('ntc@ntc.eng.br');
    expect(parsed.searchParams.get('subject')).toBe(draft.subject);
    expect(parsed.searchParams.get('body')).toBe(draft.body);
    expect(draft.copyText).toContain('Para: ntc@ntc.eng.br');
  });

  it('não insere quebras de cabeçalho no assunto e trata campos opcionais', () => {
    const draft = buildEmailDraft({
      name: 'Teste',
      email: 'teste@example.com',
      phone: '',
      message: '',
      subject: 'Contato\r\nBcc: oculto@example.com',
    });
    expect(draft.subject).toBe('Contato Bcc: oculto@example.com');
    expect(draft.subject).not.toMatch(/[\r\n]/);
    expect(draft.body).toContain('Telefone: Não informado');
    expect(draft.body).toContain('Mensagem:\nNão informada');
    expect(draft.body).not.toContain('Serviço:');
  });

  it('valida DDD e números com código do país sem aceitar letras', () => {
    expect(validContactPhone('(35) 99999-9999')).toBe(true);
    expect(validContactPhone('+55 35 99999-9999')).toBe(true);
    expect(validContactPhone('123')).toBe(false);
    expect(validContactPhone('abc')).toBe(false);
  });
});
