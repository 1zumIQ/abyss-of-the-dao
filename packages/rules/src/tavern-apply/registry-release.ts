import type { WorkshopTavernPlanReleaseV1, WorkshopTavernReleaseIdentityV1 } from '@daoyuan/domain/tavern';

/** The Registry release identity a plan release names as its evidence. */
export type WorkshopTavernRegistryReleaseIdentityV1 = Readonly<
  Pick<WorkshopTavernReleaseIdentityV1, 'packageId' | 'version' | 'releaseDocumentSha256'> & {
    artifact: Readonly<Pick<WorkshopTavernReleaseIdentityV1['artifact'], 'sha256'>>;
  }
>;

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
