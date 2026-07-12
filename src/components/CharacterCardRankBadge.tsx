'use client';

import { useApplauseCharacter } from './ApplauseProvider';
import { ApplauseRankBadge, applauseRankBadgeLabel } from './ApplauseRankBadge';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';

interface CharacterCardRankBadgeProps {
  characterId: number;
  className?: string;
}

/**
 * Card-specific rank presentation. It owns the non-interactive rank surface
 * so the badge can be scaled and positioned independently of the applause
 * button's hit target.
 */
export function CharacterCardRankBadge({
  characterId,
  className = '',
}: CharacterCardRankBadgeProps) {
  const snapshot = useApplauseCharacter(characterId);
  const visual = useApplauseRankBadgeVisual(characterId, snapshot.weekId);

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
