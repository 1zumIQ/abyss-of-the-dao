import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@daoyuan/content/versioning';
import { initializeDaoyuanApplauseWidget } from '@daoyuan/applause/widget';

void initializeDaoyuanApplauseWidget({
  versionPolicy: {
    defaultVersion: DEFAULT_VERSION_KEY,
    normalizeVersion: normalizeVersionKey,
  },
}).catch((error: unknown) => {
  console.error('[daoyuan-applause] Failed to initialize.', error);
});

export * from '@daoyuan/applause/widget';
