import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { tavernHelperScriptModule } from '@daoyuan/rules/entry';
import {
  SCRIPT_REVIEW_REPORT_MAX_COMMENTS,
  scriptReviewCommentSchema,
  type ScriptReviewComment,
} from '@daoyuan/script-review/domain/report';

import { SCRIPT_REVIEW_TOOLS, type ScriptReviewScanResult } from './sandbox';
import { resolveScriptReviewLocation } from './source-text';
import {
  appendScriptReviewToolComments,
  scriptReviewFindingKeys,
  type ScriptReviewScannedView,
} from './tool-findings';

const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';

/** Script code with every ECMAScript line terminator, blank lines and multi-byte text; never only blanks. */
const codeArb = fc.tuple(
  fc.string({ unit: fc.constantFrom('a', '=', '(', ')', ' ', '\t', '\n', '\r\n', '\r', ' ', 'é', '中'), maxLength: 50 }),
  fc.constantFrom('x', 'eval(s)', '"http://1.2.3.4"'),
).map(([code, visible]) => `${code}${visible}`);

const spanArb = fc.record({
  start: fc.record({ line: fc.integer({ min: 1, max: 8 }), column: fc.nat(24) }),
  end: fc.record({ line: fc.integer({ min: 1, max: 8 }), column: fc.nat(24) }),
});

const scanArb: fc.Arbitrary<ScriptReviewScanResult> = fc.record({
  warnings: fc.array(fc.record({
    kind: fc.constantFrom('encoded-literal', 'unsafe-stmt', 'shady-link', 'short-identifiers', 'novel-detector'),
    value: fc.option(fc.constantFrom('eval', 'http://1.2.3.4', 'x'.repeat(400)), { nil: null }),
    severity: fc.constantFrom('Information' as const, 'Warning' as const, 'Critical' as const),
    spans: fc.array(spanArb, { maxLength: 3 }),
  }), { maxLength: 6 }),
  indicators: fc.array(fc.record({
    kind: fc.constantFrom('url' as const, 'ip' as const, 'dependency' as const),
    value: fc.constantFrom('http://1.2.3.4', '1.2.3.4', 'node:fs'),
    spans: fc.array(spanArb, { minLength: 1, maxLength: 2 }),
  }), { maxLength: 4 }),
}).map(({ warnings, indicators }) => ({
  ok: true as const,
  operation: 'scan' as const,
  version: SCRIPT_REVIEW_TOOLS[0].version,
  warnings,
  indicators,
}));

const viewArb = fc.tuple(codeArb, fc.boolean(), scanArb).map(([code, fenced, scan]): ScriptReviewScannedView => {
  const text = fenced ? `\`\`\`js\n${code}\n\`\`\`` : code;
  const module = tavernHelperScriptModule(text);
  return { entryId, view: { kind: 'original' }, text, moduleOffset: module.offset, moduleText: module.code, scan };
});

function filler(count: number): ScriptReviewComment[] {
  return Array.from({ length: count }, () => ({
    title: 'Earlier finding',
    riskLevel: 'low',
    entryId,
    view: { kind: 'original' },
    location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 },
    snippet: 'x',
    explanation: 'An earlier view reported it.',
    source: 'js-x-ray',
    evidence: 'demonstrated',
  }));
}

describe('JS-X-Ray tool comments', () => {
  it('writes only stored-valid comments whose location names their snippet, and reports each finding once', () => {
    fc.assert(
      fc.property(viewArb, (view) => {
        const comments: ScriptReviewComment[] = [];
        const reported = new Set<string>();
        expect(appendScriptReviewToolComments(view, comments, reported)).toBe(true);
        for (const comment of comments) {
          expect(scriptReviewCommentSchema.safeParse(comment).success).toBe(true);
          const cited = resolveScriptReviewLocation(view.text, comment.location);
          expect(cited).not.toBeNull();
          if (!comment.snippet.endsWith('…')) expect(cited).toBe(comment.snippet);
        }
        // The derived scan compares against exactly the keys the original scan recorded.
        expect([...reported].sort()).toEqual([...scriptReviewFindingKeys(view.scan)].sort());
        // A view appended again reports nothing new.
        const again = [...comments];
        expect(appendScriptReviewToolComments(view, again, reported)).toBe(true);
        expect(again).toEqual(comments);
      }),
      { numRuns: 300, seed: 20261226 },
    );
  });

  it('never grows a report past its comment limit and leaves it unchanged when the view does not fit', () => {
    fc.assert(
      fc.property(viewArb, fc.integer({ min: SCRIPT_REVIEW_REPORT_MAX_COMMENTS - 6, max: SCRIPT_REVIEW_REPORT_MAX_COMMENTS }), (view, existing) => {
        const comments = filler(existing);
        const fits = appendScriptReviewToolComments(view, comments, new Set());
        expect(comments.length).toBeLessThanOrEqual(SCRIPT_REVIEW_REPORT_MAX_COMMENTS);
        if (!fits) expect(comments).toHaveLength(existing);
        const findings = scriptReviewFindingKeys(view.scan).size;
        expect(fits).toBe(existing + findings <= SCRIPT_REVIEW_REPORT_MAX_COMMENTS);
      }),
      { numRuns: 300, seed: 20261227 },
    );
  });
});
