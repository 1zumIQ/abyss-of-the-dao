'use client';

import type { Route } from 'next';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';

type DetailNeighbour = Readonly<{ name: string; href: string }>;

/** The bar under a detail page that steps to the entries beside it; none when the entry stands alone. */
export function DetailBottomNavigation({
  label,
  previousLabel,
  nextLabel,
  noneLabel,
  previous,
  next,
}: Readonly<{
  label: string;
  previousLabel: string;
  nextLabel: string;
  noneLabel: string;
  previous: DetailNeighbour | null;
  next: DetailNeighbour | null;
}>) {
  if (!previous && !next) return null;
  return (
    <div className="c-character-detail__bottom-nav" role="navigation" aria-label={label}>
      <DetailBottomNavigationStep direction="prev" label={previousLabel} noneLabel={noneLabel} target={previous} />
      <DetailBottomNavigationStep direction="next" label={nextLabel} noneLabel={noneLabel} target={next} />
    </div>
  );
}

function DetailBottomNavigationStep({
  direction,
  label,
  noneLabel,
  target,
}: Readonly<{ direction: 'prev' | 'next'; label: string; noneLabel: string; target: DetailNeighbour | null }>) {
  if (!target) {
    return (
      <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
        <span className="c-character-detail__bottom-nav-label">{label}</span>
        <span className="c-character-detail__bottom-nav-name">{noneLabel}</span>
      </div>
    );
  }
  return (
    <IntentPrefetchLink
      href={target.href as Route}
      prefetchMode="full"
      className={`c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--${direction}`}
    >
      <span className="c-character-detail__bottom-nav-label">{label}</span>
      <span className="c-character-detail__bottom-nav-name">{target.name}</span>
    </IntentPrefetchLink>
  );
}
