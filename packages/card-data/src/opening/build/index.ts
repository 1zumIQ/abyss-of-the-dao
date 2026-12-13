import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { portStep } from '@daoyuan/effect-kit/ports';
import { getCardManifestRegistration, OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import * as Effect from 'effect/Effect';
import { extractOpeningSourceData } from './extract';

export { extractOpeningSourceData };
export { OPENING_CREATOR_GREETING } from '@daoyuan/card-data/opening/contracts';
import { openingBuiltinSnapshotSchema } from '@daoyuan/card-data/opening/contracts';

const builtinDataPath = fileURLToPath(new URL('../builtin-data.json', import.meta.url));
const cardIdentitiesPath = fileURLToPath(new URL('../card-identities.json', import.meta.url));

const isMissingFile = (error: unknown) => (
  error instanceof Error && 'code' in error && error.code === 'ENOENT'
);

/** The opening projections, as path and contents pairs. */
export const renderOpeningArtifacts = Effect.fn('card-data.render-opening-artifacts')(function* () {
  const versions = yield* Effect.forEach(OPENING_CORE_VERSIONS, (coreVersion) => Effect.gen(function* () {
    const text = yield* portStep(() => fs.readFile(catalogDataCardSourcePath(coreVersion), 'utf8'));
    const source: unknown = JSON.parse(text);
    const registration = getCardManifestRegistration(coreVersion);
    if (!registration) return yield* Effect.fail(new Error(`Opening card registration is missing: ${coreVersion}`));
    return {
      coreVersion,
      data: extractOpeningSourceData(source),
      identity: {
        coreVersion,
        formalName: registration.formalName,
        aliases: registration.aliases,
      },
    };
  }), { concurrency: 'unbounded' });
  const snapshots = openingBuiltinSnapshotSchema.parse(Object.fromEntries(versions.map(({ coreVersion, data }) => [coreVersion, data])));
  const artifacts: readonly (readonly [string, string])[] = [
    [builtinDataPath, `${JSON.stringify(snapshots, null, 2)}\n`],
    [cardIdentitiesPath, `${JSON.stringify(versions.map(({ identity }) => identity), null, 2)}\n`],
  ];
  return artifacts;
});

/** Build both projections from reviewed sources before replacing either artifact. */
export const writeOpeningArtifacts = Effect.fn('card-data.write-opening-artifacts')(function* () {
  const artifacts = yield* renderOpeningArtifacts();
  for (const [target, contents] of artifacts) yield* portStep(() => fs.writeFile(target, contents, 'utf8'));
});

export const assertOpeningArtifactsCurrent = Effect.fn('card-data.assert-opening-artifacts-current')(function* () {
  const stale: string[] = [];
  for (const [target, expected] of yield* renderOpeningArtifacts()) {
    const current = yield* portStep(() => fs.readFile(target, 'utf8')).pipe(
      // A missing artifact is stale; other read failures still fail the check.
      Effect.catchIf(isMissingFile, () => Effect.succeed(null)),
    );
    if (current !== expected) stale.push(target);
  }
  if (stale.length) return yield* Effect.fail(new Error(`Opening artifacts are stale: ${stale.join(', ')}`));
});
