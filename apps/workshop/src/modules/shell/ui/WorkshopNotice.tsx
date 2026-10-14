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
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

const NoticeTarget = createContext<HTMLDivElement | null>(null);

/** One shared, flow-free stack; callers keep ownership of their notice lifecycle. */
export function WorkshopNoticeRegion({ children }: { children: ReactNode }) {
  const translateCopy = useTranslations(messages);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const feedback = target;
    if (!feedback) return;
    const headerSelector = '.c-workshop-header, .c-mobile-topbar, .c-page-head';
    let headers = document.querySelectorAll<HTMLElement>(headerSelector);
    const positionBelowHeaders = () => {
      const bottom = Math.max(0, ...Array.from(headers, (header) => (
        header.getBoundingClientRect().bottom
      )));
      feedback.style.setProperty('--workshop-feedback-header-bottom', `${bottom}px`);
    };
    positionBelowHeaders();
    const observer = typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(positionBelowHeaders);
    headers.forEach((header) => observer?.observe(header, { box: 'border-box' }));
    // The shared notice region survives navigation while page headers are replaced.
    const mutations = new MutationObserver((records) => {
      const headersChanged = records.some((record) => (
        [...record.addedNodes, ...record.removedNodes].some((node) => (
          node instanceof Element
          && (node.matches(headerSelector) || node.querySelector(headerSelector))
        ))
      ));
      if (!headersChanged) return;
      observer?.disconnect();
      headers = document.querySelectorAll<HTMLElement>(headerSelector);
      headers.forEach((header) => observer?.observe(header, { box: 'border-box' }));
      positionBelowHeaders();
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', positionBelowHeaders);
    window.addEventListener('scroll', positionBelowHeaders, { passive: true });
    return () => {
      observer?.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', positionBelowHeaders);
      window.removeEventListener('scroll', positionBelowHeaders);
    };
  }, [target]);

  return <NoticeTarget.Provider value={target}>
    {children}
    <div className="c-workshop-notices" ref={setTarget} role="region" aria-label={translateCopy("workshopnoticeregion.pageNotifications")} />
  </NoticeTarget.Provider>;
}

export type WorkshopNoticeTone = 'error' | 'info' | 'warning';

const NOTICE_ICONS = {
  error: CircleAlert,
  info: Info,
  warning: TriangleAlert,
} satisfies Record<WorkshopNoticeTone, LucideIcon>;

export interface WorkshopNoticeProps {
  className?: string;
  action?: ReactNode;
  floating?: boolean;
  label?: string;
  dismissLabel?: string;
  onDismiss?: () => void;
  children: ReactNode;
  role?: 'alert' | 'status';
  title?: ReactNode;
  tone?: WorkshopNoticeTone;
}

export function WorkshopNotice({
  className,
  action,
  floating = false,
  label,
  dismissLabel,
  onDismiss,
  children,
  role,
  title,
  tone = 'info',
}: WorkshopNoticeProps) {
  const translateCopy = useTranslations(messages);
  dismissLabel ??= translateCopy("workshopnotice.dismissNotice");
  const Icon = NOTICE_ICONS[tone];
  const target = useContext(NoticeTarget);

  const notice = (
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
  return floating ? (target ? createPortal(notice, target) : null) : notice;
}
