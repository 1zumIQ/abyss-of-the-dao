'use client';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';
import pMap from 'p-map';
import {
  type WorkshopTavernArtifactTransferV1,
  workshopTavernReleaseCoordinateKeyV1 as releaseKey,
  type WorkshopTavernApplyPlan,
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
  plan: WorkshopTavernApplyPlan;
  copyRegistrySnapshot: () => WorkshopTavernRegistrySnapshotTransferV1;
  downloads: readonly WorkshopTavernArtifactDownloadInputV1[];
}>;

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
  return Object.freeze({
    plan: response.plan,
    copyRegistrySnapshot: draft.copyRegistrySnapshot,
    downloads: Object.freeze(downloads),
  });
}

// Bound simultaneous response buffers and digest inputs. Already completed
// evidence stays in plan order until the bridge transfers ownership.
const IN_FLIGHT_BYTES = 16 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 4;

export const downloadWorkshopArtifacts = promiseFunction(Effect.fn('preview.download-artifacts')(function* (
  downloads: readonly WorkshopTavernArtifactDownloadInputV1[],
  download: (input: WorkshopTavernArtifactDownloadInputV1) => Promise<WorkshopTavernArtifactTransferV1>,
  signal: AbortSignal,
) {
  const artifacts: WorkshopTavernArtifactTransferV1[] = [];
  for (let first = 0; first < downloads.length;) {
    let end = first;
    let bytes = 0;
    while (end < downloads.length) {
      const item = downloads[end]!;
      bytes += item.release.artifact.byteLength + item.releaseDocumentBytes.byteLength;
      // A single valid large release always fits on its own.
      if (end > first && bytes > IN_FLIGHT_BYTES) break;
      end++;
    }
    const batch = downloads.slice(first, end);
    const completed = yield* portStep(() => pMap(batch, download, { concurrency: DOWNLOAD_CONCURRENCY, signal }));
    artifacts.push(...completed);
    first = end;
  }
  return artifacts;
}));
