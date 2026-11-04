import type { RuntimeEnvironmentProvision } from '@daoyuan/ops-cli/app';

import { readProjectRuntimeEnv } from './runtime-env-loader';
import { validateRuntimeEnvironment } from './validate-runtime-env';

/** The Wiki runtime environment gate, for `verify env`. */
export const wikiRuntimeEnvironment = {
  load: async (context) => readProjectRuntimeEnv('production-build', context.workspaceRoot, context.environment),
  validate: validateRuntimeEnvironment,
} satisfies RuntimeEnvironmentProvision;
