import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { vitestProbeMaxWorkers } from '@daoyuan/config/testing/vitest-budget';

type PackageJson = Readonly<{ scripts?: Readonly<Record<string, string>> }>;
type TurboConfig = Readonly<{ tasks?: Readonly<Record<string, unknown>> }>;

const root = process.cwd();

function readJson<T>(pathname: string): T {
  return JSON.parse(readFileSync(resolve(root, pathname), 'utf8')) as T;
}

const turbo = readJson<TurboConfig>('turbo.json');

// Whether a suite is a probe depends on what its test file says, so this
// reads the probe owners' test files rather than Turbo's graph.
describe('probe suites', () => {
  it('runs workerd and heap-capped probes as their own task on the probe budget', () => {
    const probeOwners = [
      'apps/wiki', 'apps/workshop',
      'packages/agent-runtime', 'packages/notifications', 'packages/publication', 'packages/registry',
    ];
    const workspaces = ['apps', 'packages', 'tooling'].flatMap((parent) => readdirSync(resolve(root, parent))
      .map((name) => `${parent}/${name}`)
      .filter((directory) => existsSync(resolve(root, directory, 'package.json')))).sort();
    expect(workspaces.filter((directory) => readJson<PackageJson>(`${directory}/package.json`).scripts?.['test:probes']))
      .toEqual(probeOwners);
    expect(turbo.tasks?.['test:probes']).toEqual(turbo.tasks?.['test:unit']);
    for (const owner of probeOwners) {
      const scripts = readJson<PackageJson>(`${owner}/package.json`).scripts;
      const unitProjects = owner === 'apps/wiki' ? '--project node --project browser' : '--project unit';
      expect(scripts?.['test:unit'], owner).toBe(`vitest run --config vitest.config.ts ${unitProjects}`);
      // VITEST_MAX_WORKERS overrides a configured maxWorkers, so the script assigns the probe budget.
      expect(scripts?.['test:probes'], owner)
        .toBe(`VITEST_MAX_WORKERS=${vitestProbeMaxWorkers} vitest run --config vitest.config.ts --project probes`);
      if (existsSync(resolve(root, owner, 'turbo.json'))) {
        const tasks = readJson<TurboConfig>(`${owner}/turbo.json`).tasks;
        expect(tasks?.['test:probes'], owner).toEqual(tasks?.['test:unit']);
      }
      // A suite that starts workerd or caps a subprocess heap is a probe.
      const configuration = readFileSync(resolve(root, owner, 'vitest.config.ts'), 'utf8');
      // Workshop's *.workers.test.ts run in the separate Cloudflare workflow suite.
      const suites = ['src', 'tooling'].filter((dir) => existsSync(resolve(root, owner, dir)))
        .flatMap((dir) => readdirSync(resolve(root, owner, dir), { recursive: true, encoding: 'utf8' })
          .filter((file) => /\.test\.tsx?$/u.test(file)
            && !(owner === 'apps/workshop' && file.endsWith('.workers.test.ts')))
          .map((file) => `${dir}/${file}`));
      const probes = suites.filter((file) => /new Miniflare\(|WorkerHarness\.start\(|--max-old-space-size/u
        .test(readFileSync(resolve(root, owner, file), 'utf8')));
      expect(probes.length, owner).toBeGreaterThan(0);
      for (const probe of probes) expect(configuration, `${owner}: ${probe}`).toContain(`'${probe}'`);
      // A listed probe that moved would leave the probe task without it.
      for (const [, listed] of configuration.matchAll(/'((?:src|tooling)\/[^'*]+\.test\.tsx?)'/gu)) {
        expect(suites, `${owner}: ${listed}`).toContain(listed);
      }
      // Wiki has two hand-written unit projects. Inspect Vitest's discovery so
      // forgetting to exclude a probe from either project cannot run it twice.
      if (owner === 'apps/wiki') {
        const cwd = resolve(root, owner);
        const files = JSON.parse(execFileSync(resolve(cwd, 'node_modules/.bin/vitest'),
          ['list', '--filesOnly', '--json'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        )) as { file: string; projectName: string }[];
        for (const probe of probes) {
          expect(files.filter(({ file }) => file === resolve(cwd, probe)).map(({ projectName }) => projectName), probe)
            .toEqual(['probes']);
        }
      }
    }
  });
});
