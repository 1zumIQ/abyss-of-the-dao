import { pathToFileURL } from 'node:url';

import {
  writeOpeningArtifacts,
  assertOpeningArtifactsCurrent,
} from '@daoyuan/catalog-data/opening/build';
import {
  writePublishedCardManifestModules,
  assertPublishedCardManifestModulesCurrent,
} from '../workshop/card-manifests/build/generate-published-manifests';
import { assertVersionDefinitionsValid } from './validate-version-definitions';

async function main(): Promise<void> {
  assertVersionDefinitionsValid();
  if (process.argv.includes('--check')) {
    assertPublishedCardManifestModulesCurrent();
    await assertOpeningArtifactsCurrent();
    console.log('Game version artifacts are current.');
    return;
  }
  writePublishedCardManifestModules();
  await writeOpeningArtifacts();
  console.log('Game version artifacts generated.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
