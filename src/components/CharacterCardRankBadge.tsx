import {
  ApplauseRankBadge,
  applauseRankBadgeLabel,
  type ApplauseRankBadgeVisual,
} from './ApplauseRankBadge';

interface CharacterCardRankBadgeProps {
  visual: Extract<ApplauseRankBadgeVisual, { state: 'ranked' }>;
  className?: string;
}

/**
 * Card-specific rank presentation. Data ownership stays with its parent so
 * this visual surface can be reused inside compact card controls without
 * creating a second ranking subscription.
 */
export function CharacterCardRankBadge({
  visual,
  className = '',
}: CharacterCardRankBadgeProps) {
  return (
    <span
      className={[
        'c-character-card__rank-badge',
        className,
      ].filter(Boolean).join(' ')}
      data-state={visual.state}
      role="img"
      aria-label={applauseRankBadgeLabel(visual)}
    >
      <ApplauseRankBadge visual={visual} />
    </span>
  );
}
