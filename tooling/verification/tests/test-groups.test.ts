import { execFileSync } from 'node:child_process';
import { posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeWorkspace,
  groupedWorkspaces,
  groupTask,
  listSuites,
  readJson,
  readTransitInputs,
  writeGroups,
} from '../test-groups/plan.ts';

const root = process.cwd();
const rootScripts = readJson<{ scripts: Record<string, string> }>(resolve(root, 'package.json')).scripts;

type DryRunTask = Readonly<{
  taskId: string;
  directory: string;
  dependencies: readonly string[];
  inputs: Readonly<Record<string, string>>;
}>;

function dryRun(args: readonly string[]): DryRunTask[] {
  return (JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), ['run', ...args, '--dry=json'], {
    cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })) as { tasks: DryRunTask[] }).tasks;
}

describe.each(groupedWorkspaces)('unit test groups of %s', (workspace) => {
  const suites = listSuites(root, workspace);
  const analysis = analyzeWorkspace(root, workspace, suites);
  const names = [...analysis.groups.keys()];

  it('runs every suite of the old inventory exactly once', () => {
    const before = listSuites(root, workspace, true);
    expect(names.length).toBeGreaterThan(0);
    // A suite two projects include is listed twice; one none includes is missing.
    expect(suites.map(({ file }) => file)).toEqual(before.map(({ file }) => file));
    expect(new Set(suites.map(({ file }) => file)).size).toBe(suites.length);
    const project = new Map(before.map(({ file, project: name }) => [file, name]));
    for (const suite of suites) {
      expect(project.get(suite.file), suite.file).toBe(suite.project.startsWith('unit:') ? 'unit' : suite.project);
    }
  });

  it('writes each group task from what its suites load', () => {
    const { turbo, manifest, problems } = writeGroups(root, analysis, readTransitInputs(root));
    expect(problems).toEqual([]);
    const message = 'run pnpm -s write:test-groups';
    expect(readJson(resolve(root, workspace, 'turbo.json')), message).toEqual(turbo);
    expect(readJson(resolve(root, workspace, 'package.json')), message).toEqual(manifest);
  });

  it('runs each group in the test gate and the workspace test command', () => {
    const scripts = readJson<{ scripts: Record<string, string> }>(resolve(root, workspace, 'package.json')).scripts;
    for (const name of names) expect(rootScripts['check:test']?.split(/\s+/u)).toContain(groupTask(name));
    // One Vitest run of the unit projects, as before the groups.
    if (scripts.test !== undefined) expect(scripts.test).toContain("--project 'unit*'");
    expect(scripts['test:unit']).toBe('vitest run --config vitest.config.ts --project unit');
  });

  it('hashes every file a group loads in its task or the tasks it depends on', () => {
    const scripts = readJson<{ scripts: Record<string, string> }>(resolve(root, workspace, 'package.json')).scripts;
    const ungrouped = ['test:unit', 'test:probes'].filter((task) => scripts[task] !== undefined);
    const tasks = dryRun([...ungrouped, ...names.map(groupTask), `--filter=./${workspace}`]);
    const vitestTasks = tasks.filter(({ taskId }) => [...ungrouped, ...names.map(groupTask)].includes(taskId.split('#')[1]!));
    // An edit to one grouped suite reruns its group alone; one to the configuration reruns every task.
    for (const { file, project } of analysis.suites.filter((suite) => suite.project.startsWith('unit:'))) {
      expect(vitestTasks.filter(({ inputs }) => Object.hasOwn(inputs, file)).map(({ taskId }) => taskId), file)
        .toEqual([`${vitestTasks[0]!.taskId.split('#')[0]}#${groupTask(project.slice('unit:'.length))}`]);
    }
    for (const task of vitestTasks) expect(Object.hasOwn(task.inputs, 'vitest.config.ts'), task.taskId).toBe(true);
    const byId = new Map(tasks.map((task) => [task.taskId, task]));
    const hashed = (task: DryRunTask) => Object.keys(task.inputs).map((file) => posix.join(task.directory, file));
    for (const [name, closure] of analysis.closures) {
      const task = tasks.find(({ taskId }) => taskId.endsWith(`#${groupTask(name)}`))!;
      const covered = new Set(hashed(task));
      const pending = [...task.dependencies];
      for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
        const dependency = byId.get(id)!;
        for (const file of hashed(dependency)) covered.add(file);
        pending.push(...dependency.dependencies);
      }
      expect([...closure.files].filter((file) => !covered.has(file)), name).toEqual([]);
    }
  });
});
