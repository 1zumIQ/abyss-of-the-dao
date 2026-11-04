import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import {
  SCRIPT_REVIEW_SDK_ARCHIVE,
  SCRIPT_REVIEW_SDK_CONTRACT,
  SCRIPT_REVIEW_SDK_INSTRUCTIONS,
  SCRIPT_REVIEW_SDK_MANIFEST,
  scriptReviewSdkDescriptorSchema,
  scriptReviewSdkInstructionsTooLarge,
  scriptReviewSdkManifestCodec,
} from '@daoyuan/script-review/domain/references';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import { wranglerCliEnvironment } from '../storage/bucket-cors';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';

const execFileAsync = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, '../..');
const wranglerPath = resolve(projectRoot, 'node_modules/.bin/wrangler');
/** The review SDK checkout `tooling/codex/setup-worktree.sh` clones. */
const checkoutRoot = resolve(projectRoot, '../../third-party/daoyuan-review-sdk');
/** What the Agent's review workspace receives: the instructions and project documents. */
const TRUSTED_PATHS = [SCRIPT_REVIEW_SDK_INSTRUCTIONS, 'docs'] as const;

type Target = 'preview' | 'production';

/** What a plan or publication covers. */
export type SdkPublication = Readonly<{ revision: string; bucket: string; prefix: string; trustedFiles: number; applied: boolean }>;

/** One object of the publication: its key and its local file. */
type SdkObject = Readonly<{ key: string; file: string }>;

export type SdkPublishDependencies = Readonly<{
  /** The full commit, once it is known to be on the repository's main branch; otherwise throws. */
  resolveCommit(commit: string): Promise<string>;
  readFileAtCommit(commit: string, path: string): Promise<string>;
  /** Tracked files of the commit under the trusted paths. */
  listTrusted(commit: string): Promise<readonly string[]>;
  /** Writes the commit's archive and trusted files locally. */
  exportCommit(commit: string, trusted: readonly string[]): Promise<Readonly<{
    archive: string;
    trusted: readonly Readonly<{ path: string; file: string }>[];
  }>>;
  /** Writes every object, then the manifest last, which marks the publication complete. */
  upload(objects: readonly SdkObject[], manifest: SdkObject): Promise<void>;
  writeTemporary(name: string, content: string): Promise<string>;
  log(message: string): void;
}>;

/**
 * Publishes one review SDK commit to a deployment's private bucket. Nothing
 * reads it until an operator names it as the `sdk_revision` setting, and its
 * objects are never replaced by another commit. Without `--apply` it only
 * reports what it would upload.
 */
export async function publishReviewSdk(
  target: Target,
  commit: string,
  apply: boolean,
  dependencies: SdkPublishDependencies,
): Promise<SdkPublication> {
  const revision = await dependencies.resolveCommit(commit);
  const descriptor = scriptReviewSdkDescriptorSchema.parse(
    JSON.parse(await dependencies.readFileAtCommit(revision, 'sdk.json')),
  );
  if (descriptor.contract !== SCRIPT_REVIEW_SDK_CONTRACT) {
    throw new Error(`Commit ${revision} needs Workshop contract ${descriptor.contract}; this Workshop provides ${SCRIPT_REVIEW_SDK_CONTRACT}`);
  }
  if (scriptReviewSdkInstructionsTooLarge(await dependencies.readFileAtCommit(revision, SCRIPT_REVIEW_SDK_INSTRUCTIONS))) {
    throw new Error(`${SCRIPT_REVIEW_SDK_INSTRUCTIONS} is too large`);
  }
  const trusted = [...await dependencies.listTrusted(revision)].sort();
  const manifest = scriptReviewSdkManifestCodec.encode({ ...descriptor, revision, trusted });

  const prefix = buildScriptReviewReferencePrefix(revision);
  const bucket = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
  dependencies.log(`${apply ? 'PUBLISH' : 'PLAN'} ${target}: the archive and ${trusted.length} trusted files to ${bucket}/${prefix}`);
  const publication = { revision, bucket, prefix, trustedFiles: trusted.length };
  if (!apply) {
    dependencies.log('Dry run only. Re-run with --apply after remote-write authorization.');
    return { ...publication, applied: false };
  }
  const exported = await dependencies.exportCommit(revision, trusted);
  await dependencies.upload(
    [
      { key: `${prefix}${SCRIPT_REVIEW_SDK_ARCHIVE}`, file: exported.archive },
      ...exported.trusted.map(({ path, file }) => ({ key: `${prefix}${path}`, file })),
    ],
    {
      key: `${prefix}${SCRIPT_REVIEW_SDK_MANIFEST}`,
      file: await dependencies.writeTemporary(SCRIPT_REVIEW_SDK_MANIFEST, `${JSON.stringify(manifest)}\n`),
    },
  );
  dependencies.log(`PUBLISHED ${target}: ${bucket}/${prefix}${SCRIPT_REVIEW_SDK_MANIFEST}. Set sdk_revision to ${revision} to use it.`);
  return { ...publication, applied: true };
}

async function git(...arguments_: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', checkoutRoot, ...arguments_], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

/** Publishes `commit` through Wrangler, staging files in a temporary directory removed afterwards. */
export async function publishReviewSdkWithWrangler(
  target: Target,
  commit: string,
  apply: boolean,
  options: Readonly<{ environment: Readonly<Record<string, string | undefined>>; log(message: string): void }>,
): Promise<SdkPublication> {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'daoyuan-script-review-sdk-'));
  try {
    return await publishReviewSdk(target, commit, apply, await createWranglerDependencies(target, temporaryDirectory, options));
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function createWranglerDependencies(
  target: Target,
  temporaryDirectory: string,
  options: Readonly<{ environment: Readonly<Record<string, string | undefined>>; log(message: string): void }>,
): Promise<SdkPublishDependencies> {
  const environment = wranglerCliEnvironment(
    await readCloudflareEnvironment(projectRoot, target, options.environment),
    options.environment,
  );
  const bucket = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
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
      await git('merge-base', '--is-ancestor', revision, 'FETCH_HEAD').catch(() => {
        throw new Error(`Commit ${revision} is not on the SDK repository's main branch`);
      });
      return revision;
    },
    readFileAtCommit: (commit, path) => git('show', `${commit}:${path}`),
    async listTrusted(commit) {
      return (await git('ls-tree', '-r', '-z', '--name-only', commit, '--', ...TRUSTED_PATHS)).split('\0').filter(Boolean);
    },
    async exportCommit(commit, trusted) {
      const archive = join(temporaryDirectory, SCRIPT_REVIEW_SDK_ARCHIVE);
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
