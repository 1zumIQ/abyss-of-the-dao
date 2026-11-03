'use client';

import { useRef, type ComponentProps, type ReactNode } from 'react';
import { RadioGroup } from 'radix-ui';
import { cn } from '@daoyuan/ui/cn';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
} from '@daoyuan/ui/drawer';

type FilterSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  className?: string;
  onCloseAutoFocus?: ComponentProps<typeof DrawerContent>['onCloseAutoFocus'];
};

/** Shared mobile filter chrome; each feature owns its controls and selection state. */
export function FilterSheet({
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

export function FilterChoiceGroup({ label, options, value, onValueChange, layout = 'grid' }: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onValueChange: (value: string) => void;
  layout?: 'segments' | 'grid';
}) {
  return (
    <RadioGroup.Root aria-label={label} value={value} onValueChange={onValueChange} className={layout === 'segments' ? 'c-segmented c-segmented--fill' : 'c-filter-choices'}>
      {options.map((option) => (
        <RadioGroup.Item key={option.value} value={option.value} className={layout === 'segments' ? 'c-segmented__item' : 'c-filter-choices__item'}>{option.label}</RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

export function FilterSheetSection({ label, icon, actions, children }: {
  label: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="c-filter-section" aria-label={label}>
      <legend className="c-filter-section__heading">
        <span className="c-filter-section__label">{icon}{label}</span>
        {actions ? <span className="c-filter-section__actions">{actions}</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}
