'use client';

import {
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';

import type {
  WorkshopTavernApplyPlanDraftV1,
} from './session';

type WorkshopTavernArtifactDownloadInputV1 = Readonly<{
  release: WorkshopTavernReleaseIdentityV1;
  releaseDocumentBytes: Uint8Array;
}>;

type WorkshopTavernApplyPreparationV1 = Readonly<{
  plan: WorkshopTavernApplyPlanV2;
  registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
  downloads: readonly WorkshopTavernArtifactDownloadInputV1[];
}>;

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

/**
 * Prepares the Worker-owned final plan after Session decodes its response. The
 * main realm never decodes or retains the private Tavern snapshot.
 */
export function createWorkshopTavernApplyPreparation(
  draft: WorkshopTavernApplyPlanDraftV1,
): WorkshopTavernApplyPreparationV1 {
  // WorkshopPreviewSession already decoded the Worker message from unknown.
  const response = draft.workerResponse;
  if (response.type !== 'apply-plan') {
    throw new TypeError('Workshop Tavern apply plan is unavailable');
  }

  const documents = new Map(response.releaseDocuments.map((document) => [
    releaseKey(document.release.packageId, document.release.version),
    document,
  ]));
  if (documents.size !== response.releaseDocuments.length) {
    throw new TypeError('Workshop Tavern ReleaseDocument is duplicated');
  }
  const downloads: WorkshopTavernArtifactDownloadInputV1[] = [];
  // Session's Worker codec already decoded the nested plan and evidence.
  for (const release of response.plan.evidence) {
    const key = releaseKey(release.packageId, release.version);
    const document = documents.get(key);
    if (!document) {
      throw new TypeError('Workshop Tavern ReleaseDocument is unavailable');
    }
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
  // Session validates the Registry port value and copies its bytes into this
  // typed snapshot before placing it in the draft.
  const registrySnapshot = draft.registrySnapshot;
  return Object.freeze({
    plan: response.plan,
    registrySnapshot,
    downloads: Object.freeze(downloads),
  });
}
