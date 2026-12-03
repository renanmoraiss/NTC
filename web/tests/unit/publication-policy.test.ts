import { describe, expect, it } from 'vitest';
import {
  canonicalUrl,
  isPrivatePath,
  isPublicRequest,
  publicationOrigin,
} from '@/lib/publication-policy';

const approved = {
  NODE_ENV: 'production',
  NTC_ENABLE_INDEXING: '1',
  NTC_PUBLIC_ORIGIN: 'https://ntc.eng.br',
  VERCEL_ENV: 'production',
};

describe('publicação institucional', () => {
  it('exige autorização explícita em produção', () => {
    expect(publicationOrigin({})).toBeNull();
    expect(publicationOrigin({ ...approved, NODE_ENV: 'development' })).toBeNull();
    expect(publicationOrigin({ ...approved, NTC_ENABLE_INDEXING: 'true' })).toBeNull();
    expect(publicationOrigin({ ...approved, NTC_PUBLIC_ORIGIN: 'https://example.org' })).toBeNull();
    expect(publicationOrigin(approved)).toBe(approved.NTC_PUBLIC_ORIGIN);
  });

  it('bloqueia ambientes de preview e hosts alternativos', () => {
    expect(publicationOrigin({ ...approved, VERCEL_ENV: 'preview' })).toBeNull();
    expect(publicationOrigin({ ...approved, VERCEL_TARGET_ENV: 'staging' })).toBeNull();
    for (const host of [null, 'localhost:3000', 'www.ntc.eng.br', 'ntc-unifei.vercel.app']) {
      expect(isPublicRequest(host, approved)).toBe(false);
    }
    expect(isPublicRequest('ntc.eng.br', approved)).toBe(true);
    expect(isPublicRequest('ntc.eng.br', {})).toBe(false);
  });

  it('normaliza caminhos internos sem aceitar parâmetros nem origem externa', () => {
    expect(canonicalUrl('/', approved.NTC_PUBLIC_ORIGIN)).toBe('https://ntc.eng.br/');
    const contactUrl = canonicalUrl('/contato', approved.NTC_PUBLIC_ORIGIN);
    expect(contactUrl).toBe('https://ntc.eng.br/contato/');
    for (const path of ['//example.org/', '/../', '/busca/?q=x', 'https://example.org/']) {
      expect(canonicalUrl(path, approved.NTC_PUBLIC_ORIGIN)).toBeUndefined();
    }
  });

  it('identifica busca e áreas administrativas', () => {
    for (const path of ['/busca', '/busca/', '/admin/', '/api/content/']) {
      expect(isPrivatePath(path)).toBe(true);
    }
    expect(isPrivatePath('/')).toBe(false);
    expect(isPrivatePath('/publicacoes/')).toBe(false);
  });
});
