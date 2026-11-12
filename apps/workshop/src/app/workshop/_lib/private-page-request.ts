import 'server-only';

import { headers } from 'next/headers';
import { bindWorkshopReadOnlyRequestIdentity } from './read-only-identity-service';

/** Page rendering can resolve an existing Profile without consuming API quota. */
export const workshopPageRequestIdentity = bindWorkshopReadOnlyRequestIdentity();

export async function createPrivateWorkshopPageRequest(pathname: string): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  incoming.forEach((value, name) => requestHeaders.set(name, value));
  return new Request(`http://workshop.internal${pathname}`, {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
}
