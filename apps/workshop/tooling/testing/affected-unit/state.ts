import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  isAbsolute,
  matchesGlob,
  relative,
  resolve,
  sep,
} from 'node:path';

import { z } from 'zod';

import {
  WORKSHOP_UNIT_ROOT_GIT_PATHS,
  WORKSHOP_UNIT_WORKSPACE_FILTER,
  workshopUnitForceRerunPatterns,
} from './contract';

const workspaceListSchema = z.array(z.object({
  path: z.string().min(1),
}));

export type AffectedUnitStateOptions = Readonly<{
  comparisonCommit: string;
  environment?: NodeJS.ProcessEnv;
  repositoryRoot: string;
}>;

export type GitStateFingerprintOptions = AffectedUnitStateOptions & Readonly<{
  forceRerunPatterns?: readonly string[];
  relevantPaths: readonly string[];
}>;

function commandOutput(
  command: string,
  args: readonly string[],
  options: Pick<AffectedUnitStateOptions, 'environment' | 'repositoryRoot'>,
): Buffer {
  return execFileSync(command, args, {
    cwd: options.repositoryRoot,
    encoding: 'buffer',
    env: options.environment ?? process.env,
    maxBuffer: 256 * 1024 * 1024,
  });
}

export function resolveWorkshopUnitGitPaths(
  options: Pick<AffectedUnitStateOptions, 'environment' | 'repositoryRoot'>,
): string[] {
  const repositoryRoot = resolve(options.repositoryRoot);
  const raw = commandOutput(
    'pnpm',
    [
      '--silent',
      '--filter',
      WORKSHOP_UNIT_WORKSPACE_FILTER,
      'list',
      '--depth',
      '-1',
      '--json',
    ],
    { ...options, repositoryRoot },
  ).toString('utf8');
  const workspaces = workspaceListSchema.parse(JSON.parse(raw) as unknown);

  const workspacePaths = workspaces.map(({ path: workspacePath }) => {
    const pathname = relative(
      repositoryRoot,
      resolve(repositoryRoot, workspacePath),
    );
    if (
      pathname === ''
      || pathname === '..'
      || pathname.startsWith(`..${sep}`)
      || isAbsolute(pathname)
    ) {
      throw new Error(
        `Workshop dependency workspace is outside the repository: ${workspacePath}`,
      );
    }
    return pathname.split(sep).join('/');
  });

  return [
    ...workspacePaths,
    ...WORKSHOP_UNIT_ROOT_GIT_PATHS,
  ].sort();
}

export function fingerprintGitState(
  options: GitStateFingerprintOptions,
): string {
  const repositoryRoot = resolve(options.repositoryRoot);
  const commandOptions = { ...options, repositoryRoot };
  const relevantPaths = [...new Set(options.relevantPaths)].sort();
  const forceRerunPatterns = [...new Set(options.forceRerunPatterns ?? [])]
    .sort();
  if (relevantPaths.length === 0) {
    throw new Error('Expected at least one Workshop unit-test input path.');
  }

  const gitOutput = (args: readonly string[]) => commandOutput(
    'git',
    ['-c', 'core.fsmonitor=false', ...args],
    commandOptions,
  );
  const changedPaths = new Set<string>();
  const addChangedPaths = (value: Buffer): void => {
    for (const pathname of value.toString('utf8').split('\0').filter(Boolean)) {
      changedPaths.add(pathname);
    }
  };

  addChangedPaths(gitOutput([
    'diff',
    '--name-only',
    '-z',
    '--no-ext-diff',
    `${options.comparisonCommit}...HEAD`,
  ]));
  addChangedPaths(gitOutput([
    'diff',
    '--cached',
    '--name-only',
    '-z',
    '--no-ext-diff',
  ]));
  addChangedPaths(gitOutput([
    'ls-files',
    '--others',
    '--modified',
    '--exclude-standard',
    '-z',
  ]));

  const observedPaths = [...changedPaths]
    .filter((pathname) => (
      relevantPaths.some((relevantPath) => (
        pathname === relevantPath
        || pathname.startsWith(`${relevantPath}/`)
      ))
      || forceRerunPatterns.some((pattern) => matchesGlob(pathname, pattern))
    ))
    .sort();
  const fingerprint = createHash('sha256');
  const addRecord = (label: string, value: string): void => {
    const bytes = Buffer.from(value);
    fingerprint.update(`${label}\0${bytes.byteLength}\0`);
    fingerprint.update(bytes);
  };

  addRecord('relevant-paths', relevantPaths.join('\0'));
  addRecord('force-rerun-patterns', forceRerunPatterns.join('\0'));
  addRecord('changed-paths', observedPaths.join('\0'));

  return fingerprint.digest('hex');
}

export function fingerprintAffectedUnitState(
  options: AffectedUnitStateOptions,
): string {
  return fingerprintGitState({
    ...options,
    forceRerunPatterns: workshopUnitForceRerunPatterns(),
    relevantPaths: resolveWorkshopUnitGitPaths(options),
  });
}
