import { FAILURE_ID_HEADER, readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';

/** Additive response metadata; older Auth clients and responses may omit it. */
export const AUTH_FAILURE_ID_HEADER = FAILURE_ID_HEADER;

/**
 * The server failure ID of an Auth response. Workshop session responses also
 * carry it, in the shared header and in Workshop's original one.
 */
export function readAuthFailureId(headers: Headers): string | null {
  return readFailureIdHeader(headers);
}
