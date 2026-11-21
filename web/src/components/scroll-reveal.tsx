'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Anima só quando um bloco entra no viewport. O HTML é sempre visível sem JS,
 * em navegadores antigos e quando o usuário prefere movimento reduzido.
 */
export default function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>('[data-scroll-reveal]'),
    );

    if (
      !window.matchMedia('(prefers-reduced-motion: no-preference)').matches ||
      !('IntersectionObserver' in window) ||
      typeof Element.prototype.animate !== 'function'
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;

          const element = entry.target as HTMLElement;
          observer.unobserve(element);
          if (element.dataset.scrollRevealed === 'true') continue;

          element.dataset.scrollRevealed = 'true';
          const isImage = element.dataset.scrollReveal === 'image';
          const isItem = element.dataset.scrollReveal === 'item';
          const siblings = element.parentElement?.children;
          const position = siblings ? Array.from(siblings).indexOf(element) : 0;
          const delay = isItem ? Math.min(position % 3, 2) * 85 : 0;

          const keyframes: Keyframe[] = isImage
            ? [
                { opacity: 0.45, transform: 'translateY(26px)' },
                { opacity: 1, transform: 'translateY(0)' },
              ]
            : [
                { clipPath: 'inset(0 0 100% 0)', transform: 'translateY(28px)' },
                { clipPath: 'inset(0 0 0 0)', transform: 'translateY(0)' },
              ];

          element.animate(keyframes, {
            duration: 700,
            delay,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          });
        }
      },
      { rootMargin: '0px 0px -7% 0px', threshold: 0.02 },
    );

    for (const element of elements) {
      if (element.dataset.scrollRevealed !== 'true') observer.observe(element);
    }

    return () => observer.disconnect();
  }, [pathname]);

  return null;
}
