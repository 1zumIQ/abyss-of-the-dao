import { fileURLToPath } from 'node:url';

import { configDefaults } from 'vitest/config';

const REPOSITORY_ROOT = new URL('../../../../../', import.meta.url);

export const WORKSHOP_UNIT_WORKSPACE_FILTER = '@daoyuan/workshop...';

export const WORKSHOP_UNIT_ROOT_GIT_PATHS = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
] as const;

const WORKSHOP_FORCE_RERUN_PATHS = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'packages/config/tsconfig/**',
  'packages/config/testing/setup/**',
  'apps/workshop/tooling/testing/affected-unit/**',
  'apps/workshop/tooling/testing/setup/**',
  'apps/workshop/tsconfig*.json',
] as const;

function includeExactGlobTarget(pattern: string): string[] {
  return pattern.endsWith('/**')
    ? [pattern, pattern.slice(0, -3)]
    : [pattern];
}

export function workshopUnitForceRerunPatterns(): string[] {
  return [...new Set([
    ...configDefaults.forceRerunTriggers.flatMap(includeExactGlobTarget),
    ...WORKSHOP_FORCE_RERUN_PATHS,
  ])];
}

export function workshopUnitForceRerunTriggers(): string[] {
  return workshopUnitForceRerunPatterns().map((pathname) =>
    fileURLToPath(new URL(pathname, REPOSITORY_ROOT)),
  );
}
