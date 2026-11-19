import { describe, expect, it } from 'vitest';
import {
  buildServiceRequestMessage,
  buildServiceWhatsAppHref,
  serviceOptions,
  type ServiceRequestInput,
} from '@/lib/service-request';

const request: ServiceRequestInput = {
  name: 'Pessoa de Teste',
  email: 'contato@example.test',
  organization: 'Instituição Exemplo',
  service: 'Ensaios mecânicos',
  details: 'Solicito avaliação de amostras de material compósito.',
};

describe('solicitação de serviços', () => {
  it('oferece somente áreas institucionais e uma alternativa geral', () => {
    expect(serviceOptions).toContain('Ensaios mecânicos');
    expect(serviceOptions).toContain('Pesquisa e desenvolvimento');
    expect(serviceOptions).toContain('Outro serviço');
    expect(new Set(serviceOptions).size).toBe(serviceOptions.length);
  });

  it('organiza a solicitação em uma mensagem legível', () => {
    const message = buildServiceRequestMessage(request);
    expect(message).toContain('Nome: Pessoa de Teste');
    expect(message).toContain('E-mail: contato@example.test');
    expect(message).toContain('Empresa/instituição: Instituição Exemplo');
    expect(message).toContain('Serviço de interesse: Ensaios mecânicos');
    expect(message).toContain(request.details);
  });

  it('não inventa empresa nem permite quebra de linha nos campos curtos', () => {
    const message = buildServiceRequestMessage({
      ...request,
      name: 'Pessoa\nFalsa etiqueta:',
      organization: '   ',
    });
    expect(message).toContain('Nome: Pessoa Falsa etiqueta:');
    expect(message).toContain('Empresa/instituição: Não informada');
  });

  it('não cria destino WhatsApp sem número institucional aprovado', () => {
    expect(buildServiceWhatsAppHref(null, request)).toBeNull();
    expect(buildServiceWhatsAppHref({ number: '123', approved: true }, request)).toBeNull();
  });

  it('preenche a mensagem em número sintético somente quando autorizado', () => {
    const href = buildServiceWhatsAppHref(
      { number: '5511999999999', approved: true },
      request,
    );
    expect(href).not.toBeNull();
    const url = new URL(href!);
    expect(url.origin + url.pathname).toBe('https://wa.me/5511999999999');
    expect(url.searchParams.get('text')).toBe(buildServiceRequestMessage(request));
  });
});
