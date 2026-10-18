import { z } from 'zod';

import {
  approveSubmissionTransportCommandSchemaV1,
  rejectSubmissionTransportCommandSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
  type ReviewDecisionTransportCommandV1,
} from '@/modules/review/domain';
import {
  releasePublicationIdSchema,
} from '@/modules/publication/domain/release-publication';
import {
  validationLocatorSchemaV1,
  type ValidationLocatorV1,
} from '@/modules/content/domain';

export type FeedbackLocatorArea = ValidationLocatorV1['area'];

export type FeedbackDraft = Readonly<{
  key: string;
  message: string;
  area: FeedbackLocatorArea;
  targetId: string;
  relation: 'dependency' | 'conflict';
  path: string;
  pointer: string;
  startLine: string;
  startColumn: string;
  endLine: string;
  endColumn: string;
}>;

export type ReviewLocatorOptions = Readonly<{
  entries: readonly Readonly<{ id: string; label: string }>[];
  assets: readonly Readonly<{ id: string; label: string }>[];
  styles: readonly string[];
  relations: Readonly<Record<
    'dependency' | 'conflict',
    readonly Readonly<{ id: string; label: string }>[]
  >>;
}>;

export function createEmptyFeedbackDraft(key: string): FeedbackDraft {
  return Object.freeze({
    key,
    message: '',
    area: 'package',
    targetId: '',
    relation: 'dependency',
    path: '',
    pointer: '',
    startLine: '',
    startColumn: '',
    endLine: '',
    endColumn: '',
  });
}

function optionalPointer(pointer: string): Readonly<{ pointer?: string }> {
  const value = pointer.trim();
  return value === '' ? {} : { pointer: value };
}

function optionalTextRange(feedback: FeedbackDraft): Readonly<{
  textRange?: Readonly<{
    start: Readonly<{ line: number; column: number }>;
    end: Readonly<{ line: number; column: number }>;
  }>;
}> {
  const values = [
    feedback.startLine,
    feedback.startColumn,
    feedback.endLine,
    feedback.endColumn,
  ];
  if (values.every((value) => value.trim() === '')) return {};
  if (!values.every((value) => /^[1-9]\d*$/u.test(value.trim()))) {
    throw new TypeError('文本位置必须完整填写为正整数');
  }
  return {
    textRange: {
      start: { line: Number(values[0]), column: Number(values[1]) },
      end: { line: Number(values[2]), column: Number(values[3]) },
    },
  };
}

export function buildFeedbackLocator(feedback: FeedbackDraft): ValidationLocatorV1 {
  const targetId = feedback.targetId.trim();
  const path = feedback.path.trim();
  let locator: unknown;

  switch (feedback.area) {
    case 'package':
    case 'version':
      locator = {
        area: feedback.area,
        target: { kind: 'package' },
        ...optionalPointer(feedback.pointer),
      };
      break;
    case 'relations':
      locator = {
        area: 'relations',
        target: {
          kind: 'relation',
          relation: feedback.relation,
          targetId,
        },
        ...optionalPointer(feedback.pointer),
      };
      break;
    case 'entries':
      locator = {
        area: 'entries',
        target: { kind: 'entry', entryId: targetId },
        ...optionalPointer(feedback.pointer),
        ...optionalTextRange(feedback),
      };
      break;
    case 'assets':
      locator = {
        area: 'assets',
        target: { kind: 'asset', assetId: targetId },
        ...optionalPointer(feedback.pointer),
      };
      break;
    case 'styles':
      locator = {
        area: 'styles',
        target: { kind: 'file', path },
        ...optionalTextRange(feedback),
      };
      break;
    case 'readme':
      locator = {
        area: 'readme',
        target: { kind: 'file', path: 'README.md' },
        ...optionalTextRange(feedback),
      };
      break;
  }

  return validationLocatorSchemaV1.parse(locator);
}

export function buildApproveCommand(input: Readonly<{
  submissionId: string;
  mutationToken: string;
  note: string;
}>): ReviewDecisionTransportCommandV1 {
  const note = input.note.trim();
  return approveSubmissionTransportCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: {
      submissionId: input.submissionId,
      mutationToken: input.mutationToken,
      note: note === '' ? null : note,
    },
  });
}

export function buildRejectCommand(input: Readonly<{
  submissionId: string;
  mutationToken: string;
  reason: string;
  feedback: readonly FeedbackDraft[];
}>): ReviewDecisionTransportCommandV1 {
  return rejectSubmissionTransportCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: {
      submissionId: input.submissionId,
      mutationToken: input.mutationToken,
      reason: input.reason.trim(),
      feedback: input.feedback.map((item) => ({
        message: item.message.trim(),
        locator: buildFeedbackLocator(item),
        relatedLocators: [],
      })),
    },
  });
}

export const retryPublicationUiCommandSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    releasePublicationId: releasePublicationIdSchema,
    clientRequestId: z.uuidv7(),
  }),
});
