import 'server-only';

import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

type CheckIpFailureRecord = Readonly<Record<string, unknown> & {
  event: 'check_ip_detection_failure' | 'check_ip_request_failure';
}>;

/**
 * One structured record for Workers Logs. Cloudflare requests (with a Ray ID)
 * are errors, so Workers Issues tracks them; other providers only warn. The
 * caller's response never depends on this record.
 */
export function logCheckIpFailure(record: CheckIpFailureRecord, request: Request, error?: unknown): void {
  try {
    const rayId = request.headers.get('cf-ray');
    const line = JSON.stringify({
      ...record,
      rayId,
      ...(error === undefined ? {} : readRuntimeFailureFacts(error)),
    });
    if (rayId === null) console.warn(line);
    else console.error(line);
  } catch {
    // Diagnostics never replace the badge response.
  }
}
