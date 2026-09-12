'use client';

import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@daoyuan/ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

/** Visual chrome only; each app supplies its own links, search and actions. */
export function Topbar({ children, className }: Readonly<{
  children: ReactNode;
  className?: string;
}>) {
  return <div className={cn('c-topbar', className)}>{children}</div>;
}

export function TopbarMenu({ label, children }: Readonly<{
  label: string;
  children: ReactNode;
}>) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="c-topbar__section" type="button" aria-label={`切换栏目：${label}`}>
          <span>{label}</span><ChevronDown aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="c-topbar-menu" aria-label="栏目导航">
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
