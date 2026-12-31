import type { CardOriginalsLoad } from '@daoyuan/card-data/card-originals';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { workshopEntryPatchDeclarationRef, type WorkshopEntryPatchDeclarationRef, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  workshopTavernObservableHashV1,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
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
}>;

export type BuiltinOf<Kind extends CardBuiltinEntry['kind']> = Extract<CardBuiltinEntry, { kind: Kind }>;

export type CoreKindOriginal<Definition extends CardBuiltinEntry> = (input: Readonly<{
  definition: Definition;
  capture: CoreCapture;
  target: WorkshopTavernReplacementTargetV1;
  /** The read of the card's published originals; undefined when no reader serves them. */
  originals: CardOriginalsLoad | undefined;
}>) => Effect.Effect<{ original: WorkshopEntryPatchJson; record: CoreReplacementRecord }, unknown>;

const CONTRIBUTOR_EVIDENCE_LIMIT = 8;

export function replacementFailure(
  reason: Extract<FailureReason, `replacement-${string}`> | 'host-capability-unavailable',
  message: string,
  target: WorkshopTavernReplacementTargetV1,
  detail: Omit<ReplacementEvidence, 'kind' | 'target' | 'contributors' | 'omittedContributorCount'> & {
    contributors?: readonly WorkshopEntryPatchDeclarationRef[];
    cause?: unknown;
  } = {},
): never {
  const contributors = detail.contributors ?? [];
  const evidence: ReplacementEvidence = {
    kind: 'replacement',
    target: { packageId: target.packageId, entryId: target.entryId },
    ...(detail.pointer === undefined ? {} : { pointer: detail.pointer }),
    ...(detail.line && { line: detail.line }),
    ...(detail.failure && { failure: detail.failure }),
    ...(detail.baseVersion && { baseVersion: detail.baseVersion }),
    contributors: contributors.slice(0, CONTRIBUTOR_EVIDENCE_LIMIT).map(workshopEntryPatchDeclarationRef),
    omittedContributorCount: Math.max(0, contributors.length - CONTRIBUTOR_EVIDENCE_LIMIT),
  };
  return targetMaterializationFailure(
    'replacements',
    reason,
    message,
    { packageId: target.packageId, entryId: target.entryId },
    evidence,
    detail.cause,
  );
}

/** A built-in entry's verified published original, when the read has one. */
export function publishedOriginal(
  originals: CardOriginalsLoad | undefined,
  entryId: string,
): WorkshopEntryPatchJson | undefined {
  return originals?.status === 'loaded' ? originals.originals.get(entryId) : undefined;
}

/** Refuses a target whose original could not be read. A later attempt can succeed. */
export function originalUnreachable(target: WorkshopTavernReplacementTargetV1, cause: Error): never {
  return replacementFailure(
    'replacement-original-unreachable', 'The published originals could not be read', target, { cause },
  );
}

/**
 * Refuses a built-in target that has no verified original and whose captured
 * record is not it either. A failed read says nothing about local edits, so it
 * is the reason when there was one.
 */
export function originalUnavailable(
  target: WorkshopTavernReplacementTargetV1,
  originals: CardOriginalsLoad | undefined,
  message: string,
): never {
  return originals?.status === 'unavailable'
    ? originalUnreachable(target, originals.error)
    : replacementFailure('replacement-original-unavailable', message, target);
}

export const observableHash = (entry: WorkshopTavernObservableEntryV1) => (
  Effect.promise(() => workshopTavernObservableHashV1(entry))
);

/** Restores a published original from a Tavern value; a value no content projects to has none. */
export function restoredOriginal(
  target: WorkshopTavernReplacementTargetV1,
  restore: () => unknown,
): WorkshopEntryPatchJson {
  try {
    return restore() as WorkshopEntryPatchJson;
  } catch (cause) {
    return replacementFailure(
      'replacement-original-unavailable', 'The original of the built-in entry cannot be restored', target, { cause },
    );
  }
}
