'use client';

import type { CharacterRecord } from '../domain/character';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseStatsPopover } from './ApplauseStatsPopover';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';

interface CharacterCardApplausePillProps {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  className?: string;
}

/**
 * The card's compact applause control. A ranked character gets one shared
 * capsule surface with the same stats trigger used by the character modal,
 * while all other weekly-ranking states remain a lone heart action until a
 * real rank is available.
 */
export function CharacterCardApplausePill({
  character,
  className = '',
}: CharacterCardApplausePillProps) {
  const rankBadgeVisual = useApplauseRankBadgeVisual(character.id);
  const hasRank = rankBadgeVisual.state === 'ranked';

  return (
    <div
      className={[
        'c-character-card__applause-pill',
        className,
      ].filter(Boolean).join(' ')}
      data-has-rank={hasRank ? 'true' : 'false'}
      data-state={rankBadgeVisual.state}
    >
      {hasRank ? (
        <ApplauseStatsPopover
          character={character}
          className="c-character-card__rank-trigger"
        />
      ) : null}
      <ApplauseButton character={character} size="compact" />
    </div>
  );
}
