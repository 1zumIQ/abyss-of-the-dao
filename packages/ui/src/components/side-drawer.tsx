'use client';

import * as React from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { XIcon } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { uiMessages } from '@daoyuan/ui/messages';

function SideDrawer({
  onOpenChange,
  ...props
}: React.ComponentProps<typeof Drawer.Root>) {
  const handleOpenChange = React.useCallback<NonNullable<
    React.ComponentProps<typeof Drawer.Root>['onOpenChange']
  >>(
    (open, eventDetails) => {
      // Base UI only tracks its own nested layers. A Radix tooltip or popover
      // inside the drawer closes on a document capture listener and prevents the
      // default before Base UI sees the same keydown, so an Escape already
      // consumed by a nested layer must not also dismiss the drawer.
      if (
        !open
        && eventDetails.reason === 'escape-key'
        && eventDetails.event.defaultPrevented
      ) {
        eventDetails.cancel();
        return;
      }
      onOpenChange?.(open, eventDetails);
    },
    [onOpenChange],
  );

  return <Drawer.Root {...props} onOpenChange={handleOpenChange} />;
}
const SideDrawerTrigger = Drawer.Trigger;

export type SideDrawerContentProps = React.ComponentProps<typeof Drawer.Popup> & {
  closeButtonClassName?: string;
  closeLabel?: string;
  overlayClassName?: string;
  showCloseButton?: boolean;
  viewportClassName?: string;
};

function SideDrawerContent({
  children,
  className,
  closeButtonClassName,
  closeLabel,
  overlayClassName,
  showCloseButton = true,
  viewportClassName,
  ...props
}: SideDrawerContentProps) {
  const t = useTranslations(uiMessages);
  const viewportRef = React.useCallback((node: HTMLDivElement | null) => {
    if (node === null) return;
    // A stable document gutter can shrink CSS viewport units in Chromium even
    // while scroll locking hides the scrollbar. Keep the fixed overlay edge-to-edge.
    const resize = () => { node.style.inlineSize = `${window.innerWidth}px`; };
    resize();
    window.addEventListener('resize', resize);
    return () => { window.removeEventListener('resize', resize); };
  }, []);
  return (
    <Drawer.Portal>
      <Drawer.Backdrop className={cn('c-drawer__overlay', overlayClassName)} />
      <Drawer.Viewport className={cn('c-side-drawer__viewport', viewportClassName)} ref={viewportRef}>
        <Drawer.Popup className={cn('c-side-drawer__content', className)} {...props}>
          {children}
          {showCloseButton ? (
            <Drawer.Close
              render={(
                <Button
                  aria-label={closeLabel ?? t('close')}
                  className={cn('c-drawer__close', closeButtonClassName)}
                  size="icon-sm"
                  variant="ghost"
                >
                  <XIcon aria-hidden="true" />
                </Button>
              )}
            />
          ) : null}
        </Drawer.Popup>
      </Drawer.Viewport>
    </Drawer.Portal>
  );
}

function SideDrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof Drawer.Title>) {
  return <Drawer.Title className={cn('c-side-drawer__title', className)} {...props} />;
}

function SideDrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof Drawer.Description>) {
  return <Drawer.Description className={cn('c-side-drawer__description', className)} {...props} />;
}

export {
  SideDrawer,
  SideDrawerContent,
  SideDrawerDescription,
  SideDrawerTitle,
  SideDrawerTrigger,
};
