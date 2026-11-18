import Image from 'next/image';
import type { CSSProperties } from 'react';
import type { CurrentTeamMember } from '@/lib/current-team';
import styles from './team-portrait.module.css';

type Variant = 'card' | 'profile' | 'coordinator';

const dimensions: Record<Variant, number> = {
  card: 88,
  profile: 176,
  coordinator: 280,
};

const imageSizes: Record<Variant, string> = {
  card: '(max-width: 480px) 74px, 88px',
  profile: '(max-width: 680px) 112px, 176px',
  coordinator: '(max-width: 650px) 100vw, 300px',
};

export default function TeamPortrait({
  member,
  variant,
  priority = false,
}: {
  member: CurrentTeamMember;
  variant: Variant;
  priority?: boolean;
}) {
  const { x, y, zoom } = member.portrait;
  const parts = member.name.trim().split(/\s+/);
  const initials = `${parts[0][0]}${parts.at(-1)?.[0] ?? ''}`.toLocaleUpperCase('pt-BR');
  const displayZoom = variant === 'coordinator' ? Math.min(1.4, zoom) : zoom;
  const cropStyle = {
    '--photo-x': `${x}%`,
    '--photo-y': `${y}%`,
    '--photo-zoom': displayZoom,
  } as CSSProperties;

  return (
    <div className={`${styles.frame} ${styles[variant]}`} style={cropStyle}>
      {member.photo ? (
        <Image
          className={styles.image}
          src={member.photo}
          alt={
            variant === 'coordinator'
              ? `Retrato institucional do Prof. Dr. ${member.name}`
              : `Foto de ${member.name}`
          }
          width={dimensions[variant]}
          height={dimensions[variant]}
          sizes={imageSizes[variant]}
          priority={priority}
        />
      ) : (
        <span
          className={styles.placeholder}
          role="img"
          aria-label={`Avatar com iniciais de ${member.name}`}
        >
          {initials}
        </span>
      )}
    </div>
  );
}
