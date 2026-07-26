'use client';

import { useEffect, useState } from 'react';
import { ArrowUpToLine } from 'lucide-react';

import { Button } from '@daoyuan/ui/button';

const SCROLL_VISIBILITY_THRESHOLD = 24;

export function GalleryScrollTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;

    const updateVisibility = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setVisible(window.scrollY > SCROLL_VISIBILITY_THRESHOLD);
      });
    };

    window.addEventListener('scroll', updateVisibility, { passive: true });
    updateVisibility();

    return () => {
      window.removeEventListener('scroll', updateVisibility);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!visible) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className="c-gallery-scroll-top"
      aria-label="返回顶部"
      title="返回顶部"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <ArrowUpToLine aria-hidden="true" />
    </Button>
  );
}
