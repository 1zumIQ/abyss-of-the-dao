import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { slashPath } from './shared';

export const ARCHITECTURE_BASELINE_DIST_DIR_ENV =
  'DAOYUAN_ARCHITECTURE_BASELINE_NEXT_DIST_DIR';

const NEXT_MUTABLE_PROJECT_FILES = [
  'tsconfig.json',
  'tsconfig.next.json',
  'next-env.d.ts',
] as const;

type ProjectFileSnapshot = {
  pathname: string;
  content?: Buffer;
  mode?: number;
  atime?: Date;
  mtime?: Date;
};

export type NextBuildRunner = (
  projectRoot: string,
  buildDir: string,
  environment: Readonly<Record<string, string | undefined>>,
) => Promise<void>;

export async function withTemporaryNextBuild<T>(
  projectRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
  extract: (buildDir: string) => Promise<T>,
  runBuild: NextBuildRunner = runTemporaryNextBuild,
): Promise<T> {
  const nextRoot = path.join(projectRoot, '.next');
  const nextRootExisted = fs.existsSync(nextRoot);
  fs.mkdirSync(nextRoot, { recursive: true });
  const absoluteBuildDir = fs.mkdtempSync(path.join(nextRoot, 'architecture-baseline-'));
  const buildDir = slashPath(path.relative(projectRoot, absoluteBuildDir));
  const projectFileSnapshots = snapshotNextMutableProjectFiles(projectRoot);

  try {
    await runBuild(projectRoot, buildDir, createNextBuildEnvironment(projectRoot, buildDir, environment));
    return await extract(buildDir);
  } finally {
    try {
      restoreNextMutableProjectFiles(projectFileSnapshots);
    } finally {
      fs.rmSync(absoluteBuildDir, { recursive: true, force: true });
      if (!nextRootExisted && fs.existsSync(nextRoot) && fs.readdirSync(nextRoot).length === 0) {
        fs.rmdirSync(nextRoot);
      }
    }
  }
}

function snapshotNextMutableProjectFiles(projectRoot: string): ProjectFileSnapshot[] {
  return NEXT_MUTABLE_PROJECT_FILES.map((filename) => {
    const pathname = path.join(projectRoot, filename);
    if (!fs.existsSync(pathname)) return { pathname };
    const stat = fs.statSync(pathname);
    return {
      pathname,
      content: fs.readFileSync(pathname),
      mode: stat.mode,
      atime: stat.atime,
      mtime: stat.mtime,
    };
  });
}

function restoreNextMutableProjectFiles(snapshots: readonly ProjectFileSnapshot[]): void {
  for (const snapshot of snapshots) {
    if (snapshot.content === undefined) {
      fs.rmSync(snapshot.pathname, { force: true });
      continue;
    }
    fs.writeFileSync(snapshot.pathname, snapshot.content);
    if (snapshot.mode !== undefined) fs.chmodSync(snapshot.pathname, snapshot.mode);
    if (snapshot.atime && snapshot.mtime) {
      fs.utimesSync(snapshot.pathname, snapshot.atime, snapshot.mtime);
    }
  }
}

async function runTemporaryNextBuild(
  projectRoot: string,
  buildDir: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  const next = path.join(projectRoot, 'node_modules', '.bin', 'next');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(next, ['build'], {
      cwd: projectRoot,
      env: { ...environment } as NodeJS.ProcessEnv,
      stdio: 'inherit',
    });
    child.once('error', () => reject(new Error('Unable to start the temporary Next build.')));
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(
        `Temporary Next build failed with exit code ${code ?? 'unknown'}.`,
      ));
    });
  });
}

export function createNextBuildEnvironment(
  projectRoot: string,
  buildDir: string,
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  assertProjectLocalBuildDir(projectRoot, buildDir);
  return {
    ...environment,
    [ARCHITECTURE_BASELINE_DIST_DIR_ENV]: buildDir,
  };
}

export function assertProjectLocalBuildDir(projectRoot: string, buildDir: string): string {
  const resolved = path.resolve(projectRoot, buildDir);
  const relative = path.relative(projectRoot, resolved);
  if (
    !relative
    || relative === '..'
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error('The architecture baseline Next distDir must stay inside the project root.');
  }
  return resolved;
}
