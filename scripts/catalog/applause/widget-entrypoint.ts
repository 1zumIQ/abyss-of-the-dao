import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@/modules/catalog/versioning';
import { initializeDaoyuanApplauseWidget } from '@/modules/catalog/applause/widget';

void initializeDaoyuanApplauseWidget({
  versionPolicy: {
    defaultVersion: DEFAULT_VERSION_KEY,
    normalizeVersion: normalizeVersionKey,
  },
}).catch((error: unknown) => {
  console.error('[daoyuan-applause] Failed to initialize.', error);
});

export * from '@/modules/catalog/applause/widget';
