import type { CSSProperties } from 'react';
import type { ApplauseQuotaSnapshot } from '@/modules/catalog/applause/client';

type QuotaRingStyle = CSSProperties & {
  '--applause-quota-offset': number;
};

export function ApplauseQuotaRing({
  quota,
  className = '',
}: {
  quota: ApplauseQuotaSnapshot;
  className?: string;
}) {
  const progress = Math.max(0, Math.min(1, quota.remaining / quota.limit));
  const style: QuotaRingStyle = {
    '--applause-quota-offset': 100 - progress * 100,
  };

  return (
    <span
      className={['c-applause-quota-ring', className].filter(Boolean).join(' ')}
      data-state={quota.state}
      data-remaining={quota.remaining}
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
          className="c-applause-quota-ring__track"
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
        />
        <circle
          className="c-applause-quota-ring__value"
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
        />
      </svg>
      <span className="c-applause-quota-ring__number">{quota.remaining}</span>
    </span>
  );
}
