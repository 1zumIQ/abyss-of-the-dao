import { describe, expect, it } from 'vitest';

import type { ValidationLocatorV1 } from '@/modules/content/domain';

import { reviewLocatorLabel, reviewLocatorTargetId } from './locator';

describe('review display locators', () => {
  it.each<readonly [ValidationLocatorV1, string, readonly string[]]>([
    [
      { area: 'package', target: { kind: 'package' }, pointer: '/displayName' },
      'review-package',
      ['/displayName'],
    ],
    [
      {
        area: 'relations',
        target: {
          kind: 'relation',
          relation: 'dependency',
          targetId: 'dlc:daoyuan.core',
        },
      },
      'review-relation-dependency-dlc:daoyuan.core',
      ['dlc:daoyuan.core'],
    ],
    [
      {
        area: 'entries',
        target: {
          kind: 'entry',
          entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a01',
        },
        pointer: '/content',
        textRange: {
          start: { line: 2, column: 3 },
          end: { line: 4, column: 5 },
        },
      },
      'review-entry-entry_01890d57-02d8-7cc1-98a1-123456789a01',
      ['entry_01890d57-02d8-7cc1-98a1-123456789a01', '/content', '2:3', '4:5'],
    ],
    [
      {
        area: 'styles',
        target: { kind: 'file', path: 'assets/theme.css' },
        textRange: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: 8 },
        },
      },
      'review-file-assets/theme.css',
      ['assets/theme.css', '1:1', '1:8'],
    ],
  ])('projects %j to its stable content anchor and readable location', (locator, targetId, fragments) => {
    expect(reviewLocatorTargetId(locator)).toBe(targetId);
    for (const fragment of fragments) expect(reviewLocatorLabel(locator)).toContain(fragment);
  });
});
