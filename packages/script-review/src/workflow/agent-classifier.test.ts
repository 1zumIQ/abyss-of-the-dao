import { describe, expect, it, vi } from 'vitest';

import {
  classifyScriptReviewAgentExcerpt,
  type ScriptReviewClassifierToolInput,
} from './agent-classifier';
import { SCRIPT_REVIEW_RISK_QUESTIONS, type ScriptReviewClassifier, type ScriptReviewClassifierResult } from './classifier';
import { runPromise } from '@daoyuan/effect-kit/run';

const QUESTION_NAMES = SCRIPT_REVIEW_RISK_QUESTIONS.map(({ name }) => name);

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac32101';
const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const source = 'const a = 1;\nfetch(url);\nsend(data);\n';
// Stored bytes, independent of the writer exercised by the materials suite.
const storedInput = '{"context":[{"type":"input_text","text":"Stored script evidence"}]}';

/** Synthetic probabilities test transport, not model quality. */
function modelReply(probability = 0.4) {
  return { model: 'gpt-6-luna', answers: QUESTION_NAMES.map((name) => ({ name, type: 'predicate', probability })) };
}

function harness(options: Readonly<{
  decide?: ScriptReviewClassifier['decide'];
  views?: Readonly<Record<string, string>>;
  input?: string;
}> = {}) {
  const views: Readonly<Record<string, string>> = options.views ?? { original: source, webcrack: 'decoded();\n' };
  const input = options.input ?? storedInput;
  const decide = vi.fn(options.decide ?? (async (): Promise<ScriptReviewClassifierResult> => ({ kind: 'answered', body: modelReply() })));
  const takeCall = vi.fn<(limit: number) => boolean>().mockReturnValue(true);
  const classify = (request: Omit<ScriptReviewClassifierToolInput, 'entryId'> & Partial<Pick<ScriptReviewClassifierToolInput, 'entryId'>>) => (
    runPromise(classifyScriptReviewAgentExcerpt({ entryId, ...request }, {
      attemptId,
      classifier: { decide },
      readView: async (id, view) => (id === entryId ? views[view.kind === 'original' ? 'original' : view.derivedViewId] ?? null : null),
      readInput: async (id) => (id === entryId ? input : null),
      takeCall,
    }))
  );
  return { classify, decide, takeCall };
}

const original = { kind: 'original' } as const;

describe('Script Review Agent classifier tool', () => {
  it('classifies the chosen lines with the script\'s stored evidence and opaque metadata', async () => {
    const { classify, decide, takeCall } = harness();

    await expect(classify({ view: original, startLine: 2, endLine: 3 })).resolves.toEqual({
      ok: true,
      questionSetId: 'script-review-risk-v2',
      risks: QUESTION_NAMES.map((questionId) => ({ questionId, probability: 0.4 })),
    });
    expect(takeCall).toHaveBeenCalledExactlyOnceWith(16);
    const [call] = decide.mock.calls[0]!;
    expect(call).toMatchObject({
      model: 'openai/decisions',
      metadata: { attemptId, entryId, questionSetId: 'script-review-risk-v2' },
      timeoutMs: 60_000,
      retries: { maxAttempts: 3, retryDelayMs: 1_000, backoff: 'exponential' },
    });
    const [, excerpt, ...context] = call.request.input[0].content;
    expect(excerpt!.text).toMatch(/^Script source excerpt, lines 2-3 of 4 in view original\. /u);
    expect(excerpt!.text.endsWith('\nfetch(url);\nsend(data);')).toBe(true);
    expect(context).toEqual(JSON.parse(storedInput).context);
  });

  it('classifies lines of a listed derived view', async () => {
    const { classify, decide } = harness();

    await expect(classify({ view: { kind: 'derived', derivedViewId: 'webcrack' }, startLine: 1, endLine: 1 }))
      .resolves.toMatchObject({ ok: true });
    expect(decide.mock.calls[0]![0].request.input[0].content[1]!.text)
      .toMatch(/^Script source excerpt, lines 1-1 of 2 in view webcrack\. .*\ndecoded\(\);$/su);
  });

  it.each([
    ['an unlisted script', { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32999', view: original, startLine: 1, endLine: 1 }, /has no classifier input/u],
    ['a view the script lacks', { view: { kind: 'derived', derivedViewId: 'other' }, startLine: 1, endLine: 1 }, /has no such view/u],
    ['a line past the view', { view: original, startLine: 2, endLine: 9 }, /Line 9 does not exist.*4 lines/u],
    ['a reversed range', { view: original, startLine: 3, endLine: 2 }, /comes before/u],
    ['empty lines', { view: original, startLine: 4, endLine: 4 }, /are empty/u],
  ] as const)('refuses %s without using a call', async (_case, request, problem) => {
    const { classify, decide, takeCall } = harness();

    await expect(classify(request)).resolves.toEqual({ ok: false, problem: expect.stringMatching(problem) });
    expect(takeCall).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
  });

  it('refuses a range over the request budget without using a call, so fewer lines can be classified', async () => {
    const half = 'a'.repeat(500_000);
    const { classify, decide, takeCall } = harness({ views: { original: `${half}\n${half}` } });

    await expect(classify({ view: original, startLine: 1, endLine: 2 })).resolves.toEqual({
      ok: false,
      problem: expect.stringContaining('classify fewer lines'),
    });
    expect(takeCall).not.toHaveBeenCalled();
    await expect(classify({ view: original, startLine: 2, endLine: 2 })).resolves.toMatchObject({ ok: true });
    expect(decide).toHaveBeenCalledOnce();
  });

  it('points to a derived view when one line alone is over budget, without using a call', async () => {
    const { classify, decide, takeCall } = harness({ views: { original: 'a'.repeat(900_000), webcrack: 'decoded();' } });

    await expect(classify({ view: original, startLine: 1, endLine: 1 })).resolves.toEqual({
      ok: false,
      problem: expect.stringMatching(/Line 1 alone exceeds.*derived view/u),
    });
    expect(takeCall).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
    await expect(classify({ view: { kind: 'derived', derivedViewId: 'webcrack' }, startLine: 1, endLine: 1 }))
      .resolves.toMatchObject({ ok: true });
  });

  it('says when the script\'s evidence alone leaves no room for any lines', async () => {
    // 310,000 characters, but 930,000 UTF-8 bytes of stored evidence.
    const { classify, takeCall } = harness({ input: JSON.stringify({
      context: [{ type: 'input_text', text: '道'.repeat(310_000) }],
    }) });

    await expect(classify({ view: original, startLine: 1, endLine: 1 })).resolves.toEqual({
      ok: false,
      problem: expect.stringMatching(/evidence besides code alone exceeds.*no lines/u),
    });
    expect(takeCall).not.toHaveBeenCalled();
  });

  it('stops once the attempt\'s classifier calls are used', async () => {
    const { classify, decide, takeCall } = harness();
    takeCall.mockReturnValue(false);

    await expect(classify({ view: original, startLine: 1, endLine: 1 })).resolves.toEqual({
      ok: false,
      problem: expect.stringMatching(/16 classifier calls.*used/u),
    });
    expect(takeCall).toHaveBeenCalledExactlyOnceWith(16);
    expect(decide).not.toHaveBeenCalled();
  });

  it.each([
    ['an unavailable classifier', { kind: 'unavailable' } as const, /not available/u],
    ['another model', { kind: 'answered', body: { model: 'gpt-6-sol', answers: [] } } as const, /unexpected model/u],
    ['a refusal', {
      kind: 'answered', body: { model: 'gpt-6-luna', answers: [{ name: 'remote_code', type: 'refusal' }] },
    } as const, /declined.*lines 2-3/u],
  ])('reports %s as a problem, still counting the call', async (_case, answer, problem) => {
    const { classify, takeCall } = harness({ decide: async () => answer });

    await expect(classify({ view: original, startLine: 2, endLine: 3 })).resolves.toEqual({ ok: false, problem: expect.stringMatching(problem) });
    expect(takeCall).toHaveBeenCalledOnce();
  });

  it('throws on a malformed response, failing the tool call', async () => {
    const { classify } = harness({ decide: async () => ({ kind: 'answered', body: { answers: 'none' } }) });

    await expect(classify({ view: original, startLine: 1, endLine: 1 })).rejects.toMatchObject({ reason: 'response_malformed' });
  });
});
