import {
  bypassedScriptReviewReport,
  completedScriptReviewReport,
  partialScriptReviewReport,
  precheckFailedScriptReviewReport,
  scriptReviewClassificationFailureFixture,
  scriptReviewReportFixtureIds,
  scriptReviewReportWriteFailureFixture,
} from '@daoyuan/script-review/testing/report-fixtures';
import { describe, expect, it } from 'vitest';

import type { ScriptReviewAttemptStatus, ScriptReviewFailureDataV1 } from './attempt';
import type { ScriptReviewReportDataV1 } from './report';
import {
  buildScriptReviewReportView,
  markScriptReviewHiddenCharacters,
  scriptReviewFailedToolStages,
  type ScriptReviewReportAvailability,
  type ScriptReviewReportBody,
  type ScriptReviewReportView,
} from './report-view';

const { attemptId, badgeEntryId, syncEntryId } = scriptReviewReportFixtureIds;
const RLO = String.fromCodePoint(0x202e);
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x200b);
const BYTE_ORDER_MARK = String.fromCodePoint(0xfeff);
const TAG_LATIN_A = String.fromCodePoint(0xe0041);
const VARIATION_SELECTOR_2 = String.fromCodePoint(0xfe01);
const VARIATION_SELECTOR_17 = String.fromCodePoint(0xe0100);
const EMOJI_PRESENTATION = String.fromCodePoint(0xfe0f);
const BRAILLE_BLANK = String.fromCodePoint(0x2800);
const HEART = String.fromCodePoint(0x2764);

function present(report: ScriptReviewReportDataV1): ScriptReviewReportAvailability {
  return { kind: 'present', report };
}

function view(
  status: ScriptReviewAttemptStatus,
  report: ScriptReviewReportAvailability,
  failure: ScriptReviewFailureDataV1 | null = null,
  scriptNames?: Readonly<Record<string, string>>,
): ScriptReviewReportView {
  return buildScriptReviewReportView({ attempt: { attemptId, status, failure }, report, scriptNames });
}

function bodyOf(result: ScriptReviewReportView): ScriptReviewReportBody {
  if ((result.state !== 'completed' && result.state !== 'failed') || result.body === null) {
    throw new Error(`Expected a report body, got ${result.state}`);
  }
  return result.body;
}

describe('buildScriptReviewReportView states', () => {
  it('shows that no attempt is recorded', () => {
    expect(buildScriptReviewReportView({ attempt: null, report: { kind: 'none' } }))
      .toEqual({ state: 'no_attempt' });
  });

  it.each(['pending', 'running'] as const)('shows a %s attempt without any report', (status) => {
    expect(view(status, present(completedScriptReviewReport()))).toEqual({ state: status, attemptId });
  });

  it('shows a completed attempt with its complete report', () => {
    const result = view('completed', present(completedScriptReviewReport()));
    expect(result.state).toBe('completed');
    const body = bodyOf(result);
    expect(body.complete).toBe(true);
    expect(body.stages.map(({ stage }) => stage)).toEqual([
      'precheck', 'original_scan', 'deobfuscation', 'derived_scan', 'classification', 'agent_review',
    ]);
    expect(body.incompleteStages).toEqual([]);
    expect(body.routing).toEqual({ kind: 'score_within_threshold', bypassScore: 0.25, threshold: 1 });
    expect(body.commentCount).toBe(5);
  });

  it('records a bypass with its score, threshold and reason', () => {
    const body = bodyOf(view('completed', present(bypassedScriptReviewReport())));
    expect(body.complete).toBe(true);
    expect(body.agent.kind).toBe('bypassed');
    expect(body.routing).toEqual({
      kind: 'bypassed',
      bypassScore: 0.95,
      threshold: 0.9,
      reason: 'The bypass score exceeded the threshold',
    });
    expect(body.overallReview).toBeNull();
  });

  it('shows a failed attempt with its partial report and incomplete stages', () => {
    const result = view('failed', present(partialScriptReviewReport()), scriptReviewClassificationFailureFixture);
    expect(result).toMatchObject({ state: 'failed', failure: scriptReviewClassificationFailureFixture });
    const body = bodyOf(result);
    expect(body.complete).toBe(false);
    expect(body.incompleteStages).toEqual([
      { stage: 'classification', outcome: 'failed', detail: 'The risk classifier was unavailable' },
    ]);
    expect(body.routing).toEqual({ kind: 'unclassified', threshold: 1 });
  });

  it('lists every stage a failed precheck left unattempted, with no routing', () => {
    const body = bodyOf(view(
      'failed',
      present(precheckFailedScriptReviewReport()),
      { ...scriptReviewClassificationFailureFixture, code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE', stage: 'precheck' },
    ));
    expect(body.incompleteStages.map(({ stage, outcome }) => [stage, outcome])).toEqual([
      ['precheck', 'failed'],
      ['original_scan', 'not_attempted'],
      ['deobfuscation', 'not_attempted'],
      ['classification', 'not_attempted'],
      ['agent_review', 'not_attempted'],
    ]);
    expect(body.routing).toBeNull();
  });

  it('shows a failed attempt that saved no report', () => {
    expect(view('failed', { kind: 'none' }, scriptReviewReportWriteFailureFixture)).toEqual({
      state: 'failed',
      attemptId,
      failure: scriptReviewReportWriteFailureFixture,
      body: null,
    });
  });

  it('keeps the failure of an attempt whose recorded report could not be read', () => {
    expect(view('failed', { kind: 'unavailable' }, scriptReviewClassificationFailureFixture)).toEqual({
      state: 'unavailable',
      attemptId,
      failure: scriptReviewClassificationFailureFixture,
    });
  });

  it.each([
    ['a completed attempt without a report', 'completed', { kind: 'none' }, null],
    ['a completed attempt whose report could not be read', 'completed', { kind: 'unavailable' }, null],
    ['a failed attempt without its failure', 'failed', present(partialScriptReviewReport()), null],
  ] as const)('treats %s as unavailable', (_name, status, report, failure) => {
    expect(view(status, report, failure)).toEqual({ state: 'unavailable', attemptId, failure });
  });

  it('never shows a report saved for another attempt', () => {
    const other = { ...completedScriptReviewReport(), attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37fff' };
    expect(view('completed', present(other)).state).toBe('unavailable');
    expect(view('failed', present(other), scriptReviewClassificationFailureFixture)).toEqual({
      state: 'unavailable',
      attemptId,
      failure: scriptReviewClassificationFailureFixture,
    });
  });

  it('derives completeness from the report stages, not the attempt status alone', () => {
    expect(bodyOf(view('completed', present(partialScriptReviewReport()))).complete).toBe(false);
    expect(bodyOf(view('failed', present(completedScriptReviewReport()), scriptReviewReportWriteFailureFixture)).complete)
      .toBe(false);
  });
});

describe('buildScriptReviewReportView content', () => {
  it('groups comments by script, then orders them by risk, view and location', () => {
    const body = bodyOf(view('completed', present(completedScriptReviewReport()), null, { [badgeEntryId]: 'Round badge' }));
    expect(body.scripts.map(({ entryId, name, comments }) => [entryId, name, comments.map(({ index }) => index)]))
      .toEqual([
        [badgeEntryId, 'Round badge', [3, 4, 2, 1]],
        [syncEntryId, null, [0]],
      ]);
  });

  it('orders classified scripts and their risks from the strongest', () => {
    const body = bodyOf(view('completed', present(completedScriptReviewReport())));
    expect(body.classification).toEqual({
      questionSetId: 'script-review-risk-v1',
      bypassScore: 0.25,
      scripts: [
        {
          entryId: badgeEntryId,
          name: null,
          risks: [
            { questionId: 'remote_code', probability: 0.75 },
            { questionId: 'hidden_behavior', probability: 0.25 },
          ],
        },
        { entryId: syncEntryId, name: null, risks: [{ questionId: 'data_exfiltration', probability: 0.5 }] },
      ],
    });
  });

  it('marks hidden characters in comment titles and snippets', () => {
    const report = completedScriptReviewReport();
    const [first, ...rest] = report.comments;
    if (first === undefined) throw new Error('Expected a comment');
    const marked = {
      ...report,
      comments: [{ ...first, title: `Upload${RLO}`, snippet: `send(${ZERO_WIDTH_SPACE}history);` }, ...rest],
    };
    const comment = bodyOf(view('completed', present(marked))).scripts
      .flatMap(({ comments }) => comments)
      .find(({ index }) => index === 0);
    expect(comment?.title).toEqual({
      segments: [{ text: 'Upload', hidden: false }, { text: '⟨U+202E⟩', hidden: true }],
      flagged: true,
    });
    expect(comment?.snippet.flagged).toBe(true);
  });
});

describe('markScriptReviewHiddenCharacters', () => {
  it('replaces bidirectional, zero-width, byte order and tag characters with markers', () => {
    expect(markScriptReviewHiddenCharacters(`a${RLO}b${ZERO_WIDTH_SPACE}${BYTE_ORDER_MARK}c${TAG_LATIN_A}`)).toEqual({
      segments: [
        { text: 'a', hidden: false },
        { text: '⟨U+202E⟩', hidden: true },
        { text: 'b', hidden: false },
        { text: '⟨U+200B⟩', hidden: true },
        { text: '⟨U+FEFF⟩', hidden: true },
        { text: 'c', hidden: false },
        { text: '⟨U+E0041⟩', hidden: true },
      ],
      flagged: true,
    });
  });

  it('marks variation selectors, the Braille blank and a presentation selector after plain text', () => {
    const marked = markScriptReviewHiddenCharacters(
      `a${VARIATION_SELECTOR_2}${VARIATION_SELECTOR_17}${BRAILLE_BLANK}b${EMOJI_PRESENTATION}`,
    );
    expect(marked.segments.filter(({ hidden }) => hidden).map(({ text }) => text)).toEqual([
      '\u27e8U+FE01\u27e9',
      '\u27e8U+E0100\u27e9',
      '\u27e8U+2800\u27e9',
      '\u27e8U+FE0F\u27e9',
    ]);
  });

  it('keeps one presentation selector after an emoji, but not a payload hidden behind it', () => {
    expect(markScriptReviewHiddenCharacters(`ok ${HEART}${EMOJI_PRESENTATION}`).flagged).toBe(false);
    expect(markScriptReviewHiddenCharacters(`ok ${HEART}${EMOJI_PRESENTATION}${VARIATION_SELECTOR_2}`).flagged).toBe(true);
  });

  it('keeps tabs, line breaks and ordinary text unmarked', () => {
    const text = 'if (a) {\n\treturn "中文";\r\n}';
    expect(markScriptReviewHiddenCharacters(text)).toEqual({ segments: [{ text, hidden: false }], flagged: false });
    expect(markScriptReviewHiddenCharacters('')).toEqual({ segments: [{ text: '', hidden: false }], flagged: false });
  });
});

describe('scriptReviewFailedToolStages', () => {
  it('lists the failed tool stages in canonical order', () => {
    const report = completedScriptReviewReport();
    expect(scriptReviewFailedToolStages(report)).toEqual([]);
    expect(scriptReviewFailedToolStages(precheckFailedScriptReviewReport())).toEqual([]);
    expect(scriptReviewFailedToolStages({
      stages: {
        ...report.stages,
        derived_scan: { outcome: 'failed' },
        classification: { outcome: 'failed' },
        original_scan: { outcome: 'failed' },
      },
    })).toEqual(['original_scan', 'derived_scan']);
  });
});
