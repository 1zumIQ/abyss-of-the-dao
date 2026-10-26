import type { WorkspaceBoundaries } from '../tooling/verification/module-boundaries/workspaces.ts';

export default {
  // Fixtures and specs exercise app entries through the root `@/` alias and
  // relative paths; e2e/turbo.json makes lint depend on these registries.
  sourceImports: ['apps/wiki', 'apps/workshop'],
} satisfies WorkspaceBoundaries;
