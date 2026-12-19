import { describe, expect, it, vi } from 'vitest';

import type { ScriptReviewScriptSource } from '@daoyuan/script-review/server/persistence';

import { readScriptReviewStageSources, readScriptReviewSubject } from './script-sources';
import type { ScriptReviewStageInput } from './stages';
import { runPromise } from '@daoyuan/effect-kit/run';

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
    persistence: { readSubmissionScripts: opened, readSubmissionReviewSubject: opened },
    runTransaction: <Result>(operation: (transaction: string) => Promise<Result>) => operation('transaction'),
  };
}

const sources: readonly ScriptReviewScriptSource[] = [
  { entryId: added, content: 'render();' },
  { entryId: replacement, content: 'patched();' },
];

describe('Script Review stage sources', () => {
  it('returns sources that cover every script entry, replacements included', async () => {
    await expect(runPromise(readScriptReviewStageSources(reader({ ok: true, value: sources }), input)))
      .resolves.toEqual({ ok: true, value: sources });
  });

  it('refuses sources that omit a replacement the precheck verified', async () => {
    await expect(runPromise(readScriptReviewStageSources(reader({ ok: true, value: [sources[0]] }), input)))
      .resolves.toMatchObject({ ok: false, failure: { code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE' } });
    const subject = { summary: '', readme: null, scripts: [{ entryId: added }] };
    await expect(runPromise(readScriptReviewSubject(reader({ ok: true, value: subject }), input)))
      .resolves.toMatchObject({ ok: false, failure: { code: 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE' } });
  });

  it.each([
    ['replacement_original_unavailable', 'SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE'],
    ['replacement_patch_invalid', 'SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID'],
    ['data_integrity', 'SCRIPT_REVIEW_SOURCE_UNAVAILABLE'],
  ] as const)('names a %s read as its finite failure', async (code, failureCode) => {
    await expect(runPromise(readScriptReviewSubject(reader({ ok: false, code }), input)))
      .resolves.toMatchObject({ ok: false, failure: { code: failureCode } });
  });
});
