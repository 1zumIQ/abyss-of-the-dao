// @vitest-environment node
import { TARGET_SITE_ORIGINS } from '@daoyuan/cli/target';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN, DEFAULT_SCRIPT_PROD_APP_ORIGIN } from '../../build-script-assets';

describe('creator build target origins', () => {
  it('match the Scripts release app origins', () => {
    expect(TARGET_SITE_ORIGINS).toEqual({
      preview: DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN,
      production: DEFAULT_SCRIPT_PROD_APP_ORIGIN,
    });
  });
});
