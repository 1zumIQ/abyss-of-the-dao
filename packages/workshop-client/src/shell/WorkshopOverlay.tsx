'use client';
import { DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { cn } from '@daoyuan/ui/cn';
import type { ComponentProps } from 'react';

/** The chrome a centered modal shares with `WorkshopSideDrawer`. */
export const WORKSHOP_OVERLAY_CHROME_CLASSES = {
  closeButton: 'c-workshop-overlay__close',
  header: 'c-workshop-overlay__header',
  overlay: 'c-workshop-overlay__backdrop',
  title: 'c-workshop-overlay__title',
} as const;

const WORKSHOP_MODAL_CHROME_CLASSES = {
  ...WORKSHOP_OVERLAY_CHROME_CLASSES,
  content: 'c-workshop-overlay__surface c-workshop-overlay__surface--modal',
} as const;

export type WorkshopModalContentProps = ComponentProps<typeof DialogContent>;

export function WorkshopModalContent({
  className,
  closeButtonClassName,
  overlayClassName,
  ...props
}: WorkshopModalContentProps) {
  return (
    <DialogContent
      className={cn(
        WORKSHOP_MODAL_CHROME_CLASSES.content,
        className,
      )}
      closeButtonClassName={cn(
        WORKSHOP_OVERLAY_CHROME_CLASSES.closeButton,
        closeButtonClassName,
      )}
      overlayClassName={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.overlay, overlayClassName)}
      {...props}
    />
  );
}

export function WorkshopOverlayHeader({
  className,
  ...props
}: ComponentProps<'div'>) {
  return (
    <div
      className={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.header, className)}
      data-slot="workshop-overlay-header"
      {...props}
    />
  );
}

export function WorkshopModalTitle({
  className,
  ...props
}: ComponentProps<typeof DialogTitle>) {
  return (
    <DialogTitle
      className={cn(WORKSHOP_MODAL_CHROME_CLASSES.title, className)}
      {...props}
    />
  );
}

export function WorkshopModalDescription({
  className,
  ...props
}: ComponentProps<typeof DialogDescription>) {
  return (
    <DialogDescription
      className={cn('c-workshop-overlay__description', className)}
      {...props}
    />
  );
}

export function WorkshopOverlayBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('c-workshop-overlay__body c-scroll-region', className)} data-vaul-no-drag {...props} />;
}

export function WorkshopOverlayFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('c-workshop-overlay__footer', className)} {...props} />;
}
