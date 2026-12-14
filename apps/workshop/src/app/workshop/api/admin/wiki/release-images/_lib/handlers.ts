import 'server-only';

import { z } from 'zod';

import type { ReleaseImageOgDeriver } from '@daoyuan/assets/server/release-image-og';
import type { WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import { managedImageSchema } from '@daoyuan/content/images';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntityEntryKindSchemaAt,
} from '@daoyuan/domain/entry-content';
import { workshopDymodVersionSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { packageIdSchemaV1, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { prepareWikiReleaseImages } from '@daoyuan/wiki-authoring/server/release-images';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  evaluateWorkshopBrowserMutation,
  type WorkshopBrowserMutationGuardResult,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { loadWorkshopAvailableReleaseDocument } from '@/platform/registry/materialized-runtime';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { deriveReleaseImageOg } from '#workshop/provider/release-image-og';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const prepareCommandSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    packageId: packageIdSchemaV1,
    version: workshopDymodVersionSchemaV1,
    /** False plans: it reports the images and which derivatives are missing, and writes nothing. */
    apply: z.boolean(),
  }),
});

/**
 * The complete images of each character and Worldbook entry of a release and
 * what this call prepared. `pending` above zero means the call stopped at its
 * batch; the same request continues it.
 */
export const wikiReleaseImagesResponseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  data: z.strictObject({
    packageId: packageIdSchemaV1,
    version: workshopDymodVersionSchemaV1,
    imageCount: z.number().int().nonnegative(),
    created: z.number().int().nonnegative(),
    reused: z.number().int().nonnegative(),
    pending: z.number().int().nonnegative(),
    entries: z.array(z.strictObject({
      entryId: entryIdSchema,
      kind: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
      images: z.array(managedImageSchema),
      externalImageCount: z.number().int().nonnegative(),
    })),
  }),
});

export type WikiReleaseImagesHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<unknown>;
  loadRelease: (
    identity: Readonly<{ packageId: string; version: string }>,
  ) => Promise<Readonly<{ contentBaseUrl: string; document: ReleaseDocument }> | null>;
  publicStore: () => Pick<WorkshopBlobStorePort<'public'>, 'head' | 'get' | 'put'>;
  derive: ReleaseImageOgDeriver;
}>;

export function createWikiReleaseImagesHttpHandlers(dependencies: WikiReleaseImagesHandlerDependencies) {
  return Object.freeze({
    /** Prepares the OG derivatives a release's entity images need and returns the complete images. */
    prepare(request: Request): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        const { environment } = dependencies;
        if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
          return workshopPublisherAdminHttpError('NOT_FOUND');
        }
        const boundary = dependencies.evaluateMutationRequest(request, environment);
        if (!boundary.ok) {
          return workshopPublisherAdminHttpError(
            boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
          );
        }
        return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
          yield* portStep(() => dependencies.requireAccess(request, environment));
          if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
            return workshopPublisherAdminHttpError('INVALID_REQUEST');
          }
          const command = yield* parseWorkshopJson(request, prepareCommandSchema);
          if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
          const { apply, ...identity } = command.value.data;
          const release = yield* portStep(() => dependencies.loadRelease(identity));
          if (release === null) return workshopPublisherAdminHttpError('NOT_FOUND');
          const preparation = yield* portStep(() => prepareWikiReleaseImages({
            contentBaseUrl: release.contentBaseUrl,
            document: release.document,
            publicStore: dependencies.publicStore(),
            derive: dependencies.derive,
            apply,
            signal: request.signal,
          }));
          return workshopBrowserJsonResponse(
            wikiReleaseImagesResponseSchema,
            { schemaVersion: 1, data: { ...identity, ...preparation } },
            { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
          );
        }), {
          request,
          subsystem: 'administration',
          operation: 'prepare_wiki_release_images',
          project: projectWorkshopPublisherAdminHttpError,
        }));
      }));
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const wikiReleaseImagesHttpHandlers = createWikiReleaseImagesHttpHandlers({
  environment: process.env,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  requireAccess: (request, environment) => (
    requireWikiContentAdministrationAccess(request, requestIdentity, environment)
  ),
  loadRelease: loadWorkshopAvailableReleaseDocument,
  publicStore: () => createWorkshopBlobPlatform().publicStore,
  derive: deriveReleaseImageOg,
});
