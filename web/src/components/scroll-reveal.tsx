'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Anima apenas quando um bloco entra na tela. Sem JS, o conteúdo permanece
 * visível. Animações não são aplicadas se o visitante reduz movimento.
 */
export default function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (
      motion.matches ||
      !('IntersectionObserver' in window) ||
      typeof Element.prototype.animate !== 'function'
    ) {
      return;
    }

    const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-scroll-reveal]'));
    const animations = new Set<Animation>();
    const cancelAnimations = () => {
      if (!motion.matches) return;
      for (const animation of animations) animation.cancel();
      animations.clear();
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;

          const element = entry.target as HTMLElement;
          observer.unobserve(element);
          if (element.dataset.scrollRevealed === 'true' || motion.matches) continue;

          element.dataset.scrollRevealed = 'true';

          const isImage = element.dataset.scrollReveal === 'image';
          const isItem = element.dataset.scrollReveal === 'item';
          const siblings = element.parentElement?.children;
          const position = siblings ? Array.from(siblings).indexOf(element) : 0;
          const delay = isItem ? (position % 3) * 85 : 0;

          const keyframes: Keyframe[] = isImage
            ? [
                { opacity: 0.45, transform: 'translateY(26px)' },
                { opacity: 1, transform: 'translateY(0)' },
              ]
            : [
                { clipPath: 'inset(0 0 100% 0)', transform: 'translateY(28px)' },
                { clipPath: 'inset(0 0 0 0)', transform: 'translateY(0)' },
              ];

          const animation = element.animate(keyframes, {
            duration: 700,
            delay,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          });

          animations.add(animation);
          animation.addEventListener('finish', () => animations.delete(animation), { once: true });
        }
      },
      { rootMargin: '0px 0px -140px 0px', threshold: 0.02 },
    );

    const watched = new WeakSet<Element>();
    const watchElements = (candidates: HTMLElement[]) => {
      for (const element of candidates) {
        if (element.dataset.scrollRevealed === 'true' || watched.has(element)) continue;
        watched.add(element);
        observer.observe(element);
      }
    };

    watchElements(elements);
    const main = document.getElementById('conteudo');
    const updates = new MutationObserver(() => {
      watchElements(Array.from(document.querySelectorAll<HTMLElement>('[data-scroll-reveal]')));
    });
    if (main) updates.observe(main, { childList: true, subtree: true });

    motion.addEventListener('change', cancelAnimations);
    return () => {
      observer.disconnect();
      updates.disconnect();
      motion.removeEventListener('change', cancelAnimations);
      for (const animation of animations) animation.cancel();
      animations.clear();
    };
  }, [pathname]);

  return null;
}
