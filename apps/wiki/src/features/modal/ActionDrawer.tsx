'use client';

import { type ReactElement, useEffect, useEffectEvent, useId, useRef } from 'react';
import { EllipsisVertical, X } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';

import { messages } from './messages';

type ActionDrawerProps = {
  /** The actions it folds, each with its own key; one left alone shows itself instead of a menu. */
  actions: readonly ReactElement[];
  triggerClassName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** A phone's further actions of an entry Modal: one button in the bar that drops them below it. */
export function ActionDrawer({ actions, triggerClassName, open: isOpen, onOpenChange }: ActionDrawerProps) {
  const t = useTranslations(messages);
  const drawerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeDrawer = useEffectEvent(() => onOpenChange(false));

  useEffect(() => {
    if (!isOpen) return undefined;

    function closeOnOutsideMouseDown(event: globalThis.MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target)) return;
      closeDrawer();
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented || document.querySelector('[data-applause-count-popover-open="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeDrawer();
      triggerRef.current?.focus({ preventScroll: true });
    }

    document.addEventListener('mousedown', closeOnOutsideMouseDown);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideMouseDown);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [isOpen]);

  if (actions.length < 2) return actions[0] ?? null;

  return (
    <div
      ref={rootRef}
      className="c-action-drawer"
      onBlur={({ currentTarget, relatedTarget }) => {
        // Focus on another control of the bar, whose own card would open over the drawer.
        if (isOpen && !currentTarget.contains(relatedTarget) && currentTarget.parentElement?.contains(relatedTarget)) onOpenChange(false);
      }}
    >
      <div
        id={drawerId}
        className="c-action-drawer__panel"
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden={!isOpen}
        inert={!isOpen ? true : undefined}
      >
        {actions}
      </div>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        className={`c-action-drawer__trigger ${triggerClassName}${isOpen ? ' is-open' : ''}`}
        aria-label={isOpen ? t('closeActionMenu') : t('moreActions')}
        aria-expanded={isOpen}
        aria-controls={drawerId}
        onClick={(event) => {
          event.stopPropagation();
          onOpenChange(!isOpen);
        }}
      >
        <span aria-hidden="true" className="c-action-drawer__icon c-action-drawer__icon--open">
          <EllipsisVertical className="size-5" />
        </span>
        <span aria-hidden="true" className="c-action-drawer__icon c-action-drawer__icon--close">
          <X className="size-5" />
        </span>
      </Button>
    </div>
  );
}
