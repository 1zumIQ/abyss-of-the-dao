'use client';
import { SideDrawerContent, SideDrawerDescription, SideDrawerTitle } from '@daoyuan/ui/side-drawer';
import { cn } from '@daoyuan/ui/cn';
import type { ComponentProps } from 'react';

import { WORKSHOP_OVERLAY_CHROME_CLASSES } from './WorkshopOverlay';

/** The one right-side panel: Base UI side drawer with swipe-to-dismiss. */
export type WorkshopSideDrawerContentProps = ComponentProps<typeof SideDrawerContent> & {
  size?: 'default' | 'wide';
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
