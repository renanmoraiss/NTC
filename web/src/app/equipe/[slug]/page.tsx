import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import { notFound } from 'next/navigation';
import CurrentTeamProfile from '@/components/current-team-profile';
import { currentTeam } from '@/lib/current-team';

type CurrentMemberPageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: CurrentMemberPageProps): Promise<Metadata> {
  const { slug } = await params;
  const member = currentTeam.find((person) => person.slug === slug);
  return member
    ? {
        title: member.name,
        ...canonicalMetadata(`/equipe/${member.slug}/`),
        description: `Contato e perfis acadêmicos de ${member.name}, integrante do NTC/UNIFEI.`,
      }
    : { robots: { index: false, follow: false } };
}

export default async function CurrentMemberPage({ params }: CurrentMemberPageProps) {
  const { slug } = await params;
  const member = currentTeam.find((person) => person.slug === slug);
  if (!member) notFound();
  return <CurrentTeamProfile member={member} />;
}
