import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';
import { configurationEntries, suiteClosure, type ClosureMemo, type SuiteClosure } from './closure.ts';

/**
 * The workspaces whose Vitest configuration declares unit test groups. Each
 * group `<name>` is the Vitest project `unit:<name>` and the Turbo task
 * `test:unit:<name>`, whose definition `pnpm -s write:test-groups` derives
 * from what the group's suites load:
 *
 * - each directory of the workspace that holds a loaded source, without
 *   its subdirectories or test files, and each loaded test file by name;
 * - the `transit` task of every other workspace with a loaded file, and by
 *   name each loaded file its `transit` does not hash, such as a test helper.
 *
 * The workspace's `test:unit` and `test:probes` keep hashing everything
 * else, minus the grouped suites, so a grouped suite's edit reruns its group
 * alone.
 */
export const groupedWorkspaces: readonly string[] = ['apps/workshop', 'packages/editor'];

export const groupTask = (name: string) => `test:unit:${name}`;
const groupProject = (name: string) => `unit:${name}`;
const groupScript = (name: string) => `vitest run --config vitest.config.ts --project ${groupProject(name)}`;

const vitestTasks = ['test:unit', 'test:probes'] as const;
const testFile = /\.test\.[^/]*$/u;
// Inputs that every group task hashes besides what its suites load.
const sharedInputs = ['package.json', 'tsconfig.json', 'tsconfig.test.json'];

/** One suite as Vitest lists it, workspace-relative. */
export type ListedSuite = Readonly<{ file: string; project: string }>;

export type TaskDefinition = {
  dependsOn?: string[];
  env?: string[];
  inputs?: string[];
  outputs?: string[];
  [key: string]: unknown;
};

type TurboJson = { tasks: Record<string, TaskDefinition>; [key: string]: unknown };
type PackageJson = { name: string; scripts?: Record<string, string>; [key: string]: unknown };

export type GroupedWorkspace = Readonly<{
  workspace: string;
  suites: readonly ListedSuite[];
  /** Group name → its suites, sorted. */
  groups: ReadonlyMap<string, readonly string[]>;
  /** Group name → what its suites and the configuration load. */
  closures: ReadonlyMap<string, SuiteClosure>;
  /** Suites the `test:unit` and `test:probes` tasks run → what they load. */
  ungrouped: SuiteClosure;
}>;

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

/** Vitest's discovery: every suite and its project. `ungrouped` lists the inventory without the groups. */
export function listSuites(repository: string, workspace: string, ungrouped = false): ListedSuite[] {
  const cwd = path.join(repository, workspace);
  const listed = JSON.parse(execFileSync(path.join(cwd, 'node_modules/.bin/vitest'), ['list', '--filesOnly', '--json'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, DAOYUAN_VITEST_UNGROUPED: String(ungrouped) },
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })) as { file: string; projectName: string }[];
  return listed
    .map(({ file, projectName }) => ({ file: path.relative(cwd, file).split(path.sep).join('/'), project: projectName }))
    .sort((left, right) => (left.file < right.file ? -1 : left.file > right.file ? 1 : 0));
}

/** The suites of each group and what they load. */
export function analyzeWorkspace(repository: string, workspace: string, suites: readonly ListedSuite[]): GroupedWorkspace {
  const root = path.join(repository, workspace);
  const tsconfig = existsSync(path.join(root, 'tsconfig.test.json')) ? 'tsconfig.test.json' : 'tsconfig.json';
  const context = { repository, workspace: root, resolver: createProjectModuleResolver(repository, path.join(workspace, tsconfig)) };
  const memo: ClosureMemo = new Map();
  const configuration = configurationEntries(context, path.join(root, 'vitest.config.ts'));
  const groups = new Map<string, string[]>();
  for (const { file, project } of suites) {
    if (!project.startsWith('unit:')) continue;
    const name = project.slice('unit:'.length);
    groups.set(name, [...groups.get(name) ?? [], file]);
  }
  // The configuration names directories as alias roots; its own reads are not a suite's.
  const trusted = new Set(configuration.map((file) => path.relative(repository, file)));
  const closureOf = (files: readonly string[]): SuiteClosure => {
    const { files: loaded, unsafe } = suiteClosure(context, [...configuration, ...files.map((file) => path.join(root, file))], memo);
    return { files: loaded, unsafe: new Map([...unsafe].filter(([file]) => !trusted.has(file))) };
  };
  return {
    workspace,
    suites,
    groups,
    closures: new Map([...groups].map(([name, files]) => [name, closureOf(files)])),
    ungrouped: closureOf(suites.filter(({ project }) => !project.startsWith('unit:')).map(({ file }) => file)),
  };
}

/** A path as a Turbo glob that matches only itself. */
export const turboLiteral = (file: string) => file.replace(/[*?[\]{}()!\\]/gu, '\\$&');

/** Each workspace directory and package name, and the files its `transit` task hashes, repository-relative. */
export type TransitInputs = ReadonlyMap<string, Readonly<{ name: string; files: ReadonlySet<string> }>>;

export function readTransitInputs(repository: string): TransitInputs {
  const { tasks } = JSON.parse(execFileSync(path.join(repository, 'node_modules/.bin/turbo'), ['run', 'transit', '--dry=json'], {
    cwd: repository, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })) as { tasks: { package: string; directory: string; inputs: Record<string, string> }[] };
  return new Map(tasks.map((task) => [task.directory, {
    name: task.package,
    files: new Set(Object.keys(task.inputs).map((file) => path.posix.join(task.directory, file))),
  }]));
}

function workspaceOf(transit: TransitInputs, file: string): string | undefined {
  return [...transit.keys()].find((directory) => file.startsWith(`${directory}/`));
}

/** The Turbo task of one group: what its closure loads, and nothing else. */
export function groupDefinition(
  repository: string,
  workspace: string,
  closure: SuiteClosure,
  transit: TransitInputs,
): TaskDefinition {
  const own = new Set<string>();
  const literals = new Set<string>();
  const dependencies = new Set<string>();
  for (const file of closure.files) {
    if (file.startsWith(`${workspace}/`)) {
      const relative = file.slice(workspace.length + 1);
      const directory = path.posix.dirname(relative);
      // Files at the workspace root, such as its configuration, are hashed by name.
      if (testFile.test(relative) || directory === '.') literals.add(turboLiteral(relative));
      else own.add(`${turboLiteral(directory)}/*`);
      continue;
    }
    const owner = workspaceOf(transit, file);
    if (owner !== undefined) dependencies.add(`${transit.get(owner)!.name}#transit`);
    if (owner === undefined || !transit.get(owner)!.files.has(file)) literals.add(`$TURBO_ROOT$/${turboLiteral(file)}`);
  }
  const sorted = (values: Iterable<string>) => [...values].sort();
  return {
    dependsOn: sorted(dependencies),
    env: ['CI', 'NODE_ENV'],
    inputs: [
      ...sorted(own),
      // A directory's other suites belong to other tasks; the group's own are listed by name.
      '!**/*.test.*',
      ...sorted(new Set([...sharedInputs.filter((file) => existsSync(path.join(repository, workspace, file))), ...literals])),
    ],
  };
}

export type GroupedFiles = Readonly<{
  turbo: TurboJson;
  manifest: PackageJson;
  problems: readonly string[];
}>;

/**
 * The workspace's turbo.json and package.json with the group tasks and
 * scripts written, and why a group cannot have a task of its own.
 */
export function writeGroups(repository: string, analysis: GroupedWorkspace, transit: TransitInputs): GroupedFiles {
  const { workspace } = analysis;
  const turbo = readJson<TurboJson>(path.join(repository, workspace, 'turbo.json'));
  const manifest = readJson<PackageJson>(path.join(repository, workspace, 'package.json'));
  const problems: string[] = [];
  const grouped = [...analysis.groups.values()].flat();
  for (const [name, closure] of analysis.closures) {
    for (const [file, reasons] of closure.unsafe) {
      problems.push(`${workspace} ${groupProject(name)}: ${file} ${[...new Set(reasons)].join(', ')}; keep the suites that load it out of the group`);
    }
  }
  // The ungrouped tasks must not need a grouped suite they no longer hash.
  for (const suite of grouped) {
    if (analysis.ungrouped.files.has(`${workspace}/${suite}`)) problems.push(`${workspace}: ungrouped suites load the grouped ${suite}`);
  }
  const tasks: Record<string, TaskDefinition> = {};
  for (const [key, definition] of Object.entries(turbo.tasks)) {
    if (key.startsWith('test:unit:')) continue;
    if (!(vitestTasks as readonly string[]).includes(key)) {
      tasks[key] = definition;
      continue;
    }
    const inputs = (definition.inputs ?? ['$TURBO_EXTENDS$']).filter((input) => !(input.startsWith('!') && testFile.test(input)));
    tasks[key] = { ...definition, inputs: [...inputs, ...grouped.map((suite) => `!${turboLiteral(suite)}`)] };
  }
  for (const [name, closure] of [...analysis.closures].sort(([left], [right]) => (left < right ? -1 : 1))) {
    tasks[groupTask(name)] = groupDefinition(repository, workspace, closure, transit);
  }
  const scripts: Record<string, string> = {};
  for (const [key, script] of Object.entries(manifest.scripts ?? {})) {
    if (key.startsWith('test:unit:')) continue;
    scripts[key] = script;
    if (key === 'test:unit') {
      for (const name of [...analysis.groups.keys()].sort()) scripts[groupTask(name)] = groupScript(name);
    }
  }
  return { turbo: { ...turbo, tasks }, manifest: { ...manifest, scripts }, problems };
}

export const formatJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
