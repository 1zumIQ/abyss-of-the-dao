import { describe, expect, it } from 'vitest';

import {
  reviewDiffAssetLabel,
  reviewDiffAssetSubject,
  reviewDiffChangeTotals,
  reviewDiffRelationRanges,
  reviewDiffScalarText,
} from './display';

describe('bounded diff display', () => {
  it('reads scalars on one line', () => {
    expect(reviewDiffScalarText('a\nb "c"')).toBe('a\\nb \\"c\\"');
    expect(reviewDiffScalarText(null)).toBe('null');
    expect(reviewDiffScalarText(3)).toBe('3');
    expect(reviewDiffScalarText(false)).toBe('false');
  });

  it('marks a relation side without a range as absent', () => {
    expect(reviewDiffRelationRanges({ beforeRange: null, afterRange: '^1.0.0' })).toEqual({ before: '∅', after: '^1.0.0' });
  });

  it('names the asset a change is about', () => {
    const before = { label: '', path: 'assets/old.webp' };
    const after = { label: 'New', path: 'assets/new.webp' };
    expect(reviewDiffAssetLabel(reviewDiffAssetSubject({ kind: 'removed', before }))).toBe('assets/old.webp');
    expect(reviewDiffAssetLabel(reviewDiffAssetSubject({ kind: 'changed', after }))).toBe('New');
  });

  it('splits text file totals into README and styles', () => {
    expect(reviewDiffChangeTotals({
      summary: { packageFieldChanges: 1, relationChanges: 2, entryChanges: 3, assetChanges: 4, textFileChanges: 6 },
      sections: { styleChanges: { totalCount: 5 } },
      readmeChange: { path: 'README.md' },
    })).toEqual({ packageFields: 1, relations: 2, entries: 3, assets: 4, styles: 5, readme: 1, textFiles: 6 });
  });
});
