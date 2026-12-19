import { describe, expect, it } from 'vitest';

import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import {
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';
import {
  projectValidationSnapshotToSubmissionContent,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';

import { resolveReviewFeedbackLocator } from './feedback-locator';
import {
  createReviewTestDraft,
  createReviewTestSnapshot,
  reviewPrivateAssetSource,
  reviewTestIds,
} from './__fixtures__/review';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => createStoredSubmissionContent(content).content;

function contentFixture(): StoredSubmissionContentData {
  const assetSource = reviewPrivateAssetSource();
  const draft = materializedAuthoringDraftDataSchema.parse({
    ...createReviewTestDraft(),
    conflicts: { 'dlc:daoyuan.rain': '^1.0.0' },
    readme: 'Snow\nfield',
    styles: { 'assets/theme.css': 'body {\n  color: white;\n}' },
    ordering: {
      ...createReviewTestDraft().ordering,
      styleOrder: ['assets/theme.css'],
    },
    assets: {
      [reviewTestIds.assetId]: {
        label: 'Snow',
        path: 'assets/snow.webp',
        blobId: assetSource.blobId,
        source: {
          kind: 'draft_private',
          privateObjectId: reviewTestIds.privateObjectId,
          blobId: assetSource.blobId,
        },
      },
    },
  });
  const projection = projectValidationSnapshotToSubmissionContent(
    createReviewTestSnapshot({
      draft,
      assetSources: { [reviewTestIds.assetId]: assetSource },
    }),
  );
  if (!projection.success) throw new Error('Expected a valid submission fixture');
  return storedReviewContent(projection.data);
}

function locator(value: unknown) {
  return validationLocatorSchemaV1.parse(value);
}

describe('review feedback locator resolution', () => {
  const content = contentFixture();

  it.each([
    ['authoring package identity field', {
      area: 'package', target: { kind: 'package' }, pointer: '/displayName',
    }],
    ['package field', {
      area: 'package', target: { kind: 'package' }, pointer: '/dependencies/daoyuan.core',
    }],
    ['version field', {
      area: 'version', target: { kind: 'package' }, pointer: '/version',
    }],
    ['dependency', {
      area: 'relations',
      target: { kind: 'relation', relation: 'dependency', targetId: 'daoyuan.core' },
    }],
    ['conflict', {
      area: 'relations',
      target: { kind: 'relation', relation: 'conflict', targetId: 'dlc:daoyuan.rain' },
    }],
    ['entry field and range', {
      area: 'entries',
      target: { kind: 'entry', entryId: reviewTestIds.entryId },
      pointer: '/content/worldbook/content',
      textRange: { start: { line: 1, column: 1 }, end: { line: 1, column: 23 } },
    }],
    ['asset field', {
      area: 'assets',
      target: { kind: 'asset', assetId: reviewTestIds.assetId },
      pointer: '/path',
    }],
    ['style range', {
      area: 'styles',
      target: { kind: 'file', path: 'assets/theme.css' },
      textRange: { start: { line: 2, column: 3 }, end: { line: 2, column: 8 } },
    }],
    ['README range', {
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
      textRange: { start: { line: 2, column: 1 }, end: { line: 2, column: 6 } },
    }],
  ])('resolves an existing %s', (_name, value) => {
    expect(resolveReviewFeedbackLocator(content, locator(value))).toEqual({ ok: true });
  });

  it.each([
    ['missing relation', {
      area: 'relations',
      target: { kind: 'relation', relation: 'dependency', targetId: 'dlc:daoyuan.missing' },
    }, 'target_not_found'],
    ['missing entry', {
      area: 'entries',
      target: { kind: 'entry', entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aa1' },
    }, 'target_not_found'],
    ['missing asset', {
      area: 'assets',
      target: { kind: 'asset', assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789aa2' },
    }, 'target_not_found'],
    ['missing style', {
      area: 'styles', target: { kind: 'file', path: 'assets/missing.css' },
    }, 'target_not_found'],
    ['missing pointer', {
      area: 'package', target: { kind: 'package' }, pointer: '/ordering/missing',
    }, 'pointer_not_found'],
    ['submission-only nested package pointer', {
      area: 'package', target: { kind: 'package' }, pointer: '/package/displayName',
    }, 'pointer_not_found'],
    ['array pointer with a leading zero', {
      area: 'package', target: { kind: 'package' }, pointer: '/ordering/worldbookOrder/00',
    }, 'pointer_not_found'],
    ['array pointer outside the array', {
      area: 'package', target: { kind: 'package' }, pointer: '/ordering/worldbookOrder/1',
    }, 'pointer_not_found'],
    ['range on a structured entry', {
      area: 'entries',
      target: { kind: 'entry', entryId: reviewTestIds.entryId },
      textRange: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
    }, 'text_target_required'],
    ['line outside the text', {
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
      textRange: { start: { line: 3, column: 1 }, end: { line: 3, column: 1 } },
    }, 'text_range_out_of_bounds'],
    ['column outside the text', {
      area: 'styles',
      target: { kind: 'file', path: 'assets/theme.css' },
      textRange: { start: { line: 1, column: 8 }, end: { line: 1, column: 9 } },
    }, 'text_range_out_of_bounds'],
  ])('rejects a %s', (_name, value, reason) => {
    expect(resolveReviewFeedbackLocator(content, locator(value))).toEqual({
      ok: false,
      reason,
    });
  });

  it('rejects a README locator when the submission has no README', () => {
    const projection = projectValidationSnapshotToSubmissionContent(createReviewTestSnapshot());
    if (!projection.success) throw new Error('Expected a valid submission fixture');
    expect(resolveReviewFeedbackLocator(storedReviewContent(projection.data), locator({
      area: 'readme',
      target: { kind: 'file', path: 'README.md' },
    }))).toEqual({ ok: false, reason: 'target_not_found' });
  });
});
