import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchDeclarationRef, WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  workshopTavernObservableHashPayloadV1,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernHostWorldbookEntry } from '../../domain';
import { targetMaterializationFailure, type FailureReason, type ReplacementEvidence } from '../support';

/** The captured built-in record a core target writes in place. */
export type CoreReplacementRecord =
  | Readonly<{ kind: 'script'; script: WorkshopTavernObservedScriptV1 }>
  | Readonly<{ kind: 'regex'; regex: WorkshopTavernObservedRegexV1 }>
  | Readonly<{ kind: 'worldbook'; worldbookName: string; entry: WorkshopTavernHostWorldbookEntry }>;

/** Native records and ownership evidence shared by all built-in targets of one capture. */
export type CoreCapture = Readonly<{
  regexes: ReadonlyMap<string, Readonly<{ regex: WorkshopTavernObservedRegexV1 }> | null>;
  primary: string | null;
  primaryEntry(name: string, uid: number): WorkshopTavernHostWorldbookEntry | null | undefined;
  scripts: ReadonlyMap<string, WorkshopTavernObservedScriptV1 | null>;
  managedScripts: ReadonlyMap<string, unknown> | undefined;
}>;

export type BuiltinOf<Kind extends CardBuiltinEntry['kind']> = Extract<CardBuiltinEntry, { kind: Kind }>;

export type CoreKindOriginal<Definition extends CardBuiltinEntry> = (input: Readonly<{
  definition: Definition;
  capture: CoreCapture;
  target: WorkshopTavernReplacementTargetV1;
  published: WorkshopEntryPatchJson | undefined;
}>) => Effect.Effect<{ original: WorkshopEntryPatchJson; record: CoreReplacementRecord }, unknown>;

const CONTRIBUTOR_EVIDENCE_LIMIT = 8;

export function replacementFailure(
  reason: Extract<FailureReason, `replacement-${string}`> | 'host-capability-unavailable',
  message: string,
  target: WorkshopTavernReplacementTargetV1,
  detail: Omit<ReplacementEvidence, 'kind' | 'target' | 'contributors' | 'omittedContributorCount'> & {
    contributors?: readonly WorkshopEntryPatchDeclarationRef[];
  } = {},
): never {
  const contributors = detail.contributors ?? [];
  const evidence: ReplacementEvidence = {
    kind: 'replacement',
    target: { packageId: target.packageId, entryId: target.entryId },
    ...(detail.pointer === undefined ? {} : { pointer: detail.pointer }),
    ...(detail.line && { line: detail.line }),
    ...(detail.mismatchedBase && { mismatchedBase: detail.mismatchedBase }),
    ...(detail.alignmentLimit && { alignmentLimit: detail.alignmentLimit }),
    ...(detail.baseVersion && { baseVersion: detail.baseVersion }),
    contributors: contributors.slice(0, CONTRIBUTOR_EVIDENCE_LIMIT).map(({ packageId, version, entryId }) => (
      { packageId, version, entryId }
    )),
    omittedContributorCount: Math.max(0, contributors.length - CONTRIBUTOR_EVIDENCE_LIMIT),
  };
  return targetMaterializationFailure(
    'replacements',
    reason,
    message,
    { packageId: target.packageId, entryId: target.entryId },
    evidence,
  );
}

export const observableHash = Effect.fn('tavern.controller.replacement-observable-hash')(function* (
  entry: WorkshopTavernObservableEntryV1,
) {
  const payload = encodeCanonicalJsonBytes(workshopTavernObservableHashPayloadV1(entry));
  return `sha256:${yield* Effect.promise(() => digestSha256Hex(payload))}`;
});

/** Restores a published original from a Tavern value; a value no content projects to has none. */
export function restoredOriginal(
  target: WorkshopTavernReplacementTargetV1,
  restore: () => unknown,
): WorkshopEntryPatchJson {
  try {
    return restore() as WorkshopEntryPatchJson;
  } catch (cause) {
    return replacementFailure(
      'replacement-original-unavailable',
      `The built-in entry's original cannot be restored: ${cause instanceof Error ? cause.message : 'invalid value'}`,
      target,
    );
  }
}
