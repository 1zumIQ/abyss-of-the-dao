import 'server-only';

import { connection } from 'next/server';

/**
 * The historical Vercel build has no runtime Registry available while Next
 * prerenders fixed ISR routes, so keep this one projection request-bound.
 */
export async function waitForWorkshopPublicDirectoryRequest(): Promise<void> {
  await connection();
}
