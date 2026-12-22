import { execFileSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

import { authFixtureFiles } from '../../../e2e/fixtures/cookie-auth-server';
import type { DryRunTask } from '../check-affected.ts';
import { browserSuites, browserSuiteTasks, hashedFiles } from './support/browser-suites.ts';
import { repositoryTasks, sharedTransits, unhashedImports } from './support/task-imports.ts';

const root = process.cwd();

/**
 * The repository modules that a suite's own specs, fixtures and bundle
 * entries reach through their imports. Each workspace's dependency hash
 * covers packages from outside the repository.
 */
async function importClosure(entries: readonly string[]): Promise<string[]> {
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: [...entries],
    bundle: true,
    write: false,
    metafile: true,
    outdir: 'closure',
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    // The fixtures bundle Workshop modules with these conditions.
    conditions: ['cloudflare', 'style'],
    loader: Object.fromEntries(['.html', '.jpg', '.min.js', '.png', '.svg', '.wasm', '.webp', '.woff', '.woff2']
      .map((extension) => [extension, 'empty' as const])),
    plugins: [{
      name: 'repository-modules',
      setup(bundle) {
        bundle.onResolve({ filter: /^[^./]/ }, ({ path }) => (
          /^@(?:daoyuan)?\//u.test(path) ? undefined : { path, external: true }
        ));
      },
    }],
  });
  return Object.keys(metafile.inputs)
    .filter((input) => !input.includes(':') && !input.includes('/node_modules/'))
    // A Vite import query such as `?no-inline` is not part of the file's name.
    .map((input) => input.replace(/\?.*$/u, ''));
}

describe('browser suite inputs', () => {
  // The Auth fixtures replace their Redis repositories while bundling, so the
  // next test reads those bundles instead of the static imports.
  it.each(['runtime', 'composition', 'wikiFixtures', 'wikiPages', 'wikiRouting', 'wikiLayout', 'crossZone', 'cloudflarePreview'] as const)(
    'hashes every repository module the %s suite imports', async (suite) => {
      const tasks = browserSuiteTasks();
      const task = tasks.find(({ taskId }) => taskId === browserSuites[suite])!;
      const entries = Object.keys(task.inputs)
        .map((file) => relative(root, resolve(root, task.directory, file)))
        .filter((file) => /\.tsx?$/u.test(file) && !file.endsWith('.d.ts'));
      const hashed = hashedFiles(tasks, task.taskId);
      expect((await importClosure(entries)).filter((file) => !hashed.has(resolve(root, file)))).toEqual([]);
    },
    60_000,
  );

  it('hashes every repository module the Auth fixtures bundle', async () => {
    const tasks = browserSuiteTasks();
    const variants = [
      [browserSuites.cookie, {}],
      [browserSuites.dpop, { consumer: 'wiki' }],
      [browserSuites.dpop, { consumer: 'workshop', workshopReact: true }],
    ] as const;
    for (const [suite, options] of variants) {
      const hashed = hashedFiles(tasks, suite);
      const files = await authFixtureFiles(options);
      expect(files, suite).toContain('apps/wiki/src/app/api/auth/session/route.ts');
      expect(files.filter((file) => !hashed.has(resolve(root, file))), suite).toEqual([]);
    }
  }, 120_000);

  // Verification's cookie-auth-fixture suite starts the cookie, Wiki DPoP and
  // Workshop variants, so its task must hash what all three bundle.
  it('hashes every repository module the fixture lifecycle suite bundles', async () => {
    const fixtureTask = '@daoyuan/verification#test:repo-fixtures';
    const { tasks } = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
      'run', 'test:repo-fixtures', '--filter=@daoyuan/verification', '--dry=json',
    ], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })) as { tasks: DryRunTask[] };
    const hashed = hashedFiles(tasks, fixtureTask);
    expect(hashed).toContain(resolve(root, 'apps/wiki/src/app/api/auth/session/route.ts'));
    for (const options of [{}, { consumer: 'wiki' }, { consumer: 'workshop', workshopReact: true }] as const) {
      const files = await authFixtureFiles(options);
      expect(files.filter((file) => !hashed.has(resolve(root, file))), JSON.stringify(options)).toEqual([]);
    }
  }, 120_000);

  // A workspace may leave operational scripts, test helpers or framework
  // configuration out of its `transit` so that its consumers ignore them.
  // Whatever a shared `transit`, lint or typecheck still loads must then be
  // hashed, including what it reaches in other workspaces.
  it('hashes every repository module that shared transits and static checks load', () => {
    const repository = repositoryTasks();
    const known = new Set(repository.map(({ taskId }) => taskId));
    const tasks = [...repository, ...browserSuiteTasks().filter(({ taskId }) => !known.has(taskId))];
    const shared = sharedTransits(tasks);
    expect(shared).toEqual(expect.arrayContaining(['@daoyuan/config#transit', '@daoyuan/dev-tooling#transit', '@daoyuan/cli#transit']));
    const checks = tasks.filter(({ taskId }) => /#(?:lint|typecheck)$/u.test(taskId)).map(({ taskId }) => taskId);
    expect(checks.length).toBeGreaterThan(100);
    expect(unhashedImports(tasks, [...shared, ...checks])).toEqual([]);
  }, 180_000);

  // Unit tasks hash their own workspace and dependency transits, so a test or
  // Vitest setup that loads an excluded helper must name it explicitly.
  it('hashes every repository module that unit tests load', () => {
    const tasks = repositoryTasks();
    const units = tasks
      .filter(({ taskId, command }) => /#test:unit(?::|$)/u.test(taskId) && command !== '<NONEXISTENT>')
      .map(({ taskId }) => taskId);
    expect(units.length).toBeGreaterThan(40);
    const entry = (file: string) => /\.test\.[cm]?[jt]sx?$|\/vitest[^/]*\.[cm]?ts$|\/vitest[.-]setup|\/setup\//u.test(file);
    expect(unhashedImports(tasks, units, entry)).toEqual([]);
  }, 300_000);
});
