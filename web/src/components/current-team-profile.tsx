import Image from 'next/image';
import Link from 'next/link';
import ContactIcon from './contact-icon';
import type { CurrentTeamMember } from '@/lib/current-team';
import { teamRecords } from '@/lib/records';
import styles from './current-team-profile.module.css';

export default function CurrentTeamProfile({ member }: { member: CurrentTeamMember }) {
  const previousProfile = teamRecords.find((person) => person.name === member.name);
  const isCoordinator = member.slug === 'antonio-carlos-ancelotti-junior';

  return (
    <>
      <header className="page-heading">
        <div className="container">
          <Link href="/quem-somos/#equipe-atual" className="text-link">
            ← Equipe Atual
          </Link>
          <h1>{member.name}</h1>
          <p>{isCoordinator ? 'Coordenação do NTC' : 'Integrante da equipe atual do NTC'}</p>
        </div>
      </header>
      <div className="container content-section">
        <article className={styles.profileCard}>
          <div className={styles.portraitFrame}>
            <Image
              src={member.photo}
              alt={`Foto de ${member.name}`}
              width={176}
              height={176}
              sizes="(max-width: 600px) 112px, 176px"
              className={styles.portrait}
              priority
            />
          </div>
          <div className={styles.profileContent}>
            <span className="eyebrow">Perfil institucional</span>
            <h2>{member.name}</h2>
            <p className={styles.intro}>
              {isCoordinator
                ? 'Professor Doutor da UNIFEI, com atuação em pesquisa e desenvolvimento de materiais compósitos.'
                : 'Informações de contato e perfis acadêmicos e profissionais.'}
            </p>
            <div className={styles.contactLinks}>
              <a href={`mailto:${member.email}`} className={styles.contact}>
                <ContactIcon name="mail" size={18} />
                <span>{member.email}</span>
              </a>
              {member.linkedin && (
                <a
                  className={styles.contact}
                  href={member.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`LinkedIn de ${member.name} — abre em nova aba`}
                >
                  <ContactIcon name="linkedin" size={18} />
                  <span>LinkedIn</span>
                </a>
              )}
              <a
                className={styles.contact}
                href={member.lattes}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Currículo Lattes de ${member.name} — abre em nova aba`}
              >
                <ContactIcon name="lattes" size={18} />
                <span>Currículo Lattes</span>
              </a>
            </div>
            {(isCoordinator || previousProfile) && (
              <div className={styles.additional}>
                <h3>Mais informações</h3>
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
