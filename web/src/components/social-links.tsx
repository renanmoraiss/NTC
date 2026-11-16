'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { socialLinks } from '@/lib/contact-links';
import ContactIcon, { type ContactIconName } from './contact-icon';
import styles from './social-links.module.css';

export function ContactChannel({
  name,
  icon,
  href,
  className = '',
  iconSize = 20,
  placement = 'below',
  align = 'right',
}: {
  name: string;
  icon: ContactIconName;
  href: string | null;
  className?: string;
  iconSize?: number;
  placement?: 'above' | 'below';
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const noticeId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const controlClass = `${styles.control} ${className}`;
  if (href) {
    return (
      <a
        className={controlClass}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${name} do NTC — abre em nova aba`}
      >
        <ContactIcon name={icon} size={iconSize} />
      </a>
    );
  }

  return (
    <div
      ref={containerRef}
      className={styles.channel}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        className={controlClass}
        type="button"
        aria-label={`${name} — indisponível no momento`}
        aria-expanded={open}
        aria-controls={noticeId}
        aria-describedby={open ? noticeId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <ContactIcon name={icon} size={iconSize} />
      </button>
      <p
        id={noticeId}
        className={styles.notice}
        data-placement={placement}
        data-align={align}
        role="status"
        hidden={!open}
      >
        O canal de {name} do NTC ainda não tem atendimento confirmado.
      </p>
    </div>
  );
}

export default function SocialLinks({ placement = 'header' }: { placement?: 'header' | 'footer' }) {
  return (
    <div className={styles.socials} role="group" aria-label="Redes sociais do NTC">
      <ContactChannel
        name="Instagram"
        icon="instagram"
        href={socialLinks.instagram}
        placement={placement === 'footer' ? 'above' : 'below'}
        align={placement === 'footer' ? 'left' : 'right'}
      />
      <ContactChannel name="LinkedIn" icon="linkedin" href={socialLinks.linkedin} />
    </div>
  );
}
