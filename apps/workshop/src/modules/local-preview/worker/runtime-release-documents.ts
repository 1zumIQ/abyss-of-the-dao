import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import type { LocalCardManifestBindingV1 } from '@/modules/local-preview/domain/card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from '@/modules/local-preview/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@/modules/local-preview/domain/local-snapshot';
import {
  composeHydratedReleaseDocumentEvidenceV1,
  hydrateExactReleaseDocumentClosureV1,
  type HydratedReleaseDocumentClosureV1,
} from '@/modules/local-preview/domain/release-document-closure';

import type { WorkshopPreviewWorkerRequest } from './protocol';
import { workshopPreviewActualEvidenceSelections } from './runtime-actual-state';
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

/**
 * An exact closure holds one release per package, but the actual lane can
 * need both releases of a package split by a partial upgrade. Each layer is
 * hydrated exactly, then the authenticated layers compose into one closure.
 */
async function hydrateReleaseDocumentLayers(
  input: Parameters<typeof hydrateExactReleaseDocumentClosureV1>[0],
): Promise<HydratedReleaseDocumentClosureV1> {
  const layers: (typeof input.selections[number])[][] = [];
  for (const selection of input.selections) {
    const layer = layers.find((candidate) => candidate.every(
      ({ packageId }) => packageId !== selection.packageId,
    ));
    if (layer === undefined) layers.push([selection]);
    else layer.push(selection);
  }
  if (layers.length <= 1) return hydrateExactReleaseDocumentClosureV1(input);
  const sources = await Promise.all(layers.map((selections) => (
    hydrateExactReleaseDocumentClosureV1({
      index: input.index,
      selections,
      documents: input.documents.filter((document) => selections.some(
        ({ packageId, version }) => (
          packageId === document.packageId && version === document.version
        ),
      )),
    })
  )));
  return composeHydratedReleaseDocumentEvidenceV1({
    sources,
    selections: input.selections,
  });
}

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
  return [...workshopPreviewActualEvidenceSelections(session)].sort((left, right) => (
    compareUtf16CodeUnits(left.packageId, right.packageId)
      || compareUtf16CodeUnits(left.version, right.version)
  ));
}

/**
 * Plans the release-document fetch for one lane. The runtime stores the
 * returned hydration behind its fence and sends the fetch plan.
 */
export function prepareWorkshopPreviewReleaseDocumentFetch<Proposal>(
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
  const resources: PendingReleaseDocumentResource[] = [];
  for (const selection of selections) {
    const pkg = registry.index.current.packages.find(
      (candidate) => candidate.packageId === selection.packageId,
    );
    if (!pkg) throw new PackageSelectionError();
    if (pkg.availability === 'withdrawn') {
      if (!pkg.releases.some(({ version }) => version === selection.version)) {
        throw new PackageSelectionError();
      }
      continue;
    }
    const release = pkg?.releases.find(
      (candidate) => candidate.version === selection.version,
    );
    if (!release) throw new PackageSelectionError();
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
  const closure = await hydrateReleaseDocumentLayers({
    index: pending.registry.index,
    selections: pending.selections,
    documents,
  });
  return { pending, closure };
}
