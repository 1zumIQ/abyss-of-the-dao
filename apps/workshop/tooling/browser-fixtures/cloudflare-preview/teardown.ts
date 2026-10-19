import { rm } from 'node:fs/promises';

import {
  CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE,
} from './fixture-contract';

export default async function teardown(): Promise<void> {
  const fixtureDirectory =
    process.env[CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE];
  if (fixtureDirectory) {
    await rm(fixtureDirectory, { force: true, recursive: true });
  }
}
