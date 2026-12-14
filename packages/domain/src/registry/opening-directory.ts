import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { openingDirectoryCodec, openingDirectorySchemaV1, type OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';

import { registryOpeningDirectoryPathnameV1 } from '@daoyuan/domain/registry/authority';
import type { RegistryIndex } from '@daoyuan/domain/registry/snapshot';

import {
  OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  registryOpeningDirectoryLocatorSchemaV1,
  authenticateRegistryCanonicalWireBytes,
  encodeRegistryCanonicalJson,
  verifyRegistryCanonicalWireBytes,
  type AuthenticatedRegistryWireBytes,
  type VerifiedRegistryCanonicalWireBytes,
} from '@daoyuan/domain/registry/snapshot';

export type VerifiedOpeningDirectoryV1 = VerifiedRegistryCanonicalWireBytes<OpeningDirectoryV1>;

/** Checks the length and SHA-256 now; the synchronous `decode` verifies the rest. */
export function authenticateOpeningDirectoryCanonicalBytes(bytes: Uint8Array, expectedIdentity?: Readonly<{sha256: string; byteLength: number}>): Promise<AuthenticatedRegistryWireBytes<VerifiedOpeningDirectoryV1>> {
  return authenticateRegistryCanonicalWireBytes({ lineage: 'opening-directory', currentSchemaVersion: 1, schema: openingDirectorySchemaV1, bytes, expectedIdentity, maxCanonicalByteLength: OPENING_DIRECTORY_MAX_CANONICAL_BYTES });
}

export function verifyOpeningDirectoryCanonicalBytes(bytes: Uint8Array, expectedIdentity?: Readonly<{sha256: string; byteLength: number}>): Promise<VerifiedOpeningDirectoryV1> {
  return runPromise(portStep(() => authenticateOpeningDirectoryCanonicalBytes(bytes, expectedIdentity)).pipe(
    Effect.map((authenticated) => authenticated.decode()),
  ));
}

/**
 * Accepts exactly the version `buildOpeningDirectory` writes, even after the lineage reader
 * (`verifyOpeningDirectoryCanonicalBytes`) admits historical versions. Only this reader may supply
 * slices that stand in for ReleaseDocument reads.
 */
export function verifyWriterOpeningDirectoryCanonicalBytes(
  bytes: Uint8Array,
  expectedIdentity: Readonly<{ sha256: string; byteLength: number }>,
): Promise<VerifiedOpeningDirectoryV1> {
  return verifyRegistryCanonicalWireBytes({
    lineage: 'opening-directory',
    currentSchemaVersion: openingDirectoryCodec.schemaVersion,
    schema: openingDirectoryCodec.currentSchema,
    bytes,
    expectedIdentity,
    maxCanonicalByteLength: OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  });
}

export function identifyOpeningDirectory(input: unknown): Promise<VerifiedOpeningDirectoryV1> {
  return runPromise(portStep(() => verifyOpeningDirectoryCanonicalBytes(
    encodeRegistryCanonicalJson(openingDirectorySchemaV1, input).bytes,
  )));
}

export function openingDirectoryLocator(directory: VerifiedOpeningDirectoryV1) {
  return registryOpeningDirectoryLocatorSchemaV1.parse({ pathname: registryOpeningDirectoryPathnameV1(directory.identity.sha256), sha256: directory.identity.sha256, byteLength: directory.identity.byteLength });
}

/** Visibility is selected before content, so an empty latest release removes old presets. */
export function selectOpeningDirectoryReleases(index: RegistryIndex) {
  return index.packages.flatMap((pkg) => {
    if (pkg.availability !== 'available') return [];
    const release = pkg.releases.find((candidate) => candidate.availability === 'available');
    return !release || release.counts.openingPresets === 0 ? [] : [{ pkg, release }];
  });
}
