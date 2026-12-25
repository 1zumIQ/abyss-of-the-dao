'use client';

import { useRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@daoyuan/ui/cn';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
} from '@daoyuan/ui/drawer';

export type FilterSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  className?: string;
  onCloseAutoFocus?: ComponentProps<typeof DrawerContent>['onCloseAutoFocus'];
};

/** The drawer of a `FilterSheet`, loaded when one first opens. */
export default function FilterSheetSurface({
  title,
  description,
  children,
  footer,
  className,
  onCloseAutoFocus,
  ...props
}: FilterSheetProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <Drawer {...props}>
      <DrawerContent
        ref={contentRef}
        {...(description ? {} : { 'aria-describedby': undefined })}
        className={cn('c-filter-sheet', className)}
        overlayClassName="c-filter-sheet__overlay"
        onOpenAutoFocus={(event) => {
          // Focus the sheet without opening a mobile keyboard for its search field.
          event.preventDefault();
          contentRef.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DrawerHeader className="c-filter-sheet__header">
          <DrawerTitle>{title}</DrawerTitle>
          {description ? <DrawerDescription>{description}</DrawerDescription> : null}
        </DrawerHeader>
        <div className="c-filter-sheet__body c-scroll-region" data-vaul-no-drag>{children}</div>
        <DrawerFooter className="c-filter-sheet__footer">{footer}</DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
