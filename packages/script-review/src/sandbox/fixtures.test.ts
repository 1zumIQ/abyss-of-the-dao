import { describe, expect, it } from 'vitest';

import { scriptReviewCommentSchema, type ScriptReviewComment } from '@daoyuan/script-review/domain/report';
import {
  SCRIPT_REVIEW_SCRIPT_FIXTURES,
  scriptReviewScriptFixture,
} from '@daoyuan/script-review/testing/script-fixtures';
import { scriptReviewRunnerOutputCodec } from '@daoyuan/script-review/workflow/sandbox';

import type { ScriptReviewStageInput } from '@daoyuan/script-review/workflow/stages';
import { createScriptReviewToolStages } from '@daoyuan/script-review/workflow/tool-stages';

import { runScriptReviewJob } from './runner';

const entryId = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const input: ScriptReviewStageInput = {
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac32101',
  submissionId: '019b1022-8a8e-7a86-96e8-3d458ac32102',
  snapshotHash: 'b'.repeat(64),
  scriptEntryIds: [entryId],
};

/** The tool stages over one script, running the real runner in place of the Sandbox container. */
function stagesFor(content: string) {
  const views = new Map<string, string>();
  return createScriptReviewToolStages<string>({
    persistence: {
      readSubmissionReviewSubject: async () => ({
        ok: true,
        value: async () => ({
          ok: true,
          value: {
            summary: '',
            readme: null,
            scripts: [{ entryId, name: '', enabled: true, info: '', content, buttons: { enabled: false, buttons: [] }, data: {} }],
          },
        }),
      }),
    },
    runTransaction: (operation) => operation('transaction'),
    openSandbox: () => ({
      run: async (job) => ({
        kind: 'exited',
        exitCode: 0,
        stdout: scriptReviewRunnerOutputCodec.encodeJson(await runScriptReviewJob(job)),
      }),
      release: async () => undefined,
    }),
    derivedViews: {
      clear: async () => views.clear(),
      write: async (view, code) => {
        views.set(view.derivedViewId, code);
      },
      read: async (view) => views.get(view.derivedViewId) ?? null,
    },
  });
}

function finding(comment: ScriptReviewComment) {
  const { startLine, startColumn, endLine, endColumn } = comment.location;
  return {
    view: comment.view.kind === 'original' ? 'original' : comment.view.derivedViewId,
    title: comment.title,
    riskLevel: comment.riskLevel,
    location: [startLine, startColumn, endLine, endColumn],
  };
}

describe('Script Review tool stages over the fixture corpus', () => {
  it.each(SCRIPT_REVIEW_SCRIPT_FIXTURES)(
    'labels every $id finding with its view and location',
    async (fixture) => {
      const stages = stagesFor(fixture.content);

      const original = await stages.originalScan(input);
      const deobfuscation = await stages.deobfuscate(input);
      expect(original.outcome).toBe('succeeded');
      if (original.outcome !== 'succeeded') return;
      const derivedViews = deobfuscation.outcome === 'succeeded' ? deobfuscation.output.derivedViews : [];
      expect(deobfuscation.outcome).toBe(fixture.derivedViews.length === 0 ? 'not_applicable' : 'succeeded');
      expect(derivedViews).toEqual(fixture.derivedViews.map((derivedViewId) => ({ entryId, derivedViewId })));

      const derived = derivedViews.length === 0 ? null : await stages.derivedScan({ ...input, derivedViews });
      const derivedComments = derived?.outcome === 'succeeded' ? derived.output.comments : [];
      expect(derived?.outcome ?? 'succeeded').toBe('succeeded');
      expect([...original.output.comments, ...derivedComments].map(finding)).toEqual(fixture.findings);

      // Every comment is a valid report comment from JS-X-Ray, citing the view its stage examined.
      for (const comment of [...original.output.comments, ...derivedComments]) {
        expect(scriptReviewCommentSchema.safeParse(comment).success).toBe(true);
        expect(comment.source).toBe('js-x-ray');
      }
      expect(original.output.comments.every(({ view }) => view.kind === 'original')).toBe(true);
      expect(derivedComments.every(({ view }) => view.kind === 'derived')).toBe(true);
    },
  );

  it('quotes the located code as the comment snippet', async () => {
    const original = await stagesFor(scriptReviewScriptFixture('remote-code-loading').content).originalScan(input);

    expect(original).toMatchObject({
      outcome: 'succeeded',
      output: {
        comments: [
          { snippet: "'https://cdn.example-themes.top/helper.js'", evidence: 'demonstrated', source: 'js-x-ray' },
          { snippet: 'eval(code)', explanation: expect.stringContaining('Value: eval') },
          { snippet: "'http://203.0.113.7/theme.js'" },
        ],
      },
    });
  });
});
