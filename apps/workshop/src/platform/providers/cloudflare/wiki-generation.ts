import 'server-only';

import { env } from 'cloudflare:workers';

import {
  startWikiGeneration,
  type WikiGenerationRequest,
  type WikiGenerationStart,
} from '@daoyuan/wiki-authoring/agent/generation';
import { wikiAgentSettingsPolicy, type WikiAgentSettingsView } from '@daoyuan/wiki-authoring/agent/settings';
import {
  readWikiGenerationTargets,
  readWikiPackageOfRegistryRequest,
  readWikiPackageOfReleasePublication,
} from '@daoyuan/wiki-authoring/server/generation-source';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import { withWorkshopDb } from '@/platform/database';

import { evaluateWorkshopWikiGenerationFlag } from './access-flag';
import { agentCredentialAvailable } from './agent-model';
import { readAgentSdkManifest } from './agent-sdk';
import { readAgentSettingsRows, readAgentSettingsView } from './agent-settings-object';
import { WIKI_AGENT_MODEL_ACCESS, WORKSHOP_WIKI_SDK } from './wiki-agent-gateway';
import { startWikiPublication } from './wiki-publication';
import { cloudflareWorkflowInstanceId } from './workflow-instance-id';

/**
 * Plans, and with `apply` starts, the generation runs of a package: one
 * Agent and one Workflow per lane, each Agent holding the settings the run
 * fixed. Unavailable while the generation flag is off
 * for the package or the Agent has no usable settings, key or SDK commit.
 */
export function startWorkshopWikiGeneration(request: WikiGenerationRequest): Promise<WikiGenerationStart> {
  return startWikiGeneration(request, {
    enabled: (packageId) => evaluateWorkshopWikiGenerationFlag(env.WORKSHOP_ACCESS_FLAGS, packageId),
    readSettings: () => readAgentSettingsRows(env.WORKSHOP_WIKI_AGENT_SETTINGS),
    credentialAvailable: (provider) => agentCredentialAvailable(env, WIKI_AGENT_MODEL_ACCESS, provider),
    readSdkManifest: (revision) => readAgentSdkManifest(env.WORKSHOP_PRIVATE_OBJECTS, WORKSHOP_WIKI_SDK, revision),
    readTargets: (packageId) => withWorkshopDb((database) => readWikiGenerationTargets(database, packageId)),
    newRunId: () => crypto.randomUUID(),
    startLane(input, settings) {
      const lane = `${input.runId}-${input.lane}`;
      return env.WORKSHOP_WIKI_SUMMARY_AGENT.getByName(lane).startGeneration(
        input,
        settings,
        cloudflareWorkflowInstanceId('wiki-generation', lane),
      );
    },
  });
}

/**
 * The WikiSummaryAgent settings as administrators see them: the decoded rows,
 * or the columns that keep them invalid, and whether the provider's
 * credential is set. Key values never leave the Worker.
 */
export function readWorkshopWikiAgentSettingsView(): Promise<WikiAgentSettingsView> {
  return readAgentSettingsView(env, {
    namespace: env.WORKSHOP_WIKI_AGENT_SETTINGS,
    policy: wikiAgentSettingsPolicy,
    model: WIKI_AGENT_MODEL_ACCESS,
  });
}

type WikiSourceEvent =
  /** A release publication committed its release. */
  | Readonly<{ kind: 'release_published'; releasePublicationId: string }>
  /** A yank, a withdrawal or a restoration was applied to the Registry. */
  | Readonly<{ kind: 'availability_changed'; requestId: string }>;

/**
 * Starts the Wiki work a committed Workshop event calls for: one publication
 * run, because the event may have changed which entries are public, and the
 * automatic generation runs of the package, which write new entries, update
 * Agent-authored ones and fall back after a yank.
 * Nothing here can fail the event that called it: a missed start is repaired
 * by the scheduled publication and an operator's backfill.
 */
export async function startWikiWorkAfterSourceEvent(event: WikiSourceEvent): Promise<void> {
  const report = (error: unknown, operation: string) => reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'maintenance',
    subsystem: 'publication',
    operation,
    workItemId: event.kind === 'release_published' ? event.releasePublicationId : event.requestId,
  });
  try {
    await startWikiPublication();
  } catch (error) {
    report(error, 'start_wiki_publication_after_source_event');
  }
  try {
    const packageId = await withWorkshopDb((database) => (event.kind === 'release_published'
      ? readWikiPackageOfReleasePublication(database, event.releasePublicationId)
      : readWikiPackageOfRegistryRequest(database, event.requestId)));
    if (packageId === null) return;
    const start = await startWorkshopWikiGeneration({ packageId, actorProfileId: null, apply: true });
    // The flag being off is the default; any other reason needs an operator.
    if (start.status === 'unavailable' && start.reason !== 'disabled') {
      report(new Error(`Wiki generation is unavailable: ${start.reason}`), 'start_wiki_generation_after_source_event');
    }
  } catch (error) {
    report(error, 'start_wiki_generation_after_source_event');
  }
}
