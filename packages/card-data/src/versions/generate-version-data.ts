import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  writeOpeningArtifacts,
  assertOpeningArtifactsCurrent,
  renderOpeningArtifacts,
} from '@daoyuan/card-data/opening/build';
import {
  writePublishedCardManifestModules,
  assertPublishedCardManifestModulesCurrent,
  renderPublishedCardManifestArtifacts,
} from '../manifests/build/generate-published-manifests';
import { assertVersionDefinitionsValid } from '@daoyuan/data/version-definitions';

export type VersionArtifactState = Readonly<{
  path: string;
  label: string;
  coreVersion?: string;
  state: 'current' | 'stale' | 'missing';
}>;

/**
 * Every generated version artifact (Manifests, lazy loaders, character pools
 * and opening projections) compared with the bytes generation would write.
 */
export async function planVersionArtifacts(): Promise<readonly VersionArtifactState[]> {
  assertVersionDefinitionsValid();
  const state = (target: string, contents: string) => (
    !fs.existsSync(target) ? 'missing' as const : fs.readFileSync(target, 'utf8') === contents ? 'current' as const : 'stale' as const
  );
  return [
    ...renderPublishedCardManifestArtifacts().map(({ path: target, label, coreVersion, contents }) => ({
      path: target,
      label,
      ...(coreVersion ? { coreVersion } : {}),
      state: state(target, contents),
    })),
    ...(await renderOpeningArtifacts()).map(([target, contents]) => ({
      path: target,
      label: `opening:${path.basename(target, '.json')}`,
      state: state(target, contents),
    })),
  ];
}

/** Regenerates every version artifact from the registration and exact sources. */
export async function writeVersionArtifacts(): Promise<void> {
  assertVersionDefinitionsValid();
  writePublishedCardManifestModules();
  await writeOpeningArtifacts();
}

/** The freshness gate builds run; generation is `daoyuan version generate --apply`. */
export async function assertVersionArtifactsCurrent(): Promise<void> {
  assertVersionDefinitionsValid();
  assertPublishedCardManifestModulesCurrent();
  await assertOpeningArtifactsCurrent();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await assertVersionArtifactsCurrent();
  console.log('Game version artifacts are current.');
}
