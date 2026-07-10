'use client';

import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

type ActionDrawerRenderState = {
  closeDrawer: () => void;
  isOpen: boolean;
};

type ActionDrawerProps = {
  children: ReactNode | ((state: ActionDrawerRenderState) => ReactNode);
  className: string;
  closeIcon: ReactNode;
  closeLabel: string;
  drawerClassName: string;
  expandDirection?: 'down' | 'left';
  id?: string;
  triggerClassName: string;
  triggerIcon: ReactNode;
  triggerLabel: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function ActionDrawer({
  children,
  className,
  closeIcon,
  closeLabel,
  drawerClassName,
  expandDirection = 'down',
  id,
  triggerClassName,
  triggerIcon,
  triggerLabel,
  open: controlledOpen,
  onOpenChange,
}: ActionDrawerProps) {
  const generatedId = useId();
  const drawerId = id ?? `c-action-drawer-${generatedId}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen ?? internalOpen;
  const setOpen = useCallback((open: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(open);
    onOpenChange?.(open);
  }, [controlledOpen, onOpenChange]);
  const closeDrawer = useCallback(() => setOpen(false), [setOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;

    function closeOnOutsideMouseDown(event: globalThis.MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target)) return;
      if (document.querySelector('[data-applause-stats-popover-open="true"]')) return;
      if (
        target instanceof Element
        && target.closest('[data-action-drawer-owner]')?.getAttribute('data-action-drawer-owner') === drawerId
      ) return;
      closeDrawer();
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (
        event.defaultPrevented
        || document.querySelector('[data-applause-stats-popover-open="true"]')
        || document.querySelector('[data-applause-count-popover-open="true"]')
      ) return;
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
  }, [closeDrawer, drawerId, isOpen]);

  return (
    <div ref={rootRef} className={`c-action-drawer c-action-drawer--expand-${expandDirection} ${className}`}>
      <div
        id={drawerId}
        className={`c-action-drawer__panel ${drawerClassName}`}
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden={!isOpen}
        inert={!isOpen ? true : undefined}
      >
        {typeof children === 'function' ? children({ closeDrawer, isOpen }) : children}
      </div>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        className={`c-action-drawer__trigger ${triggerClassName}${isOpen ? ' is-open' : ''}`}
        aria-label={isOpen ? closeLabel : triggerLabel}
        aria-expanded={isOpen}
        aria-controls={drawerId}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!isOpen);
        }}
      >
        <span aria-hidden="true" className="c-action-drawer__icon c-action-drawer__icon--open">
          {triggerIcon}
        </span>
        <span aria-hidden="true" className="c-action-drawer__icon c-action-drawer__icon--close">
          {closeIcon}
        </span>
      </Button>
    </div>
  );
}
