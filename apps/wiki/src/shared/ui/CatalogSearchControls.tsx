'use client';

import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@daoyuan/ui/sheet';

type CatalogSearchFieldProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  className?: string;
};

export function CatalogSearchField({
  label,
  value,
  onValueChange,
  placeholder,
  className,
}: CatalogSearchFieldProps) {
  return (
    <div className={cn('c-catalog-search-field', className)}>
      <Search aria-hidden="true" className="c-catalog-search-field__icon" />
      <Input
        type="search"
        aria-label={label}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

type CatalogStickyPanelProps = ComponentPropsWithoutRef<'aside'> & {
  label: string;
  children: ReactNode;
};

export function CatalogStickyPanel({
  label,
  children,
  className,
  ...props
}: CatalogStickyPanelProps) {
  return (
    <aside {...props} aria-label={label} className={cn('c-catalog-sticky-panel', className)}>
      {children}
    </aside>
  );
}

type CatalogMobileToolbarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  searchLabel: string;
  searchPlaceholder: string;
  filterLabel: string;
  sheetTitle: string;
  sheetDescription: ReactNode;
  children: ReactNode;
  activeFilterCount?: number;
  status?: ReactNode;
  footer?: ReactNode;
  className?: string;
  searchClassName?: string;
  filterClassName?: string;
  filterTriggerClassName?: string;
  statusClassName?: string;
  sheetClassName?: string;
  sheetBodyClassName?: string;
  sheetFooterClassName?: string;
};

export function CatalogMobileToolbar({
  query,
  onQueryChange,
  searchLabel,
  searchPlaceholder,
  filterLabel,
  sheetTitle,
  sheetDescription,
  children,
  activeFilterCount = 0,
  status,
  footer,
  className,
  searchClassName,
  filterClassName,
  filterTriggerClassName,
  statusClassName,
  sheetClassName,
  sheetBodyClassName,
  sheetFooterClassName,
}: CatalogMobileToolbarProps) {
  return (
    <div className={cn('c-catalog-mobile-toolbar', className)}>
      <CatalogSearchField
        label={searchLabel}
        value={query}
        onValueChange={onQueryChange}
        placeholder={searchPlaceholder}
        className={cn('c-catalog-mobile-toolbar__search', searchClassName)}
      />
      <div className={cn('c-catalog-mobile-toolbar__filter', filterClassName)}>
        <Sheet>
          <SheetTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn('c-catalog-mobile-toolbar__filter-trigger', filterTriggerClassName)}
            >
              <SlidersHorizontal aria-hidden="true" />
              {filterLabel}
              {activeFilterCount > 0 ? <Badge variant="secondary">{activeFilterCount}</Badge> : null}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" showCloseButton={false} className={sheetClassName}>
            <SheetHeader>
              <SheetTitle>{sheetTitle}</SheetTitle>
              <SheetDescription>{sheetDescription}</SheetDescription>
            </SheetHeader>
            <div className={cn('c-catalog-mobile-toolbar__sheet-body', sheetBodyClassName)}>
              {children}
            </div>
            {footer ? (
              <div className={cn('c-catalog-mobile-toolbar__sheet-footer', sheetFooterClassName)}>
                {footer}
              </div>
            ) : null}
          </SheetContent>
        </Sheet>
      </div>
      {status ? (
        <div className={cn('c-catalog-mobile-toolbar__status', statusClassName)}>
          {status}
        </div>
      ) : null}
    </div>
  );
}
