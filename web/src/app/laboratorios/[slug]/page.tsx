import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import { notFound } from 'next/navigation';
import { PhysicalLaboratory } from '@/components/report-infrastructure';
import { laboratoryHref, laboratoryTitle, physicalLaboratories } from '@/lib/report-infrastructure';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return physicalLaboratories.map((lab) => ({ slug: lab.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const lab = physicalLaboratories.find((item) => item.slug === slug);
  return lab
    ? {
        title: laboratoryTitle(lab),
        description: lab.description,
        ...canonicalMetadata(laboratoryHref(lab)),
      }
    : { robots: { index: false, follow: false } };
}

export default async function LaboratoryPage({ params }: Props) {
  const { slug } = await params;
  const lab = physicalLaboratories.find((item) => item.slug === slug);
  if (!lab) notFound();
  return <PhysicalLaboratory lab={lab} />;
}
