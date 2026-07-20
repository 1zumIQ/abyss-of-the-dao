import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  it('scales dash geometry together with the SVG path', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/modules/catalog/applause/ui/applause.css'), 'utf8');
    expect(css).not.toMatch(/vector-effect:\s*non-scaling-stroke/);
  });

  it('renders concentric account and character rings with the effective remainder', () => {
    const { container } = render(<ApplauseQuotaRing quota={quotaSnapshot({
      accountRemaining: 173,
      characterRemaining: 42,
    })} />);
    const ring = container.querySelector('.c-applause-quota-ring');
    expect(ring).toHaveAttribute('data-account-remaining', '173');
    expect(ring).toHaveAttribute('data-character-remaining', '42');
    expect(ring).toHaveAttribute('data-limiting-dimension', 'character');
    expect(ring).toHaveAttribute('data-remaining', '42');
    expect(ring?.querySelector('.c-applause-quota-ring__number')).toHaveTextContent('42');
    expect(ring?.querySelectorAll('circle')).toHaveLength(4);
  });

  it('projects both dimensions independently into the SVG arcs', () => {
    const { container } = render(<ApplauseQuotaRing quota={quotaSnapshot({
      accountRemaining: 50,
      characterRemaining: 60,
      limitingDimension: 'account',
    })} />);
    expect(container.querySelector('.c-applause-quota-ring')).toHaveStyle({
      '--applause-account-quota-offset': '75',
      '--applause-character-quota-offset': '25',
    });
  });

  it('prefers the character ring when both dimensions tie', () => {
    const { container } = render(<ApplauseQuotaRing quota={quotaSnapshot({
      accountRemaining: 20,
      characterRemaining: 20,
    })} />);
    expect(container.querySelector('.c-applause-quota-ring'))
      .toHaveAttribute('data-limiting-dimension', 'character');
  });
});
