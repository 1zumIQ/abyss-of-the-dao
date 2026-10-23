import { fileURLToPath } from 'node:url';
import { moduleBoundaryConfig } from './module-boundaries/config.ts';
import { createModuleBoundaryPlugin } from './module-boundaries/eslint-plugin.mjs';
import { createProjectModuleResolver } from './module-boundaries/resolver.ts';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

export default createModuleBoundaryPlugin({
  projectRoot,
  config: moduleBoundaryConfig,
  resolver: createProjectModuleResolver(projectRoot, 'tsconfig.json'),
});
