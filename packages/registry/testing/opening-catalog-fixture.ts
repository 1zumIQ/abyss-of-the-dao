import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import {
  identifyOpeningDirectory,
  openingDirectoryLocator,
  type VerifiedOpeningDirectoryV1,
} from '@daoyuan/domain/registry/opening-directory';
import { identifyReleaseDocument, releaseDocumentWireSchemaV2 } from '@daoyuan/domain/registry/release-document';
import {
  decodeRegistryIndexWire,
  encodeVerifiedRegistryIndex,
  registryIndexWireSchemaV3,
  type RegistryIndex,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { runPromise } from '@daoyuan/effect-kit/run';

import { composeRegistryOpeningDirectory } from '../src/server/publication/opening-directory-composer';

const hex = (value: number, length: number) => value.toString(16).padStart(length, '0');
// No other suite's fixture uses this namespace, so catalog pathnames never
// collide with the records of the suite that seeds the catalog.
const packageRecordId = (packageIndex: number) => `018f5000-0000-7000-8000-${hex(packageIndex + 1, 12)}`;

export const openingPackageId = (packageIndex: number) => `dlc:daoyuan.opening_${packageIndex}`;
export const openingEntryId = (number: number) => `entry_018f0000-0000-7000-8000-${hex(number, 12)}`;

const OPENING_DISPLAY_NAME = '开局合集';
const VERSIONS = ['2.0.0', '1.0.0'] as const;

export type OpeningCatalog = Readonly<{
  /** The published Index: it pins `directory`, the full-read projection of its own selection. */
  index: RegistryIndex;
  verifiedIndex: VerifiedRegistryIndex;
  directory: VerifiedOpeningDirectoryV1;
  /** Exact ReleaseDocument bytes by pathname, newest version first within each package. */
  documents: ReadonlyMap<string, Uint8Array>;
}>;

function preset(name: string, large: boolean) {
  return large
    ? { displayName: name, scope: 'partial' as const, values: { opening: { kind: 'fixed' as const, text: 'x'.repeat(16_384) } } }
    : { displayName: name, scope: 'partial' as const, values: { protagonist: { name } } };
}

/**
 * Opening packages `dlc:daoyuan.opening_<n>` for n below `packages` (at most
 * ten, so packageId order is Index order), each with releases 2.0.0 and 1.0.0
 * of two presets, ordered second then first.
 */
export async function createOpeningCatalog(options: Readonly<{
  packages: number;
  /** Each document's README length, so reusable documents can outweigh the directory. */
  readmeBytes?: number;
  /** The package whose presets carry large opening text. */
  largePresetsPackage?: number;
  /** Presets of every 1.0.0 release, with large opening text. A yanked 2.0.0 brings them into the directory. */
  largePresetsBefore?: number;
  cardManifests?: RegistryIndex['cardManifests'];
}>): Promise<OpeningCatalog> {
  if (options.packages > 10) throw new RangeError('The catalog orders at most ten packages');
  const documents = new Map<string, Uint8Array>();
  const packages = [];
  for (let packageIndex = 0; packageIndex < options.packages; packageIndex += 1) {
    const packageId = openingPackageId(packageIndex);
    const releases = [];
    for (const version of VERSIONS) {
      const large = options.largePresetsPackage === packageIndex;
      const extra = version === '1.0.0' ? options.largePresetsBefore ?? 0 : 0;
      const extraIds = Array.from({ length: extra }, (_, index) => openingEntryId(index + 3));
      const document = releaseDocumentWireSchemaV2.parse({
        schemaVersion: 2,
        package: { type: 'dlc', id: packageId, name: packageId.slice('dlc:'.length), version, displayName: OPENING_DISPLAY_NAME },
        summary: 'Opening preset fixture', tags: [],
        artifact: { sha256: 'a'.repeat(64), byteLength: 256, mediaType: 'application/vnd.daoyuan.dymod+zip' },
        dependencies: {}, conflicts: {}, entries: {},
        openingPresets: {
          [openingEntryId(1)]: preset(`First ${version}`, large),
          [openingEntryId(2)]: preset(`Second ${version}`, large),
          ...Object.fromEntries(extraIds.map(id => [id, preset('Extra', true)])),
        },
        ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [openingEntryId(2), openingEntryId(1), ...extraIds] },
        readme: options.readmeBytes ? 'x'.repeat(options.readmeBytes) : null,
        styles: {}, assets: {},
      });
      const identity = await identifyReleaseDocument(document);
      const pathname = `packages/${packageRecordId(packageIndex)}/releases/${version}/release-document.json`;
      documents.set(pathname, identity.bytes);
      releases.push({
        version, displayName: OPENING_DISPLAY_NAME, summary: document.summary, tags: [],
        publishedAt: '2026-09-06T00:00:00.000Z', availability: 'available',
        artifact: document.artifact, dependencies: {}, conflicts: {}, thumbnail: null,
        releaseDocument: { pathname, sha256: identity.sha256, byteLength: identity.byteLength, mediaType: 'application/json' },
        counts: { dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0, openingPresets: 2 + extra },
      });
    }
    packages.push({ packageId, type: 'dlc', publisher: null, availability: 'available', releases });
  }
  const empty = await identifyOpeningDirectory(buildOpeningDirectory([]));
  const index = decodeRegistryIndexWire(registryIndexWireSchemaV3.parse({
    schemaVersion: 3, cardManifests: [], openingDirectory: openingDirectoryLocator(empty), packages,
  }));
  return Object.freeze({
    ...await publishOpeningCatalogIndex({ ...index, cardManifests: options.cardManifests ?? [] }, documents),
    documents,
  });
}

/**
 * Composes the full-read directory of `index` from `documents` and returns
 * the verified Index that pins it, as a published head carries it.
 */
export async function publishOpeningCatalogIndex(
  index: RegistryIndex,
  documents: ReadonlyMap<string, Uint8Array>,
): Promise<Omit<OpeningCatalog, 'documents'>> {
  const directory = await runPromise(composeRegistryOpeningDirectory({
    index,
    readReleaseDocument: async (pathname) => {
      const bytes = documents.get(pathname);
      if (bytes === undefined) throw new Error('Missing exact catalog document');
      return bytes;
    },
  }));
  const verifiedIndex = await encodeVerifiedRegistryIndex({
    ...index,
    openingDirectory: openingDirectoryLocator(directory),
  });
  return Object.freeze({ index: verifiedIndex.current, verifiedIndex, directory });
}
