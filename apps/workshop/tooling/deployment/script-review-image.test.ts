import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse as parseJsonc } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';

import { SCRIPT_REVIEW_TOOLS } from '@daoyuan/script-review/workflow/sandbox';

import { publishedScriptReviewImageSchema, scriptReviewImageSourceSha256 } from './script-review-image';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const image = resolve(projectRoot, 'containers/script-review');
const read = (path: string) => readFileSync(path, 'utf8');
const imageManifest = JSON.parse(read(resolve(image, 'package.json'))) as { dependencies: Record<string, string> };
const imageLock = read(resolve(image, 'pnpm-lock.yaml'));
const workspace = read(resolve(monorepoRoot, 'pnpm-workspace.yaml'));
const PACKAGES = Object.freeze({ 'js-x-ray': '@nodesecure/js-x-ray', webcrack: 'webcrack' });

/** A YAML key as pnpm writes it: scoped names are quoted. */
function yamlKey(name: string): string {
  return (name.startsWith('@') ? `'${name}'` : name).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function catalogVersion(name: string): string | undefined {
  return new RegExp(`^ {2}${yamlKey(name)}: (\\S+)$`, 'mu').exec(workspace)?.[1];
}

function lockedVersion(name: string): string | undefined {
  return new RegExp(`^ {6}${yamlKey(name)}:\\n {8}specifier: \\S+\\n {8}version: ([^(\\s]+)`, 'mu')
    .exec(imageLock)?.[1];
}

describe('Script Review Sandbox image', () => {
  it('runs the exact runner Script Review tests', () => {
    expect(
      read(resolve(image, 'runner.ts')),
      'Copy packages/script-review/src/sandbox/runner.ts to apps/workshop/containers/script-review/runner.ts',
    ).toBe(read(resolve(monorepoRoot, 'packages/script-review/src/sandbox/runner.ts')));
  });

  it('pins the tool versions every report records, as the tests run them', () => {
    for (const { name, version } of SCRIPT_REVIEW_TOOLS) {
      const packageName = PACKAGES[name];
      expect(imageManifest.dependencies[packageName], packageName).toBe(version);
      expect(lockedVersion(packageName), packageName).toBe(version);
      expect(catalogVersion(packageName), packageName).toBe(version);
    }
    expect(imageManifest.dependencies.acorn).toBe(catalogVersion('acorn'));
  });

  it('runs the Node release the repository develops and tests on', () => {
    const { devEngines } = JSON.parse(read(resolve(monorepoRoot, 'package.json'))) as {
      devEngines: { runtime: { version: string } };
    };
    expect(read(resolve(image, 'Dockerfile'))).toContain(`FROM node:${devEngines.runtime.version}-bookworm-slim@sha256:`);
  });

  it('is published from the current sources, and Preview and Production deploy that publication', () => {
    const published = publishedScriptReviewImageSchema.parse(JSON.parse(read(resolve(image, 'published.json'))));
    expect(
      published.sourceSha256,
      'An image source changed: run pnpm --filter @daoyuan/workshop sandbox-image:publish and commit its pin',
    ).toBe(scriptReviewImageSourceSha256(image));

    type Containers = readonly { images?: Record<string, unknown> }[];
    const config = parseJsonc(read(resolve(projectRoot, 'wrangler.jsonc'))) as {
      containers: Containers;
      env: Record<'preview' | 'production', { containers: Containers }>;
    };
    for (const environment of ['preview', 'production'] as const) {
      expect(config.env[environment].containers.map(({ images }) => images), environment)
        .toEqual([{ 'script-review': { image: published.image } }]);
    }
    // Local development builds the same sources with its own Docker.
    expect(config.containers.map(({ images }) => images)).toEqual([{
      'script-review': {
        dockerfile: './containers/script-review/Dockerfile',
        build_context: './containers/script-review',
      },
    }]);
  });
});
