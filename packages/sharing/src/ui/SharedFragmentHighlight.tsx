'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { type CSSProperties, createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import { Button } from '@daoyuan/ui/button';
import { getRootFontSize } from '@daoyuan/ui/grid-geometry';

const SharedMessageDismissContext = createContext<number | undefined>(undefined);

/**
 * Closes the shared comments below it whenever `signal` changes. A context,
 * because a prop through a Markdown component map would give the map a new
 * identity and remount every link in the body.
 */
export function SharedMessageDismissProvider({ signal, children }: { signal: number | undefined; children: ReactNode }) {
  return <SharedMessageDismissContext value={signal}>{children}</SharedMessageDismissContext>;
}

export function SharedFragmentHighlight({
  children,
  message,
  withCommentButton,
}: {
  children: ReactNode;
  message?: string;
  withCommentButton: boolean;
}) {
  const t = useTranslations(messages);
  const dismissSignal = useContext(SharedMessageDismissContext);
  const [isMessageOpen, setIsMessageOpen] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties | undefined>();
  const [popoverPlacement, setPopoverPlacement] = useState<'top' | 'bottom'>('top');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const lastDismissSignalRef = useRef(dismissSignal);

  useEffect(() => {
    if (dismissSignal === undefined || lastDismissSignalRef.current === dismissSignal) return;
    lastDismissSignalRef.current = dismissSignal;
    setIsMessageOpen(false);
    setPopoverStyle(undefined);
  }, [dismissSignal]);

  useEffect(() => {
    if (!isMessageOpen) return;

    function updatePopoverPosition() {
      const button = buttonRef.current;
      const popover = popoverRef.current;
      if (!button || !popover) return;

      const buttonRect = button.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const rootFontSize = getRootFontSize();
      const margin = rootFontSize * 0.75;
      const gap = rootFontSize * 0.5;
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const minLeft = viewportLeft + margin;
      const minTop = viewportTop + margin;
      const maxLeft = viewportLeft + viewportWidth - popoverRect.width - margin;
      const maxTop = viewportTop + viewportHeight - popoverRect.height - margin;
      const spaceAbove = buttonRect.top - viewportTop - margin - gap;
      const spaceBelow = viewportTop + viewportHeight - buttonRect.bottom - margin - gap;
      const nextPlacement = spaceAbove >= popoverRect.height || spaceAbove >= spaceBelow ? 'top' : 'bottom';
      const centeredLeft = buttonRect.left + buttonRect.width / 2 - popoverRect.width / 2;
      const preferredTop = nextPlacement === 'top' ? buttonRect.top - popoverRect.height - gap : buttonRect.bottom + gap;
      const nextLeft = Math.min(Math.max(centeredLeft, minLeft), Math.max(minLeft, maxLeft));
      const nextTop = Math.min(Math.max(preferredTop, minTop), Math.max(minTop, maxTop));

      setPopoverPlacement(nextPlacement);
      setPopoverStyle({
        position: 'fixed',
        left: `${nextLeft}px`,
        top: `${nextTop}px`,
        right: 'auto',
        bottom: 'auto',
      });
    }

    const frame = window.requestAnimationFrame(updatePopoverPosition);
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [isMessageOpen]);

  const messagePopover = isMessageOpen && typeof document !== 'undefined'
    ? createPortal(
        <span
          ref={popoverRef}
          className="c-shared-message-popover c-scroll-region"
          data-placement={popoverPlacement}
          role="status"
          style={{
            position: 'fixed',
            left: popoverStyle?.left ?? 0,
            top: popoverStyle?.top ?? 0,
            right: 'auto',
            bottom: 'auto',
            visibility: popoverStyle ? 'visible' : 'hidden',
          }}
        >
          {message ?? t('defaultShareMessage')}
        </span>,
        document.body,
      )
    : null;

  return (
    <mark className="c-catalog-highlight c-shared-fragment-highlight">
      {children}
      {withCommentButton ? (
        <span className="c-shared-comment-anchor">
          <Button
            ref={buttonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="c-icon-button c-shared-message-button"
            aria-label={t('viewShareComment')}
            aria-expanded={isMessageOpen}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const nextOpen = !isMessageOpen;
              if (nextOpen) setPopoverStyle(undefined);
              setIsMessageOpen(nextOpen);
            }}
          >
            <MessageCircle aria-hidden="true" className="size-4" />
          </Button>
          {messagePopover}
        </span>
      ) : null}
    </mark>
  );
}
