import Image from 'next/image';
import Link from 'next/link';
import {
  teamRecords,
  partnerRecords,
  galleryImages,
  partnerCategoryNames,
  type PartnerRecord,
} from '@/lib/records';
import styles from './records-directory.module.css';

export function TeamDirectory({ category }: { category?: 'aluno' | 'pesquisador' }) {
  const people = teamRecords.filter((person) => !category || category === person.category);
  return (
    <section className={styles.directory} aria-labelledby="titulo-perfis">
      <div className={styles.sectionTitle}>
        <span className="eyebrow">Equipe e pesquisadores</span>
        <h2 id="titulo-perfis">Perfis do NTC</h2>
        <p>
          Perfis preservados com base em registros institucionais. Funções e vínculos indicados nas
          biografias pertencem ao período de sua publicação.
        </p>
      </div>
      <div className={styles.teamGrid}>
        {people.map((person) => (
          <Link key={person.slug} className={styles.profile} href={`/dt_team/${person.slug}/`}>
            <span className={styles.personIcon} aria-hidden="true">
              {person.name.slice(0, 1)}
            </span>
            <span>
              <strong>{person.name}</strong>
              <small>
                {person.category === 'aluno' ? 'Formação e pesquisa' : 'Pesquisa e desenvolvimento'}
              </small>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </section>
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
              Organizações presentes na documentação institucional do núcleo. Esta apresentação não
              confirma vínculos contratuais atuais.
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
