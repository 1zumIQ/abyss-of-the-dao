import 'server-only';

import * as Effect from 'effect/Effect';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { localizedPathname } from '@daoyuan/i18n/routing';
import {
  isWorkshopZoneEnabled,
  resolveWorkshopPublicSiteOrigin,
  resolveWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import { writesWorkshopShares } from '@daoyuan/sharing/domain';
import { createShareLink, sharerLocale, type ShareSubjectResolver } from '@daoyuan/sharing/server';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import {
  isPublicRegistryNotFound,
  loadExactPublicPackageRelease,
  loadLatestPublicPackage,
} from '@/app/workshop/_lib/public-registry';
import {
  createWorkshopShareRequestSchemaV1,
  createWorkshopShareResponseSchemaV1,
} from '@/app/workshop/_lib/share-contract';
import { workshopShareStore } from '@/app/workshop/_lib/share-store';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  workshopApiTransportErrors,
  type WorkshopApiTransportErrorCode,
} from '@/app/workshop/api/_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import { admitWorkshopApiIdentity } from '@/app/workshop/api/_lib/site-rate-limit';

/** Room for a package ID and a message in any encoding JSON allows. */
const SHARE_REQUEST_MAX_BYTES = 4 * 1024;

const transportErrors = workshopApiTransportErrors('share', {
  NOT_FOUND: 'The Workshop shows no such package or release',
});

function shareHttpError(code: WorkshopApiTransportErrorCode): Response {
  const { message, status } = transportErrors[code];
  return Response.json(
    { schemaVersion: 1, data: { code, message } },
    { status, headers: WORKSHOP_API_NO_STORE_HEADERS },
  );
}

/** The Workshop shares what its public pages show, by the Registry read those pages use. */
const resolveWorkshopShareSubject: ShareSubjectResolver = (share) => runPromise(Effect.gen(function* () {
  if (share.kind === 'package') yield* portStep(() => loadLatestPublicPackage(share.packageId));
  else if (share.kind === 'release') yield* portStep(() => loadExactPublicPackageRelease(share.packageId, share.version));
  else return null;
  return share;
}));

export function handleCreateWorkshopShare(request: Request): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const environment = process.env;
    if (!isWorkshopZoneEnabled(environment)) return shareHttpError('NOT_FOUND');
    const denied = rejectWorkshopBrowserMutation(request, environment, 'registry', 'create_share', shareHttpError);
    if (denied) return denied;
    if (!hasNoQueryParameters(request)) return shareHttpError('INVALID_REQUEST');

    return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
      const session = yield* portStep(() => readVerifiedAuthSession(request, environment));
      if (!session) return shareHttpError('AUTHENTICATION_REQUIRED');
      const { subject } = session.principal;
      yield* portStep(() => admitWorkshopApiIdentity(request, { kind: 'discord', subject }, environment));
      const body = yield* parseWorkshopJson(request, createWorkshopShareRequestSchemaV1, { maxBytes: SHARE_REQUEST_MAX_BYTES });
      if (!body.ok) return shareHttpError(body.code);

      const locale = sharerLocale(request.headers, '/workshop');
      const data = yield* portStep(() => createShareLink(body.value.data, {
        // The mutation boundary admits no request without this origin.
        origin: resolveWorkshopPublicSiteOrigin(environment)!,
        locale,
        store: workshopShareStore(),
        writesWorkshopShares: writesWorkshopShares(resolveWorkshopRuntimeEnvironment(environment)),
        resolveSubject: resolveWorkshopShareSubject,
        landingPath: (id) => localizedPathname(`/workshop/share/${id}`, locale, '/workshop'),
      }));
      return workshopBrowserJsonResponse(
        createWorkshopShareResponseSchemaV1, { schemaVersion: 1, data }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    }), {
      request,
      subsystem: 'registry',
      operation: 'create_share',
      project: (error) => {
        const code = isPublicRegistryNotFound(error) ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE';
        const response = shareHttpError(code);
        return { response, code, status: response.status };
      },
    }));
  }));
}
