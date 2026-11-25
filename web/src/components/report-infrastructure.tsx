import Image from 'next/image';
import Link from 'next/link';
import {
  laboratoryHref,
  laboratoryTitle,
  physicalLaboratories,
  specificSoftware,
  type ReportLaboratory,
  type ReportPhoto,
} from '@/lib/report-infrastructure';
import { getLaboratoryPresentation } from '@/lib/laboratory-presentation';
import { availableReportPhoto } from '@/lib/report-media';
import styles from './report-infrastructure.module.css';

function SelectedPhoto({ photo }: { photo: ReportPhoto }) {
  const src = availableReportPhoto(photo.id);
  if (!src) return null;
  return (
    <figure className={styles.figure}>
      <Image
        src={src}
        alt={photo.caption}
        width={photo.id === 131 ? 352 : 302}
        height={photo.id === 131 ? 264 : 226}
        unoptimized
      />
      <figcaption>{photo.caption}</figcaption>
    </figure>
  );
}

export function HangarInfrastructure() {
  return (
    <section className={styles.section} aria-labelledby="hangar-title">
      <div className={styles.hangar}>
        <div>
          <h2 id="hangar-title">Infraestrutura física</h2>
          <p>
            Os seis laboratórios do NTC estão no Hangar LTA, no campus Itajubá da UNIFEI, em uma
            estrutura de aproximadamente 600 m².
          </p>
          <Link className="text-link" href="/equipamentos/">
            Conheça a infraestrutura →
          </Link>
        </div>
        <SelectedPhoto photo={{ id: 78, caption: 'Vista externa do Hangar LTA' }} />
      </div>
    </section>
  );
}

export function EquipmentInventory() {
  return (
    <div className={styles.catalog}>
      <p className={styles.lead}>
        Conheça os principais recursos de pesquisa, fabricação e ensaios dos seis laboratórios do
        NTC.
      </p>
      <section aria-labelledby="physical-labs-title" className={styles.section}>
        <h2 id="physical-labs-title">Principais equipamentos</h2>
        <div className={styles.catalogGrid}>
          {physicalLaboratories.map((lab) => {
            const presentation = getLaboratoryPresentation(lab);
            return (
              <article className={styles.catalogItem} key={lab.slug}>
                <span className={styles.code}>{lab.code}</span>
                <h3>{presentation.shortName}</h3>
                <ul className={styles.simpleList}>
                  {presentation.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <Link className="text-link" href={laboratoryHref(lab)}>
                  Conheça o laboratório →
                </Link>
              </article>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="software-title" className={styles.section}>
        <h2 id="software-title">Softwares especializados</h2>
        <p>{specificSoftware.map((software) => software.name).join(' · ')}</p>
      </section>
      <p className={styles.note}>
        A disponibilidade dos equipamentos e o escopo dos serviços devem ser confirmados com o NTC.
      </p>
    </div>
  );
}

const techniqueNames: Record<string, string> = {
  'analise-termica': 'Análise Térmica',
  'processamento-e-fabricacao': 'Processamento e Fabricação',
  'ensaios-mecanicos': 'Ensaios Mecânicos',
  'ensaios-nao-destrutivos': 'Ensaios Não Destrutivos',
};

export function PhysicalLaboratory({ lab }: { lab: ReportLaboratory }) {
  const presentation = getLaboratoryPresentation(lab);
  const photos = lab.photos.filter(
    (photo) => presentation.photos.includes(photo.id) && availableReportPhoto(photo.id),
  );
  return (
    <div className={styles.page} data-presentation="physical-laboratory">
      <header className={styles.masthead}>
        <div className="container">
          <nav className={styles.breadcrumb} aria-label="Localização da página">
            <Link href="/#laboratorios">Laboratórios</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{lab.code}</span>
          </nav>
          <h1>{laboratoryTitle(lab)}</h1>
          <p>{lab.description}</p>
        </div>
      </header>
      <div className="container">
        <div className={styles.bodyGrid}>
          <div className={styles.mainColumn}>
            <section aria-labelledby="lab-focus" className={styles.section}>
              <h2 id="lab-focus">Áreas de atuação</h2>
              <ul className={styles.focusList}>
                {presentation.focus.map((item, index) => (
                  <li key={item}>
                    <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                    {item}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="lab-equipment" className={styles.section}>
              <h2 id="lab-equipment">Principais equipamentos e recursos</h2>
              <ul className={styles.simpleList}>
                {presentation.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          </div>
          <aside className={styles.sideColumn} aria-label="Informações do laboratório">
            <span className={styles.code}>{lab.code}</span>
            <p>{lab.area}</p>
            <p>Hangar LTA · UNIFEI</p>
            {lab.pnipe && (
              <a className="text-link" href={lab.pnipe} target="_blank" rel="noopener noreferrer">
                Cadastro na PNIPE ↗
              </a>
            )}
            {photos.length > 0 && (
              <div className={styles.photos}>
                {photos.map((photo) => (
                  <SelectedPhoto key={photo.id} photo={photo} />
                ))}
              </div>
            )}
          </aside>
        </div>
        <section className={styles.related} aria-labelledby="related-title">
          <div>
            <h2 id="related-title">Explore as técnicas</h2>
            <div className={styles.relatedLinks}>
              {lab.techniques.map((slug) => (
                <Link className="text-link" key={slug} href={`/${slug}/`}>
                  {techniqueNames[slug]} →
                </Link>
              ))}
            </div>
          </div>
          <Link className="text-link" href="/#laboratorios">
            Todos os laboratórios →
          </Link>
        </section>
      </div>
    </div>
  );
}
