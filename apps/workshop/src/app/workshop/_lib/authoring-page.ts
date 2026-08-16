import 'server-only';

import { headers } from 'next/headers';
import { cache } from 'react';
import { z } from 'zod';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV2,
} from '@/modules/authoring/domain';
import {
  getWorkshopAuthoringRuntime,
} from '@/modules/authoring/server/runtime';
import {
  hasWorkshopSession,
  readWorkshopSessionKey,
} from '@/modules/identity/server/request-actor';
import type {
  AuthoringDashboardInitialState,
} from '@/modules/authoring/domain/dashboard-initial-state';
import {
  assertWorkshopBrowserJsonSize,
  parseWorkshopBrowserJsonForRsc,
} from '@/platform/browser-json';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createWorkshopRegistryBackedRequestIdentity } from './request-identity-runtime';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

function authoringRuntime() {
  return getWorkshopAuthoringRuntime(requestIdentity);
}

async function pageRequest(pathname: string): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  incoming.forEach((value, name) => requestHeaders.set(name, value));
  return new Request(`http://workshop.internal${pathname}`, {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
}

async function readOptional<Value>(
  read: Promise<unknown>,
  schema: z.ZodType<Value>,
): Promise<Value | null> {
  const value = await read;
  return value === null ? null : parseWorkshopBrowserJsonForRsc(schema, value);
}

export function assertAuthoringBrowserProps<Value>(value: Value): Value {
  return assertWorkshopBrowserJsonSize(value);
}

export const loadAuthoringDashboard = privateWorkshopPageLoader(cache(async () => (
  readOptional(
    authoringRuntime().readModelRequestService.getDashboard(
      await pageRequest('/workshop/dashboard'),
    ),
    workshopAuthoringDashboardSchemaV2,
  )
)));

export const loadAuthoringDashboardInitialState = privateWorkshopPageLoader(
  cache(async (): Promise<AuthoringDashboardInitialState> => {
    const request = await pageRequest('/workshop/dashboard');
    const [dashboard, sessionKey] = await Promise.all([
      readOptional(
        authoringRuntime().readModelRequestService.getDashboard(request),
        workshopAuthoringDashboardSchemaV2,
      ),
      readWorkshopSessionKey(request),
    ]);
    if (sessionKey === null) {
      return { kind: 'unauthenticated', sessionKey: null };
    }
    return {
      kind: 'ready',
      sessionKey,
      dashboard: dashboard ?? createUnprovisionedAuthoringDashboard(),
    };
  }),
);

export const loadAuthoringSessionPresence = privateWorkshopPageLoader(cache(async () => (
  hasWorkshopSession(await pageRequest('/workshop/dashboard'))
)));

/**
 * React keeps this request-local result shared between the persistent layout
 * and its active leaf page. The bundle stays server-only; each page budgets
 * only the projection it passes into Client Components.
 */
export const loadEditorPageBundle = privateWorkshopPageLoader(cache(async (draftId: string) => (
  authoringRuntime().readModelRequestService.getEditorPageBundle(
    await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}`),
    draftId,
  )
)));
