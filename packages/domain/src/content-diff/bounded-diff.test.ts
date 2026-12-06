import { createDymodTestPackage } from '@daoyuan/domain/mod-content/testing/fixtures';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS,
  projectReviewDiffDataTransport,
  reviewDiffDataTransportSchemaV2,
} from './bounded-diff';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a01';

const emptyDiff = {
  isInitialRelease: true,
  baselinePackage: null,
  currentPackage: createDymodTestPackage(),
  packageChanges: [],
  relationChanges: [],
  entryChanges: [],
  assetChanges: [],
  readmeChange: null,
  styleChanges: [],
  summary: { packageFieldChanges: 0, relationChanges: 0, entryChanges: 0, assetChanges: 0, textFileChanges: 0 },
};

describe('bounded review diff transport', () => {
  it('preserves visible before/after/deleted metadata while bounding every collection', () => {
    const entryChanges = [
      {
        kind: 'removed' as const,
        entryId,
        beforeIndex: 0,
        before: {
          entryId,
          type: 'worldbook' as const,
          content: { privateBody: 'DELETED_BODY_SENTINEL' },
        },
      },
      ...Array.from(
        { length: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges },
        () => ({
          kind: 'added' as const,
          entryId,
          afterIndex: 1,
          after: {
            entryId,
            type: 'worldbook' as const,
            content: { privateBody: 'ADDED_BODY_SENTINEL' },
          },
        }),
      ),
    ];
    const transport = projectReviewDiffDataTransport({
      ...emptyDiff,
      packageChanges: [{
        kind: 'changed',
        pointer: '/displayName',
        before: 'Old snow',
        after: 'Snow',
      }],
      entryChanges,
      summary: { ...emptyDiff.summary, packageFieldChanges: 1, entryChanges: entryChanges.length },
    });

    expect(reviewDiffDataTransportSchemaV2.parse(transport)).toEqual(transport);
    expect(transport.contentVersion).toBe(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
    expect(transport.packageChanges).toEqual([{
      kind: 'changed',
      pointer: '/displayName',
      before: 'Old snow',
      after: 'Snow',
    }]);
    expect(transport.entryChanges).toHaveLength(
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges,
    );
    expect(transport.entryChanges[0]).toEqual({
      kind: 'removed',
      entryId,
      beforeType: 'worldbook',
      beforeIndex: 0,
    });
    expect(transport.sections.entryChanges).toEqual({
      totalCount: entryChanges.length,
      visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges,
      truncated: true,
    });
    expect(JSON.stringify(transport)).not.toContain('BODY_SENTINEL');
  });

  it('omits oversized scalar values instead of truncating them into false content', () => {
    const oversized = '界'.repeat(
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.metadataValueBytes,
    );
    const transport = projectReviewDiffDataTransport({
      ...emptyDiff,
      packageChanges: [{
        kind: 'added',
        pointer: '/summary',
        after: oversized,
      }],
      summary: { ...emptyDiff.summary, packageFieldChanges: 1 },
    });

    expect(transport.packageChanges).toEqual([]);
    expect(transport.sections.packageChanges).toEqual({
      totalCount: 1,
      visibleCount: 0,
      truncated: true,
    });
  });

  it('keeps entry field paths while omitting scalar and complex bodies', () => {
    const transport = projectReviewDiffDataTransport({
      ...emptyDiff,
      entryChanges: [{
        kind: 'changed',
        entryId,
        beforeType: 'worldbook',
        afterType: 'worldbook',
        beforeIndex: 0,
        afterIndex: 0,
        moved: false,
        fields: [{
          kind: 'changed',
          pointer: '/content/title',
          before: 'Old title',
          after: 'New title',
        }, {
          kind: 'removed',
          pointer: '/content/privateBody',
          before: { privateBody: 'DELETED_BODY_SENTINEL' },
        }],
      }],
      summary: { ...emptyDiff.summary, entryChanges: 1 },
    });

    expect(transport.entryChanges).toEqual([{
      kind: 'changed',
      entryId,
      beforeType: 'worldbook',
      afterType: 'worldbook',
      beforeIndex: 0,
      afterIndex: 0,
      moved: false,
      fieldChangeCount: 2,
      fieldChanges: [{
        kind: 'changed',
        pointer: '/content/title',
      }, {
        kind: 'removed',
        pointer: '/content/privateBody',
      }],
      fieldChangesTruncated: false,
    }]);
    expect(JSON.stringify(transport)).not.toContain('Old title');
    expect(JSON.stringify(transport)).not.toContain('New title');
    expect(JSON.stringify(transport)).not.toContain('DELETED_BODY_SENTINEL');
  });
});
