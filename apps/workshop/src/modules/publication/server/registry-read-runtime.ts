import 'server-only';

import {
  createWorkshopRegistryRuntime,
  type WorkshopRegistryService,
} from '@/modules/registry/server/runtime';

import { workshopRegistryPublicationReadPort } from './registry-read-port';

export function createWorkshopPublicationRegistryReadRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryService {
  return createWorkshopRegistryRuntime(
    workshopRegistryPublicationReadPort,
    environment,
  );
}

let runtime: WorkshopRegistryService | undefined;

/** Resolves the Publication/Registry read composition only on an enabled path. */
export function getWorkshopPublicationRegistryReadService():
WorkshopRegistryService {
  runtime ??= createWorkshopPublicationRegistryReadRuntime();
  return runtime;
}
