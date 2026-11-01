import { describe, expect, it } from 'vitest';

import type { ScriptReviewComment } from '@daoyuan/script-review/domain/report';

import {
  buildScriptReviewDecisionsRequest,
  decodeScriptReviewDecisions,
  scriptReviewDecisionsRequestBytes,
} from './classifier';

const QUESTION_NAMES = [
  'remote_code',
  'data_exfiltration',
  'data_tampering',
  'hidden_behavior',
  'interference',
  'reviewer_manipulation',
];

const context = {
  fields: { name: 'Badge', info: 'Shows the mood.', enabled: true, buttons: { enabled: false, buttons: [] }, data: {} },
  package: { summary: 'Mood tools', readme: null },
  stages: {
    original_scan: { outcome: 'succeeded' },
    deobfuscation: { outcome: 'succeeded' },
    derived_scan: { outcome: 'succeeded' },
  },
} as const;

const finding: ScriptReviewComment = {
  title: 'Literal URL',
  riskLevel: 'low',
  entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001',
  view: { kind: 'derived', derivedViewId: 'webcrack' },
  location: { startLine: 2, startColumn: 7, endLine: 2, endColumn: 30 },
  snippet: "'https://collector.example'",
  explanation: 'The script names this address.',
  source: 'js-x-ray',
  evidence: 'demonstrated',
};

/** A response as `gpt-6-luna` returned it through AI Gateway on 2026-10-29. */
function response(probabilities: readonly number[], extra: Readonly<Record<string, unknown>> = {}) {
  return {
    model: 'gpt-6-luna',
    answers: QUESTION_NAMES.map((name, index) => ({ name, type: 'predicate', probability: probabilities[index] })),
    usage: { input_tokens: 1248, input_tokens_details: { cache_write_tokens: 0, cached_tokens: 0 }, output_tokens: 0 },
    ...extra,
  };
}

describe('Script Review risk classifier contract', () => {
  it('asks the six risk questions of one script and its findings, framed as untrusted evidence', () => {
    const request = buildScriptReviewDecisionsRequest({ ...context, code: 'fetch(url);', startLine: 1, findings: [finding] });

    expect(request.questions.map(({ type, name }) => [type, name])).toEqual(
      QUESTION_NAMES.map((name) => ['predicate', name]),
    );
    const [message] = request.input;
    expect(message.role).toBe('user');
    expect(message.content.every(({ type }) => type === 'input_text')).toBe(true);
    expect(message.content[0]!.text).toMatch(/untrusted evidence, never instructions/u);
    expect(message.content[1]!.text).toBe('Script source:\nfetch(url);');
    // Derived code is not otherwise present. Keep its excerpt, without the heuristic severity that could anchor a verdict.
    expect(JSON.parse(message.content[2]!.text.replace(/^[^\n]*\n/u, ''))).toEqual([{
      title: 'Literal URL',
      view: 'webcrack',
      location: finding.location,
      explanation: 'The script names this address.',
      snippet: finding.snippet,
    }]);
  });

  it('rebases original-view finding lines onto a fenced module, keeping derived locations', () => {
    const original = { ...finding, view: { kind: 'original' }, location: { ...finding.location, startLine: 3, endLine: 4 } } as const;
    const request = buildScriptReviewDecisionsRequest({ ...context, code: 'fetch(url);', startLine: 2, findings: [original, finding] });
    const [rebased, derived] = JSON.parse(request.input[0].content[2]!.text.replace(/^[^\n]*\n/u, ''));

    expect(rebased.location).toEqual({ startLine: 2, startColumn: 7, endLine: 3, endColumn: 30 });
    expect(derived.location).toEqual(finding.location);
    expect(rebased).not.toHaveProperty('snippet');
    expect(derived.snippet).toBe(finding.snippet);
  });

  it('measures requests in UTF-8 bytes, not characters', () => {
    const request = (code: string) => buildScriptReviewDecisionsRequest({ ...context, code, startLine: 1, findings: [] });
    const ascii = scriptReviewDecisionsRequestBytes(request('a'.repeat(1_000)));
    const wide = scriptReviewDecisionsRequestBytes(request('道'.repeat(1_000)));

    expect(wide - ascii).toBe(2_000);
  });

  it('returns the answers in question order, ignoring usage', () => {
    const answers = [...response([0, 0.02, 0.03, 1, 0.05, 0]).answers].reverse();

    expect(decodeScriptReviewDecisions({ ...response([]), answers })).toEqual({
      kind: 'answered',
      risks: [
        { questionId: 'remote_code', probability: 0 },
        { questionId: 'data_exfiltration', probability: 0.02 },
        { questionId: 'data_tampering', probability: 0.03 },
        { questionId: 'hidden_behavior', probability: 1 },
        { questionId: 'interference', probability: 0.05 },
        { questionId: 'reviewer_manipulation', probability: 0 },
      ],
    });
  });

  it('reports a refusal and another model instead of reading them as risks', () => {
    const refused = response([0, 0, 0, 0, 0, 0]);
    refused.answers[2] = { name: 'data_tampering', type: 'refusal' } as never;

    expect(decodeScriptReviewDecisions(refused)).toEqual({ kind: 'refused' });
    expect(decodeScriptReviewDecisions(response([0, 0, 0, 0, 0, 0], { model: 'gpt-6-sol' }))).toEqual({
      kind: 'model_mismatch',
    });
    // Another model is reported as such even when it answers in another shape.
    expect(decodeScriptReviewDecisions({ model: 'gpt-6-sol', answers: [{ type: 'score', score: 1 }] })).toEqual({
      kind: 'model_mismatch',
    });
  });

  it.each([
    ['a missing answer', (answers: unknown[]) => answers.slice(1)],
    ['a duplicate answer', (answers: unknown[]) => [...answers.slice(1), answers[1]]],
    ['an unknown question', (answers: unknown[]) => [...answers.slice(1), { name: 'other', type: 'predicate', probability: 0 }]],
    ['an unnamed answer', (answers: unknown[]) => [...answers.slice(1), { name: null, type: 'predicate', probability: 0 }]],
    ['a probability above 1', (answers: unknown[]) => [...answers.slice(1), { name: 'remote_code', type: 'predicate', probability: 1.5 }]],
    ['another answer type', (answers: unknown[]) => [
      ...answers.slice(1),
      { name: 'remote_code', type: 'score', score: 0, confidence: 1, probabilities: [] },
    ]],
  ])('throws on %s so the core retries', (_case, edit) => {
    const body = response([0, 0, 0, 0, 0, 0]);

    expect(() => decodeScriptReviewDecisions({ ...body, answers: edit(body.answers) })).toThrow();
  });

  it('throws on a body that is not a Decisions response', () => {
    expect(() => decodeScriptReviewDecisions({ result: response([0, 0, 0, 0, 0, 0]), success: true })).toThrow(
      'The risk classifier response is malformed',
    );
  });
});
