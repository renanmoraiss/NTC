import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { isPublicRequest, publicationOrigin } from '@/lib/publication-policy';

export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = publicationOrigin();
  if (!origin || !isPublicRequest((await headers()).get('host'))) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }

  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/admin/', '/api/'] },
    sitemap: new URL('/sitemap.xml', origin).href,
  };
}
