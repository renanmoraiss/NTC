import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import InstitutionalPage from '@/components/institutional-page';
import { getLocalContentPage } from '@/data/local-content';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = getLocalContentPage((await params).slug);
  return { title: page?.title ?? 'Página não encontrada' };
}

export default async function ContentPage({ params }: Props) {
  const page = getLocalContentPage((await params).slug);
  if (!page) notFound();
  return <InstitutionalPage page={page} />;
}
