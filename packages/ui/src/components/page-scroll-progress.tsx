'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import { useEffect, useRef } from 'react';

/**
 * The page's reading position. It changes on every scrolled frame, so the
 * frame writes it to the element directly; React renders the initial, hidden
 * state once and nothing re-renders while the reader scrolls.
 */
export function PageScrollProgress({ label }: { label?: string }) {
  const t = useTranslations(uiMessages);
  const barRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const bar = barRef.current;
      const fill = fillRef.current;
      if (!bar || !fill) return;
      const root = document.scrollingElement ?? document.documentElement;
      const range = root.scrollHeight - document.documentElement.clientHeight;
      const value = range > 0 ? Math.max(0, Math.min(1, root.scrollTop / range)) : 0;
      fill.style.transform = `scaleX(${value})`;
      bar.hidden = range <= 1;
      bar.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(document.documentElement);
    observer?.observe(document.body);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <div ref={barRef} className="c-page-scroll-progress" role="progressbar" aria-label={label ?? t('pageProgress')}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} hidden>
      <div ref={fillRef} className="c-page-scroll-progress__fill" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}
