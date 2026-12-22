// @vitest-environment jsdom

import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useRevealPhase } from './reveal';

afterEach(() => {
  document.documentElement.removeAttribute('data-app-entrance');
});

const reveal = () => renderHook(({ pending }) => useRevealPhase(pending), { initialProps: { pending: true } });

describe('useRevealPhase', () => {
  it('reveals content that becomes ready in a page already on screen', () => {
    const view = reveal();
    expect(view.result.current).toBe('pending');
    view.rerender({ pending: false });
    expect(view.result.current).toBe('revealing');
  });

  it('leaves the motion to the site entrance on a document load', () => {
    document.documentElement.setAttribute('data-app-entrance', 'pending');
    const view = reveal();
    view.rerender({ pending: false });
    // A reveal that outlived the entrance would play the cards in a second time.
    expect(view.result.current).toBe('settled');
  });
});
