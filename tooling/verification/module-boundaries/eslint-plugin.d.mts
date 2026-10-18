import type { Linter } from 'eslint';
import type { ModuleBoundaryConfig } from './config';
import type { ProjectModuleResolver } from './resolver';

export function createModuleBoundaryPlugin(options: {
  projectRoot?: string;
  config: ModuleBoundaryConfig;
  resolver: ProjectModuleResolver;
}): Linter.Plugin;
