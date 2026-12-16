import 'server-only';

import * as Effect from 'effect/Effect';

import {
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryLabel,
  type WorkshopEntryFactSource,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import {
  DAOYUAN_CORE_ID,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type { WorkshopCoreOriginal, WorkshopCoreOriginalRequest } from './core-originals';

/** One entry an exact owner version offers as a replacement target. */
type WorkshopReplacementTargetEntry = Readonly<{
  entryId: string;
  kind: WorkshopEntryKind;
  label: string;
}>;

/** One exact release the current Registry lists, with its verified ReleaseDocument. */
export type WorkshopReplacementOwnerRelease = Readonly<{
  availability: 'available' | 'yanked';
  document: ReleaseDocument;
}>;

/**
 * Where originals come from. Built-in entries come from the registered card
 * source of the exact core version; package entries from the verified
 * ReleaseDocument of the exact owner release. A source throws only when it
 * cannot answer now (a failed fetch or database read); an answer it can
 * never give is `null` or `unavailable`.
 */
export type WorkshopReplacementOriginalSources = Readonly<{
  readCoreOriginal(request: WorkshopCoreOriginalRequest): Promise<WorkshopCoreOriginal>;
  /** The built-in entries of an exact published core version, or null when that version is not published. */
  listCoreEntries(coreVersion: string): Promise<readonly WorkshopReplacementTargetEntry[] | null>;
  /** One exact release the current Registry lists, or null when it lists no such release. */
  loadRelease(identity: Readonly<{ packageId: string; version: string }>): Promise<WorkshopReplacementOwnerRelease | null>;
}>;

/**
 * Which package releases may supply an original. Authoring and validation
 * read only available releases. Review and Script Review read the release
 * their frozen catalog chose even after it is yanked, so one submission
 * always shows the same original.
 */
type WorkshopReplacementReleaseScope = 'available' | 'listed';

type WorkshopReplacementOriginalUnavailableReason =
  | 'owner-version-unavailable'
  | 'target-missing'
  | 'target-is-replacement';

export type WorkshopReplacementOriginalResult =
  | Readonly<{ status: 'available'; kind: WorkshopEntryKind; ownerVersion: string; content: WorkshopEntryPatchJson }>
  | Readonly<{ status: 'unavailable'; reason: WorkshopReplacementOriginalUnavailableReason; detail: string }>;

type WorkshopReplacementTargetsResult =
  | Readonly<{ status: 'available'; entries: readonly WorkshopReplacementTargetEntry[] }>
  | Readonly<{ status: 'unavailable'; reason: 'owner-version-unavailable'; detail: string }>;

/**
 * The one reader of replacement originals every server-side consumer
 * adapts: authoring, validation, Review and Script Review.
 */
export type WorkshopReplacementOriginalReader = Readonly<{
  read(input: Readonly<{
    target: WorkshopEntryPatchTarget;
    ownerVersion: string;
    releases: WorkshopReplacementReleaseScope;
  }>): Promise<WorkshopReplacementOriginalResult>;
  /** The additions of one exact owner version; a package's in key order, the core's in manifest order. */
  listTargets(input: Readonly<{ ownerId: string; ownerVersion: string }>): Promise<WorkshopReplacementTargetsResult>;
}>;

function unavailable(
  reason: WorkshopReplacementOriginalUnavailableReason,
  detail: string,
): WorkshopReplacementOriginalResult {
  return Object.freeze({ status: 'unavailable', reason, detail });
}

function targetName(target: WorkshopEntryPatchTarget, ownerVersion: string): string {
  return `${target.packageId}@${ownerVersion} entry ${target.entryId}`;
}

const readCoreOriginal = Effect.fn('workshop.replacement-originals.read-core')(function* (
  sources: WorkshopReplacementOriginalSources,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
): Effect.fn.Return<WorkshopReplacementOriginalResult, unknown> {
  const entries = yield* portStep(() => sources.listCoreEntries(ownerVersion));
  if (entries === null) return unavailable('owner-version-unavailable', `Core ${ownerVersion} is not a published card version`);
  const entry = entries.find(({ entryId }) => entryId === target.entryId);
  if (entry === undefined) return unavailable('target-missing', `${targetName(target, ownerVersion)} does not exist`);
  const original = yield* portStep(() => sources.readCoreOriginal({ coreVersion: ownerVersion, entryId: target.entryId }));
  if (original.status === 'unavailable') {
    return unavailable('owner-version-unavailable', `${targetName(target, ownerVersion)} has no verified original: ${original.reason}`);
  }
  if (original.kind !== entry.kind) {
    return unavailable('owner-version-unavailable', `${targetName(target, ownerVersion)} source is not a ${entry.kind} entry`);
  }
  return Object.freeze({ status: 'available', kind: original.kind, ownerVersion, content: original.content });
});

const readPackageOriginal = Effect.fn('workshop.replacement-originals.read-package')(function* (
  sources: WorkshopReplacementOriginalSources,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
  scope: WorkshopReplacementReleaseScope,
): Effect.fn.Return<WorkshopReplacementOriginalResult, unknown> {
  const release = yield* portStep(() => sources.loadRelease({ packageId: target.packageId, version: ownerVersion }));
  if (release === null) {
    return unavailable('owner-version-unavailable', `${target.packageId}@${ownerVersion} is not a release of the current Registry`);
  }
  if (scope === 'available' && release.availability !== 'available') {
    return unavailable('owner-version-unavailable', `${target.packageId}@${ownerVersion} is ${release.availability}`);
  }
  const entries = release.document.entries;
  const entry = Object.hasOwn(entries, target.entryId) ? entries[target.entryId] : undefined;
  if (entry === undefined) return unavailable('target-missing', `${targetName(target, ownerVersion)} does not exist`);
  if (isWorkshopReplacementEntry(entry)) {
    return unavailable('target-is-replacement', `${targetName(target, ownerVersion)} is itself a replacement`);
  }
  const added = entry as Readonly<{ type: WorkshopEntryKind; content: WorkshopEntryPatchJson }>;
  return Object.freeze({ status: 'available', kind: added.type, ownerVersion, content: structuredClone(added.content) });
});

function releaseTargets(document: ReleaseDocument): readonly WorkshopReplacementTargetEntry[] {
  return Object.freeze(workshopAddedEntries(document.entries).map(([entryId, entry]) => Object.freeze({
    entryId,
    kind: entry.type,
    label: workshopEntryLabel(entry as unknown as WorkshopEntryFactSource),
  })));
}

const listTargets = Effect.fn('workshop.replacement-originals.list-targets')(function* (
  sources: WorkshopReplacementOriginalSources,
  ownerId: string,
  ownerVersion: string,
): Effect.fn.Return<WorkshopReplacementTargetsResult, unknown> {
  if (ownerId === DAOYUAN_CORE_ID) {
    const entries = yield* portStep(() => sources.listCoreEntries(ownerVersion));
    return entries === null
      ? { status: 'unavailable', reason: 'owner-version-unavailable', detail: `Core ${ownerVersion} is not a published card version` }
      : { status: 'available', entries };
  }
  const release = yield* portStep(() => sources.loadRelease({ packageId: ownerId, version: ownerVersion }));
  if (release === null || release.availability !== 'available') {
    return {
      status: 'unavailable',
      reason: 'owner-version-unavailable',
      detail: `${ownerId}@${ownerVersion} is not an available release`,
    };
  }
  return { status: 'available', entries: releaseTargets(release.document) };
});

/** Composes the reader of exact replacement originals over its sources. */
export function createWorkshopReplacementOriginalReader(
  sources: WorkshopReplacementOriginalSources,
): WorkshopReplacementOriginalReader {
  return Object.freeze({
    read: promiseFunction(({ target, ownerVersion, releases }: Parameters<WorkshopReplacementOriginalReader['read']>[0]) => (
      target.packageId === DAOYUAN_CORE_ID
        ? readCoreOriginal(sources, target, ownerVersion)
        : readPackageOriginal(sources, target, ownerVersion, releases)
    )),
    listTargets: promiseFunction(({ ownerId, ownerVersion }: Parameters<WorkshopReplacementOriginalReader['listTargets']>[0]) => (
      listTargets(sources, ownerId, ownerVersion)
    )),
  });
}
