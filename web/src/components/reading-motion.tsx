'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

export default function ReadingMotion() {
  const pathname = usePathname();
  const progress = useRef<HTMLProgressElement>(null);

  useEffect(() => {
    const bar = progress.current;
    if (!bar) return;
    let frame = 0;
    function update() {
      frame = 0;
      if (!bar) return;
      const range = document.documentElement.scrollHeight - window.innerHeight;
      bar.hidden = range < 80;
      bar.value = range > 0 ? Math.min(1, window.scrollY / range) : 0;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();

    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const targets = document.querySelectorAll<HTMLElement>('main [data-reveal]');
    let observer: IntersectionObserver | undefined;
    function reset() {
      observer?.disconnect();
      targets.forEach((target) => target.removeAttribute('data-entry'));
    }
    if (!preference.matches && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.setAttribute('data-entry', 'visible');
            observer?.unobserve(entry.target);
          }
        },
        { rootMargin: '0px 0px -28px' },
      );
      targets.forEach((target) => {
        if (target.getBoundingClientRect().top < window.innerHeight) return;
        target.dataset.entry = 'waiting';
        observer?.observe(target);
      });
    }
    preference.addEventListener('change', reset);
    return () => {
      reset();
      preference.removeEventListener('change', reset);
      resize.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return (
    <progress
      ref={progress}
      className="reading-progress"
      hidden
      max={1}
      value={0}
      aria-hidden="true"
    />
  );
}
