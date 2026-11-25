import Link from 'next/link';
import ContactIcon from './contact-icon';
import TeamBrandIcon from './team-brand-icon';
import TeamPortrait from './team-portrait';
import type { CurrentTeamMember } from '@/lib/current-team';
import { teamRecords } from '@/lib/records';
import styles from './current-team-profile.module.css';

export default function CurrentTeamProfile({ member }: { member: CurrentTeamMember }) {
  const previousProfile = teamRecords.find((person) => person.name === member.name);
  const isCoordinator = member.slug === 'antonio-carlos-ancelotti-junior';

  return (
    <>
      <header className={styles.back}>
        <div className="container">
          <Link href="/quem-somos/#equipe-atual" className="text-link">
            ← Equipe Atual
          </Link>
        </div>
      </header>
      <div className="container content-section">
        <article className={styles.profileCard}>
          <TeamPortrait member={member} variant="profile" priority />
          <div className={styles.profileContent}>
            <span className="eyebrow">
              {isCoordinator ? 'Coordenação do NTC' : 'Nossa equipe de pesquisa'}
            </span>
            <h1>{member.name}</h1>
            <p className={styles.intro}>
              {isCoordinator
                ? 'Professor Doutor da UNIFEI, com atuação em pesquisa e desenvolvimento de materiais compósitos.'
                : 'Informações de contato e perfis acadêmicos e profissionais.'}
            </p>
            <div className={styles.contactLinks}>
              {member.email && (
                <a href={`mailto:${member.email}`} className={styles.contact}>
                  <ContactIcon name="mail" size={18} />
                  <span>{member.email}</span>
                </a>
              )}
              {member.linkedin && (
                <a
                  className={`${styles.contact} ${styles.brandLink}`}
                  href={member.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`LinkedIn de ${member.name} — abre em nova aba`}
                >
                  <TeamBrandIcon name="linkedin" />
                  <span>LinkedIn</span>
                </a>
              )}
              {member.lattes && (
                <a
                  className={`${styles.contact} ${styles.brandLink}`}
                  href={member.lattes}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Currículo Lattes de ${member.name} — abre em nova aba`}
                >
                  <TeamBrandIcon name="lattes" />
                  <span>Currículo Lattes</span>
                </a>
              )}
            </div>
            {(isCoordinator || previousProfile) && (
              <div className={styles.additional}>
                <h2>Mais informações</h2>
                {isCoordinator && (
                  <Link href="/quem-somos/#coordenacao" className="text-link">
                    Formação e experiência acadêmica →
                  </Link>
                )}
                {previousProfile && (
                  <Link href={`/dt_team/${previousProfile.slug}/`} className="text-link">
                    Histórico de participação no NTC →
                  </Link>
                )}
              </div>
            )}
          </div>
        </article>
      </div>
    </>
  );
}
