import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import {
  reviewDecisionTransportCommandSchemaV1,
  WorkshopReviewProtocolSchemaVersion,
  type ReviewDecisionTransportCommandV1,
} from '@daoyuan/review/domain';
import {
  validationLocatorSchemaV1,
  type ValidationLocatorV1,
} from '@daoyuan/rules/findings';

export type FeedbackLocatorArea = ValidationLocatorV1['area'];

export class ReviewFeedbackInputError extends TypeError {
  readonly code = 'review_feedback_text_range_invalid' as const;

  constructor(options?: ErrorOptions) {
    super('Text positions must be complete positive integers', options);
    this.name = 'ReviewFeedbackInputError';
  }
}

export type FeedbackDraft = Readonly<{
  key: string;
  message: string;
  area: FeedbackLocatorArea;
  targetId: string;
  relation: WorkshopRelationKind;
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
    WorkshopRelationKind,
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
    throw new ReviewFeedbackInputError();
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

/** Commands name the analysis view only when one was shown; pages without one omit the key. */
function optionalAnalysisViewToken(
  analysisViewToken: string | null | undefined,
): Readonly<{ analysisViewToken?: string }> {
  return typeof analysisViewToken === 'string' ? { analysisViewToken } : {};
}

export function buildApproveCommand(input: Readonly<{
  mutationToken: string;
  note: string;
  analysisViewToken?: string | null;
}>): ReviewDecisionTransportCommandV1 {
  const note = input.note.trim();
  return reviewDecisionTransportCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: {
      mutationToken: input.mutationToken,
      ...optionalAnalysisViewToken(input.analysisViewToken),
      action: 'approve',
      note: note === '' ? null : note,
    },
  });
}

export function buildRejectCommand(input: Readonly<{
  mutationToken: string;
  reason: string;
  feedback: readonly FeedbackDraft[];
  analysisViewToken?: string | null;
}>): ReviewDecisionTransportCommandV1 {
  return reviewDecisionTransportCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: {
      mutationToken: input.mutationToken,
      ...optionalAnalysisViewToken(input.analysisViewToken),
      action: 'reject',
      reason: input.reason.trim(),
      feedback: input.feedback.map((item) => ({
        message: item.message.trim(),
        locator: buildFeedbackLocator(item),
        relatedLocators: [],
      })),
    },
  });
}
