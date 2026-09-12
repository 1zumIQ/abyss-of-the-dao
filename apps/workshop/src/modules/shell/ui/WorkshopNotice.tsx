'use client';

import {
  CircleAlert,
  Info,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@daoyuan/ui/button';

export type WorkshopNoticeTone = 'error' | 'info' | 'warning';

const NOTICE_ICONS = {
  error: CircleAlert,
  info: Info,
  warning: TriangleAlert,
} satisfies Record<WorkshopNoticeTone, LucideIcon>;

export interface WorkshopNoticeProps {
  action?: ReactNode;
  onDismiss?: () => void;
  children: ReactNode;
  role?: 'alert' | 'status';
  title?: ReactNode;
  tone?: WorkshopNoticeTone;
}

export function WorkshopNotice({
  action,
  onDismiss,
  children,
  role,
  title,
  tone = 'info',
}: WorkshopNoticeProps) {
  const Icon = NOTICE_ICONS[tone];

  return (
    <section
      aria-atomic="true"
      aria-live={role === 'status' ? 'polite' : undefined}
      className="c-workshop-notice"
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
        {onDismiss ? <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭提示" onClick={onDismiss}>
          <X aria-hidden="true" />
        </Button> : null}
      </div> : null}
    </section>
  );
}
