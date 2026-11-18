import { notFound, permanentRedirect } from 'next/navigation';
import { legacyItemExists } from '@/lib/legacy-taxonomies';

export default async function FormerPartnerCategoryLink({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!legacyItemExists('dt_logos_category', slug)) notFound();
  permanentRedirect('/parceiros/');
}
