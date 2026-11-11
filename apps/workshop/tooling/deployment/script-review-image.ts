import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { z } from 'zod';

/** Every file the Script Review Sandbox image is built from, as `.dockerignore` admits them. */
export const SCRIPT_REVIEW_IMAGE_SOURCES = Object.freeze([
  'Dockerfile',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'runner.ts',
]);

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

export type PublishedScriptReviewImage = z.infer<typeof publishedScriptReviewImageSchema>;

/** One identity for the image sources: each file's name and content, in a fixed order. */
export function scriptReviewImageSourceSha256(imageRoot: string): string {
  const hash = createHash('sha256');
  for (const name of SCRIPT_REVIEW_IMAGE_SOURCES) {
    const content = readFileSync(resolve(imageRoot, name));
    hash.update(`${name}\0${content.byteLength}\0`).update(content);
  }
  return hash.digest('hex');
}
