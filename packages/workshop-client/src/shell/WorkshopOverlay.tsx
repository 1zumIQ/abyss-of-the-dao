'use client';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from '@daoyuan/ui/drawer';
import {
  SideDrawer,
  SideDrawerClose,
  SideDrawerContent,
  SideDrawerDescription,
  SideDrawerTitle,
  SideDrawerTrigger,
} from '@daoyuan/ui/side-drawer';
import { cn } from '@daoyuan/ui/cn';
import type { ComponentProps } from 'react';

const WORKSHOP_OVERLAY_CHROME_CLASSES = {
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

export type WorkshopBottomDrawerContentProps = ComponentProps<typeof DrawerContent>;

/** Bottom drawer on the shared vaul primitive; motion and drag are owned by `@daoyuan/ui/drawer`. */
export function WorkshopBottomDrawerContent({
  className,
  closeButtonClassName,
  overlayClassName,
  ...props
}: WorkshopBottomDrawerContentProps) {
  return (
    <DrawerContent
      className={cn('c-workshop-overlay__surface c-workshop-overlay__surface--sheet', className)}
      closeButtonClassName={cn(
        WORKSHOP_OVERLAY_CHROME_CLASSES.closeButton,
        closeButtonClassName,
      )}
      overlayClassName={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.overlay, overlayClassName)}
      {...props}
    />
  );
}

export function WorkshopBottomDrawerTitle({
  className,
  ...props
}: ComponentProps<typeof DrawerTitle>) {
  return (
    <DrawerTitle
      className={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.title, className)}
      {...props}
    />
  );
}

export function WorkshopBottomDrawerDescription({
  className,
  ...props
}: ComponentProps<typeof DrawerDescription>) {
  return (
    <DrawerDescription
      className={cn('c-workshop-overlay__description', className)}
      {...props}
    />
  );
}

/** The one right-side panel: Base UI side drawer with swipe-to-dismiss. */
export type WorkshopSideDrawerContentProps = ComponentProps<typeof SideDrawerContent> & {
  size?: 'compact' | 'default' | 'wide';
};

export function WorkshopSideDrawerContent({
  className,
  closeButtonClassName,
  overlayClassName,
  size = 'default',
  viewportClassName,
  ...props
}: WorkshopSideDrawerContentProps) {
  return (
    <SideDrawerContent
      className={cn(
        'c-workshop-overlay__surface c-workshop-overlay__surface--side-drawer',
        size === 'compact' && 'c-workshop-overlay__surface--side-drawer-compact',
        size === 'wide' && 'c-workshop-overlay__surface--side-drawer-wide',
        className,
      )}
      closeButtonClassName={cn(
        WORKSHOP_OVERLAY_CHROME_CLASSES.closeButton,
        closeButtonClassName,
      )}
      overlayClassName={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.overlay, overlayClassName)}
      viewportClassName={cn(
        'c-workshop-overlay__viewport--side-drawer',
        viewportClassName,
      )}
      {...props}
    />
  );
}

export function WorkshopSideDrawerTitle({
  className,
  ...props
}: ComponentProps<typeof SideDrawerTitle>) {
  return (
    <SideDrawerTitle
      className={cn(WORKSHOP_OVERLAY_CHROME_CLASSES.title, className)}
      {...props}
    />
  );
}

export function WorkshopSideDrawerDescription({
  className,
  ...props
}: ComponentProps<typeof SideDrawerDescription>) {
  return (
    <SideDrawerDescription
      className={cn('c-workshop-overlay__description', className)}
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

export {
  Dialog as WorkshopModal,
  DialogClose as WorkshopModalClose,
  Drawer as WorkshopBottomDrawer,
  DrawerTrigger as WorkshopBottomDrawerTrigger,
  SideDrawer as WorkshopSideDrawer,
  SideDrawerClose as WorkshopSideDrawerClose,
  SideDrawerTrigger as WorkshopSideDrawerTrigger,
};
