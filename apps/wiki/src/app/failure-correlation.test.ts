import { AUTH_FAILURE_ID_HEADER } from '@daoyuan/auth/contracts';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { expect, it } from 'vitest';

it('shares the Auth failure ID header so clients read one correlation header', () => {
  expect(FAILURE_ID_HEADER).toBe(AUTH_FAILURE_ID_HEADER);
});
