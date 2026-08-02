import type { CSSProperties } from 'react';
import type { ApplauseQuotaSnapshot } from '@/modules/catalog/applause/client/quota';

type QuotaRingStyle = CSSProperties & {
  '--applause-account-quota-offset': number;
  '--applause-character-quota-offset': number;
};

function quotaOffset(remaining: number, limit: number): number {
  const progress = Math.max(0, Math.min(1, remaining / limit));
  return 100 - progress * 100;
}

export function ApplauseQuotaRing({
  quota,
  className = '',
}: {
  quota: ApplauseQuotaSnapshot;
  className?: string;
}) {
  const character = quota.character;
  const characterRemaining = character?.remaining ?? quota.effectiveRemaining;
  const characterLimit = character?.limit ?? quota.limit;
  const limitingState = quota.limitingDimension === 'character'
    ? character?.state ?? quota.state
    : quota.state;
  const style: QuotaRingStyle = {
    '--applause-account-quota-offset': quotaOffset(quota.remaining, quota.limit),
    '--applause-character-quota-offset': quotaOffset(characterRemaining, characterLimit),
  };

  return (
    <span
      className={['c-applause-quota-ring', className].filter(Boolean).join(' ')}
      data-state={limitingState}
      data-account-state={quota.state}
      data-character-state={character?.state ?? 'unknown'}
      data-account-remaining={quota.remaining}
      data-character-remaining={characterRemaining}
      data-limiting-dimension={quota.limitingDimension}
      data-remaining={quota.effectiveRemaining}
      style={style}
      aria-hidden="true"
    >
      <svg
        className="c-applause-quota-ring__graphic"
        viewBox="0 0 36 36"
        focusable="false"
        aria-hidden="true"
      >
        <circle
          className="c-applause-quota-ring__track c-applause-quota-ring__track--account"
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
        />
        <circle
          className="c-applause-quota-ring__value c-applause-quota-ring__value--account"
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
        />
        <circle
          className="c-applause-quota-ring__track c-applause-quota-ring__track--character"
          cx="18"
          cy="18"
          r="11"
          pathLength="100"
        />
        <circle
          className="c-applause-quota-ring__value c-applause-quota-ring__value--character"
          cx="18"
          cy="18"
          r="11"
          pathLength="100"
        />
      </svg>
      <span className="c-applause-quota-ring__number">{quota.effectiveRemaining}</span>
    </span>
  );
}
