'use client';

import type { ReactNode } from 'react';
import { cn } from '@daoyuan/ui/cn';

type CatalogResultsStateProps = {
  as?: 'div' | 'section';
  titleId: string;
  title: ReactNode;
  description: string;
  className?: string;
  role?: 'alert' | 'status';
  ariaLive?: 'assertive' | 'polite';
  icon?: ReactNode;
  action?: ReactNode;
};

export function CatalogResultsState({
  as: Root = 'div',
  titleId,
  title,
  description,
  className,
  role,
  ariaLive,
  icon,
  action,
}: CatalogResultsStateProps) {
  return (
    <Root
      className={cn('c-catalog-results-state', className)}
      role={role}
      aria-live={ariaLive}
      aria-labelledby={titleId}
    >
      {icon ? (
        <span className="c-catalog-results-state__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <div className="c-catalog-results-state__copy">
        <h2 id={titleId}>{title}</h2>
        <p>{description}</p>
      </div>
      {action}
    </Root>
  );
}
