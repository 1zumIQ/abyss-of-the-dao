import 'server-only';

import rawCatalogChangelog from '../../generated/catalog/changelog.json';
import { datasetIndexLoaders } from '../../generated/catalog/index-manifest';
import {
  datasetCharacterLoaders,
  datasetFortuneIndexLoaders,
  datasetLoreIndexLoaders,
  datasetLoreLoaders,
} from '../../generated/catalog/manifest';
import {
  catalogChangelogCodec,
  datasetCharacterCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
  type DatasetCharacterFile,
  type DatasetFortuneIndex,
  type DatasetIndex,
  type DatasetLoreFile,
  type DatasetLoreIndex,
} from '@daoyuan/data/artifacts';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { loadGeneratedTermSummaryFile } from './term-summaries';


function decodeFailure(message: string, cause: unknown): Error {
  return Object.assign(new Error(message, { cause }), { reason: 'decode-failed' });
}

/** Records only the identities; never the decoded generated data. */
function identityMismatch(message: string, expected: object, actual: object): Error {
  return Object.assign(new Error(message), { reason: 'identity-mismatch', expected, actual });
}

function loadCatalogChangelog(): readonly CatalogChangelogArtifactEntry[] {
  const decoded = catalogChangelogCodec.safeDecode(rawCatalogChangelog);
  if (!decoded.success) throw decodeFailure('Invalid generated Catalog changelog', decoded.error);
  return decoded.data.data.entries;
}

export function loadDatasetIndex(version: ConcreteVersionKey): Promise<DatasetIndex> {
  return runPromise(Effect.gen(function* () {
    const value: unknown = yield* awaitPort(datasetIndexLoaders[version]());
    const decoded = datasetIndexCodec.safeDecode(value);
    if (!decoded.success) return yield* Effect.fail(decodeFailure(`Invalid dataset index for ${version}`, decoded.error));
    if (decoded.data.data.sourceVersion !== version) {
      return yield* Effect.fail(identityMismatch(
        `Invalid dataset index for ${version}`,
        { sourceVersion: version },
        { sourceVersion: decoded.data.data.sourceVersion },
      ));
    }
    return decoded.data.data;
  }));
}

export function loadDatasetCharacter(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetCharacterFile> {
  return runPromise(Effect.gen(function* () {
    const loader = datasetCharacterLoaders[version]?.[id];
    if (!loader) return yield* Effect.fail(new Error(`Missing dataset character ${id} for ${version}`));

    const value: unknown = yield* awaitPort(loader());
    const decoded = datasetCharacterCodec.safeDecode(value);
    if (!decoded.success) return yield* Effect.fail(decodeFailure(`Invalid dataset character ${id} for ${version}`, decoded.error));
    if (
      decoded.data.data.sourceVersion !== version
      || decoded.data.data.character.id !== id
    ) {
      return yield* Effect.fail(identityMismatch(
        `Invalid dataset character ${id} for ${version}`,
        { sourceVersion: version, id },
        { sourceVersion: decoded.data.data.sourceVersion, id: decoded.data.data.character.id },
      ));
    }
    return decoded.data.data;
  }));
}

export function loadLoreIndex(version: ConcreteVersionKey): Promise<DatasetLoreIndex> {
  return runPromise(Effect.gen(function* () {
    const value: unknown = yield* awaitPort(datasetLoreIndexLoaders[version]());
    const decoded = datasetLoreIndexCodec.safeDecode(value);
    if (!decoded.success) return yield* Effect.fail(decodeFailure(`Invalid lore index for ${version}`, decoded.error));
    if (decoded.data.data.sourceVersion !== version) {
      return yield* Effect.fail(identityMismatch(
        `Invalid lore index for ${version}`,
        { sourceVersion: version },
        { sourceVersion: decoded.data.data.sourceVersion },
      ));
    }
    return decoded.data.data;
  }));
}

export function loadLoreEntry(
  version: ConcreteVersionKey,
  id: number,
): Promise<DatasetLoreFile> {
  return runPromise(Effect.gen(function* () {
    const loader = datasetLoreLoaders[version]?.[id];
    if (!loader) return yield* Effect.fail(new Error(`Missing lore entry ${id} for ${version}`));

    const value: unknown = yield* awaitPort(loader());
    const decoded = datasetLoreFileCodec.safeDecode(value);
    if (!decoded.success) return yield* Effect.fail(decodeFailure(`Invalid lore entry ${id} for ${version}`, decoded.error));
    if (
      decoded.data.data.sourceVersion !== version
      || decoded.data.data.entry.id !== id
    ) {
      return yield* Effect.fail(identityMismatch(
        `Invalid lore entry ${id} for ${version}`,
        { sourceVersion: version, id },
        { sourceVersion: decoded.data.data.sourceVersion, id: decoded.data.data.entry.id },
      ));
    }
    return decoded.data.data;
  }));
}

export function loadFortuneIndex(version: ConcreteVersionKey): Promise<DatasetFortuneIndex> {
  return runPromise(Effect.gen(function* () {
    const value: unknown = yield* awaitPort(datasetFortuneIndexLoaders[version]());
    const decoded = datasetFortuneIndexCodec.safeDecode(value);
    if (!decoded.success) return yield* Effect.fail(decodeFailure(`Invalid fortune index for ${version}`, decoded.error));
    if (decoded.data.data.sourceVersion !== version) {
      return yield* Effect.fail(identityMismatch(
        `Invalid fortune index for ${version}`,
        { sourceVersion: version },
        { sourceVersion: decoded.data.data.sourceVersion },
      ));
    }
    return decoded.data.data;
  }));
}

/**
 * A decoded version is kept for the isolate's lifetime. The generated bytes
 * are compiled into this deployment and never change under it, so this memo
 * cannot serve another revision; published Datasets are never memoized here.
 * Only the decoded value is kept: a load in progress belongs to the request
 * that started it, and a failed decode is not kept.
 */
function decodedOncePerVersion<Value>(
  load: (version: ConcreteVersionKey) => Promise<Value>,
): (version: ConcreteVersionKey) => Promise<Value> {
  const decoded = new Map<ConcreteVersionKey, Value>();
  return (version) => runPromise(Effect.gen(function* () {
    if (decoded.has(version)) return decoded.get(version) as Value;
    const value = yield* portStep(() => load(version));
    decoded.set(version, value);
    return value;
  }));
}

/**
 * The generated catalog, as a catalog source: what the builtin Wiki Datasets
 * are produced from, read directly. Its version indexes decode once; callers
 * treat every value as read-only, as they do for the shared values of
 * published Datasets.
 */
export const generatedCatalogSource: CatalogSource = Object.freeze({
  loadCatalogChangelog: () => runPromise(Effect.try({ try: loadCatalogChangelog, catch: (cause) => cause })),
  loadDatasetIndex: decodedOncePerVersion(loadDatasetIndex),
  loadDatasetCharacter,
  loadLoreIndex: decodedOncePerVersion(loadLoreIndex),
  loadLoreEntry,
  loadFortuneIndex: decodedOncePerVersion(loadFortuneIndex),
  loadTermSummaryFile: promiseFunction(loadGeneratedTermSummaryFile),
});
