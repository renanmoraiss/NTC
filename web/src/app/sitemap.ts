import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { canonicalUrl, isPublicRequest, publicationOrigin } from '@/lib/publication-policy';
import { sitemapPaths } from '@/lib/sitemap-paths';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = publicationOrigin();
  if (!origin || !isPublicRequest((await headers()).get('host'))) return [];

  return sitemapPaths().flatMap((path) => {
    const url = canonicalUrl(path, origin);
    return url ? [{ url }] : [];
  });
}
