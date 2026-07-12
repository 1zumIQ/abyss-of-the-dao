'use client';

import type { CharacterRecord } from '../domain/character';
import { ApplauseButton } from './ApplauseButton';
import { useApplauseCharacter } from './ApplauseProvider';
import { CharacterCardRankBadge } from './CharacterCardRankBadge';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';

interface CharacterCardApplausePillProps {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  className?: string;
}

/**
 * The card's compact applause control. A ranked character gets one shared
 * capsule surface, while all other weekly-ranking states remain a lone heart
 * action until a real rank is available.
 */
export function CharacterCardApplausePill({
  character,
  className = '',
}: CharacterCardApplausePillProps) {
  const snapshot = useApplauseCharacter(character.id);
  const rankBadgeVisual = useApplauseRankBadgeVisual(character.id, snapshot.weekId);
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
      {hasRank ? <CharacterCardRankBadge visual={rankBadgeVisual} /> : null}
      <ApplauseButton character={character} size="compact" />
    </div>
  );
}
