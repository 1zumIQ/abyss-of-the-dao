import { describe, expect, it } from '@jest/globals';

import { moveByOffset, reorderByIdentity } from './order';

describe('identity-based sortable order', () => {
  const order = ['entry-a', 'entry-b', 'entry-c'] as const;

  it('moves the stable active identity to the stable drop target', () => {
    expect(reorderByIdentity(order, 'entry-c', 'entry-a')).toEqual([
      'entry-c',
      'entry-a',
      'entry-b',
    ]);
  });

  it('keeps arrow-button fallback identity based', () => {
    expect(moveByOffset(order, 'entry-b', 1)).toEqual([
      'entry-a',
      'entry-c',
      'entry-b',
    ]);
  });

  it('reorders deterministically against the full domain when filtering hides an item', () => {
    const fullDomainOrder = ['visible-a', 'hidden', 'visible-b'];

    expect(reorderByIdentity(fullDomainOrder, 'visible-b', 'visible-a')).toEqual([
      'visible-b',
      'visible-a',
      'hidden',
    ]);
  });

  it.each([
    ['same target', 'entry-b', 'entry-b'],
    ['missing active identity', 'missing', 'entry-a'],
    ['missing drop identity', 'entry-a', 'missing'],
  ])('skips %s instead of producing a CAS mutation', (_label, activeId, overId) => {
    expect(reorderByIdentity(order, activeId, overId)).toBeNull();
  });

  it('does not move beyond an order boundary', () => {
    expect(moveByOffset(order, 'entry-a', -1)).toBeNull();
    expect(moveByOffset(order, 'entry-c', 1)).toBeNull();
  });
});
