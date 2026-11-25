import Image from 'next/image';
import Link from 'next/link';
import ContactIcon from './contact-icon';
import TeamBrandIcon from './team-brand-icon';
import TeamPortrait from './team-portrait';
import { currentTeam, type CurrentTeamMember } from '@/lib/current-team';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '@/lib/team-history';
import {
  teamRecords,
  partnerRecords,
  partnerCategoryNames,
  partnerCategoryDescriptions,
  type PartnerRecord,
} from '@/lib/records';
import styles from './records-directory.module.css';

function CurrentMemberCard({ member }: { member: CurrentTeamMember }) {
  return (
    <article className={styles.currentProfile}>
      <div className={styles.memberHeading}>
        <TeamPortrait member={member} variant="card" />
        <h3>{member.name}</h3>
      </div>
      {member.email && (
        <a className={styles.memberEmail} href={`mailto:${member.email}`}>
          <ContactIcon name="mail" size={18} />
          <span>{member.email}</span>
        </a>
      )}
      <div
        className={styles.memberSocials}
        role="group"
        aria-label={`Perfis profissionais e acadêmicos de ${member.name}`}
      >
        {member.linkedin && (
          <a
            className={styles.memberSocial}
            href={member.linkedin}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`LinkedIn de ${member.name} — abre em nova aba`}
            title="LinkedIn"
          >
            <TeamBrandIcon name="linkedin" size={26} />
          </a>
        )}
        {member.lattes && (
          <a
            className={styles.memberSocial}
            href={member.lattes}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Currículo Lattes de ${member.name} — abre em nova aba`}
            title="Currículo Lattes"
          >
            <TeamBrandIcon name="lattes" size={26} />
          </a>
        )}
      </div>
      <Link className={styles.memberProfileLink} href={`/equipe/${member.slug}/`}>
        Ver perfil <span aria-hidden="true">→</span>
      </Link>
    </article>
  );
}

export function TeamDirectory({ category }: { category?: 'aluno' | 'pesquisador' }) {
  const previousMembers = category
    ? formerTeam.filter(
        (person) =>
          person.slug &&
          teamRecords.some((item) => item.slug === person.slug && item.category === category),
      )
    : formerTeam;

  return (
    <div className={styles.directory}>
      {!category && (
        <section className={styles.group} aria-labelledby="titulo-equipe-atual" id="equipe-atual">
          <div data-reveal="" className={styles.sectionTitle}>
            <span className="eyebrow">Pessoas do NTC</span>
            <h2 id="titulo-equipe-atual">Equipe Atual</h2>
            <p>Conheça nossa equipe e seus canais de contato.</p>
          </div>
          <div className={styles.currentTeamGrid}>
            {currentTeam.map((member) => (
              <CurrentMemberCard key={member.slug} member={member} />
            ))}
          </div>
        </section>
      )}
      <section
        className={styles.group}
        aria-labelledby="titulo-membros-anteriores"
        id={category ? undefined : 'membros-anteriores'}
      >
        <div data-reveal="" className={styles.sectionTitle}>
          <span className="eyebrow">Nossa trajetória</span>
          <h2 id="titulo-membros-anteriores">
            {category
              ? category === 'aluno'
                ? 'Ex-alunos'
                : 'Pesquisadores'
              : 'Membros Anteriores'}
          </h2>
          <p>Profissionais e estudantes que fizeram parte da nossa equipe.</p>
        </div>
        <div className={styles.formerGroups}>
          {formerTeamGroups.map((group) => {
            const members = previousMembers.filter((person) => person.group === group.id);
            if (!members.length) return null;
            return (
              <div className={styles.formerGroup} key={group.id}>
                <div data-reveal="" className={styles.formerGroupHeading}>
                  <div>
                    <h3 id={`grupo-${group.id}`}>{group.label}</h3>
                    <p>{group.description}</p>
                  </div>
                  <span className={styles.formerCount} aria-hidden="true">
                    {members.length.toString().padStart(2, '0')}
                  </span>
                </div>
                <div className={styles.teamGrid} role="group" aria-labelledby={`grupo-${group.id}`}>
                  {members.map((person) => {
                    const summary = person.slug ? formerTeamSummaries[person.slug] : undefined;
                    const details = (
                      <>
                        <span className={styles.personIcon} aria-hidden="true">
                          {person.name.slice(0, 1)}
                        </span>
                        <span className={styles.formerContent}>
                          <strong>{person.name}</strong>
                          {summary && <small className={styles.formerBiography}>{summary}</small>}
                          {person.slug && (
                            <span className={styles.profileAction}>
                              Ver perfil <span aria-hidden="true">→</span>
                            </span>
                          )}
                        </span>
                      </>
                    );
                    return person.slug ? (
                      <Link
                        key={person.slug}
                        className={styles.profile}
                        href={`/dt_team/${person.slug}/`}
                      >
                        {details}
                      </Link>
                    ) : (
                      <article key={person.name} className={styles.profile}>
                        {details}
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function PartnerDirectory() {
  const groups: PartnerRecord['category'][] = ['industrias', 'academico', 'instituicoes'];
  return (
    <section className={styles.directory} aria-label="Diretório de organizações">
      {groups.map((group) => (
        <div key={group} className={styles.group}>
          <div data-reveal="" className={styles.sectionTitle}>
            <h2>{partnerCategoryNames[group]}</h2>
            <p>{partnerCategoryDescriptions[group]}</p>
          </div>
          <div className={styles.partners}>
            {partnerRecords
              .filter((partner) => partner.category === group)
              .map((partner) => (
                <article className={styles.partner} key={partner.label}>
                  <span
                    className={
                      partner.label === 'Altair'
                        ? `${styles.logoFrame} ${styles.logoFrameAltair}`
                        : styles.logoFrame
                    }
                  >
                    <Image
                      src={partner.image}
                      width={300}
                      height={150}
                      sizes="(max-width: 600px) 40vw, (max-width: 1100px) 26vw, 215px"
                      alt={`Logomarca de ${partner.label}`}
                    />
                  </span>
                  <strong>{partner.label}</strong>
                </article>
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}
