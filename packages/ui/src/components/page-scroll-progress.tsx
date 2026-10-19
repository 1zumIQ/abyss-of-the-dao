'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import { useEffect, useState } from 'react';

export function PageScrollProgress({ label }: { label?: string }) {
  const t = useTranslations(uiMessages);
  const [progress, setProgress] = useState({ value: 0, scrollable: false });
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const root = document.scrollingElement ?? document.documentElement;
      const range = root.scrollHeight - document.documentElement.clientHeight;
      const value = range > 0 ? Math.max(0, Math.min(1, root.scrollTop / range)) : 0;
      const scrollable = range > 1;
      setProgress((current) => current.value === value && current.scrollable === scrollable
        ? current : { value, scrollable });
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
    <div className="c-page-scroll-progress" role="progressbar" aria-label={label ?? t('pageProgress')}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.value * 100)}
      hidden={!progress.scrollable}>
      <div className="c-page-scroll-progress__fill" style={{ transform: `scaleX(${progress.value})` }} />
    </div>
  );
}
