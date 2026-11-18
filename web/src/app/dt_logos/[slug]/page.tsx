import { notFound, permanentRedirect } from 'next/navigation';
import { legacyItemExists } from '@/lib/legacy-taxonomies';

export default async function FormerPartnerLink({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!legacyItemExists('dt_logos', slug)) notFound();
  permanentRedirect('/parceiros/');
}
