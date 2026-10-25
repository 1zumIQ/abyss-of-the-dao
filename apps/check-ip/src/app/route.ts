import { createIpBadgeResponse } from '@daoyuan/ip-badge/server';

export function GET(request: Request): Response {
  return createIpBadgeResponse(request);
}
