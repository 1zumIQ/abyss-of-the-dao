'use client';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';
import pMap from 'p-map';
import {
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';

import type {
  WorkshopTavernApplyPlanDraftV1,
} from './session';
import { isLowMemoryClient, readDeviceMemory } from './memory-budget';

type WorkshopTavernArtifactDownloadInputV1 = Readonly<{
  release: WorkshopTavernReleaseIdentityV1;
  releaseDocumentBytes: Uint8Array;
}>;

/**
 * Prepares the Worker-owned final plan after Session decodes its response. The
 * main realm never decodes or retains the private Tavern snapshot.
 */
export function createWorkshopTavernApplyPreparation(
  draft: WorkshopTavernApplyPlanDraftV1,
) {
  // WorkshopPreviewSession already decoded the Worker message from unknown.
  const response = draft.workerResponse;
  // The Worker builds the plan's evidence from these same documents, in this order.
  const downloads: WorkshopTavernArtifactDownloadInputV1[] = response.releaseDocuments
    .map(({ release, bytes }) => ({ release, releaseDocumentBytes: bytes }));
  return Object.freeze({
    plan: response.plan,
    copyRegistrySnapshot: draft.copyRegistrySnapshot,
    downloads: Object.freeze(downloads),
    historicalDocuments: response.historicalDocuments,
  });
}

// Bound simultaneous response buffers and digest inputs. Already completed
// evidence stays in plan order until the bridge transfers ownership.
const IN_FLIGHT_BYTES = 16 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 4;
const LOW_MEMORY_IN_FLIGHT_BYTES = 8 * 1024 * 1024;
const LOW_MEMORY_DOWNLOAD_CONCURRENCY = 2;

export type WorkshopDownloadBudget = Readonly<{
  inFlightBytes: number;
  concurrency: number;
}>;

/** Use a smaller transfer window on clients that expose four GiB or less. */
export function resolveWorkshopDownloadBudget(deviceMemory?: number): WorkshopDownloadBudget {
  return isLowMemoryClient(deviceMemory)
    ? { inFlightBytes: LOW_MEMORY_IN_FLIGHT_BYTES, concurrency: LOW_MEMORY_DOWNLOAD_CONCURRENCY }
    : { inFlightBytes: IN_FLIGHT_BYTES, concurrency: DOWNLOAD_CONCURRENCY };
}

export const downloadWorkshopArtifacts = promiseFunction(Effect.fn('preview.download-artifacts')(function* (
  downloads: readonly WorkshopTavernArtifactDownloadInputV1[],
  download: (input: WorkshopTavernArtifactDownloadInputV1) => Promise<WorkshopTavernArtifactTransferV1>,
  signal: AbortSignal,
) {
  const budget = resolveWorkshopDownloadBudget(readDeviceMemory());
  const artifacts: WorkshopTavernArtifactTransferV1[] = [];
  for (let first = 0; first < downloads.length;) {
    let end = first;
    let bytes = 0;
    while (end < downloads.length) {
      const item = downloads[end]!;
      bytes += item.release.artifact.byteLength + item.releaseDocumentBytes.byteLength;
      // A single valid large release always fits on its own.
      if (end > first && bytes > budget.inFlightBytes) break;
      end++;
    }
    const batch = downloads.slice(first, end);
    const completed = yield* portStep(() => pMap(batch, download, { concurrency: budget.concurrency, signal }));
    artifacts.push(...completed);
    first = end;
  }
  return artifacts;
}));
