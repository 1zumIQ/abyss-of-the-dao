import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import semver from 'semver';

import {
  cardCoreVersionSchema,
} from '@daoyuan/content/versioning/card-identity';
import {
  cardManifestCodec,
  computeDecodedCardManifestHash,
  type CardCoreVersion,
  type CardManifestDataV1,
  type CardManifestEnvelopeV1,
  type SourceContentHash,
} from '@daoyuan/domain/card-manifest';
import {
  cardManifestExternalNodeInventorySchemaV1,
  validateDecodedCardManifestCatalogIntegrity,
  type CardManifestExternalNodeV1,
} from '@daoyuan/rules/card-manifest-integrity';

export type PublishedCardManifestSource = () => unknown | Promise<unknown>;

/** Adapts a lazy module import to a source that yields the module's default export. */
export function defaultExportOf(
  load: () => Promise<Readonly<{ default: unknown }>>,
): PublishedCardManifestSource {
  return () => runPromise(Effect.tryPromise({
    try: load,
    catch: (cause) => cause,
  }).pipe(Effect.map((module) => module.default)));
}
export type PublishedCardManifestSources = Readonly<
  Record<string, PublishedCardManifestSource>
>;
export type PublishedCardManifestExternalNodeInventories = Readonly<
  Record<string, readonly CardManifestExternalNodeV1[]>
>;
export type PublishedCardManifestLoaderOptions = Readonly<{
  externalNodesByCoreVersion?: PublishedCardManifestExternalNodeInventories;
}>;

export class UnsupportedCardCoreVersionError extends Error {
  readonly code = 'UNSUPPORTED_CARD_CORE_VERSION' as const;

  constructor(readonly coreVersion: unknown, options?: ErrorOptions) {
    super(`Unsupported CardManifest core version: ${String(coreVersion)}`, options);
    this.name = 'UnsupportedCardCoreVersionError';
  }
}

export class InvalidPublishedCardManifestError extends Error {
  readonly code = 'INVALID_PUBLISHED_CARD_MANIFEST' as const;

  constructor(readonly coreVersion: CardCoreVersion, options?: ErrorOptions) {
    super(`Invalid published CardManifest for core ${coreVersion}`, options);
    this.name = 'InvalidPublishedCardManifestError';
  }
}

export type PublishedCardManifestLoader = Readonly<{
  coreVersions: readonly CardCoreVersion[];
  has(coreVersion: unknown): coreVersion is CardCoreVersion;
  load(coreVersion: unknown): Promise<CardManifestDataV1>;
  loadReviewedSnapshot(
    coreVersion: unknown,
  ): Promise<PublishedCardManifestReviewedSnapshot>;
  loadSnapshot(coreVersion: unknown): Promise<PublishedCardManifestSnapshot>;
}>;

/**
 * A schema-reviewed, current-version snapshot whose graph proof is intentionally
 * deferred until the caller can join it with the exact package catalog.
 */
export type PublishedCardManifestReviewedSnapshot = Readonly<{
  cardManifestHash: SourceContentHash;
  envelope: CardManifestEnvelopeV1;
  manifest: CardManifestDataV1;
}>;

export type PublishedCardManifestSnapshot = Readonly<{
  cardManifestHash: SourceContentHash;
  manifest: CardManifestDataV1;
}>;

/**
 * Creates an exact lookup over reviewed, immutable CardManifest sources.
 *
 * Registry keys are canonical core SemVer values. Callers do not get aliases,
 * range matching, normalization, or a latest-version fallback at this boundary.
 */
export function createPublishedCardManifestLoader(
  sources: PublishedCardManifestSources,
  options: PublishedCardManifestLoaderOptions = {},
): PublishedCardManifestLoader {
  const sourceEntries = Object.entries(sources);
  const invalidKey = sourceEntries.find(([coreVersion]) => (
    !cardCoreVersionSchema.safeParse(coreVersion).success
  ));
  if (invalidKey) {
    throw new TypeError(`Invalid published CardManifest registry key: ${invalidKey[0]}`);
  }
  const invalidSource = sourceEntries.find(([, source]) => typeof source !== 'function');
  if (invalidSource) {
    throw new TypeError(`Invalid published CardManifest source: ${invalidSource[0]}`);
  }
  const externalNodeInventoryEntries = Object.entries(
    options.externalNodesByCoreVersion ?? {},
  );
  const sourceCoreVersions = new Set(sourceEntries.map(([coreVersion]) => coreVersion));
  const invalidInventoryKey = externalNodeInventoryEntries.find(([coreVersion]) => (
    !cardCoreVersionSchema.safeParse(coreVersion).success
    || !sourceCoreVersions.has(coreVersion)
  ));
  if (invalidInventoryKey) {
    throw new TypeError(
      `Invalid CardManifest external-node inventory key: ${invalidInventoryKey[0]}`,
    );
  }
  const parsedInventoryEntries = externalNodeInventoryEntries.map(([
    coreVersion,
    inventory,
  ]) => {
    const parsed = cardManifestExternalNodeInventorySchemaV1.safeParse(inventory);
    if (!parsed.success) {
      throw new TypeError(
        `Invalid CardManifest external-node inventory for core ${coreVersion}`,
        { cause: parsed.error },
      );
    }
    return [coreVersion, deepFreeze(parsed.data)] as const;
  });
  const externalNodesByCoreVersion = Object.freeze(Object.fromEntries(
    parsedInventoryEntries,
  )) as PublishedCardManifestExternalNodeInventories;

  const coreVersions = Object.freeze(
    sourceEntries
      .map(([coreVersion]) => coreVersion as CardCoreVersion)
      .sort(semver.compare),
  );

  const has = (coreVersion: unknown): coreVersion is CardCoreVersion => (
    typeof coreVersion === 'string'
    && Object.hasOwn(sources, coreVersion)
  );

  const reviewedSnapshot = Effect.fn('card-data.load-reviewed-manifest-snapshot')(function* (
    coreVersion: CardCoreVersion,
  ) {
    const source = sources[coreVersion];
    const rawManifest = yield* portStep(() => {
      if (!source) throw new Error('Published CardManifest source is missing');
      return source();
    }).pipe(Effect.mapError((error) => (
      new InvalidPublishedCardManifestError(coreVersion, { cause: error })
    )));

    const decoded = cardManifestCodec.safeDecode(rawManifest);
    if (!decoded.success || decoded.data.data.coreVersion !== coreVersion) {
      return yield* Effect.fail(new InvalidPublishedCardManifestError(coreVersion, {
        cause: decoded.success
          ? new Error(`Manifest declares core ${decoded.data.data.coreVersion}`)
          : decoded.error,
      }));
    }

    const envelope = deepFreeze(decoded.data);
    const cardManifestHash = yield* portStep(() => computeDecodedCardManifestHash(envelope));
    return Object.freeze({
      cardManifestHash,
      envelope,
      manifest: envelope.data,
    });
  });

  const reviewedSnapshotPromises = new Map<
    CardCoreVersion,
    Promise<PublishedCardManifestReviewedSnapshot>
  >();
  const loadReviewedSnapshot = (
    coreVersion: unknown,
  ): Promise<PublishedCardManifestReviewedSnapshot> => {
    if (!has(coreVersion)) {
      return Promise.reject(new UnsupportedCardCoreVersionError(coreVersion));
    }

    const cached = reviewedSnapshotPromises.get(coreVersion);
    if (cached) return cached;

    const pending = runPromise(reviewedSnapshot(coreVersion));
    reviewedSnapshotPromises.set(coreVersion, pending);
    return pending;
  };

  const snapshot = Effect.fn('card-data.load-manifest-snapshot')(function* (
    coreVersion: CardCoreVersion,
  ) {
    const reviewed = yield* portStep(() => loadReviewedSnapshot(coreVersion));
    const validatedManifest = yield* Effect.try({
      try: () => validateDecodedCardManifestCatalogIntegrity(
        reviewed.manifest,
        externalNodesByCoreVersion[coreVersion] ?? [],
      ),
      catch: (error) => new InvalidPublishedCardManifestError(coreVersion, { cause: error }),
    });
    return Object.freeze({
      cardManifestHash: reviewed.cardManifestHash,
      manifest: validatedManifest,
    });
  });

  const snapshotPromises = new Map<CardCoreVersion, Promise<PublishedCardManifestSnapshot>>();
  const loadSnapshot = (coreVersion: unknown): Promise<PublishedCardManifestSnapshot> => {
    if (!has(coreVersion)) {
      return Promise.reject(new UnsupportedCardCoreVersionError(coreVersion));
    }

    const cached = snapshotPromises.get(coreVersion);
    if (cached) return cached;

    const pending = runPromise(snapshot(coreVersion));
    snapshotPromises.set(coreVersion, pending);
    return pending;
  };

  return Object.freeze({
    coreVersions,
    has,
    loadReviewedSnapshot,
    loadSnapshot,
    load(coreVersion: unknown): Promise<CardManifestDataV1> {
      return runPromise(portStep(() => loadSnapshot(coreVersion)).pipe(
        Effect.map(({ manifest }) => manifest),
      ));
    },
  });
}
