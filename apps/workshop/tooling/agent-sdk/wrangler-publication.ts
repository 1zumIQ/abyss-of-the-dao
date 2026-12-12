import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { AGENT_SDK_ARCHIVE } from '@daoyuan/agent-runtime/sdk';
import type { AgentSdkPublishDependencies } from '@daoyuan/agent-runtime/sdk-publication';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import { wranglerCliEnvironment } from '../storage/bucket-cors';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';

const execFileAsync = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, '../..');
const wranglerPath = resolve(projectRoot, 'node_modules/.bin/wrangler');

type Target = 'preview' | 'production';

/** One SDK repository as its publication reads it. */
export type AgentSdkCheckout = Readonly<{
  /** The checkout `tooling/agent-environment/third-party.sh` clones, relative to the repository's `third-party/`. */
  directory: string;
  /** What the Agent's workspace receives: the tracked files under these paths. */
  trustedPaths: readonly string[];
}>;

type WranglerOptions = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  log(message: string): void;
}>;

/** The private bucket an SDK commit is published to for a deployment. */
export function agentSdkBucket(target: Target): string {
  return WORKSHOP_PRIVATE_BUCKET_NAMES[target];
}

/**
 * Runs one SDK publication through Git and Wrangler, staging files in a
 * temporary directory removed afterwards.
 */
export async function withWranglerSdkPublication<Result>(
  checkout: AgentSdkCheckout,
  target: Target,
  options: WranglerOptions,
  publish: (dependencies: AgentSdkPublishDependencies) => Promise<Result>,
): Promise<Result> {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), `daoyuan-${checkout.directory}-`));
  try {
    return await publish(await createWranglerDependencies(checkout, target, temporaryDirectory, options));
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function createWranglerDependencies(
  checkout: AgentSdkCheckout,
  target: Target,
  temporaryDirectory: string,
  options: WranglerOptions,
): Promise<AgentSdkPublishDependencies> {
  const checkoutRoot = resolve(projectRoot, '../../third-party', checkout.directory);
  const git = async (...arguments_: string[]): Promise<string> => {
    const { stdout } = await execFileAsync('git', ['-C', checkoutRoot, ...arguments_], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  };
  const environment = wranglerCliEnvironment(
    await readCloudflareEnvironment(projectRoot, target, options.environment),
    options.environment,
  );
  const bucket = agentSdkBucket(target);
  const wrangler = (...arguments_: string[]) => execFileAsync(wranglerPath, arguments_, {
    cwd: projectRoot,
    encoding: 'utf8',
    env: environment,
  });
  const writeTemporary = async (name: string, content: string) => {
    const path = join(temporaryDirectory, name);
    await writeFile(path, content, { encoding: 'utf8', mode: 0o600 });
    return path;
  };
  return {
    async resolveCommit(commit) {
      await git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'fetch', 'origin', 'main');
      const revision = (await git('rev-parse', '--verify', `${commit}^{commit}`)).trim();
      await git('merge-base', '--is-ancestor', revision, 'FETCH_HEAD').catch((error: unknown) => {
        throw new Error(`Commit ${revision} is not on the SDK repository's main branch`, { cause: error });
      });
      return revision;
    },
    readFileAtCommit: (commit, path) => git('show', `${commit}:${path}`),
    async listTrusted(commit) {
      return (await git('ls-tree', '-r', '-z', '--name-only', commit, '--', ...checkout.trustedPaths))
        .split('\0').filter(Boolean);
    },
    async exportCommit(commit, trusted) {
      const archive = join(temporaryDirectory, AGENT_SDK_ARCHIVE);
      await git('archive', '--format=tar.gz', '-o', archive, commit);
      return {
        archive,
        trusted: await Promise.all(trusted.map(async (path) => {
          const file = join(temporaryDirectory, 'trusted', path);
          await mkdir(dirname(file), { recursive: true });
          await writeFile(file, await git('show', `${commit}:${path}`), { encoding: 'utf8', mode: 0o600 });
          return { path, file };
        })),
      };
    },
    async upload(objects, manifest) {
      const pairs = await writeTemporary('objects.json', JSON.stringify(objects));
      await wrangler('r2', 'bulk', 'put', bucket, '--filename', pairs, '--remote');
      await wrangler('r2', 'object', 'put', `${bucket}/${manifest.key}`, '--file', manifest.file,
        '--content-type', 'application/json', '--remote');
    },
    writeTemporary,
    log: options.log,
  };
}
