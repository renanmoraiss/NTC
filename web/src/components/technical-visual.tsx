import Image from 'next/image';
import { technicalVisuals } from '@/lib/technical-visuals';
import styles from './technical-visual.module.css';
import { availableReportPhoto } from '@/lib/report-media';

const updatedPhotos: Record<string, { id: number; caption: string }> = {
  'quem-somos': { id: 76, caption: 'Vista frontal do Hangar LTA da UNIFEI' },
  equipamentos: { id: 81, caption: 'Vista interna frontal do Hangar LTA' },
  'analise-termica': { id: 103, caption: 'Vista frontal do LATReo' },
  'processamento-e-fabricacao': { id: 184, caption: 'Vista frontal do LPCI' },
  'ensaios-mecanicos': { id: 170, caption: 'Vista geral do LEMF' },
  'ensaios-nao-destrutivos': { id: 174, caption: 'Ultrassom industrial phased array no LEMF' },
};

export default function TechnicalVisual({ slug }: { slug: string }) {
  const visual = technicalVisuals[slug];
  if (!visual) return null;
  const updated = updatedPhotos[slug];
  const photo = updated && availableReportPhoto(updated.id);
  return (
    <figure
      className={slug === 'parceiros' ? `${styles.frame} ${styles.partnersFrame}` : styles.frame}
    >
      <Image
        src={photo || visual.src}
        alt={photo && updated ? updated.caption : visual.alt}
        loading="eager"
        fill
        sizes="(max-width: 720px) 100vw, 1200px"
        className={styles.image}
      />
      <figcaption className={styles.caption}>{photo && updated ? updated.caption : visual.caption}</figcaption>
    </figure>
  );
}
