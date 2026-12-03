import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import { notFound, permanentRedirect } from 'next/navigation';
import InstitutionalPage from '@/components/institutional-page';
import { getLocalContentPage, isRemovedPublicationSlug } from '@/data/local-content';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = getLocalContentPage((await params).slug);
  return page
    ? { title: page.title, ...canonicalMetadata(page.localPath) }
    : { title: 'Página não encontrada', robots: { index: false, follow: false } };
}

export default async function ContentPage({ params }: Props) {
  const { slug } = await params;
  if (isRemovedPublicationSlug(slug)) permanentRedirect('/cursos/');
  const page = getLocalContentPage(slug);
  if (!page) notFound();
  return <InstitutionalPage page={page} />;
}
