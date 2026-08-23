import { rm } from 'node:fs/promises';

import {
  PUBLIC_PRODUCTION_FIXTURE_DIRECTORY_VARIABLE,
} from './fixture-contract';

export default async function teardown(): Promise<void> {
  const fixtureDirectory =
    process.env[PUBLIC_PRODUCTION_FIXTURE_DIRECTORY_VARIABLE];
  if (fixtureDirectory) {
    await rm(fixtureDirectory, { force: true, recursive: true });
  }
}
