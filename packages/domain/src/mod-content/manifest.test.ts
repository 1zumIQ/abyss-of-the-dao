import { describe, expect, it } from 'vitest';

import { replacementOwnerNeedsPin } from './manifest';

const script = (patch: readonly { op: string; path: string; value?: unknown }[]) => ({
  type: 'script' as const,
  patch,
});

describe('replacement owner policy', () => {
  it.each([
    { label: 'root replacement', patch: [{ op: 'replace', path: '' }] },
    { label: 'content replacement', patch: [{ op: 'replace', path: '/content' }] },
  ])('allows a range for a complete $label', ({ patch }) => {
    const entry = script(patch);
    expect(replacementOwnerNeedsPin(entry, '>=5.7.0')).toBe(false);
  });

  it('requires an exact owner for a nested script patch', () => {
    const entry = script([{ op: 'replace', path: '/content/body' }]);
    expect(replacementOwnerNeedsPin(entry, '>=5.7.0')).toBe(true);
    expect(replacementOwnerNeedsPin(entry, '5.7.0')).toBe(false);
  });

  it('does not require an exact owner for non-script entries', () => {
    const entry = { type: 'worldbook' as const, patch: [{ op: 'replace', path: '/worldbook' }] };
    expect(replacementOwnerNeedsPin(entry, '>=5.7.0')).toBe(false);
  });
});
