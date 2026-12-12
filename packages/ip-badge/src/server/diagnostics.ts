import 'server-only';

import {
  createServerFailureRecord,
  rememberServerFailureId,
  writeServerFailureRecord,
  type ServerFailureFacts,
} from '@daoyuan/monitoring/failure-record';

type CheckIpFailureRecord = ServerFailureFacts & Readonly<{
  event: 'check_ip_detection_failure' | 'check_ip_request_failure';
}>;

/**
 * One shared server failure record for Workers Logs. Cloudflare requests
 * (with a Ray ID) are errors, so Workers Issues tracks them; other providers
 * only warn. The caller's response never depends on this record. Returns the
 * record's `failureId`, which a response can carry in the shared failure
 * header.
 */
export function logCheckIpFailure(record: CheckIpFailureRecord, request: Request, error?: unknown): string | null {
  try {
    const rayId = request.headers.get('cf-ray');
    const failure = createServerFailureRecord('check-ip', { ...record, rayId }, error);
    writeServerFailureRecord(failure, rayId === null ? 'warning' : 'error');
    rememberServerFailureId(error, failure.failureId);
    return failure.failureId;
  } catch {
    // Diagnostics never replace the badge response.
    return null;
  }
}
