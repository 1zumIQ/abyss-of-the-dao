import { fileURLToPath } from 'node:url';
import { createModuleBoundaryPlugin } from './module-boundaries/eslint-plugin.mjs';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';
import { loadScopedModuleBoundaryConfig } from './module-boundaries/workspaces.ts';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
// A workspace lint sees its own registrations and those of its direct
// workspace dependencies, the same closure as its Turbo `^boundaries` inputs.
const { config, workspaceDirs } = await loadScopedModuleBoundaryConfig(process.cwd(), projectRoot);

export default createModuleBoundaryPlugin({
  projectRoot,
  config,
  resolver: createProjectModuleResolver(projectRoot, 'tsconfig.json', workspaceDirs),
});
