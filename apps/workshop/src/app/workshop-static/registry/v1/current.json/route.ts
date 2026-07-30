import {
  createWorkshopRegistryCurrentPointerStore,
} from '#workshop/provider/blob';

import { createWorkshopRegistryCurrentPointerHttpHandlers } from './_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let pointerStore: ReturnType<
  typeof createWorkshopRegistryCurrentPointerStore
> | undefined;

function getPointerStore() {
  pointerStore ??= createWorkshopRegistryCurrentPointerStore();
  return pointerStore;
}

const handlers = createWorkshopRegistryCurrentPointerHttpHandlers({
  environment: process.env,
  getPointerStore,
});

export const GET = handlers.get;
export const HEAD = handlers.head;
