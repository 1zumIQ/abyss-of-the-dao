import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import { buildScriptReviewReferenceSkillPrefix } from '@daoyuan/blob/workshop';
import {
  SCRIPT_REVIEW_REFERENCE_MANIFEST,
  SCRIPT_REVIEW_TAVERN_HELPER,
  scriptReviewReferenceManifestCodec,
  scriptReviewTavernHelperSkillMarkdown,
} from '@daoyuan/script-review/domain/references';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import { isDirectExecution, wranglerCliEnvironment } from '../storage/bucket-cors';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';

const execFileAsync = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, '../..');
const wranglerPath = resolve(projectRoot, 'node_modules/.bin/wrangler');
/** The JS-Slash-Runner checkout `tooling/codex/setup-worktree.sh` clones into every worktree. */
const checkoutRoot = resolve(projectRoot, '../../third-party/JS-Slash-Runner');

const targetSchema = z.enum(['preview', 'production']);
type Target = z.infer<typeof targetSchema>;

/** One object of the snapshot: its key under the skill directory and its local file. */
export type ReferenceUpload = Readonly<{ key: string; file: string }>;

export type ReferenceUploadDependencies = Readonly<{
  /** The checkout's commit and whether its uploaded trees differ from it. */
  readCheckout(): Promise<Readonly<{ revision: string; clean: boolean }>>;
  /** Tracked files of the uploaded trees, relative to the checkout. */
  listResources(): Promise<readonly string[]>;
  /** Writes every resource and `SKILL.md`, then the manifest last, which marks the snapshot complete. */
  upload(resources: readonly ReferenceUpload[], manifest: ReferenceUpload): Promise<void>;
  writeTemporary(name: string, content: string): Promise<string>;
  log(message: string): void;
}>;

/**
 * Uploads the pinned Tavern Helper snapshot to a deployment's private bucket
 * as the Script Review Agent's `tavern-helper` skill. Without `--apply` it
 * only reports what it would upload.
 */
export async function uploadTavernHelperReference(
  target: Target,
  apply: boolean,
  dependencies: ReferenceUploadDependencies,
): Promise<void> {
  const { revision, packageVersion, skill } = SCRIPT_REVIEW_TAVERN_HELPER;
  const checkout = await dependencies.readCheckout();
  if (checkout.revision !== revision || !checkout.clean) {
    throw new Error(`third-party/JS-Slash-Runner must be a clean checkout of ${revision}`);
  }
  const resources = [...await dependencies.listResources()].sort();
  const skillPrefix = buildScriptReviewReferenceSkillPrefix(revision, skill);
  const bucket = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
  dependencies.log(`${apply ? 'UPLOAD' : 'PLAN'} ${target}: ${resources.length} files to ${bucket}/${skillPrefix}`);
  if (!apply) {
    dependencies.log('Dry run only. Re-run with --apply after remote-write authorization.');
    return;
  }
  const manifest = scriptReviewReferenceManifestCodec.encode({ skill, revision, packageVersion, resources });
  await dependencies.upload(
    [
      ...resources.map((resource) => ({ key: `${skillPrefix}${resource}`, file: resolve(checkoutRoot, resource) })),
      {
        key: `${skillPrefix}SKILL.md`,
        file: await dependencies.writeTemporary('SKILL.md', scriptReviewTavernHelperSkillMarkdown()),
      },
    ],
    {
      key: `${skillPrefix}${SCRIPT_REVIEW_REFERENCE_MANIFEST}`,
      file: await dependencies.writeTemporary(SCRIPT_REVIEW_REFERENCE_MANIFEST, `${JSON.stringify(manifest)}\n`),
    },
  );
  dependencies.log(`UPLOADED ${target}: ${bucket}/${skillPrefix}${SCRIPT_REVIEW_REFERENCE_MANIFEST}`);
}

async function git(...arguments_: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', checkoutRoot, ...arguments_], { encoding: 'utf8' });
  return stdout;
}

async function createWranglerDependencies(target: Target, temporaryDirectory: string): Promise<ReferenceUploadDependencies> {
  const environment = wranglerCliEnvironment(await readCloudflareEnvironment(projectRoot, target, process.env));
  const bucket = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
  const directories = [...SCRIPT_REVIEW_TAVERN_HELPER.directories];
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
    async readCheckout() {
      return {
        revision: (await git('rev-parse', 'HEAD')).trim(),
        clean: (await git('status', '--porcelain', '--', ...directories)).trim() === '',
      };
    },
    async listResources() {
      return (await git('ls-files', '-z', '--', ...directories)).split('\0').filter(Boolean);
    },
    async upload(resources, manifest) {
      const pairs = await writeTemporary('objects.json', JSON.stringify(resources));
      await wrangler('r2', 'bulk', 'put', bucket, '--filename', pairs, '--remote');
      await wrangler('r2', 'object', 'put', `${bucket}/${manifest.key}`, '--file', manifest.file,
        '--content-type', 'application/json', '--remote');
    },
    writeTemporary,
    log: (message) => console.log(message),
  };
}

async function main(arguments_: readonly string[]): Promise<void> {
  const target = targetSchema.safeParse(arguments_[0]);
  const apply = arguments_[1] === '--apply';
  if (!target.success || arguments_.length !== (apply ? 2 : 1)) {
    throw new Error('The Tavern Helper reference upload requires preview or production and optional --apply');
  }
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'daoyuan-script-review-references-'));
  try {
    await uploadTavernHelperReference(
      target.data,
      apply,
      await createWranglerDependencies(target.data, temporaryDirectory),
    );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

if (isDirectExecution(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'The Tavern Helper reference upload failed');
    process.exitCode = 1;
  });
}
