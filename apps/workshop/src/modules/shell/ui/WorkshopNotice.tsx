'use client';

import {
  CircleAlert,
  Info,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

export type WorkshopNoticeTone = 'error' | 'info' | 'warning';

const NOTICE_ICONS = {
  error: CircleAlert,
  info: Info,
  warning: TriangleAlert,
} satisfies Record<WorkshopNoticeTone, LucideIcon>;

export interface WorkshopNoticeProps {
  action?: ReactNode;
  children: ReactNode;
  role?: 'alert' | 'status';
  title?: ReactNode;
  tone?: WorkshopNoticeTone;
}

export function WorkshopNotice({
  action,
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
      {action ? (
        <div className="c-workshop-notice__action">{action}</div>
      ) : null}
    </section>
  );
}
