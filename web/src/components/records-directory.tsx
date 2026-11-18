import Image from 'next/image';
import Link from 'next/link';
import ContactIcon from './contact-icon';
import { currentTeam, type CurrentTeamMember } from '@/lib/current-team';
import { formerTeam, formerTeamGroups } from '@/lib/team-history';
import {
  teamRecords,
  partnerRecords,
  galleryImages,
  partnerCategoryNames,
  type PartnerRecord,
} from '@/lib/records';
import styles from './records-directory.module.css';

function CurrentMemberCard({ member }: { member: CurrentTeamMember }) {
  const historicProfile = teamRecords.find((record) => record.name === member.name);

  return (
    <article className={styles.currentProfile}>
      <div className={styles.memberHeading}>
        <span className={styles.personIcon} aria-hidden="true">
          {member.name.slice(0, 1)}
        </span>
        <h3>{member.name}</h3>
      </div>
      <a className={styles.memberEmail} href={`mailto:${member.email}`}>
        <ContactIcon name="mail" size={18} />
        <span>{member.email}</span>
      </a>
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
          >
            <ContactIcon name="linkedin" size={19} />
            <span>LinkedIn</span>
          </a>
        )}
        <a
          className={styles.memberSocial}
          href={member.lattes}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Currículo Lattes de ${member.name} — abre em nova aba`}
        >
          <ContactIcon name="lattes" size={19} />
          <span>Lattes</span>
        </a>
      </div>
      {historicProfile && (
        <Link className={styles.historicProfileLink} href={`/dt_team/${historicProfile.slug}/`}>
          Ver perfil →
        </Link>
      )}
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
          <div className={styles.sectionTitle}>
            <span className="eyebrow">Pessoas do NTC</span>
            <h2 id="titulo-equipe-atual">Equipe Atual</h2>
            <p>
              Conheça os integrantes e os canais de contato da equipe do Núcleo de Tecnologia em
              Compósitos.
            </p>
          </div>
          <div className={styles.currentTeamGrid}>
            {currentTeam.map((member) => (
              <CurrentMemberCard key={member.email} member={member} />
            ))}
          </div>
        </section>
      )}
      <section
        className={styles.group}
        aria-labelledby="titulo-membros-anteriores"
        id={category ? undefined : 'membros-anteriores'}
      >
        <div className={styles.sectionTitle}>
          <span className="eyebrow">Nossa trajetória</span>
          <h2 id="titulo-membros-anteriores">
            {category
              ? category === 'aluno'
                ? 'Ex-alunos'
                : 'Pesquisadores'
              : 'Membros Anteriores'}
          </h2>
          <p>
            Pessoas que contribuíram para a pesquisa e as atividades do NTC. A organização abaixo
            acompanha as categorias de participação registradas pelo núcleo à época.
          </p>
        </div>
        <div className={styles.formerGroups}>
          {formerTeamGroups.map((group) => {
            const members = previousMembers.filter((person) => person.group === group.id);
            if (!members.length) return null;
            return (
              <div className={styles.formerGroup} key={group.id}>
                <div className={styles.formerGroupHeading}>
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
                    const biography = person.slug
                      ? teamRecords.find((record) => record.slug === person.slug)?.text
                      : undefined;
                    const details = (
                      <>
                        <span className={styles.personIcon} aria-hidden="true">
                          {person.name.slice(0, 1)}
                        </span>
                        <span className={styles.formerContent}>
                          <strong>{person.name}</strong>
                          {biography && (
                            <small className={styles.formerBiography}>{biography}</small>
                          )}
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

export function PartnerDirectory({ category }: { category?: PartnerRecord['category'] }) {
  const groups = (
    category ? [category] : ['industrias', 'academico', 'instituicoes']
  ) as PartnerRecord['category'][];
  return (
    <section className={styles.directory} aria-label="Diretório de organizações">
      {groups.map((group) => (
        <div key={group} className={styles.group}>
          <div className={styles.sectionTitle}>
            <h2>{partnerCategoryNames[group]}</h2>
            <p>
              Instituições e organizações relacionadas às atividades, pesquisas e projetos do NTC.
            </p>
          </div>
          <div className={styles.partners}>
            {partnerRecords
              .filter((x) => x.category === group)
              .map((partner) => {
                const img = (
                  <>
                    <span className={styles.logoFrame}>
                      <Image
                        src={partner.image}
                        width={300}
                        height={150}
                        sizes="(max-width: 600px) 43vw, 220px"
                        alt={`Logomarca de ${partner.label}`}
                      />
                    </span>
                    <strong>{partner.label}</strong>
                  </>
                );
                return partner.slug ? (
                  <Link
                    className={styles.partner}
                    href={`/dt_logos/${partner.slug}/`}
                    key={partner.label}
                  >
                    {img}
                  </Link>
                ) : (
                  <div className={styles.partner} key={partner.label}>
                    {img}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </section>
  );
}

export function PhotoGallery() {
  return (
    <section className={styles.directory} aria-label="Galeria de imagens do NTC">
      <div className={styles.sectionTitle}>
        <h2>Imagens do laboratório</h2>
        <p>
          Registros fotográficos da estrutura e das atividades do Núcleo de Tecnologia em
          Compósitos.
        </p>
      </div>
      <div className={styles.gallery}>
        {galleryImages.map((item) => (
          <figure key={item.src}>
            <Image
              src={item.src}
              alt={item.alt}
              width={900}
              height={650}
              sizes="(max-width: 700px) 100vw, 50vw"
            />
            <figcaption>{item.alt}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
