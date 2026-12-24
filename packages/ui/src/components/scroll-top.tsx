'use client';

import { useEffect, useState } from 'react';
import { ArrowUpToLine } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

/** Back to top, shown once the page has scrolled `from` pixels away from it. Scroll reads are batched to one a frame. */
export function ScrollTopButton({ className, from }: Readonly<{ className: string; from: number }>) {
  const t = useTranslations(uiMessages);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;

    const updateVisibility = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setVisible(window.scrollY > from);
      });
    };

    window.addEventListener('scroll', updateVisibility, { passive: true });
    updateVisibility();

    return () => {
      window.removeEventListener('scroll', updateVisibility);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [from]);

  if (!visible) return null;
  return (
    <button
      type="button"
      className={className}
      aria-label={t('backToTop')}
      title={t('backToTop')}
      onClick={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}
    >
      <ArrowUpToLine aria-hidden="true" />
    </button>
  );
}
