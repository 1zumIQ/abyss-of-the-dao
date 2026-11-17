import {
  bindLocalSnapshotToCardManifest,
  prepareLocalCardManifestCatalogV1,
  type LocalCardManifestBindingV1,
  type PreparedLocalCardManifestCatalogV1,
} from '@daoyuan/previewer/domain/card-manifest-binding';
import {
  recognizeInstalledPackageReleases,
  type InstalledPackageRecognitionV1,
} from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import {
  createLocalPreviewResolverV1,
  type LocalPreviewResolverV1,
} from '@daoyuan/previewer/domain/resolver/adapter';
import type { LocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import type { RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

import { RegistryAcceptanceError, RegistryNotReadyError } from './runtime-errors';
import {
  copyWorkshopPreviewPackageIntent,
  type WorkshopPreviewPackageIntent,
} from './runtime-package-intents';

export type WorkshopPreviewRegistryState = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: VerifiedPinnedRegistryIndexV1;
  cardManifestCatalog: PreparedLocalCardManifestCatalogV1;
}>;

type WorkshopPreviewFirstCardMergeContextV1 = Readonly<{
  index: VerifiedPinnedRegistryIndexV1;
  snapshot: LocalSnapshotV1;
  binding: LocalCardManifestBindingV1;
  recognition: InstalledPackageRecognitionV1;
  stagedPackageIntents: ReadonlyMap<string, WorkshopPreviewPackageIntent>;
}>;

/** Test-only observation seam for import commit-fence coverage. */
export type WorkshopPreviewWorkerAnalysisHooksV1 = Readonly<{
  onFirstCardMerge?(
    context: WorkshopPreviewFirstCardMergeContextV1,
  ): void | Promise<void>;
}>;

type WorkshopPreviewWorkerAcceptedRegistrySnapshot = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  index: VerifiedPinnedRegistryIndexV1;
}>;

/** Production binds this to the Registry client's build-root-only acceptor. */
export type WorkshopPreviewWorkerRegistryAcceptancePort = (
  input: Readonly<{
    descriptorBytes: Uint8Array;
    indexBytes: Uint8Array;
    observedAtEpochMilliseconds: number;
  }>,
) => Promise<WorkshopPreviewWorkerAcceptedRegistrySnapshot>;

export function requireWorkshopPreviewRegistry(
  registry: WorkshopPreviewRegistryState | null,
): WorkshopPreviewRegistryState {
  if (!registry) throw new RegistryNotReadyError();
  return registry;
}

/** What accepting a Registry snapshot needs from the Worker runtime. */
type WorkshopPreviewRegistryAcceptanceContext = Readonly<{
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel: LocalPreviewSolverKernelV1;
  now(): number;
  /** Read by the resolver while it solves, not at acceptance time. */
  isCancelled: () => boolean;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
}>;

/**
 * Accepts the Registry snapshot bytes and prepares the resolver and card
 * catalog bound to them. The runtime commits the result behind its fence.
 */
export async function acceptWorkshopPreviewRegistrySnapshot(
  request: Readonly<{ descriptorBytes: Uint8Array; indexBytes: Uint8Array }>,
  context: WorkshopPreviewRegistryAcceptanceContext,
): Promise<Readonly<{
  registry: WorkshopPreviewRegistryState;
  resolver: LocalPreviewResolverV1;
}>> {
  let accepted;
  let resolver: LocalPreviewResolverV1;
  let cardManifestCatalog: PreparedLocalCardManifestCatalogV1;
  try {
    accepted = await context.acceptRegistrySnapshotBytes({
      descriptorBytes: request.descriptorBytes,
      indexBytes: request.indexBytes,
      observedAtEpochMilliseconds: context.now(),
    });
    resolver = createLocalPreviewResolverV1({
      registryIndex: accepted.index,
      kernel: context.resolverKernel,
      isCancelled: context.isCancelled,
      reportSolverRejection: (error) => {
        context.reportFailure(error, {
          subsystem: 'local-preview',
          operation: 'resolver input rejected',
        });
      },
    });
    cardManifestCatalog = prepareLocalCardManifestCatalogV1(accepted.index);
  } catch (error) {
    if (error instanceof RegistrySnapshotFreshnessError) throw error;
    if (error instanceof RegistryAcceptanceError) throw error;
    throw new RegistryAcceptanceError({ cause: error });
  }
  return {
    registry: Object.freeze({
      descriptor: accepted.descriptor,
      index: accepted.index,
      cardManifestCatalog,
    }),
    resolver,
  };
}

/** What analyzing an imported snapshot reads from the Worker runtime. */
type WorkshopPreviewSnapshotAnalysisContext = Readonly<{
  registry: WorkshopPreviewRegistryState;
  isFirstCard: boolean;
  hooks: WorkshopPreviewWorkerAnalysisHooksV1;
  /** The live committed intents, copied for the hook after binding. */
  packageIntents: ReadonlyMap<string, WorkshopPreviewPackageIntent>;
}>;

/**
 * Binds an imported snapshot to its card manifest and recognizes its
 * installed releases. The runtime commits the result behind its fence.
 */
export async function analyzeWorkshopPreviewSnapshot(
  snapshot: LocalSnapshotV1,
  context: WorkshopPreviewSnapshotAnalysisContext,
): Promise<Readonly<{
  binding: LocalCardManifestBindingV1;
  recognition: InstalledPackageRecognitionV1;
}>> {
  const { registry } = context;
  const [binding, recognition] = await Promise.all([
    bindLocalSnapshotToCardManifest(snapshot, registry.cardManifestCatalog),
    Promise.resolve(recognizeInstalledPackageReleases(snapshot, registry.index)),
  ]);

  if (context.isFirstCard && context.hooks.onFirstCardMerge) {
    await context.hooks.onFirstCardMerge(Object.freeze({
      index: registry.index,
      snapshot,
      binding,
      recognition,
      stagedPackageIntents: new Map(
        [...context.packageIntents].map(([packageId, intent]) => (
          [packageId, copyWorkshopPreviewPackageIntent(intent)!] as const
        )),
      ),
    }));
  }
  return { binding, recognition };
}
