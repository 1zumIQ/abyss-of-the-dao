import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import * as z from 'zod';

/** Ignored, narrow build context assembled from tracked inputs. */
const SCRIPT_REVIEW_DOCKER_CONTEXT = '.wrangler/script-review-image';

const SCRIPT_REVIEW_IMAGE_SOURCES = [
  'Dockerfile',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'runner.ts',
] as const;

function imageSourcePath(projectRoot: string, file: string): string {
  return file === 'runner.ts'
    ? resolve(projectRoot, '../../packages/script-review/src/sandbox/runner.ts')
    : resolve(projectRoot, 'containers/script-review', file);
}

/** Docker installs from its own lockfile and executes the same runner the workspace tests. */
export function stageScriptReviewImageContext(projectRoot: string): string {
  const directory = resolve(projectRoot, SCRIPT_REVIEW_DOCKER_CONTEXT);
  mkdirSync(directory, { recursive: true });
  for (const name of [...SCRIPT_REVIEW_IMAGE_SOURCES, '.dockerignore']) {
    copyFileSync(imageSourcePath(projectRoot, name), resolve(directory, name));
  }
  return directory;
}

/** The repository of the published image in the account's managed registry. */
export const SCRIPT_REVIEW_IMAGE_REPOSITORY = 'daoyuan-workshop-script-review';

/**
 * The published image deployments reference, with the identity of the sources
 * it was built from. Preview and Production run the same image.
 */
export const publishedScriptReviewImageSchema = z.strictObject({
  image: z.string().regex(
    new RegExp(`^registry\\.cloudflare\\.com/[0-9a-f]{32}/${SCRIPT_REVIEW_IMAGE_REPOSITORY}@sha256:[0-9a-f]{64}$`, 'u'),
  ),
  sourceSha256: z.string().regex(/^[0-9a-f]{64}$/u),
});

/** One identity for the image sources: each file's name and content, in a fixed order. */
export function scriptReviewImageSourceSha256(projectRoot: string): string {
  const hash = createHash('sha256');
  for (const name of SCRIPT_REVIEW_IMAGE_SOURCES) {
    const content = readFileSync(imageSourcePath(projectRoot, name));
    hash.update(`${name}\0${content.byteLength}\0`).update(content);
  }
  return hash.digest('hex');
}
