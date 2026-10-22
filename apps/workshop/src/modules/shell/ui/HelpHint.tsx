'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@daoyuan/ui/popover';
import type { ReactNode } from 'react';

import styles from './help-hint.module.css';

export interface HelpHintProps {
  children: ReactNode;
  /** Accessible trigger name describes help for the supplied label. */
  label: string;
  /** Use a smaller trigger in compact titles or overlays. */
  size?: 'default' | 'compact';
}

/** Keep supporting information in an on-demand overlay with touch and keyboard support. */
export function HelpHint({
  children,
  label,
  size = 'default',
}: HelpHintProps) {
  const translateCopy = useTranslations(messages);
  return (
    <Popover>
      <PopoverTrigger
        aria-label={translateCopy("workshophelphint.viewHelpFor", { value1: String(label) })}
        className={styles.trigger}
        data-size={size}
        type="button"
      >
        <span aria-hidden="true">?</span>
      </PopoverTrigger>
      <PopoverContent
        aria-label={translateCopy("workshophelphint.helpFor", { value1: String(label) })}
        className={styles.content}
        sideOffset={8}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
