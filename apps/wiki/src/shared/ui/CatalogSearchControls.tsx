'use client';

import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@daoyuan/ui/cn';
import { Input } from '@daoyuan/ui/input';

type CatalogSearchFieldProps = {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  onSearchIntent?: () => void;
  placeholder: string;
  className?: string;
};

export function CatalogSearchField({
  label,
  value,
  onValueChange,
  onSearchIntent,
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
        onFocus={onSearchIntent}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

export function CatalogSearchProgressStatus({ label }: { label?: string }) {
  return label ? (
    <span className="sr-only" role="status" aria-live="polite">
      {label}
    </span>
  ) : null;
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
