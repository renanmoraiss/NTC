import { describe, expect, it } from 'vitest';
import { contactFormProfile, technicalFormProfiles } from '@/lib/contact-form-profile';
import { buildEmailDraft, validContactPhone } from '@/lib/email-draft';

describe('contratos dos sete formulários próprios do NTC', () => {
  it('configura os seis serviços técnicos com campos e obrigatoriedade definidos localmente', () => {
    expect(Object.keys(technicalFormProfiles)).toHaveLength(6);
    for (const slug of Object.keys(technicalFormProfiles)) {
      const profile = contactFormProfile(slug);
      expect(profile.context).toBeTruthy();
      expect(profile.subject).toContain('Solicitação de serviços');
      expect(profile.messageRequired).toBe(true);
      expect(profile.showSubject).toBe(false);
    }
    expect(contactFormProfile('ensaios-mecanicos').phoneRequired).toBe(true);
    for (const slug of Object.keys(technicalFormProfiles).filter(
      (slug) => slug !== 'ensaios-mecanicos',
    )) {
      expect(contactFormProfile(slug).phoneRequired).toBe(false);
    }
  });

  it('mantém o formulário de contato geral com assunto e mensagem opcionais', () => {
    const profile = contactFormProfile('contato');
    expect(profile.phoneRequired).toBe(false);
    expect(profile.showSubject).toBe(true);
    expect(profile.messageRequired).toBe(false);
    expect(profile.context).toBe(null);
  });

  it('permite informações de ensaio e amostras somente onde fazem sentido', () => {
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
