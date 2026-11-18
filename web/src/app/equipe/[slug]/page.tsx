import type { Metadata } from 'next';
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
        description: `Contato e perfis acadêmicos de ${member.name}, integrante do NTC/UNIFEI.`,
      }
    : {};
}

export default async function CurrentMemberPage({ params }: CurrentMemberPageProps) {
  const { slug } = await params;
  const member = currentTeam.find((person) => person.slug === slug);
  if (!member) notFound();
  return <CurrentTeamProfile member={member} />;
}
