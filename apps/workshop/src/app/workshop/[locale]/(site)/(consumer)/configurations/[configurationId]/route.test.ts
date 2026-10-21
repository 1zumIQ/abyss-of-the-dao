import { describe, expect, it } from 'vitest';

import { isWorkshopConfigurationPath } from '@/modules/local-preview/ui/panel/presentation';

describe('Workshop configuration route identity', () => {
  it('recognizes only the current local-preview route', () => {
    expect(isWorkshopConfigurationPath('/workshop/configurations')).toBe(true);
    expect(isWorkshopConfigurationPath('/workshop/configurations/retired-bookmark'))
      .toBe(false);
  });
});
