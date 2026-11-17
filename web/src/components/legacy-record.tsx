import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { legacyItemExists, legacyLabel } from '@/lib/legacy-taxonomies';
import { teamRecords, partnerRecords, galleryImages, partnerCategoryNames } from '@/lib/records';
import { isCurrentTeamMember } from '@/lib/current-team';
import { TeamDirectory, PartnerDirectory, PhotoGallery } from '@/components/records-directory';
import styles from './records-directory.module.css';

export default function LegacyRecord({ kind, slug }: { kind: string; slug: string }) {
  if (!legacyItemExists(kind, slug)) notFound();
  if (kind === 'dt_team') {
    const person = teamRecords.find((item) => item.slug === slug);
    if (!person) notFound();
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
          <div className={styles.teamGrid}>
            <div>
              <h2>Apresentação</h2>
              <p>
                {person.text ??
                  'Integrante registrado na relação de equipe e pesquisa do Núcleo de Tecnologia em Compósitos da UNIFEI.'}
              </p>
              <p>
                {isCurrentTeamMember(person.name) ? (
                  <>
                    Este registro preserva a trajetória histórica de um integrante que também consta
                    da <Link href="/quem-somos/#equipe-atual">equipe atual</Link>.
                  </>
                ) : (
                  <>
                    Informações da atuação registrada à época; o vínculo atual deve ser confirmado
                    pela coordenação.
                  </>
                )}
              </p>
            </div>
            <figure>
              <Image
                src="/images/ntc-laboratory-3133.jpg"
                width={1000}
                height={680}
                alt="Equipamentos e atividades do Núcleo de Tecnologia em Compósitos"
                style={{ width: '100%', height: 'auto' }}
              />
            </figure>
          </div>
          <TeamDirectory category={person.category} />
        </div>
      </>
    );
  }
  if (kind === 'dt_logos') {
    const partner = partnerRecords.find((item) => item.slug === slug);
    // Algumas URLs de marca não possuem conteúdo identificável na captura; todo o catálogo visual está em Parceiros.
    if (!partner) redirect('/parceiros/');
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link className="text-link" href="/parceiros/">
              ← Parceiros
            </Link>
            <h1>{partner.label}</h1>
          </div>
        </div>
        <div className="container content-section">
          <div className={styles.gallery}>
            <figure>
              <Image
                src={partner.image}
                alt={`Logomarca de ${partner.label}`}
                width={720}
                height={500}
                style={{ width: '100%', height: 'auto', objectFit: 'contain', padding: 30 }}
              />
              <figcaption>Organização relacionada no catálogo institucional do NTC</figcaption>
            </figure>
            <div>
              <h2>Organizações e cooperação</h2>
              <p>
                A logomarca faz parte do conjunto de organizações apresentado pelo NTC. O histórico
                do vínculo, a autorização para uso da marca e a vigência de parcerias dependem de
                confirmação institucional.
              </p>
              <Link className="text-link" href="/parceiros/">
                Ver organizações →
              </Link>
            </div>
          </div>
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
  if (kind === 'dt_logos_category') {
    const category = slug as 'industrias' | 'academico' | 'instituicoes';
    return (
      <>
        <div className="page-heading">
          <div className="container">
            <Link href="/parceiros/" className="text-link">
              ← Parceiros
            </Link>
            <h1>{partnerCategoryNames[category]}</h1>
          </div>
        </div>
        <div className="container">
          <PartnerDirectory category={category} />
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
