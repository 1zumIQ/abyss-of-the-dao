import {
  createVercelRegistryCurrentPointerStore,
} from '@/platform/blob/server/vercel-blob-adapter';

import { createWorkshopRegistryCurrentPointerHttpHandlers } from './_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let pointerStore: ReturnType<
  typeof createVercelRegistryCurrentPointerStore
> | undefined;

function getPointerStore() {
  pointerStore ??= createVercelRegistryCurrentPointerStore();
  return pointerStore;
}

const handlers = createWorkshopRegistryCurrentPointerHttpHandlers({
  environment: process.env,
  getPointerStore,
});

export const GET = handlers.get;
export const HEAD = handlers.head;
