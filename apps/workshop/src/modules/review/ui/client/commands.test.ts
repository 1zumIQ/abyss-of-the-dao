import { describe, expect, it } from '@jest/globals';

import {
  buildApproveCommand,
  buildFeedbackLocator,
  buildRejectCommand,
  createEmptyFeedbackDraft,
  retryPublicationUiCommandSchema,
} from './commands';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const mutationToken = `review_cas_v1_${'a'.repeat(43)}`;
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';

describe('review UI command projections', () => {
  it('normalizes an optional approval note into the strict V1 command', () => {
    expect(buildApproveCommand({ submissionId, mutationToken, note: '   ' })).toEqual({
      schemaVersion: 1,
      data: {
        submissionId,
        mutationToken,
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
      '文本位置必须完整填写为正整数',
    );
  });

  it('includes all precise findings in one strict rejection command', () => {
    const feedback = {
      ...createEmptyFeedbackDraft('package'),
      message: '请补充摘要',
      pointer: '/summary',
    };
    expect(buildRejectCommand({
      submissionId,
      mutationToken,
      reason: '  内容仍需修改  ',
      feedback: [feedback],
    })).toEqual({
      schemaVersion: 1,
      data: {
        submissionId,
        mutationToken,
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

  it('normalizes additive retry fields and rejects future command versions', () => {
    const command = {
      schemaVersion: 1 as const,
      data: {
        releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a03',
        clientRequestId: '01890d57-02d8-7cc1-98a1-123456789a04',
      },
    };
    expect(retryPublicationUiCommandSchema.parse({
      ...command,
      extension: true,
      data: { ...command.data, extension: true },
    })).toEqual(command);
    expect(retryPublicationUiCommandSchema.safeParse({
      ...command,
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
