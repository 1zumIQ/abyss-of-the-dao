import 'server-only';

import { dangerouslyDeleteByTag } from '@vercel/functions';

/** Delete CDN responses, rather than only marking Next's Data Cache stale. */
export async function purgeWorkshopCdnTag(tag: string): Promise<void> {
  await dangerouslyDeleteByTag(tag);
}
