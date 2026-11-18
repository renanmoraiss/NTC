import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { legacyItemExists, legacyLabel } from '@/lib/legacy-taxonomies';
import { teamRecords, galleryImages } from '@/lib/records';
import { currentTeam, isCurrentTeamMember } from '@/lib/current-team';
import { TeamDirectory, PhotoGallery } from '@/components/records-directory';
import styles from './records-directory.module.css';

export default function LegacyRecord({ kind, slug }: { kind: string; slug: string }) {
  if (!legacyItemExists(kind, slug)) notFound();
  if (kind === 'dt_team') {
    const person = teamRecords.find((item) => item.slug === slug);
    if (!person) notFound();
    const activeMember = currentTeam.find((member) => member.name === person.name);
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link href="/quem-somos/" className="text-link">
              ← Quem Somos
            </Link>
            <h1>{person.name}</h1>
            <p>Perfil de pesquisa e participação no NTC</p>
          </div>
        </div>
        <div className="container content-section">
          <article className={styles.profileDetail}>
            {activeMember ? (
              <Image
                src={activeMember.photo}
                width={64}
                height={64}
                sizes="64px"
                className={styles.profilePhoto}
                alt={`Foto de ${activeMember.name}`}
              />
            ) : (
              <span
                className={styles.profileAvatar}
                role="img"
                aria-label={`Avatar com a inicial do nome de ${person.name}`}
              >
                {person.name.trim().charAt(0).toLocaleUpperCase('pt-BR')}
              </span>
            )}
            <div className={styles.profileDetailBody}>
              <h2>Apresentação</h2>
              <p>
                {person.text ??
                  'Integrante registrado na relação de equipe e pesquisa do Núcleo de Tecnologia em Compósitos da UNIFEI.'}
              </p>
              <p>
                {isCurrentTeamMember(person.name) ? (
                  <>
                    Este integrante também faz parte da{' '}
                    <Link href="/quem-somos/#equipe-atual">equipe atual</Link>.
                  </>
                ) : (
                  'As informações biográficas correspondem ao período de participação no NTC.'
                )}
              </p>
            </div>
          </article>
        </div>
      </>
    );
  }
  if (kind === 'dt_gallery') {
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link className="text-link" href="/quem-somos/">
              ← Quem Somos
            </Link>
            <h1>Galeria · {legacyLabel(slug)}</h1>
          </div>
        </div>
        <div className="container">
          <PhotoGallery />
        </div>
      </>
    );
  }
  if (kind === 'dt_team_category') {
    const category = slug === 'aluno' ? 'aluno' : 'pesquisador';
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link href="/quem-somos/" className="text-link">
              ← Quem Somos
            </Link>
            <h1>{category === 'aluno' ? 'Estudantes' : 'Pesquisadores'}</h1>
          </div>
        </div>
        <div className="container">
          <TeamDirectory category={category} />
        </div>
      </>
    );
  }
  if (kind === 'dt_gallery_category') {
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link href="/quem-somos/" className="text-link">
              ← Quem Somos
            </Link>
            <h1>Galeria do NTC</h1>
          </div>
        </div>
        <div className="container content-section">
          <Link href="/dt_gallery/quem-somos/" className="text-link">
            Ver imagens do NTC →
          </Link>
          <div className={styles.gallery} style={{ marginTop: 24 }}>
            {galleryImages.slice(0, 2).map((item) => (
              <Image
                key={item.src}
                src={item.src}
                alt={item.alt}
                width={640}
                height={440}
                style={{ width: '100%', height: 'auto' }}
              />
            ))}
          </div>
        </div>
      </>
    );
  }
  notFound();
}
