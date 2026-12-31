import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import type { DryRunTask } from '../../check-affected.ts';
import { wikiSuites } from '../../../../e2e/fixtures/wiki-suites';

const root = process.cwd();

/** Every file in a task's cache key: its own inputs and those of the tasks it depends on. */
export function hashedFiles(tasks: readonly DryRunTask[], taskId: string): Set<string> {
  const byId = new Map(tasks.map((task) => [task.taskId, task]));
  const files = new Set<string>();
  const pending = [taskId];
  const seen = new Set(pending);
  while (pending.length > 0) {
    const task = byId.get(pending.pop()!)!;
    for (const file of Object.keys(task.inputs)) files.add(resolve(root, task.directory, file));
    for (const dependency of task.dependencies) {
      if (!seen.has(dependency)) {
        seen.add(dependency);
        pending.push(dependency);
      }
    }
  }
  return files;
}

export const wikiSuiteTasks = Object.keys(wikiSuites).map((suite) => `test:wiki-${suite}`);
export const browserSuiteOwners = ['ui', 'editor', 'notifications', 'previewer', 'registry', 'release-presentation', 'workshop-client'];
let browserSuiteGraph: { tasks: DryRunTask[] } | undefined;
/**
 * One hashing dry run for the browser and unit suites the browser-input tests
 * read. A task's inputs and dependencies are its own whichever other tasks the
 * run selects, so the tests share it.
 */
export function browserSuiteTasks(): DryRunTask[] {
  browserSuiteGraph ??= JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
    'run', 'test:unit', 'test:e2e', 'test:e2e:navigation', 'test:e2e:composition', 'test:e2e:transport',
    'test:workflow:cloudflare', 'test:workshop-runtime', 'test:auth-cookie-flow',
    'test:auth-dpop-flow', 'test:e2e:cloudflare-preview:default', ...wikiSuiteTasks, 'typecheck', 'lint', '--dry=json',
    ...[...browserSuiteOwners, 'workshop', 'scripts', 'e2e', 'tavern-runtime', 'world-map'].map((owner) => `--filter=@daoyuan/${owner}`),
  ], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })) as { tasks: DryRunTask[] };
  return browserSuiteGraph.tasks;
}

// A suite reruns when a file it loads changes, and only then. Bundled suites
// follow each workspace's own `sources`, not its upstream `transit` chain.
// Wiki cross-zone and Cloudflare preview build the whole Workshop Worker, so
// they stay on Workshop's transit chain.
export const browserSuites = {
  cookie: '@daoyuan/e2e#test:auth-cookie-flow',
  dpop: '@daoyuan/e2e#test:auth-dpop-flow',
  runtime: '@daoyuan/e2e#test:workshop-runtime',
  composition: '@daoyuan/workshop#test:e2e:composition',
  wikiFixtures: '@daoyuan/e2e#test:wiki-fixtures',
  wikiPages: '@daoyuan/e2e#test:wiki-pages',
  wikiRouting: '@daoyuan/e2e#test:wiki-routing',
  wikiLayout: '@daoyuan/e2e#test:wiki-layout',
  crossZone: '@daoyuan/e2e#test:wiki-cross-zone',
  cloudflarePreview: '@daoyuan/workshop#test:e2e:cloudflare-preview:default',
} as const;
