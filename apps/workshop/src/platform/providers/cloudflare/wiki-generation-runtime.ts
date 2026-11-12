import 'server-only';

import { WORKSHOP_RELEASE_ENTRY_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import type { WikiGenerationLaneRuntime } from '@daoyuan/wiki-authoring/agent/generation';
import { parseWikiReferenceIndex, type WikiReferenceIndex } from '@daoyuan/wiki-authoring/agent/references';
import { WIKI_SDK_REFERENCE_INDEX } from '@daoyuan/wiki-authoring/agent/sdk';
import { selectGeneratedWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-revisions';
import { readCommittedWikiRevisionIds } from '@daoyuan/wiki-authoring/server/generation-source';
import { prepareWikiReleaseImages } from '@daoyuan/wiki-authoring/server/release-images';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import { withWorkshopDb } from '@/platform/database';
import { loadWorkshopAvailableReleaseDocument } from '@/platform/registry/materialized-runtime';

import { agentSdkObjectKey, readAgentSdkManifest } from './agent-sdk';
import { createWorkshopBlobPlatform } from './blob';
import { deriveReleaseImageOg } from './release-image-og';
import { WORKSHOP_WIKI_SDK } from './wiki-agent-gateway';
import { startWikiPublication } from './wiki-publication';
import type { WorkshopWikiSummaryAgent } from './wiki-summary-agent';

/**
 * The builtin reference index of a complete publication of a Wiki SDK commit
 * under this Worker's contract; `null` when no such publication is readable.
 */
async function readWikiSdkReferenceIndex(
  bucket: R2Bucket,
  revision: string,
): Promise<WikiReferenceIndex | null> {
  if (await readAgentSdkManifest(bucket, WORKSHOP_WIKI_SDK, revision) === null) return null;
  const object = await bucket.get(agentSdkObjectKey(WORKSHOP_WIKI_SDK, revision, WIKI_SDK_REFERENCE_INDEX));
  return object === null ? null : parseWikiReferenceIndex(await object.text());
}

/**
 * A generation lane's runtime: the release as the current Registry offers it,
 * the release's shared images, the published Wiki SDK, the lane's Agent, the
 * selection transaction and the publication start.
 */
export function createWorkshopWikiGenerationLaneRuntime(
  env: Readonly<Pick<Cloudflare.Env, 'WORKSHOP_PRIVATE_OBJECTS'>>,
  agent: DurableObjectStub<WorkshopWikiSummaryAgent>,
  executionId: string,
): WikiGenerationLaneRuntime {
  return Object.freeze({
    readSettings: () => agent.readGenerationSettings(),
    loadRelease: async (release) => (await loadWorkshopAvailableReleaseDocument(release))?.document ?? null,
    readReferenceIndex: (revision) => readWikiSdkReferenceIndex(env.WORKSHOP_PRIVATE_OBJECTS, revision),
    async prepareImages(release) {
      const loaded = await loadWorkshopAvailableReleaseDocument(release);
      if (loaded === null) return null;
      const preparation = await prepareWikiReleaseImages({
        contentBaseUrl: loaded.contentBaseUrl,
        document: loaded.document,
        publicStore: createWorkshopBlobPlatform().publicStore,
        derive: deriveReleaseImageOg,
      });
      return {
        pending: preparation.pending,
        created: preparation.created,
        // The release keys its entries `entry_<uuid>`; a run names them by the UUID.
        images: Object.fromEntries(preparation.entries.map(({ entryId, images }) => (
          [entryId.slice(WORKSHOP_RELEASE_ENTRY_ID_PREFIX.length), images]
        ))),
      };
    },
    prepareAgent: (input) => agent.prepareGeneration(input),
    beginGroup: (entryIds) => agent.beginGroup(entryIds),
    clearTurn: () => agent.clearMessages(),
    readCommitted: (operationIds) => withWorkshopDb((database) => readCommittedWikiRevisionIds(database, operationIds)),
    select: (input) => withWorkshopDb((database) => selectGeneratedWikiEntryRevision(database, input)),
    async startPublication() {
      try {
        await startWikiPublication();
      } catch (error) {
        // The selections are saved; the scheduled publish run reconciles a failed start.
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'workflow',
          subsystem: 'publication',
          operation: 'start_wiki_publication_after_generation',
          executionId,
        });
      }
    },
    readUsage: () => agent.readUsage(),
    release: () => agent.releaseGeneration(),
    now: () => Date.now(),
  });
}
