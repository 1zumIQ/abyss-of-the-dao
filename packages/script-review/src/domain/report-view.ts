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
  /** The snippet as stored, which a script's text must match to give it context. */
  storedSnippet: string;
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

type ScriptReviewRiskLevel = ScriptReviewComment['riskLevel'];

/** One numbered line of a script's code as the report shows it. */
export type ScriptReviewCodeLine = Readonly<{
  /** The line's number in the viewed text. */
  number: number;
  text: ScriptReviewMarkedText;
  /** The strongest risk among the comments citing this line; `null` for surrounding code. */
  risk: ScriptReviewRiskLevel | null;
}>;

/** Consecutive lines of code, then the comments anchored under the last of them. */
export type ScriptReviewCodeSegment = Readonly<{
  lines: readonly ScriptReviewCodeLine[];
  comments: readonly ScriptReviewCommentView[];
}>;

/** A run of consecutive code holding one or more comments. */
export type ScriptReviewCodeHunk = Readonly<{
  /** Submitted lines left out since the previous hunk. */
  skippedBefore: number;
  /** Whether the lines are the submitted text rather than a comment's stored excerpt. */
  inContext: boolean;
  segments: readonly ScriptReviewCodeSegment[];
}>;

const RISK_ORDER = { high: 0, medium: 1, low: 2 } as const satisfies Record<ScriptReviewRiskLevel, number>;

/** Lines shown on each side of the cited code. */
const CONTEXT_LINES = 5;
/** Keeps a very long citation from burying its surroundings. */
const MAX_SHOWN_LINES = 60;
/** A minified line stays readable, cut around the cited column. */
const MAX_LINE_LENGTH = 1_000;
const CLIP_MARK = '…';

function clipLine(line: string, keepFrom: number): string {
  if (line.length <= MAX_LINE_LENGTH) return line;
  let start = Math.max(0, Math.min(keepFrom - 40, line.length - MAX_LINE_LENGTH));
  let end = start + MAX_LINE_LENGTH;
  // A cut never splits a character.
  if (/[\uDC00-\uDFFF]/u.test(line.charAt(start))) start += 1;
  if (/[\uDC00-\uDFFF]/u.test(line.charAt(end))) end -= 1;
  return `${start > 0 ? CLIP_MARK : ''}${line.slice(start, end)}${end < line.length ? CLIP_MARK : ''}`;
}

/** The text a location covers, from `\n`-counted lines and 1-based exclusive-end columns. */
function citedText(lines: readonly string[], location: ScriptReviewComment['location']): string | null {
  const { startLine, startColumn, endLine, endColumn } = location;
  if (lines[startLine - 1] === undefined || lines[endLine - 1] === undefined) return null;
  if (startLine === endLine) return lines[startLine - 1]!.slice(startColumn - 1, endColumn - 1);
  return [
    lines[startLine - 1]!.slice(startColumn - 1),
    ...lines.slice(startLine, endLine - 1),
    lines[endLine - 1]!.slice(0, endColumn - 1),
  ].join('\n');
}

/**
 * Whether the text is what the comment was reported against. A stored snippet
 * is the cited text, possibly shortened with a final ellipsis.
 */
function sourceMatchesComment(lines: readonly string[], comment: ScriptReviewCommentView): boolean {
  const cited = citedText(lines, comment.location);
  if (cited === null) return false;
  const stored = comment.storedSnippet;
  return stored === cited || (stored.endsWith(CLIP_MARK) && cited.startsWith(stored.slice(0, -CLIP_MARK.length)));
}

type CommentPlacement = Readonly<{
  comment: ScriptReviewCommentView;
  /** The last line the comment cites. */
  lastCited: number;
}>;

/** Lines of the submitted text the placed comments share; a clipped line's window serves one comment. */
type CodeRange = {
  first: number;
  last: number;
  placements: CommentPlacement[];
  /** Set when the comment's own line is cut to a window around its column. */
  alone: boolean;
};

function excerptHunk(comment: ScriptReviewCommentView): ScriptReviewCodeHunk {
  const excerpt = comment.storedSnippet.endsWith('\n') ? comment.storedSnippet.slice(0, -1) : comment.storedSnippet;
  const excerptLines = excerpt.split('\n');
  return {
    skippedBefore: 0,
    inContext: false,
    segments: [{
      comments: [comment],
      lines: excerptLines.map((line, index) => ({
        number: comment.location.startLine + index,
        text: markScriptReviewHiddenCharacters(line),
        risk: comment.riskLevel,
      })),
    }],
  };
}

function rangeHunk(range: CodeRange, sourceLines: readonly string[], previousLast: number): ScriptReviewCodeHunk {
  const visibleLines = sourceLines.slice(range.first - 1, range.last);
  if (visibleLines.length === 0) throw new TypeError('A source hunk requires at least one line');
  const last = range.first + visibleLines.length - 1;
  const commentsAt = new Map<number, ScriptReviewCommentView[]>();
  const starts = new Map<number, ScriptReviewRiskLevel[]>();
  const ends = new Map<number, ScriptReviewRiskLevel[]>();
  function addAt<T>(map: Map<number, T[]>, line: number, value: T) {
    const atLine = map.get(line);
    if (atLine) atLine.push(value);
    else map.set(line, [value]);
  }
  for (const { comment, lastCited } of range.placements) {
    if (lastCited < range.first) continue;
    addAt(commentsAt, Math.min(lastCited, last), comment);
    addAt(starts, Math.max(range.first, comment.location.startLine), comment.riskLevel);
    addAt(ends, lastCited + 1, comment.riskLevel);
  }
  const active = { high: 0, medium: 0, low: 0 };
  const segments: ScriptReviewCodeSegment[] = [];
  let pending: ScriptReviewCodeLine[] = [];
  const start = range.alone ? range.placements[0]!.comment.location : null;
  for (const [index, line] of visibleLines.entries()) {
    const number = range.first + index;
    for (const risk of ends.get(number) ?? []) active[risk] -= 1;
    for (const risk of starts.get(number) ?? []) active[risk] += 1;
    const text = line.endsWith('\r') ? line.slice(0, -1) : line;
    pending.push({
      number,
      text: markScriptReviewHiddenCharacters(clipLine(text, start?.startLine === number ? start.startColumn - 1 : 0)),
      risk: active.high > 0 ? 'high' : active.medium > 0 ? 'medium' : active.low > 0 ? 'low' : null,
    });
    const comments = commentsAt.get(number);
    if (comments) {
      segments.push({ lines: pending, comments });
      pending = [];
    }
  }
  if (pending.length > 0) segments.push({ lines: pending, comments: [] });
  return {
    skippedBefore: Math.max(0, range.first - previousLast - 1),
    inContext: true,
    segments,
  };
}

/** Reveal a known omitted range using the same line clipping and hidden-character markers as context. */
export function buildScriptReviewSourceHunk(
  sourceLines: readonly string[],
  first: number,
  count: number,
): ScriptReviewCodeHunk {
  return rangeHunk({ first, last: first + count - 1, placements: [], alone: false }, sourceLines, first - 1);
}

/**
 * One view's comments in its code, in line order. With the script's submitted
 * text, comments whose surroundings touch share a hunk and each sits under the
 * last line it cites; lines of a very long line are cut around the comment, so
 * that comment keeps a hunk of its own. Text that does not match a comment's
 * stored snippet is never shown as its context: that comment's excerpt stands
 * alone.
 */
export function buildScriptReviewCodeHunks(
  comments: readonly ScriptReviewCommentView[],
  source: string | null,
): Readonly<{ hunks: readonly ScriptReviewCodeHunk[]; skippedAfter: number }> {
  const sourceLines = source?.split('\n') ?? [];
  const runs: (CodeRange | ScriptReviewCommentView)[] = [];
  for (const comment of comments) {
    if (!sourceMatchesComment(sourceLines, comment)) {
      runs.push(comment);
      continue;
    }
    const { location } = comment;
    // An end at a line's first column cites nothing on that line.
    const lastCited = location.endColumn === 1 && location.endLine > location.startLine ? location.endLine - 1 : location.endLine;
    const first = Math.max(1, location.startLine - CONTEXT_LINES);
    const last = Math.min(sourceLines.length, lastCited + CONTEXT_LINES, first + MAX_SHOWN_LINES - 1);
    const alone = sourceLines[location.startLine - 1]!.length > MAX_LINE_LENGTH;
    const open = runs.at(-1);
    if (open !== undefined && 'placements' in open && !alone && !open.alone && first <= open.last + 1) {
      open.last = Math.max(open.last, last);
      open.placements.push({ comment, lastCited });
    } else {
      runs.push({ first, last, alone, placements: [{ comment, lastCited }] });
    }
  }
  let previousLast = 0;
  const hunks = runs.map((run) => {
    if (!('placements' in run)) return excerptHunk(run);
    const hunk = rangeHunk(run, sourceLines, previousLast);
    previousLast = run.last;
    return hunk;
  });
  return { hunks, skippedAfter: previousLast === 0 ? 0 : Math.max(0, sourceLines.length - previousLast) };
}

function compareComments(left: ScriptReviewComment, right: ScriptReviewComment): number {
  const leftView = left.view.kind === 'original' ? '' : left.view.derivedViewId;
  const rightView = right.view.kind === 'original' ? '' : right.view.derivedViewId;
  return compareText(leftView, rightView)
    || left.location.startLine - right.location.startLine
    || left.location.startColumn - right.location.startColumn
    || RISK_ORDER[left.riskLevel] - RISK_ORDER[right.riskLevel];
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

/**
 * The overall review with each script's heading naming the script. The stored
 * review heads each summary with its entry ID; a script without a name keeps it.
 * A name is author-written, so it reaches Markdown on one line, with hidden
 * characters marked and all punctuation escaped: it can only ever be heading text.
 */
function namedOverallReview(overallReview: string, scriptNames: Readonly<Record<string, string>>): string {
  return overallReview.replace(/^### (\S+)$/gmu, (heading, entryId: string) => {
    const name = Object.hasOwn(scriptNames, entryId) ? scriptNames[entryId]!.replace(/\s+/gu, ' ').trim() : '';
    if (name === '') return heading;
    const shown = markScriptReviewHiddenCharacters(name).segments.map(({ text }) => text).join('');
    return `### ${shown.replace(/[!-/:-@[-`{-~]/gu, '\\$&')}`;
  });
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
      storedSnippet: comment.snippet,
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
    overallReview: report.overallReview === null ? null : namedOverallReview(report.overallReview, scriptNames),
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
