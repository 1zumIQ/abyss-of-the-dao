'use client';

import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@daoyuan/ui/button';

/** A popover that one of the drawer's actions opened: it closes first, and a press in it is not a press outside. */
const ACTION_DRAWER_LAYER_SELECTOR = '[data-action-drawer-layer]';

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
      // A layer an action of the drawer opened is part of the drawer.
      if (target instanceof Element && target.closest(ACTION_DRAWER_LAYER_SELECTOR)) return;
      closeDrawer();
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (
        event.defaultPrevented
        || document.querySelector('[data-applause-count-popover-open="true"]')
        || document.querySelector(ACTION_DRAWER_LAYER_SELECTOR)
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
  }, [closeDrawer, isOpen]);

  return (
    <div ref={rootRef} className={`c-action-drawer ${className}`}>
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
