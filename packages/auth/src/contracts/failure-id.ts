import { z } from 'zod';

/** Additive response metadata; older Auth clients and responses may omit it. */
export const AUTH_FAILURE_ID_HEADER = 'X-DaoYuan-Failure-Id';
const authFailureIdSchema = z.uuid().refine((value) => value !== '00000000-0000-4000-8000-000000000000');

export function readAuthFailureId(headers: Headers): string | null {
  const parsed = authFailureIdSchema.safeParse(headers.get(AUTH_FAILURE_ID_HEADER));
  return parsed.success ? parsed.data : null;
}
