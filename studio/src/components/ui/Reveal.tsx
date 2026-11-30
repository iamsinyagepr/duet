import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';

/**
 * Rises into view as it's scrolled to. Rendered visible: a prerendered page
 * shows its content before any script runs, and whatever is on the first
 * screen stays put. Only content still below the fold once the page is live
 * is hidden (out of sight, so nothing blinks) and eased in on arrival.
 *
 * The browser's own IntersectionObserver and a CSS transition, on the element
 * directly: no animation library (framer-motion was ~120 kB on every page for
 * this) and no re-render. Off for somebody who asks for reduced motion.
 */
export function Reveal({
  children,
  delay = 0,
  className = '',
  as = 'div',
  rise = 24,
  duration = 0.55,
  ease = 'easeOut',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: 'div' | 'li';
  /** How far below its place it starts, in px. */
  rise?: number;
  duration?: number;
  ease?: 'easeOut' | [number, number, number, number];
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Once, on mount: what's below the fold then is what gets the entrance.
    if (element.getBoundingClientRect().top <= window.innerHeight) return;

    element.style.opacity = '0';
    element.style.transform = `translateY(${rise}px)`;
    const curve = ease === 'easeOut' ? 'ease-out' : `cubic-bezier(${ease.join(',')})`;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        element.style.transition = `opacity ${duration}s ${curve} ${delay}s, transform ${duration}s ${curve} ${delay}s`;
        element.style.opacity = '';
        element.style.transform = '';
        // Leave no inline transition behind to slow later hover effects.
        element.addEventListener('transitionend', () => { element.style.transition = ''; }, { once: true });
      },
      { threshold: 0.1 },
    );
    observer.observe(element);
    return () => observer.disconnect();
    // Once, on mount, as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Element = as;
  return (
    <Element ref={ref as never} className={className}>
      {children}
    </Element>
  );
}
