import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { portStep } from '@daoyuan/effect-kit/ports';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { openingBuiltinSnapshotSchema } from '@daoyuan/card-data/opening/contracts';
import * as Effect from 'effect/Effect';
import { extractOpeningSourceData } from './extract';

export { extractOpeningSourceData };

const builtinDataPath = fileURLToPath(new URL('../builtin-data.json', import.meta.url));

/** The opening projection of every supported card: its path and the bytes generation would write. */
export const renderOpeningArtifact = Effect.fn('card-data.render-opening-artifact')(function* () {
  const versions = yield* Effect.forEach(OPENING_CORE_VERSIONS, (coreVersion) => (
    portStep(() => fs.readFile(catalogDataCardSourcePath(coreVersion), 'utf8')).pipe(
      Effect.map((text) => [coreVersion, extractOpeningSourceData(JSON.parse(text))] as const),
    )
  ), { concurrency: 'unbounded' });
  const snapshots = openingBuiltinSnapshotSchema.parse(Object.fromEntries(versions));
  return { path: builtinDataPath, contents: `${JSON.stringify(snapshots, null, 2)}\n` };
});
