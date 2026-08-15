import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ApplauseQuotaSnapshot } from '../client/quota';
import { ApplauseQuotaRing } from './ApplauseQuotaRing';

function quotaSnapshot(options: {
  accountRemaining: number;
  characterRemaining: number;
  limitingDimension?: 'account' | 'character';
  state?: ApplauseQuotaSnapshot['state'];
}): ApplauseQuotaSnapshot {
  const state = options.state ?? 'authoritative';
  const limitingDimension = options.limitingDimension
    ?? (options.characterRemaining <= options.accountRemaining ? 'character' : 'account');
  return {
    state,
    limit: 200,
    remaining: options.accountRemaining,
    pending: 0,
    inFlight: 0,
    hasLocalAuthority: state !== 'unknown' && state !== 'provisional',
    character: {
      characterId: 2,
      state,
      limit: 80,
      remaining: options.characterRemaining,
      pending: 0,
      inFlight: 0,
      hasLocalAuthority: state !== 'unknown' && state !== 'provisional',
    },
    effectiveRemaining: Math.min(options.accountRemaining, options.characterRemaining),
    limitingDimension,
  };
}

describe('ApplauseQuotaRing', () => {
  it('renders the effective remainder visibly', () => {
    const { container } = render(<ApplauseQuotaRing quota={quotaSnapshot({
      accountRemaining: 173,
      characterRemaining: 42,
    })} />);
    expect(container.querySelector('.c-applause-quota-ring__number')).toHaveTextContent('42');
  });
});
