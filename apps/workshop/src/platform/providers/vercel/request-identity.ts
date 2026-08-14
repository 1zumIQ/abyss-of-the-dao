import 'server-only';

import {
  readWorkshopRequestHeader,
  type WorkshopRequestIdentitySource,
} from '@/platform/providers/request-identity';

export function readWorkshopProviderRequestId(
  request: WorkshopRequestIdentitySource,
): string | null {
  const value = readWorkshopRequestHeader(request, 'x-vercel-id');
  return value !== null && /^[A-Za-z0-9_.:+-]{1,128}$/u.test(value)
    ? value
    : null;
}
