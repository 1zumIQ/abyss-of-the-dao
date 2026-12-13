import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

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
export function planVersionArtifacts(): Promise<readonly VersionArtifactState[]> {
    return runPromise(Effect.gen(function* () {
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
      ...(yield* renderOpeningArtifacts()).map(([target, contents]) => ({
        path: target,
        label: `opening:${path.basename(target, '.json')}`,
        state: state(target, contents),
      })),
  ];
  }));
}

/** Regenerates every version artifact from the registration and exact sources. */
export function writeVersionArtifacts(): Promise<void> {
  return runPromise(Effect.gen(function* () {
    assertVersionDefinitionsValid();
    writePublishedCardManifestModules();
    yield* writeOpeningArtifacts();
  }));
}

/** The freshness gate builds run; generation is `daoyuan version generate --apply`. */
export function assertVersionArtifactsCurrent(): Promise<void> {
  return runPromise(Effect.gen(function* () {
    assertVersionDefinitionsValid();
    assertPublishedCardManifestModulesCurrent();
    yield* assertOpeningArtifactsCurrent();
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await assertVersionArtifactsCurrent();
  console.log('Game version artifacts are current.');
}
