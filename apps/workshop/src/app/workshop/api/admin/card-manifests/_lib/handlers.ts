import 'server-only';

import {
  cardManifestAdministrationResponseCodec,
  type CardManifestAdministrationView,
} from '@daoyuan/workshop-administration/domain';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  readCardManifestAdministrationView,
} from '@daoyuan/workshop-administration/server/card-manifest';
import {
  requireCardManifestAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { parseCardManifestCoreVersion } from '@/app/workshop/_lib/governance-query';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopCardManifestAdminHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  requireAccess: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<void>;
  readView: (
    coreVersion?: string,
  ) => Promise<CardManifestAdministrationView | null>;
}>;

export function createWorkshopCardManifestAdminHttpHandlers(
  dependencies: WorkshopCardManifestAdminHandlerDependencies,
) {
  return Object.freeze({
    getCardManifest(request: Request): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        if (!isWorkshopZoneEnabled(dependencies.environment)) {
          return workshopPublisherAdminHttpError('NOT_FOUND');
        }
        if (request.method !== 'GET' || request.body !== null) {
          return workshopPublisherAdminHttpError('INVALID_REQUEST');
        }
        const coreVersion = parseCardManifestCoreVersion(request);
        if (coreVersion === null) {
          return workshopPublisherAdminHttpError('INVALID_REQUEST');
        }
        return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
          yield* portStep(() => dependencies.requireAccess(request, dependencies.environment));
          const view = yield* portStep(() => dependencies.readView(coreVersion));
          if (!view) return workshopPublisherAdminHttpError('NOT_FOUND');
          return workshopValidatedBrowserJsonResponse(
            cardManifestAdministrationResponseCodec.encode(view),
            { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
          );
        }), {
          request,
          subsystem: 'administration',
          operation: 'get_card_manifest',
          project: projectWorkshopPublisherAdminHttpError,
        }));
      }));
    },
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopCardManifestAdminHttpHandlers =
  createWorkshopCardManifestAdminHttpHandlers({
    environment: process.env,
    requireAccess: (request, environment) => (
      requireCardManifestAdministrationAccess(
        request,
        requestIdentity,
        environment,
      )
    ),
    readView: readCardManifestAdministrationView,
  });
