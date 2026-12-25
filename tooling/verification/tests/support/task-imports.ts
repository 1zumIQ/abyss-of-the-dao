import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { readModuleFacts } from '@daoyuan/build-analysis/import-graph';
import { createProjectModuleResolver, type ProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';

import type { DryRunTask } from '../../check-affected.ts';
import { hashedFiles } from './browser-suites.ts';

const root = process.cwd();
// Stylesheets reach their consumers through the `stylesheets` chain instead.
const source = /\.(?:[cm]?[jt]sx?|vue)$/u;
// The lint runner and its plugins, which every lint task names by path.
const ignored = /^tooling\/verification\/(?!tests\/)/u;

let checkout: { tracked: ReadonlySet<string>; resolver: ProjectModuleResolver } | undefined;
const importsByFile = new Map<string, readonly string[]>();

/** The tracked files one source imports, parsed once for every check of this checkout. */
function importsOf(file: string): readonly string[] {
  let targets = importsByFile.get(file);
  if (targets === undefined) {
    const { resolver, tracked } = readCheckout();
    targets = readModuleFacts(file).references
      .map(({ specifier }) => resolver.resolveLocalModule(file, specifier))
      .filter((target): target is string => target !== null && tracked.has(target));
    importsByFile.set(file, targets);
  }
  return targets;
}

function readCheckout() {
  return checkout ??= {
    tracked: new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\0').filter(Boolean).map((file) => resolve(root, file))),
    resolver: createProjectModuleResolver(root, 'tsconfig.json'),
  };
}

/**
 * The repository modules that each listed task's own workspace sources reach
 * through their imports and that the task's cache key does not hash. A workspace may leave a file out of its
 * `transit` or `sources` only when every task that loads it names it.
 */
export function unhashedImports(
  tasks: readonly DryRunTask[],
  taskIds: readonly string[],
  entry: (file: string) => boolean = () => true,
): string[] {
  const { tracked } = readCheckout();
  const byId = new Map(tasks.map((task) => [task.taskId, task]));
  const missing: string[] = [];
  for (const taskId of taskIds) {
    const task = byId.get(taskId)!;
    const hashed = hashedFiles(tasks, taskId);
    const pending: string[] = [];
    for (const input of Object.keys(task.inputs)) {
      // Files from other workspaces are followed from the workspace's own.
      if (input.startsWith('../')) continue;
      const file = resolve(root, task.directory, input);
      if (source.test(file) && !/\.d\.[cm]?ts$/u.test(file) && tracked.has(file) && entry(file)) pending.push(file);
    }
    const seen = new Set(pending);
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
      for (const target of importsOf(file)) {
        if (!source.test(target) || seen.has(target) || ignored.test(target.slice(root.length + 1))) continue;
        seen.add(target);
        if (!hashed.has(target)) missing.push(`${taskId}: ${file.slice(root.length + 1)} imports ${target.slice(root.length + 1)}`);
        pending.push(target);
      }
    }
  }
  return missing;
}

/** The `transit` tasks that a task of another workspace depends on. */
export function sharedTransits(tasks: readonly DryRunTask[]): string[] {
  const shared = new Set<string>();
  for (const task of tasks) {
    const owner = task.taskId.slice(0, task.taskId.lastIndexOf('#'));
    for (const dependency of task.dependencies) {
      if (dependency.endsWith('#transit') && !dependency.startsWith(`${owner}#`)) shared.add(dependency);
    }
  }
  return [...shared].sort();
}

let repositoryGraph: DryRunTask[] | undefined;
/**
 * Every workspace's lint, typecheck and unit tasks, the generated Vitest
 * groups included, with the transits they depend on, from one hashing dry run.
 */
export function repositoryTasks(): DryRunTask[] {
  const groups = execFileSync('git', ['ls-files', '-z', '*package.json'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean)
    .flatMap((file) => Object.keys((JSON.parse(readFileSync(resolve(root, file), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {}))
    .filter((script) => /^test:unit:/u.test(script));
  repositoryGraph ??= (JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
    'run', 'lint', 'typecheck', 'test:unit', ...new Set(groups), '--dry=json',
  ], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })) as { tasks: DryRunTask[] }).tasks;
  return repositoryGraph;
}
