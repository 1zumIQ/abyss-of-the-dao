import 'server-only';

import { evaluateSubmissionReplacement } from '@daoyuan/domain/submission/content';
import type { WorkshopEntryContent, WorkshopReleasedReplacementEntry, WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { isWorkshopScriptEntry, workshopReplacementEntries } from '@daoyuan/domain/entry-content/facts';
import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type {
  ScriptReviewPersistenceResult,
  ScriptReviewReplacementOriginal,
  ScriptReviewReplacementOriginalReader,
} from './persistence';

export type ScriptReviewScriptBody = WorkshopEntryContent<'script'>;

export type ScriptReviewReplacementContent = Readonly<{
  entries: Readonly<Record<string, WorkshopReleasedReplacementEntry | { type: WorkshopEntryKind; operation?: 'add' | undefined }>>;
}>;

function failure<Value>(
  code: 'data_integrity' | 'replacement_original_unavailable' | 'replacement_patch_invalid',
  cause?: unknown,
): ScriptReviewPersistenceResult<Value> {
  return Object.freeze({ ok: false, code, ...(cause === undefined ? {} : { cause }) });
}

/**
 * The patched body of every script replacement of the frozen content, by entry
 * ID. Each patch is evaluated on its own copy of its target's exact published
 * original, as preview and installation evaluate it, and the result must keep
 * the script's identity and be a valid script body. Analysis fails closed:
 * an unavailable original or a patch that does not apply fails the whole
 * read, never falling back to the bare patch or skipping the entry.
 */
export const readScriptReviewReplacementBodies = Effect.fn('script-review.read-replacement-bodies')(function* (
  submissionId: string,
  content: ScriptReviewReplacementContent,
  readOriginal: ScriptReviewReplacementOriginalReader | undefined,
): Effect.fn.Return<ScriptReviewPersistenceResult<Readonly<Record<string, ScriptReviewScriptBody>>>, unknown> {
  const targets = workshopReplacementEntries(content.entries).flatMap(([entryId, entry]) =>
    isWorkshopScriptEntry(entry) ? [[entryId, entry] as const] : []);
  if (targets.length === 0) return Object.freeze({ ok: true, value: Object.freeze({}) });
  if (readOriginal === undefined) {
    return failure('replacement_original_unavailable', new Error('Script Review cannot read replacement originals'));
  }
  // Each declaration runs independently against the same frozen target.
  const originals = new Map<string, Extract<ScriptReviewReplacementOriginal, { status: 'available' }>>();
  const bodies: Record<string, ScriptReviewScriptBody> = {};
  for (const [entryId, entry] of targets) {
    const key = workshopEntryPatchTargetKey(entry.target);
    const original = originals.get(key) ?? (yield* portStep(() => readOriginal({ submissionId, target: entry.target })).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((cause) => Effect.succeed<ScriptReviewReplacementOriginal | Readonly<{ status: 'failed'; cause: unknown }>>(
        { status: 'failed', cause },
      )),
    ));
    if (original.status !== 'available') {
      return failure('replacement_original_unavailable', 'cause' in original ? original.cause : undefined);
    }
    originals.set(key, original);
    const result = evaluateSubmissionReplacement(entry, original);
    if (!result) return failure('replacement_original_unavailable');
    const evaluated = result.evaluation;
    if (!evaluated.ok) return failure('replacement_patch_invalid', evaluated.failure);
    bodies[entryId] = evaluated.content;
  }
  return Object.freeze({ ok: true, value: Object.freeze(bodies) });
});
