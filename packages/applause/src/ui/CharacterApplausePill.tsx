'use client';

import type { Ref } from 'react';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseStatsPopover } from './ApplauseStatsPopover';
import { useApplauseRankBadgeVisual } from './useApplauseRankBadgeVisual';

type CharacterApplausePillVariant = 'card' | 'modal';

export interface CharacterApplausePillProps {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  className?: string;
  variant?: CharacterApplausePillVariant;
  triggerRef?: Ref<HTMLButtonElement>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onBeforeOpen?: () => void;
}

/**
 * Shared applause and weekly-rank capsule. Variants own placement and sizing,
 * while the interaction and rank presentation stay identical across surfaces.
 */
export function CharacterApplausePill({
  character,
  className = '',
  variant = 'card',
  triggerRef,
  open,
  onOpenChange,
  onBeforeOpen,
}: CharacterApplausePillProps) {
  const rankBadgeVisual = useApplauseRankBadgeVisual(character.id);
  const hasRank = rankBadgeVisual.state === 'ranked';

  return (
    <div
      className={[
        'c-character-card__applause-pill',
        variant === 'modal' && 'c-character-applause-pill--modal',
        className,
      ].filter(Boolean).join(' ')}
      data-has-rank={hasRank ? 'true' : 'false'}
      data-state={rankBadgeVisual.state}
    >
      {hasRank ? (
        <ApplauseStatsPopover
          character={character}
          className="c-character-card__rank-trigger"
          badgeSize={variant === 'modal' ? '1.875rem' : '1.375rem'}
          triggerRef={triggerRef}
          open={open}
          onOpenChange={onOpenChange}
          onBeforeOpen={onBeforeOpen}
        />
      ) : null}
      <ApplauseButton character={character} size="compact" />
    </div>
  );
}
