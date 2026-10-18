'use client';

import {
  workshopTavernApplyPlanSchemaV1,
  workshopTavernReleaseIdentitySchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  workshopTavernApplyWorkerResponseDataSchemaV1,
} from '@/modules/local-preview/worker/protocol';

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

/**
 * Validates the Worker-owned final plan. The main realm never decodes or
 * retains the private Tavern snapshot.
 */
export function createWorkshopTavernApplyPreparation(
  rawWorkerResponse: unknown,
): WorkshopTavernApplyPreparationV1 {
  const response = workshopTavernApplyWorkerResponseDataSchemaV1.parse(
    rawWorkerResponse,
  );
  if (response.type !== 'apply-plan') {
    throw new TypeError('Workshop Tavern apply plan is unavailable');
  }
  const plan = workshopTavernApplyPlanSchemaV1.parse(response.plan);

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
    if (!document) continue;
    if (
      document.release.artifact.sha256 !== release.artifact.sha256
      || document.release.artifact.byteLength !== release.artifact.byteLength
      || document.release.artifact.mediaType !== release.artifact.mediaType
      || document.release.releaseDocumentSha256
        !== release.releaseDocumentSha256
    ) {
      throw new TypeError('Workshop Tavern ReleaseDocument identity mismatch');
    }
    documents.delete(key);
    downloads.push({
      release,
      releaseDocumentBytes: document.bytes,
    });
  }
  if (documents.size !== 0) {
    throw new TypeError('Workshop Tavern ReleaseDocument is not selected');
  }
  return Object.freeze({
    plan,
    downloads: Object.freeze(downloads),
  });
}
