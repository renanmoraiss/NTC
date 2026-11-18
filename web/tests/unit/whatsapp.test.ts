import { describe, expect, it } from 'vitest';
import { verifiedWhatsApp, whatsappHref } from '@/lib/institutional-content';

describe('habilitação de WhatsApp independente de qualquer site externo', () => {
  it('não habilita contato sem aprovação institucional', () => {
    expect(verifiedWhatsApp).toBeNull();
    expect(whatsappHref(null)).toBeNull();
  });
  it.each(['', '+5511999999999', '55 11 99999-9999', '123', '000000000000'])(
    'rejeita número sem formato internacional: %s',
    (number) => {
      expect(whatsappHref({ number, approved: true })).toBeNull();
    },
  );
  it('gera o destino com número aprovado (sintético somente para teste)', () => {
    expect(whatsappHref({ number: '5511999999999', approved: true })).toBe(
      'https://wa.me/5511999999999',
    );
  });
});
