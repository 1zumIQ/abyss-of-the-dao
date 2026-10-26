import { AUTH_FAILURE_ID_HEADER } from '@daoyuan/auth/contracts';
import { WIKI_FAILURE_ID_HEADER } from '@daoyuan/wiki-observability/server';
import { expect, it } from 'vitest';

it('shares the Auth failure ID header so clients read one correlation header', () => {
  expect(WIKI_FAILURE_ID_HEADER).toBe(AUTH_FAILURE_ID_HEADER);
});
