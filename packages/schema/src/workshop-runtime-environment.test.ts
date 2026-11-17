import { expect, it } from 'vitest';

import { resolveWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

it('reads only the neutral deployment identity', () => {
  expect(resolveWorkshopRuntimeEnvironment({
    DAOYUAN_ENVIRONMENT: 'production',
  })).toBe('production');
  expect(() => resolveWorkshopRuntimeEnvironment({})).toThrow(
    'Workshop runtime environment is invalid',
  );
});
