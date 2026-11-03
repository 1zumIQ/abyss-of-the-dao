import { describe, expect, it } from 'vitest';

import {
  buildApproveCommand,
  buildFeedbackLocator,
  buildRejectCommand,
  createEmptyFeedbackDraft,
  ReviewFeedbackInputError,
} from './commands';

const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';

describe('review UI command projections', () => {
  it('normalizes an optional approval note into the strict V1 command', () => {
    expect(buildApproveCommand({ mutationToken, note: '   ' })).toEqual({
      schemaVersion: 1,
      data: {
        mutationToken,
        action: 'approve',
        note: null,
      },
    });
  });

  it('builds precise entry feedback with a pointer and text range', () => {
    const feedback = {
      ...createEmptyFeedbackDraft('entry'),
      area: 'entries' as const,
      targetId: entryId,
      pointer: '/content/findRegex',
      startLine: '3',
      startColumn: '2',
      endLine: '4',
      endColumn: '8',
    };

    expect(buildFeedbackLocator(feedback)).toEqual({
      area: 'entries',
      target: { kind: 'entry', entryId },
      pointer: '/content/findRegex',
      textRange: {
        start: { line: 3, column: 2 },
        end: { line: 4, column: 8 },
      },
    });
  });

  it('rejects partial text coordinates instead of silently widening a locator', () => {
    const feedback = {
      ...createEmptyFeedbackDraft('readme'),
      area: 'readme' as const,
      startLine: '3',
    };
    expect(() => buildFeedbackLocator(feedback)).toThrow(
      "Text positions must be complete positive integers",
    );
    expect(() => buildFeedbackLocator(feedback)).toThrow(ReviewFeedbackInputError);
  });

  it('includes all precise findings in one strict rejection command', () => {
    const feedback = {
      ...createEmptyFeedbackDraft('package'),
      message: '请补充摘要',
      pointer: '/summary',
    };
    expect(buildRejectCommand({
      mutationToken,
      reason: '  内容仍需修改  ',
      feedback: [feedback],
    })).toEqual({
      schemaVersion: 1,
      data: {
        mutationToken,
        action: 'reject',
        reason: '内容仍需修改',
        feedback: [{
          message: '请补充摘要',
          locator: {
            area: 'package',
            target: { kind: 'package' },
            pointer: '/summary',
          },
          relatedLocators: [],
        }],
      },
    });
  });

  it('names the shown analysis view only when there is one', () => {
    const analysisViewToken = 'opaque_analysis-view_1';
    const approve = buildApproveCommand({ mutationToken, note: '', analysisViewToken: null });
    expect(approve.data).not.toHaveProperty('analysisViewToken');
    expect(buildApproveCommand({ mutationToken, note: '', analysisViewToken }).data)
      .toEqual({ ...approve.data, analysisViewToken });

    const reject = buildRejectCommand({ mutationToken, reason: 'Revise', feedback: [], analysisViewToken: null });
    expect(reject.data).not.toHaveProperty('analysisViewToken');
    expect(buildRejectCommand({ mutationToken, reason: 'Revise', feedback: [], analysisViewToken }).data)
      .toEqual({ ...reject.data, analysisViewToken });
    expect(buildRejectCommand({ mutationToken, reason: 'Revise', feedback: [] }).data)
      .not.toHaveProperty('analysisViewToken');
  });

  it.each(['', 'has space', 'view/token', 'x'.repeat(257)])(
    'rejects the malformed analysis view token %j instead of sending it',
    (analysisViewToken) => {
      expect(() => buildApproveCommand({ mutationToken, note: '', analysisViewToken })).toThrow();
      expect(() => buildRejectCommand({ mutationToken, reason: 'Revise', feedback: [], analysisViewToken }))
        .toThrow();
    },
  );
});
