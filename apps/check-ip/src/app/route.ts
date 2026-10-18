import { createIpBadgeResponse } from '@/modules/ip-badge/server';

export function GET(request: Request): Response {
  return createIpBadgeResponse(request);
}
