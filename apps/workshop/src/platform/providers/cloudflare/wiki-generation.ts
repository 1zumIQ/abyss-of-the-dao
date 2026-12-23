import 'server-only';

import { env } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { agentCredentialAvailable } from '@daoyuan/agent-runtime/model-access';
import { readAgentSdkManifest } from '@daoyuan/agent-runtime/published-sdk';
import {
  startWikiGeneration,
  type WikiGenerationRequest,
  type WikiGenerationStart,
  type WikiGenerationStartRuntime,
} from '@daoyuan/wiki-authoring/agent/generation';
import { createRunWikiGenerationOperation, WikiGenerationOperationConflict, type RunWikiGenerationOperation } from '@daoyuan/wiki-authoring/server/generation-operation';
import {
  failPendingWikiGenerationLane,
  recordWikiGenerationRun,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import {
  readWikiGenerationTargets,
  readWikiPackageOfRegistryRequest,
} from '@daoyuan/wiki-authoring/server/generation-source';
import { WorkshopPublisherAdministrationError } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { withWorkshopDb } from '@/platform/database';

import { evaluateWorkshopWikiGenerationFlag } from './access-flag';
import { readAgentSettingsRows } from './agent-settings-object';
import { WORKSHOP_WIKI_SDK } from './wiki-sdk';
import { WIKI_AGENT_MODEL_ACCESS } from './wiki-agent-settings';
import { requestWikiPublication } from './wiki-publication';
import { wikiGenerationLaneAgentName, wikiGenerationLaneInstanceId } from './workflow-instance-id';

function wikiGenerationRuntime(packageId: string): WikiGenerationStartRuntime {
  return {
    enabled: (id) => evaluateWorkshopWikiGenerationFlag(env.WORKSHOP_ACCESS_FLAGS, id),
    readSettings: () => readAgentSettingsRows(env.WORKSHOP_WIKI_AGENT_SETTINGS),
    credentialAvailable: (provider) => agentCredentialAvailable(env, WIKI_AGENT_MODEL_ACCESS, provider),
    readSdkManifest: (revision) => readAgentSdkManifest(env.WORKSHOP_PRIVATE_OBJECTS, WORKSHOP_WIKI_SDK, revision),
    readTargets: (id) => withWorkshopDb((database) => readWikiGenerationTargets(database, id)),
    newRunId: () => crypto.randomUUID(),
    recordRun: (record) => withWorkshopDb((database) => recordWikiGenerationRun(database, record)),
    failLane: (input) => withWorkshopDb((database) => failPendingWikiGenerationLane(database, input)),
    startLane(input, settings) {
      const lane = wikiGenerationLaneAgentName(input);
      return env.WORKSHOP_WIKI_SUMMARY_AGENT.getByName(lane).startGeneration(
        input,
        settings,
        wikiGenerationLaneInstanceId(input),
      );
    },
    reportStartFailure: (error, lane) => reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'maintenance',
      subsystem: 'publication',
      operation: lane === undefined ? 'read_wiki_generation_settings' : 'start_wiki_generation_lane',
      ...(lane === undefined ? { workItemId: packageId } : { executionId: wikiGenerationLaneInstanceId(lane) }),
      retryable: true,
    }),
  };
}

/**
 * Plans, and with `apply` starts, the generation runs of a package: one
 * Agent and one Workflow per lane, each Agent holding the settings the run
 * fixed for writing. Automatic image refresh only needs the generation flag.
 */
export function startWorkshopWikiGeneration(request: WikiGenerationRequest): Promise<WikiGenerationStart> {
  return startWikiGeneration(request, wikiGenerationRuntime(request.packageId));
}

const runOperation = createRunWikiGenerationOperation(
  withWorkshopDb, wikiGenerationRuntime, wikiGenerationLaneInstanceId,
);

export const runWorkshopWikiGenerationOperation: RunWikiGenerationOperation = (operation, decode, admit) => runPromise(
  portStep(() => runOperation(operation, decode, admit)).pipe(Effect.mapError((cause) => (
    cause instanceof WikiGenerationOperationConflict
      ? new WorkshopPublisherAdministrationError('MUTATION_ID_CONFLICT', cause.message, { cause })
      // Admission or a previous invocation may have committed before its response was lost.
      : new WorkshopMutationOutcomeUnknownError(cause)
  ))),
);

/** A release publication, a yank, a withdrawal or a restoration that the Registry applied. */
type WikiSourceEvent = Readonly<{ kind: 'availability_changed'; requestId: string }>;

/**
 * Starts the Wiki work a committed Workshop event calls for: one publication
 * run, because the event may have changed which entries are public, and the
 * automatic generation runs of the package, which write new entries, update
 * Agent-authored ones and fall back after a yank.
 * Nothing here can fail the event that called it: a missed start is repaired
 * by the scheduled publication and an operator's backfill.
 */
export function startWikiWorkAfterSourceEvent(event: WikiSourceEvent): Promise<void> {
  const report = (error: unknown) => reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'maintenance',
    subsystem: 'publication',
    operation: 'start_wiki_generation_after_source_event',
    workItemId: event.requestId,
  });
  const recover = <A>(work: Effect.Effect<A, unknown>) => work.pipe(
    failWithRecordedDefects,
    Effect.catch((error) => Effect.sync(() => {
      report(error);
      return null;
    })),
  );
  const generation = (packageId: string) => Effect.gen(function* () {
    const start = yield* portStep(() => startWorkshopWikiGeneration({
      packageId,
      origin: { trigger: 'source_event', registryRequestId: event.requestId },
      apply: true,
    }));
    // The flag being off is the default; any other reason needs an operator.
    if (start.status === 'unavailable' && start.reason !== 'disabled') {
      report(new Error(`Wiki generation is unavailable: ${start.reason}`));
    }
  });
  return runPromise(Effect.gen(function* () {
    // The package the request changed scopes the publication run to it. A
    // request that names none, or whose package cannot be read, asks for a run
    // that reads every package.
    const packageId = yield* recover(portStep(() => withWorkshopDb((database) => (
      readWikiPackageOfRegistryRequest(database, event.requestId)
    ))));
    yield* portStep(() => requestWikiPublication(
      'source_event',
      { workItemId: event.requestId },
      packageId === null ? undefined : [packageId],
    ));
    if (packageId !== null) yield* recover(generation(packageId));
  }));
}
