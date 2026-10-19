'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import { isGridReflowActive } from '@daoyuan/ui/grid-reflow';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@daoyuan/ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

/** Shared scroll behavior; each app supplies its own links, search and actions. */
export function Topbar({ children, className }: Readonly<{
  children: ReactNode;
  className?: string;
}>) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    let anchor = window.scrollY;
    const reveal = () => {
      anchor = window.scrollY;
      setHidden(false);
    };
    const onScroll = () => {
      if (isGridReflowActive()) {
        anchor = window.scrollY;
        return;
      }
      // Ignore rubber-band overscroll and tiny direction changes from a trackpad.
      const y = Math.max(0, Math.min(window.scrollY,
        document.documentElement.scrollHeight - window.innerHeight));
      if (!bar.getClientRects().length || bar.contains(document.activeElement)
        || bar.querySelector('[aria-expanded="true"][aria-haspopup]')) {
        reveal();
        return;
      }
      if (y < 80) {
        reveal();
      } else if (Math.abs(y - anchor) >= 8) {
        setHidden(y > anchor);
        anchor = y;
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', reveal);
    bar.addEventListener('focusin', reveal);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', reveal);
      bar.removeEventListener('focusin', reveal);
    };
  }, []);

  return <div ref={ref} data-scroll-hidden={hidden} className={cn('c-topbar', className)}>{children}</div>;
}

export function TopbarMenu({ label, children }: Readonly<{
  label: string;
  children: ReactNode;
}>) {
  const t = useTranslations(uiMessages);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="c-topbar__section" type="button" aria-label={t('switchSection', { label })}>
          <span>{label}</span><ChevronDown aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="c-topbar-menu" aria-label={t('sectionNavigation')}>
        <div onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a[href]')) {
            setOpen(false);
          }
        }}>
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}
