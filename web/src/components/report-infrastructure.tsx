import Image from 'next/image';
import Link from 'next/link';
import {
  commonEquipment,
  hangarPhotos,
  laboratoryHref,
  laboratoryTitle,
  physicalLaboratories,
  specificSoftware,
  type ReportEquipment,
  type ReportLaboratory,
  type ReportPhoto,
} from '@/lib/report-infrastructure';
import { availableReportPhoto } from '@/lib/report-media';
import styles from './report-infrastructure.module.css';

function ReportImage({ id, alt }: { id: number; alt: string }) {
  const src = availableReportPhoto(id);
  if (!src) return null;
  return (
    <Image src={src} alt={alt} width={352} height={264} unoptimized className={styles.image} />
  );
}

function PhotoGallery({ photos }: { photos: readonly ReportPhoto[] }) {
  const available = photos.filter((photo) => availableReportPhoto(photo.id));
  if (!available.length) return null;
  return (
    <div className={styles.gallery}>
      {available.map((photo) => (
        <figure key={photo.id}>
          <ReportImage id={photo.id} alt={photo.caption} />
          <figcaption>{photo.caption}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function EquipmentGrid({ items }: { items: readonly ReportEquipment[] }) {
  return (
    <div className={styles.grid}>
      {items.map((item) => (
        <article key={item.item} className={styles.card}>
          <ReportImage id={item.photo} alt={item.name} />
          <h3>{item.name}</h3>
          <dl>
            {item.brand && (
              <>
                <dt>Marca</dt>
                <dd>{item.brand}</dd>
              </>
            )}
            {item.model && (
              <>
                <dt>Modelo</dt>
                <dd>{item.model}</dd>
              </>
            )}
            {item.year && (
              <>
                <dt>Ano de aquisição informado</dt>
                <dd>{item.year}</dd>
              </>
            )}
          </dl>
          {item.notes && <p className={styles.note}>{item.notes}</p>}
        </article>
      ))}
    </div>
  );
}

export function HangarInfrastructure() {
  return (
    <section className={styles.section} aria-labelledby="hangar-title">
      <h2 id="hangar-title">Infraestrutura física</h2>
      <p>
        Os seis laboratórios estão no Hangar do Laboratório de Tecnologias Aeronáuticas (LTA),
        terreno J5 do campus Itajubá da UNIFEI. O prédio tem aproximadamente 600 m² (20 × 30 m) e
        pé-direito de 6,5 m. A área central acomoda aeronaves, equipamentos de grande porte,
        bancadas de ensaio e recursos de uso comum.
      </p>
      <p>
        O hangar dispõe de casa de máquinas, depósito, abastecimento de nitrogênio e ar sintético,
        compressor de ar de grande porte, transformador e coletor de ar.
      </p>
      <PhotoGallery photos={hangarPhotos} />
    </section>
  );
}

export function EquipmentInventory() {
  return (
    <div className={styles.section}>
      <p>
        Nossa infraestrutura está distribuída em seis laboratórios físicos e recursos de uso comum.
        Consulte o inventário de cada ambiente, as fotografias e os equipamentos registrados.
      </p>
      <p className={styles.note}>
        O inventário descreve a infraestrutura documentada. A disponibilidade, a calibração e o
        escopo dos serviços devem ser confirmados com o NTC.
      </p>
      <section aria-labelledby="physical-labs-title" className={styles.section}>
        <h2 id="physical-labs-title">Laboratórios do NTC</h2>
        <div className={styles.grid}>
          {physicalLaboratories.map((lab) => (
            <article className={styles.card} key={lab.slug}>
              {lab.photos[0] && <ReportImage id={lab.photos[0].id} alt={lab.photos[0].caption} />}
              <h3>
                <Link href={laboratoryHref(lab)}>{laboratoryTitle(lab)}</Link>
              </h3>
              <p>
                {lab.area} · {lab.equipment.length} itens no inventário
              </p>
              <p>{lab.description}</p>
            </article>
          ))}
        </div>
      </section>
      <section aria-labelledby="common-equipment-title" className={styles.section}>
        <h2 id="common-equipment-title">Equipamentos de uso comum</h2>
        <EquipmentGrid items={commonEquipment} />
      </section>
      <section aria-labelledby="software-title" className={styles.section}>
        <h2 id="software-title">Softwares específicos</h2>
        <div className={styles.tableScroll} role="region" aria-label="Softwares" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Software</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Licenciamento informado</th>
              </tr>
            </thead>
            <tbody>
              {specificSoftware.map((software) => (
                <tr key={software.name}>
                  <th scope="row">{software.name}</th>
                  <td>{software.vendor}</td>
                  <td>{software.license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p>
        <a href="https://lattes.cnpq.br/web/dgp" target="_blank" rel="noopener noreferrer">
          Diretório dos Grupos de Pesquisa do CNPq
        </a>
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
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <h1>{laboratoryTitle(lab)}</h1>
        </div>
      </div>
      <div className="container">
        <section className={styles.section} aria-labelledby="lab-overview">
          <Link className="text-link" href="/equipamentos/">
            ← Todos os laboratórios e equipamentos
          </Link>
          <h2 id="lab-overview">Apresentação</h2>
          <p>{lab.description}</p>
          <p>
            <strong>Área disponível:</strong> {lab.area}
          </p>
          <p>
            <strong>Instalações:</strong> {lab.installations}
          </p>
          <PhotoGallery photos={lab.photos} />
          <div className={styles.links}>
            {lab.pnipe && (
              <a href={lab.pnipe} target="_blank" rel="noopener noreferrer">
                Cadastro na PNIPE
              </a>
            )}
            {lab.techniques.map((slug) => (
              <Link key={slug} href={`/${slug}/`}>
                {techniqueNames[slug]}
              </Link>
            ))}
          </div>
        </section>
        <section className={styles.section} aria-labelledby="lab-equipment">
          <h2 id="lab-equipment">Equipamentos</h2>
          <p className={styles.note}>
            {lab.equipment.length} itens registrados. A disponibilidade operacional e a calibração
            devem ser confirmadas com o NTC.
          </p>
          <EquipmentGrid items={lab.equipment} />
        </section>
      </div>
    </>
  );
}
