import 'server-only';

import type { AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import { projectWorkshopPublisherAdminHttpError, workshopPublisherAdminHttpError } from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

export function createAgentSettingsGet(options: Readonly<{
  requireAccess: (request: Request, identity: typeof workshopReadOnlyRequestIdentity) => Promise<unknown>;
  readView: () => Promise<AgentSettingsView>;
  encode: (view: AgentSettingsView) => SchemaEnvelope<number, AgentSettingsView>;
  operation: string;
}>) {
  return function GET(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      if (!isWorkshopZoneEnabled(process.env)) {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      if (request.method !== 'GET' || request.body !== null || !hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
        yield* portStep(() => options.requireAccess(request, workshopReadOnlyRequestIdentity));
        const view = options.encode((yield* portStep(() => options.readView())));
        return workshopValidatedBrowserJsonResponse(view, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      }), {
        request,
        subsystem: 'administration',
        operation: options.operation,
        project: projectWorkshopPublisherAdminHttpError,
      }));
    }));
  };
}
