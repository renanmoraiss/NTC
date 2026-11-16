import { notFound } from 'next/navigation';
import LegacyRecord from '@/components/legacy-record';
import { legacyItemExists } from '@/lib/legacy-taxonomies';
export default async function LegacyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!legacyItemExists('dt_gallery_category', slug)) notFound();
  return <LegacyRecord kind="dt_gallery_category" slug={slug} />;
}
