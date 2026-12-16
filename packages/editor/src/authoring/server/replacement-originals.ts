import 'server-only';

import {
  workshopReplacementOriginalSchemaV1,
  workshopReplacementTargetListSchemaV1,
  type WorkshopReplacementOriginalQueryV1,
  type WorkshopReplacementOriginalV1,
  type WorkshopReplacementTargetListV1,
  type WorkshopReplacementTargetsQueryV1,
} from '@daoyuan/editor/authoring/domain';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import type { DraftReplacementOriginal } from '@daoyuan/editor/domain/entry-replacements';
import { workshopEntryLabel, type WorkshopEntryFactSource } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDraftEntry as KindedDraftEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchJson, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { requireWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** The entry kinds of the current entry-content version. */
type WorkshopEntryKind = KindedDraftEntry['type'];

/** Why an exact original cannot be read. */
export type WorkshopReplacementOriginalUnavailableReason =
  /** The owner has no available release or card version of that exact version. */
  | 'owner-version-unavailable'
  /** The owner version has no entry of that ID. */
  | 'target-missing'
  /** The entry is itself a replacement of another owner's entry, which no replacement may target. */
  | 'target-is-replacement';

export type WorkshopReplacementOriginalRead =
  | Readonly<{ status: 'available'; kind: WorkshopEntryKind; content: WorkshopEntryPatchJson }>
  | Readonly<{ status: 'unavailable'; reason: WorkshopReplacementOriginalUnavailableReason }>;

export type WorkshopReplacementTargetsRead =
  | Readonly<{
    status: 'available';
    /** The additions of the owner version, in the owner's order. */
    entries: readonly Readonly<{ entryId: string; kind: WorkshopEntryKind; label: string }>[];
  }>
  | Readonly<{ status: 'unavailable'; reason: 'owner-version-unavailable' }>;

/**
 * The narrow read port for replacement originals, which the App composition
 * implements: built-in entries from the registered card source originals of
 * the exact card version (`daoyuan.core`), package entries from the verified
 * ReleaseDocument of the exact owner release. Content is normalized Entry
 * Content of the entry's kind in its published form (images with their
 * published URLs). Both reads are of public content, so they need no Draft.
 */
export type WorkshopReplacementOriginalReader<Transaction> = Readonly<{
  read(
    transaction: Transaction,
    input: Readonly<{ target: WorkshopEntryPatchTarget; ownerVersion: string }>,
  ): Promise<WorkshopReplacementOriginalRead>;
  listTargets(
    transaction: Transaction,
    input: Readonly<{ ownerId: string; ownerVersion: string }>,
  ): Promise<WorkshopReplacementTargetsRead>;
}>;

/** A reader for compositions that have not connected originals: every read is unavailable. */
export const unavailableWorkshopReplacementOriginalReader: WorkshopReplacementOriginalReader<unknown> = Object.freeze({
  read: () => Promise.resolve({ status: 'unavailable', reason: 'owner-version-unavailable' } as const),
  listTargets: () => Promise.resolve({ status: 'unavailable', reason: 'owner-version-unavailable' } as const),
});

/** One owner version's entries by entry ID: an addition's kind and content, or a replacement. */
export type InMemoryReplacementOwnerVersion = Readonly<Record<
  string,
  Readonly<{ kind: WorkshopEntryKind; content: WorkshopEntryPatchJson }> | Readonly<{ replacement: true }>
>>;

/** An in-memory reader for tests: owners by ID, their versions by version. */
export function createInMemoryWorkshopReplacementOriginalReader(
  owners: Readonly<Record<string, Readonly<Record<string, InMemoryReplacementOwnerVersion>>>>,
): WorkshopReplacementOriginalReader<unknown> {
  return Object.freeze({
    read(_transaction, { target, ownerVersion }) {
      const entries = owners[target.packageId]?.[ownerVersion];
      const entry = entries?.[target.entryId];
      return Promise.resolve<WorkshopReplacementOriginalRead>(entries === undefined
        ? { status: 'unavailable', reason: 'owner-version-unavailable' }
        : entry === undefined
          ? { status: 'unavailable', reason: 'target-missing' }
          : 'replacement' in entry
            ? { status: 'unavailable', reason: 'target-is-replacement' }
            : { status: 'available', kind: entry.kind, content: structuredClone(entry.content) });
    },
    listTargets(_transaction, { ownerId, ownerVersion }) {
      const entries = owners[ownerId]?.[ownerVersion];
      if (entries === undefined) return Promise.resolve({ status: 'unavailable', reason: 'owner-version-unavailable' } as const);
      return Promise.resolve({
        status: 'available',
        entries: Object.entries(entries).flatMap(([entryId, entry]) => ('replacement' in entry ? [] : [{
          entryId,
          kind: entry.kind,
          label: workshopEntryLabel({ type: entry.kind, operation: 'add', content: entry.content } as unknown as WorkshopEntryFactSource),
        }])),
      } as const);
    },
  });
}

function unavailable(reason: string, target: Readonly<{ packageId: string; entryId?: string }>, ownerVersion: string): never {
  throw new WorkshopAuthoringError(
    'REPLACEMENT_ORIGINAL_UNAVAILABLE',
    'The replaced entry is unavailable at the requested owner version',
    {
      check: {
        reason: `replacement_${reason.replaceAll('-', '_')}`,
        expected: {},
        observed: { ownerId: target.packageId, entryId: target.entryId ?? null, ownerVersion },
      },
    },
  );
}

/**
 * Reads the exact original a replacement edits, or fails with
 * `REPLACEMENT_ORIGINAL_UNAVAILABLE`. A read that is not published content of
 * its kind fails closed the same way: the reader is outside this package.
 */
export function readReplacementOriginal<Transaction>(
  reader: WorkshopReplacementOriginalReader<Transaction>,
  transaction: Transaction,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Promise<WorkshopReplacementOriginalV1 & DraftReplacementOriginal> {
  return runPromise(Effect.gen(function* () {
    const read = yield* awaitPort(reader.read(transaction, { target, ownerVersion }));
    if (read.status === 'unavailable') return unavailable(read.reason, target, ownerVersion);
    const parsed = workshopReplacementOriginalSchemaV1.safeParse({
      target,
      ownerVersion,
      kind: read.kind,
      content: read.content,
    });
    if (!parsed.success) return unavailable('content-invalid', target, ownerVersion);
    return parsed.data as WorkshopReplacementOriginalV1 & DraftReplacementOriginal;
  }));
}

/** GET of one exact original for the replacement editor. */
export function readWorkshopReplacementOriginal<Transaction>(
  actor: WorkshopActor,
  transaction: Transaction,
  query: WorkshopReplacementOriginalQueryV1,
  reader: WorkshopReplacementOriginalReader<Transaction>,
): Promise<WorkshopReplacementOriginalV1> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return readReplacementOriginal(
    reader,
    transaction,
    { packageId: query.packageId, entryId: query.entryId },
    query.ownerVersion,
  );
}

/** GET of the entries one exact owner version offers as replacement targets. */
export function listWorkshopReplacementTargets<Transaction>(
  actor: WorkshopActor,
  transaction: Transaction,
  query: WorkshopReplacementTargetsQueryV1,
  reader: WorkshopReplacementOriginalReader<Transaction>,
): Promise<WorkshopReplacementTargetListV1> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  return runPromise(Effect.gen(function* () {
    const read = yield* awaitPort(reader.listTargets(transaction, query));
    if (read.status === 'unavailable') return unavailable(read.reason, { packageId: query.ownerId }, query.ownerVersion);
    return workshopReplacementTargetListSchemaV1.parse({
      ownerId: query.ownerId,
      ownerVersion: query.ownerVersion,
      entries: read.entries,
    });
  }));
}
