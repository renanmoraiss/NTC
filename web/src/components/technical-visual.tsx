import Image from 'next/image';
import { technicalVisuals } from '@/lib/technical-visuals';
import styles from './technical-visual.module.css';

export default function TechnicalVisual({ slug }: { slug: string }) {
  const visual = technicalVisuals[slug];
  if (!visual) return null;
  return (
    <figure
      className={slug === 'parceiros' ? `${styles.frame} ${styles.partnersFrame}` : styles.frame}
    >
      <Image
        src={visual.src}
        alt={visual.alt}
        loading="eager"
        fill
        sizes="(max-width: 720px) 100vw, 1200px"
        className={styles.image}
      />
      <figcaption className={styles.caption}>{visual.caption}</figcaption>
    </figure>
  );
}
