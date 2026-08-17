import {
  type PublishedCardManifestLoader,
  UnsupportedCardCoreVersionError,
} from './loader';
import {
  cardManifestPresentationCodec,
  deriveBuiltinEntryManagementPath,
  type CardManifestPresentationDataV1,
} from './presentation';
import type {
  CardCoreVersion,
  SourceBindingV1,
  SourceContentHash,
} from './contracts';

export type PublishedCardManifestPresentationSource = () => unknown | Promise<unknown>;
export type PublishedCardManifestPresentationSources = Readonly<
  Record<string, PublishedCardManifestPresentationSource>
>;

export type PublishedCardManifestPresentationSnapshot = Readonly<{
  cardManifestHash: SourceContentHash;
  presentation: CardManifestPresentationDataV1;
}>;

export type PublishedCardManifestPresentationLoader = Readonly<{
  loadSnapshot(
    coreVersion: unknown,
  ): Promise<PublishedCardManifestPresentationSnapshot>;
}>;

export class InvalidPublishedCardManifestPresentationError extends Error {
  readonly code = 'INVALID_PUBLISHED_CARD_MANIFEST_PRESENTATION' as const;

  constructor(readonly coreVersion: CardCoreVersion, options?: ErrorOptions) {
    super(`Invalid published CardManifest presentation for core ${coreVersion}`, options);
    this.name = 'InvalidPublishedCardManifestPresentationError';
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function bindingsMatch(left: SourceBindingV1, right: SourceBindingV1): boolean {
  return left.sourceType === right.sourceType
    && left.sourceId === right.sourceId
    && left.sourceName === right.sourceName
    && left.contentHash === right.contentHash;
}

/**
 * Binds checked-in presentation projections to their immutable manifests.
 * Any missing, stale, reordered, or independently edited fact fails closed.
 */
export function createPublishedCardManifestPresentationLoader(
  manifestLoader: PublishedCardManifestLoader,
  sources: PublishedCardManifestPresentationSources,
): PublishedCardManifestPresentationLoader {
  const sourceEntries = Object.entries(sources);
  const expectedVersions = manifestLoader.coreVersions;
  if (
    sourceEntries.length !== expectedVersions.length
    || expectedVersions.some((coreVersion) => !Object.hasOwn(sources, coreVersion))
  ) {
    throw new TypeError('Published CardManifest presentation registry is incomplete');
  }
  const invalidSource = sourceEntries.find(([, source]) => typeof source !== 'function');
  if (invalidSource) {
    throw new TypeError(`Invalid CardManifest presentation source: ${invalidSource[0]}`);
  }
  const registry = Object.freeze(
    Object.fromEntries(sourceEntries),
  ) as PublishedCardManifestPresentationSources;
  const snapshotPromises = new Map<
    CardCoreVersion,
    Promise<PublishedCardManifestPresentationSnapshot>
  >();

  const loadSnapshot = (
    coreVersion: unknown,
  ): Promise<PublishedCardManifestPresentationSnapshot> => {
    if (!manifestLoader.has(coreVersion)) {
      return Promise.reject(new UnsupportedCardCoreVersionError(coreVersion));
    }
    const cached = snapshotPromises.get(coreVersion);
    if (cached) return cached;

    const pending = (async (): Promise<PublishedCardManifestPresentationSnapshot> => {
      try {
        const source = registry[coreVersion];
        if (!source) throw new Error('Published presentation source is missing');
        const decoded = cardManifestPresentationCodec.decode(await source()).data;
        const manifestSnapshot = await manifestLoader.loadSnapshot(coreVersion);
        const manifest = manifestSnapshot.manifest;
        const sourceBackedManifestEntries = manifest.entries.filter(
          (entry) => entry.provenance === 'source-backed',
        );

        if (
          decoded.coreVersion !== coreVersion
          || decoded.sourceContentHash !== manifest.source.contentHash
          || decoded.entries.length !== sourceBackedManifestEntries.length
        ) {
          throw new Error('Presentation identity does not match CardManifest');
        }

        for (const [index, manifestEntry] of sourceBackedManifestEntries.entries()) {
          const presentationEntry = decoded.entries[index];
          if (
            !presentationEntry
            || presentationEntry.entryId !== manifestEntry.entryId
            || !bindingsMatch(presentationEntry.sourceBinding, manifestEntry.sourceBinding)
            || presentationEntry.managementPath
              !== deriveBuiltinEntryManagementPath(manifestEntry.sourceBinding)
          ) {
            throw new Error(`Presentation entry does not match ${manifestEntry.entryId}`);
          }
        }

        return Object.freeze({
          cardManifestHash: manifestSnapshot.cardManifestHash,
          presentation: deepFreeze(decoded),
        });
      } catch (error) {
        if (error instanceof InvalidPublishedCardManifestPresentationError) throw error;
        throw new InvalidPublishedCardManifestPresentationError(coreVersion, { cause: error });
      }
    })();
    snapshotPromises.set(coreVersion, pending);
    return pending;
  };

  return Object.freeze({ loadSnapshot });
}
