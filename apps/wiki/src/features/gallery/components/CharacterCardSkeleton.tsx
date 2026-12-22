import type { CSSProperties } from 'react';

import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';

interface CharacterCardSkeletonProps {
  index?: number;
  /** Where the card stands in its grid's entrance, when it plays one. */
  revealDelay?: string;
}

export function CharacterCardSkeleton({ index = 0, revealDelay }: CharacterCardSkeletonProps) {
  return (
    <article
      className="c-character-card c-character-card--loading"
      style={revealDelay ? { '--reveal-delay': revealDelay } as CSSProperties : undefined}
      data-testid="card-skeleton"
      aria-hidden="true"
    >
      <div className="c-character-card__open-btn">
        <LoadingSkeleton className="c-character-card__image-skeleton" />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <LoadingSkeleton className="c-skeleton--card-title" />
              <LoadingSkeleton className="c-skeleton--gender" />
            </div>
            <LoadingSkeleton className="c-skeleton--affiliation" />
          </div>
          <div className="c-gallery-loading__summary-lines">
            <LoadingSkeleton className="c-skeleton--line" />
            <LoadingSkeleton
              className={index % 3 === 0
                ? 'c-skeleton--line c-skeleton--line-short'
                : 'c-skeleton--line c-skeleton--line-medium'}
            />
          </div>
          <div className="c-character-card__badges">
            <LoadingSkeleton className="c-skeleton--badge" />
            <LoadingSkeleton className="c-skeleton--badge c-skeleton--badge-short" />
          </div>
        </div>
      </div>
      <div className="c-character-card__applause-pill" data-has-rank="false">
        <LoadingSkeleton className="c-skeleton--card-applause" />
      </div>
      <LoadingSkeleton className="c-skeleton--favorite-bookmark" />
    </article>
  );
}
