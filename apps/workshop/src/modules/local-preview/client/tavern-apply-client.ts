'use client';

import {
  workshopTavernApplyPlanSchemaV1,
  workshopTavernReleaseIdentitySchemaV1,
  workshopTavernSnapshotSchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernSnapshotV1,
} from '@daoyuan/catalog/embed/protocol';

import {
  workshopTavernApplyWorkerResponseDataSchemaV1,
} from '@/modules/local-preview/worker';

export type WorkshopTavernArtifactDownloadInputV1 = Readonly<{
  release: WorkshopTavernReleaseIdentityV1;
  releaseDocumentBytes: Uint8Array;
}>;

export type WorkshopTavernApplyPreparationV1 = Readonly<{
  plan: WorkshopTavernApplyPlanV1;
  downloads: readonly WorkshopTavernArtifactDownloadInputV1[];
}>;

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function installationReleaseIsUnchanged(
  snapshot: WorkshopTavernSnapshotV1,
  release: WorkshopTavernReleaseIdentityV1,
): boolean {
  const installed = snapshot.installation?.packages.find((candidate) => (
    candidate.packageId === release.packageId
    && candidate.version === release.version
  ));
  return installed !== undefined
    && installed.artifactSha256 === release.artifact.sha256
    && installed.releaseDocumentSha256 === release.releaseDocumentSha256;
}

/**
 * Resolves Worker-local source indexes against the exact controller snapshot.
 * This is the only main-realm step that sees both projections.
 */
export function createWorkshopTavernApplyPreparation(
  rawSnapshot: unknown,
  rawWorkerResponse: unknown,
): WorkshopTavernApplyPreparationV1 {
  const snapshot = workshopTavernSnapshotSchemaV1.parse(rawSnapshot);
  const response = workshopTavernApplyWorkerResponseDataSchemaV1.parse(
    rawWorkerResponse,
  );
  if (response.type !== 'apply-plan') {
    throw new TypeError('Workshop Tavern apply plan is unavailable');
  }
  const sourceIds = new Set<string>();
  const primarySwitches = response.plan.primarySwitches.map((item) => {
    const source = snapshot.worldbookEntries[item.sourceIndex];
    if (!source || source.source !== 'primary' || sourceIds.has(source.sourceId)) {
      throw new TypeError('Workshop Tavern primary switch is not exact');
    }
    sourceIds.add(source.sourceId);
    return {
      sourceId: source.sourceId,
      enabled: item.enabled,
    };
  });
  const plan = workshopTavernApplyPlanSchemaV1.parse({
    ...response.plan,
    primarySwitches,
  });

  const documents = new Map(response.releaseDocuments.map((document) => [
    releaseKey(document.release.packageId, document.release.version),
    document,
  ]));
  if (documents.size !== response.releaseDocuments.length) {
    throw new TypeError('Workshop Tavern ReleaseDocument is duplicated');
  }
  const downloads: WorkshopTavernArtifactDownloadInputV1[] = [];
  for (const pkg of plan.packages) {
    const release = workshopTavernReleaseIdentitySchemaV1.parse(pkg.release);
    const key = releaseKey(release.packageId, release.version);
    const document = documents.get(key);
    if (
      !document
      || document.release.artifact.sha256 !== release.artifact.sha256
      || document.release.artifact.byteLength !== release.artifact.byteLength
      || document.release.artifact.mediaType !== release.artifact.mediaType
      || document.release.releaseDocumentSha256
        !== release.releaseDocumentSha256
    ) {
      throw new TypeError('Workshop Tavern ReleaseDocument identity mismatch');
    }
    documents.delete(key);
    if (!installationReleaseIsUnchanged(snapshot, release)) {
      downloads.push({
        release,
        releaseDocumentBytes: Uint8Array.from(document.bytes),
      });
    }
  }
  if (documents.size !== 0) {
    throw new TypeError('Workshop Tavern ReleaseDocument is not selected');
  }
  return Object.freeze({
    plan,
    downloads: Object.freeze(downloads),
  });
}
