import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { cloudflareAccountIdSchema } from '@daoyuan/cli/target';

import {
  publishedScriptReviewImageSchema,
  SCRIPT_REVIEW_IMAGE_REPOSITORY,
  scriptReviewImageSourceSha256,
  stageScriptReviewImageContext,
} from '../deployment/script-review-image';

const projectRoot = resolve(import.meta.dirname, '../..');
const publishedPath = resolve(projectRoot, 'containers/script-review/published.json');
const wranglerConfigPath = resolve(projectRoot, 'wrangler.jsonc');

/** The distinct content digests Docker records for a local image. */
function localImageDigests(reference: string): readonly string[] {
  const digests = JSON.parse(execFileSync(
    'docker',
    ['image', 'inspect', reference, '--format', '{{json .RepoDigests}}'],
    { encoding: 'utf8' },
  )) as readonly string[];
  return [...new Set(digests.map((digest) => digest.slice(digest.indexOf('@') + 1)))];
}

/** Runs one step, showing its output and returning it. */
async function captureCommand(
  command: string,
  arguments_: readonly string[],
  options: Readonly<{ cwd: string; environment: NodeJS.ProcessEnv }>,
): Promise<string> {
  return new Promise<string>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd: options.cwd,
      env: options.environment,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]] as const) {
      stream.on('data', (chunk: Buffer) => {
        output += chunk.toString('utf8');
        target.write(chunk);
      });
    }
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) resolvePromise(output);
      else reject(new Error(`Pushing the image failed with exit code ${code ?? 'unknown'}`));
    });
  });
}

/**
 * Builds the Script Review Sandbox image with local Docker, pushes it to the
 * account's managed registry, and pins its digest where deployments read it.
 * Deployments reference the pin and never build, so the machine that deploys
 * needs no Docker. Run it whenever a source of the image changes; needs
 * CLOUDFLARE_ACCOUNT_ID and a token that can write Containers.
 */
async function publishScriptReviewImage(): Promise<void> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!cloudflareAccountIdSchema.safeParse(accountId).success) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID must name the account that owns the image registry');
  }
  const sourceSha256 = scriptReviewImageSourceSha256(projectRoot);
  const repository = `registry.cloudflare.com/${accountId}/${SCRIPT_REVIEW_IMAGE_REPOSITORY}`;
  const tag = `src-${sourceSha256.slice(0, 16)}`;
  const local = `${SCRIPT_REVIEW_IMAGE_REPOSITORY}:${tag}`;
  const wrangler = resolve(projectRoot, 'node_modules/.bin/wrangler');
  const options = { cwd: projectRoot, environment: process.env };
  const imageRoot = stageScriptReviewImageContext(projectRoot);
  await runCommand(wrangler, ['containers', 'build', '--tag', local, imageRoot], options);
  // Wrangler removes the local tags once the registry holds the image, so the
  // digest is read from the push itself, or, when the registry already had this
  // exact image and nothing was pushed, from the digest the local image carries.
  const known = localImageDigests(local);
  const pushed = /digest: (sha256:[0-9a-f]{64})/u.exec(
    await captureCommand(wrangler, ['containers', 'push', local], options),
  )?.[1];
  const digest = pushed ?? (known.length === 1 ? known[0] : undefined);
  if (digest === undefined) throw new Error('The registry did not report the digest of the published image');
  const image = `${repository}@${digest}`;
  const published = publishedScriptReviewImageSchema.parse({ image, sourceSha256 });

  const previous = publishedScriptReviewImageSchema.parse(JSON.parse(readFileSync(publishedPath, 'utf8')));
  writeFileSync(publishedPath, `${JSON.stringify(published, null, 2)}\n`);
  const config = readFileSync(wranglerConfigPath, 'utf8');
  if (!config.includes(previous.image)) {
    throw new Error('wrangler.jsonc does not reference the previously published image');
  }
  writeFileSync(wranglerConfigPath, config.replaceAll(previous.image, published.image));
  console.log(`Published ${published.image}`);
}

void publishScriptReviewImage().catch((error: unknown) => {
  console.error(formatCliFailure(error, 'Script Review Sandbox image publication failed'));
  process.exitCode = 1;
});
