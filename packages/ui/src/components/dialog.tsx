'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}

function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={cn('c-dialog__overlay', className)} {...props} />;
}

export type DialogContentProps = React.ComponentProps<typeof DialogPrimitive.Content> & {
  closeButtonClassName?: string;
  closeLabel?: string;
  onBackdropClick?: () => void;
  overlayClassName?: string;
  showCloseButton?: boolean;
};

function DialogContent({
  children,
  className,
  closeButtonClassName,
  closeLabel,
  onBackdropClick,
  overlayClassName,
  showCloseButton = true,
  ...props
}: DialogContentProps) {
  const t = useTranslations(uiMessages);
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} onPointerDown={onBackdropClick} />
      <DialogPrimitive.Content className={cn('c-dialog__content', className)} {...props}>
        {children}
        {showCloseButton ? (
          <DialogPrimitive.Close
            className={cn('c-dialog__close c-touch-target', closeButtonClassName)}
            aria-label={closeLabel ?? t('close')}
          >
            <X aria-hidden="true" />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('c-dialog__title', className)} {...props} />;
}

function DialogDescription(props: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description {...props} />;
}

function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
};
