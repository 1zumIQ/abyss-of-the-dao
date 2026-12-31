import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineDaoyuanVitestConfig } from '@daoyuan/config/testing/vitest-config';

const workspaceRoot = fileURLToPath(new URL('./', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

// Boundary assertions intentionally inspect repository-level contracts.
// Preserve their established cwd while keeping Vitest discovery scoped here.
process.chdir(repositoryRoot);

/**
 * Each project runs as the Turbo task `test:<name>`, whose turbo.json inputs
 * name the repository files its suites read. Assign a new suite by what it reads.
 */
const projects: Readonly<Record<string, readonly string[]>> = {
  // Verification's own modules, and the E2E and development helpers it loads by path.
  unit: [
    'android-modal-display-analysis',
    'change-surface',
    'check-affected',
    'child-stage',
    'ci-cache-access',
    'ci-plan',
    'commit-message',
    'development-launchers',
    'development-ports',
    'development-ports.property',
    'eslint-isolate-state',
    'local-environment',
    'module-boundaries',
    'path-inventory',
    'playwright-selection',
    'react-compiler-lint',
    'test-group-closure',
    'test-profile',
    'workshop-auth-preview',
  ],
  // Workspace manifests, boundary registries and the TypeScript and ESLint configuration.
  'repo-config': [
    'eslint-entry-kind-narrowing',
    'eslint-error-causes',
    'eslint-runtime-projects',
    'eslint-tavern-host-access',
    'lint-config',
    'lint-ratchets',
    'workspace-boundaries',
    'workspace-entrypoints',
  ],
  // Package scripts, hooks and Turbo's resolved task graph. The graph lists
  // every file its globs match, so the task hashes the path inventory.
  'repo-tasks': ['package-scripts'],
  // The Node.js runtime guards and the agent hooks, run as processes.
  'repo-runtime': ['agent-hooks', 'runtime-guards'],
  // The workerd and heap-capped suites each probe owner's test files declare.
  'repo-probes': ['probe-suites'],
  // The Wiki browser suites Playwright's own listing selects.
  'repo-wiki-suites': ['wiki-suite-selection'],
  // Non-test sources: the import graph, lint resolution, codec scans against each
  // workspace's frozen-fixture registrations, tooling scans.
  'repo-sources': [
    'eslint-module-boundaries',
    'runtime-boundaries',
    'schema-frozen-fixtures',
    'tooling-layout',
  ],
  // The E2E cookie auth server, which bundles the Auth package's server sources.
  'repo-fixtures': ['cookie-auth-fixture'],
  // Markdown everywhere and every manifest's scripts, with the path inventory for link targets.
  'repo-docs': ['documentation'],
  // Every source file that names a document.
  'repo-references': ['source-references'],
  // The import closures of the browser suites, the Auth fixture bundles and the
  // unit test groups, which read the sources those suites load.
  'repo-imports': ['browser-suite-imports', 'test-groups'],
  // The native lint toolchain smoke runs last and alone in the full local gate.
  'smoke:native-lint': ['native-lint.smoke'],
};

/** Projects whose Turbo tasks hash the path inventory; see path-inventory.ts. */
const inventoried = new Set(['repo-tasks', 'repo-docs']);

const assigned = Object.values(projects).flat();
const suites = readdirSync(new URL('./tests', import.meta.url))
  .filter((file) => file.endsWith('.test.ts'))
  .map((file) => file.slice(0, -'.test.ts'.length));
const misassigned = [
  ...suites.filter((suite) => assigned.filter((name) => name === suite).length !== 1),
  ...assigned.filter((name) => !suites.includes(name)),
];
if (misassigned.length > 0) {
  throw new Error(`Assign each Verification suite to exactly one project: ${misassigned.join(', ')}.`);
}

export default defineDaoyuanVitestConfig({
  root: workspaceRoot,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    projects: Object.entries(projects).map(([name, files]) => ({
      extends: true,
      test: {
        name,
        include: files.map((file) => `tests/${file}.test.ts`),
        ...(inventoried.has(name) && { globalSetup: ['tests/support/path-inventory-setup.ts'] }),
      },
    })),
  },
});
