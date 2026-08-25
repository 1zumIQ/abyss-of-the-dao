import semver from 'semver';

import {
  cardCoreVersionSchema,
  cardManifestCodec,
  type CardCoreVersion,
  type CardManifestDataV1,
  type CardManifestEnvelopeV1,
  type SourceContentHash,
} from './contracts';
import {
  cardManifestExternalNodeInventorySchemaV1,
  validateCardManifestCatalogIntegrity,
  type CardManifestExternalNodeV1,
} from './catalog-integrity';
import { computeCardManifestHash } from './hash';

export type PublishedCardManifestSource = () => unknown | Promise<unknown>;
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

  constructor(readonly coreVersion: unknown) {
    super(`Unsupported CardManifest core version: ${String(coreVersion)}`);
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

function deepFreezeManifest<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeManifest(child);
  return Object.freeze(value);
}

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
  const registry = Object.freeze(
    Object.fromEntries(sourceEntries),
  ) as PublishedCardManifestSources;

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
    return [coreVersion, deepFreezeManifest(parsed.data)] as const;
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
    && Object.hasOwn(registry, coreVersion)
  );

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

    const pending = (async (): Promise<PublishedCardManifestReviewedSnapshot> => {
      let rawManifest: unknown;
      try {
        const source = registry[coreVersion];
        if (!source) throw new Error('Published CardManifest source is missing');
        rawManifest = await source();
      } catch (error) {
        throw new InvalidPublishedCardManifestError(coreVersion, { cause: error });
      }

      const decoded = cardManifestCodec.safeDecode(rawManifest);
      if (!decoded.success || decoded.data.data.coreVersion !== coreVersion) {
        throw new InvalidPublishedCardManifestError(coreVersion, {
          cause: decoded.success
            ? new Error(`Manifest declares core ${decoded.data.data.coreVersion}`)
            : decoded.error,
        });
      }

      const envelope = deepFreezeManifest(cardManifestCodec.encode(decoded.data.data));
      const cardManifestHash = await computeCardManifestHash(envelope);
      return Object.freeze({
        cardManifestHash,
        envelope,
        manifest: envelope.data,
      });
    })();
    reviewedSnapshotPromises.set(coreVersion, pending);
    return pending;
  };

  const snapshotPromises = new Map<CardCoreVersion, Promise<PublishedCardManifestSnapshot>>();
  const loadSnapshot = (coreVersion: unknown): Promise<PublishedCardManifestSnapshot> => {
    if (!has(coreVersion)) {
      return Promise.reject(new UnsupportedCardCoreVersionError(coreVersion));
    }

    const cached = snapshotPromises.get(coreVersion);
    if (cached) return cached;

    const pending = (async (): Promise<PublishedCardManifestSnapshot> => {
      const reviewed = await loadReviewedSnapshot(coreVersion);
      try {
        const validatedManifest = validateCardManifestCatalogIntegrity(
          reviewed.manifest,
          externalNodesByCoreVersion[coreVersion] ?? [],
        );
        return Object.freeze({
          cardManifestHash: reviewed.cardManifestHash,
          manifest: deepFreezeManifest(validatedManifest),
        });
      } catch (error) {
        throw new InvalidPublishedCardManifestError(coreVersion, { cause: error });
      }
    })();
    snapshotPromises.set(coreVersion, pending);
    return pending;
  };

  return Object.freeze({
    coreVersions,
    has,
    loadReviewedSnapshot,
    loadSnapshot,
    async load(coreVersion: unknown): Promise<CardManifestDataV1> {
      return (await loadSnapshot(coreVersion)).manifest;
    },
  });
}
