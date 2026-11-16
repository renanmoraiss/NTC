import { describe, expect, it } from 'vitest';
import { verifiedWhatsApp, whatsappHref } from '@/lib/institutional-content';

describe('habilitação do WhatsApp', () => {
  it('não habilita contato sem confirmação institucional', () => {
    expect(verifiedWhatsApp).toBeNull();
    expect(whatsappHref(null)).toBeNull();
  });
  it.each([
    'javascript:alert(1)',
    'http://www.ntc.eng.br/',
    'https://www.ntc.eng.br.evil.test/',
    'invalid',
  ])('rejeita fonte não oficial: %s', (sourceUrl) => {
    expect(whatsappHref({ number: '5511999999999', sourceUrl })).toBeNull();
  });
  it.each(['', '+5511999999999', '55 11 99999-9999', '123', '000000000000'])(
    'rejeita número sem formato internacional: %s',
    (number) => {
      expect(whatsappHref({ number, sourceUrl: 'https://www.ntc.eng.br/contato/' })).toBeNull();
    },
  );
  it('gera o destino apenas com contrato válido (dado sintético somente de teste)', () => {
    expect(
      whatsappHref({ number: '5511999999999', sourceUrl: 'https://www.ntc.eng.br/contato/' }),
    ).toBe('https://wa.me/5511999999999');
  });
});
