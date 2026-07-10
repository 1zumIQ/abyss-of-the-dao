'use client';

import { HeartPlus } from 'lucide-react';
import type { CharacterRecord } from '../domain/character';
import { useApplauseCharacter, useApplauseStore } from './ApplauseProvider';

const compactFormatter = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  compactDisplay: 'short',
  maximumFractionDigits: 1,
});
const fullFormatter = new Intl.NumberFormat('zh-CN');

export function formatCompactApplauseCount(value: number): string {
  return value < 10_000 ? String(value) : compactFormatter.format(value);
}

export function formatFullApplauseCount(value: number): string {
  return fullFormatter.format(value);
}

function displayText(snapshot: ReturnType<typeof useApplauseCharacter>, compact: boolean): string {
  if (snapshot.displayTotal !== undefined) {
    return compact
      ? formatCompactApplauseCount(snapshot.displayTotal)
      : formatFullApplauseCount(snapshot.displayTotal);
  }
  if (snapshot.optimisticDelta > 0) return `+${snapshot.optimisticDelta}`;
  if (snapshot.readState === 'failed') return '—';
  return '…';
}

export function ApplauseButton({
  character,
  compact = false,
  className = '',
}: {
  character: Pick<CharacterRecord, 'id' | 'name'>;
  compact?: boolean;
  className?: string;
}) {
  const store = useApplauseStore();
  const snapshot = useApplauseCharacter(character.id);
  const text = displayText(snapshot, compact);
  const exact = snapshot.displayTotal === undefined
    ? text
    : formatFullApplauseCount(snapshot.displayTotal);
  const label = snapshot.displayTotal === undefined
    ? `为 ${character.name} 鼓掌，当前计数${exact}`
    : `为 ${character.name} 鼓掌，当前共 ${exact} 次`;

  return (
    <button
      type="button"
      className={[
        'c-applause-button',
        compact ? 'c-applause-button--compact' : 'c-applause-button--pill',
        className,
      ].filter(Boolean).join(' ')}
      aria-label={label}
      title={label}
      disabled={snapshot.writeDisabled}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        store.applaud(character.id);
      }}
    >
      <HeartPlus aria-hidden="true" />
      <span>{text}</span>
    </button>
  );
}
