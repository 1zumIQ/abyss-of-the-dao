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
}: ActionDrawerProps) {
  const generatedId = useId();
  const drawerId = id ?? `c-action-drawer-${generatedId}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const closeDrawer = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    if (!isOpen) return undefined;

    function closeOnOutsideMouseDown(event: globalThis.MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target)) return;
      closeDrawer();
    }

    document.addEventListener('mousedown', closeOnOutsideMouseDown);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideMouseDown);
    };
  }, [closeDrawer, isOpen]);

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
        type="button"
        variant="ghost"
        size="icon"
        className={`c-action-drawer__trigger ${triggerClassName}${isOpen ? ' is-open' : ''}`}
        aria-label={isOpen ? closeLabel : triggerLabel}
        aria-expanded={isOpen}
        aria-controls={drawerId}
        onClick={(event) => {
          event.stopPropagation();
          setIsOpen((open) => !open);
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
