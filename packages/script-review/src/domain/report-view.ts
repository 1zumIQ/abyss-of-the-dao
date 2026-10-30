import {
  SCRIPT_REVIEW_TOOL_STAGES,
  scriptReviewAnalysisStageSchema,
  scriptReviewAttemptSettled,
  type ScriptReviewAnalysisStage,
  type ScriptReviewAttemptStatus,
  type ScriptReviewFailureDataV1,
  type ScriptReviewToolStage,
} from './attempt';
import {
  scriptReviewAgentRouting,
  scriptReviewReportIsComplete,
  scriptReviewStrongestRisk,
  type ScriptReviewAgentRouting,
  type ScriptReviewComment,
  type ScriptReviewReportDataV1,
} from './report';

/** What the page could read of an attempt's formal report. */
export type ScriptReviewReportAvailability =
  | Readonly<{ kind: 'none' }>
  /** A report is recorded, but it could not be read or verified. */
  | Readonly<{ kind: 'unavailable' }>
  | Readonly<{ kind: 'present'; report: ScriptReviewReportDataV1 }>;

/** The attempt facts the report panel shows; never its report's storage descriptor. */
export type ScriptReviewPanelAttempt = Readonly<{
  attemptId: string;
  status: ScriptReviewAttemptStatus;
  failure: ScriptReviewFailureDataV1 | null;
}>;

/** Everything the report panel presents for one submission's analysis. */
export type ScriptReviewPresentationInput = Readonly<{
  /** `null` when no analysis attempt is recorded. */
  attempt: ScriptReviewPanelAttempt | null;
  report: ScriptReviewReportAvailability;
  /** Script entry names by entry ID; the entry ID alone identifies a script without one. */
  scriptNames?: Readonly<Record<string, string>>;
}>;

/** Untrusted text split so hidden characters show as visible markers. */
export type ScriptReviewMarkedText = Readonly<{
  segments: readonly Readonly<{ text: string; hidden: boolean }>[];
  /** Whether any hidden or bidirectional character was marked. */
  flagged: boolean;
}>;

type StageOutcome = ScriptReviewReportDataV1['stages'][ScriptReviewAnalysisStage];

export type ScriptReviewStageRow = Readonly<{
  stage: ScriptReviewAnalysisStage;
  outcome: StageOutcome['outcome'];
  /** The stage's recorded note, English text from the analysis. */
  detail: string | null;
}>;

export type ScriptReviewCommentView = Omit<ScriptReviewComment, 'title' | 'snippet'> & Readonly<{
  /** The comment's position in the report, stable across orderings. */
  index: number;
  title: ScriptReviewMarkedText;
  snippet: ScriptReviewMarkedText;
}>;

type ScriptReviewScriptComments = Readonly<{
  entryId: string;
  name: string | null;
  comments: readonly ScriptReviewCommentView[];
}>;

type ScriptReviewClassificationView = Readonly<{
  questionSetId: string;
  bypassScore: number;
  /** Strongest risk first; each script's risks in descending probability. */
  scripts: readonly Readonly<{
    entryId: string;
    name: string | null;
    risks: readonly Readonly<{ questionId: string; probability: number }>[];
  }>[];
}>;

/** A saved report as the panel presents it. */
export type ScriptReviewReportBody = Readonly<{
  attemptId: string;
  submissionId: string;
  snapshotHash: string;
  /** Every applicable stage finished and the attempt completed; never a claim that the scripts are safe. */
  complete: boolean;
  /** Every stage in dependency order. */
  stages: readonly ScriptReviewStageRow[];
  /** Stages that failed or were not attempted. */
  incompleteStages: readonly ScriptReviewStageRow[];
  agent: ScriptReviewReportDataV1['agent'];
  routing: ScriptReviewAgentRouting | null;
  overallReview: string | null;
  commentCount: number;
  /** Scripts with comments, by entry ID. */
  scripts: readonly ScriptReviewScriptComments[];
  classification: ScriptReviewClassificationView | null;
  configuration: ScriptReviewReportDataV1['configuration'];
}>;

/**
 * The panel's state. A report that contradicts its attempt, or one that was
 * recorded but could not be read, is unavailable rather than shown.
 */
export type ScriptReviewReportView =
  | Readonly<{ state: 'no_attempt' }>
  | Readonly<{ state: 'pending' | 'running'; attemptId: string }>
  | Readonly<{ state: 'completed'; attemptId: string; body: ScriptReviewReportBody }>
  | Readonly<{
      state: 'failed';
      attemptId: string;
      failure: ScriptReviewFailureDataV1;
      /** Partial evidence; `null` when no report was saved. */
      body: ScriptReviewReportBody | null;
    }>
  | Readonly<{ state: 'unavailable'; attemptId: string; failure: ScriptReviewFailureDataV1 | null }>;

// Controls, format characters (bidirectional overrides and isolates, zero-width
// characters, the byte order mark, tag characters), other default-ignorable
// characters (variation selectors, Hangul fillers), line and paragraph
// separators and the Braille blank render as nothing or reorder text, so the
// code a reviewer reads could differ from the code that runs. Tabs, line breaks
// and one emoji presentation selector after an emoji stay.
const HIDDEN_CHARACTER = /(?![\t\n\r])(?!(?<=\p{Extended_Pictographic})[\uFE0E\uFE0F])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu;

/** Splits untrusted text so each hidden character becomes a visible `⟨U+XXXX⟩` marker. */
export function markScriptReviewHiddenCharacters(text: string): ScriptReviewMarkedText {
  const segments: { text: string; hidden: boolean }[] = [];
  let start = 0;
  for (const match of text.matchAll(HIDDEN_CHARACTER)) {
    if (match.index > start) segments.push({ text: text.slice(start, match.index), hidden: false });
    const codePoint = match[0].codePointAt(0) ?? 0;
    segments.push({ text: `⟨U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}⟩`, hidden: true });
    start = match.index + match[0].length;
  }
  if (start < text.length || segments.length === 0) segments.push({ text: text.slice(start), hidden: false });
  return { segments, flagged: segments.some(({ hidden }) => hidden) };
}

const RISK_ORDER = { high: 0, medium: 1, low: 2 } as const satisfies Record<ScriptReviewComment['riskLevel'], number>;

function compareComments(left: ScriptReviewComment, right: ScriptReviewComment): number {
  const leftView = left.view.kind === 'original' ? '' : left.view.derivedViewId;
  const rightView = right.view.kind === 'original' ? '' : right.view.derivedViewId;
  return RISK_ORDER[left.riskLevel] - RISK_ORDER[right.riskLevel]
    || compareText(leftView, rightView)
    || left.location.startLine - right.location.startLine
    || left.location.startColumn - right.location.startColumn;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stageRows(report: ScriptReviewReportDataV1): readonly ScriptReviewStageRow[] {
  return scriptReviewAnalysisStageSchema.options.map((stage) => ({
    stage,
    outcome: report.stages[stage].outcome,
    detail: report.stages[stage].detail ?? null,
  }));
}

function reportBody(
  report: ScriptReviewReportDataV1,
  attemptCompleted: boolean,
  scriptNames: Readonly<Record<string, string>>,
): ScriptReviewReportBody {
  const nameOf = (entryId: string) => scriptNames[entryId] ?? null;
  const stages = stageRows(report);
  // A stable sort keeps the report's order among otherwise equal comments.
  const ordered = report.comments
    .map((comment, index) => ({ comment, index }))
    .sort((left, right) => compareText(left.comment.entryId, right.comment.entryId)
      || compareComments(left.comment, right.comment));
  const scripts: { entryId: string; name: string | null; comments: ScriptReviewCommentView[] }[] = [];
  for (const { comment, index } of ordered) {
    const view: ScriptReviewCommentView = {
      ...comment,
      index,
      title: markScriptReviewHiddenCharacters(comment.title),
      snippet: markScriptReviewHiddenCharacters(comment.snippet),
    };
    const current = scripts.at(-1);
    if (current?.entryId === comment.entryId) current.comments.push(view);
    else scripts.push({ entryId: comment.entryId, name: nameOf(comment.entryId), comments: [view] });
  }
  const { classification } = report;
  return {
    attemptId: report.attemptId,
    submissionId: report.submissionId,
    snapshotHash: report.snapshotHash,
    complete: attemptCompleted && scriptReviewReportIsComplete(report),
    stages,
    incompleteStages: stages.filter(({ outcome }) => outcome === 'failed' || outcome === 'not_attempted'),
    agent: report.agent,
    routing: scriptReviewAgentRouting(report),
    overallReview: report.overallReview,
    commentCount: report.comments.length,
    scripts,
    classification: classification === null ? null : {
      questionSetId: classification.questionSetId,
      bypassScore: classification.bypassScore,
      scripts: classification.scripts
        .map(({ entryId, risks }) => ({
          entryId,
          name: nameOf(entryId),
          risks: [...risks].sort((left, right) => right.probability - left.probability
            || compareText(left.questionId, right.questionId)),
        }))
        .sort((left, right) => scriptReviewStrongestRisk([right]) - scriptReviewStrongestRisk([left])
          || compareText(left.entryId, right.entryId)),
    },
    configuration: report.configuration,
  };
}

/**
 * Derives what the report panel shows from the attempt and its report. The
 * report's own stages decide completeness, a report is shown only for the
 * attempt it was saved for, and pending or running attempts show no report.
 */
export function buildScriptReviewReportView(input: ScriptReviewPresentationInput): ScriptReviewReportView {
  const { attempt, report } = input;
  if (attempt === null) return { state: 'no_attempt' };
  const { attemptId, status, failure } = attempt;
  if (!scriptReviewAttemptSettled(status)) return { state: status, attemptId };
  const saved = report.kind === 'present' && report.report.attemptId === attemptId ? report.report : null;
  const scriptNames = input.scriptNames ?? {};
  if (status === 'completed') {
    return saved === null
      ? { state: 'unavailable', attemptId, failure: null }
      : { state: 'completed', attemptId, body: reportBody(saved, true, scriptNames) };
  }
  if (failure === null || (saved === null && report.kind !== 'none')) {
    return { state: 'unavailable', attemptId, failure };
  }
  return { state: 'failed', attemptId, failure, body: saved === null ? null : reportBody(saved, false, scriptNames) };
}

/** The tool stages a report records as failed, in canonical order; an administrator may bypass them in a retry. */
export function scriptReviewFailedToolStages(report: Pick<ScriptReviewReportDataV1, 'stages'>): ScriptReviewToolStage[] {
  return SCRIPT_REVIEW_TOOL_STAGES.filter((stage) => report.stages[stage].outcome === 'failed');
}
