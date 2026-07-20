import 'server-only';

import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import {
  WorkshopConfigurationError,
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  opaqueWorkshopConfigurationCursorSchemaV1,
  workshopConfigurationIdSchema,
  workshopConfigurationListDataSchemaV1,
  workshopConfigurationListQueryCodec,
  workshopConfigurationReadModelSchemaV1,
  workshopConfigurationApiPath,
  workshopConfigurationsApiPath,
} from '@/modules/configuration/domain';
import { getWorkshopConfigurationRequestService } from '@/modules/configuration/server';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { parseWorkshopBrowserJsonForRsc } from '@/platform/browser-json';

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

function configurationService() {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return getWorkshopConfigurationRequestService();
}

export function isConfigurationAuthenticationRequired(error: unknown): boolean {
  return error instanceof WorkshopIdentityError
    && error.code === 'AUTHENTICATION_REQUIRED';
}

export function isConfigurationNotFound(error: unknown): boolean {
  return error instanceof WorkshopConfigurationError
    && error.code === 'CONFIGURATION_NOT_FOUND';
}

export function isConfigurationListCursorInvalid(error: unknown): boolean {
  return error instanceof WorkshopConfigurationError
    && error.code === 'CONFIGURATION_LIST_CURSOR_INVALID';
}

export const loadWorkshopConfigurations = cache(async (rawCursor?: string | null) => {
  const cursor = rawCursor
    ? opaqueWorkshopConfigurationCursorSchemaV1.parse(rawCursor)
    : null;
  const query = workshopConfigurationListQueryCodec.encode({
    cursor,
    limit: DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  });
  const search = new URLSearchParams({ limit: String(query.data.limit) });
  if (cursor) search.set('cursor', cursor);
  const page = await configurationService().list(
    await pageRequest(`${workshopConfigurationsApiPath()}?${search.toString()}`),
    query,
  );
  return parseWorkshopBrowserJsonForRsc(workshopConfigurationListDataSchemaV1, page);
});

export const loadWorkshopConfiguration = cache(async (rawConfigurationId: string) => {
  const configurationId = workshopConfigurationIdSchema.parse(rawConfigurationId);
  const readModel = await configurationService().get(
    await pageRequest(workshopConfigurationApiPath(configurationId)),
    configurationId,
  );
  return parseWorkshopBrowserJsonForRsc(
    workshopConfigurationReadModelSchemaV1,
    readModel,
  );
});
