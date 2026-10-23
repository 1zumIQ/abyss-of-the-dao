import type { WorkshopTavernPlanReleaseV1 } from '@daoyuan/catalog/embed/protocol/workshop-tavern';

/** The Registry release identity a plan release names as its evidence. */
export type WorkshopTavernRegistryReleaseIdentityV1 = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{ sha256: string }>;
  releaseDocumentSha256: string;
}>;

/**
 * Whether a plan release is exactly the Registry release behind it: the same
 * coordinate, artifact and ReleaseDocument. The host checks it against the
 * verified transport and Local Preview against its pinned Registry Index.
 */
export function matchesWorkshopTavernRegistryReleaseV1(
  release: WorkshopTavernPlanReleaseV1,
  registryRelease: WorkshopTavernRegistryReleaseIdentityV1,
): boolean {
  return release.packageId === registryRelease.packageId
    && release.version === registryRelease.version
    && release.artifactSha256 === registryRelease.artifact.sha256
    && release.releaseDocumentSha256 === registryRelease.releaseDocumentSha256;
}
