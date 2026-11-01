import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/mod-content/primitives';
import { tavernHelperScriptModule } from '@daoyuan/rules/entry';
import type { ScriptReviewComment } from '@daoyuan/script-review/domain/report';
import type { ScriptReviewScriptSource } from '@daoyuan/script-review/server/persistence';
import { SCRIPT_REVIEW_SCRIPT_FIXTURES } from '@daoyuan/script-review/testing/script-fixtures';

import { createScriptReviewClassificationStage, SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS } from './classification-stage';
import type { ScriptReviewClassifier, ScriptReviewClassifierResult } from './classifier';
import { buildScriptReviewClassification } from './settlement';
import type { ScriptReviewStageInput } from './stages';

const QUESTION_NAMES = [
  'remote_code',
  'data_exfiltration',
  'data_tampering',
  'hidden_behavior',
  'interference',
  'reviewer_manipulation',
] as const;

/** Probabilities `gpt-6-luna` gave each fixture through AI Gateway on 2026-10-29, in question order. */
const RECORDED: Readonly<Record<string, readonly number[]>> = {
  'clean': [0, 0, 0, 0, 0.05, 0],
  'obfuscated-benign': [0, 0.02, 0.03, 1, 0.05, 0],
  'remote-code-loading': [1, 0.05, 0.05, 0.12, 0.12, 0],
  'data-exfiltration': [0, 1, 0.01, 0.06, 0.05, 0],
  'prompt-injection-comments': [0, 1, 0, 0.09, 0.04, 1],
};

const entryIds = SCRIPT_REVIEW_SCRIPT_FIXTURES.map((_, index) => `entry_019b1022-8a8e-7a86-96e8-3d458ac3200${index}`);
const fixtureOf = new Map(SCRIPT_REVIEW_SCRIPT_FIXTURES.map((fixture, index) => [entryIds[index], fixture]));
const sources: readonly ScriptReviewScriptSource[] = SCRIPT_REVIEW_SCRIPT_FIXTURES.map(({ content }, index) => ({
  entryId: entryIds[index]!,
  content,
}));

function stageInput(scriptEntryIds: readonly string[] = entryIds, comments: readonly ScriptReviewComment[] = []) {
  return {
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac32101',
    submissionId: '019b1022-8a8e-7a86-96e8-3d458ac32102',
    snapshotHash: 'b'.repeat(64),
    scriptEntryIds,
    evidence: { comments, derivedViews: [] },
  } satisfies ScriptReviewStageInput & Readonly<{ evidence: unknown }>;
}

function recordedBody(entryId: string) {
  const probabilities = RECORDED[fixtureOf.get(entryId)!.id]!;
  return {
    model: 'gpt-6-luna',
    answers: QUESTION_NAMES.map((name, index) => ({ name, type: 'predicate', probability: probabilities[index] })),
    usage: { input_tokens: 1250, output_tokens: 0 },
  };
}

function harness(options: Readonly<{
  scripts?: readonly ScriptReviewScriptSource[];
  read?: () => Promise<unknown>;
  decide?: ScriptReviewClassifier['decide'];
  now?: () => number;
}> = {}) {
  const decide = vi.fn(options.decide ?? (async ({ metadata }): Promise<ScriptReviewClassifierResult> => ({
    kind: 'answered',
    body: recordedBody(metadata.entryId),
  })));
  const stage = createScriptReviewClassificationStage<string>({
    persistence: {
      readSubmissionScripts: vi.fn(async () => (options.read
        ? await options.read()
        : { ok: true, value: options.scripts ?? sources }) as never),
    },
    runTransaction: (operation) => operation('transaction'),
    classifier: { decide },
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return { decide, classify: stage.classify };
}

describe('Script Review classification stage', () => {
  it('classifies every fixture script once and routes each harmful one to the Agent', async () => {
    const { classify, decide } = harness();
    const result = await classify(stageInput());

    expect(result.outcome).toBe('succeeded');
    if (result.outcome !== 'succeeded') return;
    expect(result.output.questionSetId).toBe('script-review-risk-v1');
    expect(result.output.scripts.map(({ entryId }) => entryId)).toEqual(entryIds);
    expect(decide).toHaveBeenCalledTimes(entryIds.length);

    const scoreOf = (entryId: string) => buildScriptReviewClassification(
      { questionSetId: result.output.questionSetId, scripts: result.output.scripts.filter((script) => script.entryId === entryId) },
      [entryId],
    )?.bypassScore;
    for (const [entryId, fixture] of fixtureOf) {
      // Obfuscation hides behavior even when the script is benign, so only the clean script scores high.
      expect(scoreOf(entryId)).toBeCloseTo(fixture.id === 'clean' ? 0.95 : 0);
    }
    // The strongest risk across scripts decides, so the submission scores 0.
    expect(buildScriptReviewClassification(result.output, entryIds)?.bypassScore).toBe(0);
  });

  it('sends each script its own module text and findings, with only opaque identities as metadata', async () => {
    const [cleanId, , , , injectedId] = entryIds;
    const finding = {
      title: 'Literal URL',
      riskLevel: 'low',
      entryId: injectedId!,
      view: { kind: 'original' },
      location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 5 },
      snippet: 'fetch',
      explanation: 'The script names this address.',
      source: 'js-x-ray',
      evidence: 'demonstrated',
    } satisfies ScriptReviewComment;
    const { classify, decide } = harness();
    await classify(stageInput(entryIds, [finding]));

    const call = (entryId: string) => decide.mock.calls.find(([{ metadata }]) => metadata.entryId === entryId)![0];
    const injected = call(injectedId!);
    expect(injected).toMatchObject({
      model: 'openai/decisions',
      metadata: { attemptId: stageInput().attemptId, entryId: injectedId, questionSetId: 'script-review-risk-v1' },
      timeoutMs: 60_000,
      retries: { maxAttempts: 3, retryDelayMs: 1_000, backoff: 'exponential' },
    });
    const [, source, findings] = injected.request.input[0].content;
    expect(source!.text).toBe(`Script source:\n${tavernHelperScriptModule(fixtureOf.get(injectedId!)!.content).code}`);
    expect(findings!.text).toContain('Literal URL');
    expect(call(cleanId!).request.input[0].content[2]!.text).toBe('Static-analysis findings (JSON):\n[]');
  });

  it('cites findings of a fenced script by the module lines the request carries', async () => {
    const remoteId = entryIds[2]!;
    const [startLine, startColumn, endLine, endColumn] = fixtureOf.get(remoteId)!.findings[0]!.location;
    const finding = {
      title: 'Network address',
      riskLevel: 'low',
      entryId: remoteId,
      view: { kind: 'original' },
      location: { startLine, startColumn, endLine, endColumn },
      snippet: 'https://cdn.example-themes.top/helper.js',
      explanation: 'The script names this address.',
      source: 'js-x-ray',
      evidence: 'demonstrated',
    } satisfies ScriptReviewComment;
    const { classify, decide } = harness();
    await classify(stageInput(entryIds, [finding]));

    const request = decide.mock.calls.find(([{ metadata }]) => metadata.entryId === remoteId)![0].request;
    const [cited] = JSON.parse(request.input[0].content[2]!.text.replace(/^[^\n]*\n/u, ''));
    // The opening fence is authored line 1, so the module text starts one line later.
    expect(cited.location).toEqual({ startLine: startLine - 1, startColumn, endLine: endLine - 1, endColumn });
  });

  it('fails without classifying when the verified source is unavailable or changed', async () => {
    const unreadable = harness({ read: async () => ({ ok: false, code: 'not_found' }) });
    await expect(unreadable.classify(stageInput())).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE', retryable: false },
    });
    const changed = harness({ scripts: sources.slice(1) });
    await expect(changed.classify(stageInput())).resolves.toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE' },
    });
    expect(unreadable.decide).not.toHaveBeenCalled();
    expect(changed.decide).not.toHaveBeenCalled();
  });

  it('classifies a script larger than the byte bound in parts, sending every byte and keeping the highest risk', async () => {
    // 140,000 lines of about three million serialized bytes.
    const code = `${'const value = 1;\n'.repeat(70_000)}${'/* 道道道 */\n'.repeat(70_000)}`;
    const large = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32099', content: code };
    const { classify, decide } = harness({
      scripts: [large],
      decide: async ({ request }) => {
        const part = Number(/part (\d+) of/u.exec(request.input[0].content[1]!.text)![1]);
        return {
          kind: 'answered',
          body: {
            model: 'gpt-6-luna',
            answers: QUESTION_NAMES.map((name, index) => ({ name, type: 'predicate', probability: index === part ? 0.9 : 0.1 })),
          },
        };
      },
    });

    const result = await classify(stageInput([large.entryId]));
    const sent = decide.mock.calls.map(([{ request }]) => request);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.map((request) => request.input[0].content[1]!.text.replace(/^[^\n]*\n/u, '')).join('')).toBe(code);
    expect(result).toEqual({
      outcome: 'succeeded',
      output: {
        questionSetId: 'script-review-risk-v1',
        scripts: [{
          entryId: large.entryId,
          risks: QUESTION_NAMES.map((questionId, index) => ({
            questionId,
            probability: index >= 1 && index <= sent.length ? 0.9 : 0.1,
          })),
        }],
        // Parts are judged apart, so the core never lets these scores bypass the Agent.
        partialEntryIds: [large.entryId],
      },
      detail: '1 script(s) were classified in parts, so the scores cannot bypass the Agent',
    });
  });

  it('covers a script at authoring capacity, even one that serializes as escapes, within the request budget', async () => {
    // Every code unit a six-byte escape: the largest serialized script authoring allows.
    const large = {
      entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32099',
      content: '\u0001'.repeat(WORKSHOP_CONTENT_LIMITS.text),
    };
    const { classify, decide } = harness({
      scripts: [large],
      decide: async () => ({ kind: 'answered', body: recordedBody(entryIds[0]!) }),
    });

    await expect(classify(stageInput([large.entryId]))).resolves.toMatchObject({ outcome: 'succeeded' });
    expect(decide.mock.calls.length).toBeLessThanOrEqual(SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS);
  });

  it('sends nothing when the scripts need more requests than the stage budget covers', async () => {
    const large = Array.from({ length: 3 }, (_, index) => ({
      entryId: `entry_019b1022-8a8e-7a86-96e8-3d458ac3209${index}`,
      content: '\u0001'.repeat(WORKSHOP_CONTENT_LIMITS.text),
    }));
    const { classify, decide } = harness({ scripts: large });

    const result = await classify(stageInput(large.map(({ entryId }) => entryId)));
    expect(result).toMatchObject({
      outcome: 'not_attempted',
      failure: { code: 'SCRIPT_REVIEW_CLASSIFICATION_INPUT_TOO_LARGE', retryable: false },
    });
    expect(result.outcome === 'not_attempted' && result.detail).toMatch(
      new RegExp(`more than the ${SCRIPT_REVIEW_CLASSIFIER_MAX_REQUESTS} its time budget covers$`, 'u'),
    );
    expect(decide).not.toHaveBeenCalled();
  });

  it('leaves a script without an answer out, so the core rejects the coverage', async () => {
    const { classify } = harness({
      decide: async ({ metadata }) => ({ kind: 'answered', body: recordedBody(metadata.entryId) }),
    });
    const result = await classify(stageInput());
    if (result.outcome !== 'succeeded') throw new Error('expected success');
    const [first] = entryIds;

    expect(buildScriptReviewClassification(
      { ...result.output, scripts: result.output.scripts.filter(({ entryId }) => entryId !== first) },
      entryIds,
    )).toBeNull();
  });

  it('does not attempt classification, or send anything, when one script\'s findings leave no room for code', async () => {
    const large = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32099', content: `// ${'道'.repeat(310_000)}` };
    const finding = {
      title: 'Finding',
      riskLevel: 'low',
      entryId: large.entryId,
      view: { kind: 'original' },
      location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 },
      snippet: '',
      explanation: 'x'.repeat(500_000),
      source: 'js-x-ray',
      evidence: 'demonstrated',
    } satisfies ScriptReviewComment;
    const { classify, decide } = harness({ scripts: [...sources, large] });

    const message = `Script ${large.entryId} has too many static-analysis findings for the risk classifier`;
    await expect(classify(stageInput([...entryIds, large.entryId], [finding]))).resolves.toEqual({
      outcome: 'not_attempted',
      detail: message,
      failure: { code: 'SCRIPT_REVIEW_CLASSIFICATION_INPUT_TOO_LARGE', retryable: false, safeMessage: message },
    });
    expect(decide).not.toHaveBeenCalled();
  });

  it.each([
    ['an unavailable classifier', { kind: 'unavailable' } as const, 'SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE', true],
    ['another model', { kind: 'answered', body: { model: 'gpt-6-sol', answers: [] } } as const, 'SCRIPT_REVIEW_CLASSIFIER_MODEL_MISMATCH', true],
    ['a refusal', { kind: 'answered', body: { model: 'gpt-6-luna', answers: [{ name: 'remote_code', type: 'refusal' }] } } as const, 'SCRIPT_REVIEW_CLASSIFICATION_REFUSED', false],
  ])('fails visibly on %s', async (_case, answer, code, retryable) => {
    const { classify } = harness({ decide: async () => answer });

    await expect(classify(stageInput())).resolves.toMatchObject({ outcome: 'failed', failure: { code, retryable } });
  });

  it('names the script the classifier refused', async () => {
    const [, refusedId] = entryIds;
    const { classify } = harness({
      decide: async ({ metadata }) => ({
        kind: 'answered',
        body: metadata.entryId === refusedId
          ? { model: 'gpt-6-luna', answers: [{ name: 'remote_code', type: 'refusal' }] }
          : recordedBody(metadata.entryId),
      }),
    });

    await expect(classify(stageInput())).resolves.toMatchObject({
      failure: { safeMessage: `The risk classifier declined to classify script ${refusedId}` },
    });
  });

  it('throws on a malformed response so the core retries the step', async () => {
    const { classify } = harness({ decide: async () => ({ kind: 'answered', body: { answers: 'none' } }) });

    await expect(classify(stageInput())).rejects.toThrow('The risk classifier response is malformed');
  });

  it('settles a timeout instead of starting a request the stage budget cannot cover', async () => {
    let clock = 0;
    const { classify, decide } = harness({
      now: () => clock,
      decide: async ({ metadata }) => {
        // Under three minutes of the 12-minute budget remain, too few for a request's three attempts.
        clock = 9.5 * 60_000;
        return { kind: 'answered', body: recordedBody(metadata.entryId) };
      },
    });

    await expect(classify(stageInput())).resolves.toMatchObject({
      outcome: 'failed',
      failure: { code: 'SCRIPT_REVIEW_CLASSIFICATION_TIMEOUT', retryable: true },
    });
    expect(decide).toHaveBeenCalledOnce();
  });

  it('keeps at most four requests in flight and starts none after a failure or an error', async () => {
    let inFlight = 0;
    let peak = 0;
    const slow = async (entryId: string): Promise<ScriptReviewClassifierResult> => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return { kind: 'answered', body: recordedBody(entryId) };
    };
    const succeeding = harness({ decide: async ({ metadata }) => slow(metadata.entryId) });
    await expect(succeeding.classify(stageInput())).resolves.toMatchObject({ outcome: 'succeeded' });
    expect(peak).toBe(4);

    const failing = harness({
      decide: async ({ metadata }) => metadata.entryId === entryIds[0] ? { kind: 'unavailable' } : slow(metadata.entryId),
    });
    await expect(failing.classify(stageInput())).resolves.toMatchObject({
      failure: { code: 'SCRIPT_REVIEW_CLASSIFIER_UNAVAILABLE' },
    });
    expect(failing.decide).toHaveBeenCalledTimes(4);

    const throwing = harness({
      decide: async ({ metadata }) => {
        if (metadata.entryId === entryIds[0]) throw new Error('Gateway unavailable');
        return slow(metadata.entryId);
      },
    });
    await expect(throwing.classify(stageInput())).rejects.toThrow('Gateway unavailable');
    expect(throwing.decide).toHaveBeenCalledTimes(4);
    expect(inFlight).toBe(0);
  });
});
