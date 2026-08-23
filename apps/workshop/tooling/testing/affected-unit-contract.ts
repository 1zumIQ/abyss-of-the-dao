import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = new URL('../../../../', import.meta.url);

export const WORKSHOP_UNIT_GIT_PATHS = [
  'apps/workshop',
  'packages/config/package.json',
  'packages/config/tsconfig',
  'packages/config/testing/setup',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
] as const;

const FORCE_RERUN_PATHS = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'packages/config/package.json',
  'packages/config/tsconfig/**',
  'packages/config/testing/setup/**',
  'apps/workshop/package.json',
  'apps/workshop/tooling/testing/setup/**',
  'apps/workshop/tsconfig*.json',
  'apps/workshop/vite.config.ts',
  'apps/workshop/vitest.config.ts',
] as const;

export function workshopUnitForceRerunTriggers(): string[] {
  return FORCE_RERUN_PATHS.map((pathname) =>
    fileURLToPath(new URL(pathname, REPOSITORY_ROOT)),
  );
}
