import 'server-only';

import { z } from 'zod';

import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type { WikiGenerationRequest, WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiAgentSettingsViewCodec, type WikiAgentSettingsView } from '@daoyuan/wiki-authoring/agent/settings';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { wikiAuthoringUuidSchema } from '@daoyuan/workshop-governance/administration/domain';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopBrowserMutationGuardResult } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/** A run never names more entries than one release can hold Wiki documents for. */
const GENERATION_MAX_ENTRY_IDS = 1_000;

const generationCommandSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    packageId: packageIdSchemaV1,
    /** Only these entries; by default every entry the automatic rule would write. */
    entryIds: z.array(wikiAuthoringUuidSchema).min(1).max(GENERATION_MAX_ENTRY_IDS).optional(),
    /** Also rewrite listed Agent pages written from the run's own release. */
    rewrite: z.boolean().optional(),
    /** False plans: it reports what a run would write and starts nothing. */
    apply: z.boolean(),
  }),
});

const revisionSchema = z.string().regex(/^[0-9a-f]{40}$/u);
const laneSchema = z.strictObject({
  lane: z.number().int().nonnegative(),
  groups: z.number().int().positive(),
  entries: z.number().int().positive(),
  workflowRunId: z.string().nullable(),
});

/**
 * What a generation request came to: the runs that were planned or started,
 * one per release, or why none can start. A `runId` is null for a plan and
 * for a release with nothing to write.
 */
export const wikiGenerationResponseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('unavailable'),
      reason: z.enum(['disabled', 'unconfigured', 'settings_invalid', 'credential_missing', 'sdk_unavailable']),
      problems: z.array(z.string()),
    }),
    z.strictObject({
      status: z.literal('ready'),
      packageId: packageIdSchemaV1,
      model: z.string().min(1),
      sdkRevision: revisionSchema,
      runs: z.array(z.strictObject({
        release: z.strictObject({ releaseId: wikiAuthoringUuidSchema, version: z.string().min(1) }),
        fallback: z.boolean(),
        entries: z.number().int().nonnegative(),
        kept: z.strictObject({
          human: z.number().int().nonnegative(),
          hidden: z.number().int().nonnegative(),
          newer_source: z.number().int().nonnegative(),
        }),
        runId: wikiAuthoringUuidSchema.nullable(),
        lanes: z.array(laneSchema),
      })),
    }),
  ]),
});

export type WikiGenerationHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<void>;
  /** The profile of the request's actor, read after access was granted. */
  readActorProfileId: (request: Request, environment: WorkshopEnvironment) => Promise<string | null>;
  start: (request: WikiGenerationRequest) => Promise<WikiGenerationStart>;
  readSettingsView: () => Promise<WikiAgentSettingsView>;
}>;

/**
 * Operator control of Wiki generation: plan or start the runs of a package,
 * and read the WikiSummaryAgent's settings.
 * Operators change the settings in the Cloudflare dashboard; Workshop offers
 * no write route for them.
 */
export function createWikiGenerationHttpHandlers(dependencies: WikiGenerationHandlerDependencies) {
  const { environment } = dependencies;
  return Object.freeze({
    /** Plans, and with `apply` starts, the generation runs of a package. */
    async start(request: Request): Promise<Response> {
      if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      const boundary = dependencies.evaluateMutationRequest(request, environment);
      if (!boundary.ok) {
        return workshopPublisherAdminHttpError(
          boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
        );
      }
      try {
        await dependencies.requireAccess(request, environment);
        const actorProfileId = await dependencies.readActorProfileId(request, environment);
        if (actorProfileId === null) return workshopPublisherAdminHttpError('FORBIDDEN');
        if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
          return workshopPublisherAdminHttpError('INVALID_REQUEST');
        }
        const command = await parseWorkshopJson(request, generationCommandSchema);
        if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
        const outcome = await dependencies.start({
          ...command.value.data,
          origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
        });
        if (outcome.status === 'not_found') return workshopPublisherAdminHttpError('NOT_FOUND');
        return workshopBrowserJsonResponse(
          wikiGenerationResponseSchema,
          { schemaVersion: 1, data: outcome },
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error, 'administration', 'start_wiki_generation', projectWorkshopPublisherAdminHttpError, request,
        );
      }
    },

    async getAgentSettings(request: Request): Promise<Response> {
      if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      if (request.method !== 'GET' || request.body !== null || !hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      try {
        await dependencies.requireAccess(request, environment);
        return workshopBrowserJsonResponse(
          wikiAgentSettingsViewCodec.currentSchema,
          wikiAgentSettingsViewCodec.encode(await dependencies.readSettingsView()),
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error, 'administration', 'get_wiki_agent_settings', projectWorkshopPublisherAdminHttpError, request,
        );
      }
    },
  });
}
