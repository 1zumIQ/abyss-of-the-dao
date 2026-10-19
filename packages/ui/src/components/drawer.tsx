'use client';

import * as React from 'react';
import { XIcon } from 'lucide-react';
import { Drawer as DrawerPrimitive } from 'vaul';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { uiMessages } from '@daoyuan/ui/messages';

function Drawer({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  return <DrawerPrimitive.Root {...props} />;
}

function DrawerTrigger({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger {...props} />;
}

function DrawerClose({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close {...props} />;
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return <DrawerPrimitive.Overlay className={cn('c-drawer__overlay', className)} {...props} />;
}

export type DrawerContentProps = React.ComponentProps<typeof DrawerPrimitive.Content> & {
  closeButtonClassName?: string;
  closeLabel?: string;
  overlayClassName?: string;
  showCloseButton?: boolean;
};

function DrawerContent({
  className,
  children,
  closeButtonClassName,
  closeLabel,
  overlayClassName,
  showCloseButton = true,
  ...props
}: DrawerContentProps) {
  const t = useTranslations(uiMessages);
  return (
    <DrawerPrimitive.Portal>
      <DrawerOverlay className={overlayClassName} />
      <DrawerPrimitive.Content className={cn('c-drawer__content', className)} {...props}>
        <div className="c-drawer__handle" aria-hidden="true" />
        {children}
        {showCloseButton ? (
          <DrawerPrimitive.Close asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn('c-drawer__close', closeButtonClassName)}
              aria-label={closeLabel ?? t('close')}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </DrawerPrimitive.Close>
        ) : null}
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('c-drawer__header', className)} {...props} />;
}

function DrawerFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('c-drawer__footer', className)} {...props} />;
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return <DrawerPrimitive.Title className={cn('c-drawer__title', className)} {...props} />;
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return <DrawerPrimitive.Description className={cn('c-drawer__description', className)} {...props} />;
}

export {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
};
