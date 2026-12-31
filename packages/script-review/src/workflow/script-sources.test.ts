import { describe, expect, it, vi } from 'vitest';

import { readScriptReviewStageSources, readScriptReviewSubject } from './script-sources';
import type { ScriptReviewStageInput } from './stages';
import { runPromise } from '@daoyuan/effect-kit/run';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

const added = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001';
const replacement = 'entry_019b1022-8a8e-7a86-96e8-3d458ac32002';
const input: ScriptReviewStageInput = {
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac32101',
  submissionId: '019b1022-8a8e-7a86-96e8-3d458ac32102',
  snapshotHash: 'b'.repeat(64),
  scriptEntryIds: [added, replacement],
};

function reader(read: unknown) {
  const opened = vi.fn(async () => ({ ok: true, value: async () => read }) as never);
  return {
    persistence: { readSubmissionReviewSubject: opened },
    runTransaction: <Result>(operation: (transaction: string) => Promise<Result>) => operation('transaction'),
  };
}

const script = { name: 'Round counter', enabled: true, info: '', buttons: { enabled: false, buttons: [] }, data: {} };
const subject = {
  summary: 'A small package.',
  readme: null,
  scripts: [{ entryId: added, content: 'render();', ...script }, { entryId: replacement, content: 'patched();', ...script }],
};

describe('Script Review stage sources', () => {
  it('returns sources that cover every script entry, replacements included', async () => {
    await expect(runPromise(readScriptReviewStageSources(reader({ ok: true, value: subject }), input))).resolves.toEqual({
      ok: true,
      value: [{ entryId: added, content: 'render();' }, { entryId: replacement, content: 'patched();' }],
    });
  });

  it('refuses sources that omit a replacement the precheck verified', async () => {
    const incomplete = reader({ ok: true, value: { ...subject, scripts: subject.scripts.slice(0, 1) } });
    installWorkshopFailureReporter(() => undefined);
    const refused = { ok: false, reason: 'source_unavailable', failure: { code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE' } };
    await expect(runPromise(readScriptReviewStageSources(incomplete, input))).resolves.toMatchObject(refused);
    await expect(runPromise(readScriptReviewSubject(incomplete, input))).resolves.toMatchObject(refused);
  });

  it.each([
    ['replacement_original_unavailable', 'replacement_original_unavailable', 'SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE'],
    ['replacement_patch_invalid', 'replacement_patch_invalid', 'SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID'],
    ['data_integrity', 'source_unavailable', 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE'],
  ] as const)('names a %s read by its recorded reason and finite failure', async (code, reason, failureCode) => {
    const reported = vi.fn();
    installWorkshopFailureReporter(reported);
    const cause = new Error('Private storage unavailable');
    await expect(runPromise(readScriptReviewSubject(reader({ ok: false, code, cause }), input)))
      .resolves.toMatchObject({ ok: false, reason, failure: { code: failureCode } });
    // The stage's output keeps only the finite failure, so its cause is reported here.
    expect(reported).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ stage: 'source', reason: code, cause }),
      expect.objectContaining({ level: 'warning', actionId: input.attemptId, workItemId: input.submissionId }),
      undefined,
    );
  });
});
