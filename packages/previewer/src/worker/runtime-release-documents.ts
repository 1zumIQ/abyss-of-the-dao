import { DAOYUAN_CORE_ID, workshopTextBaseVersion } from '@daoyuan/domain/entry-patch';
import { assertRegistryPreviewClosureBudgetUsageV1 } from '@daoyuan/domain/registry/snapshot';
import { workshopTavernReleaseCoordinateKeyV1 } from '@daoyuan/domain/tavern';
import { pinnedRegistryLookupV1 } from '@daoyuan/previewer/domain/pinned-registry';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  composeHydratedReleaseDocumentEvidenceV1,
  hydrateExactReleaseDocumentClosureV1,
  hydratedReleaseLookup,
  previewReleaseEntries,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';

import { localPreviewReplacementOriginal } from '@daoyuan/previewer/domain/replacements';
import type { WorkshopPreviewReplacementSession } from './runtime-replacements';
import type { WorkshopPreviewWorkerRequest } from './protocol';
import { workshopPreviewEvidenceSelections } from './runtime-actual-state';
import { CardAnalysisError, PackageSelectionError } from './runtime-errors';
import type { WorkshopPreviewRegistryState } from './runtime-registry';

type ReleaseSelection = Readonly<{ packageId: string; version: string }>;

type PendingReleaseDocumentResource = Readonly<{
  packageId: string;
  version: string;
  url: string;
  byteLength: number;
}>;

type PendingReleaseDocumentHydrationBase = Readonly<{
  requestId: string;
  sessionEpoch: number;
  registry: WorkshopPreviewRegistryState;
  selections: readonly ReleaseSelection[];
  resources: readonly PendingReleaseDocumentResource[];
  // Releases already verified under this Index; only the rest are hydrated.
  reused: HydratedReleaseDocumentClosureV1 | null;
  // A second batch can prove historical originals, never more providers.
  history?: {
    selected: HydratedReleaseDocumentClosureV1;
    core: WorkshopPreviewReplacementSession['core'];
    bodyHashes: Map<string, string>;
  };
}>;

/**
 * A fetch plan awaiting its release documents. The proposal lane carries the
 * commit that resumes once they hydrate; this module never inspects it.
 */
export type PendingReleaseDocumentHydration<Proposal> =
  | (PendingReleaseDocumentHydrationBase & Readonly<{ lane: 'actual' }>)
  | (PendingReleaseDocumentHydrationBase & Readonly<{
      lane: 'proposal';
      proposal: Proposal | null;
    }>);

export type WorkshopPreviewReleaseDocumentFetchPlan = Readonly<{
  kind: 'release-document-fetch-plan';
  requestId: string;
  resources: readonly Readonly<{ url: string; byteLength: number }>[];
}>;

/** The releases the actual lane fetches, in a stable order. */
export function workshopPreviewActualReleaseDocumentSelections(
  session: Readonly<{
    snapshot: LocalSnapshotV1 | null;
    binding: LocalCardManifestBindingV1 | null;
    recognition: InstalledPackageRecognitionV1 | null;
    actualReleases: ReadonlyMap<string, string>;
  }>,
): readonly ReleaseSelection[] {
  if (!session.snapshot || !session.binding || !session.recognition) {
    throw new CardAnalysisError();
  }
  return [...workshopPreviewEvidenceSelections(session)].sort((left, right) => (
    compareUtf16CodeUnits(left.packageId, right.packageId)
      || compareUtf16CodeUnits(left.version, right.version)
  ));
}

/**
 * The releases of a verified closure that are still valid evidence: the
 * pinned Index fixes each release document's hash, so a release verified
 * under the same Index identity needs no second read.
 */
function verifiedReleaseKeys(
  closure: HydratedReleaseDocumentClosureV1 | null,
  registry: WorkshopPreviewRegistryState,
) {
  if (
    closure === null
    || closure.registryIndexIdentity.sha256 !== registry.index.identity.sha256
    || closure.registryIndexIdentity.byteLength !== registry.index.identity.byteLength
  ) {
    return hydratedReleaseLookup(null);
  }
  return hydratedReleaseLookup(closure);
}

/**
 * Only selected declarations whose owner body changed need another release.
 * The actual lane can contain physical debris alongside the Ledger version.
 */
export function workshopPreviewTextBaseRequests(
  closure: HydratedReleaseDocumentClosureV1,
  core: WorkshopPreviewReplacementSession['core'],
  registry: WorkshopPreviewRegistryState,
  installed?: ReadonlyMap<string, string>,
) {
  const owners = new Map(closure.releases
    .filter(item => !installed || installed.get(item.packageId) === item.version)
    .map(item => [item.packageId, item]));
  const bodyHashes = new Map<string, string>();
  const cards = new Map<string, Set<string>>();
  const releases = new Map<string, ReleaseSelection>();
  const lookup = pinnedRegistryLookupV1(registry.index.current);
  let bytes = closure.usage.releaseDocumentBytes;
  for (const { document } of owners.values()) {
    for (const { target, textPatch } of previewReleaseEntries(document).replacements) {
      if (!textPatch) continue;
      const { packageId, entryId } = target;
      const builtin = packageId === DAOYUAN_CORE_ID;
      const version = workshopTextBaseVersion(
        localPreviewReplacementOriginal({ core, owners, target }),
        builtin ? core?.version : owners.get(packageId)?.version, textPatch, bodyHashes,
      );
      if (!version) continue;
      if (builtin) {
        if (core?.history.get(version)?.has(entryId)) continue;
        const ids = cards.get(version) ?? new Set<string>();
        ids.add(entryId);
        cards.set(version, ids);
      } else {
        const key = workshopTavernReleaseCoordinateKeyV1(packageId, version);
        if (releases.has(key) || hydratedReleaseLookup(closure).has(key)) continue;
        const pkg = lookup.registryPackage(packageId);
        const release = pkg && lookup.release(pkg, version);
        if (!release || !('releaseDocument' in release)) continue;
        releases.set(key, { packageId, version });
        bytes += release.releaseDocument.byteLength;
      }
    }
  }
  if (releases.size) assertRegistryPreviewClosureBudgetUsageV1({
    ...closure.usage, releases: closure.usage.releases + releases.size, releaseDocumentBytes: bytes,
  });
  return { cards, releases: [...releases.values()], bodyHashes };
}

/**
 * Session-owned public document evidence, independent of card/proposal state.
 * Retain only the latest committed closure, bounded by the closure profile;
 * importing another snapshot may reuse its documents, never its selections.
 */
export class WorkshopPreviewReleaseDocuments<Proposal> {
  #verified: HydratedReleaseDocumentClosureV1 | null = null;

  retain(closure: HydratedReleaseDocumentClosureV1 | null): void {
    if (closure !== null) this.#verified = closure;
  }

  /** On reimport, keep evidence for the installed releases and their signed bases. */
  retainInstalled(installed: readonly ReleaseSelection[]): void {
    if (!this.#verified) return;
    const available = hydratedReleaseLookup(this.#verified);
    const keep = new Set<string>();
    for (const { packageId, version } of installed) {
      const key = workshopTavernReleaseCoordinateKeyV1(packageId, version);
      const release = available.get(key);
      if (!release) continue;
      keep.add(key);
      for (const { target, textPatch } of previewReleaseEntries(release.document).replacements) {
        if (!textPatch || target.packageId === DAOYUAN_CORE_ID) continue;
        const base = workshopTavernReleaseCoordinateKeyV1(target.packageId, textPatch.baseVersion);
        if (available.has(base)) keep.add(base);
      }
    }
    const selections = [...keep].map(key => available.get(key)!);
    if (selections.length === 0) this.clear();
    else if (selections.length < available.size) {
      this.#verified = composeHydratedReleaseDocumentEvidenceV1({ sources: [this.#verified], selections });
    }
  }

  clear(): void {
    this.#verified = null;
  }

  prepare(
    input: Readonly<{
      requestId: string;
      sessionEpoch: number;
      registry: WorkshopPreviewRegistryState;
      selections: readonly ReleaseSelection[];
      lane: PendingReleaseDocumentHydration<Proposal>['lane'];
      proposal: Proposal | null;
    }>,
  ): Readonly<{
    hydration: PendingReleaseDocumentHydration<Proposal>;
    fetchPlan: WorkshopPreviewReleaseDocumentFetchPlan;
  }> {
    const { registry, selections } = input;
    const verified = verifiedReleaseKeys(this.#verified, registry);
    const resources: PendingReleaseDocumentResource[] = [];
    const lookup = pinnedRegistryLookupV1(registry.index.current);
    for (const selection of selections) {
      if (verified.has(workshopTavernReleaseCoordinateKeyV1(selection.packageId, selection.version))) continue;
      const pkg = lookup.registryPackage(selection.packageId);
      const release = pkg && lookup.release(pkg, selection.version);
      if (!release) throw new PackageSelectionError();
      if (!('releaseDocument' in release)) continue;
      resources.push(Object.freeze({
        packageId: selection.packageId,
        version: selection.version,
        url: new URL(
          release.releaseDocument.pathname,
          registry.descriptor.contentBaseUrl,
        ).toString(),
        byteLength: release.releaseDocument.byteLength,
      }));
    }
    const hydration = {
      requestId: input.requestId,
      sessionEpoch: input.sessionEpoch,
      registry,
      selections: Object.freeze(selections.map((selection) => (
        Object.freeze({ ...selection })
      ))),
      resources: Object.freeze(resources),
      reused: verified.size > 0 ? this.#verified : null,
    } as const;
    return {
      hydration: input.lane === 'proposal'
        ? Object.freeze({ ...hydration, lane: input.lane, proposal: input.proposal })
        : Object.freeze({ ...hydration, lane: input.lane }),
      fetchPlan: Object.freeze({
        kind: 'release-document-fetch-plan',
        requestId: input.requestId,
        resources: Object.freeze(resources.map(({ url, byteLength }) => (
          Object.freeze({ url, byteLength })
        ))),
      }),
    };
  }
}

/**
 * Checks fetched release documents against the pending hydration they
 * answer, then hydrates them. The runtime commits the closure behind its
 * fence, on the lane the hydration names.
 */
export async function hydrateWorkshopPreviewReleaseDocuments<Proposal>(
  request: Extract<WorkshopPreviewWorkerRequest, {
    kind: 'complete-release-documents' | 'complete-actual-release-documents';
  }>,
  pending: PendingReleaseDocumentHydration<Proposal> | null,
  session: Readonly<{
    actionEpoch: number;
    registry: WorkshopPreviewRegistryState | null;
  }>,
): Promise<Readonly<{
  pending: PendingReleaseDocumentHydration<Proposal>;
  closure: HydratedReleaseDocumentClosureV1;
}>> {
  if (
    !pending
    || pending.requestId !== request.requestId
    || pending.sessionEpoch !== session.actionEpoch
    || pending.registry !== session.registry
    || pending.resources.length !== request.documents.length
    || (request.kind === 'complete-actual-release-documents')
      !== (pending.lane === 'actual')
  ) {
    throw new PackageSelectionError();
  }
  const documents = request.documents.map((document, index) => {
    const resource = pending.resources[index];
    if (!resource || document.bytes.byteLength !== resource.byteLength) {
      throw new PackageSelectionError();
    }
    return Object.freeze({
      packageId: resource.packageId,
      version: resource.version,
      bytes: document.bytes,
    });
  });
  return { pending, closure: await hydratePendingReleaseDocuments(pending, documents) };
}

/**
 * Hydrates the releases a pending fetch did not reuse, then composes them
 * with the reused ones over the whole selection.
 */
export async function hydratePendingReleaseDocuments<Proposal>(
  pending: PendingReleaseDocumentHydration<Proposal>,
  documents: Parameters<typeof hydrateExactReleaseDocumentClosureV1>[0]['documents'],
): Promise<HydratedReleaseDocumentClosureV1> {
  const reused = hydratedReleaseLookup(pending.reused);
  const selections = pending.reused === null ? pending.selections
    : pending.selections.filter(({ packageId, version }) => !reused.has(workshopTavernReleaseCoordinateKeyV1(packageId, version)));
  if (!selections.length && pending.reused && !documents.length) {
    return composeHydratedReleaseDocumentEvidenceV1({ sources: [pending.reused], selections: pending.selections });
  }
  const closure = await hydrateExactReleaseDocumentClosureV1({
    index: pending.registry.index, selections, documents, lane: pending.history ? 'actual' : pending.lane,
  });
  return pending.reused === null
    ? closure
    : composeHydratedReleaseDocumentEvidenceV1({
        sources: [pending.reused, closure],
        selections: pending.selections,
      });
}
