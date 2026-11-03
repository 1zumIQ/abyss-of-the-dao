import type { ESLint } from 'eslint';
import type { ModuleBoundaryConfig } from './config';
import type { ProjectModuleResolver } from './resolver';

export function createModuleBoundaryPlugin(options: {
  projectRoot?: string;
  config: ModuleBoundaryConfig;
  resolver: ProjectModuleResolver;
}): ESLint.Plugin;

export function seesEntryKindVocabulary(config: ModuleBoundaryConfig): boolean;
