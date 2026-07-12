import { LoadingSkeleton } from './LoadingSkeleton';

interface CharacterCardSkeletonProps {
  index?: number;
}

export function CharacterCardSkeleton({ index = 0 }: CharacterCardSkeletonProps) {
  return (
    <article className="c-character-card c-character-card--loading" aria-hidden="true">
      <div className="c-character-card__open-btn">
        <LoadingSkeleton className="c-character-card__image-skeleton" />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <LoadingSkeleton className="c-loading-skeleton--card-title" />
              <LoadingSkeleton className="c-loading-skeleton--gender" />
            </div>
            <LoadingSkeleton className="c-loading-skeleton--affiliation" />
          </div>
          <div className="c-gallery-loading__summary-lines">
            <LoadingSkeleton className="c-loading-skeleton--line" />
            <LoadingSkeleton
              className={index % 3 === 0
                ? 'c-loading-skeleton--line c-loading-skeleton--line-short'
                : 'c-loading-skeleton--line c-loading-skeleton--line-medium'}
            />
          </div>
          <div className="c-character-card__badges">
            <LoadingSkeleton className="c-loading-skeleton--badge" />
            <LoadingSkeleton className="c-loading-skeleton--badge c-loading-skeleton--badge-short" />
          </div>
        </div>
      </div>
      <div className="c-character-card__applause-actions">
        <LoadingSkeleton className="c-loading-skeleton--card-rank" />
        <LoadingSkeleton className="c-loading-skeleton--card-applause" />
      </div>
      <LoadingSkeleton className="c-loading-skeleton--favorite-bookmark" />
    </article>
  );
}
