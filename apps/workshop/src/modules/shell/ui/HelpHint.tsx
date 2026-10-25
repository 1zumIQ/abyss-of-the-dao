'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@daoyuan/ui/tooltip';
import { useRef, useState, type ReactNode } from 'react';

import styles from './help-hint.module.css';

export interface HelpHintProps {
  children: ReactNode;
  /** Accessible trigger name describes help for the supplied label. */
  label: string;
  /** Use a smaller trigger in compact titles or overlays. */
  size?: 'default' | 'compact';
}

/** Present supporting information on hover, focus, or touch. */
export function HelpHint({
  children,
  label,
  size = 'default',
}: HelpHintProps) {
  const translateCopy = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const touchOpenRef = useRef<boolean | null>(null);

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          aria-label={translateCopy("workshophelphint.viewHelpFor", { value1: String(label) })}
          className={styles.trigger}
          data-size={size}
          type="button"
          onPointerDown={(event) => {
            touchOpenRef.current = event.pointerType === 'touch' ? !open : null;
          }}
          onPointerCancel={() => {
            touchOpenRef.current = null;
          }}
          onClick={(event) => {
            const touchOpen = touchOpenRef.current;
            touchOpenRef.current = null;
            if (touchOpen === null) return;
            event.preventDefault();
            setOpen(touchOpen);
          }}
        >
          <span aria-hidden="true">?</span>
        </TooltipTrigger>
        <TooltipContent className={styles.content} side="bottom" sideOffset={8}>
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
