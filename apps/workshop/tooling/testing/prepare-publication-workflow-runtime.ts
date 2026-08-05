import {
  cpSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';

function isUnitTestSource(path: string): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(basename(path));
}

function isGeneratedWorkflowSource(sourceRoot: string, path: string): boolean {
  const generatedRoot = join('app', '.well-known', 'workflow');
  const sourceRelativePath = relative(sourceRoot, path);
  return sourceRelativePath === generatedRoot
    || sourceRelativePath.startsWith(`${generatedRoot}${sep}`);
}

export function cleanupPublicationWorkflowTestRoot(options: Readonly<{
  tempRoot: string;
  testRoot: string;
}>): void {
  const tempRoot = resolve(options.tempRoot);
  const testRoot = resolve(options.testRoot);
  const isWorkflowTempRoot = basename(tempRoot) === 'workflow-vitest'
    && basename(dirname(tempRoot)) === '.tmp';
  const isProcessOwnedTestRoot = dirname(testRoot) === tempRoot
    && basename(testRoot) === String(process.pid);

  if (!isWorkflowTempRoot || !isProcessOwnedTestRoot) {
    throw new Error(
      `Refusing to remove unsafe Workflow test root: ${testRoot}`,
    );
  }

  rmSync(testRoot, { recursive: true, force: true });
}

/**
 * @workflow/vitest bundles project-local step dependencies with its own
 * esbuild process, so Vite aliases do not reach the generated steps bundle.
 * Build from a fresh ignored source snapshot whose own tsconfig contains the
 * exact test port alias. Relative source paths remain `src/...`, preserving the
 * production workflow and step identities used by the Vitest client transform.
 */
/**
 * @workflow/vitest bundles project-local step dependencies with its own
 * esbuild process, so Vite aliases do not reach the generated steps bundle.
 * Build from a fresh ignored source snapshot whose own tsconfig contains the
 * exact test port aliases. Relative source paths remain `src/...`, preserving
 * the production workflow and step identities used by the Vitest client
 * transform. (A symlinked source tree was attempted; the bundle resolves
 * through the symlink to real paths and loses those identities.)
 */
export function preparePublicationWorkflowTestRuntime(options: Readonly<{
  runtimeRoot: string;
  sourceRoot: string;
  stepServiceDouble: string;
  tempRoot: string;
  testRoot: string;
}>): void {
  const runtimeRoot = resolve(options.runtimeRoot);
  const testRoot = resolve(options.testRoot);
  if (dirname(runtimeRoot) !== testRoot || basename(runtimeRoot) !== 'runtime') {
    throw new Error(`Unexpected Workflow runtime root: ${runtimeRoot}`);
  }

  const runtimeSourceRoot = join(options.runtimeRoot, 'src');
  const runtimeDouble = join(
    options.runtimeRoot,
    'tooling/testing/workflow-step-service.ts',
  );

  cleanupPublicationWorkflowTestRoot(options);
  mkdirSync(dirname(runtimeDouble), { recursive: true });
  cpSync(options.sourceRoot, runtimeSourceRoot, {
    recursive: true,
    filter: (source) => !isUnitTestSource(source)
      && !isGeneratedWorkflowSource(options.sourceRoot, source),
  });
  cpSync(options.stepServiceDouble, runtimeDouble);
  writeFileSync(
    join(options.runtimeRoot, 'package.json'),
    `${JSON.stringify({
      private: true,
      type: 'module',
      imports: {
        '#workshop/provider/*': './src/platform/providers/vercel/*.ts',
      },
    }, null, 2)}\n`,
  );
  writeFileSync(
    join(options.runtimeRoot, 'tsconfig.json'),
    `${JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: {
          '@/modules/publication/workflow/step-service': [
            'tooling/testing/workflow-step-service.ts',
          ],
          '@/modules/validation/workflow/step-service': [
            'tooling/testing/workflow-step-service.ts',
          ],
          '@/*': ['src/*'],
        },
      },
      include: ['src/**/*.ts', 'src/**/*.tsx', 'tooling/testing/**/*.ts'],
    }, null, 2)}\n`,
  );
}
