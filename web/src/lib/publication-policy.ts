type PublicationEnvironment = Readonly<Record<string, string | undefined>>;

const officialHost = 'ntc.eng.br';
export const noIndexHeader = 'noindex, nofollow, noarchive';

/** A publicação só pode ser habilitada explicitamente para o domínio oficial. */
export function publicationOrigin(env: PublicationEnvironment = process.env): string | null {
  const origin = `https://${officialHost}`;
  if (
    env.NODE_ENV !== 'production' ||
    env.NTC_ENABLE_INDEXING !== '1' ||
    env.NTC_PUBLIC_ORIGIN !== origin ||
    (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') ||
    (env.VERCEL_TARGET_ENV && env.VERCEL_TARGET_ENV !== 'production')
  ) {
    return null;
  }
  return origin;
}

export function isPublicRequest(
  host: string | null,
  env: PublicationEnvironment = process.env,
): boolean {
  return publicationOrigin(env) !== null && host === officialHost;
}

export function isPrivatePath(pathname: string): boolean {
  return /^\/(?:busca|admin|api)(?:\/|$)/.test(pathname);
}

export function canonicalUrl(path: string, origin: string): string | undefined {
  if (!/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*$/.test(path)) return undefined;
  return new URL(path.endsWith('/') ? path : `${path}/`, origin).href;
}

export function canonicalMetadata(path: string) {
  const origin = publicationOrigin();
  const canonical = origin ? canonicalUrl(path, origin) : undefined;
  return canonical ? { alternates: { canonical } } : {};
}
