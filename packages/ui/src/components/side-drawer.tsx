'use client';

import * as React from 'react';
import { Drawer } from '@base-ui/react/drawer';
import { XIcon } from 'lucide-react';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { uiMessages } from '@daoyuan/ui/messages';

function SideDrawer({ ...props }: React.ComponentProps<typeof Drawer.Root>) {
  return <Drawer.Root {...props} />;
}

function SideDrawerTrigger({ ...props }: React.ComponentProps<typeof Drawer.Trigger>) {
  return <Drawer.Trigger {...props} />;
}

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
  return (
    <Drawer.Portal>
      <Drawer.Backdrop className={cn('c-drawer__overlay', overlayClassName)} />
      <Drawer.Viewport className={cn('c-side-drawer__viewport', viewportClassName)}>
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
