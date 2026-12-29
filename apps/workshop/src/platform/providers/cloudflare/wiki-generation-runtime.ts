import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { agentCredentialAvailable, type AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import { agentSdkObjectKey, readAgentSdkManifest } from '@daoyuan/agent-runtime/published-sdk';
import { workshopEntryId, workshopEntryUuid } from '@daoyuan/content/workshop-identity';
import { WIKI_GENERATION_MAX_WRITING_LANES, type WikiGenerationLaneRuntime } from '@daoyuan/wiki-authoring/agent/generation';
import { parseWikiReferenceIndex, type WikiReferenceIndex } from '@daoyuan/wiki-authoring/agent/references';
import { WIKI_SDK_REFERENCE_INDEX } from '@daoyuan/wiki-authoring/agent/sdk';
import {
  recordGeneratedWikiProposal,
  refreshGeneratedWikiImages,
  selectGeneratedWikiEntryRevision,
} from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  admitWikiGenerationLaneWriting,
  failPendingWikiGenerationLane,
  readProposedWikiGenerationEntries,
  settleWikiGenerationEntries,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { readCommittedWikiRevisionIds } from '@daoyuan/wiki-authoring/server/generation-source';
import { prepareWikiReleaseImages } from '@daoyuan/wiki-authoring/server/release-images';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { withWorkshopDb } from '@/platform/database';
import { readWorkshopReleaseDocument } from '@/platform/registry/materialized-runtime';

import { createWorkshopBlobPlatform } from './blob';
import { deriveReleaseImageOg } from './release-image-og';
import { WORKSHOP_WIKI_SDK } from './wiki-sdk';
import { WIKI_AGENT_MODEL_ACCESS } from './wiki-agent-settings';
import { requestWikiPublication } from './wiki-publication';
import type { WorkshopWikiSummaryAgent } from './wiki-summary-agent';

/**
 * The builtin reference index of a complete publication of a Wiki SDK commit
 * under this Worker's contract; `null` when no such publication is readable.
 */
function readWikiSdkReferenceIndex(
  bucket: R2Bucket,
  revision: string,
): Promise<WikiReferenceIndex | null> {
  return runPromise(Effect.gen(function* () {
    if ((yield* portStep(() => readAgentSdkManifest(bucket, WORKSHOP_WIKI_SDK, revision))) === null) return null;
    const object = yield* portStep(() => bucket.get(agentSdkObjectKey(WORKSHOP_WIKI_SDK, revision, WIKI_SDK_REFERENCE_INDEX)));
    return object === null ? null : parseWikiReferenceIndex(yield* portStep(() => object.text()));
  }));
}

/**
 * A generation lane's runtime: the release as the current Registry offers it,
 * the release's shared images, the published Wiki SDK, the lane's Agent, the
 * writing admission across runs, the selection transaction and the
 * publication start. The Workflow observes an interrupted lane itself.
 */
export function createWorkshopWikiGenerationLaneRuntime(
  env: Readonly<Pick<Cloudflare.Env, 'WORKSHOP_PRIVATE_OBJECTS'>> & AgentModelEnv,
  agent: DurableObjectStub<WorkshopWikiSummaryAgent>,
  executionId: string,
): Omit<WikiGenerationLaneRuntime, 'observeInterruption'> {
  return Object.freeze({
    readSettings: () => agent.readGenerationSettings(),
    credentialAvailable: (provider) => agentCredentialAvailable(env, WIKI_AGENT_MODEL_ACCESS, provider),
    loadRelease: (release) => runPromise(readWorkshopReleaseDocument(release, 'available').pipe(
      Effect.map((loaded) => loaded?.document ?? null),
    )),
    readReferenceIndex: (revision) => readWikiSdkReferenceIndex(env.WORKSHOP_PRIVATE_OBJECTS, revision),
    prepareImages: (release, entryIds, remaining) => runPromise(Effect.gen(function* () {
      const loaded = yield* readWorkshopReleaseDocument(release, 'available');
      if (loaded === null) return null;
      const preparation = yield* portStep(() => prepareWikiReleaseImages({
        contentBaseUrl: loaded.contentBaseUrl,
        document: loaded.document,
        publicStore: createWorkshopBlobPlatform().publicStore,
        derive: deriveReleaseImageOg,
        remaining,
        entryIds: new Set(entryIds.map((entryId) => workshopEntryId(entryId))),
      }));
      return {
        document: loaded.document,
        pending: preparation.pending,
        created: preparation.created,
        // The release keys its entries `entry_<uuid>`; a run names them by the UUID.
        images: Object.fromEntries(preparation.entries.map(({ entryId, images }) => (
          [workshopEntryUuid(entryId), images]
        ))),
      };
    })),
    admitWriting: (lane) => withWorkshopDb((database) => (
      admitWikiGenerationLaneWriting(database, lane, WIKI_GENERATION_MAX_WRITING_LANES)
    )),
    prepareAgent: (input) => agent.prepareGeneration(input),
    beginGroup: (entryIds) => agent.beginGroup(entryIds),
    readConversationBudget: () => agent.readConversationBudget(),
    narrowGroup: (entryIds) => agent.narrowGroup(entryIds),
    clearTurn: () => agent.clearMessages(),
    readCommitted: (operationIds) => withWorkshopDb((database) => readCommittedWikiRevisionIds(database, operationIds)),
    refreshImages: (input) => withWorkshopDb((database) => refreshGeneratedWikiImages(database, input)),
    select: (input) => withWorkshopDb((database) => selectGeneratedWikiEntryRevision(database, input)),
    readProposed: (runId, entryIds) => withWorkshopDb((database) => readProposedWikiGenerationEntries(database, runId, entryIds)),
    propose: (input) => withWorkshopDb((database) => recordGeneratedWikiProposal(database, input)),
    startPublication: (packageId) => runPromise(Effect.asVoid(portStep(() => (
      requestWikiPublication('generation', { executionId }, [packageId])
    )))),
    claimUsage: () => agent.claimUsageReport('lane'),
    settle: (runId, outcomes) => withWorkshopDb((database) => settleWikiGenerationEntries(database, runId, outcomes)),
    failPending: (input) => withWorkshopDb((database) => failPendingWikiGenerationLane(database, input)),
    release: () => agent.releaseGeneration(),
    reportWarning(error, phase) {
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'workflow',
        subsystem: 'publication',
        operation: 'run_wiki_generation_workflow',
        executionId,
        errorProjection: { kind: 'WikiGenerationLaneError', phase },
      });
    },
    now: () => Date.now(),
  });
}
