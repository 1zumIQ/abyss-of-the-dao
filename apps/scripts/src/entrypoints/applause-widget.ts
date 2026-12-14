import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '@daoyuan/content/versioning';
import { initializeDaoyuanApplauseWidget } from '@daoyuan/applause/widget';

const initialized = initializeDaoyuanApplauseWidget({
  versionPolicy: {
    defaultVersion: DEFAULT_VERSION_KEY,
    normalizeVersion: normalizeVersionKey,
  },
});
// oxlint-disable-next-line daoyuan-effect/no-promise-plumbing -- the widget entry bundles no Effect, like the widget it loads
void initialized.catch((error: unknown) => {
  console.error('[daoyuan-applause] Failed to initialize.', error);
});

export * from '@daoyuan/applause/widget';
