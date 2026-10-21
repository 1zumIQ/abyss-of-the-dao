'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import {
  CircleAlert,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { type ReactNode } from 'react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

export type NoticeTone = 'error' | 'info' | 'warning';

const NOTICE_ICONS = {
  error: CircleAlert,
  info: Info,
  warning: TriangleAlert,
} satisfies Record<NoticeTone, LucideIcon>;

export interface NoticeProps {
  className?: string;
  action?: ReactNode;
  label?: string;
  dismissLabel?: string;
  onDismiss?: () => void;
  children: ReactNode;
  role?: 'alert' | 'status';
  title?: ReactNode;
  tone?: NoticeTone;
}

export function Notice({
  className,
  action,
  label,
  dismissLabel,
  onDismiss,
  children,
  role,
  title,
  tone = 'info',
}: NoticeProps) {
  const translateCopy = useTranslations(messages);
  dismissLabel ??= translateCopy("workshopnotice.dismissNotice");
  const Icon = NOTICE_ICONS[tone];

  return (
    <section
      aria-label={label}
      aria-atomic="true"
      aria-live={role === 'status' ? 'polite' : undefined}
      className={cn('c-workshop-notice', className)}
      data-tone={tone}
      role={role}
    >
      <Icon aria-hidden="true" className="c-workshop-notice__icon" />
      <div className="c-workshop-notice__body">
        {title ? (
          <strong className="c-workshop-notice__title">{title}</strong>
        ) : null}
        <div className="c-workshop-notice__description">{children}</div>
      </div>
      {action || onDismiss ? <div className="c-workshop-notice__action">
        {action}
        {onDismiss ? <Button type="button" variant="ghost" size="icon-sm" aria-label={dismissLabel} onClick={onDismiss}>
          <X aria-hidden="true" />
        </Button> : null}
      </div> : null}
    </section>
  );
}
