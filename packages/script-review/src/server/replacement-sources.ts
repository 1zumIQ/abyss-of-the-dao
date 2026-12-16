import 'server-only';

import {
  workshopPatchedEntryContentSchemaAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  workshopEntryIdentityPointers,
  workshopScriptEntryIds,
} from '@daoyuan/domain/entry-content/facts';
import {
  evaluateWorkshopEntryPatch,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type {
  ScriptReviewPersistenceResult,
  ScriptReviewReplacementOriginal,
  ScriptReviewReplacementOriginalReader,
  ScriptReviewSubjectScript,
} from './persistence';

/** A script body as Entry Content stores it; a patched replacement yields the same shape. */
export type ScriptReviewScriptBody = Omit<ScriptReviewSubjectScript, 'entryId' | 'buttons'> & Readonly<{
  button: ScriptReviewSubjectScript['buttons'];
}>;

type ScriptReplacement = Readonly<{
  type: 'script';
  operation: 'replace';
  target: WorkshopEntryPatchTarget;
  patch: readonly WorkshopEntryPatchOperation[];
}>;

/** The frozen submission facts a script replacement is evaluated from. */
export type ScriptReviewReplacementContent = Readonly<{
  contentVersion: WorkshopEntryContentVersion;
  entries: Readonly<Record<string, Readonly<{ type: string }>>>;
  dependencies: Readonly<Record<string, string>>;
}>;

function failure<Value>(
  code: 'data_integrity' | 'replacement_original_unavailable' | 'replacement_patch_invalid',
  cause?: unknown,
): ScriptReviewPersistenceResult<Value> {
  return Object.freeze({ ok: false, code, ...(cause === undefined ? {} : { cause }) });
}

/** The script entries of the content that patch an existing script, by entry ID. */
export function scriptReviewReplacementEntryIds(content: Pick<ScriptReviewReplacementContent, 'entries'>): readonly string[] {
  return workshopScriptEntryIds(content.entries as Parameters<typeof workshopScriptEntryIds>[0])
    .filter((entryId) => isWorkshopReplacementEntry(content.entries[entryId]!));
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
  const entryIds = scriptReviewReplacementEntryIds(content);
  if (entryIds.length === 0) return Object.freeze({ ok: true, value: Object.freeze({}) });
  if (readOriginal === undefined) {
    return failure('replacement_original_unavailable', new Error('Script Review cannot read replacement originals'));
  }
  const contentSchema = workshopPatchedEntryContentSchemaAt(content.contentVersion, 'script', 'authored');
  const identityPointers = workshopEntryIdentityPointers('script');
  const bodies: Record<string, ScriptReviewScriptBody> = {};
  for (const entryId of entryIds) {
    const entry = content.entries[entryId] as ScriptReplacement;
    const ownerRange = Object.hasOwn(content.dependencies, entry.target.packageId)
      ? content.dependencies[entry.target.packageId]
      : undefined;
    // Submission Content requires a direct dependency on every target owner.
    if (ownerRange === undefined) {
      return failure('data_integrity', new Error(`Script replacement ${entryId} has no dependency on its target owner`));
    }
    const original = yield* portStep(() => readOriginal({ submissionId, target: entry.target, ownerRange })).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((cause) => Effect.succeed<ScriptReviewReplacementOriginal | Readonly<{ status: 'failed'; cause: unknown }>>(
        { status: 'failed', cause },
      )),
    );
    if (original.status !== 'available') {
      return failure('replacement_original_unavailable', 'cause' in original ? original.cause : undefined);
    }
    // An original that is not a valid script body cannot be the target of a script replacement.
    if (!contentSchema.safeParse(original.content).success) {
      return failure('replacement_original_unavailable', new Error(`The original of script replacement ${entryId} is not a script body`));
    }
    const evaluated = evaluateWorkshopEntryPatch({
      original: original.content as WorkshopEntryPatchJson,
      patch: entry.patch,
      identityPointers,
      contentSchema,
    });
    if (!evaluated.ok) return failure('replacement_patch_invalid', evaluated.failure);
    bodies[entryId] = evaluated.content as unknown as ScriptReviewScriptBody;
  }
  return Object.freeze({ ok: true, value: Object.freeze(bodies) });
});
