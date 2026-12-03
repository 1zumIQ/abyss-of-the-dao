import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, verifyWriterOpeningDirectoryCanonicalBytes } from './opening-directory';

const entryId = 'entry_00000000-0000-7000-8000-000000000001';

function writerDirectory() {
  return identifyOpeningDirectory(buildOpeningDirectory([{
    packageId: 'dlc:daoyuan.openings',
    version: '1.0.0',
    displayName: '开局合集',
    openingPresets: { [entryId]: { displayName: '林青', scope: 'partial', values: { protagonist: { name: '林青' } } } },
    openingPresetOrder: [entryId],
  }]));
}

/** Canonical bytes with the identity an independent SHA-256 assigns them. */
function canonicalBytes(value: unknown) {
  const bytes = new TextEncoder().encode(requireCanonicalJson(value));
  return { bytes, identity: { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.byteLength } };
}

describe('writer-version opening directory reader', () => {
  it('accepts the directory version the writer emits', async () => {
    const directory = await writerDirectory();
    const { bytes, identity } = canonicalBytes(directory.wire);

    await expect(verifyWriterOpeningDirectoryCanonicalBytes(bytes, identity)).resolves.toMatchObject({
      wire: directory.wire,
      identity: { sha256: identity.sha256, byteLength: identity.byteLength },
    });
  });

  it.each([
    {
      name: 'another schema version',
      input: async () => {
        const { wire } = await writerDirectory();
        return canonicalBytes({ ...wire, schemaVersion: 2 });
      },
      error: { code: 'REGISTRY_WIRE_SCHEMA_VERSION_UNSUPPORTED', schemaVersion: 2 },
    },
    {
      name: 'a SHA-256 mismatch',
      input: async () => {
        const { bytes, identity } = canonicalBytes((await writerDirectory()).wire);
        return { bytes, identity: { ...identity, sha256: '0'.repeat(64) } };
      },
      error: { code: 'REGISTRY_CANONICAL_WIRE_BYTES_INVALID', reason: 'sha256-mismatch' },
    },
  ])('rejects a directory the writer did not emit: $name', async ({ input, error }) => {
    const { bytes, identity } = await input();

    await expect(verifyWriterOpeningDirectoryCanonicalBytes(bytes, identity)).rejects.toMatchObject(error);
  });
});
