import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

import { renderOpeningArtifact } from '@daoyuan/card-data/opening/build';
import {
  renderPublishedCardManifestArtifacts,
  type PublishedCardManifestArtifact,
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
 * and the opening projection) with the bytes generation would write.
 */
const renderVersionArtifacts = Effect.fn('card-data.render-version-artifacts')(function* () {
  assertVersionDefinitionsValid();
  const opening = yield* renderOpeningArtifact();
  const artifacts: PublishedCardManifestArtifact[] = [
    ...renderPublishedCardManifestArtifacts(),
    { ...opening, label: `opening:${path.basename(opening.path, '.json')}` },
  ];
  return artifacts;
});

function artifactState(target: string, contents: string): VersionArtifactState['state'] {
  if (!fs.existsSync(target)) return 'missing';
  return fs.readFileSync(target, 'utf8') === contents ? 'current' : 'stale';
}

/** Every generated version artifact compared with the bytes generation would write. */
export function planVersionArtifacts(): Promise<readonly VersionArtifactState[]> {
  return runPromise(Effect.map(renderVersionArtifacts(), (artifacts) => artifacts.map(({ contents, ...artifact }) => ({
    ...artifact,
    state: artifactState(artifact.path, contents),
  }))));
}

/** Regenerates every version artifact; nothing is written unless all of them render. */
export function writeVersionArtifacts(): Promise<void> {
  return runPromise(Effect.map(renderVersionArtifacts(), (artifacts) => {
    for (const { path: target, contents } of artifacts) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents, 'utf8');
    }
  }));
}

/** The freshness gate builds run; generation is `daoyuan version generate --apply`. */
export function assertVersionArtifactsCurrent(): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const outdated = (yield* portStep(() => planVersionArtifacts())).filter(({ state }) => state !== 'current');
    if (outdated.length > 0) {
      return yield* Effect.fail(new Error(
        `Game version artifacts are stale: ${outdated.map(({ label, state }) => `${label} (${state})`).join(', ')}`,
      ));
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await assertVersionArtifactsCurrent();
  console.log('Game version artifacts are current.');
}
