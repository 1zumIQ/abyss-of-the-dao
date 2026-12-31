import { isCardOwner } from '@daoyuan/content/workshop-identity';
import { workshopTextBaseReleases, workshopTextBaseVersion, type WorkshopEntryPatchTarget, type WorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { registryContentUrl } from '@daoyuan/domain/registry/authority';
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
  type ExactPackageReleaseSelectionV1 as ReleaseSelection,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';

import { localPreviewReplacementOriginal } from '@daoyuan/previewer/domain/replacements';
import type { bindInstalledReplacements, WorkshopPreviewReplacementSession } from './runtime-replacements';
import type { ReleaseDocumentFetchPlan, WorkshopPreviewWorkerRequest } from './protocol';
import { workshopPreviewEvidenceSelections } from './runtime-actual-state';
import { CardAnalysisError, PackageSelectionError } from './runtime-errors';
import { withPoolFallback, type PendingProposalCommit } from './runtime-proposal';
import type { WorkshopPreviewRegistryState } from './runtime-registry';

type FetchResource = Readonly<ReleaseDocumentFetchPlan['resources'][number]>;
type PendingReleaseDocumentResource = ReleaseSelection & FetchResource;

export type PendingReleaseDocumentHydration = Readonly<{
  proposal: PendingProposalCommit | null;
  requestId: string;
  sessionEpoch: number;
  registry: WorkshopPreviewRegistryState;
  selections: readonly ReleaseSelection[];
  resources: readonly PendingReleaseDocumentResource[];
  // Releases already verified under this Index; only the rest are hydrated.
  reused: readonly HydratedReleaseDocumentClosureV1[];
  missing: readonly ReleaseSelection[];
  // A second batch can prove historical originals, never more providers.
  history?: {
    selected: HydratedReleaseDocumentClosureV1;
    bound: ReturnType<typeof bindInstalledReplacements>;
    core: WorkshopPreviewReplacementSession['core'];
  };
}>;

export type WorkshopPreviewReleaseDocumentFetchPlan = Omit<ReleaseDocumentFetchPlan, 'actionId' | 'sessionRevision'>;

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
 * Only selected declarations whose owner body changed need another release.
 * The actual lane can contain physical debris alongside the Ledger version.
 */
export function workshopPreviewTextBaseRequests(
  closure: HydratedReleaseDocumentClosureV1,
  core: WorkshopPreviewReplacementSession['core'],
  installed: ReturnType<typeof bindInstalledReplacements> | 'proposal',
) {
  const owners = installed === 'proposal'
    ? new Map(closure.releases.map(item => [item.packageId, item]))
    : installed?.owners;
  const bodyHashes = new Map<string, string>();
  const cards = new Map<string, Set<string>>();
  const releases = new Map<string, ReleaseSelection>();
  function collect(target: WorkshopEntryPatchTarget, textPatch?: WorkshopTextPatch) {
    if (!textPatch || !owners) return;
    const { packageId, entryId } = target;
    const builtin = isCardOwner(packageId);
    const version = workshopTextBaseVersion(
      localPreviewReplacementOriginal({ core, owners, target }),
      builtin ? core?.version : owners.get(packageId)?.version, textPatch, bodyHashes,
    );
    if (!version) return;
    if (builtin) {
      const ids = cards.get(version) ?? new Set<string>();
      ids.add(entryId);
      cards.set(version, ids);
    } else {
      const key = workshopTavernReleaseCoordinateKeyV1(packageId, version);
      if (releases.has(key) || hydratedReleaseLookup(closure).has(key)) return;
      releases.set(key, { packageId, version });
    }
  }
  if (installed === 'proposal') {
    for (const { document } of closure.releases) {
      for (const entry of previewReleaseEntries(document).replacements) collect(entry.target, entry.textPatch);
    }
  } else if (installed) {
    for (const { target, declarations } of installed.groups) {
      for (const { textPatch } of declarations) collect(target, textPatch);
    }
  }
  return { cards, releases: [...releases.values()] };
}

/**
 * Session-owned public document evidence, independent of card/proposal state.
 * Retain only the latest committed closure, bounded by the closure profile;
 * importing another snapshot may reuse its documents, never its selections.
 */
export class WorkshopPreviewReleaseDocuments {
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
      // The installed analysis does not exist yet, so keep every cached base.
      for (const base of workshopTextBaseReleases(previewReleaseEntries(release.document).replacements)) {
        const baseKey = workshopTavernReleaseCoordinateKeyV1(base.packageId, base.version);
        if (available.has(baseKey)) keep.add(baseKey);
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
    input: Pick<PendingReleaseDocumentHydration, 'requestId' | 'sessionEpoch' | 'registry' | 'selections' | 'proposal' | 'history'>,
  ): Readonly<{
    hydration: PendingReleaseDocumentHydration;
    fetchPlan: WorkshopPreviewReleaseDocumentFetchPlan;
  }> {
    const { registry, history } = input;
    const selections: ReleaseSelection[] = [];
    let bytes = 0;
    // The optional solve can reuse both the committed plan and the first pass.
    // Neither changes the retained closure until the final choice commits.
    const sources = [this.#verified, input.proposal?.fallback?.closure].filter(
      (source): source is HydratedReleaseDocumentClosureV1 => source != null
        && source.registryIndexIdentity.sha256 === registry.index.identity.sha256
        && source.registryIndexIdentity.byteLength === registry.index.identity.byteLength,
    );
    const verified = sources.map(hydratedReleaseLookup);
    const missing: ReleaseSelection[] = [];
    const resources: PendingReleaseDocumentResource[] = [];
    const lookup = pinnedRegistryLookupV1(registry.index.current);
    for (const selection of input.selections) {
      const key = workshopTavernReleaseCoordinateKeyV1(selection.packageId, selection.version);
      const known = verified[0]?.get(key) ?? verified[1]?.get(key);
      if (known) {
        selections.push(selection);
        bytes += known.canonicalByteLength;
        continue;
      }
      const pkg = lookup.registryPackage(selection.packageId);
      const release = pkg && lookup.release(pkg, selection.version);
      // Missing history is diagnosed on its declaration, not as an invalid selection.
      if (history && (!release || !('releaseDocument' in release))) continue;
      if (!release) throw new PackageSelectionError('release-unavailable');
      selections.push(selection);
      missing.push(selection);
      if (!('releaseDocument' in release)) continue;
      bytes += release.releaseDocument.byteLength;
      const url = registryContentUrl(registry.descriptor.contentBaseUrl, release.releaseDocument.pathname);
      if (url === null) throw new PackageSelectionError('release-unavailable');
      resources.push(Object.freeze({
        packageId: selection.packageId,
        version: selection.version,
        url,
        byteLength: release.releaseDocument.byteLength,
      }));
    }
    if (history) {
      const { usage } = history.selected;
      assertRegistryPreviewClosureBudgetUsageV1({
        ...usage, releases: usage.releases + selections.length, releaseDocumentBytes: usage.releaseDocumentBytes + bytes,
      });
    }
    return {
      hydration: { ...input, selections, resources, missing, reused: missing.length === selections.length ? [] : sources },
      fetchPlan: Object.freeze({
        kind: 'release-document-fetch-plan',
        requestId: input.requestId,
        ...(input.proposal?.fallback && { optionalPool: true as const }),
        resources: resources.map(({ url, byteLength }) => ({ url, byteLength })),
      }),
    };
  }
}

/** A failed optional read still has to match the exact outstanding proposal batch. */
export function matchReleaseDocumentReply(
  request: Extract<WorkshopPreviewWorkerRequest, { requestId: string }>,
  pending: PendingReleaseDocumentHydration | null,
  sessionEpoch: number,
  registry: WorkshopPreviewRegistryState | null,
) {
  if (!pending || pending.requestId !== request.requestId || pending.sessionEpoch !== sessionEpoch
    || pending.registry !== registry || (request.kind === 'complete-actual-release-documents') !== (pending.proposal === null)) {
    throw new PackageSelectionError('document-reply-mismatched');
  }
  if (request.kind === 'release-document-load-failed') {
    if (!pending.proposal?.fallback) throw new PackageSelectionError('document-reply-mismatched');
    return { action: pending.proposal, fallback: withPoolFallback(pending.proposal.fallback, { reason: request.reason }) } as const;
  }
  if (pending.resources.length !== request.documents.length) throw new PackageSelectionError('document-reply-mismatched');
  const documents = request.documents.map(({ bytes }, index) => {
    const { packageId, version, byteLength } = pending.resources[index]!;
    if (bytes.byteLength !== byteLength) throw new PackageSelectionError('document-reply-mismatched');
    return { packageId, version, bytes };
  });
  return { pending, documents } as const;
}

/** Verify only missing documents. A previous selection is evidence, never a new root. */
export async function hydratePendingReleaseDocuments(
  pending: PendingReleaseDocumentHydration,
  documents: Parameters<typeof hydrateExactReleaseDocumentClosureV1>[0]['documents'],
) {
  const { reused, selections, missing, registry } = pending;
  if (reused.length && !missing.length) return composeHydratedReleaseDocumentEvidenceV1({ sources: reused, selections });
  const closure = await hydrateExactReleaseDocumentClosureV1({
    index: registry.index, selections: missing, documents, lane: pending.proposal && !pending.history ? 'proposal' : 'actual',
  });
  return reused.length ? composeHydratedReleaseDocumentEvidenceV1({ sources: [...reused, closure], selections }) : closure;
}
