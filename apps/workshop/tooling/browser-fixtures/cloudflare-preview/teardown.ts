import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE,
} from './fixture-contract';

export default async function teardown(): Promise<void> {
  const fixtureDirectory =
    process.env[CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE];
  await Promise.all([
    rm(resolve(
      import.meta.dirname,
      '../../../dist/server/.cloudflare-preview-e2e.wrangler.json',
    ), { force: true }),
    ...(fixtureDirectory
      ? [rm(fixtureDirectory, { force: true, recursive: true })]
      : []),
  ]);
}
